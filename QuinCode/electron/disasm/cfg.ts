/**
 * Function discovery and control-flow graph construction on top of iced-x86.
 *
 * iced-x86's JS entry point is a Node-only build (it reads its .wasm with fs), so this module
 * must only run in the main process or in tests. It is loaded lazily on first use.
 */
import type * as Iced from 'iced-x86';
import { sectionAt, vaToOffset, type LoadedImage } from './image';
import type { DisasmBlock, DisasmEdge, DisasmFunction, DisasmFunctionGraph, DisasmInstruction, DisasmSection, InstructionKind } from './types';

type IcedModule = typeof Iced;
let icedModule: IcedModule | null = null;

export async function loadIced(): Promise<IcedModule> {
    if (!icedModule) icedModule = (await import('iced-x86')) as IcedModule;
    return icedModule;
}

export interface Limits {
    /** Per-function instruction cap for graphs. */
    maxInstructions: number;
    /** Total instructions decoded while discovering call targets. */
    discoveryBudget: number;
    /** Wall-clock budget for discovery (ms). */
    discoveryTimeMs: number;
    maxFunctions: number;
    /** Work slice before yielding to the event loop (ms). */
    sliceMs: number;
}

export const DEFAULT_LIMITS: Limits = {
    maxInstructions: 12_000,
    discoveryBudget: 1_500_000,
    discoveryTimeMs: 2500,
    maxFunctions: 30_000,
    sliceMs: 8,
};

const yieldNow = () => new Promise<void>((res) => setImmediate(res));
const hex = (n: number) => n.toString(16);

const NORETURN = /(^|[_.:@])(_?exit|_Exit|abort|ExitProcess|ExitThread|FatalExit|RaiseFailFastException|__stack_chk_fail|__chk_fail|__fortify_fail|__assert_fail|_assert|__report_gsfailure|_invalid_parameter_noinfo_noreturn|longjmp|__cxa_throw|__cxa_rethrow|_CxxThrowException|__rust_start_panic|terminate)(@plt|@\d+)?$|panicking|begin_panic|panic_fmt|handle_alloc_error|unwrap_failed|expect_failed|capacity_overflow/;

export interface Decoded {
    address: number;
    size: number;
    flow: number;
    target?: number;
    next: number;
}

/**
 * Per-image decoding context: one iced Decoder per executable section, reused by seeking.
 * Instances hold wasm memory, so callers must `dispose()` when the image is evicted.
 */
export class DisasmContext {
    private decoders = new Map<DisasmSection, Iced.Decoder>();
    /** Shared decode target: valid right after `decode()`. */
    readonly instr: Iced.Instruction;
    readonly formatter: Iced.Formatter;
    readonly starts = new Set<number>();

    constructor(
        readonly ic: IcedModule,
        readonly img: LoadedImage,
    ) {
        this.instr = new ic.Instruction();
        const f = new ic.Formatter(ic.FormatterSyntax.Intel);
        f.hexPrefix = '0x';
        f.hexSuffix = '';
        f.uppercaseHex = false;
        f.leadingZeros = false;
        f.branchLeadingZeros = false;
        f.displacementLeadingZeros = false;
        f.showBranchSize = false;
        f.spaceAfterOperandSeparator = true;
        f.ripRelativeAddresses = false;
        f.smallHexNumbersInDecimal = true;
        this.formatter = f;
        for (const a of img.functions.keys()) this.starts.add(a);
    }

    dispose() {
        for (const d of this.decoders.values()) d.free();
        this.decoders.clear();
        this.instr.free();
        this.formatter.free();
    }

    isCode(va: number): boolean {
        const s = sectionAt(this.img, va);
        return !!s && s.exec && va - s.address < s.rawSize;
    }

    private decoderFor(s: DisasmSection): Iced.Decoder {
        let d = this.decoders.get(s);
        if (!d) {
            d = new this.ic.Decoder(this.img.bitness, this.img.bytes.subarray(s.offset, s.offset + s.rawSize), this.ic.DecoderOptions.None);
            this.decoders.set(s, d);
        }
        return d;
    }

