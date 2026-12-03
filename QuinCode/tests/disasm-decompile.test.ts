import { existsSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { analyzeBytes } from '../electron/disasm/index';
import { decompile, dominators, dominates, peep } from '../electron/disasm/decompile';

const FX = '/tmp/claude-0/fixtures/';
const has = existsSync(FX + 'sample.exe');

/** Minimal x64 COFF object: one .text section holding `code`, one external function symbol. */
function coffObject(code: number[], name = 'f'): Uint8Array {
    const hdr = 20;
    const sec = 40;
    const textOff = hdr + sec;
    const symOff = textOff + code.length;
    const strtab = 4;
    const b = new Uint8Array(symOff + 18 + strtab);
    const dv = new DataView(b.buffer);
    dv.setUint16(0, 0x8664, true); // machine
    dv.setUint16(2, 1, true); // sections
    dv.setUint32(8, symOff, true);
    dv.setUint32(12, 1, true);
    b.set([...'.text'].map((c) => c.charCodeAt(0)), hdr);
    dv.setUint32(hdr + 16, code.length, true);
    dv.setUint32(hdr + 20, textOff, true);
    dv.setUint32(hdr + 36, 0x60500020, true); // code | execute | read
    b.set(code, textOff);
    b.set([...name].map((c) => c.charCodeAt(0)), symOff);
    dv.setUint32(symOff + 8, 0, true); // value
    dv.setInt16(symOff + 12, 1, true); // section 1
    dv.setUint16(symOff + 14, 0x20, true); // function
    b[symOff + 16] = 2; // external
    dv.setUint32(symOff + 18, strtab, true);
    return b;
}

async function pseudo(code: number[]) {
    const { analysis, ctx } = await analyzeBytes(coffObject(code));
    if (!analysis.ok || !ctx) throw new Error(analysis.ok ? 'no ctx' : analysis.reason);
    const r = decompile(ctx, analysis.functions.find((f) => f.name === 'f')!.address);
    if (!r.ok) throw new Error(r.reason);
    return r.lines.map((l) => l.text);
}

describe('decompiler: lifting and conditions', () => {
    it('folds cmp + jcc into a signed condition and returns both arms', async () => {
        // cmp ecx, edx; jle L; mov eax, ecx; sub eax, edx; ret; L: lea eax, [rdx+rdx]; ret
        const text = (await pseudo([0x39, 0xd1, 0x7e, 0x05, 0x89, 0xc8, 0x29, 0xd0, 0xc3, 0x8d, 0x04, 0x12, 0xc3])).join('\n');
        expect(text).toMatch(/int32_t __fastcall f\(int32_t a1, int32_t a2\)/);
        expect(text).toMatch(/if \(a1 (>|<=) a2\)/);
        expect(text).toContain('return a1 - a2;');
        expect(text).toContain('return a2 + a2;');
    });

    it('uses unsigned comparisons for jb / ja', async () => {
        // cmp ecx, 10; ja L; mov eax, 1; ret; L: xor eax, eax; ret
        const text = (await pseudo([0x83, 0xf9, 0x0a, 0x77, 0x06, 0xb8, 0x01, 0x00, 0x00, 0x00, 0xc3, 0x31, 0xc0, 0xc3])).join('\n');
        expect(text).toMatch(/\(uint32_t\)a1 (<=|>) 0xa/);
    });

    it('structures a counted loop over an array', async () => {
        // xor eax,eax; test edx,edx; jle done; xor r8d,r8d; loop: add eax,[rcx+r8*4]; inc r8; cmp r8d,edx; jl loop; done: ret
        const lines = await pseudo([0x31, 0xc0, 0x85, 0xd2, 0x7e, 0x0f, 0x45, 0x31, 0xc0, 0x42, 0x03, 0x04, 0x81, 0x49, 0xff, 0xc0, 0x41, 0x39, 0xd0, 0x7c, 0xf4, 0xc3]);
        const text = lines.join('\n');
        expect(text).toMatch(/\b(do|while)\b/);
        expect(text).toMatch(/result \+= \*\(int32_t \*\)\(a1 \+ v\d \* 4\);/);
        expect(text).not.toContain('goto');
        expect(text).toContain('return result;');
    });

    it('turns rep stosb into memset and keeps unknown instructions as __asm', async () => {
        // mov rdi, rcx; mov ecx, 0x40; xor eax, eax; rep stosb; cpuid; ret
        const text = (await pseudo([0x48, 0x89, 0xcf, 0xb9, 0x40, 0x00, 0x00, 0x00, 0x31, 0xc0, 0xf3, 0xaa, 0x0f, 0xa2, 0xc3])).join('\n');
        expect(text).toMatch(/memset\(a1, 0, 0x40\)/);
        expect(text).toMatch(/__asm \{ cpuid \}/);
    });

    it('maps every emitted statement back to instruction addresses', async () => {
        const { analysis, ctx } = await analyzeBytes(coffObject([0x39, 0xd1, 0x7e, 0x05, 0x89, 0xc8, 0x29, 0xd0, 0xc3, 0x8d, 0x04, 0x12, 0xc3]));
        if (!analysis.ok || !ctx) throw new Error('analysis');
        const r = decompile(ctx, analysis.functions[0].address);
        if (!r.ok) throw new Error(r.reason);
        const ret = r.lines.find((l) => l.text === 'return a1 - a2;')!;
        expect(ret.addrs.length).toBeGreaterThan(0);
        const iff = r.lines.find((l) => l.text.startsWith('if'))!;
        expect(iff.addrs).toContain(analysis.functions[0].address + 2); // the jle
    });
});

describe('decompiler: dataflow idioms', () => {
    it('recognises magic-number division and modulo', () => {
        const v = { k: 'var', name: 'x', size: 4 } as const;
        const mul = { k: 'bin', op: '*', a: { k: 'cast', t: 'int64_t', a: v, size: 8 }, b: { k: 'const', v: 0x55555556, size: 4 }, size: 8 } as const;
        const shr = { k: 'bin', op: '>>', a: { k: 'cast', t: 'uint64_t', a: mul, size: 8 }, b: { k: 'const', v: 32, size: 4 }, size: 8 } as const;
        const q = peep(shr);
        expect(q).toMatchObject({ k: 'bin', op: '/', b: { v: 3 } });
        const prod = { k: 'bin', op: '*', a: q, b: { k: 'const', v: 3, size: 4 }, size: 4 } as const;
        expect(peep({ k: 'bin', op: '!=', a: v, b: prod, size: 1 })).toMatchObject({ op: '!=', a: { op: '%' } });
    });
});

describe('structuring helpers', () => {
    it('computes dominators of a diamond with a loop', () => {
        // 1 -> 2, 3; 2 -> 4; 3 -> 4; 4 -> 1, 5
        const succ = new Map<number, number[]>([
            [1, [2, 3]],
            [2, [4]],
            [3, [4]],
            [4, [1, 5]],
            [5, []],
        ]);
        const idom = dominators(1, succ);
        expect(idom.get(4)).toBe(1);
        expect(idom.get(5)).toBe(4);
        expect(dominates(idom, 1, 5)).toBe(true);
        expect(dominates(idom, 2, 4)).toBe(false);
    });
});

describe.runIf(has)('decompiler on compiled fixtures', () => {
    for (const file of ['sample.exe', 'sample.elf', 'sample.obj']) {
        it(`loop() in ${file}: do-while with modulo, no goto`, async () => {
            const { analysis, ctx } = await analyzeBytes(new Uint8Array(readFileSync(FX + file)));
            if (!analysis.ok || !ctx) throw new Error('analysis');
            const fn = analysis.functions.find((f) => f.name === 'loop')!;
            const r = decompile(ctx, fn.address);
            if (!r.ok) throw new Error(r.reason);
            const text = r.lines.map((l) => l.text).join('\n');
            expect(text).toMatch(/loop\(int32_t a1\)/);
            expect(text).toMatch(/do \{/);
            expect(text).toContain('% 3');
            expect(text).not.toContain('goto');
        });
    }
    it('main() calls loop(5) and returns its value', async () => {
        const { analysis, ctx } = await analyzeBytes(new Uint8Array(readFileSync(FX + 'sample.exe')));
        if (!analysis.ok || !ctx) throw new Error('analysis');
        const r = decompile(ctx, analysis.functions.find((f) => f.name === 'main')!.address);
        if (!r.ok) throw new Error(r.reason);
        const text = r.lines.map((l) => l.text).join('\n');
        expect(text).toContain('__main();');
        expect(text).toContain('return loop(5);');
    });
    it.runIf(existsSync(FX + 'quincode_native.dll'))('decompiles every function of a large DLL without throwing', async () => {
        const { analysis, ctx } = await analyzeBytes(new Uint8Array(readFileSync(FX + 'quincode_native.dll')));
        if (!analysis.ok || !ctx) throw new Error('analysis');
        let ok = 0;
        for (const f of analysis.functions) if (decompile(ctx, f.address).ok) ok++;
        expect(ok / analysis.functions.length).toBeGreaterThan(0.99);
    }, 60_000);
});
