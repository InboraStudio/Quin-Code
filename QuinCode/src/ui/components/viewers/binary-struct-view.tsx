/**
 * Struct inspector for the binary viewer's info panel: type a C struct (or pick a preset) and
 * see the bytes at the hex cursor decoded field by field. Clicking a field selects its bytes.
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/ui/lib/utils';
import { decodeStruct, STRUCT_PRESETS, type StructField } from './binary-struct';

const STORE = 'quincode.binary.struct';

export function StructInspector({ bytes, offset, onSelectRange }: { bytes: Uint8Array; offset: number | null; onSelectRange(offset: number, length: number): void }) {
    const [src, setSrc] = useState(() => {
        try {
            return localStorage.getItem(STORE) ?? STRUCT_PRESETS.IMAGE_DOS_HEADER;
        } catch {
            return STRUCT_PRESETS.IMAGE_DOS_HEADER;
        }
    });
    const [debounced, setDebounced] = useState(src);
    useEffect(() => {
        const t = setTimeout(() => {
            setDebounced(src);
            try {
                localStorage.setItem(STORE, src);
            } catch {
                /* storage unavailable */
            }
        }, 200);
        return () => clearTimeout(t);
    }, [src]);
    const at = offset ?? 0;
    const result = useMemo(() => decodeStruct(debounced, bytes, at), [debounced, bytes, at]);
    const preset = Object.entries(STRUCT_PRESETS).find(([, v]) => v === src)?.[0] ?? '';

    return (
        <div className="px-3 pb-2">
            <div className="mb-1.5 flex items-center gap-2">
                <select
                    value={preset}
                    onChange={(e) => e.target.value && setSrc(STRUCT_PRESETS[e.target.value])}
                    className="h-6 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-[11.5px] outline-none focus:border-ring"
                >
                    <option value="">Custom struct</option>
                    {Object.keys(STRUCT_PRESETS).map((k) => (
                        <option key={k} value={k}>
                            {k}
                        </option>
                    ))}
                </select>
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">@ 0x{at.toString(16).toUpperCase()}</span>
            </div>
            <textarea
                value={src}
                onChange={(e) => setSrc(e.target.value)}
                spellCheck={false}
                rows={6}
                className="w-full resize-y rounded-md border border-input bg-background px-2 py-1 font-mono text-[11px] leading-[15px] outline-none focus:border-ring"
            />
            {result.ok ? (
                <>
                    <div className="mt-1 mb-0.5 flex justify-between text-[10.5px] text-muted-foreground">
                        <span>
                            {result.name} · {result.size} bytes
                        </span>
                        {at + result.size > bytes.byteLength && <span className="text-warning">runs past the end of the data</span>}
                    </div>
                    <div className="font-mono text-[11px]">
                        {result.fields.map((f, i) => (
                            <FieldRow key={i} field={f} depth={0} onSelectRange={onSelectRange} />
                        ))}
                    </div>
                </>
            ) : (
                <div className="mt-1 text-[11px] text-destructive">
                    {result.line ? `Line ${result.line}: ` : ''}
                    {result.error}
                </div>
            )}
        </div>
    );
}

function FieldRow({ field, depth, onSelectRange }: { field: StructField; depth: number; onSelectRange(o: number, n: number): void }) {
    const [open, setOpen] = useState(depth === 0 && !!field.children && !field.type.includes('['));
    const kids = field.children;
    return (
        <>
            <div
                className="flex cursor-default items-baseline gap-2 rounded-[3px] py-[1px] pr-1 transition-colors duration-100 ease-soft hover:bg-accent/45"
                style={{ paddingLeft: depth * 10 }}
                onClick={() => onSelectRange(field.offset, Math.max(1, field.size))}
                title={`${field.type} · +0x${field.offset.toString(16)} · ${field.size} bytes`}
            >
                {kids ? (
                    <button
                        className="flex size-3 shrink-0 items-center justify-center text-muted-foreground"
                        onClick={(e) => {
                            e.stopPropagation();
                            setOpen((o) => !o);
                        }}
                    >
                        <ChevronRight className={cn('size-3 transition-transform duration-150 ease-soft', open && 'rotate-90')} />
                    </button>
                ) : (
                    <span className="w-3 shrink-0" />
                )}
                <span className="shrink-0 text-foreground/90">{field.name}</span>
                <span className="ml-auto truncate text-right text-muted-foreground" style={{ color: kids ? undefined : 'var(--foreground)' }}>
                    {field.value}
                </span>
            </div>
            {open && kids?.map((c, i) => <FieldRow key={i} field={c} depth={depth + 1} onSelectRange={onSelectRange} />)}
        </>
    );
}