    /** Decodes one instruction at `va` into the shared Instruction; false when not decodable. */
    private seek(va: number): boolean {
        const s = sectionAt(this.img, va);
        if (!s || !s.exec) return false;
        const pos = va - s.address;
        if (pos < 0 || pos >= s.rawSize) return false;
        const d = this.decoderFor(s);
        d.position = pos;
        d.ip = BigInt(va);
        d.decodeOut(this.instr);
        return true;
    }

    decode(va: number): Decoded | null {
        if (!this.seek(va)) return null;
        const ins = this.instr;
        const k = ins.op0Kind;
        const isNear = k === this.ic.OpKind.NearBranch16 || k === this.ic.OpKind.NearBranch32 || k === this.ic.OpKind.NearBranch64;
        let target = isNear ? Number(ins.nearBranchTarget) : undefined;
        // Object files: `call rel32` with a relocation points at the symbol, not at the next byte.
        if (this.img.relocs.size && ins.flowControl === this.ic.FlowControl.Call) {
            const rl = this.relocIn(va, ins.length);
            if (rl) target = rl.target;
        }
        return { address: va, size: ins.length, flow: ins.isInvalid ? -1 : ins.flowControl, target, next: va + ins.length };
    }

    private relocIn(va: number, len: number) {
        for (let a = va + 1; a < va + len; a++) {
            const r = this.img.relocs.get(a);
            if (r) return r;
        }
        return undefined;
    }

    /** Relocation inside the instruction at `va` (object files). */
    relocAt(ins: Iced.Instruction): { name: string; target?: number } | undefined {
        return this.img.relocs.size ? this.relocIn(Number(ins.ip), ins.length) : undefined;
    }

    relocName(va: number, len: number): string | undefined {
        return this.img.relocs.size ? this.relocIn(va, len)?.name : undefined;
    }

    nameOf(va: number): string | undefined {
        return this.img.functions.get(va)?.name ?? this.img.names.get(va);
    }

    /** Full formatted instruction (must be called right after `decode(va)` for the same va). */
    format(d: Decoded, localLabel: (va: number) => string | undefined): DisasmInstruction {
        const ic = this.ic;
        const ins = this.instr;
        const f = this.formatter;
        const off = vaToOffset(this.img, d.address);
        const bytes = off >= 0 ? toHex(this.img.bytes, off, d.size) : '';
        const FC = ic.FlowControl;
        let kind: InstructionKind = 'normal';
        if (d.flow === -1) kind = 'invalid';
        else if (d.flow === FC.Call || d.flow === FC.IndirectCall) kind = 'call';
        else if (d.flow === FC.UnconditionalBranch || d.flow === FC.IndirectBranch) kind = 'jump';
        else if (d.flow === FC.ConditionalBranch) kind = 'cjump';
        else if (d.flow === FC.Return) kind = 'ret';
        else if (d.flow === FC.Interrupt || d.flow === FC.Exception) kind = 'int';

        const mnemonic = d.flow === -1 ? 'db' : f.formatMnemonic(ins);
        let operands = d.flow === -1 ? (bytes.match(/../g) ?? []).map((b) => '0x' + b).join(', ') : f.formatAllOperands(ins);
        const out: DisasmInstruction = { address: d.address, offset: off, size: d.size, bytes, mnemonic, operands, kind };

        const reloc = this.img.relocs.size ? this.relocIn(d.address, d.size) : undefined;
        if (d.target != null) {
            out.target = d.target;
            const name = (kind === 'call' ? this.nameOf(d.target) : localLabel(d.target) ?? this.nameOf(d.target)) ?? (kind === 'call' ? `sub_${hex(d.target)}` : `loc_${hex(d.target)}`);
            out.targetName = reloc && kind === 'call' ? reloc.name : name;
            operands = out.targetName;
        } else if (reloc && (kind === 'call' || kind === 'jump') && !ins.isIpRelMemoryOperand) {
            // External symbol in an object file: the encoded displacement is meaningless.
            out.targetName = reloc.name;
            operands = reloc.name;
        }

        // Memory references: rip-relative (x64) or absolute (x86) -> names / string literals.
        let memAddr: number | undefined;
        if (ins.isIpRelMemoryOperand) memAddr = Number(ins.ipRelMemoryAddress);
        else if (this.img.bitness === 32) {
            for (let i = 0; i < ins.opCount; i++) {
                if (ins.opKind(i) === ic.OpKind.Memory && ins.memoryBase === ic.Register.None && ins.memoryIndex === ic.Register.None) memAddr = Number(ins.memoryDisplacementU64);
            }
        }
        if (memAddr != null && d.target == null) {
            const text = '0x' + hex(Number(ins.isIpRelMemoryOperand ? ins.ipRelMemoryAddress : ins.memoryDisplacementU64));
            const resolved = reloc ? reloc.target : memAddr;
            const name = resolved != null ? this.nameOf(resolved) : undefined;
            if (name) {
                operands = operands.replace(text, name);
                out.targetName = name;
                if (this.img.functions.has(resolved!)) out.target = resolved;
            } else if (reloc) {
                operands = operands.replace(text, reloc.name);
                out.targetName = reloc.name;
            }
            const str = resolved != null ? this.stringAt(resolved) : null;
            if (str) out.comment = JSON.stringify(str);
        }
        // Immediates that point at known code (push offset fn / mov reg, offset fn on x86).
        if (!out.targetName && d.target == null) {
            for (let i = 0; i < ins.opCount; i++) {
                const k = ins.opKind(i);
                if (k === ic.OpKind.Immediate32 || k === ic.OpKind.Immediate32to64 || k === ic.OpKind.Immediate64) {
                    const v = Number(ins.immediate(i));
                    const name = v > 0x1000 ? this.nameOf(v) : undefined;
                    if (name) {
                        out.comment = name;
                        out.targetName = name;
                        if (this.img.functions.has(v)) out.target = v;
                    } else if (v > 0x1000) {
                        const s = this.stringAt(v);
                        if (s) out.comment = JSON.stringify(s);
                    }
                }
            }
        }
        out.operands = operands;
        return out;
    }

