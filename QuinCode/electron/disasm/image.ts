/**
 * Pure (no Node / Electron APIs) loader for executable images: PE32/PE32+, COFF objects
 * (regular and /bigobj), and ELF32/64. Produces sections with RVA <-> file offset mapping,
 * function seeds (entry, exports, symbols, .pdata) and a name table for imports / data.
 */
import type { DisasmArch, DisasmSection, FunctionSource } from './types';

export interface ImageFunction {
    name: string;
    address: number;
    size?: number;
    source: FunctionSource;
}

export interface Reloc {
    /** Symbol name the relocated field refers to. */
    name: string;
    /** Resolved address of symbol + addend, when the symbol is defined in this file. */
    target?: number;
}

export interface LoadedImage {
    format: string;
    machine: string;
    arch: DisasmArch;
    bitness: 32 | 64;
    kind: 'executable' | 'library' | 'object';
    imageBase: number;
    entry: number | null;
    sections: DisasmSection[];
    functions: Map<number, ImageFunction>;
    /** Labels for any address: imports (IAT slots), PLT stubs, data symbols. */
    names: Map<number, string>;
    /** Relocations keyed by the virtual address of the relocated field (object files). */
    relocs: Map<number, Reloc>;
    bytes: Uint8Array;
    warnings: string[];
    /** Mangled symbol names (before demangling for display), for type recovery. */
    rawSymbols?: { name: string; addr: number }[];
}

export type LoadResult =
    | { ok: true; image: LoadedImage }
    | { ok: false; format: string | null; machine?: string; reason: string; sections?: DisasmSection[] };

export const PE_MACHINES: Record<number, string> = {
    0x14c: 'x86',
    0x8664: 'x64',
    0x1c0: 'ARM',
    0x1c2: 'ARM Thumb',
    0x1c4: 'ARMv7',
    0xaa64: 'ARM64',
    0xa641: 'ARM64EC',
    0xa64e: 'ARM64X',
    0x200: 'IA-64',
    0x5064: 'RISC-V 64',
    0x6264: 'LoongArch 64',
    0xebc: 'EFI byte code',
};

const ELF_MACHINES: Record<number, string> = {
    0x03: 'x86', 0x08: 'MIPS', 0x14: 'PowerPC', 0x15: 'PowerPC64', 0x28: 'ARM', 0x2a: 'SuperH', 0x32: 'IA-64', 0x3e: 'x86-64', 0xb7: 'AArch64', 0xf3: 'RISC-V', 0xf7: 'BPF', 0x102: 'LoongArch',
};

/** {D1BAA1C7-BAEE-4BA9-AF20-FAF66AA4DCB8} in on-disk byte order. */
const BIGOBJ_CLSID = [0xc7, 0xa1, 0xba, 0xd1, 0xee, 0xba, 0xa9, 0x4b, 0xaf, 0x20, 0xfa, 0xf6, 0x6a, 0xa4, 0xdc, 0xb8];

const MAX_SYMBOLS = 400_000;
const MAX_FUNCTIONS = 50_000;

// ------------------------------------------------------------------ helpers

export class Reader {
    readonly dv: DataView;
    constructor(readonly b: Uint8Array) {
        this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    }
    get length() {
        return this.b.byteLength;
    }
    has(off: number, n: number) {
        return off >= 0 && n >= 0 && off + n <= this.b.byteLength;
    }
    u8(o: number) {
        return this.has(o, 1) ? this.b[o] : 0;
    }
    u16(o: number) {
        return this.has(o, 2) ? this.dv.getUint16(o, true) : 0;
    }
    i16(o: number) {
        return this.has(o, 2) ? this.dv.getInt16(o, true) : 0;
    }
    u32(o: number) {
        return this.has(o, 4) ? this.dv.getUint32(o, true) : 0;
    }
    i32(o: number) {
        return this.has(o, 4) ? this.dv.getInt32(o, true) : 0;
    }
    u64(o: number) {
        return this.has(o, 8) ? Number(this.dv.getBigUint64(o, true)) : 0;
    }
    i64(o: number) {
        return this.has(o, 8) ? Number(this.dv.getBigInt64(o, true)) : 0;
    }
    cstr(o: number, max = 1024) {
        if (o < 0 || o >= this.b.byteLength) return '';
        let e = o;
        const lim = Math.min(this.b.byteLength, o + max);
        while (e < lim && this.b[e] !== 0) e++;
        return latin1(this.b, o, e);
    }
    fixed(o: number, n: number) {
        if (!this.has(o, n)) return '';
        let e = o;
        while (e < o + n && this.b[e] !== 0) e++;
        return latin1(this.b, o, e);
    }
}

