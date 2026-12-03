/**
 * Linear (text) disassembly of the current function: blocks in address order with labels,
 * address, raw bytes, mnemonic, operands and comments. Virtualised fixed-height rows.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DisasmFunctionGraph, DisasmInstruction } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import { hexAddr } from './binary-disasm';
import { InstructionText } from './binary-graph-view';

type OkGraph = Extract<DisasmFunctionGraph, { ok: true }>;
type Row = { kind: 'label'; text: string; address: number; header?: boolean } | { kind: 'gap' } | { kind: 'ins'; ins: DisasmInstruction };

const ROW_H = 18;
const OVERSCAN = 20;

export function ListingView({
    graph,
    selected,
    highlight,
    focus,
    onSelect,
    onActivate,
}: {
    graph: OkGraph;
    selected: number | null;
    highlight?: Set<number> | null;
    focus: { address: number; seq: number } | null;
    onSelect(ins: DisasmInstruction): void;
    onActivate(ins: DisasmInstruction): void;
}) {
    const rows = useMemo(() => {
        const out: Row[] = [];
        const blocks = [...graph.blocks].sort((a, b) => a.start - b.start);
        out.push({ kind: 'label', text: `; ${graph.name}  (${blocks.length} blocks, ${blocks.reduce((n, b) => n + b.instructions.length, 0)} instructions)`, address: graph.address, header: true });
        let prevEnd = -1;
        for (const b of blocks) {
            if (out.length > 1 && b.start !== prevEnd) out.push({ kind: 'gap' });
            out.push({ kind: 'label', text: b.start === graph.address ? `${graph.name}:` : `loc_${hexAddr(b.start)}:`, address: b.start });
            for (const ins of b.instructions) out.push({ kind: 'ins', ins });
            prevEnd = b.end;
        }
        return out;
    }, [graph]);
    const digits = useMemo(() => Math.max(4, ...graph.blocks.map((b) => hexAddr(b.end).length)), [graph]);

    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [top, setTop] = useState(0);
    const [h, setH] = useState(600);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setH(el.clientHeight));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    useEffect(() => {
        scrollRef.current?.scrollTo({ top: 0 });
    }, [graph]);
    const lastFocus = useRef(-1);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el || !focus || focus.seq === lastFocus.current) return;
        lastFocus.current = focus.seq;
        const idx = rows.findIndex((r) => r.kind === 'ins' && r.ins.address === focus.address);
        if (idx < 0) return;
        const y = idx * ROW_H;
        if (y < el.scrollTop + ROW_H || y > el.scrollTop + el.clientHeight - ROW_H * 2) el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3), behavior: 'smooth' });
    }, [focus, rows]);

    const first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((top + h) / ROW_H) + OVERSCAN);
    const insAt = (e: React.MouseEvent) => {
        const el = (e.target as HTMLElement).closest('[data-row]') as HTMLElement | null;
        const r = el ? rows[Number(el.dataset.row)] : undefined;
        return r?.kind === 'ins' ? r.ins : undefined;
    };

    return (
        <div
            ref={scrollRef}
            className="relative h-full overflow-auto bg-editor font-mono text-[12px] leading-[18px] select-none"
            onScroll={(e) => setTop(e.currentTarget.scrollTop)}
            onClick={(e) => {
                const ins = insAt(e);
                if (ins) onSelect(ins);
            }}
            onDoubleClick={(e) => {
                const ins = insAt(e);
                if (ins) onActivate(ins);
            }}
        >
            <div className="relative" style={{ height: rows.length * ROW_H + 12, minWidth: 'max-content' }}>
                {rows.slice(first, last).map((r, i) => {
                    const idx = first + i;
                    const style = { top: idx * ROW_H, height: ROW_H };
                    if (r.kind === 'gap') return null;
                    if (r.kind === 'label')
                        return (
                            <div key={idx} className="absolute right-0 left-0 pr-6 pl-3 whitespace-pre" style={{ ...style, color: r.header ? 'var(--asm-cmt)' : 'var(--asm-name)' }}>
                                {r.header ? r.text : <><span style={{ color: 'var(--asm-addr)' }}>{hexAddr(r.address).padStart(digits, '0')}  </span>{r.text}</>}
                            </div>
                        );
                    const ins = r.ins;
                    return (
                        <div key={idx} data-row={idx} className={cn('absolute right-0 left-0 pr-6 pl-3 whitespace-pre', ins.address === selected ? 'bg-accent' : highlight?.has(ins.address) ? 'bg-accent/55' : 'hover:bg-accent/40')} style={style}>
                            <span style={{ color: 'var(--asm-addr)' }}>{hexAddr(ins.address).padStart(digits, '0')}  </span>
                            <span className="inline-block w-[24ch] text-muted-foreground/70">{bytesText(ins.bytes)}</span>
                            <span className="pl-[2ch]" />
                            <InstructionText ins={ins} showAddress={false} addressDigits={digits} />
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/** Plain-text listing of a function, for export. */
export function listingText(graph: OkGraph): string {
    const blocks = [...graph.blocks].sort((a, b) => a.start - b.start);
    const digits = Math.max(4, ...blocks.map((b) => hexAddr(b.end).length));
    const out: string[] = [`; ${graph.name} @ 0x${hexAddr(graph.address)}`, ''];
    for (const b of blocks) {
        out.push(`${b.start === graph.address ? graph.name : `loc_${hexAddr(b.start)}`}:`);
        for (const ins of b.instructions) out.push(`    ${hexAddr(ins.address).padStart(digits, '0')}  ${bytesText(ins.bytes).padEnd(24)}  ${ins.mnemonic.padEnd(7)} ${ins.operands}${ins.comment ? `  ; ${ins.comment}` : ''}`.trimEnd());
        out.push('');
    }
    return out.join('\n');
}

function bytesText(hex: string) {
    const pairs = hex.match(/../g) ?? [];
    return pairs.length > 8 ? pairs.slice(0, 7).join(' ') + ' …' : pairs.join(' ');
}