    /** A short printable C string at `va` in a non-executable section, if any. */
    stringAt(va: number): string | null {
        const s = sectionAt(this.img, va);
        if (!s || s.exec || !s.rawSize) return null;
        const off = vaToOffset(this.img, va);
        if (off < 0) return null;
        const b = this.img.bytes;
        let e = off;
        const end = Math.min(b.length, s.offset + s.rawSize, off + 256);
        while (e < end && ((b[e] >= 0x20 && b[e] < 0x7f) || b[e] === 9 || b[e] === 10 || b[e] === 13)) e++;
        // Not NUL-terminated (e.g. Rust &str data) only counts when it is long and clearly text.
        if (e - off < 4 || (e < end && b[e] !== 0 && e - off < 16)) {
            // UTF-16LE?
            let w = off;
            let str = '';
            while (w + 1 < end && b[w + 1] === 0 && b[w] >= 0x20 && b[w] < 0x7f) {
                str += String.fromCharCode(b[w]);
                w += 2;
            }
            return str.length >= 4 && b[w] === 0 && b[w + 1] === 0 ? str : null;
        }
        let str = '';
        for (let i = off; i < e; i++) str += String.fromCharCode(b[i]);
        return str.length > 48 ? str.slice(0, 47) + '…' : str;
    }

    isNoReturn(target: number | undefined): boolean {
        if (target == null) return false;
        const name = this.nameOf(target);
        return !!name && NORETURN.test(name);
    }

    /** For `call [iat]` / `jmp [iat]` thunks the target is the IAT slot name. */
    indirectName(): string | undefined {
        const ins = this.instr;
        if (ins.isIpRelMemoryOperand) return this.img.names.get(Number(ins.ipRelMemoryAddress));
        if (this.img.bitness === 32 && ins.memoryBase === this.ic.Register.None && ins.memoryIndex === this.ic.Register.None) return this.img.names.get(Number(ins.memoryDisplacementU64));
        return undefined;
    }
}

function toHex(b: Uint8Array, off: number, n: number): string {
    let s = '';
    for (let i = 0; i < n && off + i < b.length; i++) s += (b[off + i] < 16 ? '0' : '') + b[off + i].toString(16);
    return s;
}

export async function createContext(img: LoadedImage): Promise<DisasmContext> {
    return new DisasmContext(await loadIced(), img);
}