function latin1(b: Uint8Array, s: number, e: number): string {
    let out = '';
    for (let i = s; i < e; i++) out += String.fromCharCode(b[i]);
    // Names are almost always ASCII; decode UTF-8 only when needed.
    if (/[\x80-\xff]/.test(out)) {
        try {
            return new TextDecoder().decode(b.subarray(s, e));
        } catch {
            return out;
        }
    }
    return out;
}

const alignUp = (v: number, a: number) => Math.ceil(v / a) * a;

export function sectionAt(img: { sections: DisasmSection[] }, va: number): DisasmSection | undefined {
    for (const s of img.sections) if (va >= s.address && va < s.address + Math.max(s.size, s.rawSize)) return s;
    return undefined;
}

/** File offset for a virtual address, or -1 when the address is not backed by file data. */
export function vaToOffset(img: { sections: DisasmSection[] }, va: number): number {
    const s = sectionAt(img, va);
    if (!s || s.rawSize === 0) return -1;
    const d = va - s.address;
    return d < s.rawSize ? s.offset + d : -1;
}

export function offsetToVa(img: { sections: DisasmSection[] }, off: number): number | null {
    for (const s of img.sections) if (s.rawSize > 0 && off >= s.offset && off < s.offset + s.rawSize && off - s.offset < Math.max(s.size, s.rawSize)) return s.address + (off - s.offset);
    return null;
}

function addFunction(map: Map<number, ImageFunction>, fn: ImageFunction) {
    const cur = map.get(fn.address);
    if (!cur) {
        if (map.size < MAX_FUNCTIONS) map.set(fn.address, fn);
        return;
    }
    // Prefer real names over generated ones; keep the largest known size.
    const rank = (s: FunctionSource) => ({ export: 4, symbol: 3, entry: 2, pdata: 1, call: 0 })[s];
    if (rank(fn.source) > rank(cur.source) && !/^sub_[0-9a-f]+$/.test(fn.name)) {
        cur.name = fn.name;
        cur.source = fn.source;
    }
    if (fn.size && (!cur.size || fn.size > cur.size)) cur.size = fn.size;
}

// ------------------------------------------------------------------ detection

export function loadImage(bytes: Uint8Array): LoadResult {
    const r = new Reader(bytes);
    if (r.length < 4) return { ok: false, format: null, reason: 'File is too small to be an executable.' };
    if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return loadElf(r);
    if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
        const pe = r.u32(0x3c);
        if (pe > 0 && r.has(pe, 24) && r.u32(pe) === 0x00004550) return loadPe(r, pe);
        return { ok: false, format: 'MS-DOS executable', reason: '16-bit DOS executables are not supported.' };
    }
    const coff = detectCoff(r);
    if (coff) return coff;
    return { ok: false, format: null, reason: 'Not a recognised executable or object file.' };
}

function machineLabel(m: number) {
    return PE_MACHINES[m] ?? `0x${m.toString(16)}`;
}

function archOf(machine: number): { arch: DisasmArch; bitness: 32 | 64 } | null {
    if (machine === 0x14c) return { arch: 'x86', bitness: 32 };
    if (machine === 0x8664) return { arch: 'x64', bitness: 64 };
    return null;
}

// ------------------------------------------------------------------ COFF (shared by PE and objects)

interface RawSection {
    name: string;
    vsize: number;
    va: number;
    rawSize: number;
    rawPtr: number;
    relocPtr: number;
    nreloc: number;
    flags: number;
}

const SCN_CODE = 0x20;
const SCN_UNINIT = 0x80;
const SCN_EXEC = 0x20000000;
const SCN_READ = 0x40000000;
const SCN_WRITE = 0x80000000;
const SCN_NRELOC_OVFL = 0x01000000;

