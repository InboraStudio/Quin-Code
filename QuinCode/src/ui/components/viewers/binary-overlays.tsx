/**
 * Small overlays of the disassembly pane: a one-line prompt (go to / rename / comment) and the
 * cross-reference list. Anchored at the top of the pane, dismissed with Esc.
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { DisasmXref } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import { hexAddr } from './binary-disasm';
import { Spinner } from './shared';

export function PromptBar({ title, initial, placeholder, hint, onSubmit, onCancel }: { title: string; initial?: string; placeholder?: string; hint?: string; onSubmit(v: string): string | null | void | Promise<string | null | void>; onCancel(): void }) {
    const [value, setValue] = useState(initial ?? '');
    const [error, setError] = useState<string | null>(null);
    const ref = useRef<HTMLInputElement | null>(null);
    useEffect(() => {
        ref.current?.focus();
        ref.current?.select();
    }, []);
    return (
        <div className="absolute top-10 left-1/2 z-30 w-[min(28rem,calc(100%-1rem))] -translate-x-1/2 animate-pop-in rounded-lg border border-border bg-popover p-2 shadow-lg">
            <form
                onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                        const err = await onSubmit(value);
                        if (err) setError(err);
                    } catch (x) {
                        setError(x instanceof Error ? x.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(x));
                    }
                }}
            >
                <div className="mb-1.5 px-0.5 text-[11.5px] text-muted-foreground">{title}</div>
                <input
                    ref={ref}
                    value={value}
                    placeholder={placeholder}
                    onChange={(e) => {
                        setValue(e.target.value);
                        setError(null);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            onCancel();
                        }
                        e.stopPropagation();
                    }}
                    className="h-7 w-full rounded-md border border-input bg-background px-2 font-mono text-[12px] outline-none focus:border-ring"
                />
                <div className={cn('mt-1.5 px-0.5 text-[11px]', error ? 'text-destructive' : 'text-muted-foreground/80')}>{error ?? hint ?? 'Enter to apply · Esc to cancel'}</div>
            </form>
        </div>
    );
}

export function XrefPanel({ title, xrefs, onPick, onClose }: { title: string; xrefs: DisasmXref[] | null; onPick(x: DisasmXref): void; onClose(): void }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [sel, setSel] = useState(0);
    useEffect(() => {
        ref.current?.focus();
    }, []);
    return (
        <div
            ref={ref}
            tabIndex={-1}
            className="absolute top-10 left-1/2 z-30 flex max-h-[min(24rem,calc(100%-1rem))] w-[min(40rem,calc(100%-1rem))] -translate-x-1/2 animate-pop-in flex-col rounded-lg border border-border bg-popover shadow-lg outline-none"
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') onClose();
                else if (e.key === 'ArrowDown') setSel((s) => Math.min((xrefs?.length ?? 1) - 1, s + 1));
                else if (e.key === 'ArrowUp') setSel((s) => Math.max(0, s - 1));
                else if (e.key === 'Enter' && xrefs?.[sel]) onPick(xrefs[sel]);
                else return;
                e.preventDefault();
            }}
        >
            <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border/60 pr-1 pl-3 text-[12px]">
                <span className="text-muted-foreground">Cross references to</span>
                <span className="min-w-0 truncate font-mono" style={{ color: 'var(--asm-name)' }}>
                    {title}
                </span>
                {xrefs && <span className="text-[11px] text-muted-foreground tabular-nums">{xrefs.length}</span>}
                <button onClick={onClose} className="ml-auto flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Close">
                    <X className="size-3.5" />
                </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto py-1 font-mono text-[11.5px]">
                {!xrefs && (
                    <div className="h-16">
                        <Spinner label="Scanning code…" />
                    </div>
                )}
                {xrefs && !xrefs.length && <div className="px-3 py-2 font-sans text-muted-foreground">No references found in the analysed code.</div>}
                {xrefs?.map((x, i) => (
                    <button
                        key={`${x.from}:${i}`}
                        onClick={() => onPick(x)}
                        onMouseEnter={() => setSel(i)}
                        className={cn('grid w-full grid-cols-[3.5rem_minmax(0,14rem)_minmax(0,1fr)] items-baseline gap-3 px-3 py-[2px] text-left', i === sel ? 'bg-accent' : '')}
                    >
                        <span className="font-sans text-[10.5px] text-muted-foreground">{x.kind}</span>
                        <span className="truncate" style={{ color: 'var(--asm-name)' }}>
                            {x.funcName ? `${x.funcName}+${(x.from - (x.func ?? x.from)).toString(16)}` : hexAddr(x.from)}
                        </span>
                        <span className="truncate text-foreground/80">{x.text}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