// ------------------------------------------------------------------ exploration

export interface Explored {
    insts: Map<number, Decoded>;
    leaders: Set<number>;
    calls: Set<number>;
    truncated: boolean;
}

/**
 * Recursive-descent exploration of one function: follows conditional branches both ways and
 * direct jumps inside the function; stops at returns, indirect jumps, tail calls into other
 * known functions, no-return calls and undecodable bytes.
 */
export function explore(ctx: DisasmContext, start: number, max: number): Explored {
    const FC = ctx.ic.FlowControl;
    const insts = new Map<number, Decoded>();
    const leaders = new Set<number>([start]);
    const calls = new Set<number>();
    const work = [start];
    let truncated = false;
    while (work.length) {
        let a = work.pop()!;
        for (;;) {
            if (insts.has(a)) break;
            if (insts.size >= max) {
                truncated = true;
                work.length = 0;
                break;
            }
            const d = ctx.decode(a);
            if (!d) break;
            insts.set(a, d);
            if (d.flow === -1 || d.flow === FC.Return || d.flow === FC.IndirectBranch || d.flow === FC.Exception) break;
            if (d.flow === FC.Interrupt) break; // int3 padding, int 0x29 fast-fail
            if (d.flow === FC.ConditionalBranch) {
                if (d.target != null && ctx.isCode(d.target)) {
                    leaders.add(d.target);
                    work.push(d.target);
                }
                leaders.add(d.next);
            } else if (d.flow === FC.UnconditionalBranch) {
                if (d.target != null && ctx.isCode(d.target) && !(ctx.starts.has(d.target) && d.target !== start)) {
                    leaders.add(d.target);
                    work.push(d.target);
                }
                break;
            } else if (d.flow === FC.Call) {
                if (d.target != null && ctx.isCode(d.target)) calls.add(d.target);
                if (ctx.isNoReturn(d.target)) break;
            } else if (d.flow === FC.IndirectCall) {
                const n = ctx.indirectName();
                if (n && NORETURN.test(n.replace(/^__imp_/, ''))) break;
            }
            a = d.next;
            if (ctx.starts.has(a) && a !== start) break; // ran into the next function
        }
    }
    return { insts, leaders, calls, truncated };
}

export function buildFunctionGraph(ctx: DisasmContext, start: number, limits: Limits = DEFAULT_LIMITS): DisasmFunctionGraph {
    if (!ctx.isCode(start)) return { ok: false, address: start, reason: 'Address is not inside an executable section.' };
    const FC = ctx.ic.FlowControl;
    const ex = explore(ctx, start, limits.maxInstructions);
    if (!ex.insts.size) return { ok: false, address: start, reason: 'No decodable instructions at this address.' };

    const blocksRaw = splitBlocks(ex, FC);
    const blockStart = new Set(blocksRaw.map((b) => b[0].address));
    const labels = (va: number) => (va === start ? ctx.nameOf(start) : blockStart.has(va) ? `loc_${hex(va)}` : undefined);

    const edges: DisasmEdge[] = [];
    const blocks: DisasmBlock[] = blocksRaw.map((raw) => {
        const last = raw[raw.length - 1];
        const from = raw[0].address;
        if (last.flow === FC.ConditionalBranch) {
            if (last.target != null && blockStart.has(last.target)) edges.push({ from, to: last.target, kind: 'true' });
            if (blockStart.has(last.next)) edges.push({ from, to: last.next, kind: 'false' });
        } else if (last.flow === FC.UnconditionalBranch) {
            if (last.target != null && blockStart.has(last.target)) edges.push({ from, to: last.target, kind: 'jump' });
        } else if (!isTerminator(last.flow, FC) && blockStart.has(last.next) && !(last.flow === FC.Call && ctx.isNoReturn(last.target))) {
            edges.push({ from, to: last.next, kind: 'fallthrough' });
        }
        const instructions = raw.map((d) => {
            ctx.decode(d.address);
            return ctx.format(d, labels);
        });
        return { start: from, end: last.next, instructions };
    });
    // Entry block first, the rest by address.
    blocks.sort((a, b) => (a.start === start ? -1 : b.start === start ? 1 : a.start - b.start));
    const calls = [...ex.calls].sort((a, b) => a - b).map((address) => ({ address, name: ctx.nameOf(address) ?? `sub_${hex(address)}` }));
    return { ok: true, address: start, name: ctx.nameOf(start) ?? `sub_${hex(start)}`, blocks, edges, calls, truncated: ex.truncated };
}