function readSectionHeaders(r: Reader, at: number, count: number, strtab: number): RawSection[] {
    const out: RawSection[] = [];
    for (let i = 0; i < count; i++) {
        const o = at + i * 40;
        if (!r.has(o, 40)) break;
        let name = r.fixed(o, 8);
        if (name.startsWith('/') && strtab > 0) {
            const n = parseInt(name.slice(1), 10);
            if (Number.isFinite(n)) name = r.cstr(strtab + n, 256) || name;
        }
        out.push({ name, vsize: r.u32(o + 8), va: r.u32(o + 12), rawSize: r.u32(o + 16), rawPtr: r.u32(o + 20), relocPtr: r.u32(o + 24), nreloc: r.u16(o + 32), flags: r.u32(o + 36) >>> 0 });
    }
    return out;
}

interface CoffSymbol {
    name: string;
    value: number;
    section: number; // 1-based, 0 = undefined, negative = absolute/debug
    type: number;
    storage: number;
    aux: number;
}

function readCoffSymbols(r: Reader, ptr: number, count: number, big: boolean): { syms: (CoffSymbol | null)[]; strtab: number } {
    const size = big ? 20 : 18;
    const strtab = ptr + count * size;
    const syms: (CoffSymbol | null)[] = new Array(Math.min(count, MAX_SYMBOLS)).fill(null);
    if (!ptr || !r.has(ptr, Math.min(count, MAX_SYMBOLS) * size)) return { syms: [], strtab: 0 };
    for (let i = 0; i < syms.length; i++) {
        const o = ptr + i * size;
        const name = r.u32(o) === 0 ? r.cstr(strtab + r.u32(o + 4), 1024) : r.fixed(o, 8);
        const section = big ? r.i32(o + 12) : r.i16(o + 12);
        const tOff = big ? 16 : 14;
        const sym: CoffSymbol = { name, value: r.u32(o + 8), section, type: r.u16(tOff + o), storage: r.u8(o + tOff + 2), aux: r.u8(o + tOff + 3) };
        syms[i] = sym;
        i += sym.aux; // aux records stay null
    }
    return { syms, strtab };
}

const isFunctionSym = (s: CoffSymbol) => (s.type & 0xf0) === 0x20 || (s.type >> 4) === 2;

// ------------------------------------------------------------------ PE

