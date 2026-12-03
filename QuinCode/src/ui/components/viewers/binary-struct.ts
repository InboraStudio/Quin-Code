/**
 * Tiny C struct parser + decoder for the binary viewer's struct inspector. Supports the integer,
 * float, char and Windows typedef names, fixed-size arrays, nested structs defined earlier in the
 * same text, `#pragma pack(N)`, and pointers (8 bytes, or 4 with `#pragma ptr32`). Little-endian.
 */

export interface StructField {
    name: string;
    type: string;
    offset: number;
    size: number;
    value: string;
    children?: StructField[];
}

export type StructResult = { ok: true; name: string; size: number; fields: StructField[] } | { ok: false; error: string; line?: number };

interface Prim {
    size: number;
    kind: 'u' | 'i' | 'f' | 'char' | 'wchar' | 'bool' | 'ptr';
}

const PRIMS: Record<string, Prim> = {};
const def = (names: string[], p: Prim) => names.forEach((n) => (PRIMS[n] = p));
def(['uint8_t', 'u8', 'BYTE', 'UCHAR', 'uchar', 'unsigned char', 'BOOLEAN'], { size: 1, kind: 'u' });
def(['int8_t', 'i8', 'signed char', 'CHAR_'], { size: 1, kind: 'i' });
def(['char', 'CHAR'], { size: 1, kind: 'char' });
def(['bool', '_Bool'], { size: 1, kind: 'bool' });
def(['uint16_t', 'u16', 'WORD', 'USHORT', 'unsigned short', 'ushort'], { size: 2, kind: 'u' });
def(['int16_t', 'i16', 'SHORT', 'short'], { size: 2, kind: 'i' });
def(['wchar_t', 'WCHAR', 'char16_t'], { size: 2, kind: 'wchar' });
def(['uint32_t', 'u32', 'DWORD', 'ULONG', 'UINT', 'unsigned int', 'unsigned', 'unsigned long', 'uint'], { size: 4, kind: 'u' });
def(['int32_t', 'i32', 'LONG', 'INT', 'int', 'long', 'BOOL', 'signed int'], { size: 4, kind: 'i' });
def(['uint64_t', 'u64', 'QWORD', 'ULONGLONG', 'DWORD64', 'ULONG64', 'unsigned long long', 'size_t', 'uintptr_t'], { size: 8, kind: 'u' });
def(['int64_t', 'i64', 'LONGLONG', 'LONG64', 'long long', 'ssize_t', 'intptr_t', 'ptrdiff_t'], { size: 8, kind: 'i' });
def(['float', 'f32'], { size: 4, kind: 'f' });
def(['double', 'f64'], { size: 8, kind: 'f' });

interface Member {
    name: string;
    type: string;
    ptr: boolean;
    dims: number[];
}

interface Def {
    name: string;
    members: Member[];
    pack: number;
    ptrSize: number;
}

function stripComments(src: string) {
    return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
}

