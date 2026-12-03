import { readFileSync, existsSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { loadImage, vaToOffset, offsetToVa } from '../electron/disasm/image';
import { analyzeBytes } from '../electron/disasm/index';
import { buildFunctionGraph } from '../electron/disasm/cfg';
import { demangle } from '../electron/disasm/demangle';
import { layoutGraph, isotonic } from '../src/ui/components/viewers/binary-graph-layout';
import { detectMagic, parseCoff } from '../src/ui/components/viewers/binary-formats';

const FX = '/tmp/claude-0/fixtures/';
const has = existsSync(FX + 'sample.exe');
const read = (f: string) => new Uint8Array(readFileSync(FX + f));

async function graphOf(file: string, name: string) {
    const { analysis, ctx } = await analyzeBytes(read(file));
    if (!analysis.ok) throw new Error(analysis.reason);
    const fn = analysis.functions.find((f) => f.name === name)!;
    expect(fn, `${name} in ${file}`).toBeTruthy();
    const g = buildFunctionGraph(ctx!, fn.address);
    if (!g.ok) throw new Error(g.reason);
    return { analysis, g, fn };
}

describe.runIf(has)('format detection', () => {
    it('detects COFF objects, PE32+ and ELF64', () => {
        const obj = loadImage(read('sample.obj'));
        expect(obj.ok && obj.image.format).toBe('COFF object');
        expect(obj.ok && obj.image.arch).toBe('x64');
        const exe = loadImage(read('sample.exe'));
        expect(exe.ok && exe.image.format).toBe('PE32+');
        const elf = loadImage(read('sample.elf'));
        expect(elf.ok && elf.image.format).toBe('ELF64');
        expect(detectMagic(read('sample.obj'))).toBe('COFF');
        const info = parseCoff(read('sample.obj'));
        expect(info.fields.find((f) => f.label === 'Machine')?.value).toBe('x64');
        expect(info.tables.find((t) => t.title === 'Symbols')!.rows.map((r) => r[0])).toEqual(expect.arrayContaining(['add', 'loop', 'main']));
    });
    it('reports non-x86 / LTCG objects in a friendly way', () => {
        const b = new Uint8Array(64);
        b.set([0, 0, 0xff, 0xff, 1, 0, 0x64, 0x86]);
        const r = loadImage(b);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/\/GL/);
        const arm = loadImage(new Uint8Array([0x64, 0xaa, 1, 0, ...new Array(60).fill(0)]));
        expect(!arm.ok && arm.reason).toMatch(/x86 and x64 only/);
    });
    it('maps RVAs to file offsets', () => {
        const r = loadImage(read('sample.exe'));
        if (!r.ok) throw new Error();
        const text = r.image.sections.find((s) => s.name === '.text')!;
        expect(vaToOffset(r.image, text.address + 0x10)).toBe(text.offset + 0x10);
        expect(offsetToVa(r.image, text.offset + 0x10)).toBe(text.address + 0x10);
        expect(vaToOffset(r.image, 0x10)).toBe(-1);
    });
});