function loadPe(r: Reader, pe: number): LoadResult {
    const fh = pe + 4;
    const machine = r.u16(fh);
    const nsec = r.u16(fh + 2);
    const symPtr = r.u32(fh + 8);
    const nsym = r.u32(fh + 12);
    const optSize = r.u16(fh + 16);
    const characteristics = r.u16(fh + 18);
    const opt = fh + 20;
    const magic = r.u16(opt);
    const plus = magic === 0x20b;
    const format = plus ? 'PE32+' : magic === 0x10b ? 'PE32' : 'PE';
    const entryRva = r.u32(opt + 16);
    const imageBase = plus ? r.u64(opt + 24) : r.u32(opt + 28);
    const nDirs = r.u32(opt + (plus ? 108 : 92));
    const dirAt = opt + (plus ? 112 : 96);
    const dir = (i: number) => (i < nDirs ? { rva: r.u32(dirAt + i * 8), size: r.u32(dirAt + i * 8 + 4) } : { rva: 0, size: 0 });

    const strtab = symPtr && nsym ? symPtr + nsym * 18 : 0;
    const raw = readSectionHeaders(r, opt + optSize, nsec, strtab);
    const sections: DisasmSection[] = raw.map((s) => ({
        name: s.name,
        address: imageBase + s.va,
        size: s.vsize || s.rawSize,
        offset: s.rawPtr,
        rawSize: Math.min(s.rawSize, Math.max(0, r.length - s.rawPtr), s.vsize || s.rawSize),
        exec: !!(s.flags & SCN_EXEC) || !!(s.flags & SCN_CODE),
        read: !!(s.flags & SCN_READ),
        write: !!(s.flags & SCN_WRITE),
    }));
    const a = archOf(machine);
    if (!a) return { ok: false, format, machine: machineLabel(machine), reason: `Disassembly is available for x86 and x64 only (this file targets ${machineLabel(machine)}).`, sections };

    const img: LoadedImage = {
        format,
        machine: machineLabel(machine),
        ...a,
        kind: characteristics & 0x2000 ? 'library' : 'executable',
        imageBase,
        entry: entryRva ? imageBase + entryRva : null,
        sections,
        functions: new Map(),
        names: new Map(),
        relocs: new Map(),
        bytes: r.b,
        warnings: [],
    };
    const rvaOff = (rva: number) => vaToOffset(img, imageBase + rva);
    const ptr = plus ? 8 : 4;

    // Exports
    const ed = dir(0);
    if (ed.rva && ed.size) {
        const o = rvaOff(ed.rva);
        if (o >= 0) {
            const base = r.u32(o + 16);
            const nFn = Math.min(r.u32(o + 20), 65536);
            const nNames = Math.min(r.u32(o + 24), 65536);
            const fns = rvaOff(r.u32(o + 28));
            const names = rvaOff(r.u32(o + 32));
            const ords = rvaOff(r.u32(o + 36));
            const named = new Map<number, string>();
            if (names >= 0 && ords >= 0) {
                for (let i = 0; i < nNames; i++) {
                    const no = rvaOff(r.u32(names + i * 4));
                    if (no >= 0) named.set(r.u16(ords + i * 2), r.cstr(no, 512));
                }
            }
            if (fns >= 0) {
                for (let i = 0; i < nFn; i++) {
                    const rva = r.u32(fns + i * 4);
                    if (!rva || (rva >= ed.rva && rva < ed.rva + ed.size)) continue; // empty or forwarder
                    const va = imageBase + rva;
                    const s = sectionAt(img, va);
                    const name = named.get(i) ?? `ordinal_${base + i}`;
                    if (s?.exec) addFunction(img.functions, { name, address: va, source: 'export' });
                    else img.names.set(va, name);
                }
            }
        }
    }

    // Imports: name every IAT slot so `call [slot]` reads as `call [__imp_Foo]`.
    const id = dir(1);
    if (id.rva) {
        let o = rvaOff(id.rva);
        for (let n = 0; o >= 0 && n < 4096 && r.has(o, 20); n++, o += 20) {
            const oft = r.u32(o);
            const nameRva = r.u32(o + 12);
            const ft = r.u32(o + 16);
            if (!nameRva && !ft) break;
            let t = rvaOff(oft || ft);
            if (t < 0) continue;
            for (let i = 0; i < 65536; i++, t += ptr) {
                const v = plus ? r.u64(t) : r.u32(t);
                if (!v) break;
                const ordinal = plus ? r.u32(t + 4) & 0x80000000 : v & 0x80000000;
                let name: string;
                if (ordinal) name = `ord_${v & 0xffff}`;
                else {
                    const hn = rvaOff(v & 0x7fffffff);
                    name = hn >= 0 ? r.cstr(hn + 2, 512) : `imp_${i}`;
                }
                img.names.set(imageBase + ft + i * ptr, '__imp_' + name);
            }
        }
    }

    // .pdata (x64): every non-chained RUNTIME_FUNCTION is a function start with a known size.
    const xd = dir(3);
    if (plus && xd.rva && xd.size) {
        const o = rvaOff(xd.rva);
        const n = Math.min(Math.floor(xd.size / 12), MAX_FUNCTIONS * 2);
        for (let i = 0; o >= 0 && i < n; i++) {
            const begin = r.u32(o + i * 12);
            const end = r.u32(o + i * 12 + 4);
            const unwind = r.u32(o + i * 12 + 8);
            if (!begin || end <= begin) continue;
            const uo = unwind & 1 ? -1 : rvaOff(unwind);
            if (uo >= 0 && (r.u8(uo) >> 3) & 0x4) continue; // UNW_FLAG_CHAININFO: a fragment of another function
            addFunction(img.functions, { name: `sub_${(imageBase + begin).toString(16)}`, address: imageBase + begin, size: end - begin, source: 'pdata' });
        }
    }

    // COFF symbol table (MinGW / Clang images keep one).
    if (symPtr && nsym) {
        const { syms } = readCoffSymbols(r, symPtr, nsym, false);
        for (const s of syms) {
            if (!s || s.section <= 0 || s.section > raw.length || !s.name || s.storage === 103) continue;
            const va = imageBase + raw[s.section - 1].va + s.value;
            const sec = sections[s.section - 1];
            if (isFunctionSym(s) && sec.exec) addFunction(img.functions, { name: s.name, address: va, source: 'symbol' });
            else if ((s.storage === 2 || s.storage === 3) && !s.name.startsWith('.') && s.aux === 0 && !img.names.has(va)) img.names.set(va, s.name);
        }
    }

    if (img.entry != null) addFunction(img.functions, { name: img.functions.get(img.entry)?.name ?? 'start', address: img.entry, source: 'entry' });
    return { ok: true, image: img };
}

