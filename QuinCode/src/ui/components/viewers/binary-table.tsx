/**
 * Dense, virtualised table used by the binary viewer's dump views (imports, strings, …).
 * Fixed row height, sticky header, keyboard-free: click selects, double-click activates.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/ui/lib/utils';

export interface Column<T> {
    key: string;
    label: string;
    /** CSS width (e.g. '12ch', 90). The last flexible column takes the rest. */
    width?: string | number;
    align?: 'left' | 'right';
    mono?: boolean;
    render(row: T): ReactNode;
    title?(row: T): string;
}

export const ROW_H = 20;

export function VTable<T>({
    rows,
    columns,
    rowKey,
    selected,
    onSelect,
    onActivate,
    empty,
    className,
    rowClass,
}: {
    rows: T[];
    columns: Column<T>[];
    rowKey(row: T, i: number): string | number;
    selected?: string | number | null;
    onSelect?(row: T, i: number): void;
    onActivate?(row: T, i: number): void;
    empty?: ReactNode;
    className?: string;
    rowClass?(row: T): string | undefined;
}) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [top, setTop] = useState(0);
    const [h, setH] = useState(400);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setH(el.clientHeight));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // New data: back to the top.
    useEffect(() => {
        ref.current?.scrollTo({ top: 0 });
        setTop(0);
    }, [rows]);
    const first = Math.max(0, Math.floor(top / ROW_H) - 12);
    const last = Math.min(rows.length, Math.ceil((top + h) / ROW_H) + 12);
    const template = columns.map((c, i) => (c.width != null ? (typeof c.width === 'number' ? `${c.width}px` : c.width) : i === columns.length - 1 ? 'minmax(0,1fr)' : 'auto')).join(' ');

    return (
        <div ref={ref} className={cn('relative min-h-0 flex-1 overflow-auto text-[11.5px]', className)} onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
            <div className="sticky top-0 z-10 grid h-[22px] items-center gap-x-3 border-b border-border/60 bg-panel px-3 text-[11px] text-muted-foreground" style={{ gridTemplateColumns: template }}>
                {columns.map((c) => (
                    <div key={c.key} className={cn('truncate', c.align === 'right' && 'text-right')}>
                        {c.label}
                    </div>
                ))}
            </div>
            <div className="relative" style={{ height: rows.length * ROW_H }}>
                {rows.slice(first, last).map((r, i) => {
                    const idx = first + i;
                    const key = rowKey(r, idx);
                    return (
                        <div
                            key={key}
                            className={cn('absolute right-0 left-0 grid cursor-default items-center gap-x-3 px-3 transition-colors duration-100 ease-soft', key === selected ? 'bg-accent text-foreground' : 'hover:bg-accent/45', rowClass?.(r))}
                            style={{ top: idx * ROW_H, height: ROW_H, gridTemplateColumns: template }}
                            onClick={() => onSelect?.(r, idx)}
                            onDoubleClick={() => onActivate?.(r, idx)}
                        >
                            {columns.map((c) => (
                                <div key={c.key} className={cn('truncate whitespace-pre', c.mono && 'font-mono text-[11px]', c.align === 'right' && 'text-right tabular-nums')} title={c.title?.(r)}>
                                    {c.render(r)}
                                </div>
                            ))}
                        </div>
                    );
                })}
                {!rows.length && <div className="px-3 py-2 text-muted-foreground">{empty ?? 'Nothing to show.'}</div>}
            </div>
        </div>
    );
}