describe.runIf(has)('control-flow graphs', () => {
    for (const file of ['sample.obj', 'sample.exe', 'sample.elf']) {
        it(`builds loop() blocks and edges in ${file}`, async () => {
            const { g } = await graphOf(file, 'loop');
            expect(g.blocks.length).toBe(5);
            const kinds = g.edges.map((e) => e.kind).sort();
            expect(kinds.filter((k) => k === 'true').length).toBe(2);
            expect(kinds.filter((k) => k === 'false').length).toBe(2);
            // The loop body branches back to itself.
            expect(g.edges.some((e) => e.from === e.to && e.kind === 'true')).toBe(true);
            // Instructions carry file offsets that match their bytes.
            const bytes = read(file);
            for (const b of g.blocks)
                for (const i of b.instructions) {
                    const hex = Array.from(bytes.subarray(i.offset, i.offset + i.size), (x) => x.toString(16).padStart(2, '0')).join('');
                    expect(hex).toBe(i.bytes);
                }
        });
        it(`resolves call targets in main() of ${file}`, async () => {
            const { g } = await graphOf(file, 'main');
            const calls = g.blocks.flatMap((b) => b.instructions).filter((i) => i.kind === 'call');
            expect(calls.map((c) => c.targetName)).toContain('loop');
        });
    }
    it('resolves the external __main call through the COFF relocation', async () => {
        const { g } = await graphOf('sample.obj', 'main');
        expect(g.blocks[0].instructions.find((i) => i.kind === 'call')?.operands).toBe('__main');
    });
    it('analyses the 2.4 MB DLL within budget', async () => {
        const t = Date.now();
        const { analysis, ctx } = await analyzeBytes(read('quincode_native.dll'));
        expect(analysis.ok).toBe(true);
        if (!analysis.ok) return;
        expect(analysis.functions.length).toBeGreaterThan(1000);
        expect(Date.now() - t).toBeLessThan(6000);
        const big = buildFunctionGraph(ctx!, 0x180096d30);
        expect(big.ok && big.blocks.length).toBeGreaterThan(100);
    }, 20000);
});

describe('layout', () => {
    it('isotonic regression is monotone and weighted', () => {
        expect(isotonic([3, 1, 2], [1, 1, 1])).toEqual([2, 2, 2]);
        expect(isotonic([1, 2, 3], [1, 1, 1])).toEqual([1, 2, 3]);
    });
    const overlaps = (nodes: { x: number; y: number; width: number; height: number }[]) => {
        for (let i = 0; i < nodes.length; i++)
            for (let j = i + 1; j < nodes.length; j++) {
                const a = nodes[i];
                const b = nodes[j];
                if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) return true;
            }
        return false;
    };
    it.runIf(has)('lays out real CFGs without overlapping boxes, entry on top, edges ending at targets', async () => {
        for (const [file, name] of [['sample.exe', 'loop'], ['quincode_native.dll', 'sub_180007de0'], ['quincode_native.dll', 'sub_180096d30']]) {
            const { analysis, ctx } = await analyzeBytes(read(file));
            if (!analysis.ok) throw new Error();
            const fn = analysis.functions.find((f) => f.name === name)!;
            const g = buildFunctionGraph(ctx!, fn.address);
            if (!g.ok) throw new Error();
            const nodes = g.blocks.map((b) => ({ id: b.start, width: 60 + b.instructions.reduce((m, i) => Math.max(m, i.operands.length), 0) * 7, height: 20 + b.instructions.length * 16 }));
            const L = layoutGraph(nodes, g.edges, g.address);
            expect(overlaps(L.nodes)).toBe(false);
            const entry = L.nodes.find((n) => n.id === g.address)!;
            expect(entry.layer).toBe(0);
            const byId = new Map(L.nodes.map((n) => [n.id, n]));
            for (const e of L.edges) {
                const end = e.points[e.points.length - 1];
                const t = byId.get(e.to)!;
                expect(end.y).toBeCloseTo(t.y, 3);
                expect(end.x).toBeGreaterThanOrEqual(t.x);
                expect(end.x).toBeLessThanOrEqual(t.x + t.width);
                // orthogonal segments only
                for (let i = 1; i < e.points.length; i++) if (!(Math.abs(e.points[i].x - e.points[i - 1].x) < 1e-6 || Math.abs(e.points[i].y - e.points[i - 1].y) < 1e-6)) throw new Error(name + JSON.stringify(e));
            }
        }
    }, 30000);
});

describe('demangle', () => {
    it('handles Rust legacy and Itanium names', () => {
        expect(demangle('_ZN4core9panicking5panic17h0123456789abcdefE')).toBe('core::panicking::panic');
        expect(demangle('_Z3addii')).toBe('add');
        expect(demangle('_ZN6Player6updateEf')).toBe('Player::update');
        expect(demangle('plain')).toBe('plain');
    });
});
