/**
 * Disassembly service used by the IPC layer: loads a file, analyses it once and caches the
 * result per path + mtime + size (small LRU). Graph, pseudocode, info, strings and xref
 * requests reuse the cached context. User renames are applied to the cached names.
 */
import * as fs from 'fs';
import { fileHash, loadAnnotations, saveAnnotations, validName } from './annotations';
import { buildFunctionGraph, createContext, DEFAULT_LIMITS, discoverFunctions, type DisasmContext, type Limits } from './cfg';
import { decompile } from './decompile';
import { demangle } from './demangle';
import { loadImage, type LoadedImage } from './image';
import { buildInfo, findStrings, itaniumTypes, msvcRtti, type InfoContext, type InfoSec } from './info';
import type { DisasmAnalysis, DisasmAnnotations, DisasmFunctionGraph, DisasmInfo, DisasmPseudocode, DisasmStrings, DisasmXref } from './types';
import { buildXrefs, xrefsTo, type XrefIndex } from './xrefs';

export * from './types';
export { setAnnotationsDir } from './annotations';

const MAX_FILE = 256 * 1024 * 1024;
const MAX_CACHED = 4;
const MAX_GRAPHS = 64;

interface Entry {
    key: string;
    file: string;
    analysis: Promise<DisasmAnalysis>;
    bytes: Uint8Array | null;
    ctx: DisasmContext | null;
    graphs: Map<number, DisasmFunctionGraph>;
    pseudo: Map<number, DisasmPseudocode>;
    info?: { info: DisasmInfo; ctx: InfoContext };
    strings?: Map<number, DisasmStrings>;
    xrefs?: Promise<XrefIndex | null>;
    hash?: string;
    notes?: DisasmAnnotations;
    /** Names before any user rename, to restore when a rename is cleared. */
    original: Map<number, string | undefined>;
}

const cache = new Map<string, Entry>();

function evict() {
    while (cache.size > MAX_CACHED) {
        const [k, e] = cache.entries().next().value as [string, Entry];
        cache.delete(k);
        e.ctx?.dispose();
    }
}

/** Demangles every name in place (display names only; addresses are the identity). */
function prettifyNames(img: LoadedImage) {
    const raw: { name: string; addr: number }[] = [];
    for (const f of img.functions.values()) {
        if (/^_+Z/.test(f.name)) raw.push({ name: f.name, addr: f.address });
        f.name = demangle(f.name);
    }
    for (const [a, n] of img.names) {
        if (/^_+Z/.test(n)) raw.push({ name: n, addr: a });
        img.names.set(a, n.startsWith('__imp_') ? n : demangle(n));
    }
    for (const r of img.relocs.values()) r.name = demangle(r.name);
    img.rawSymbols = raw;
}

/** Pure analysis of bytes (exported for tests). */
export async function analyzeBytes(bytes: Uint8Array, limits: Limits = DEFAULT_LIMITS): Promise<{ analysis: DisasmAnalysis; ctx: DisasmContext | null }> {
    const t0 = Date.now();
    const loaded = loadImage(bytes);
    if (!loaded.ok) return { analysis: { ok: false, format: loaded.format, machine: loaded.machine, reason: loaded.reason, sections: loaded.sections }, ctx: null };
    const img = loaded.image;
    prettifyNames(img);
    seedVirtualMethods(img);
    const ctx = await createContext(img);
    const { functions, truncated } = await discoverFunctions(ctx, limits);
    return {
        analysis: {
            ok: true,
            format: img.format,
            machine: img.machine,
            arch: img.arch,
            bitness: img.bitness,
            kind: img.kind,
            imageBase: img.imageBase,
            entry: img.entry,
            sections: img.sections,
            functions,
            truncated,
            warnings: img.warnings,
            elapsedMs: Date.now() - t0,
        },
        ctx,
    };
}

