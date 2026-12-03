/**
 * "Dump" views of an executable: headers, sections (with entropy), imports / exports,
 * C++ type information (MSVC RTTI, Itanium vtables / symbols), debug directory, Rich header,
 * resources, and strings. Pure: works on bytes, independent of whether the CPU is supported
 * by the disassembler (an ARM64 PE still gets its headers and imports listed).
 */
import { Reader } from './image';
import { demangle, demangleMsvc } from './demangle';
import type { DisasmInfo, InfoExport, InfoField, InfoGroup, InfoImport, InfoResource, InfoRow, InfoSection, InfoString, InfoType } from './types';

interface Sec {
    name: string;
    va: number; // absolute virtual address
    vsize: number;
    off: number;
    raw: number;
    exec: boolean;
    write: boolean;
    read: boolean;
}

const hex = (n: number | bigint, pad = 0) => '0x' + n.toString(16).padStart(pad, '0');

export function entropy(b: Uint8Array, start: number, end: number): number {
    const n = Math.max(0, Math.min(end, b.length) - start);
    if (!n) return 0;
    const counts = new Uint32Array(256);
    for (let i = start; i < start + n; i++) counts[b[i]]++;
    let h = 0;
    for (const c of counts) {
        if (!c) continue;
        const p = c / n;
        h -= p * Math.log2(p);
    }
    return h;
}

function flags(v: number, names: [number, string][]): string {
    const out = names.filter(([bit]) => v & bit).map(([, n]) => n);
    return out.length ? out.join(' | ') : '0';
}

