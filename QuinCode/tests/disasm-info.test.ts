import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { buildInfo, findStrings, msvcRtti, entropy, type InfoSec } from '../electron/disasm/info';
import { demangle, demangleMsvc } from '../electron/disasm/demangle';
import { analyzeFile, annotate, fileStrings, fileXrefs, getAnnotations, setAnnotationsDir, clearDisasmCache } from '../electron/disasm/index';
import { decodeStruct, STRUCT_PRESETS } from '../src/ui/components/viewers/binary-struct';

const FX = '/tmp/claude-0/fixtures/';
const has = existsSync(FX + 'sample.exe');
const read = (f: string) => new Uint8Array(readFileSync(FX + f));

describe('MSVC RTTI (synthetic image)', () => {
    // .rdata at VA 0x140002000 (file 0x000), .text at VA 0x140001000 (file 0x1000).
    const base = 0x140000000;
    const rdata = 0x140002000;
    const b = new Uint8Array(0x2000);
    const dv = new DataView(b.buffer);
    const rva = (va: number) => va - base;
    const put = (off: number, s: string) => b.set([...s, '\0'].map((c) => c.charCodeAt(0)), off);
    const TD1 = 0x100;
    const TD2 = 0x140;
    put(TD1 + 16, '.?AVPlayer@game@@');
    put(TD2 + 16, '.?AVEntity@game@@');
    const COL = 0x200;
    const CHD = 0x240;
    const ARR = 0x260;
    const BCD1 = 0x280;
    const BCD2 = 0x2a0;
    dv.setUint32(COL, 1, true);
    dv.setUint32(COL + 12, rva(rdata + TD1), true);
    dv.setUint32(COL + 16, rva(rdata + CHD), true);
    dv.setUint32(COL + 20, rva(rdata + COL), true);
    dv.setUint32(CHD + 8, 2, true);
    dv.setUint32(CHD + 12, rva(rdata + ARR), true);
    dv.setUint32(ARR, rva(rdata + BCD1), true);
    dv.setUint32(ARR + 4, rva(rdata + BCD2), true);
    dv.setUint32(BCD1, rva(rdata + TD1), true);
    dv.setUint32(BCD2, rva(rdata + TD2), true);
    // vftable: [COL*] [m0] [m1] [0]
    dv.setBigUint64(0x300, BigInt(rdata + COL), true);
    dv.setBigUint64(0x308, BigInt(0x140001010), true);
    dv.setBigUint64(0x310, BigInt(0x140001020), true);
    const secs: InfoSec[] = [
        { name: '.rdata', va: rdata, vsize: 0x1000, off: 0, raw: 0x1000, exec: false, read: true, write: false },
        { name: '.text', va: 0x140001000, vsize: 0x1000, off: 0x1000, raw: 0x1000, exec: true, read: true, write: false },
    ];

    it('recovers class names, base classes and vtable methods', () => {
        const types = msvcRtti(b, secs, base, true, (va) => (va === 0x140001010 ? 'Player::update' : undefined));
        const player = types.find((t) => t.name === 'game::Player')!;
        expect(player).toBeTruthy();
        expect(player.kind).toBe('class');
        expect(player.bases).toEqual(['game::Entity']);
        expect(player.vtables).toHaveLength(1);
        expect(player.vtables[0].address).toBe(rdata + 0x308);
        expect(player.vtables[0].methods.map((m) => m.name)).toEqual(['Player::update', 'sub_140001020']);
        expect(types.find((t) => t.name === 'game::Entity')?.vtables).toEqual([]);
    });
});