/** Virtual methods are only referenced from vtables: add them as function seeds. */
function seedVirtualMethods(img: LoadedImage) {
    if (img.kind === 'object') return;
    try {
        const secs: InfoSec[] = img.sections.map((s) => ({ name: s.name, va: s.address, vsize: s.size, off: s.offset, raw: s.rawSize, exec: s.exec, read: s.read, write: s.write }));
        const types = img.format.startsWith('PE') ? msvcRtti(img.bytes, secs, img.imageBase, img.bitness === 64, () => undefined) : itaniumTypes(img.rawSymbols ?? [], secs, img.bytes, img.bitness === 64, () => undefined);
        for (const t of types)
            for (const vt of t.vtables)
                for (const m of vt.methods)
                    if (!img.functions.has(m.address) && img.functions.size < 50_000) img.functions.set(m.address, { name: img.names.get(m.address) ?? `sub_${m.address.toString(16)}`, address: m.address, source: 'call' });
    } catch {
        /* type recovery is optional */
    }
}

async function entryFor(file: string): Promise<Entry> {
    const st = await fs.promises.stat(file);
    if (st.isDirectory()) throw new Error('Is a directory');
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = cache.get(file);
    if (hit && hit.key === key) {
        cache.delete(file); // refresh LRU position
        cache.set(file, hit);
        return hit;
    }
    if (hit) {
        cache.delete(file);
        hit.ctx?.dispose();
    }
    const entry: Entry = { key, file, ctx: null, bytes: null, graphs: new Map(), pseudo: new Map(), original: new Map(), analysis: Promise.resolve(null as never) };
    entry.analysis = (async () => {
        if (st.size > MAX_FILE) return { ok: false, format: null, reason: `File is larger than ${MAX_FILE / 1024 / 1024} MB.` } satisfies DisasmAnalysis;
        const bytes = new Uint8Array(await fs.promises.readFile(file));
        entry.bytes = bytes;
        const { analysis, ctx } = await analyzeBytes(bytes);
        entry.ctx = ctx;
        entry.hash = fileHash(bytes);
        entry.notes = await loadAnnotations(entry.hash);
        if (analysis.ok) for (const [a, n] of Object.entries(entry.notes.names)) applyName(entry, analysis, Number(a), n);
        return analysis;
    })();
    entry.analysis.catch(() => cache.delete(file));
    cache.set(file, entry);
    evict();
    return entry;
}

function applyName(entry: Entry, analysis: DisasmAnalysis & { ok: true }, address: number, name: string | null) {
    const img = entry.ctx?.img;
    if (!img) return;
    const fn = img.functions.get(address);
    if (!entry.original.has(address)) entry.original.set(address, fn ? fn.name : img.names.get(address));
    const restored = name ?? entry.original.get(address);
    if (fn) {
        fn.name = restored ?? `sub_${address.toString(16)}`;
        const listed = analysis.functions.find((f) => f.address === address);
        if (listed) listed.name = fn.name;
    } else if (restored) img.names.set(address, restored);
    else img.names.delete(address);
}

async function ready(file: string) {
    const entry = await entryFor(file);
    const analysis = await entry.analysis;
    return { entry, analysis };
}

export async function analyzeFile(file: string): Promise<DisasmAnalysis> {
    return (await entryFor(file)).analysis;
}

export async function functionGraph(file: string, address: number): Promise<DisasmFunctionGraph> {
    if (!Number.isFinite(address) || address < 0) return { ok: false, address, reason: 'Invalid address.' };
    const { entry, analysis } = await ready(file);
    if (!analysis.ok || !entry.ctx) return { ok: false, address, reason: analysis.ok ? 'Not analysed.' : analysis.reason };
    const hit = entry.graphs.get(address);
    if (hit) return hit;
    const graph = buildFunctionGraph(entry.ctx, address);
    entry.graphs.set(address, graph);
    if (entry.graphs.size > MAX_GRAPHS) entry.graphs.delete(entry.graphs.keys().next().value as number);
    return graph;
}