export function parseStructs(src: string): { defs: Def[]; error?: string; line?: number } {
    const text = stripComments(src);
    const defs: Def[] = [];
    let pack = 0;
    let ptrSize = 8;
    const lineAt = (i: number) => text.slice(0, i).split('\n').length;
    const re = /#pragma\s+pack\s*\(\s*(?:push\s*,\s*)?(\d*)\s*\)|#pragma\s+ptr(32|64)|(?:typedef\s+)?struct\s+(\w+)?\s*\{([\s\S]*?)\}\s*(\w*)\s*;/g;
    let m: RegExpExecArray | null;
    let consumed = 0;
    while ((m = re.exec(text))) {
        const between = text.slice(consumed, m.index).trim();
        if (between && !/^#/.test(between)) return { defs, error: `Unexpected text: "${between.slice(0, 40)}"`, line: lineAt(consumed + text.slice(consumed).indexOf(between)) };
        consumed = m.index + m[0].length;
        if (m[0].startsWith('#pragma') && m[0].includes('pack')) {
            pack = m[1] ? Number(m[1]) : 0;
            continue;
        }
        if (m[2]) {
            ptrSize = m[2] === '32' ? 4 : 8;
            continue;
        }
        const name = m[3] || m[5];
        if (!name) return { defs, error: 'A struct needs a name.', line: lineAt(m.index) };
        const members: Member[] = [];
        const bodyStart = m.index + m[0].indexOf('{') + 1;
        for (const declRaw of m[4].split(';')) {
            const decl = declRaw.trim().replace(/\s+/g, ' ');
            if (!decl) continue;
            const dm = /^((?:const |volatile |struct |unsigned |signed )*[A-Za-z_]\w*(?: (?:long|int|char|short))*)\s*(.*)$/.exec(decl);
            if (!dm) return { defs, error: `Cannot read "${decl}"`, line: lineAt(bodyStart + m[4].indexOf(declRaw.trim())) };
            const type = dm[1].replace(/^(const |volatile |struct )+/, '').trim();
            for (const part of dm[2].split(',')) {
                const pm = /^(\*?)\s*([A-Za-z_]\w*)\s*((?:\[\s*(?:0x[0-9a-fA-F]+|\d+)\s*\]\s*)*)$/.exec(part.trim());
                if (!pm) return { defs, error: `Cannot read member "${part.trim()}" of ${name}`, line: lineAt(bodyStart + m[4].indexOf(declRaw.trim())) };
                const dims = [...pm[3].matchAll(/\[\s*(0x[0-9a-fA-F]+|\d+)\s*\]/g)].map((d) => Number(d[1]));
                if (!pm[1] && !PRIMS[type] && !defs.some((d) => d.name === type)) return { defs, error: `Unknown type "${type}"`, line: lineAt(bodyStart + m[4].indexOf(declRaw.trim())) };
                if (dims.some((d) => d <= 0 || d > 65536)) return { defs, error: `Bad array size in ${pm[2]}`, line: lineAt(bodyStart) };
                members.push({ name: pm[2], type, ptr: pm[1] === '*', dims });
            }
        }
        defs.push({ name, members, pack, ptrSize });
    }
    const rest = text.slice(consumed).trim();
    if (rest && !/^#/.test(rest)) return { defs, error: `Unexpected text: "${rest.slice(0, 40)}"`, line: lineAt(consumed + text.slice(consumed).indexOf(rest)) };
    if (!defs.length) return { defs, error: 'Type a struct, e.g. struct Header { uint32_t magic; uint16_t count; };' };
    return { defs };
}

interface Layout {
    size: number;
    align: number;
}

function layoutOf(defs: Def[], d: Def, depth = 0): { size: number; align: number; offsets: number[] } {
    let off = 0;
    let maxAlign = 1;
    const offsets: number[] = [];
    for (const m of d.members) {
        const { size, align } = memberLayout(defs, d, m, depth);
        const a = d.pack ? Math.min(d.pack, align) : align;
        off = Math.ceil(off / a) * a;
        offsets.push(off);
        off += size;
        maxAlign = Math.max(maxAlign, a);
    }
    return { size: Math.ceil(off / maxAlign) * maxAlign, align: maxAlign, offsets };
}

function elemLayout(defs: Def[], d: Def, m: Member, depth: number): Layout {
    if (m.ptr) return { size: d.ptrSize, align: d.ptrSize };
    const p = PRIMS[m.type];
    if (p) return { size: p.size, align: p.size };
    const sub = defs.find((x) => x.name === m.type);
    if (!sub || depth > 16) return { size: 0, align: 1 };
    const l = layoutOf(defs, sub, depth + 1);
    return { size: l.size, align: l.align };
}

function memberLayout(defs: Def[], d: Def, m: Member, depth: number): Layout {
    const e = elemLayout(defs, d, m, depth);
    return { size: e.size * m.dims.reduce((a, b) => a * b, 1), align: e.align };
}

const hex = (n: number | bigint, w: number) => '0x' + n.toString(16).toUpperCase().padStart(w * 2, '0');

function readPrim(dv: DataView, off: number, p: Prim, ptrSize: number): string {
    if (off + (p.kind === 'ptr' ? ptrSize : p.size) > dv.byteLength) return '—';
    switch (p.kind) {
        case 'u':
        case 'ptr': {
            const size = p.kind === 'ptr' ? ptrSize : p.size;
            const v = size === 1 ? dv.getUint8(off) : size === 2 ? dv.getUint16(off, true) : size === 4 ? dv.getUint32(off, true) : dv.getBigUint64(off, true);
            return typeof v === 'bigint' ? `${hex(v, 8)}` : `${hex(v, size)}  ${v}`;
        }
        case 'i': {
            const v = p.size === 1 ? dv.getInt8(off) : p.size === 2 ? dv.getInt16(off, true) : p.size === 4 ? dv.getInt32(off, true) : dv.getBigInt64(off, true);
            return String(v);
        }
        case 'f':
            return String(p.size === 4 ? dv.getFloat32(off, true) : dv.getFloat64(off, true));
        case 'bool':
            return dv.getUint8(off) ? 'true' : 'false';
        case 'char': {
            const c = dv.getUint8(off);
            return c >= 32 && c < 127 ? `'${String.fromCharCode(c)}'  ${c}` : String(c);
        }
        case 'wchar':
            return `U+${dv.getUint16(off, true).toString(16).toUpperCase().padStart(4, '0')}`;
    }
}

function text(dv: DataView, off: number, n: number, wide: boolean): string {
    let s = '';
    for (let i = 0; i < n; i++) {
        const o = off + i * (wide ? 2 : 1);
        if (o + (wide ? 2 : 1) > dv.byteLength) break;
        const c = wide ? dv.getUint16(o, true) : dv.getUint8(o);
        if (c === 0) break;
        s += c >= 32 && c < 0x7f ? String.fromCharCode(c) : wide && c >= 0xa0 ? String.fromCharCode(c) : `\\x${c.toString(16).padStart(2, '0')}`;
    }
    return JSON.stringify(s);
}

function decodeMember(defs: Def[], d: Def, m: Member, dv: DataView, off: number, depth: number, dims: number[] = m.dims): StructField {
    const typeName = `${m.type}${m.ptr ? ' *' : ''}${dims.map((x) => `[${x}]`).join('')}`;
    const el = elemLayout(defs, d, m, depth);
    const count = dims.reduce((a, b) => a * b, 1);
    const size = el.size * count;
    if (dims.length) {
        const prim = !m.ptr ? PRIMS[m.type] : undefined;
        if (prim && (prim.kind === 'char' || prim.kind === 'wchar') && dims.length === 1) return { name: m.name, type: typeName, offset: off, size, value: text(dv, off, dims[0], prim.kind === 'wchar') };
        const inner = dims.slice(1);
        const stride = el.size * inner.reduce((a, b) => a * b, 1);
        const shown = Math.min(dims[0], 64);
        const children: StructField[] = [];
        for (let i = 0; i < shown; i++) children.push({ ...decodeMember(defs, d, m, dv, off + i * stride, depth + 1, inner), name: `[${i}]` });
        const preview = prim && !inner.length && prim.kind !== 'f' ? children.slice(0, 8).map((c) => c.value.split('  ')[0]).join(' ') + (dims[0] > 8 ? ' …' : '') : `${dims[0]} items`;
        return { name: m.name, type: typeName, offset: off, size, value: preview, children };
    }
    if (m.ptr) return { name: m.name, type: typeName, offset: off, size, value: readPrim(dv, off, { size: d.ptrSize, kind: 'ptr' }, d.ptrSize) };
    const prim = PRIMS[m.type];
    if (prim) return { name: m.name, type: typeName, offset: off, size, value: readPrim(dv, off, prim, d.ptrSize) };
    const sub = defs.find((x) => x.name === m.type)!;
    const l = layoutOf(defs, sub, depth + 1);
    return { name: m.name, type: typeName, offset: off, size, value: '', children: sub.members.map((sm, i) => decodeMember(defs, sub, sm, dv, off + l.offsets[i], depth + 1)) };
}

/** Decodes the last struct defined in `src` at `offset` of `bytes`. */
export function decodeStruct(src: string, bytes: Uint8Array, offset: number): StructResult {
    const { defs, error, line } = parseStructs(src);
    if (error) return { ok: false, error, line };
    const root = defs[defs.length - 1];
    const l = layoutOf(defs, root);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { ok: true, name: root.name, size: l.size, fields: root.members.map((m, i) => decodeMember(defs, root, m, dv, offset + l.offsets[i], 0)) };
}

export const STRUCT_PRESETS: Record<string, string> = {
    IMAGE_DOS_HEADER: `struct IMAGE_DOS_HEADER {
    WORD  e_magic;      // "MZ"
    WORD  e_cblp;
    WORD  e_cp;
    WORD  e_crlc;
    WORD  e_cparhdr;
    WORD  e_minalloc;
    WORD  e_maxalloc;
    WORD  e_ss;
    WORD  e_sp;
    WORD  e_csum;
    WORD  e_ip;
    WORD  e_cs;
    WORD  e_lfarlc;
    WORD  e_ovno;
    WORD  e_res[4];
    WORD  e_oemid;
    WORD  e_oeminfo;
    WORD  e_res2[10];
    LONG  e_lfanew;     // offset of IMAGE_NT_HEADERS
};`,
    IMAGE_NT_HEADERS64: `struct IMAGE_FILE_HEADER {
    WORD  Machine;
    WORD  NumberOfSections;
    DWORD TimeDateStamp;
    DWORD PointerToSymbolTable;
    DWORD NumberOfSymbols;
    WORD  SizeOfOptionalHeader;
    WORD  Characteristics;
};
struct IMAGE_DATA_DIRECTORY {
    DWORD VirtualAddress;
    DWORD Size;
};
struct IMAGE_OPTIONAL_HEADER64 {
    WORD      Magic;
    BYTE      MajorLinkerVersion;
    BYTE      MinorLinkerVersion;
    DWORD     SizeOfCode;
    DWORD     SizeOfInitializedData;
    DWORD     SizeOfUninitializedData;
    DWORD     AddressOfEntryPoint;
    DWORD     BaseOfCode;
    ULONGLONG ImageBase;
    DWORD     SectionAlignment;
    DWORD     FileAlignment;
    WORD      MajorOperatingSystemVersion;
    WORD      MinorOperatingSystemVersion;
    WORD      MajorImageVersion;
    WORD      MinorImageVersion;
    WORD      MajorSubsystemVersion;
    WORD      MinorSubsystemVersion;
    DWORD     Win32VersionValue;
    DWORD     SizeOfImage;
    DWORD     SizeOfHeaders;
    DWORD     CheckSum;
    WORD      Subsystem;
    WORD      DllCharacteristics;
    ULONGLONG SizeOfStackReserve;
    ULONGLONG SizeOfStackCommit;
    ULONGLONG SizeOfHeapReserve;
    ULONGLONG SizeOfHeapCommit;
    DWORD     LoaderFlags;
    DWORD     NumberOfRvaAndSizes;
    IMAGE_DATA_DIRECTORY DataDirectory[16];
};
struct IMAGE_NT_HEADERS64 {
    DWORD Signature;    // "PE\\0\\0"
    IMAGE_FILE_HEADER FileHeader;
    IMAGE_OPTIONAL_HEADER64 OptionalHeader;
};`,
    IMAGE_SECTION_HEADER: `struct IMAGE_SECTION_HEADER {
    char  Name[8];
    DWORD VirtualSize;
    DWORD VirtualAddress;
    DWORD SizeOfRawData;
    DWORD PointerToRawData;
    DWORD PointerToRelocations;
    DWORD PointerToLinenumbers;
    WORD  NumberOfRelocations;
    WORD  NumberOfLinenumbers;
    DWORD Characteristics;
};`,
    Elf64_Ehdr: `struct Elf64_Ehdr {
    uint8_t  e_ident[16];   // 7f 'E' 'L' 'F' class data version osabi ...
    uint16_t e_type;
    uint16_t e_machine;
    uint32_t e_version;
    uint64_t e_entry;
    uint64_t e_phoff;
    uint64_t e_shoff;
    uint32_t e_flags;
    uint16_t e_ehsize;
    uint16_t e_phentsize;
    uint16_t e_phnum;
    uint16_t e_shentsize;
    uint16_t e_shnum;
    uint16_t e_shstrndx;
};`,
};