describe('demangling', () => {
    it('MSVC type and function names', () => {
        expect(demangleMsvc('.?AVPlayer@@')).toBe('class Player');
        expect(demangleMsvc('.?AUPOD@ns@@')).toBe('struct ns::POD');
        expect(demangleMsvc('.?AV?$vector@HV?$allocator@H@std@@@std@@')).toBe('class std::vector<…>');
        expect(demangle('?update@Player@@QEAAXXZ')).toBe('Player::update');
        expect(demangle('??0Player@@QEAA@XZ')).toBe('Player::Player');
        expect(demangle('??1Player@@UEAA@XZ')).toBe('Player::~Player');
        expect(demangle('??_7Player@@6B@')).toBe("Player::`vftable'");
    });
    it('Itanium special names, constructors and templates', () => {
        expect(demangle('_ZTVN4game6PlayerE')).toBe('vtable for game::Player');
        expect(demangle('_ZTI6Player')).toBe('typeinfo for Player');
        expect(demangle('_ZN6PlayerC2Ev')).toBe('Player::Player');
        expect(demangle('_ZN6PlayerD0Ev')).toBe('Player::~Player');
        expect(demangle('_ZNSt6vectorIiSaIiEE9push_backERKi')).toBe('std::vector<…>::push_back');
    });
});

describe('strings', () => {
    it('finds ASCII and UTF-16LE strings with a minimum length and skips padding', () => {
        const b = new Uint8Array(200);
        b.set([...'hello world\0'].map((c) => c.charCodeAt(0)), 10);
        const wide = 'Wide text';
        for (let i = 0; i < wide.length; i++) b[60 + i * 2] = wide.charCodeAt(i);
        b.set([...'abc\0'].map((c) => c.charCodeAt(0)), 100);
        b.fill(0x20, 120, 150); // padding: not a string
        const { strings } = findStrings(b, [], 4);
        expect(strings.map((s) => [s.offset, s.encoding, s.text])).toEqual([
            [10, 'ascii', 'hello world'],
            [60, 'utf16', 'Wide text'],
        ]);
    });
    it('computes Shannon entropy', () => {
        expect(entropy(new Uint8Array(256).map((_, i) => i), 0, 256)).toBeCloseTo(8, 5);
        expect(entropy(new Uint8Array(100), 0, 100)).toBe(0);
    });
});

describe('struct inspector', () => {
    it('lays out naturally aligned and packed structs', () => {
        const b = new Uint8Array(32).map((_, i) => i);
        const r = decodeStruct('struct S { uint8_t a; uint32_t b; uint16_t c[2]; char name[4]; };', b, 0);
        expect(r.ok && r.size).toBe(16);
        expect(r.ok && r.fields.map((f) => [f.name, f.offset])).toEqual([
            ['a', 0],
            ['b', 4],
            ['c', 8],
            ['name', 12],
        ]);
        const p = decodeStruct('#pragma pack(1)\nstruct S { uint8_t a; uint32_t b; };', b, 0);
        expect(p.ok && p.size).toBe(5);
        expect(decodeStruct('struct S { foo x; };', b, 0)).toMatchObject({ ok: false, error: 'Unknown type "foo"' });
    });
    it.runIf(has)('decodes IMAGE_NT_HEADERS64 of a real PE', () => {
        const b = read('sample.exe');
        const lfanew = new DataView(b.buffer, b.byteOffset).getInt32(60, true);
        const r = decodeStruct(STRUCT_PRESETS.IMAGE_NT_HEADERS64, b, lfanew);
        if (!r.ok) throw new Error(r.error);
        expect(r.size).toBe(264);
        const fh = r.fields.find((f) => f.name === 'FileHeader')!;
        expect(fh.children!.find((c) => c.name === 'Machine')!.value).toContain('0x8664');
    });
});