export async function pseudocode(file: string, address: number): Promise<DisasmPseudocode> {
    if (!Number.isFinite(address) || address < 0) return { ok: false, address, reason: 'Invalid address.' };
    const { entry, analysis } = await ready(file);
    if (!analysis.ok || !entry.ctx) return { ok: false, address, reason: analysis.ok ? 'Not analysed.' : analysis.reason };
    const hit = entry.pseudo.get(address);
    if (hit) return hit;
    const t0 = Date.now();
    let res: DisasmPseudocode;
    try {
        const comments = new Map(Object.entries(entry.notes?.comments ?? {}).map(([k, v]) => [Number(k), v]));
        res = decompile(entry.ctx, address, { comments });
        if (res.ok) res.elapsedMs = Date.now() - t0;
    } catch (e) {
        res = { ok: false, address, reason: `The decompiler failed on this function: ${(e as Error).message}` };
    }
    entry.pseudo.set(address, res);
    if (entry.pseudo.size > MAX_GRAPHS) entry.pseudo.delete(entry.pseudo.keys().next().value as number);
    return res;
}

export async function fileInfo(file: string): Promise<DisasmInfo> {
    const { entry } = await ready(file);
    if (!entry.bytes) return { ok: false, reason: 'File could not be read.' };
    if (!entry.info) {
        const ctx = entry.ctx;
        entry.info = buildInfo(entry.bytes, { nameOf: ctx ? (va) => ctx.nameOf(va) : undefined, symbols: ctx?.img.rawSymbols });
    }
    return entry.info.info;
}

function xrefIndex(entry: Entry, analysis: DisasmAnalysis): Promise<XrefIndex | null> {
    if (!entry.xrefs) entry.xrefs = analysis.ok && entry.ctx ? buildXrefs(entry.ctx, analysis.functions.map((f) => f.address)) : Promise.resolve(null);
    return entry.xrefs;
}

export async function fileStrings(file: string, minLen = 5): Promise<DisasmStrings> {
    const { entry, analysis } = await ready(file);
    if (!entry.bytes) return { strings: [], truncated: false };
    const ml = Math.max(3, Math.min(64, Math.floor(minLen) || 5));
    const hit = entry.strings?.get(ml);
    if (hit) return hit;
    await fileInfo(file);
    const res = findStrings(entry.bytes, entry.info!.ctx.secs, ml);
    const idx = await xrefIndex(entry, analysis);
    if (idx) for (const s of res.strings) if (s.address != null) s.xrefs = (idx.refs.get(s.address)?.length ?? 0) / 2;
    (entry.strings ??= new Map()).set(ml, res);
    return res;
}

export async function fileXrefs(file: string, address: number): Promise<DisasmXref[]> {
    const { entry, analysis } = await ready(file);
    const idx = await xrefIndex(entry, analysis);
    if (!idx || !entry.ctx) return [];
    const ctx = entry.ctx;
    return xrefsTo(ctx, idx, Number(address), (va) => ctx.nameOf(va));
}

export async function getAnnotations(file: string): Promise<DisasmAnnotations> {
    const { entry } = await ready(file);
    return entry.notes ?? { names: {}, comments: {} };
}

export async function annotate(file: string, change: { address: number; name?: string | null; comment?: string | null }): Promise<DisasmAnnotations> {
    const { entry, analysis } = await ready(file);
    const address = Number(change.address);
    if (!Number.isFinite(address) || address < 0) throw new Error('Invalid address.');
    if (!entry.hash) throw new Error('File not analysed.');
    const notes = (entry.notes ??= { names: {}, comments: {} });
    const key = String(address);
    if (change.name !== undefined) {
        const n = change.name?.trim() || null;
        if (n && !validName(n)) throw new Error('Names may use letters, digits, _ $ ? @ . : < > ~ and must not start with a digit.');
        if (n) notes.names[key] = n;
        else delete notes.names[key];
        if (analysis.ok) applyName(entry, analysis, address, n);
        entry.graphs.clear();
        entry.pseudo.clear();
        entry.info = undefined;
    }
    if (change.comment !== undefined) {
        const c = change.comment?.replace(/[\r\n]+/g, ' ').trim().slice(0, 2000) || null;
        if (c) notes.comments[key] = c;
        else delete notes.comments[key];
        entry.pseudo.clear();
    }
    await saveAnnotations(entry.hash, notes, entry.file);
    return notes;
}

export function clearDisasmCache() {
    for (const e of cache.values()) e.ctx?.dispose();
    cache.clear();
}