// ------------------------------------------------------------------ COFF objects

function detectCoff(r: Reader): LoadResult | null {
    const sig1 = r.u16(0);
    const sig2 = r.u16(2);
    if (sig1 === 0 && sig2 === 0xffff) {
        const version = r.u16(4);
        const machine = r.u16(6);
        const isBig = version >= 2 && BIGOBJ_CLSID.every((v, i) => r.u8(12 + i) === v);
        if (isBig) return loadObject(r, machine, true);
        if (version === 0) return { ok: false, format: 'COFF import library member', machine: machineLabel(machine), reason: 'Short import descriptor: it only names a DLL export, there is no code.' };
        return {
            ok: false,
            format: 'COFF anonymous object (LTCG)',
            machine: machineLabel(machine),
            reason: 'This object was compiled with /GL (whole-program optimisation): it holds compiler IR instead of machine code. Rebuild without /GL to disassemble it.',
        };
    }
    const machine = r.u16(0);
    if (!PE_MACHINES[machine]) return null;
    const nsec = r.u16(2);
    const symPtr = r.u32(8);
    const optSize = r.u16(16);
    if (nsec === 0 || nsec > 4096 || optSize !== 0 || !r.has(20, nsec * 40)) return null;
    if (symPtr && symPtr > r.length) return null;
    return loadObject(r, machine, false);
}

