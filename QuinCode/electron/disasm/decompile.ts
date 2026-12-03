/**
 * Best-effort decompiler ("pseudocode") for x86 / x64 functions.
 *
 *  - Lifting: each basic block is executed symbolically over register families (rax, rcx…),
 *    producing C expressions; stores, calls and unknown instructions become statements.
 *    cmp/test/arithmetic flags are folded into the condition of the following jcc/setcc/cmov.
 *  - Dataflow: register liveness (iced's used-register info) decides which pending values are
 *    materialised at block ends; copies/constants propagate inside blocks; dead register
 *    assignments are removed. Stack slots relative to the entry stack pointer become
 *    local_XX / stack arguments; live-in argument registers become a1..aN (Win64 or System V).
 *  - Structuring: dominators / post-dominators and natural loops give if/else, while,
 *    do-while, break and continue; anything irreducible falls back to goto.
 *
 * Every emitted line carries the instruction addresses it came from, for linked selection.
 */
import type * as Iced from 'iced-x86';
import { functionBlocks, isTerminator, type Decoded, type DisasmContext } from './cfg';
import { sectionAt } from './image';
import type { DisasmPseudocode, PseudoLine } from './types';

export type PseudocodeResult = DisasmPseudocode;

export interface DecompileOptions {
    maxInstructions: number;
    maxBlocks: number;
    /** User renames / comments (address -> text). */
    names?: Map<number, string>;
    comments?: Map<number, string>;
}

const DEFAULTS: DecompileOptions = { maxInstructions: 6000, maxBlocks: 700 };

// ------------------------------------------------------------------ IR

type Expr =
    | { k: 'var'; name: string; size: number }
    | { k: 'const'; v: number; size: number }
    | { k: 'sym'; text: string; size: number }
    | { k: 'load'; addr: Expr; size: number; float?: boolean }
    | { k: 'bin'; op: string; a: Expr; b: Expr; size: number }
    | { k: 'un'; op: string; a: Expr; size: number }
    | { k: 'cast'; t: string; a: Expr; size: number }
    | { k: 'tern'; c: Expr; a: Expr; b: Expr; size: number }
    | { k: 'call'; fn: Expr; args: Expr[]; size: number }
    | { k: 'raw'; text: string; size: number };

type Stmt =
    | { k: 'assign'; dst: Expr; src: Expr; addrs: number[] }
    | { k: 'call'; e: Expr; ret: string | null; addrs: number[] }
    | { k: 'asm'; text: string; addrs: number[] }
    | { k: 'comment'; text: string; addrs: number[] };

type Term =
    | { k: 'ret'; e: Expr | null; addrs: number[] }
    | { k: 'goto'; t: number; addrs: number[] }
    | { k: 'cond'; c: Expr; t: number; f: number; addrs: number[] }
    | { k: 'indirect'; e: Expr; addrs: number[] }
    | { k: 'tail'; e: Expr; addrs: number[] }
    | { k: 'stop'; addrs: number[] };

interface LBlock {
    start: number;
    stmts: Stmt[];
    term: Term;
    succ: number[];
}

const v = (name: string, size: number): Expr => ({ k: 'var', name, size });
const c = (n: number, size = 4): Expr => ({ k: 'const', v: n, size });
const bin = (op: string, a: Expr, b: Expr, size = Math.max(a.size, b.size)): Expr => simplifyBin({ k: 'bin', op, a, b, size });

function simplifyBin(e: Extract<Expr, { k: 'bin' }>): Expr {
    const { op, a, b } = e;
    if (b.k === 'const') {
        if (b.v === 0 && (op === '+' || op === '-' || op === '|' || op === '^' || op === '<<' || op === '>>')) return a;
        if (b.v === 1 && (op === '*' || op === '/')) return a;
        if (a.k === 'const' && ['+', '-', '*', '&', '|', '^'].includes(op)) {
            const r = op === '+' ? a.v + b.v : op === '-' ? a.v - b.v : op === '*' ? a.v * b.v : op === '&' ? Number(BigInt(a.v) & BigInt(b.v)) : op === '|' ? Number(BigInt(a.v) | BigInt(b.v)) : Number(BigInt(a.v) ^ BigInt(b.v));
            return c(r, e.size);
        }
        // (x + c1) + c2
        if ((op === '+' || op === '-') && a.k === 'bin' && (a.op === '+' || a.op === '-') && a.b.k === 'const') {
            const n = (a.op === '+' ? a.b.v : -a.b.v) + (op === '+' ? b.v : -b.v);
            return n === 0 ? a.a : { k: 'bin', op: n < 0 ? '-' : '+', a: a.a, b: c(Math.abs(n), b.size), size: e.size };
        }
        if (op === '+' && b.v < 0) return { ...e, op: '-', b: c(-b.v, b.size) };
    }
    if (op === '+' && a.k === 'const' && b.k !== 'const') return simplifyBin({ ...e, a: b, b: a });
    return e;
}

function exprEq(a: Expr, b: Expr): boolean {
    if (a.k !== b.k || a.size !== b.size) return false;
    switch (a.k) {
        case 'var':
            return a.name === (b as typeof a).name;
        case 'const':
            return a.v === (b as typeof a).v;
        case 'sym':
        case 'raw':
            return a.text === (b as typeof a).text;
        case 'load':
            return exprEq(a.addr, (b as typeof a).addr);
        case 'bin':
            return a.op === (b as typeof a).op && exprEq(a.a, (b as typeof a).a) && exprEq(a.b, (b as typeof a).b);
        case 'un':
        case 'cast':
            return (a.k === 'un' ? a.op === (b as typeof a).op : a.t === (b as Extract<Expr, { k: 'cast' }>).t) && exprEq(a.a, (b as typeof a).a);
        default:
            return false;
    }
}

function exprSize(e: Expr): number {
    switch (e.k) {
        case 'load':
            return 1 + exprSize(e.addr);
        case 'bin':
            return 1 + exprSize(e.a) + exprSize(e.b);
        case 'un':
        case 'cast':
            return 1 + exprSize(e.a);
        case 'tern':
            return 1 + exprSize(e.c) + exprSize(e.a) + exprSize(e.b);
        case 'call':
            return 4;
        default:
            return 1;
    }
}

function hasLoadOrCall(e: Expr): boolean {
    switch (e.k) {
        case 'load':
        case 'call':
            return true;
        case 'bin':
            return hasLoadOrCall(e.a) || hasLoadOrCall(e.b);
        case 'un':
        case 'cast':
            return hasLoadOrCall(e.a);
        case 'tern':
            return hasLoadOrCall(e.c) || hasLoadOrCall(e.a) || hasLoadOrCall(e.b);
        default:
            return false;
    }
}

function mapExpr(e: Expr, f: (x: Expr) => Expr | null): Expr {
    const r = f(e);
    if (r) return r;
    switch (e.k) {
        case 'load':
            return { ...e, addr: mapExpr(e.addr, f) };
        case 'bin':
            return simplifyBin({ ...e, a: mapExpr(e.a, f), b: mapExpr(e.b, f) });
        case 'un':
        case 'cast':
            return { ...e, a: mapExpr(e.a, f) } as Expr;
        case 'tern':
            return { ...e, c: mapExpr(e.c, f), a: mapExpr(e.a, f), b: mapExpr(e.b, f) };
        case 'call':
            return { ...e, fn: mapExpr(e.fn, f), args: e.args.map((a) => mapExpr(a, f)) };
        default:
            return e;
    }
}

function forEachVar(e: Expr, f: (name: string, size: number) => void) {
    mapExpr(e, (x) => {
        if (x.k === 'var') f(x.name, x.size);
        return null;
    });
}

// ------------------------------------------------------------------ registers