describe.runIf(has)('info dumps of compiled fixtures', () => {
    it('PE headers, sections with entropy and imports by DLL with IAT addresses', () => {
        const { info } = buildInfo(read('sample.exe'));
        if (!info.ok) throw new Error(info.reason);
        expect(info.headers.map((h) => h.title)).toEqual(expect.arrayContaining(['DOS header (IMAGE_DOS_HEADER)', 'Data directories']));
        const text = info.sections.find((s) => s.name === '.text')!;
        expect(text.perms).toBe('R-X');
        expect(text.entropy).toBeGreaterThan(4);
        expect(info.libraries).toContain('KERNEL32.dll');
        const imp = info.imports.find((i) => i.name === 'GetLastError')!;
        expect(imp.module).toBe('KERNEL32.dll');
        expect(imp.address).toBeGreaterThan(0x140000000);
    });
    it('ELF header, program headers, DT_NEEDED and dynamic imports', () => {
        const { info } = buildInfo(read('sample.elf'));
        if (!info.ok) throw new Error(info.reason);
        expect(info.headers[0].title).toBe('ELF header (Elf64_Ehdr)');
        expect(info.headers.find((h) => h.title === 'Program headers')!.rows!.length).toBeGreaterThan(5);
        expect(info.libraries).toEqual(['libc.so.6']);
        expect(info.imports.map((i) => i.name)).toContain('__libc_start_main');
    });
    it.runIf(existsSync(FX + 'rtti.exe'))('MSVC RTTI and the CodeView PDB record of a clang-cl build', () => {
        const { info } = buildInfo(read('rtti.exe'));
        if (!info.ok) throw new Error(info.reason);
        const player = info.types.find((t) => t.name === 'game::Player')!;
        expect(player.bases).toEqual(['game::Entity']);
        expect(player.vtables[0].methods.length).toBeGreaterThanOrEqual(3);
        const cv = info.debug.find((g) => g.title === 'CodeView (PDB)')!;
        expect(cv.fields!.find((f) => f.name === 'PDB path')!.value).toMatch(/rtti\.pdb$/);
    });
    it.runIf(existsSync(FX + 'rtti.elf'))('Itanium vtables of a g++ build', () => {
        const { info } = buildInfo(read('rtti.elf'));
        if (!info.ok) throw new Error(info.reason);
        const player = info.types.find((t) => t.name === 'game::Player' && t.source === 'itanium-rtti')!;
        expect(player.vtables[0].methods.map((m) => m.name)).toEqual(expect.arrayContaining(['game::Player::update', 'game::Player::jump']));
    });
});

describe.runIf(has)('xrefs, strings and annotations through the service', () => {
    it('finds the call from main to loop and string references', async () => {
        const file = FX + 'sample.exe';
        const a = await analyzeFile(file);
        if (!a.ok) throw new Error(a.reason);
        const loop = a.functions.find((f) => f.name === 'loop')!;
        const x = await fileXrefs(file, loop.address);
        expect(x).toEqual([expect.objectContaining({ kind: 'call', funcName: 'main', text: 'call loop' })]);
        const s = await fileStrings(file, 5);
        expect(s.strings.some((v) => (v.xrefs ?? 0) > 0)).toBe(true);
    });
    it('persists renames and comments in a sidecar keyed by file hash', async () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'qc-notes-'));
        setAnnotationsDir(dir);
        clearDisasmCache();
        const file = FX + 'sample.exe';
        const a = await analyzeFile(file);
        if (!a.ok) throw new Error(a.reason);
        const loop = a.functions.find((f) => f.name === 'loop')!;
        await annotate(file, { address: loop.address, name: 'count_things' });
        await annotate(file, { address: loop.address + 4, comment: 'hot path' });
        const files = readdirSync(dir);
        expect(files).toHaveLength(1);
        expect(files[0]).toMatch(/^[0-9a-f]{40}\.json$/);
        const renamed = await analyzeFile(file);
        expect(renamed.ok && renamed.functions.find((f) => f.address === loop.address)!.name).toBe('count_things');
        clearDisasmCache();
        const notes = await getAnnotations(file);
        expect(notes.names[loop.address]).toBe('count_things');
        expect(notes.comments[loop.address + 4]).toBe('hot path');
        await expect(annotate(file, { address: loop.address, name: '1bad name!' })).rejects.toThrow();
        await annotate(file, { address: loop.address, name: null });
        const restored = await analyzeFile(file);
        expect(restored.ok && restored.functions.find((f) => f.address === loop.address)!.name).toBe('loop');
    });
});