const date = (t: number) => (t > 0 && t < 0xfffffff0 ? new Date(t * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC') : String(t));

function vaToOff(secs: Sec[], va: number): number {
    for (const s of secs) if (va >= s.va && va < s.va + Math.max(s.vsize, s.raw)) return va - s.va < s.raw ? s.off + (va - s.va) : -1;
    return -1;
}

function secAtOff(secs: Sec[], off: number): Sec | undefined {
    return secs.find((s) => s.raw && off >= s.off && off < s.off + s.raw);
}

// ------------------------------------------------------------------ PE

const PE_MACHINE: Record<number, string> = { 0x14c: 'x86 (I386)', 0x8664: 'x64 (AMD64)', 0xaa64: 'ARM64', 0x1c0: 'ARM', 0x1c4: 'ARMv7 Thumb-2', 0xa641: 'ARM64EC', 0x200: 'IA-64' };
const SUBSYSTEM: Record<number, string> = { 1: 'Native', 2: 'Windows GUI', 3: 'Windows console', 7: 'POSIX console', 9: 'Windows CE GUI', 10: 'EFI application', 11: 'EFI boot service driver', 12: 'EFI runtime driver', 14: 'Xbox', 16: 'Windows boot application' };
const FILE_CHARS: [number, string][] = [
    [0x1, 'RELOCS_STRIPPED'], [0x2, 'EXECUTABLE_IMAGE'], [0x4, 'LINE_NUMS_STRIPPED'], [0x8, 'LOCAL_SYMS_STRIPPED'], [0x20, 'LARGE_ADDRESS_AWARE'],
    [0x100, '32BIT_MACHINE'], [0x200, 'DEBUG_STRIPPED'], [0x1000, 'SYSTEM'], [0x2000, 'DLL'], [0x4000, 'UP_SYSTEM_ONLY'],
];
const DLL_CHARS: [number, string][] = [
    [0x20, 'HIGH_ENTROPY_VA'], [0x40, 'DYNAMIC_BASE'], [0x80, 'FORCE_INTEGRITY'], [0x100, 'NX_COMPAT'], [0x200, 'NO_ISOLATION'], [0x400, 'NO_SEH'],
    [0x800, 'NO_BIND'], [0x1000, 'APPCONTAINER'], [0x2000, 'WDM_DRIVER'], [0x4000, 'GUARD_CF'], [0x8000, 'TERMINAL_SERVER_AWARE'],
];
const DIR_NAMES = ['Export', 'Import', 'Resource', 'Exception', 'Security', 'Base relocation', 'Debug', 'Architecture', 'Global ptr', 'TLS', 'Load config', 'Bound import', 'IAT', 'Delay import', 'CLR runtime', 'Reserved'];
const RES_TYPES: Record<number, string> = { 1: 'CURSOR', 2: 'BITMAP', 3: 'ICON', 4: 'MENU', 5: 'DIALOG', 6: 'STRING', 7: 'FONTDIR', 8: 'FONT', 9: 'ACCELERATOR', 10: 'RCDATA', 11: 'MESSAGETABLE', 12: 'GROUP_CURSOR', 14: 'GROUP_ICON', 16: 'VERSION', 17: 'DLGINCLUDE', 19: 'PLUGPLAY', 20: 'VXD', 21: 'ANICURSOR', 22: 'ANIICON', 23: 'HTML', 24: 'MANIFEST' };
const DEBUG_TYPES: Record<number, string> = { 1: 'COFF', 2: 'CodeView', 3: 'FPO', 4: 'Misc', 5: 'Exception', 6: 'Fixup', 9: 'Borland', 10: 'Reserved10', 11: 'CLSID', 12: 'VC_FEATURE', 13: 'POGO', 14: 'ILTCG', 16: 'Repro', 20: 'ExDllCharacteristics' };

interface PeCtx {
    r: Reader;
    secs: Sec[];
    imageBase: number;
    plus: boolean;
    dir: (i: number) => { rva: number; size: number };
    rvaOff: (rva: number) => number;
}

function field(name: string, value: string, offset: number, size: number, note?: string): InfoField {
    return { name, value, offset, size, note };
}

function peHeaders(r: Reader, pe: number): { groups: InfoGroup[]; ctx: PeCtx } {
    const groups: InfoGroup[] = [];
    groups.push({
        title: 'DOS header (IMAGE_DOS_HEADER)',
        fields: [
            field('e_magic', `${hex(r.u16(0), 4)}  "MZ"`, 0, 2),
            field('e_cblp', hex(r.u16(2)), 2, 2),
            field('e_cp', hex(r.u16(4)), 4, 2),
            field('e_crlc', hex(r.u16(6)), 6, 2),
            field('e_cparhdr', hex(r.u16(8)), 8, 2),
            field('e_ss:e_sp', `${hex(r.u16(14))}:${hex(r.u16(16))}`, 14, 4),
            field('e_cs:e_ip', `${hex(r.u16(22))}:${hex(r.u16(20))}`, 20, 4),
            field('e_lfarlc', hex(r.u16(24)), 24, 2),
            field('e_lfanew', hex(r.u32(60)), 60, 4, 'offset of the NT headers'),
        ],
    });
    const fh = pe + 4;
    const machine = r.u16(fh);
    const nsec = r.u16(fh + 2);
    const ts = r.u32(fh + 4);
    const optSize = r.u16(fh + 16);
    const chars = r.u16(fh + 18);
    groups.push({
        title: 'File header (IMAGE_FILE_HEADER)',
        fields: [
            field('Signature', `${hex(r.u32(pe), 8)}  "PE\\0\\0"`, pe, 4),
            field('Machine', `${hex(machine, 4)}  ${PE_MACHINE[machine] ?? 'unknown'}`, fh, 2),
            field('NumberOfSections', String(nsec), fh + 2, 2),
            field('TimeDateStamp', `${hex(ts, 8)}  ${date(ts)}`, fh + 4, 4, ts > 0x70000000 ? 'probably a reproducible-build hash, not a time' : undefined),
            field('PointerToSymbolTable', hex(r.u32(fh + 8)), fh + 8, 4),
            field('NumberOfSymbols', String(r.u32(fh + 12)), fh + 12, 4),
            field('SizeOfOptionalHeader', hex(optSize), fh + 16, 2),
            field('Characteristics', `${hex(chars, 4)}  ${flags(chars, FILE_CHARS)}`, fh + 18, 2),
        ],
    });
    const o = fh + 20;
    const magic = r.u16(o);
    const plus = magic === 0x20b;
    const imageBase = plus ? r.u64(o + 24) : r.u32(o + 28);
    const p = plus ? 16 : 0; // offset shift after BaseOfData / ImageBase for PE32+
    const u = (off: number, n: 4 | 8) => (n === 8 ? r.u64(off) : r.u32(off));
    const sub = r.u16(o + 68);
    const dllc = r.u16(o + 70);
    const optFields: InfoField[] = [
        field('Magic', `${hex(magic, 4)}  ${plus ? 'PE32+' : magic === 0x10b ? 'PE32' : magic === 0x107 ? 'ROM' : '?'}`, o, 2),
        field('LinkerVersion', `${r.u8(o + 2)}.${r.u8(o + 3)}`, o + 2, 2),
        field('SizeOfCode', hex(r.u32(o + 4)), o + 4, 4),
        field('SizeOfInitializedData', hex(r.u32(o + 8)), o + 8, 4),
        field('SizeOfUninitializedData', hex(r.u32(o + 12)), o + 12, 4),
        field('AddressOfEntryPoint', `${hex(r.u32(o + 16))}  (VA ${hex(imageBase + r.u32(o + 16))})`, o + 16, 4),
        field('BaseOfCode', hex(r.u32(o + 20)), o + 20, 4),
        ...(plus ? [] : [field('BaseOfData', hex(r.u32(o + 24)), o + 24, 4)]),
        field('ImageBase', hex(imageBase), plus ? o + 24 : o + 28, plus ? 8 : 4),
        field('SectionAlignment', hex(r.u32(o + 32)), o + 32, 4),
        field('FileAlignment', hex(r.u32(o + 36)), o + 36, 4),
        field('OperatingSystemVersion', `${r.u16(o + 40)}.${r.u16(o + 42)}`, o + 40, 4),
        field('ImageVersion', `${r.u16(o + 44)}.${r.u16(o + 46)}`, o + 44, 4),
        field('SubsystemVersion', `${r.u16(o + 48)}.${r.u16(o + 50)}`, o + 48, 4),
        field('SizeOfImage', hex(r.u32(o + 56)), o + 56, 4),
        field('SizeOfHeaders', hex(r.u32(o + 60)), o + 60, 4),
        field('CheckSum', hex(r.u32(o + 64), 8), o + 64, 4),
        field('Subsystem', `${sub}  ${SUBSYSTEM[sub] ?? ''}`, o + 68, 2),
        field('DllCharacteristics', `${hex(dllc, 4)}  ${flags(dllc, DLL_CHARS)}`, o + 70, 2),
        field('SizeOfStackReserve', hex(u(o + 72, plus ? 8 : 4)), o + 72, plus ? 8 : 4),
        field('SizeOfStackCommit', hex(u(o + 76 + (plus ? 4 : 0), plus ? 8 : 4)), o + 76 + (plus ? 4 : 0), plus ? 8 : 4),
        field('SizeOfHeapReserve', hex(u(o + 80 + (plus ? 8 : 0), plus ? 8 : 4)), o + 80 + (plus ? 8 : 0), plus ? 8 : 4),
        field('SizeOfHeapCommit', hex(u(o + 84 + (plus ? 12 : 0), plus ? 8 : 4)), o + 84 + (plus ? 12 : 0), plus ? 8 : 4),
        field('NumberOfRvaAndSizes', String(r.u32(o + 92 + p)), o + 92 + p, 4),
    ];
    groups.push({ title: `Optional header (IMAGE_OPTIONAL_HEADER${plus ? '64' : '32'})`, fields: optFields });

    const nDirs = Math.min(16, r.u32(o + 92 + p));
    const dirAt = o + 96 + p;
    const dir = (i: number) => (i < nDirs ? { rva: r.u32(dirAt + i * 8), size: r.u32(dirAt + i * 8 + 4) } : { rva: 0, size: 0 });

    const shAt = o + optSize;
    const symPtr = r.u32(fh + 8);
    const nsym = r.u32(fh + 12);
    const strtab = symPtr && nsym ? symPtr + nsym * 18 : 0;
    const secs: Sec[] = [];
    for (let i = 0; i < Math.min(nsec, 256); i++) {
        const s = shAt + i * 40;
        let name = r.fixed(s, 8);
        if (name.startsWith('/') && strtab) name = r.cstr(strtab + Number(name.slice(1)), 256) || name;
        const ch = r.u32(s + 36);
        secs.push({
            name,
            va: imageBase + r.u32(s + 12),
            vsize: r.u32(s + 8),
            off: r.u32(s + 20),
            raw: Math.min(r.u32(s + 16), Math.max(0, r.length - r.u32(s + 20))),
            exec: !!(ch & 0x20000000) || !!(ch & 0x20),
            read: !!(ch & 0x40000000),
            write: !!(ch & 0x80000000),
        });
    }
    const rvaOff = (rva: number) => (rva < r.u32(o + 60) ? rva : vaToOff(secs, imageBase + rva));
    groups.push({
        title: 'Data directories',
        columns: ['#', 'Directory', 'RVA', 'Size', 'Section'],
        rows: Array.from({ length: nDirs }, (_, i): InfoRow => {
            const d = dir(i);
            const off = i === 4 ? d.rva : rvaOff(d.rva); // Security directory holds a file offset
            const sec = i === 4 ? (d.rva ? '(file offset)' : '') : secs.find((s) => imageBase + d.rva >= s.va && imageBase + d.rva < s.va + Math.max(s.vsize, s.raw))?.name ?? '';
            return { cells: [String(i), DIR_NAMES[i] ?? '?', d.rva ? hex(d.rva) : '0', d.size ? hex(d.size) : '0', sec], offset: d.rva && off >= 0 ? off : undefined, size: d.size || undefined, address: d.rva && i !== 4 ? imageBase + d.rva : undefined };
        }),
        note: 'Double-click a row to select it in the hex view.',
    });
    return { groups, ctx: { r, secs, imageBase, plus, dir, rvaOff } };
}

function peImports(c: PeCtx): { imports: InfoImport[]; libraries: string[] } {
    const { r, plus, imageBase, rvaOff } = c;
    const imports: InfoImport[] = [];
    const libraries: string[] = [];
    const ptr = plus ? 8 : 4;
    const walk = (descRva: number, delay: boolean) => {
        let o = rvaOff(descRva);
        const step = delay ? 32 : 20;
        for (let n = 0; o >= 0 && n < 4096 && r.has(o, step); n++, o += step) {
            const nameRva = delay ? r.u32(o + 4) : r.u32(o + 12);
            const iat = delay ? r.u32(o + 12) : r.u32(o + 16);
            const int = delay ? r.u32(o + 16) : r.u32(o) || iat;
            if (!nameRva && !iat) break;
            const no = rvaOff(nameRva);
            const module = no >= 0 ? r.cstr(no, 256) : '?';
            libraries.push(delay ? `${module} (delay-load)` : module);
            let t = rvaOff(int);
            if (t < 0) continue;
            for (let i = 0; i < 65536; i++, t += ptr) {
                const lo = r.u32(t);
                const hi = plus ? r.u32(t + 4) : 0;
                if (!lo && !hi) break;
                const byOrdinal = plus ? !!(hi & 0x80000000) : !!(lo & 0x80000000);
                let name: string;
                let ordinal: number | undefined;
                if (byOrdinal) {
                    ordinal = lo & 0xffff;
                    name = `#${ordinal}`;
                } else {
                    const hn = rvaOff(lo & 0x7fffffff);
                    name = hn >= 0 ? r.cstr(hn + 2, 512) : '?';
                }
                imports.push({ module, name, address: imageBase + iat + i * ptr, ordinal });
                if (imports.length > 200_000) return;
            }
        }
    };
    const id = c.dir(1);
    if (id.rva) walk(id.rva, false);
    const dd = c.dir(13);
    if (dd.rva) walk(dd.rva, true);
    return { imports, libraries };
}

function peExports(c: PeCtx): InfoExport[] {
    const { r, imageBase, rvaOff } = c;
    const ed = c.dir(0);
    const out: InfoExport[] = [];
    if (!ed.rva || !ed.size) return out;
    const o = rvaOff(ed.rva);
    if (o < 0) return out;
    const base = r.u32(o + 16);
    const nFn = Math.min(r.u32(o + 20), 65536);
    const nNames = Math.min(r.u32(o + 24), 65536);
    const fns = rvaOff(r.u32(o + 28));
    const names = rvaOff(r.u32(o + 32));
    const ords = rvaOff(r.u32(o + 36));
    const named = new Map<number, string>();
    if (names >= 0 && ords >= 0)
        for (let i = 0; i < nNames; i++) {
            const no = rvaOff(r.u32(names + i * 4));
            if (no >= 0) named.set(r.u16(ords + i * 2), r.cstr(no, 512));
        }
    if (fns < 0) return out;
    for (let i = 0; i < nFn; i++) {
        const rva = r.u32(fns + i * 4);
        if (!rva) continue;
        const fwd = rva >= ed.rva && rva < ed.rva + ed.size;
        const fo = fwd ? rvaOff(rva) : -1;
        out.push({ name: named.get(i) ?? `ordinal_${base + i}`, address: fwd ? null : imageBase + rva, ordinal: base + i, forwarder: fwd && fo >= 0 ? r.cstr(fo, 256) : undefined });
    }
    return out;
}

function peDebug(c: PeCtx): InfoGroup[] {
    const { r, rvaOff } = c;
    const d = c.dir(6);
    const out: InfoGroup[] = [];
    if (!d.rva || !d.size) return out;
    const o = rvaOff(d.rva);
    if (o < 0) return out;
    const rows: InfoRow[] = [];
    for (let i = 0; i < Math.min(d.size / 28, 64); i++) {
        const e = o + i * 28;
        const type = r.u32(e + 12);
        const size = r.u32(e + 16);
        const ptr = r.u32(e + 24);
        rows.push({ cells: [DEBUG_TYPES[type] ?? String(type), hex(r.u32(e + 4), 8), `${r.u16(e + 8)}.${r.u16(e + 10)}`, hex(size), hex(ptr)], offset: ptr || undefined, size: size || undefined });
        if (type === 2 && ptr && r.has(ptr, 24)) {
            const sig = r.fixed(ptr, 4);
            if (sig === 'RSDS') {
                const g = r.b.subarray(ptr + 4, ptr + 20);
                const h = (a: number, b: number) => Array.from(g.subarray(a, b)).map((x) => x.toString(16).padStart(2, '0')).join('');
                const d1 = r.u32(ptr + 4).toString(16).padStart(8, '0');
                const d2 = r.u16(ptr + 8).toString(16).padStart(4, '0');
                const d3 = r.u16(ptr + 10).toString(16).padStart(4, '0');
                const guid = `{${d1}-${d2}-${d3}-${h(8, 10)}-${h(10, 16)}}`.toUpperCase();
                const age = r.u32(ptr + 20);
                const path = r.cstr(ptr + 24, 1024);
                out.push({
                    title: 'CodeView (PDB)',
                    fields: [
                        field('Signature', 'RSDS', ptr, 4),
                        field('GUID', guid, ptr + 4, 16),
                        field('Age', String(age), ptr + 20, 4),
                        field('PDB path', path, ptr + 24, path.length + 1),
                        field('Symbol server key', `${guid.replace(/[{}-]/g, '')}${age.toString(16).toUpperCase()}`, ptr + 4, 20, 'the folder name symbol servers use for this PDB'),
                    ],
                });
            } else if (sig === 'NB10') {
                out.push({ title: 'CodeView (PDB 2.0)', fields: [field('Signature', 'NB10', ptr, 4), field('Time stamp', date(r.u32(ptr + 8)), ptr + 8, 4), field('Age', String(r.u32(ptr + 12)), ptr + 12, 4), field('PDB path', r.cstr(ptr + 16, 1024), ptr + 16, 1)] });
            }
        }
    }
    out.unshift({ title: 'Debug directory', columns: ['Type', 'TimeDateStamp', 'Version', 'Size', 'File offset'], rows });
    return out;
}

/** The undocumented "Rich" header the MSVC linker leaves between the DOS stub and the PE header. */
function richHeader(r: Reader, pe: number): InfoGroup | null {
    let rich = -1;
    for (let o = 0x80; o + 8 <= pe; o += 4) if (r.u32(o) === 0x68636952) rich = o; // "Rich"
    if (rich < 0) return null;
    const key = r.u32(rich + 4);
    let start = -1;
    for (let o = rich - 4; o >= 0x40; o -= 4) {
        if ((r.u32(o) ^ key) >>> 0 === 0x536e6144) {
            // "DanS"
            start = o;
            break;
        }
    }
    if (start < 0) return null;
    const rows: InfoRow[] = [];
    for (let o = start + 16; o < rich; o += 8) {
        const comp = (r.u32(o) ^ key) >>> 0;
        const count = (r.u32(o + 4) ^ key) >>> 0;
        const prod = comp >>> 16;
        const build = comp & 0xffff;
        rows.push({ cells: [hex(prod, 4), String(build), String(count), richProduct(prod, build)], offset: o, size: 8 });
    }
    return { title: 'Rich header', columns: ['Product id', 'Build', 'Count', 'Toolset (approx.)'], rows, note: `XOR key ${hex(key, 8)} · build numbers identify the Visual Studio toolset` };
}

/** Rough toolset era from the product id range (ids grow with each Visual Studio release). */
function richProduct(prod: number, build: number): string {
    if (prod === 0 && build === 0) return 'unmarked objects';
    if (prod === 1) return 'imports';
    if (prod >= 0x0100) return 'VS 2015 or newer';
    if (prod >= 0x00e0) return 'VS 2013';
    if (prod >= 0x00c7) return 'VS 2012';
    if (prod >= 0x0098) return 'VS 2010';
    if (prod >= 0x0083) return 'VS 2008';
    return 'older toolset';
}

function peResources(c: PeCtx): InfoResource[] {
    const { r, rvaOff } = c;
    const d = c.dir(2);
    const out: InfoResource[] = [];
    if (!d.rva) return out;
    const root = rvaOff(d.rva);
    if (root < 0) return out;
    const nameAt = (off: number) => {
        const n = r.u16(root + off);
        let s = '';
        for (let i = 0; i < Math.min(n, 256); i++) s += String.fromCharCode(r.u16(root + off + 2 + i * 2));
        return s;
    };
    const entries = (dirOff: number) => {
        const o = root + dirOff;
        const n = Math.min(r.u16(o + 12) + r.u16(o + 14), 4096);
        const list: { id: string; num: number; child: number; isDir: boolean }[] = [];
        for (let i = 0; i < n; i++) {
            const e = o + 16 + i * 8;
            const nm = r.u32(e);
            const off = r.u32(e + 4);
            const named = !!(nm & 0x80000000);
            list.push({ id: named ? nameAt(nm & 0x7fffffff) : String(nm), num: named ? -1 : nm, child: off & 0x7fffffff, isDir: !!(off & 0x80000000) });
        }
        return list;
    };
    for (const t of entries(0)) {
        if (!t.isDir) continue;
        const type = t.num >= 0 ? (RES_TYPES[t.num] ?? `#${t.num}`) : t.id;
        for (const n of entries(t.child)) {
            const langs = n.isDir ? entries(n.child) : [{ ...n, num: 0 }];
            for (const l of langs) {
                if (l.isDir) continue;
                const de = root + l.child;
                const rva = r.u32(de);
                const size = r.u32(de + 4);
                const off = rvaOff(rva);
                if (off < 0) continue;
                let preview: string | undefined;
                if (type === 'MANIFEST' || type === 'HTML') preview = new TextDecoder().decode(r.b.subarray(off, off + Math.min(size, 4096))).replace(/\s+/g, ' ').slice(0, 400);
                else if (type === 'VERSION') preview = versionStrings(r, off, size);
                out.push({ type, name: n.num >= 0 ? `#${n.num}` : n.id, lang: l.num, offset: off, size, preview });
                if (out.length > 5000) return out;
            }
        }
    }
    return out;
}

/** Pulls `Key: Value` pairs out of a VS_VERSIONINFO blob (UTF-16 strings). */
function versionStrings(r: Reader, off: number, size: number): string {
    const keys = ['CompanyName', 'FileDescription', 'FileVersion', 'InternalName', 'LegalCopyright', 'OriginalFilename', 'ProductName', 'ProductVersion'];
    const text: string[] = [];
    let s = '';
    for (let i = 0; i + 1 < Math.min(size, 16384); i += 2) {
        const ch = r.u16(off + i);
        s += ch >= 32 && ch < 0xfffe ? String.fromCharCode(ch) : '\0';
    }
    const parts = s.split('\0').filter(Boolean);
    for (let i = 0; i < parts.length - 1; i++) if (keys.includes(parts[i])) text.push(`${parts[i]}: ${parts[i + 1]}`);
    return text.join(' · ');
}

// ------------------------------------------------------------------ MSVC RTTI

export function msvcRtti(b: Uint8Array, secs: Sec[], imageBase: number, x64: boolean, nameOf: (va: number) => string | undefined): InfoType[] {
    const r = new Reader(b);
    const types: InfoType[] = [];
    const data = secs.filter((s) => !s.exec && s.raw);
    const ptr = x64 ? 8 : 4;
    // TypeDescriptor: { void *pVFTable; void *spare; char name[] } with names like ".?AVPlayer@@".
    const tds = new Map<number, string>(); // TD VA -> raw name
    for (const s of data) {
        const end = s.off + s.raw;
        for (let o = s.off + 2 * ptr; o + 4 < end; o++) {
            if (b[o] !== 0x2e || b[o + 1] !== 0x3f || b[o + 2] !== 0x41) continue; // ".?A"
            const k = b[o + 3];
            if (k !== 0x56 && k !== 0x55 && k !== 0x54 && k !== 0x57) continue; // V U T W
            const name = r.cstr(o, 1024);
            if (!name.endsWith('@@') && !name.endsWith('@')) continue;
            const td = s.va + (o - s.off) - 2 * ptr;
            if ((td - s.va) % ptr !== 0 && x64) {
                /* TDs are pointer aligned; tolerate odd layouts anyway */
            }
            tds.set(td, name);
            o += name.length;
        }
    }
    if (!tds.size) return types;
    // Complete Object Locators: { sig, offset, cdOffset, pTypeDescriptor, pClassDescriptor, [pSelf] }
    const cols = new Map<number, { td: number; offset: number; chd: number }>();
    const tdRef = (v: number) => (x64 ? imageBase + v : v);
    for (const s of data) {
        const end = s.off + s.raw;
        for (let o = s.off; o + (x64 ? 24 : 20) <= end; o += 4) {
            const sig = r.u32(o);
            if (sig !== (x64 ? 1 : 0)) continue;
            const td = tdRef(r.u32(o + 12));
            if (!tds.has(td)) continue;
            const va = s.va + (o - s.off);
            if (x64 && imageBase + r.u32(o + 20) !== va) continue;
            cols.set(va, { td, offset: r.u32(o + 4), chd: tdRef(r.u32(o + 16)) });
        }
    }
    // vftables: the pointer right before each vftable points at its COL.
    const isCode = (va: number) => secs.some((s) => s.exec && va >= s.va && va < s.va + Math.max(s.vsize, s.raw));
    const vtByTd = new Map<number, InfoType['vtables']>();
    for (const s of data) {
        const end = s.off + s.raw;
        for (let o = s.off; o + 2 * ptr <= end; o += ptr) {
            const v = x64 ? r.u64(o) : r.u32(o);
            const col = cols.get(v);
            if (!col) continue;
            const vt = s.va + (o - s.off) + ptr;
            const methods: { address: number; name: string }[] = [];
            for (let m = o + ptr; m + ptr <= end && methods.length < 512; m += ptr) {
                const f = x64 ? r.u64(m) : r.u32(m);
                if (!isCode(f)) break;
                if (methods.length && cols.has(x64 ? r.u64(m) : r.u32(m))) break;
                methods.push({ address: f, name: nameOf(f) ?? `sub_${f.toString(16)}` });
            }
            const list = vtByTd.get(col.td) ?? [];
            list.push({ address: vt, offset: col.offset, methods });
            vtByTd.set(col.td, list);
        }
    }
    // Base classes from the Class Hierarchy Descriptor.
    const basesOf = (chd: number): string[] => {
        const o = vaToOff(secs, chd);
        if (o < 0) return [];
        const n = Math.min(r.u32(o + 8), 64);
        const arr = vaToOff(secs, tdRef(r.u32(o + 12)));
        if (arr < 0) return [];
        const out: string[] = [];
        for (let i = 1; i < n; i++) {
            const bcd = vaToOff(secs, tdRef(r.u32(arr + i * 4)));
            if (bcd < 0) continue;
            const td = tdRef(r.u32(bcd));
            const nm = tds.get(td);
            if (nm) out.push((demangleMsvc(nm) ?? nm).replace(/^(class|struct) /, ''));
        }
        return out;
    };
    const chdByTd = new Map<number, number>();
    for (const c of cols.values()) if (!chdByTd.has(c.td) || c.offset === 0) chdByTd.set(c.td, c.chd);
    for (const [td, raw] of tds) {
        const pretty = demangleMsvc(raw) ?? raw;
        const kind = pretty.startsWith('struct ') ? 'struct' : 'class';
        const chd = chdByTd.get(td);
        types.push({
            kind,
            name: pretty.replace(/^(class|struct|union|enum) /, ''),
            raw,
            source: 'msvc-rtti',
            address: td,
            bases: chd != null ? basesOf(chd) : undefined,
            vtables: (vtByTd.get(td) ?? []).sort((a, b) => a.offset - b.offset),
        });
    }
    types.sort((a, b) => b.vtables.length - a.vtables.length || a.name.localeCompare(b.name));
    return types;
}

// ------------------------------------------------------------------ Itanium (GCC / Clang) via symbols

export function itaniumTypes(symbols: { name: string; addr: number }[], secs: Sec[], b: Uint8Array, x64: boolean, nameOf: (va: number) => string | undefined): InfoType[] {
    const r = new Reader(b);
    const ptr = x64 ? 8 : 4;
    const isCode = (va: number) => secs.some((s) => s.exec && va >= s.va && va < s.va + Math.max(s.vsize, s.raw));
    const byClass = new Map<string, InfoType>();
    const get = (name: string, raw: string) => {
        let t = byClass.get(name);
        if (!t) byClass.set(name, (t = { kind: 'class', name, raw, source: 'symbols', vtables: [] }));
        return t;
    };
    for (const s of symbols) {
        const m = /^_+ZTV(.+)$/.exec(s.name);
        if (m) {
            const pretty = demangle(s.name).replace(/^vtable for /, '');
            const t = get(pretty, s.name);
            t.source = 'itanium-rtti';
            t.address = s.addr;
            // { offset_to_top, typeinfo*, fn0, fn1, ... }
            const o = vaToOff(secs, s.addr);
            const methods: { address: number; name: string }[] = [];
            if (o >= 0)
                for (let k = o + 2 * ptr; methods.length < 512 && r.has(k, ptr); k += ptr) {
                    const f = x64 ? r.u64(k) : r.u32(k);
                    if (!isCode(f)) break;
                    methods.push({ address: f, name: nameOf(f) ?? `sub_${f.toString(16)}` });
                }
            t.vtables.push({ address: s.addr + 2 * ptr, offset: 0, methods });
            continue;
        }
        // Methods: "ns::Class::method" groups under "ns::Class".
        const d = demangle(s.name);
        if (d === s.name || !s.name.startsWith('_Z') || !isCode(s.addr)) continue;
        const parts = d.split('::');
        if (parts.length < 2) continue;
        const cls = parts.slice(0, -1).join('::');
        if (cls === 'std' || cls.startsWith('std::') || cls.startsWith('__')) continue;
        const t = get(cls, s.name);
        if (t.source === 'symbols') t.kind = 'symbol-class';
        const vt = t.vtables.find((v) => v.offset === -1) ?? (t.vtables.push({ address: 0, offset: -1, methods: [] }), t.vtables[t.vtables.length - 1]);
        if (vt.methods.length < 1000) vt.methods.push({ address: s.addr, name: d });
    }
    return [...byClass.values()].filter((t) => t.vtables.some((v) => v.methods.length)).sort((a, b) => (a.source === b.source ? a.name.localeCompare(b.name) : a.source === 'itanium-rtti' ? -1 : 1));
}

// ------------------------------------------------------------------ strings

/** Drops runs of padding (spaces, one repeated character) that are not text. */
function meaningful(text: string, minLen: number): boolean {
    const t = text.trim();
    if (t.length < minLen || !/[A-Za-z0-9]/.test(t)) return false;
    return !/^(.)\1*$/.test(t);
}

export function findStrings(b: Uint8Array, secs: Sec[], minLen = 5, max = 60_000, onlySections = true, includeCode = false): { strings: InfoString[]; truncated: boolean } {
    const out: InfoString[] = [];
    const ranges = onlySections && secs.length ? secs.filter((s) => s.raw && (includeCode || !s.exec)).map((s) => [s.off, s.off + s.raw, s] as const) : [[0, b.length, undefined] as const];
    const printable = (c: number) => (c >= 0x20 && c < 0x7f) || c === 9;
    for (const [start, end, sec] of ranges) {
        // ASCII / UTF-8-ish
        let i = start;
        while (i < end) {
            if (!printable(b[i])) {
                i++;
                continue;
            }
            let j = i;
            while (j < end && printable(b[j])) j++;
            if (j - i >= minLen) {
                let text = '';
                for (let k = i; k < Math.min(j, i + 2048); k++) text += String.fromCharCode(b[k]);
                if (!meaningful(text, minLen)) {
                    i = j + 1;
                    continue;
                }
                out.push({ offset: i, address: sec ? sec.va + (i - sec.off) : null, length: j - i, encoding: 'ascii', section: sec?.name ?? '', text });
                if (out.length >= max) return { strings: out, truncated: true };
            }
            i = j + 1;
        }
        // UTF-16LE (ASCII range only: the common case for Windows resources and wide literals)
        for (const align of [0, 1]) {
            let k = start + align;
            while (k + 1 < end) {
                if (!(printable(b[k]) && b[k + 1] === 0)) {
                    k += 2;
                    continue;
                }
                let j = k;
                while (j + 1 < end && printable(b[j]) && b[j + 1] === 0) j += 2;
                const n = (j - k) / 2;
                if (n >= minLen) {
                    let text = '';
                    for (let q = k; q < Math.min(j, k + 4096); q += 2) text += String.fromCharCode(b[q]);
                    if (!meaningful(text, minLen)) {
                        k = j + 2;
                        continue;
                    }
                    out.push({ offset: k, address: sec ? sec.va + (k - sec.off) : null, length: n, encoding: 'utf16', section: sec?.name ?? '', text });
                    if (out.length >= max) return { strings: out, truncated: true };
                }
                k = j + 2;
            }
        }
    }
    out.sort((a, b2) => a.offset - b2.offset);
    return { strings: out, truncated: false };
}

// ------------------------------------------------------------------ ELF

const ELF_TYPES: Record<number, string> = { 0: 'NONE', 1: 'REL (relocatable)', 2: 'EXEC (executable)', 3: 'DYN (shared object / PIE)', 4: 'CORE' };
const PT: Record<number, string> = { 0: 'NULL', 1: 'LOAD', 2: 'DYNAMIC', 3: 'INTERP', 4: 'NOTE', 5: 'SHLIB', 6: 'PHDR', 7: 'TLS', 0x6474e550: 'GNU_EH_FRAME', 0x6474e551: 'GNU_STACK', 0x6474e552: 'GNU_RELRO', 0x6474e553: 'GNU_PROPERTY' };
const ELF_MACH: Record<number, string> = { 3: 'x86', 0x3e: 'x86-64', 0x28: 'ARM', 0xb7: 'AArch64', 0xf3: 'RISC-V', 8: 'MIPS', 0x14: 'PowerPC', 0x15: 'PowerPC64' };

interface ElfParsed {
    groups: InfoGroup[];
    secs: Sec[];
    symbols: { name: string; addr: number }[];
    imports: InfoImport[];
    exports: InfoExport[];
    libraries: string[];
}

function parseElf(r: Reader): ElfParsed {
    const is64 = r.u8(4) === 2;
    const le = r.u8(5) === 1;
    const groups: InfoGroup[] = [];
    const u = (o: number, n64: boolean) => (n64 ? r.u64(o) : r.u32(o));
    const type = r.u16(16);
    const mach = r.u16(18);
    const entry = u(24, is64);
    const phoff = is64 ? r.u64(32) : r.u32(28);
    const shoff = is64 ? r.u64(40) : r.u32(32);
    const phentsize = r.u16(is64 ? 54 : 42);
    const phnum = r.u16(is64 ? 56 : 44);
    const shentsize = r.u16(is64 ? 58 : 46);
    const shnum = r.u16(is64 ? 60 : 48);
    const shstrndx = r.u16(is64 ? 62 : 50);
    const osabi = r.u8(7);
    groups.push({
        title: `ELF header (Elf${is64 ? 64 : 32}_Ehdr)`,
        fields: [
            field('e_ident[EI_MAG]', '7f 45 4c 46  "\\x7fELF"', 0, 4),
            field('EI_CLASS', is64 ? '2  ELFCLASS64' : '1  ELFCLASS32', 4, 1),
            field('EI_DATA', le ? '1  little-endian' : '2  big-endian', 5, 1),
            field('EI_VERSION', String(r.u8(6)), 6, 1),
            field('EI_OSABI', `${osabi}  ${osabi === 0 ? 'System V' : osabi === 3 ? 'Linux' : osabi === 9 ? 'FreeBSD' : ''}`, 7, 1),
            field('e_type', `${type}  ${ELF_TYPES[type] ?? ''}`, 16, 2),
            field('e_machine', `${hex(mach)}  ${ELF_MACH[mach] ?? ''}`, 18, 2),
            field('e_version', String(r.u32(20)), 20, 4),
            field('e_entry', hex(entry), 24, is64 ? 8 : 4),
            field('e_phoff', hex(phoff), is64 ? 32 : 28, is64 ? 8 : 4),
            field('e_shoff', hex(shoff), is64 ? 40 : 32, is64 ? 8 : 4),
            field('e_flags', hex(r.u32(is64 ? 48 : 36)), is64 ? 48 : 36, 4),
            field('e_ehsize', String(r.u16(is64 ? 52 : 40)), is64 ? 52 : 40, 2),
            field('e_phentsize / e_phnum', `${phentsize} / ${phnum}`, is64 ? 54 : 42, 4),
            field('e_shentsize / e_shnum', `${shentsize} / ${shnum}`, is64 ? 58 : 46, 4),
            field('e_shstrndx', String(shstrndx), is64 ? 62 : 50, 2),
        ],
    });
    // program headers
    const phRows: InfoRow[] = [];
    let interp = '';
    for (let i = 0; i < Math.min(phnum, 256) && phoff; i++) {
        const o = phoff + i * phentsize;
        const pt = r.u32(o);
        const fl = is64 ? r.u32(o + 4) : r.u32(o + 24);
        const off = is64 ? r.u64(o + 8) : r.u32(o + 4);
        const va = is64 ? r.u64(o + 16) : r.u32(o + 8);
        const fsz = is64 ? r.u64(o + 32) : r.u32(o + 16);
        const msz = is64 ? r.u64(o + 40) : r.u32(o + 20);
        const perm = `${fl & 4 ? 'R' : '-'}${fl & 2 ? 'W' : '-'}${fl & 1 ? 'X' : '-'}`;
        if (pt === 3) interp = r.cstr(off, 256);
        phRows.push({ cells: [PT[pt] ?? hex(pt), hex(off), hex(va), hex(fsz), hex(msz), perm], offset: fsz ? off : undefined, size: fsz || undefined, address: va || undefined });
    }
    if (phRows.length) groups.push({ title: 'Program headers', columns: ['Type', 'Offset', 'VirtAddr', 'FileSize', 'MemSize', 'Flags'], rows: phRows, note: interp ? `Interpreter: ${interp}` : undefined });

    interface Sh {
        name: string;
        type: number;
        flags: number;
        addr: number;
        offset: number;
        size: number;
        link: number;
        entsize: number;
    }
    const shs: Sh[] = [];
    if (shoff && shnum && r.has(shoff, shnum * shentsize)) {
        const raw = (i: number) => {
            const o = shoff + i * shentsize;
            return is64
                ? { nameOff: r.u32(o), type: r.u32(o + 4), flags: r.u64(o + 8), addr: r.u64(o + 16), offset: r.u64(o + 24), size: r.u64(o + 32), link: r.u32(o + 40), entsize: r.u64(o + 56) }
                : { nameOff: r.u32(o), type: r.u32(o + 4), flags: r.u32(o + 8), addr: r.u32(o + 12), offset: r.u32(o + 16), size: r.u32(o + 20), link: r.u32(o + 24), entsize: r.u32(o + 36) };
        };
        const strSh = shstrndx < shnum ? raw(shstrndx) : null;
        for (let i = 0; i < shnum; i++) {
            const s = raw(i);
            shs.push({ ...s, name: strSh ? r.cstr(strSh.offset + s.nameOff, 256) : '' });
        }
    }
    const rel = type === 1;
    let cursor = 0;
    const secs: Sec[] = [];
    for (const s of shs) {
        if (!(s.flags & 2) || !s.size) continue;
        let va = s.addr;
        if (rel) {
            cursor = Math.ceil(cursor / 16) * 16;
            va = cursor;
            cursor += s.size;
        }
        secs.push({ name: s.name, va, vsize: s.size, off: s.type === 8 ? 0 : s.offset, raw: s.type === 8 ? 0 : Math.min(s.size, Math.max(0, r.length - s.offset)), exec: !!(s.flags & 4), write: !!(s.flags & 1), read: true });
    }
    const symbols: { name: string; addr: number }[] = [];
    const imports: InfoImport[] = [];
    const exports: InfoExport[] = [];
    const libraries: string[] = [];
    const symTab = (sh: Sh, dyn: boolean) => {
        const strs = shs[sh.link];
        const ent = is64 ? 24 : 16;
        const n = Math.min(Math.floor(sh.size / ent), 400_000);
        for (let i = 1; i < n; i++) {
            const o = sh.offset + i * ent;
            if (!r.has(o, ent)) break;
            const name = strs ? r.cstr(strs.offset + r.u32(o), 1024) : '';
            const value = is64 ? r.u64(o + 8) : r.u32(o + 4);
            const info = r.u8(is64 ? o + 4 : o + 12);
            const shndx = r.u16(is64 ? o + 6 : o + 14);
            const bind = info >> 4;
            const st = info & 0xf;
            if (!name) continue;
            if (!rel && shndx > 0 && shndx < 0xff00) symbols.push({ name, addr: value });
            if (dyn) {
                if (shndx === 0) imports.push({ module: '', name: demangle(name), address: null });
                else if (bind >= 1 && (st === 1 || st === 2)) exports.push({ name: demangle(name), address: value });
            }
        }
    };
    for (const s of shs) if (s.type === 11) symTab(s, true);
    for (const s of shs) if (s.type === 2) symTab(s, !shs.some((x) => x.type === 11) && false);
    // PLT addresses for imports
    const plt = shs.find((s) => s.name === '.plt.sec') ?? shs.find((s) => s.name === '.plt');
    const relPlt = shs.find((s) => s.name === '.rela.plt' || s.name === '.rel.plt');
    if (plt && relPlt) {
        const dynsym = shs[relPlt.link];
        const strs = dynsym ? shs[dynsym.link] : undefined;
        const isRela = relPlt.type === 4;
        const ent = is64 ? (isRela ? 24 : 16) : isRela ? 12 : 8;
        const sent = is64 ? 24 : 16;
        const sec = plt.name === '.plt.sec';
        for (let i = 0; i < Math.min(relPlt.size / ent, 100_000); i++) {
            const o = relPlt.offset + i * ent;
            const info = is64 ? r.u64(o + 8) : r.u32(o + 4);
            const si = is64 ? Math.floor(info / 2 ** 32) : info >>> 8;
            const nm = dynsym && strs ? r.cstr(strs.offset + r.u32(dynsym.offset + si * sent), 1024) : '';
            const imp = imports.find((x) => x.name === demangle(nm) && x.address == null);
            if (imp) imp.address = sec ? plt.addr + i * 16 : plt.addr + (i + 1) * 16;
        }
    }
    // DT_NEEDED
    const dyn = shs.find((s) => s.type === 6);
    if (dyn) {
        const strs = shs[dyn.link];
        const ent = is64 ? 16 : 8;
        for (let i = 0; i < Math.min(dyn.size / ent, 4096); i++) {
            const o = dyn.offset + i * ent;
            const tag = is64 ? r.u64(o) : r.u32(o);
            if (tag === 0) break;
            if (tag === 1 && strs) libraries.push(r.cstr(strs.offset + (is64 ? r.u64(o + 8) : r.u32(o + 4)), 256));
        }
    }
    if (shs.length)
        groups.push({
            title: 'Section headers',
            columns: ['#', 'Name', 'Type', 'Address', 'Offset', 'Size', 'Flags'],
            rows: shs.map((s, i) => ({
                cells: [String(i), s.name, String(s.type), hex(s.addr), hex(s.offset), hex(s.size), `${s.flags & 2 ? 'A' : ''}${s.flags & 1 ? 'W' : ''}${s.flags & 4 ? 'X' : ''}`],
                offset: s.type !== 8 && s.size ? s.offset : undefined,
                size: s.type !== 8 && s.size ? s.size : undefined,
            })),
        });
    return { groups, secs, symbols, imports, exports, libraries };
}

// ------------------------------------------------------------------ entry point

export interface InfoOptions {
    nameOf?: (va: number) => string | undefined;
    /** Symbols of the analysed image (name, address), used for Itanium type grouping. */
    symbols?: { name: string; addr: number }[];
}

export interface InfoContext {
    secs: Sec[];
    imageBase: number;
}

export function buildInfo(b: Uint8Array, opts: InfoOptions = {}): { info: DisasmInfo; ctx: InfoContext } {
    const r = new Reader(b);
    const nameOf = opts.nameOf ?? (() => undefined);
    const secInfo = (secs: Sec[]): InfoSection[] =>
        secs.map((s) => ({ name: s.name, address: s.va, size: s.vsize, offset: s.off, rawSize: s.raw, perms: `${s.read ? 'R' : '-'}${s.write ? 'W' : '-'}${s.exec ? 'X' : '-'}`, entropy: entropy(b, s.off, s.off + s.raw) }));
    const warnings: string[] = [];
    if (r.u16(0) === 0x5a4d) {
        const pe = r.u32(60);
        if (r.u32(pe) === 0x4550) {
            const { groups, ctx } = peHeaders(r, pe);
            const { imports, libraries } = peImports(ctx);
            const exports = peExports(ctx);
            const machine = r.u16(pe + 4);
            let types: InfoType[] = [];
            try {
                types = msvcRtti(b, ctx.secs, ctx.imageBase, ctx.plus, nameOf);
                if (opts.symbols?.length) types.push(...itaniumTypes(opts.symbols, ctx.secs, b, ctx.plus, nameOf));
            } catch (e) {
                warnings.push(`Type recovery failed: ${(e as Error).message}`);
            }
            void machine;
            return {
                info: { ok: true, format: ctx.plus ? 'PE32+' : 'PE32', headers: groups, sections: secInfo(ctx.secs), imports, exports, libraries: [...new Set(libraries)], types, debug: peDebug(ctx), rich: richHeader(r, pe), resources: peResources(ctx), warnings },
                ctx: { secs: ctx.secs, imageBase: ctx.imageBase },
            };
        }
    }
    if (r.u32(0) === 0x464c457f) {
        const e = parseElf(r);
        const types = itaniumTypes(e.symbols, e.secs, b, r.u8(4) === 2, nameOf);
        return {
            info: { ok: true, format: r.u8(4) === 2 ? 'ELF64' : 'ELF32', headers: e.groups, sections: secInfo(e.secs), imports: e.imports, exports: e.exports, libraries: e.libraries, types, debug: [], rich: null, resources: [], warnings },
            ctx: { secs: e.secs, imageBase: 0 },
        };
    }
    // COFF object
    const machine = r.u16(0);
    const bigobj = r.u16(0) === 0 && r.u16(2) === 0xffff;
    if (PE_MACHINE[machine] || bigobj) {
        const nsec = bigobj ? r.u32(44) : r.u16(2);
        const symPtr = bigobj ? r.u32(48) : r.u32(8);
        const nsym = bigobj ? r.u32(52) : r.u32(12);
        const hdr = bigobj ? 56 : 20;
        const fields: InfoField[] = bigobj
            ? [field('Sig1 / Sig2', '0x0000 / 0xffff', 0, 4), field('Version', String(r.u16(4)), 4, 2), field('Machine', `${hex(r.u16(6), 4)} ${PE_MACHINE[r.u16(6)] ?? ''}`, 6, 2), field('TimeDateStamp', date(r.u32(8)), 8, 4), field('NumberOfSections', String(nsec), 44, 4), field('PointerToSymbolTable', hex(symPtr), 48, 4), field('NumberOfSymbols', String(nsym), 52, 4)]
            : [field('Machine', `${hex(machine, 4)}  ${PE_MACHINE[machine]}`, 0, 2), field('NumberOfSections', String(nsec), 2, 2), field('TimeDateStamp', `${hex(r.u32(4), 8)}  ${date(r.u32(4))}`, 4, 4), field('PointerToSymbolTable', hex(symPtr), 8, 4), field('NumberOfSymbols', String(nsym), 12, 4), field('SizeOfOptionalHeader', String(r.u16(16)), 16, 2), field('Characteristics', hex(r.u16(18), 4), 18, 2)];
        const strtab = symPtr + nsym * (bigobj ? 20 : 18);
        const secs: Sec[] = [];
        const rows: InfoRow[] = [];
        let cursor = 0;
        for (let i = 0; i < Math.min(nsec, 65536); i++) {
            const s = hdr + i * 40;
            let name = r.fixed(s, 8);
            if (name.startsWith('/')) name = r.cstr(strtab + Number(name.slice(1)), 256) || name;
            const raw = r.u32(s + 16);
            const ptr = r.u32(s + 20);
            const ch = r.u32(s + 36);
            cursor = Math.ceil(cursor / 16) * 16;
            secs.push({ name, va: cursor, vsize: raw, off: ptr, raw: ch & 0x80 ? 0 : Math.min(raw, Math.max(0, r.length - ptr)), exec: !!(ch & 0x20000000), read: !!(ch & 0x40000000), write: !!(ch & 0x80000000) });
            cursor += Math.max(raw, 1);
            rows.push({ cells: [String(i + 1), name, hex(raw), hex(ptr), String(r.u16(s + 32)), hex(ch, 8)], offset: raw && ptr ? ptr : undefined, size: raw || undefined });
        }
        return {
            info: {
                ok: true,
                format: bigobj ? 'COFF object (bigobj)' : 'COFF object',
                headers: [{ title: bigobj ? 'ANON_OBJECT_HEADER_BIGOBJ' : 'File header (IMAGE_FILE_HEADER)', fields }, { title: 'Section headers', columns: ['#', 'Name', 'Size', 'Raw ptr', 'Relocs', 'Characteristics'], rows }],
                sections: secInfo(secs),
                imports: [],
                exports: [],
                libraries: [],
                types: opts.symbols?.length ? itaniumTypes(opts.symbols, secs, b, machine === 0x8664, nameOf) : [],
                debug: [],
                rich: null,
                resources: [],
                warnings,
            },
            ctx: { secs, imageBase: 0 },
        };
    }
    return { info: { ok: false, reason: 'Not a PE, ELF or COFF file.' }, ctx: { secs: [], imageBase: 0 } };
}

export type { Sec as InfoSec };
export { vaToOff as infoVaToOffset, secAtOff };