const GPR = ['rax', 'rcx', 'rdx', 'rbx', 'rsp', 'rbp', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15'];
const NAMES: Record<string, [string, string, string, string]> = {
    rax: ['al', 'ax', 'eax', 'rax'], rcx: ['cl', 'cx', 'ecx', 'rcx'], rdx: ['dl', 'dx', 'edx', 'rdx'], rbx: ['bl', 'bx', 'ebx', 'rbx'],
    rsp: ['spl', 'sp', 'esp', 'rsp'], rbp: ['bpl', 'bp', 'ebp', 'rbp'], rsi: ['sil', 'si', 'esi', 'rsi'], rdi: ['dil', 'di', 'edi', 'rdi'],
};
for (let i = 8; i < 16; i++) NAMES[`r${i}`] = [`r${i}b`, `r${i}w`, `r${i}d`, `r${i}`];

/** Display name of a register family at a given width. */
function regName(fam: string, size: number): string {
    const n = NAMES[fam];
    if (!n) return fam;
    return size <= 1 ? n[0] : size === 2 ? n[1] : size === 4 ? n[2] : n[3];
}

const CC_WIN64 = ['rcx', 'rdx', 'r8', 'r9'];
const CC_SYSV = ['rdi', 'rsi', 'rdx', 'rcx', 'r8', 'r9'];
const VOLATILE_WIN64 = new Set(['rax', 'rcx', 'rdx', 'r8', 'r9', 'r10', 'r11', 'xmm0', 'xmm1', 'xmm2', 'xmm3', 'xmm4', 'xmm5']);
const VOLATILE_SYSV = new Set(['rax', 'rcx', 'rdx', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', ...Array.from({ length: 16 }, (_, i) => `xmm${i}`)]);
const VOLATILE_X86 = new Set(['rax', 'rcx', 'rdx']);

const typeName = (size: number, signed = true) => (size >= 16 ? '__m128' : `${signed ? '' : 'u'}int${Math.max(8, size * 8)}_t`);

function hex(n: number): string {
    if (n < 0) return '-' + hex(-n);
    return n < 10 ? String(n) : '0x' + n.toString(16);
}

// ------------------------------------------------------------------ decompiler

export function decompile(ctx: DisasmContext, start: number, opts: Partial<DecompileOptions> = {}): PseudocodeResult {
    const o = { ...DEFAULTS, ...opts };
    const ic = ctx.ic;
    const img = ctx.img;
    const FC = ic.FlowControl;
    const raw = functionBlocks(ctx, start, o.maxInstructions);
    if (!raw) return { ok: false, address: start, reason: 'No decodable code at this address.' };
    if (raw.truncated) return { ok: false, address: start, reason: `Function is larger than ${o.maxInstructions} instructions; pseudocode is limited to smaller functions.` };
    if (raw.blocks.length > o.maxBlocks) return { ok: false, address: start, reason: `Function has ${raw.blocks.length} basic blocks; pseudocode is limited to ${o.maxBlocks}.` };

    const x64 = img.bitness === 64;
    const sysv = img.format.startsWith('ELF');
    const argRegs = !x64 ? [] : sysv ? CC_SYSV : CC_WIN64;
    const volatile = !x64 ? VOLATILE_X86 : sysv ? VOLATILE_SYSV : VOLATILE_WIN64;
    const spFam = 'rsp';
    const warnings: string[] = [];
    const nameOf = (va: number) => o.names?.get(va) ?? ctx.nameOf(va);

    const blockByStart = new Map<number, Decoded[]>(raw.blocks.map((b) => [b[0].address, b]));
    const infoFactory = new ic.InstructionInfoFactory();
    const fmt = ctx.formatter;
    const famOf = (r: Iced.Register): string | null => {
        if (r === ic.Register.None) return null;
        const full = ic.RegisterExt.fullRegister(r);
        const name = fmt.formatRegister(full);
        if (name.startsWith('zmm') || name.startsWith('ymm')) return 'xmm' + name.slice(3);
        if (name === 'rip' || name === 'eip') return null;
        if (!x64 && /^e[a-z]{2}$/.test(name)) return 'r' + name.slice(1);
        return name;
    };
    const regSize = (r: Iced.Register) => (ic.RegisterExt.isGPR8(r) ? 1 : ic.RegisterExt.isGPR16(r) ? 2 : ic.RegisterExt.isGPR32(r) ? 4 : ic.RegisterExt.isGPR64(r) ? 8 : 16);

    // ---- per-block use/def for liveness (register families)
    interface Pre {
        use: Set<string>;
        def: Set<string>;
        spIn: number | null;
    }
    const pre = new Map<number, Pre>();
    const succsOf = (b: Decoded[]): number[] => {
        const last = b[b.length - 1];
        const out: number[] = [];
        if (last.flow === FC.ConditionalBranch) {
            if (last.target != null && blockByStart.has(last.target)) out.push(last.target);
            if (blockByStart.has(last.next)) out.push(last.next);
        } else if (last.flow === FC.UnconditionalBranch) {
            if (last.target != null && blockByStart.has(last.target)) out.push(last.target);
        } else if (!isTerminator(last.flow, FC) && blockByStart.has(last.next) && !(last.flow === FC.Call && ctx.isNoReturn(last.target))) out.push(last.next);
        return out;
    };
    let writesRax = false;
    for (const b of raw.blocks) {
        const use = new Set<string>();
        const def = new Set<string>();
        for (const d of b) {
            ctx.decode(d.address);
            const ins = ctx.instr;
            const mn = fmt.formatMnemonic(ins);
            const zeroIdiom = (mn === 'xor' || mn === 'sub' || mn === 'pxor' || mn === 'xorps') && ins.opCount === 2 && ins.op0Kind === ic.OpKind.Register && ins.op1Kind === ic.OpKind.Register && ins.op0Register === ins.op1Register;
            const info = infoFactory.info(ins);
            const regs = info.usedRegisters() as Iced.UsedRegister[];
            const reads: string[] = [];
            const writes: string[] = [];
            for (const ur of regs) {
                const fam = famOf(ur.register);
                const acc = ur.access;
                ur.free();
                if (!fam || fam === spFam) continue;
                if (!zeroIdiom && (acc === ic.OpAccess.Read || acc === ic.OpAccess.CondRead || acc === ic.OpAccess.ReadWrite || acc === ic.OpAccess.ReadCondWrite)) reads.push(fam);
                if (acc === ic.OpAccess.Write || acc === ic.OpAccess.ReadWrite || acc === ic.OpAccess.CondWrite || acc === ic.OpAccess.ReadCondWrite) writes.push(fam);
            }
            info.free();
            if (d.flow === FC.Call || d.flow === FC.IndirectCall) {
                // Arguments: only registers set up in this block count as passed (a heuristic that
                // keeps callers from looking like they take every argument register).
                reads.push(...argRegs.filter((r) => def.has(r)));
                writes.push(...volatile);
            }
            if (d.flow === FC.Return) reads.push('rax');
            for (const r of reads) if (!def.has(r)) use.add(r);
            for (const w of writes) {
                def.add(w);
                if (w === 'rax' && d.flow !== FC.Call && d.flow !== FC.IndirectCall) writesRax = true;
                if (w === 'rax' && (d.flow === FC.Call || d.flow === FC.IndirectCall)) writesRax = true;
            }
        }
        pre.set(b[0].address, { use, def, spIn: null });
    }
    infoFactory.free();

    // Liveness (backwards, iterative).
    const succ = new Map<number, number[]>(raw.blocks.map((b) => [b[0].address, succsOf(b)]));
    const liveIn = new Map<number, Set<string>>();
    const liveOut = new Map<number, Set<string>>();
    for (const b of raw.blocks) {
        liveIn.set(b[0].address, new Set());
        liveOut.set(b[0].address, new Set());
    }
    for (let changed = true, guard = 0; changed && guard < 100; guard++) {
        changed = false;
        for (let i = raw.blocks.length - 1; i >= 0; i--) {
            const a = raw.blocks[i][0].address;
            const out = new Set<string>();
            for (const s of succ.get(a)!) for (const r of liveIn.get(s)!) out.add(r);
            const p = pre.get(a)!;
            const inn = new Set(p.use);
            for (const r of out) if (!p.def.has(r)) inn.add(r);
            if (inn.size !== liveIn.get(a)!.size || out.size !== liveOut.get(a)!.size) changed = true;
            liveIn.set(a, inn);
            liveOut.set(a, out);
        }
    }
    const entryLive = liveIn.get(start) ?? new Set<string>();
    let nArgs = 0;
    argRegs.forEach((r, i) => {
        if (entryLive.has(r)) nArgs = i + 1;
    });
    const argName = new Map<string, string>();
    argRegs.slice(0, nArgs).forEach((r, i) => argName.set(r, `a${i + 1}`));
    const returnsValue = writesRax;

    // ---- stack pointer delta at block entries (relative to the entry rsp)
    const spIn = new Map<number, number>([[start, 0]]);
    const rbpOff = { v: null as number | null };

    // ---- symbolic lifting
    const varSizes = new Map<string, number>();
    const pointerVars = new Set<string>();
    const boolVars = new Set<string>();
    const floatVars = new Map<string, 'float' | 'double'>();
    const stackArgs = new Map<string, number>();
    const noteVar = (name: string, size: number) => varSizes.set(name, Math.max(varSizes.get(name) ?? 0, size));
    const famVar = (fam: string, size: number): Expr => {
        const name = argName.get(fam) ?? fam;
        noteVar(name, size);
        return v(name, size);
    };
    const dataName = (addr: number, size: number) => {
        const n = nameOf(addr);
        if (n) return n.startsWith('__imp_') ? n.slice(6) : n;
        const p = size === 1 ? 'byte' : size === 2 ? 'word' : size === 4 ? 'dword' : size === 8 ? 'qword' : 'unk';
        return `${p}_${addr.toString(16)}`;
    };
    const slotName = (off: number): string => {
        if (off < 0) return `local_${(-off).toString(16)}`;
        if (!x64) {
            if (off >= 4) return `a${Math.floor((off - 4) / 4) + 1}`;
        } else if (sysv) {
            if (off >= 8) return `a${7 + Math.floor((off - 8) / 8)}`;
        } else {
            if (off >= 0x28) return `a${5 + Math.floor((off - 0x28) / 8)}`;
            if (off >= 8) return `home_${argRegs[Math.floor((off - 8) / 8)] ?? off.toString(16)}`;
        }
        return `ret_addr_${off.toString(16)}`;
    };

    const lifted: LBlock[] = [];
    const order = bfsOrder(start, succ);
    for (const bStart of order) {
        const insts = blockByStart.get(bStart)!;
        let sp = spIn.get(bStart) ?? 0;
        const state = new Map<string, Expr>();
        const stmts: Stmt[] = [];
        let flags: { kind: 'cmp' | 'test' | 'res'; a: Expr; b: Expr; size: number } | null = null;
        let pendingAddrs: number[] = [];
        const pushArgs: Expr[] = [];
        const writtenSinceCall = new Set<string>();
        let term: Term | null = null;

        const read = (fam: string, size: number): Expr => {
            const s = state.get(fam);
            if (!s) return famVar(fam, size);
            if (s.size > size && s.k !== 'const') return { k: 'cast', t: typeName(size), a: s, size };
            return s;
        };
        const materialize = (fam: string) => {
            const e = state.get(fam);
            if (!e || (e.k === 'var' && e.name === (argName.get(fam) ?? fam))) return;
            const dst = famVar(fam, e.size);
            stmts.push({ k: 'assign', dst, src: e, addrs: pendingAddrs });
            if (flags && e.k !== 'var' && e.k !== 'const') {
                const repl = (x: Expr) => (exprEq(x, e) ? dst : null);
                flags = { ...flags, a: mapExpr(flags.a, repl), b: mapExpr(flags.b, repl) };
            }
            state.set(fam, dst);
        };
        const write = (fam: string, e: Expr) => {
            // Values that other pending registers reference must be captured first.
            for (const [f, val] of state) {
                if (f === fam) continue;
                let refs = false;
                forEachVar(val, (n) => {
                    if (n === (argName.get(fam) ?? fam)) refs = true;
                });
                if (refs) materialize(f);
            }
            if (flags) {
                let refs = false;
                for (const x of [flags.a, flags.b])
                    forEachVar(x, (n) => {
                        if (n === (argName.get(fam) ?? fam)) refs = true;
                    });
                if (refs) {
                    // keep flags meaningful: snapshot the old value into a temp
                    const tmp = famVar(fam, read(fam, 8).size);
                    void tmp;
                }
            }
            state.set(fam, e);
            writtenSinceCall.add(fam);
            if (exprSize(e) > 14) materialize(fam);
        };
        const flushLoads = () => {
            for (const [f, val] of state) if (hasLoadOrCall(val)) materialize(f);
        };

        const memAddr = (ins: Iced.Instruction, deref = true, regSz?: number): { expr: Expr; slot?: string; abs?: number } => {
            const base = ins.memoryBase;
            const index = ins.memoryIndex;
            const disp = Number(ins.memoryDisplacementU64 > 0x7fffffffffffffffn ? ins.memoryDisplacementU64 - 0x10000000000000000n : ins.memoryDisplacementU64);
            if (ins.isIpRelMemoryOperand) {
                const a = Number(ins.ipRelMemoryAddress);
                const rl = ctx.relocAt(ins);
                return { expr: c(rl?.target ?? a, 8), abs: rl?.target ?? a };
            }
            const bf = famOf(base);
            if (index === ic.Register.None) {
                if (bf === 'rsp') return { expr: c(0), slot: slotName(sp + disp) };
                if (bf === 'rbp' && rbpOff.v != null) return { expr: c(0), slot: slotName(rbpOff.v + disp) };
                if (base === ic.Register.None) {
                    const dispU = Number(ins.memoryDisplacementU64);
                    return { expr: c(dispU, 8), abs: dispU };
                }
            }
            let e: Expr | null = bf ? read(bf, regSz ?? regSize(base)) : null;
            if (e && deref && e.k === 'var') pointerVars.add(e.name);
            if (index !== ic.Register.None) {
                const ifam = famOf(index)!;
                const ie = read(ifam, regSz ?? regSize(index));
                const scaled = ins.memoryIndexScale > 1 ? bin('*', ie, c(ins.memoryIndexScale)) : ie;
                e = e ? bin('+', e, scaled, 8) : scaled;
            }
            if (disp) e = e ? bin('+', e, c(disp, 8), 8) : c(disp, 8);
            return { expr: e ?? c(0, 8) };
        };
        const memSize = (ins: Iced.Instruction) => ic.MemorySizeExt.size(ins.memorySize) || (x64 ? 8 : 4);
        const absExpr = (addr: number, size: number, isLoad: boolean): Expr => {
            const str = ctx.stringAt(addr);
            if (!isLoad && str) return { k: 'sym', text: JSON.stringify(str), size: 8 };
            const n = dataName(addr, size);
            if (!isLoad) return nameOf(addr) && ctx.img.functions.has(addr) ? { k: 'sym', text: n, size: 8 } : { k: 'sym', text: '&' + n, size: 8 };
            noteVar(n, size);
            return { k: 'sym', text: n, size };
        };
        const readOp = (ins: Iced.Instruction, i: number, sizeHint?: number): Expr => {
            const kind = ins.opKind(i);
            if (kind === ic.OpKind.Register) {
                const r = ins.opRegister(i);
                const fam = famOf(r);
                if (!fam) return { k: 'raw', text: fmt.formatRegister(r), size: regSize(r) };
                return read(fam, regSize(r));
            }
            if (kind === ic.OpKind.Memory) {
                const size = memSize(ins);
                const m = memAddr(ins);
                if (m.slot) {
                    noteVar(m.slot, size);
                    if (/^a\d+$/.test(m.slot)) stackArgs.set(m.slot, Math.max(stackArgs.get(m.slot) ?? 0, size));
                    return v(m.slot, size);
                }
                if (m.abs != null) return absExpr(m.abs, size, true);
                return { k: 'load', addr: m.expr, size };
            }
            if (kind >= ic.OpKind.Immediate8 && kind <= ic.OpKind.Immediate32to64) {
                let n = Number(BigInt.asIntN(64, ins.immediate(i)));
                const size = sizeHint ?? 4;
                if (kind === ic.OpKind.Immediate32 && n > 0x7fffffff && size === 4) n = n | 0;
                if (n > 0x10000 && sectionAt(img, n)) return absExpr(n, size, false);
                return c(n, size);
            }
            return { k: 'raw', text: fmt.formatOperand(ins, i), size: 8 };
        };
        const opSize = (ins: Iced.Instruction, i: number) => {
            const kind = ins.opKind(i);
            if (kind === ic.OpKind.Register) return regSize(ins.opRegister(i));
            if (kind === ic.OpKind.Memory) return memSize(ins);
            return 4;
        };
        const writeOp = (ins: Iced.Instruction, i: number, e: Expr) => {
            const kind = ins.opKind(i);
            if (kind === ic.OpKind.Register) {
                const r = ins.opRegister(i);
                const fam = famOf(r);
                if (!fam) return;
                const size = regSize(r);
                if (fam.startsWith('xmm') && !floatVars.has(fam)) {
                    /* type decided by the mnemonic */
                }
                write(fam, e.size !== size && e.k !== 'const' && size < 16 ? { ...e, size } : e.k === 'const' ? { ...e, size } : e);
                return;
            }
            if (kind === ic.OpKind.Memory) {
                const size = memSize(ins);
                const m = memAddr(ins);
                flushLoads();
                let dst: Expr;
                if (m.slot) {
                    noteVar(m.slot, size);
                    dst = v(m.slot, size);
                    // a stack slot is a variable: pending registers that read it must be captured
                    for (const [f, val] of state) {
                        let refs = false;
                        forEachVar(val, (n) => {
                            if (n === m.slot) refs = true;
                        });
                        if (refs) materialize(f);
                    }
                } else if (m.abs != null) dst = absExpr(m.abs, size, true);
                else dst = { k: 'load', addr: m.expr, size };
                stmts.push({ k: 'assign', dst, src: e, addrs: pendingAddrs });
                pendingAddrs = [];
            }
        };
        const condFor = (cc: number): Expr => {
            const CC = ic.ConditionCode;
            if (!flags) return { k: 'raw', text: `/* flags */ cc_${CC[cc] ?? cc}`, size: 1 };
            const { kind, a, b, size } = flags;
            const u = (x: Expr): Expr => (x.k === 'const' ? x : { k: 'cast', t: typeName(size, false), a: x, size });
            const cmp = (op: string, x: Expr, y: Expr): Expr => ({ k: 'bin', op, a: x, b: y, size: 1 });
            let x = a;
            let y = b;
            if (kind === 'test') {
                x = exprEq(a, b) ? a : bin('&', a, b);
                y = c(0, size);
            } else if (kind === 'res') y = c(0, size);
            switch (cc) {
                case CC.e:
                    return cmp('==', x, y);
                case CC.ne:
                    return cmp('!=', x, y);
                case CC.l:
                    return cmp('<', x, y);
                case CC.le:
                    return cmp('<=', x, y);
                case CC.g:
                    return cmp('>', x, y);
                case CC.ge:
                    return cmp('>=', x, y);
                case CC.s:
                    return kind === 'cmp' ? cmp('<', bin('-', x, y), c(0, size)) : cmp('<', x, y);
                case CC.ns:
                    return kind === 'cmp' ? cmp('>=', bin('-', x, y), c(0, size)) : cmp('>=', x, y);
                case CC.b:
                    return kind === 'cmp' ? cmp('<', u(x), y) : { k: 'raw', text: 'CARRY', size: 1 };
                case CC.be:
                    return kind === 'cmp' ? cmp('<=', u(x), y) : cmp('==', x, y);
                case CC.a:
                    return kind === 'cmp' ? cmp('>', u(x), y) : cmp('!=', x, y);
                case CC.ae:
                    return kind === 'cmp' ? cmp('>=', u(x), y) : { k: 'raw', text: 'true', size: 1 };
                default:
                    return { k: 'raw', text: `/* ${CC[cc]} */ PARITY_OR_OVERFLOW`, size: 1 };
            }
        };
        const arith = (ins: Iced.Instruction, op: string) => {
            const size = opSize(ins, 0);
            const a = readOp(ins, 0);
            const b = readOp(ins, 1, size);
            const r = bin(op, a, b, size);
            writeOp(ins, 0, r);
            flags = op === '-' ? { kind: 'cmp', a, b, size } : { kind: 'res', a: readOp(ins, 0), b: c(0), size };
        };
        const emitCall = (d: Decoded, ins: Iced.Instruction, tail: boolean) => {
            let fn: Expr;
            if (d.target != null) fn = { k: 'sym', text: nameOf(d.target) ?? `sub_${d.target.toString(16)}`, size: 8 };
            else if (ctx.relocName(d.address, d.size)) fn = { k: 'sym', text: ctx.relocName(d.address, d.size)!.replace(/^__imp_/, ''), size: 8 };
            else {
                const imp = ctx.indirectName();
                if (imp) fn = { k: 'sym', text: imp.replace(/^__imp_/, ''), size: 8 };
                else {
                    const t = readOp(ins, 0);
                    fn = t.k === 'sym' ? { ...t, text: t.text.replace(/^__imp_/, '') } : t;
                }
            }
            let args: Expr[] = [];
            if (x64) {
                let n = 0;
                argRegs.forEach((r, i) => {
                    if (writtenSinceCall.has(r)) n = i + 1;
                });
                args = argRegs.slice(0, n).map((r) => read(r, state.get(r)?.size ?? 8));
            } else args = pushArgs.splice(0).reverse();
            flushLoadsExcept(new Set(argRegs));
            const call: Expr = { k: 'call', fn, args, size: x64 ? 8 : 4 };
            if (tail) return call;
            stmts.push({ k: 'call', e: call, ret: 'rax', addrs: [...pendingAddrs, d.address] });
            pendingAddrs = [];
            for (const r of volatile) state.delete(r);
            writtenSinceCall.clear();
            flags = null;
            return call;
        };
        const flushLoadsExcept = (keep: Set<string>) => {
            for (const [f, val] of state) if (!keep.has(f) && !volatile.has(f) && hasLoadOrCall(val)) materialize(f);
            // callee-saved registers keep pending pure values; volatile non-arg ones die with the call
            for (const [f, val] of state) if (!keep.has(f) && !volatile.has(f) && val.k !== 'const') materialize(f);
        };

        for (const d of insts) {
            ctx.decode(d.address);
            const ins = ctx.instr;
            const mn = fmt.formatMnemonic(ins).replace(/^(rep|repe|repne|lock|notrack|bnd) /, '');
            const prefixRep = ins.hasRepPrefix || ins.hasRepePrefix;
            pendingAddrs.push(d.address);
            const n = ins.opCount;
            const r0 = n > 0 && ins.op0Kind === ic.OpKind.Register ? famOf(ins.op0Register) : null;
            const r1 = n > 1 && ins.op1Kind === ic.OpKind.Register ? famOf(ins.op1Register) : null;
            const isLast = d === insts[insts.length - 1];
            if (n > 0 && ins.op0Kind === ic.OpKind.Memory && !/^(cmp|test|ucomis|comis|push|lea|bt$|prefetch|nop)/.test(mn)) flushLoads();

            if (d.flow === FC.Return) {
                term = { k: 'ret', e: returnsValue ? read('rax', x64 ? (varSizes.get('rax') ?? 4) : 4) : null, addrs: pendingAddrs };
                break;
            }
            if (d.flow === FC.Call || d.flow === FC.IndirectCall) {
                emitCall(d, ins, false);
                if (ctx.isNoReturn(d.target)) {
                    term = { k: 'stop', addrs: [d.address] };
                    break;
                }
                continue;
            }
            if (d.flow === FC.ConditionalBranch) {
                const cond = condFor(ins.conditionCode);
                // materialise live-out values before the branch
                for (const f of [...state.keys()]) if (liveOut.get(bStart)!.has(f)) materialize(f);
                const cnd = flags ? condFor(ins.conditionCode) : cond;
                term = { k: 'cond', c: cnd, t: d.target ?? -1, f: d.next, addrs: [...pendingAddrs] };
                break;
            }
            if (d.flow === FC.UnconditionalBranch) {
                if (d.target != null && !blockByStart.has(d.target)) {
                    term = { k: 'tail', e: emitCall(d, ins, true), addrs: pendingAddrs };
                } else term = { k: 'goto', t: d.target ?? -1, addrs: pendingAddrs };
                break;
            }
            if (d.flow === FC.IndirectBranch) {
                const imp = ctx.indirectName();
                term = imp ? { k: 'tail', e: { k: 'call', fn: { k: 'sym', text: imp.replace(/^__imp_/, ''), size: 8 }, args: [], size: 8 }, addrs: pendingAddrs } : { k: 'indirect', e: readOp(ins, 0), addrs: pendingAddrs };
                break;
            }
            if (d.flow === FC.Interrupt || d.flow === FC.Exception || d.flow === -1) {
                if (mn === 'int3' || d.flow === -1) {
                    term = { k: 'stop', addrs: pendingAddrs };
                    break;
                }
                stmts.push({ k: 'asm', text: mn === 'ud2' ? '__ud2();' : mn === 'int' && fmt.formatAllOperands(ins) === '0x29' ? '__fastfail(ecx);' : `__asm { ${mn} ${fmt.formatAllOperands(ins)} }`.replace(/\s+}/, ' }'), addrs: pendingAddrs });
                pendingAddrs = [];
                if (d.flow === FC.Exception) {
                    term = { k: 'stop', addrs: [] };
                    break;
                }
                continue;
            }

            let handled = true;
            switch (mn) {
                case 'nop':
                case 'endbr64':
                case 'endbr32':
                case 'pause':
                case 'prefetchnta':
                case 'prefetcht0':
                    break;
                case 'push': {
                    sp -= x64 ? 8 : 4;
                    if (!x64 && !(r0 && (r0 === 'rbp' || r0 === 'rbx' || r0 === 'rsi' || r0 === 'rdi') && stmts.length === 0 && bStart === start)) pushArgs.push(readOp(ins, 0));
                    break;
                }
                case 'pop':
                    sp += x64 ? 8 : 4;
                    if (r0 && !['rbx', 'rbp', 'rsi', 'rdi', 'r12', 'r13', 'r14', 'r15'].includes(r0)) state.set(r0, { k: 'raw', text: 'pop()', size: 8 });
                    break;
                case 'leave':
                    if (rbpOff.v != null) sp = rbpOff.v + (x64 ? 8 : 4);
                    break;
                case 'mov':
                case 'movabs':
                case 'movss':
                case 'movsd':
                case 'movaps':
                case 'movups':
                case 'movapd':
                case 'movupd':
                case 'movdqa':
                case 'movdqu':
                case 'movq':
                case 'movd': {
                    if (n !== 2) {
                        handled = false;
                        break;
                    }
                    if (r0 === 'rbp' && r1 === 'rsp') {
                        rbpOff.v = sp;
                        break;
                    }
                    if (r0 === 'rsp') {
                        handled = false;
                        break;
                    }
                    if (mn === 'movss' || mn === 'movsd') for (const f of [r0, r1]) if (f?.startsWith('xmm')) floatVars.set(f, mn === 'movss' ? 'float' : 'double');
                    const e = readOp(ins, 1, opSize(ins, 0));
                    if (mn === 'movss' || mn === 'movsd') {
                        if (e.k === 'load') e.float = true;
                    }
                    writeOp(ins, 0, e);
                    break;
                }
                case 'movzx':
                    writeOp(ins, 0, { k: 'cast', t: typeName(opSize(ins, 1), false), a: readOp(ins, 1), size: opSize(ins, 0) });
                    break;
                case 'movsx':
                case 'movsxd':
                    writeOp(ins, 0, { k: 'cast', t: typeName(opSize(ins, 0)), a: readOp(ins, 1), size: opSize(ins, 0) });
                    break;
                case 'cdqe':
                    write('rax', { k: 'cast', t: 'int64_t', a: read('rax', 4), size: 8 });
                    break;
                case 'cwde':
                    write('rax', { k: 'cast', t: 'int32_t', a: read('rax', 2), size: 4 });
                    break;
                case 'cdq':
                case 'cqo':
                    write('rdx', { k: 'raw', text: `(${regName('rax', mn === 'cdq' ? 4 : 8)} < 0 ? -1 : 0)`, size: mn === 'cdq' ? 4 : 8 });
                    break;
                case 'lea': {
                    if (r0 === 'rsp') {
                        sp += Number(BigInt.asIntN(64, ins.memoryDisplacementU64));
                        break;
                    }
                    const m = memAddr(ins, false, opSize(ins, 0) < 8 ? opSize(ins, 0) : undefined);
                    if (r0 === 'rbp' && famOf(ins.memoryBase) === 'rsp' && ins.memoryIndex === ic.Register.None) {
                        rbpOff.v = sp + Number(BigInt.asIntN(64, ins.memoryDisplacementU64));
                        break;
                    }
                    const e: Expr = m.slot ? { k: 'un', op: '&', a: v(m.slot, 8), size: 8 } : m.abs != null ? absExpr(m.abs, 8, false) : m.expr;
                    if (m.slot) noteVar(m.slot, varSizes.get(m.slot) ?? 8);
                    writeOp(ins, 0, e);
                    break;
                }
                case 'add':
                case 'sub':
                    if (r0 === 'rsp' && ins.op1Kind !== ic.OpKind.Register) {
                        const k = Number(BigInt.asIntN(64, ins.immediate(1)));
                        sp += mn === 'add' ? k : -k;
                        break;
                    }
                    if (mn === 'sub' && r0 && r0 === r1) {
                        writeOp(ins, 0, c(0, opSize(ins, 0)));
                        flags = { kind: 'res', a: c(0), b: c(0), size: 4 };
                        break;
                    }
                    arith(ins, mn === 'add' ? '+' : '-');
                    break;
                case 'addss':
                case 'addsd':
                case 'subss':
                case 'subsd':
                case 'mulss':
                case 'mulsd':
                case 'divss':
                case 'divsd': {
                    if (r0) floatVars.set(r0, mn.endsWith('ss') ? 'float' : 'double');
                    const op = mn.startsWith('add') ? '+' : mn.startsWith('sub') ? '-' : mn.startsWith('mul') ? '*' : '/';
                    writeOp(ins, 0, bin(op, readOp(ins, 0), readOp(ins, 1), 16));
                    break;
                }
                case 'and':
                    arith(ins, '&');
                    break;
                case 'or':
                    arith(ins, '|');
                    break;
                case 'xor':
                case 'pxor':
                case 'xorps':
                case 'xorpd':
                    if (r0 && r0 === r1) {
                        writeOp(ins, 0, c(0, opSize(ins, 0)));
                        flags = { kind: 'res', a: c(0), b: c(0), size: 4 };
                    } else arith(ins, '^');
                    break;
                case 'shl':
                case 'sal':
                    arith(ins, '<<');
                    break;
                case 'shr':
                case 'sar': {
                    const size = opSize(ins, 0);
                    const a = readOp(ins, 0);
                    const r = bin('>>', mn === 'shr' ? { k: 'cast', t: typeName(size, false), a, size } : a, readOp(ins, 1), size);
                    writeOp(ins, 0, r);
                    flags = { kind: 'res', a: readOp(ins, 0), b: c(0), size };
                    break;
                }
                case 'rol':
                case 'ror':
                    writeOp(ins, 0, { k: 'call', fn: { k: 'sym', text: mn === 'rol' ? '__ROL__' : '__ROR__', size: 8 }, args: [readOp(ins, 0), readOp(ins, 1)], size: opSize(ins, 0) });
                    flags = null;
                    break;
                case 'inc':
                case 'dec': {
                    const size = opSize(ins, 0);
                    writeOp(ins, 0, bin(mn === 'inc' ? '+' : '-', readOp(ins, 0), c(1, size), size));
                    flags = { kind: 'res', a: readOp(ins, 0), b: c(0), size };
                    break;
                }
                case 'neg':
                    writeOp(ins, 0, { k: 'un', op: '-', a: readOp(ins, 0), size: opSize(ins, 0) });
                    flags = { kind: 'res', a: readOp(ins, 0), b: c(0), size: opSize(ins, 0) };
                    break;
                case 'not':
                    writeOp(ins, 0, { k: 'un', op: '~', a: readOp(ins, 0), size: opSize(ins, 0) });
                    break;
                case 'imul':
                    if (n === 2) arith(ins, '*');
                    else if (n === 3) writeOp(ins, 0, bin('*', readOp(ins, 1), readOp(ins, 2, opSize(ins, 0)), opSize(ins, 0)));
                    else {
                        const size = opSize(ins, 0);
                        const a = read('rax', size);
                        write('rax', bin('*', a, readOp(ins, 0), size));
                    }
                    if (n !== 2) flags = null;
                    break;
                case 'mul': {
                    const size = opSize(ins, 0);
                    write('rax', bin('*', read('rax', size), readOp(ins, 0), size));
                    flags = null;
                    break;
                }
                case 'div':
                case 'idiv': {
                    const size = opSize(ins, 0);
                    const a = mn === 'div' ? ({ k: 'cast', t: typeName(size, false), a: read('rax', size), size } as Expr) : read('rax', size);
                    const b = readOp(ins, 0);
                    const q = bin('/', a, b, size);
                    const rem = bin('%', a, b, size);
                    state.set('rdx', rem);
                    write('rax', q);
                    writtenSinceCall.add('rdx');
                    flags = null;
                    break;
                }
                case 'cmp':
                    flags = { kind: 'cmp', a: readOp(ins, 0), b: readOp(ins, 1, opSize(ins, 0)), size: opSize(ins, 0) };
                    break;
                case 'test':
                    flags = { kind: 'test', a: readOp(ins, 0), b: readOp(ins, 1, opSize(ins, 0)), size: opSize(ins, 0) };
                    break;
                case 'ucomiss':
                case 'ucomisd':
                case 'comiss':
                case 'comisd':
                    flags = { kind: 'cmp', a: readOp(ins, 0), b: readOp(ins, 1), size: 16 };
                    break;
                case 'xchg':
                    if (r0 && r1) {
                        const a = read(r0, opSize(ins, 0));
                        const b = read(r1, opSize(ins, 1));
                        materialize(r0);
                        materialize(r1);
                        state.set(r0, b);
                        state.set(r1, a);
                    } else handled = false;
                    break;
                case 'cvtsi2sd':
                case 'cvtsi2ss':
                case 'cvttsd2si':
                case 'cvttss2si':
                case 'cvtss2sd':
                case 'cvtsd2ss': {
                    const to = mn.endsWith('sd') ? 'double' : mn.endsWith('ss') ? 'float' : typeName(opSize(ins, 0));
                    if (r0?.startsWith('xmm')) floatVars.set(r0, to === 'float' ? 'float' : 'double');
                    writeOp(ins, 0, { k: 'cast', t: to, a: readOp(ins, 1), size: opSize(ins, 0) });
                    break;
                }
                case 'stosb':
                case 'stosd':
                case 'stosq':
                case 'movsb':
                case 'movsd_':
                case 'movsq':
                    if (prefixRep) {
                        const unit = mn.endsWith('b') ? 1 : mn.endsWith('d') ? 4 : 8;
                        const count = unit === 1 ? read('rcx', 8) : bin('*', read('rcx', 8), c(unit));
                        const call: Expr = mn.startsWith('stos')
                            ? { k: 'call', fn: { k: 'sym', text: 'memset', size: 8 }, args: [read('rdi', 8), read('rax', 1), count], size: 8 }
                            : { k: 'call', fn: { k: 'sym', text: 'memcpy', size: 8 }, args: [read('rdi', 8), read('rsi', 8), count], size: 8 };
                        flushLoads();
                        stmts.push({ k: 'call', e: call, ret: null, addrs: pendingAddrs });
                        pendingAddrs = [];
                        state.delete('rdi');
                        state.delete('rsi');
                        state.set('rcx', c(0, 8));
                    } else handled = false;
                    break;
                default:
                    if (/^set/.test(mn) && n === 1) {
                        writeOp(ins, 0, condFor(ins.conditionCode));
                        if (r0) boolVars.add(argName.get(r0) ?? r0);
                    } else if (/^cmov/.test(mn) && n === 2) {
                        writeOp(ins, 0, { k: 'tern', c: condFor(ins.conditionCode), a: readOp(ins, 1), b: readOp(ins, 0), size: opSize(ins, 0) });
                    } else handled = false;
            }
            if (!handled) {
                // Unknown to the lifter: keep the instruction verbatim and forget what it writes.
                flushLoads();
                stmts.push({ k: 'asm', text: `__asm { ${mn} ${fmt.formatAllOperands(ins)} }`.replace(' }', ' }').replace(/\s+}/, ' }'), addrs: pendingAddrs });
                pendingAddrs = [];
                const info = new ic.InstructionInfoFactory();
                const ii = info.info(ins);
                for (const ur of ii.usedRegisters() as Iced.UsedRegister[]) {
                    const fam = famOf(ur.register);
                    if (fam && fam !== 'rsp' && (ur.access === ic.OpAccess.Write || ur.access === ic.OpAccess.ReadWrite || ur.access === ic.OpAccess.CondWrite || ur.access === ic.OpAccess.ReadCondWrite)) {
                        state.delete(fam);
                        writtenSinceCall.add(fam);
                    }
                    ur.free();
                }
                ii.free();
                info.free();
                flags = null;
            }
            if (isLast && !term) {
                // falls through into the next block
            }
        }
        if (!term) {
            const s = succ.get(bStart)!;
            term = s.length ? { k: 'goto', t: s[0], addrs: [] } : { k: 'stop', addrs: [] };
        }
        // Materialise live-out registers (conditional branches already did it).
        if (term.k !== 'cond') {
            const keepAddrs = pendingAddrs;
            for (const f of [...state.keys()]) {
                if (liveOut.get(bStart)!.has(f) && !(term.k === 'ret' && f === 'rax')) materialize(f);
            }
            pendingAddrs = keepAddrs;
            if (term.k === 'ret' && term.e) term = { ...term, e: returnsValue ? read('rax', term.e.size) : null };
        }
        for (const s of succ.get(bStart)!) if (!spIn.has(s)) spIn.set(s, sp);
        lifted.push({ start: bStart, stmts, term, succ: succ.get(bStart)! });
    }

    const isRegVar = (name: string) => GPR.includes(name) || name.startsWith('xmm');
    // ---- dead register assignments, block-local backwards pass seeded with live-out
    for (const b of lifted) {
        const L = new Set<string>();
        for (const r of liveOut.get(b.start) ?? []) L.add(argName.get(r) ?? r);
        const addReads = (e: Expr | null) => e && forEachVar(e, (n) => L.add(n));
        const t = b.term;
        if (t.k === 'ret' || t.k === 'indirect' || t.k === 'tail') addReads(t.e);
        if (t.k === 'cond') addReads(t.c);
        const out: Stmt[] = [];
        for (let i = b.stmts.length - 1; i >= 0; i--) {
            const s = b.stmts[i];
            if (s.k === 'assign' && s.dst.k === 'var' && isRegVar(s.dst.name)) {
                if (!L.has(s.dst.name)) {
                    if (hasCall(s.src)) out.push({ k: 'call', e: s.src, ret: null, addrs: s.addrs });
                    else if (s.addrs.length) out.push({ k: 'comment', text: '', addrs: s.addrs });
                    if (hasCall(s.src)) addReads(s.src);
                    continue;
                }
                L.delete(s.dst.name);
                addReads(s.src);
            } else if (s.k === 'assign') {
                addReads(s.dst);
                addReads(s.src);
            } else if (s.k === 'call') {
                if (s.ret && !L.has(s.ret)) out.push({ ...s, ret: null });
                else {
                    if (s.ret) L.delete(s.ret);
                    out.push(s);
                }
                addReads(s.e);
                continue;
            } else if (s.k === 'asm') for (const r of GPR) L.add(r);
            out.push(s);
        }
        b.stmts = out.reverse();
    }

    // ---- dead register assignments (flow-insensitive, a few rounds)
    for (let round = 0; round < 4; round++) {
        const reads = new Map<string, number>();
        const count = (e: Expr | null) => e && forEachVar(e, (n) => reads.set(n, (reads.get(n) ?? 0) + 1));
        for (const b of lifted) {
            for (const s of b.stmts) {
                if (s.k === 'assign') {
                    count(s.src);
                    if (s.dst.k !== 'var') count(s.dst);
                } else if (s.k === 'call') count(s.e);
            }
            const t = b.term;
            if (t.k === 'ret' || t.k === 'indirect' || t.k === 'tail') count(t.e);
            if (t.k === 'cond') count(t.c);
        }
        let changed = false;
        for (const b of lifted) {
            b.stmts = b.stmts.flatMap((s): Stmt[] => {
                if (s.k === 'assign' && s.dst.k === 'var' && isRegVar(s.dst.name) && !reads.get(s.dst.name)) {
                    changed = true;
                    return hasCall(s.src) ? [{ k: 'call', e: s.src, ret: null, addrs: s.addrs }] : s.addrs.length ? [{ k: 'comment', text: '', addrs: s.addrs }] : [];
                }
                if (s.k === 'call' && s.ret && !reads.get(s.ret)) return [{ ...s, ret: null }];
                return [s];
            });
        }
        if (!changed) break;
    }

    // ---- single-use temporaries: `v = f(x); return v;`  ==>  `return f(x);`
    {
        const reads = new Map<string, number>();
        const defs = new Map<string, number>();
        const count = (e: Expr | null) => e && forEachVar(e, (n) => reads.set(n, (reads.get(n) ?? 0) + 1));
        for (const b of lifted) {
            for (const s of b.stmts) {
                if (s.k === 'assign') {
                    count(s.src);
                    if (s.dst.k !== 'var') count(s.dst);
                    else defs.set(s.dst.name, (defs.get(s.dst.name) ?? 0) + 1);
                } else if (s.k === 'call') {
                    count(s.e);
                    if (s.ret) defs.set(s.ret, (defs.get(s.ret) ?? 0) + 1);
                }
            }
            const t = b.term;
            if (t.k === 'ret' || t.k === 'indirect' || t.k === 'tail') count(t.e);
            if (t.k === 'cond') count(t.c);
        }
        const once = (n: string) => isRegVar(n) && reads.get(n) === 1 && defs.get(n) === 1;
        const subst = (e: Expr, name: string, val: Expr) => mapExpr(e, (x) => (x.k === 'var' && x.name === name ? val : null));
        const uses = (e: Expr, name: string) => {
            let r = false;
            forEachVar(e, (n) => {
                if (n === name) r = true;
            });
            return r;
        };
        for (const b of lifted) {
            for (let i = b.stmts.length - 1; i >= 0; i--) {
                const s = b.stmts[i];
                let name: string | null = null;
                let val: Expr | null = null;
                if (s.k === 'assign' && s.dst.k === 'var') ((name = s.dst.name), (val = s.src));
                else if (s.k === 'call' && s.ret) ((name = s.ret), (val = s.e));
                if (!name || !val) continue;
                if (!once(name)) {
                    // `x = e; x = f(x);` — the next statement consumes and overwrites x.
                    let j2 = i + 1;
                    while (j2 < b.stmts.length && b.stmts[j2].k === 'comment') j2++;
                    const nx2 = b.stmts[j2];
                    if (!nx2 || !isRegVar(name)) continue;
                    const kills = (nx2.k === 'assign' && nx2.dst.k === 'var' && nx2.dst.name === name) || (nx2.k === 'call' && nx2.ret === name);
                    if (!kills) continue;
                    let n = 0;
                    const src2 = nx2.k === 'assign' ? nx2.src : nx2.e;
                    forEachVar(src2, (x) => {
                        if (x === name) n++;
                    });
                    if (n !== 1 && !(n > 1 && (val.k === 'var' || val.k === 'const'))) continue;
                    if (n === 0) continue;
                    if (nx2.k === 'assign') b.stmts[j2] = { ...nx2, src: subst(nx2.src, name, val), addrs: [...s.addrs, ...nx2.addrs] };
                    else b.stmts[j2] = { ...nx2, e: subst(nx2.e, name, val), addrs: [...s.addrs, ...nx2.addrs] };
                    b.stmts.splice(i, 1);
                    continue;
                }
                // the next real statement (skipping address-only comments) or the terminator
                let j = i + 1;
                while (j < b.stmts.length && b.stmts[j].k === 'comment') j++;
                const nx = b.stmts[j];
                const moved = [...s.addrs];
                if (nx) {
                    if (nx.k === 'assign' && (uses(nx.src, name) || (nx.dst.k !== 'var' && uses(nx.dst, name)))) {
                        b.stmts[j] = { ...nx, src: subst(nx.src, name, val), dst: nx.dst.k !== 'var' ? subst(nx.dst, name, val) : nx.dst, addrs: [...moved, ...nx.addrs] };
                    } else if (nx.k === 'call' && uses(nx.e, name) && !hasCall(val)) {
                        b.stmts[j] = { ...nx, e: subst(nx.e, name, val), addrs: [...moved, ...nx.addrs] };
                    } else continue;
                } else {
                    const t = b.term;
                    if ((t.k === 'ret' || t.k === 'tail' || t.k === 'indirect') && t.e && uses(t.e, name)) b.term = { ...t, e: subst(t.e, name, val), addrs: [...moved, ...t.addrs] };
                    else if (t.k === 'cond' && uses(t.c, name) && !hasCall(val)) b.term = { ...t, c: subst(t.c, name, val), addrs: [...moved, ...t.addrs] };
                    else continue;
                }
                b.stmts.splice(i, 1);
            }
        }
    }

    // ---- structuring
    const struct = structure(start, lifted);

    // ---- printing
    const usedVars = new Map<string, number>();
    const P = new Printer(varSizes, pointerVars, boolVars, floatVars, argName);
    P.retVar = returnsValue;
    const body: PseudoLine[] = [];
    const emit = (text: string, indent: number, addrs: number[]) => body.push({ text, indent, addrs });
    const stmtText = (s: Stmt): string | null => {
        switch (s.k) {
            case 'assign': {
                if (s.dst.k === 'var') usedVars.set(s.dst.name, Math.max(usedVars.get(s.dst.name) ?? 0, s.dst.size));
                const d = P.expr(s.dst);
                if (s.src.k === 'bin' && ['+', '-', '*', '&', '|', '^', '<<', '>>'].includes(s.src.op) && exprEq(s.src.a, s.dst)) {
                    if ((s.src.op === '+' || s.src.op === '-') && s.src.b.k === 'const' && s.src.b.v === 1) return `${s.dst.k === 'load' ? `(${d})` : d}${s.src.op}${s.src.op};`;
                    return `${d} ${s.src.op}= ${P.expr(s.src.b)};`;
                }
                return `${d} = ${P.expr(s.src)};`;
            }
            case 'call':
                return s.ret ? `${P.varName(s.ret, 8)} = ${P.expr(s.e)};` : `${P.expr(s.e)};`;
            case 'asm':
                return s.text;
            case 'comment':
                return null;
        }
    };
    const pending: number[] = [];
    const walk = (nodes: SNode[], indent: number) => {
        for (const nd of nodes) {
            switch (nd.k) {
                case 'label':
                    emit(`label_${nd.at.toString(16)}:`, Math.max(0, indent - 1), []);
                    break;
                case 'stmts':
                    for (const s of nd.stmts) {
                        const t = stmtText(s);
                        if (t == null) {
                            pending.push(...s.addrs);
                            continue;
                        }
                        const cm = s.addrs.map((a) => o.comments?.get(a)).find(Boolean);
                        emit(t + (cm ? `  // ${cm}` : ''), indent, [...pending.splice(0), ...s.addrs]);
                    }
                    break;
                case 'if': {
                    emit(`if (${P.cond(nd.c)}) {`, indent, [...pending.splice(0), ...nd.addrs]);
                    walk(nd.then, indent + 1);
                    if (nd.else?.length) {
                        if (nd.else.length === 1 && nd.else[0].k === 'if') {
                            emit('} else', indent, []);
                            body[body.length - 1].text = '} else';
                            const before = body.length;
                            walk(nd.else, indent);
                            // merge "} else" + "if (...) {" into one line
                            if (body[before]) {
                                body[before - 1] = { text: `} else ${body[before].text}`, indent, addrs: body[before].addrs };
                                body.splice(before, 1);
                            }
                            break;
                        }
                        emit('} else {', indent, []);
                        walk(nd.else, indent + 1);
                    }
                    emit('}', indent, []);
                    break;
                }
                case 'loop':
                    if (nd.kind === 'while') emit(`while (${nd.c ? P.cond(nd.c) : 'true'}) {`, indent, nd.addrs);
                    else emit('do {', indent, []);
                    walk(nd.body, indent + 1);
                    if (nd.kind === 'do') emit(`} while (${nd.c ? P.cond(nd.c) : 'true'});`, indent, nd.addrs);
                    else emit('}', indent, []);
                    break;
                case 'break':
                    emit(nd.c ? `if (${P.cond(nd.c)}) break;` : 'break;', indent, nd.addrs);
                    break;
                case 'continue':
                    emit(nd.c ? `if (${P.cond(nd.c)}) continue;` : 'continue;', indent, nd.addrs);
                    break;
                case 'goto':
                    emit(nd.c ? `if (${P.cond(nd.c)}) goto label_${nd.t.toString(16)};` : `goto label_${nd.t.toString(16)};`, indent, nd.addrs);
                    break;
                case 'return':
                    emit(nd.e ? `return ${P.expr(nd.e)};` : 'return;', indent, [...pending.splice(0), ...nd.addrs]);
                    break;
                case 'indirect':
                    emit(`goto *(${P.expr(nd.e)});  // indirect jump (switch table not recovered)`, indent, [...pending.splice(0), ...nd.addrs]);
                    break;
                case 'raw':
                    emit(nd.text, indent, nd.addrs);
                    break;
            }
        }
    };
    walk(struct, 1);
    // trailing bare "return;" at the end of a void function is noise
    if (body.length && body[body.length - 1].text === 'return;' && body[body.length - 1].indent === 1) {
        const last = body.pop()!;
        if (body.length) body[body.length - 1].addrs.push(...last.addrs);
    }

    // ---- header and declarations
    const name = nameOf(start) ?? `sub_${start.toString(16)}`;
    const retType = returnsValue ? typeName(Math.min(8, varSizes.get('rax') ?? 4)) : 'void';
    const params: string[] = [];
    argRegs.slice(0, nArgs).forEach((r, i) => params.push(`${P.declType(`a${i + 1}`, varSizes.get(`a${i + 1}`) ?? 8)} a${i + 1}`));
    const stackArgNames = [...stackArgs.keys()].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    for (const sa of stackArgNames) if (!params.some((p) => p.endsWith(' ' + sa))) params.push(`${P.declType(sa, stackArgs.get(sa)!)} ${sa}`);
    const lines: PseudoLine[] = [];
    const cc = !x64 ? '' : sysv ? '' : '__fastcall ';
    lines.push({ text: `// ${name} @ 0x${start.toString(16)}  (best-effort pseudocode)`, indent: 0, addrs: [] });
    lines.push({ text: `${retType} ${cc}${name}(${params.join(', ') || 'void'})`, indent: 0, addrs: [start] });
    lines.push({ text: '{', indent: 0, addrs: [] });
    const decls = [...varSizes.keys()].filter((n) => !/^a\d+$/.test(n) && (isRegVar(n) || n.startsWith('local_') || n.startsWith('home_')) && P.isUsed(n, body)).sort((a, b) => P.varName(a, 8).localeCompare(P.varName(b, 8), undefined, { numeric: true }));
    for (const d of decls) lines.push({ text: `${P.declType(d, varSizes.get(d)!)} ${P.varName(d, varSizes.get(d)!)};`, indent: 1, addrs: [] });
    if (decls.length) lines.push({ text: '', indent: 1, addrs: [] });
    lines.push(...body, { text: '}', indent: 0, addrs: [] });
    if (struct.some((s) => s.k === 'goto') || body.some((l) => l.text.includes('goto label_'))) warnings.push('Some control flow could not be structured and uses goto.');
    return { ok: true, address: start, name, lines, truncated: false, warnings };
}

function hasCall(e: Expr): boolean {
    let r = false;
    mapExpr(e, (x) => {
        if (x.k === 'call') r = true;
        return null;
    });
    return r;
}

function bfsOrder(start: number, succ: Map<number, number[]>): number[] {
    const out: number[] = [];
    const seen = new Set([start]);
    const q = [start];
    while (q.length) {
        const a = q.shift()!;
        out.push(a);
        for (const s of succ.get(a) ?? []) if (!seen.has(s)) (seen.add(s), q.push(s));
    }
    // unreachable leftovers (should not happen) keep address order
    for (const k of [...succ.keys()].sort((a, b) => a - b)) if (!seen.has(k)) out.push(k);
    return out;
}

// ------------------------------------------------------------------ printing

const stripCast = (e: Expr): Expr => (e.k === 'cast' ? stripCast(e.a) : e);
const isConst = (e: Expr, n?: number): e is Extract<Expr, { k: 'const' }> => e.k === 'const' && (n == null || e.v === n);

/** Bottom-up readability rewrites: compiler idioms back to source operators. */
export function peep(e: Expr): Expr {
    let x: Expr = e;
    switch (e.k) {
        case 'load':
            x = { ...e, addr: peep(e.addr) };
            break;
        case 'bin':
            x = { ...e, a: peep(e.a), b: peep(e.b) };
            break;
        case 'un':
        case 'cast':
            x = { ...e, a: peep(e.a) } as Expr;
            break;
        case 'tern':
            x = { ...e, c: peep(e.c), a: peep(e.a), b: peep(e.b) };
            break;
        case 'call':
            x = { ...e, args: e.args.map(peep) };
            break;
        default:
            return e;
    }
    if (x.k === 'cast') {
        // (int32_t)(v / 3) where v is already 32-bit
        const inner = x.a;
        if (inner.k === 'bin' && (inner.op === '/' || inner.op === '%') && inner.size === x.size) return inner;
        if (inner.k === 'cast' && inner.size >= x.size && stripCast(inner).size === x.size && x.t.startsWith('int')) return x;
        return x;
    }
    if (x.k !== 'bin') return x;
    const { op, a, b } = x;
    // magic-number division: ((int64)v * M) >> k  ==>  v / d
    if (op === '>>' && isConst(b) && b.v >= 32) {
        const m = stripCast(a);
        if (m.k === 'bin' && m.op === '*' && isConst(m.b) && m.b.v > 2) {
            const d = 2 ** b.v / m.b.v;
            const r = Math.round(d);
            if (r > 1 && Math.abs(d - r) / d < 1e-6) {
                const v0 = stripCast(m.a);
                return { k: 'bin', op: '/', a: v0, b: c(r, v0.size), size: v0.size };
            }
        }
    }
    // sign correction after a magic division: q - (v >> 31)  /  q + ((uint)v >> 31)
    if ((op === '-' || op === '+') && a.k === 'bin' && a.op === '/' && b.k === 'bin' && b.op === '>>' && isConst(b.b) && (b.b.v === 31 || b.b.v === 63) && exprEq(stripCast(b.a), a.a)) return a;
    // a + a*k  ==>  a*(k+1)
    if (op === '+' && b.k === 'bin' && b.op === '*' && isConst(b.b) && exprEq(a, b.a)) return { ...b, b: c(b.b.v + 1, b.b.size), size: x.size };
    if (op === '+' && a.k === 'bin' && a.op === '*' && isConst(a.b) && exprEq(b, a.a)) return { ...a, b: c(a.b.v + 1, a.b.size), size: x.size };
    // v != (v / d) * d  ==>  v % d != 0
    if ((op === '==' || op === '!=') && b.k === 'bin' && b.op === '*' && isConst(b.b) && b.a.k === 'bin' && b.a.op === '/' && isConst(b.a.b, b.b.v) && exprEq(stripCast(a), stripCast(b.a.a)))
        return { k: 'bin', op, a: { k: 'bin', op: '%', a, b: b.b, size: a.size }, b: c(0, a.size), size: 1 };
    // v - (v / d) * d  ==>  v % d
    if (op === '-' && b.k === 'bin' && b.op === '*' && isConst(b.b) && b.a.k === 'bin' && b.a.op === '/' && isConst(b.a.b, b.b.v) && exprEq(stripCast(a), stripCast(b.a.a)))
        return { k: 'bin', op: '%', a, b: b.b, size: x.size };
    // x << k used as multiplication stays; (x & 0xff) on bytes is noise
    return x;
}

const PREC: Record<string, number> = { '*': 10, '/': 10, '%': 10, '+': 9, '-': 9, '<<': 8, '>>': 8, '<': 7, '<=': 7, '>': 7, '>=': 7, '==': 6, '!=': 6, '&': 5, '^': 4, '|': 3, '&&': 2, '||': 1 };
const NEG: Record<string, string> = { '==': '!=', '!=': '==', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };

export function negate(e: Expr): Expr {
    if (e.k === 'bin' && NEG[e.op]) return { ...e, op: NEG[e.op] };
    if (e.k === 'un' && e.op === '!') return e.a;
    if (e.k === 'bin' && (e.op === '&&' || e.op === '||')) return { ...e, op: e.op === '&&' ? '||' : '&&', a: negate(e.a), b: negate(e.b) };
    return { k: 'un', op: '!', a: e, size: 1 };
}

class Printer {
    constructor(
        private sizes: Map<string, number>,
        private pointers: Set<string>,
        private bools: Set<string>,
        private floats: Map<string, 'float' | 'double'>,
        private args: Map<string, string>,
    ) {}

    private regVars = new Map<string, string>();

    /** Register-held values print as v1, v2… in order of first appearance. */
    varName(name: string, _size: number): string {
        if (GPR.includes(name) || name.startsWith('xmm')) {
            let n = this.regVars.get(name);
            if (!n) this.regVars.set(name, (n = name === 'rax' && this.retVar ? 'result' : `v${this.regVars.size + 1 - (this.regVars.has('rax') && this.retVar ? 1 : 0)}`));
            return n;
        }
        return name;
    }

    retVar = false;

    declType(name: string, size: number): string {
        if (this.floats.has(name)) return this.floats.get(name)!;
        if (this.bools.has(name)) return 'bool';
        if (this.pointers.has(name)) return size === 1 ? 'char *' : 'void *';
        return typeName(Math.min(8, size));
    }

    isUsed(name: string, lines: PseudoLine[]): boolean {
        if ((GPR.includes(name) || name.startsWith('xmm')) && !this.regVars.has(name)) return false;
        const shown = this.varName(name, this.sizes.get(name) ?? 8);
        const re = new RegExp(`\\b${shown.replace(/[$]/g, '\\$&')}\\b`);
        return lines.some((l) => re.test(l.text));
    }

    cond(e: Expr): string {
        return this.ex(e, 0);
    }

    expr(e: Expr, parent = 0): string {
        return this.ex(peep(e), parent);
    }

    private ex(e: Expr, parent = 0): string {
        switch (e.k) {
            case 'var':
                return this.varName(e.name, e.size);
            case 'const':
                return hex(e.v);
            case 'sym':
            case 'raw':
                return e.text;
            case 'load': {
                const t = e.float ? (e.size === 4 ? 'float' : 'double') : e.size === 1 ? 'uint8_t' : typeName(Math.min(8, e.size));
                const r = `*(${t} *)${this.ex(e.addr, 12)}`;
                return parent >= 13 ? `(${r})` : r;
            }
            case 'cast':
                return `(${e.t})${this.ex(e.a, 12)}`;
            case 'un':
                if (e.op === '!' && e.a.k === 'bin' && NEG[e.a.op]) return this.ex(negate(e.a), parent);
                return `${e.op}${this.ex(e.a, 12)}`;
            case 'tern': {
                const s = `${this.ex(e.c, 1)} ? ${this.ex(e.a, 1)} : ${this.ex(e.b, 1)}`;
                return parent > 0 ? `(${s})` : s;
            }
            case 'call':
                return `${this.ex(e.fn, 13)}(${e.args.map((a) => this.ex(a, 0)).join(', ')})`;
            case 'bin': {
                const p = PREC[e.op] ?? 5;
                const s = `${this.ex(e.a, p)} ${e.op} ${this.ex(e.b, p + 1)}`;
                return p < parent ? `(${s})` : s;
            }
        }
    }
}

// ------------------------------------------------------------------ structuring

type SNode =
    | { k: 'stmts'; stmts: Stmt[] }
    | { k: 'if'; c: Expr; then: SNode[]; else: SNode[] | null; addrs: number[] }
    | { k: 'loop'; kind: 'while' | 'do'; c: Expr | null; body: SNode[]; addrs: number[] }
    | { k: 'break'; c: Expr | null; addrs: number[] }
    | { k: 'continue'; c: Expr | null; addrs: number[] }
    | { k: 'goto'; t: number; c: Expr | null; addrs: number[] }
    | { k: 'return'; e: Expr | null; addrs: number[] }
    | { k: 'label'; at: number }
    | { k: 'indirect'; e: Expr; addrs: number[] }
    | { k: 'raw'; text: string; addrs: number[] };

/** Iterative dominators (Cooper, Harvey, Kennedy) over `nodes` in reverse post-order. */
export function dominators(entry: number, succ: Map<number, number[]>): Map<number, number> {
    const order: number[] = [];
    const seen = new Set<number>();
    const stack: [number, number][] = [[entry, 0]];
    seen.add(entry);
    while (stack.length) {
        const top = stack[stack.length - 1];
        const ss = succ.get(top[0]) ?? [];
        if (top[1] < ss.length) {
            const s = ss[top[1]++];
            if (!seen.has(s)) {
                seen.add(s);
                stack.push([s, 0]);
            }
        } else {
            order.push(top[0]);
            stack.pop();
        }
    }
    order.reverse();
    const idx = new Map(order.map((n, i) => [n, i]));
    const preds = new Map<number, number[]>();
    for (const n of order) for (const s of succ.get(n) ?? []) if (idx.has(s)) (preds.get(s) ?? preds.set(s, []).get(s)!).push(n);
    const idom = new Map<number, number>([[entry, entry]]);
    const intersect = (a: number, b: number) => {
        while (a !== b) {
            while (idx.get(a)! > idx.get(b)!) a = idom.get(a)!;
            while (idx.get(b)! > idx.get(a)!) b = idom.get(b)!;
        }
        return a;
    };
    for (let changed = true, guard = 0; changed && guard < 200; guard++) {
        changed = false;
        for (const n of order) {
            if (n === entry) continue;
            let nd: number | undefined;
            for (const p of preds.get(n) ?? []) if (idom.has(p)) nd = nd == null ? p : intersect(p, nd);
            if (nd != null && idom.get(n) !== nd) {
                idom.set(n, nd);
                changed = true;
            }
        }
    }
    return idom;
}

export function dominates(idom: Map<number, number>, a: number, b: number): boolean {
    let x: number | undefined = b;
    for (let guard = 0; x != null && guard < 100000; guard++) {
        if (x === a) return true;
        const nx = idom.get(x);
        if (nx === x) return false;
        x = nx;
    }
    return false;
}

const EXIT = -1;

function structure(entry: number, blocks: LBlock[]): SNode[] {
    const byStart = new Map(blocks.map((b) => [b.start, b]));
    const succ = new Map(blocks.map((b) => [b.start, b.succ]));
    const idom = dominators(entry, succ);
    // post-dominators: reverse graph with a virtual exit
    const rsucc = new Map<number, number[]>([[EXIT, []]]);
    for (const b of blocks) rsucc.set(b.start, []);
    for (const b of blocks) {
        if (!b.succ.length) rsucc.get(EXIT)!.push(b.start);
        for (const s of b.succ) rsucc.get(s)!.push(b.start);
    }
    // blocks that only loop forever never reach EXIT: attach their loop headers so pdom exists
    const ipdom = dominators(EXIT, rsucc);
    for (const b of blocks) if (!ipdom.has(b.start)) ipdom.set(b.start, EXIT);

    // natural loops
    const loops = new Map<number, Set<number>>();
    const preds = new Map<number, number[]>();
    for (const b of blocks) for (const s of b.succ) (preds.get(s) ?? preds.set(s, []).get(s)!).push(b.start);
    for (const b of blocks)
        for (const s of b.succ)
            if (dominates(idom, s, b.start)) {
                const body = loops.get(s) ?? new Set([s]);
                const work = [b.start];
                while (work.length) {
                    const n = work.pop()!;
                    if (body.has(n)) continue;
                    body.add(n);
                    for (const p of preds.get(n) ?? []) work.push(p);
                }
                loops.set(s, body);
            }
    const loopFollow = (h: number): number | null => {
        const body = loops.get(h)!;
        const pd = ipdom.get(h);
        if (pd != null && pd !== EXIT && !body.has(pd)) return pd;
        const exits: number[] = [];
        for (const n of body) for (const s of succ.get(n) ?? []) if (!body.has(s)) exits.push(s);
        if (!exits.length) return null;
        exits.sort((a, b) => a - b);
        return exits[0];
    };

    const reaches = (from: number, to: number, avoid: number, within: Set<number> | null): boolean => {
        const seen = new Set<number>([avoid]);
        const work = [from];
        while (work.length) {
            const n = work.pop()!;
            if (n === to) return true;
            if (seen.has(n) || (within && !within.has(n))) continue;
            seen.add(n);
            for (const s2 of succ.get(n) ?? []) work.push(s2);
        }
        return false;
    };
    const emitted = new Set<number>();
    const gotoTargets = new Set<number>();
    interface Ctx {
        header: number | null;
        follow: number | null;
        stop: number | null;
        body: Set<number> | null;
        outer: Ctx | null;
    }

    const seq = (b0: number | null, cx: Ctx, depth: number): SNode[] => {
        const out: SNode[] = [];
        let b = b0;
        for (let guard = 0; b != null && guard < 5000; guard++) {
            if (b === cx.stop) break;
            if (cx.header != null && b === cx.header && emitted.has(b)) {
                out.push({ k: 'continue', c: null, addrs: [] });
                break;
            }
            if (cx.follow != null && b === cx.follow) {
                out.push({ k: 'break', c: null, addrs: [] });
                break;
            }
            if (emitted.has(b) && depth <= 60) {
                // Small shared exits (`return x;`) are duplicated instead of jumped to.
                const blk = byStart.get(b)!;
                if (!blk.succ.length && blk.term.k !== 'indirect' && blk.stmts.filter((x) => x.k !== 'comment').length <= 3) {
                    if (blk.stmts.length) out.push({ k: 'stmts', stmts: blk.stmts });
                    if (blk.term.k === 'ret' || blk.term.k === 'tail') out.push({ k: 'return', e: blk.term.e, addrs: blk.term.addrs });
                    break;
                }
            }
            if (emitted.has(b) || depth > 60) {
                gotoTargets.add(b);
                out.push({ k: 'goto', t: b, c: null, addrs: [] });
                break;
            }
            // loop header: wrap
            if (loops.has(b) && cx.header !== b) {
                const follow = loopFollow(b);
                const inner: Ctx = { header: b, follow, stop: null, body: loops.get(b)!, outer: cx };
                const body = seq(b, { ...inner, header: b }, depth + 1);
                out.push(polishLoop(body));
                b = follow;
                if (b != null && cx.follow === b) {
                    out.push({ k: 'break', c: null, addrs: [] });
                    break;
                }
                continue;
            }
            emitted.add(b);
            const blk = byStart.get(b)!;
            out.push({ k: 'label', at: b });
            if (blk.stmts.length) out.push({ k: 'stmts', stmts: blk.stmts });
            const t = blk.term;
            if (t.k === 'ret') {
                out.push({ k: 'return', e: t.e, addrs: t.addrs });
                break;
            }
            if (t.k === 'tail') {
                out.push({ k: 'return', e: t.e, addrs: t.addrs });
                break;
            }
            if (t.k === 'indirect') {
                out.push({ k: 'indirect', e: t.e, addrs: t.addrs });
                break;
            }
            if (t.k === 'stop') {
                if (t.addrs.length) out.push({ k: 'raw', text: '// does not return', addrs: t.addrs });
                break;
            }
            if (t.k === 'goto') {
                if (!byStart.has(t.t)) break;
                b = t.t;
                // keep the jump's address attached to the next line
                continue;
            }
            // conditional
            const T = t.t;
            const F = t.f;
            const jump = (target: number, cnd: Expr | null): SNode | null => {
                if (cx.header != null && target === cx.header) return { k: 'continue', c: cnd, addrs: t.addrs };
                if (cx.follow != null && target === cx.follow) return { k: 'break', c: cnd, addrs: t.addrs };
                if (cx.body && !cx.body.has(target)) {
                    // leaving the loop somewhere else: goto
                    gotoTargets.add(target);
                    return { k: 'goto', t: target, c: cnd, addrs: t.addrs };
                }
                return null;
            };
            const jt = jump(T, t.c);
            if (jt) {
                out.push(jt);
                b = F;
                continue;
            }
            const jf = jump(F, negate(t.c));
            if (jf) {
                out.push(jf);
                b = T;
                continue;
            }
            let join: number | null = ipdom.get(b) ?? null;
            if (join === EXIT) join = null;
            if (join != null && cx.body && !cx.body.has(join)) join = null;
            if (join == null) {
                // Paths that end in return/tail calls hide the real merge point from the
                // post-dominator tree: if one arm flows into the other, that arm is the join.
                if (!emitted.has(T) && reaches(F, T, b, cx.body)) join = T;
                else if (!emitted.has(F) && reaches(T, F, b, cx.body)) join = F;
            }
            const sub: Ctx = { ...cx, stop: join ?? cx.stop };
            if (F === join) out.push({ k: 'if', c: t.c, then: seq(T, sub, depth + 1), else: null, addrs: t.addrs });
            else if (T === join) out.push({ k: 'if', c: negate(t.c), then: seq(F, sub, depth + 1), else: null, addrs: t.addrs });
            else {
                // prefer the shorter / earlier branch in "then"
                const thenN = seq(F, sub, depth + 1);
                const elseN = seq(T, sub, depth + 1);
                out.push({ k: 'if', c: negate(t.c), then: thenN, else: elseN.length ? elseN : null, addrs: t.addrs });
            }
            b = join;
            if (b == null) break;
        }
        return out;
    };
    const tree = seq(entry, { header: null, follow: null, stop: null, body: null, outer: null }, 0);
    // keep labels only where something jumps to them
    const prune = (nodes: SNode[]): SNode[] =>
        nodes
            .filter((n) => n.k !== 'label' || gotoTargets.has(n.at))
            .map((n) => (n.k === 'if' ? { ...n, then: prune(n.then), else: n.else ? prune(n.else) : null } : n.k === 'loop' ? { ...n, body: prune(n.body) } : n));
    return prune(tree);
}

/** Turns `while (true) { if (c) break; ... }` into `while (!c)`, trailing tests into do-while. */
function polishLoop(body: SNode[]): SNode {
    const b = body.filter((n) => n.k !== 'label' || true);
    // drop a trailing bare continue
    while (b.length && b[b.length - 1].k === 'continue' && !(b[b.length - 1] as { c: Expr | null }).c) b.pop();
    const firstReal = b.findIndex((n) => n.k !== 'label');
    const first = b[firstReal];
    if (first && first.k === 'break' && first.c) {
        b.splice(firstReal, 1);
        return { k: 'loop', kind: 'while', c: negate(first.c), body: b, addrs: first.addrs };
    }
    // ... if (c) continue; break;  =>  do { ... } while (c);
    const n = b.length;
    if (n >= 2 && b[n - 1].k === 'break' && !(b[n - 1] as { c: Expr | null }).c && b[n - 2].k === 'continue' && (b[n - 2] as { c: Expr | null }).c) {
        const cont = b[n - 2] as Extract<SNode, { k: 'continue' }>;
        return { k: 'loop', kind: 'do', c: cont.c, body: b.slice(0, n - 2), addrs: cont.addrs };
    }
    // ... if (c) break;  (last)  =>  do { ... } while (!c);
    const last = b[n - 1];
    if (last && last.k === 'break' && last.c) return { k: 'loop', kind: 'do', c: negate(last.c), body: b.slice(0, n - 1), addrs: last.addrs };
    return { k: 'loop', kind: 'while', c: null, body: b, addrs: [] };
}