function loadObject(r: Reader, machine: number, big: boolean): LoadResult {
    const nsec = big ? r.u32(44) : r.u16(2);
    const symPtr = big ? r.u32(48) : r.u32(8);
    const nsym = big ? r.u32(52) : r.u32(12);
    const hdr = big ? 56 : 20;
    const { syms, strtab } = readCoffSymbols(r, symPtr, nsym, big);
    const raw = readSectionHeaders(r, hdr, Math.min(nsec, 65536), strtab);
    const format = big ? 'COFF object (bigobj)' : 'COFF object';

    // Objects have no addresses: lay the sections out one after another.
    let cursor = 0;
    const sections: DisasmSection[] = raw.map((s) => {
        const align = s.flags & 0x00f00000 ? Math.min(8192, 1 << (((s.flags >> 20) & 0xf) - 1)) : 16;
        const size = s.flags & SCN_UNINIT ? s.rawSize || s.vsize : s.rawSize;
        cursor = alignUp(cursor, Math.max(align, 4));
        const sec: DisasmSection = {
            name: s.name,
            address: cursor,
            size,
            offset: s.flags & SCN_UNINIT ? 0 : s.rawPtr,
            rawSize: s.flags & SCN_UNINIT ? 0 : Math.min(s.rawSize, Math.max(0, r.length - s.rawPtr)),
            exec: !!(s.flags & SCN_EXEC) || !!(s.flags & SCN_CODE),
            read: !!(s.flags & SCN_READ),
            write: !!(s.flags & SCN_WRITE),
        };
        cursor += Math.max(size, 1);
        return sec;
    });
    const a = archOf(machine);
    if (!a) return { ok: false, format, machine: machineLabel(machine), reason: `Disassembly is available for x86 and x64 only (this object targets ${machineLabel(machine)}).`, sections };

    const img: LoadedImage = {
        format,
        machine: machineLabel(machine),
        ...a,
        kind: 'object',
        imageBase: 0,
        entry: null,
        sections,
        functions: new Map(),
        names: new Map(),
        relocs: new Map(),
        bytes: r.b,
        warnings: [],
    };
    const symAddr = (s: CoffSymbol) => (s.section > 0 && s.section <= sections.length ? sections[s.section - 1].address + s.value : undefined);
    const strip = (n: string) => (a.arch === 'x86' && n.startsWith('_') ? n.slice(1) : n);
    for (const s of syms) {
        if (!s || s.section <= 0 || s.section > sections.length || !s.name || s.storage === 103) continue;
        const va = symAddr(s)!;
        const sec = sections[s.section - 1];
        const isSectionSym = s.storage === 3 && s.value === 0 && s.name === raw[s.section - 1].name;
        if (sec.exec && (isFunctionSym(s) || ((s.storage === 2 || s.storage === 3) && !isSectionSym && !s.name.startsWith('.') && !s.name.startsWith('$')))) {
            addFunction(img.functions, { name: strip(s.name), address: va, source: 'symbol' });
        } else if (!isSectionSym && !img.names.has(va) && !s.name.startsWith('$')) img.names.set(va, strip(s.name));
    }
    // Relocations: name the targets of `call rel32` / rip-relative references.
    const rel32 = a.arch === 'x64' ? (t: number) => t >= 4 && t <= 9 : (t: number) => t === 0x14;
    const abs = a.arch === 'x64' ? (t: number) => t === 1 || t === 2 || t === 3 : (t: number) => t === 6 || t === 7;
    raw.forEach((s, si) => {
        let n = s.nreloc;
        let at = s.relocPtr;
        if (!at || !n) return;
        if (s.flags & SCN_NRELOC_OVFL && n === 0xffff) {
            n = r.u32(at) - 1;
            at += 10;
        }
        const base = sections[si].address;
        for (let i = 0; i < Math.min(n, 1_000_000) && r.has(at + i * 10, 10); i++) {
            const o = at + i * 10;
            const off = r.u32(o);
            const sym = syms[r.u32(o + 4)];
            const type = r.u16(o + 8);
            if (!sym) continue;
            const field = base + off;
            const fileOff = vaToOffset(img, field);
            const addend = fileOff >= 0 ? r.i32(fileOff) : 0;
            const sa = symAddr(sym);
            let target: number | undefined;
            if (sa != null && (rel32(type) || abs(type))) target = sa + addend;
            let name = strip(sym.name);
            if (sa != null && sym.storage === 3 && sym.value === 0 && addend) name = `${name}+0x${addend.toString(16)}`;
            img.relocs.set(field, { name, target });
        }
    });
    return { ok: true, image: img };
}

// ------------------------------------------------------------------ ELF

