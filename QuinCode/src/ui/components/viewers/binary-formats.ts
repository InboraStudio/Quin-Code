/**
 * Lightweight binary format detection and an ELF header/section parser
 * (PE goes through `BinaryParser` from src/utils/binary-parser.ts).
 */

export interface Field {
    label: string;
    value: string;
}

export interface HeaderTable {
    title: string;
    columns: string[];
    rows: string[][];
}

export interface HeaderInfo {
    format: string;
    fields: Field[];
    tables: HeaderTable[];
}

const hex = (n: number | bigint, pad = 0) => '0x' + n.toString(16).toUpperCase().padStart(pad, '0');

export function detectMagic(b: Uint8Array): string | null {
    const s = (o: number, str: string) => [...str].every((c, i) => b[o + i] === c.charCodeAt(0));
    if (b.length < 4) return null;
    if (b[0] === 0x7f && s(1, 'ELF')) return 'ELF';
    if (s(0, 'MZ')) return 'PE';
    const be = (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3];
    if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(be >>> 0)) return 'Mach-O executable';
    if (be >>> 0 === 0xcafebabe) return b[7] > 40 ? 'Java class file' : 'Mach-O universal binary';
    if (b[0] === 0 && s(1, 'asm')) return 'WebAssembly module';
    if (s(0, 'PK\x03\x04') || s(0, 'PK\x05\x06')) return 'ZIP archive';
    if (b[0] === 0x1f && b[1] === 0x8b) return 'gzip archive';
    if (s(0, '7z\xBC\xAF')) return '7-Zip archive';
    if (s(0, 'Rar!')) return 'RAR archive';
    if (s(0, 'BZh')) return 'bzip2 archive';
    if (b[0] === 0xfd && s(1, '7zXZ')) return 'xz archive';
    if (b.length > 262 && s(257, 'ustar')) return 'tar archive';
    if (s(0, '!<arch>')) return 'ar archive / static library';
    if (s(0, '\x89PNG')) return 'PNG image';
    if (s(0, 'GIF8')) return 'GIF image';
    if (b[0] === 0xff && b[1] === 0xd8) return 'JPEG image';
    if (s(0, 'RIFF') && s(8, 'WAVE')) return 'WAV audio';
    if (s(0, 'RIFF') && s(8, 'WEBP')) return 'WebP image';
    if (s(0, 'OggS')) return 'Ogg container';
    if (s(0, 'fLaC')) return 'FLAC audio';
    if (s(0, 'ID3')) return 'MP3 audio';
    if (s(0, '%PDF')) return 'PDF document';
    if (s(0, 'SQLite format 3')) return 'SQLite database';
    if (s(0, 'glTF')) return 'glTF binary (GLB)';
    if (s(0, 'Kaydara FBX Binary')) return 'FBX binary';
    if (s(0, 'UnityFS')) return 'Unity asset bundle';
    if (s(0, 'GDPC')) return 'Godot pack';
    if (s(0, 'MSF 7.00') || s(0, 'Microsoft C/C++ MSF')) return 'PDB debug symbols';
    return null;
}

const ELF_MACHINE: Record<number, string> = {
    0x03: 'x86', 0x08: 'MIPS', 0x14: 'PowerPC', 0x15: 'PowerPC64', 0x28: 'ARM', 0x2a: 'SuperH', 0x32: 'IA-64', 0x3e: 'x86-64', 0xb7: 'AArch64', 0xf3: 'RISC-V', 0xf7: 'BPF', 0x102: 'LoongArch',
};
const ELF_TYPE: Record<number, string> = { 0: 'None', 1: 'Relocatable (.o)', 2: 'Executable', 3: 'Shared object / PIE', 4: 'Core dump' };
const ELF_OSABI: Record<number, string> = { 0: 'System V', 3: 'Linux', 6: 'Solaris', 9: 'FreeBSD', 12: 'OpenBSD', 97: 'ARM', 255: 'Standalone' };
const SH_TYPE: Record<number, string> = {
    0: 'NULL', 1: 'PROGBITS', 2: 'SYMTAB', 3: 'STRTAB', 4: 'RELA', 5: 'HASH', 6: 'DYNAMIC', 7: 'NOTE', 8: 'NOBITS', 9: 'REL', 11: 'DYNSYM', 14: 'INIT_ARRAY', 15: 'FINI_ARRAY',
    0x6ffffff6: 'GNU_HASH', 0x6ffffffe: 'VERNEED', 0x6fffffff: 'VERSYM',
};

