/**
 * Disassembly service used by the IPC layer: loads a file, analyses it once and caches the
 * result per path + mtime + size (small LRU). Graph requests reuse the cached context.
 */
import * as fs from 'fs';
import { buildFunctionGraph, createContext, DEFAULT_LIMITS, discoverFunctions, type DisasmContext, type Limits } from './cfg';
import { demangle } from './demangle';
import { loadImage, type LoadedImage } from './image';
import type { DisasmAnalysis, DisasmFunctionGraph } from './types';

export * from './types';

const MAX_FILE = 256 * 1024 * 1024;
const MAX_CACHED = 4;
const MAX_GRAPHS = 64;

interface Entry {
    key: string;
    analysis: Promise<DisasmAnalysis>;
    ctx: DisasmContext | null;
    graphs: Map<number, DisasmFunctionGraph>;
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
    for (const f of img.functions.values()) f.name = demangle(f.name);
    for (const [a, n] of img.names) img.names.set(a, n.startsWith('__imp_') ? n : demangle(n));
    for (const r of img.relocs.values()) r.name = demangle(r.name);
}

/** Pure analysis of bytes (exported for tests). */
export async function analyzeBytes(bytes: Uint8Array, limits: Limits = DEFAULT_LIMITS): Promise<{ analysis: DisasmAnalysis; ctx: DisasmContext | null }> {
    const t0 = Date.now();
    const loaded = loadImage(bytes);
    if (!loaded.ok) return { analysis: { ok: false, format: loaded.format, machine: loaded.machine, reason: loaded.reason, sections: loaded.sections }, ctx: null };
    const img = loaded.image;
    prettifyNames(img);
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
    const entry: Entry = { key, ctx: null, graphs: new Map(), analysis: Promise.resolve(null as never) };
    entry.analysis = (async () => {
        if (st.size > MAX_FILE) return { ok: false, format: null, reason: `File is larger than ${MAX_FILE / 1024 / 1024} MB.` } satisfies DisasmAnalysis;
        const bytes = new Uint8Array(await fs.promises.readFile(file));
        const { analysis, ctx } = await analyzeBytes(bytes);
        entry.ctx = ctx;
        return analysis;
    })();
    entry.analysis.catch(() => cache.delete(file));
    cache.set(file, entry);
    evict();
    return entry;
}

export async function analyzeFile(file: string): Promise<DisasmAnalysis> {
    return (await entryFor(file)).analysis;
}

export async function functionGraph(file: string, address: number): Promise<DisasmFunctionGraph> {
    if (!Number.isFinite(address) || address < 0) return { ok: false, address, reason: 'Invalid address.' };
    const entry = await entryFor(file);
    const analysis = await entry.analysis;
    if (!analysis.ok || !entry.ctx) return { ok: false, address, reason: analysis.ok ? 'Not analysed.' : analysis.reason };
    const hit = entry.graphs.get(address);
    if (hit) return hit;
    const graph = buildFunctionGraph(entry.ctx, address);
    entry.graphs.set(address, graph);
    if (entry.graphs.size > MAX_GRAPHS) entry.graphs.delete(entry.graphs.keys().next().value as number);
    return graph;
}

export function clearDisasmCache() {
    for (const e of cache.values()) e.ctx?.dispose();
    cache.clear();
}