function loadElf(r: Reader): LoadResult {
    const is64 = r.u8(4) === 2;
    const le = r.u8(5) === 1;
    const format = is64 ? 'ELF64' : 'ELF32';
    if (!le) return { ok: false, format, reason: 'Big-endian ELF files are not supported for disassembly.' };
    const type = r.u16(16);
    const machine = r.u16(18);
    const machineName = ELF_MACHINES[machine] ?? `0x${machine.toString(16)}`;
    const entry = is64 ? r.u64(24) : r.u32(24);
    const phoff = is64 ? r.u64(32) : r.u32(28);
    const shoff = is64 ? r.u64(40) : r.u32(32);
    const phentsize = r.u16(is64 ? 54 : 42);
    const phnum = r.u16(is64 ? 56 : 44);
    const shentsize = r.u16(is64 ? 58 : 46);
    const shnum = r.u16(is64 ? 60 : 48);
    const shstrndx = r.u16(is64 ? 62 : 50);
    const rel = type === 1;

    interface Sh {
        name: string;
        type: number;
        flags: number;
        addr: number;
        offset: number;
        size: number;
        link: number;
        info: number;
        entsize: number;
    }
    const shs: Sh[] = [];
    if (shoff && shnum && r.has(shoff, shnum * shentsize)) {
        const at = (i: number) => shoff + i * shentsize;
        const raw = (i: number) => {
            const o = at(i);
            return is64
                ? { nameOff: r.u32(o), type: r.u32(o + 4), flags: r.u64(o + 8), addr: r.u64(o + 16), offset: r.u64(o + 24), size: r.u64(o + 32), link: r.u32(o + 40), info: r.u32(o + 44), entsize: r.u64(o + 56) }
                : { nameOff: r.u32(o), type: r.u32(o + 4), flags: r.u32(o + 8), addr: r.u32(o + 12), offset: r.u32(o + 16), size: r.u32(o + 20), link: r.u32(o + 24), info: r.u32(o + 28), entsize: r.u32(o + 36) };
        };
        const strSh = shstrndx < shnum ? raw(shstrndx) : null;
        for (let i = 0; i < shnum; i++) {
            const s = raw(i);
            shs.push({ ...s, name: strSh ? r.cstr(strSh.offset + s.nameOff, 256) : '' });
        }
    }

    const sections: DisasmSection[] = [];
    const secForSh = new Map<number, DisasmSection>();
    let cursor = 0;
    shs.forEach((s, i) => {
        if (!(s.flags & 2) || s.size === 0) return; // SHF_ALLOC only
        const nobits = s.type === 8;
        let address = s.addr;
        if (rel) {
            cursor = alignUp(cursor, 16);
            address = cursor;
            cursor += s.size;
        }
        const sec: DisasmSection = {
            name: s.name || `section_${i}`,
            address,
            size: s.size,
            offset: nobits ? 0 : s.offset,
            rawSize: nobits ? 0 : Math.min(s.size, Math.max(0, r.length - s.offset)),
            exec: !!(s.flags & 4),
            read: true,
            write: !!(s.flags & 1),
        };
        sections.push(sec);
        secForSh.set(i, sec);
    });
    // No section headers (stripped): fall back to loadable segments.
    if (!sections.length && phoff && phnum && r.has(phoff, phnum * phentsize)) {
        for (let i = 0; i < phnum; i++) {
            const o = phoff + i * phentsize;
            if (r.u32(o) !== 1) continue; // PT_LOAD
            const flags = is64 ? r.u32(o + 4) : r.u32(o + 24);
            const offset = is64 ? r.u64(o + 8) : r.u32(o + 4);
            const vaddr = is64 ? r.u64(o + 16) : r.u32(o + 8);
            const filesz = is64 ? r.u64(o + 32) : r.u32(o + 16);
            const memsz = is64 ? r.u64(o + 40) : r.u32(o + 20);
            sections.push({ name: `LOAD${i}`, address: vaddr, size: memsz, offset, rawSize: Math.min(filesz, Math.max(0, r.length - offset)), exec: !!(flags & 1), read: !!(flags & 4), write: !!(flags & 2) });
        }
    }

    const arch: { arch: DisasmArch; bitness: 32 | 64 } | null = machine === 0x3e ? { arch: 'x64', bitness: 64 } : machine === 0x03 ? { arch: 'x86', bitness: 32 } : null;
    if (!arch) return { ok: false, format, machine: machineName, reason: `Disassembly is available for x86 and x64 only (this file targets ${machineName}).`, sections };

    const img: LoadedImage = {
        format,
        machine: machineName,
        ...arch,
        kind: rel ? 'object' : type === 3 ? 'library' : 'executable',
        imageBase: 0,
        entry: !rel && entry ? entry : null,
        sections,
        functions: new Map(),
        names: new Map(),
        relocs: new Map(),
        bytes: r.b,
        warnings: [],
    };

    // Symbols
    const symCache = new Map<number, { name: string; addr?: number }[]>();
    const readSyms = (idx: number): { name: string; addr?: number }[] => {
        if (symCache.has(idx)) return symCache.get(idx)!;
        const sh = shs[idx];
        const out: { name: string; addr?: number }[] = [];
        symCache.set(idx, out);
        if (!sh) return out;
        const strs = shs[sh.link];
        const ent = is64 ? 24 : 16;
        const n = Math.min(Math.floor(sh.size / ent), MAX_SYMBOLS);
        for (let i = 0; i < n; i++) {
            const o = sh.offset + i * ent;
            if (!r.has(o, ent)) break;
            const nameOff = r.u32(o);
            const value = is64 ? r.u64(o + 8) : r.u32(o + 4);
            const size = is64 ? r.u64(o + 16) : r.u32(o + 8);
            const info = r.u8(is64 ? o + 4 : o + 12);
            const shndx = r.u16(is64 ? o + 6 : o + 14);
            const name = strs ? r.cstr(strs.offset + nameOff, 1024) : '';
            const stype = info & 0xf;
            let addr: number | undefined;
            if (shndx > 0 && shndx < 0xff00) {
                if (rel) {
                    const sec = secForSh.get(shndx);
                    if (sec) addr = sec.address + value;
                } else addr = value;
            }
            out.push({ name, addr });
            if (addr == null || !name || stype === 4 /* FILE */ || stype === 3 /* SECTION */) continue;
            const sec = sectionAt(img, addr);
            if (stype === 2 && sec?.exec) addFunction(img.functions, { name, address: addr, size: size || undefined, source: 'symbol' });
            else if (stype === 1 || stype === 0) {
                if (!img.names.has(addr) && !name.startsWith('$')) img.names.set(addr, name);
            }
        }
        return out;
    };
    shs.forEach((s, i) => {
        if (s.type === 2 || s.type === 11) readSyms(i);
    });

    // PLT stubs: name them after their .rela.plt / .rel.plt symbol.
    const plt = shs.find((s) => s.name === '.plt');
    const pltSec = shs.find((s) => s.name === '.plt.sec');
    const relPlt = shs.find((s) => s.name === '.rela.plt' || s.name === '.rel.plt');
    if (relPlt && (plt || pltSec) && !rel) {
        const syms = readSyms(relPlt.link);
        const isRela = relPlt.type === 4;
        const ent = is64 ? (isRela ? 24 : 16) : isRela ? 12 : 8;
        const n = Math.min(Math.floor(relPlt.size / ent), 100_000);
        for (let i = 0; i < n; i++) {
            const o: number = relPlt.offset + i * ent;
            const info: number = is64 ? r.u64(o + 8) : r.u32(o + 4);
            const si = is64 ? Math.floor(info / 2 ** 32) : info >>> 8;
            const name = syms[si]?.name;
            if (!name) continue;
            const stub = pltSec ? pltSec.addr + i * 16 : plt!.addr + (i + 1) * 16;
            img.names.set(stub, `${name}@plt`);
        }
    }

    // Relocations of relocatable objects (.o): resolve call / rip-relative targets.
    if (rel) {
        shs.forEach((s) => {
            if (s.type !== 4 && s.type !== 9) return;
            const target = secForSh.get(s.info);
            if (!target) return;
            const syms = readSyms(s.link);
            const isRela = s.type === 4;
            const ent = is64 ? (isRela ? 24 : 16) : isRela ? 12 : 8;
            const n = Math.min(Math.floor(s.size / ent), 1_000_000);
            for (let i = 0; i < n; i++) {
                const o = s.offset + i * ent;
                const off = is64 ? r.u64(o) : r.u32(o);
                const info = is64 ? r.u64(o + 8) : r.u32(o + 4);
                const si = is64 ? Math.floor(info / 2 ** 32) : info >>> 8;
                const rtype = is64 ? info % 2 ** 32 : info & 0xff;
                const field = target.address + off;
                const fo = vaToOffset(img, field);
                const addend = isRela ? (is64 ? r.i64(o + 16) : r.i32(o + 8)) : fo >= 0 ? r.i32(fo) : 0;
                const sym = syms[si];
                if (!sym) continue;
                const pcrel = is64 ? rtype === 2 || rtype === 4 || rtype === 9 : rtype === 2 || rtype === 4;
                const sname = sym.name || sectionAt(img, sym.addr ?? -1)?.name || '?';
                const effAddend = pcrel ? addend + 4 : addend;
                img.relocs.set(field, { name: !sym.name && effAddend ? `${sname}+0x${effAddend.toString(16)}` : sname, target: sym.addr != null ? sym.addr + effAddend : undefined });
            }
        });
    }

    if (img.entry != null) addFunction(img.functions, { name: img.functions.get(img.entry)?.name ?? '_start', address: img.entry, source: 'entry' });
    return { ok: true, image: img };
}