export function parseElf(b: Uint8Array): HeaderInfo {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const is64 = b[4] === 2;
    const le = b[5] === 1;
    const u16 = (o: number) => dv.getUint16(o, le);
    const u32 = (o: number) => dv.getUint32(o, le);
    const addr = (o: number): bigint => (is64 ? dv.getBigUint64(o, le) : BigInt(u32(o)));
    const type = u16(16);
    const machine = u16(18);
    const entry = addr(24);
    const shoff = Number(is64 ? dv.getBigUint64(40, le) : BigInt(u32(32)));
    const flags = u32(is64 ? 48 : 36);
    const shentsize = u16(is64 ? 58 : 46);
    const shnum = u16(is64 ? 60 : 48);
    const shstrndx = u16(is64 ? 62 : 50);
    const phnum = u16(is64 ? 56 : 44);

    const fields: Field[] = [
        { label: 'Class', value: is64 ? 'ELF64' : 'ELF32' },
        { label: 'Endianness', value: le ? 'Little endian' : 'Big endian' },
        { label: 'OS/ABI', value: ELF_OSABI[b[7]] ?? `0x${b[7].toString(16)}` },
        { label: 'Type', value: ELF_TYPE[type] ?? hex(type) },
        { label: 'Machine', value: ELF_MACHINE[machine] ?? hex(machine) },
        { label: 'Entry point', value: hex(entry) },
        { label: 'Flags', value: hex(flags) },
        { label: 'Program headers', value: String(phnum) },
        { label: 'Section headers', value: String(shnum) },
    ];

    const tables: HeaderTable[] = [];
    if (shoff > 0 && shnum > 0 && shoff + shnum * shentsize <= b.byteLength) {
        const sh = (i: number) => {
            const o = shoff + i * shentsize;
            return is64
                ? { name: u32(o), type: u32(o + 4), flags: Number(dv.getBigUint64(o + 8, le)), addr: dv.getBigUint64(o + 16, le), offset: Number(dv.getBigUint64(o + 24, le)), size: Number(dv.getBigUint64(o + 32, le)) }
                : { name: u32(o), type: u32(o + 4), flags: u32(o + 8), addr: BigInt(u32(o + 12)), offset: u32(o + 16), size: u32(o + 20) };
        };
        const strtab = shstrndx < shnum ? sh(shstrndx) : null;
        const nameAt = (off: number) => {
            if (!strtab) return '';
            let end = strtab.offset + off;
            const start = end;
            while (end < b.byteLength && b[end] !== 0 && end - start < 256) end++;
            return new TextDecoder().decode(b.subarray(start, end));
        };
        const rows: string[][] = [];
        for (let i = 0; i < shnum; i++) {
            const s = sh(i);
            const fl = [(s.flags & 1) && 'W', (s.flags & 2) && 'A', (s.flags & 4) && 'X'].filter(Boolean).join('');
            rows.push([nameAt(s.name) || (i === 0 ? '(null)' : '?'), SH_TYPE[s.type] ?? hex(s.type), hex(s.addr), hex(s.offset), hex(s.size), fl]);
        }
        tables.push({ title: 'Sections', columns: ['Name', 'Type', 'Address', 'Offset', 'Size', 'Flags'], rows });
    }
    return { format: 'ELF', fields, tables };
}