export interface RawBlock {
    insts: Decoded[];
}

function splitBlocks(ex: Explored, FC: IcedModule['FlowControl']): Decoded[][] {
    const addrs = [...ex.insts.keys()].sort((a, b) => a - b);
    const blocksRaw: Decoded[][] = [];
    let cur: Decoded[] | null = null;
    let prev: Decoded | null = null;
    for (const a of addrs) {
        const d = ex.insts.get(a)!;
        const brk = !cur || !prev || ex.leaders.has(a) || prev.next !== a || isTerminator(prev.flow, FC) || prev.flow === FC.ConditionalBranch;
        if (brk) {
            cur = [];
            blocksRaw.push(cur);
        }
        cur!.push(d);
        prev = d;
    }
    return blocksRaw;
}

/** Raw basic blocks (decoded, unformatted) of the function at `start`, entry block first. */
export function functionBlocks(ctx: DisasmContext, start: number, max: number): { blocks: Decoded[][]; truncated: boolean } | null {
    if (!ctx.isCode(start)) return null;
    const ex = explore(ctx, start, max);
    if (!ex.insts.size) return null;
    const blocks = splitBlocks(ex, ctx.ic.FlowControl);
    blocks.sort((a, b) => (a[0].address === start ? -1 : b[0].address === start ? 1 : a[0].address - b[0].address));
    return { blocks, truncated: ex.truncated };
}

export function isTerminator(flow: number, FC: IcedModule['FlowControl']) {
    return flow === -1 || flow === FC.Return || flow === FC.UnconditionalBranch || flow === FC.IndirectBranch || flow === FC.Interrupt || flow === FC.Exception;
}

// ------------------------------------------------------------------ discovery

export interface Discovery {
    functions: DisasmFunction[];
    truncated: boolean;
}

/**
 * Seeds (entry, exports, symbols, .pdata) plus every direct call target reachable from them.
 * Runs in slices and yields to the event loop so the main process stays responsive.
 */
export async function discoverFunctions(ctx: DisasmContext, limits: Limits = DEFAULT_LIMITS): Promise<Discovery> {
    const img = ctx.img;
    const t0 = Date.now();
    let budget = limits.discoveryBudget;
    let truncated = false;
    const queue = [...img.functions.keys()].filter((a) => ctx.isCode(a));
    const seen = new Set(queue);
    const extent = new Map<number, number>();
    let slice = Date.now();
    for (let qi = 0; qi < queue.length; qi++) {
        if (budget <= 0 || Date.now() - t0 > limits.discoveryTimeMs) {
            truncated = qi < queue.length;
            break;
        }
        const start = queue[qi];
        const ex = explore(ctx, start, Math.min(limits.maxInstructions, budget));
        budget -= ex.insts.size;
        // Contiguous extent from the start (used as the size when none is known).
        let end = start;
        const sorted = [...ex.insts.values()].sort((a, b) => a.address - b.address);
        for (const d of sorted) {
            if (d.address > end + 16) break;
            end = Math.max(end, d.next);
        }
        extent.set(start, end - start);
        for (const c of ex.calls) {
            if (seen.has(c) || seen.size >= limits.maxFunctions) continue;
            seen.add(c);
            queue.push(c);
            ctx.starts.add(c);
            img.functions.set(c, { name: ctx.nameOf(c) ?? `sub_${hex(c)}`, address: c, source: 'call' });
        }
        if (Date.now() - slice > limits.sliceMs) {
            await yieldNow();
            slice = Date.now();
        }
    }
    if (seen.size >= limits.maxFunctions) truncated = true;
    const functions: DisasmFunction[] = [...img.functions.values()]
        .map((f) => ({ name: f.name, address: f.address, offset: vaToOffset(img, f.address), size: f.size ?? (extent.get(f.address) || undefined), source: f.source }))
        .sort((a, b) => a.address - b.address);
    return { functions, truncated };
}
