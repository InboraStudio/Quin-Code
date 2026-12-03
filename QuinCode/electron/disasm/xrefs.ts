/**
 * Cross references: one pass over every discovered function records, for each target address,
 * the instructions that call / jump to it or reference it as data (rip-relative operands,
 * absolute addresses, immediates that point into the image, relocations in objects).
 */
import { explore, type DisasmContext } from './cfg';
import { sectionAt } from './image';
import type { DisasmXref } from './types';

export const XREF_KIND = ['call', 'jump', 'data', 'offset'] as const;

export interface XrefIndex {
    /** target -> flat [from, kind, from, kind, ...] */
    refs: Map<number, number[]>;
    /** instruction address -> owning function start */
    owner: Map<number, number>;
    truncated: boolean;
}

const yieldNow = () => new Promise<void>((res) => setImmediate(res));

export async function buildXrefs(ctx: DisasmContext, functions: number[], opts: { maxInstructions?: number; timeMs?: number } = {}): Promise<XrefIndex> {
    const ic = ctx.ic;
    const FC = ic.FlowControl;
    const img = ctx.img;
    const refs = new Map<number, number[]>();
    const owner = new Map<number, number>();
    const add = (to: number, from: number, kind: number) => {
        const l = refs.get(to);
        if (l) {
            if (l.length < 20000) l.push(from, kind);
        } else refs.set(to, [from, kind]);
    };
    const inImage = (va: number) => va > 0x1000 && !!sectionAt(img, va);
    const t0 = Date.now();
    let slice = Date.now();
    let total = 0;
    const maxTotal = opts.maxInstructions ?? 3_000_000;
    let truncated = false;
    for (const start of functions) {
        if (total > maxTotal || Date.now() - t0 > (opts.timeMs ?? 8000)) {
            truncated = true;
            break;
        }
        const ex = explore(ctx, start, 12_000);
        for (const d of ex.insts.values()) {
            if (owner.has(d.address)) continue;
            owner.set(d.address, start);
            total++;
            if (d.target != null) add(d.target, d.address, d.flow === FC.Call ? 0 : 1);
            if (d.flow === -1) continue;
            ctx.decode(d.address);
            const ins = ctx.instr;
            if (ins.isIpRelMemoryOperand) {
                const a = Number(ins.ipRelMemoryAddress);
                if (inImage(a)) add(a, d.address, ins.mnemonic === ic.Mnemonic.Lea ? 3 : 2);
            }
            for (let i = 0; i < ins.opCount; i++) {
                const k = ins.opKind(i);
                if (k === ic.OpKind.Memory && !ins.isIpRelMemoryOperand && ins.memoryBase === ic.Register.None && ins.memoryIndex === ic.Register.None) {
                    const a = Number(ins.memoryDisplacementU64);
                    if (inImage(a)) add(a, d.address, 2);
                } else if (k >= ic.OpKind.Immediate8 && k <= ic.OpKind.Immediate32to64 && d.target == null) {
                    const a = Number(BigInt.asUintN(64, ins.immediate(i)));
                    if (a > 0x10000 && inImage(a)) add(a, d.address, 3);
                }
            }
            if (img.relocs.size) {
                for (let a = d.address + 1; a < d.next; a++) {
                    const rl = img.relocs.get(a);
                    if (rl?.target != null && rl.target !== d.target) add(rl.target, d.address, 2);
                }
            }
        }
        if (Date.now() - slice > 8) {
            await yieldNow();
            slice = Date.now();
        }
    }
    return { refs, owner, truncated };
}

export function xrefsTo(ctx: DisasmContext, idx: XrefIndex, target: number, nameOf: (va: number) => string | undefined, max = 1000): DisasmXref[] {
    const flat = idx.refs.get(target) ?? [];
    const out: DisasmXref[] = [];
    for (let i = 0; i < flat.length && out.length < max; i += 2) {
        const from = flat[i];
        const func = idx.owner.get(from) ?? null;
        const d = ctx.decode(from);
        let text = '';
        if (d) {
            const f = ctx.format(d, () => undefined);
            text = `${f.mnemonic} ${f.operands}`.trim() + (f.comment ? `  ; ${f.comment}` : '');
        }
        out.push({ from, kind: XREF_KIND[flat[i + 1]], func, funcName: func != null ? (nameOf(func) ?? `sub_${func.toString(16)}`) : null, text });
    }
    out.sort((a, b) => a.from - b.from);
    return out;
}
