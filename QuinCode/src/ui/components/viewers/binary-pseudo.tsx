/**
 * Pseudocode tab: C-like output of the main-process decompiler with light syntax colouring.
 * Lines carry the instruction addresses they came from, so selection is linked both ways
 * with the graph / listing / hex views.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { DisasmPseudocode, PseudoLine } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';

type OkPseudo = Extract<DisasmPseudocode, { ok: true }>;

const KW = new Set('if else while do for return break continue goto switch case default sizeof'.split(' '));
const TYPES = /^(u?int(8|16|32|64)_t|void|bool|char|float|double|__m128|__fastcall|__stdcall|__cdecl|const|struct|unsigned|signed)$/;
const VAR = /^(a\d+|v\d+|result|local_[0-9a-f]+|home_\w+)$/;

type Tok = { t: string; c?: string };

export function highlightC(line: string): Tok[] {
    const out: Tok[] = [];
    const re = /(\/\/.*$)|("(?:\\.|[^"\\])*")|('(?:\\.|[^'\\])+')|(\b0x[0-9a-fA-F]+\b|\b\d+\b)|([A-Za-z_$][\w$:]*)|(\s+)|([^\sA-Za-z0-9_$"']+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
        if (m[1]) out.push({ t: m[1], c: 'var(--c-cmt)' });
        else if (m[2] || m[3]) out.push({ t: m[0], c: 'var(--c-str)' });
        else if (m[4]) out.push({ t: m[4], c: 'var(--c-num)' });
        else if (m[5]) {
            const w = m[5];
            const next = line.slice(re.lastIndex).trimStart()[0];
            const c = KW.has(w) ? 'var(--c-kw)' : TYPES.test(w) ? 'var(--c-type)' : w.startsWith('label_') ? 'var(--asm-addr)' : next === '(' ? 'var(--c-fn)' : VAR.test(w) ? 'var(--c-var)' : /^(qword|dword|word|byte|unk)_[0-9a-f]+$/.test(w) ? 'var(--c-fn)' : undefined;
            out.push({ t: w, c });
        } else out.push({ t: m[0], c: m[7] ? 'var(--asm-kw)' : undefined });
    }
    return out;
}

const Line = memo(function Line({ line, n, digits, active, related }: { line: PseudoLine; n: number; digits: number; active: boolean; related: boolean }) {
    const toks = useMemo(() => highlightC(line.text), [line.text]);
    return (
        <div data-line={n} className={cn('flex h-[18px] whitespace-pre', active ? 'bg-accent' : related ? 'bg-accent/50' : line.addrs.length ? 'hover:bg-accent/40' : '')}>
            <span className="w-[calc(var(--d)*1ch+2.5ch)] shrink-0 pr-[1.5ch] text-right text-muted-foreground/45 select-none" style={{ ['--d' as string]: digits }}>
                {n + 1}
            </span>
            <span style={{ paddingLeft: `${line.indent * 4}ch`, color: 'var(--c-var)' }}>
                {toks.map((t, i) => (
                    <span key={i} style={t.c ? { color: t.c } : undefined}>
                        {t.t}
                    </span>
                ))}
            </span>
        </div>
    );
});

export function PseudoView({
    result,
    selected,
    activeLine,
    onPickLine,
    onActivateLine,
}: {
    result: OkPseudo;
    /** Selected instruction (from graph / listing / hex). */
    selected: number | null;
    /** Line the user clicked last (kept while its instructions stay selected). */
    activeLine: number | null;
    onPickLine(index: number, line: PseudoLine): void;
    onActivateLine(index: number, line: PseudoLine): void;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const digits = String(result.lines.length).length;
    const related = useMemo(() => {
        const s = new Set<number>();
        if (selected == null) return s;
        result.lines.forEach((l, i) => l.addrs.includes(selected) && s.add(i));
        return s;
    }, [result, selected]);
    // Keep the related line in view when the selection comes from elsewhere.
    useEffect(() => {
        const el = ref.current;
        if (!el || !related.size || (activeLine != null && related.has(activeLine))) return;
        const i = Math.min(...related);
        const y = i * 18;
        if (y < el.scrollTop + 18 || y > el.scrollTop + el.clientHeight - 36) el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3), behavior: 'smooth' });
    }, [related, activeLine]);
    useEffect(() => {
        ref.current?.scrollTo({ top: 0 });
    }, [result.address]);
    const lineAt = (e: React.MouseEvent) => {
        const el = (e.target as HTMLElement).closest('[data-line]') as HTMLElement | null;
        return el ? Number(el.dataset.line) : -1;
    };

    return (
        <div className="flex h-full flex-col bg-editor">
            <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-3 py-1 text-[11px] text-muted-foreground">
                <span>Best-effort decompiler output: types, names and control flow are reconstructed heuristically. Check the listing when it matters.</span>
                {result.elapsedMs != null && <span className="ml-auto shrink-0 tabular-nums">{result.elapsedMs} ms</span>}
            </div>
            {result.warnings.map((w) => (
                <div key={w} className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-3 py-1 text-[11px] text-warning">
                    <AlertTriangle className="size-3.5" />
                    {w}
                </div>
            ))}
            <div
                ref={ref}
                className="min-h-0 flex-1 overflow-auto py-1.5 font-mono text-[12px] leading-[18px] [font-variant-ligatures:none] select-text"
                onClick={(e) => {
                    const i = lineAt(e);
                    if (i >= 0 && result.lines[i].addrs.length && !window.getSelection()?.toString()) onPickLine(i, result.lines[i]);
                }}
                onDoubleClick={(e) => {
                    const i = lineAt(e);
                    if (i >= 0) onActivateLine(i, result.lines[i]);
                }}
            >
                <div className="min-w-max pr-6">
                    {result.lines.map((l, i) => (
                        <Line key={i} line={l} n={i} digits={digits} active={i === activeLine && related.has(i)} related={related.has(i)} />
                    ))}
                </div>
            </div>
        </div>
    );
}

/** Plain text of the pseudocode, for export. */
export function pseudoText(result: OkPseudo): string {
    return result.lines.map((l) => '    '.repeat(l.indent) + l.text).join('\n') + '\n';
}
