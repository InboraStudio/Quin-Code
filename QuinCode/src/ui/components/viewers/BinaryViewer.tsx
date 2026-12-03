/**
 * Virtualised hex viewer: only the rows in view are rendered. Reads at most 16 MB.
 * Three resizable panes: hex dump | disassembly (CFG graph, listing, entropy overview) |
 * format information (PE via BinaryParser, ELF, COFF objects, magic detection) with a data
 * inspector. Selections are linked between the hex dump and the disassembly.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Binary, PanelRight } from 'lucide-react';
import { Input } from '@/ui/components/ui/input';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ui/resizable';
import { api } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import type { Tab } from '@/ui/store/editor';
import { detectMagic, parseCoff, parseElf, type HeaderInfo } from './binary-formats';
import { DisasmPane, type HexCursor } from './binary-graph';
import { StructInspector } from './binary-struct-view';
import { clamp, errorMessage, formatBytes, Spinner, StatusLine, ToolButton, Toolbar, ToolSep, ToolSpacer, useFileReload, ViewerMessage } from './shared';

/** The hex view is virtualised, so whole files load; past this only the start is shown. */
const MAX_BYTES = 512 * 1024 * 1024;
const ROW = 16;
const ROW_H = 18;
const OVERSCAN = 12;

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'));
const ASCII = Array.from({ length: 256 }, (_, i) => (i >= 0x20 && i < 0x7f ? String.fromCharCode(i) : '.'));

async function analyse(bytes: Uint8Array): Promise<HeaderInfo | null> {
    const magic = detectMagic(bytes);
    if (magic === 'ELF') {
        try {
            return parseElf(bytes);
        } catch (err) {
            return { format: 'ELF (malformed)', fields: [{ label: 'Error', value: errorMessage(err) }], tables: [] };
        }
    }
    if (magic === 'COFF') {
        try {
            return parseCoff(bytes);
        } catch (err) {
            return { format: 'COFF object (malformed)', fields: [{ label: 'Error', value: errorMessage(err) }], tables: [] };
        }
    }
    if (magic === 'PE') {
        try {
            const { BinaryParser } = await import('@/utils/binary-parser');
            const buf = bytes.slice().buffer as ArrayBuffer;
            if (!BinaryParser.isPE(buf)) return { format: 'MS-DOS executable', fields: [], tables: [] };
            const info = await BinaryParser.parsePE(buf);
            const nt = info.ntHeaders;
            return {
                format: info.format === 'Unknown' ? 'PE' : info.format,
                fields: [
                    { label: 'Architecture', value: info.architecture },
                    ...(nt
                        ? [
                              { label: 'Subsystem', value: nt.subsystem },
                              { label: 'Timestamp', value: nt.timeDateStampFormatted },
                              { label: 'Image base', value: '0x' + nt.imageBase.toString(16).toUpperCase() },
                              { label: 'Size of image', value: formatBytes(nt.sizeOfImage) },
                              { label: 'Characteristics', value: nt.characteristics.join(', ') || '—' },
                          ]
                        : []),
                    { label: 'Entry point (RVA)', value: '0x' + (info.entryPoint ?? 0).toString(16).toUpperCase() },
                ],
                tables: [
                    ...(info.sections?.length
                        ? [
                              {
                                  title: 'Sections',
                                  columns: ['Name', 'VirtAddr', 'VirtSize', 'RawSize', 'Flags'],
                                  rows: info.sections.map((s) => [s.name, '0x' + s.virtualAddress.toString(16).toUpperCase(), formatBytes(s.virtualSize), formatBytes(s.sizeOfRawData), s.characteristics.join(' ')]),
                              },
                          ]
                        : []),
                    ...(info.imports?.length
                        ? [{ title: 'Imports', columns: ['DLL', 'Functions'], rows: info.imports.map((i) => [i.dll, i.functions.length ? i.functions.slice(0, 40).join(', ') + (i.functions.length > 40 ? ` … (+${i.functions.length - 40})` : '') : '—']) }]
                        : []),
                    ...(info.exports?.length ? [{ title: 'Exports', columns: ['Name', 'Ordinal'], rows: info.exports.map((e) => [e.name, String(e.ordinal)]) }] : []),
                ],
            };
        } catch (err) {
            return { format: 'PE (could not parse)', fields: [{ label: 'Error', value: errorMessage(err) }], tables: [] };
        }
    }
    return magic ? { format: magic, fields: [], tables: [] } : null;
}

export default function BinaryViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const [bytes, setBytes] = useState<Uint8Array | null>(null);
    const [fileSize, setFileSize] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [header, setHeader] = useState<HeaderInfo | null>(null);
    /** Selected byte range; `selected` is its first byte (the caret). */
    const [selected, setSelected] = useState<number | null>(null);
    const [selLen, setSelLen] = useState(1);
    const [cursor, setCursor] = useState<HexCursor | null>(null);
    /** Where the struct inspector decodes: follows the caret, except for clicks on its own fields. */
    const [structAt, setStructAt] = useState<number | null>(null);
    const cursorSeq = useRef(0);
    const [panel, setPanel] = useState(true);
    const [goto, setGoto] = useState('');
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [scrollTop, setScrollTop] = useState(0);
    const [viewH, setViewH] = useState(600);

    useEffect(() => {
        let alive = true;
        setBytes(null);
        setError(null);
        setHeader(null);
        (async () => {
            const st = await api.fs.stat(path).catch(() => null);
            const data = await api.fs.readBinary(path, { limit: MAX_BYTES, head: true });
            if (!alive) return;
            const view = data.byteLength > MAX_BYTES ? data.subarray(0, MAX_BYTES) : data;
            setFileSize(st?.size ?? data.byteLength);
            setBytes(view);
            const info = await analyse(view);
            if (alive) setHeader(info);
        })().catch((err) => alive && setError(errorMessage(err)));
        return () => {
            alive = false;
        };
    }, [path, reload]);

    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setViewH(el.clientHeight));
        ro.observe(el);
        return () => ro.disconnect();
    }, [bytes]);

    const rows = bytes ? Math.ceil(bytes.byteLength / ROW) : 0;
    const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
    const last = Math.min(rows, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN);
    const offsetDigits = Math.max(8, (bytes?.byteLength ?? 0).toString(16).length);

    /** Selects [offset, offset+length) and scrolls it into view. `source` says who asked. */
    const select = useCallback(
        (offset: number, length = 1, source: HexCursor['source'] = 'hex', keepStructAnchor = false) => {
            const el = scrollRef.current;
            if (!bytes) return;
            const off = clamp(offset, 0, Math.max(0, bytes.byteLength - 1));
            setSelected(off);
            if (!keepStructAnchor) setStructAt(off);
            setSelLen(Math.max(1, Math.min(length, bytes.byteLength - off)));
            cursorSeq.current++;
            setCursor({ offset: off, seq: cursorSeq.current, source });
            if (!el) return;
            const top = Math.floor(off / ROW) * ROW_H;
            if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - ROW_H * 2) {
                const target = Math.max(0, top - el.clientHeight / 3);
                el.scrollTo({ top: target, behavior: source === 'pane' && Math.abs(target - el.scrollTop) < el.clientHeight * 3 ? 'smooth' : 'auto' });
            }
        },
        [bytes],
    );
    const selectFromPane = useCallback((offset: number, length: number) => select(offset, length, 'pane'), [select]);
    const selectFromStruct = useCallback((offset: number, length: number) => select(offset, length, 'hex', true), [select]);

    const submitGoto = (e: React.FormEvent) => {
        e.preventDefault();
        const t = goto.trim().toLowerCase();
        const n = t.startsWith('0x') ? parseInt(t.slice(2), 16) : /[a-f]/.test(t) ? parseInt(t, 16) : parseInt(t, 10);
        if (Number.isFinite(n)) select(n);
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (selected == null || e.target instanceof HTMLInputElement) return;
        const d: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -ROW, ArrowDown: ROW, PageUp: -ROW * 32, PageDown: ROW * 32 };
        if (e.key in d) {
            e.preventDefault();
            select(selected + d[e.key]);
        }
    };

    const rowEls = useMemo(() => {
        if (!bytes) return null;
        const out: React.ReactNode[] = [];
        const selEnd = selected == null ? -1 : selected + selLen;
        for (let r = first; r < last; r++) {
            const base = r * ROW;
            const end = Math.min(base + ROW, bytes.byteLength);
            const hexCells: React.ReactNode[] = [];
            const asciiCells: React.ReactNode[] = [];
            for (let i = base; i < base + ROW; i++) {
                const inRange = i < end;
                const inSel = selected != null && i >= selected && i < selEnd;
                const caret = i === selected;
                const v = inRange ? bytes[i] : 0;
                const tone = inSel ? (caret ? 'bg-foreground/[0.16] text-foreground' : 'bg-accent text-foreground') : '';
                hexCells.push(
                    <span key={i} data-off={inRange ? i : undefined} className={cn('inline-block w-[2.5ch] text-center', (i - base) === 8 && 'ml-[1ch]', !inRange && 'invisible', v === 0 && !inSel && 'text-muted-foreground/50', tone)}>
                        {HEX[v]}
                    </span>,
                );
                asciiCells.push(
                    <span key={i} data-off={inRange ? i : undefined} className={cn('inline-block w-[1ch]', !inRange && 'invisible', ASCII[v] === '.' && !inSel && 'text-muted-foreground/50', tone)}>
                        {ASCII[v]}
                    </span>,
                );
            }
            out.push(
                <div key={r} className="absolute flex h-[18px] items-center whitespace-pre hover:bg-accent/30" style={{ top: r * ROW_H }}>
                    <span className="w-[calc(var(--od)*1ch+2ch)] pl-3 text-muted-foreground select-none">{base.toString(16).toUpperCase().padStart(offsetDigits, '0')}</span>
                    <span className="pr-4">{hexCells}</span>
                    <span className="border-l border-border/60 pr-4 pl-3">{asciiCells}</span>
                </div>,
            );
        }
        return out;
    }, [bytes, first, last, selected, selLen, offsetDigits]);

    if (error) return <ViewerMessage tone="error" icon={<Binary strokeWidth={1.5} />} title="Cannot read file" detail={error} />;
    if (!bytes) return <Spinner label="Reading file…" />;

    return (
        <div className="flex h-full w-full flex-col outline-none" tabIndex={-1}>
            <Toolbar>
                <form onSubmit={submitGoto} className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                    <span>Go to offset</span>
                    <Input value={goto} onChange={(e) => setGoto(e.target.value)} placeholder="0x0" className="h-6 w-28 px-2 font-mono text-[12px] md:text-[12px]" />
                </form>
                <ToolSep />
                <span className="truncate text-[12px] text-muted-foreground">{header?.format ?? 'Unknown format'}</span>
                <ToolSpacer />
                <ToolButton label="Toggle info panel" active={panel} onClick={() => setPanel((p) => !p)}>
                    <PanelRight />
                </ToolButton>
            </Toolbar>
            <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
                <ResizablePanel id="hex" defaultSize={540} minSize={240} className="overflow-hidden">
                    <div
                        ref={scrollRef}
                        className="relative h-full overflow-auto bg-editor font-mono text-[12px] leading-[18px] outline-none"
                        style={{ ['--od' as string]: offsetDigits }}
                        tabIndex={0}
                        onKeyDown={onKeyDown}
                        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                        onMouseDown={(e) => {
                            const off = (e.target as HTMLElement).dataset?.off;
                            if (off != null) select(Number(off));
                        }}
                    >
                        <div className="relative" style={{ height: rows * ROW_H + 8, minWidth: 'max-content' }}>
                            {rowEls}
                        </div>
                    </div>
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel id="disasm" minSize={320} className="overflow-hidden">
                    <DisasmPane path={path} reload={reload} bytes={bytes} fileSize={fileSize} visible={visible} cursor={cursor} onSelectRange={selectFromPane} />
                </ResizablePanel>
                {panel && <ResizableHandle />}
                {panel && (
                    <ResizablePanel id="info" defaultSize={280} minSize={220} maxSize="45%" className="overflow-hidden">
                        <InfoPanel header={header} bytes={bytes} selected={selected} structAt={structAt} onSelectRange={selectFromStruct} />
                    </ResizablePanel>
                )}
            </ResizablePanelGroup>
            <StatusLine>
                <span>{formatBytes(fileSize)}</span>
                {fileSize > bytes.byteLength && <span className="text-warning">Showing first {formatBytes(bytes.byteLength)}</span>}
                {selected != null && (
                    <span>
                        Offset 0x{selected.toString(16).toUpperCase()} ({selected}){selLen > 1 ? ` · ${selLen} bytes` : ''}
                    </span>
                )}
            </StatusLine>
        </div>
    );
}

function InfoPanel({ header, bytes, selected, structAt, onSelectRange }: { header: HeaderInfo | null; bytes: Uint8Array; selected: number | null; structAt: number | null; onSelectRange(offset: number, length: number): void }) {
    const inspector = useMemo(() => {
        if (selected == null) return null;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const left = bytes.byteLength - selected;
        const rows: [string, string][] = [];
        rows.push(['u8', String(dv.getUint8(selected))], ['i8', String(dv.getInt8(selected))]);
        if (left >= 2) rows.push(['u16 LE', String(dv.getUint16(selected, true))], ['i16 LE', String(dv.getInt16(selected, true))]);
        if (left >= 4) rows.push(['u32 LE', String(dv.getUint32(selected, true))], ['i32 LE', String(dv.getInt32(selected, true))], ['f32 LE', String(dv.getFloat32(selected, true))], ['u32 BE', String(dv.getUint32(selected, false))]);
        if (left >= 8) rows.push(['i64 LE', dv.getBigInt64(selected, true).toString()], ['f64 LE', String(dv.getFloat64(selected, true))]);
        rows.push(['binary', dv.getUint8(selected).toString(2).padStart(8, '0')]);
        return rows;
    }, [bytes, selected]);

    return (
        <aside className="flex h-full flex-col overflow-y-auto bg-panel text-[12px]">
            <Section title="Format">
                <div className="px-3 pb-2 font-medium">{header?.format ?? 'Unknown'}</div>
                {header?.fields.map((f) => (
                    <div key={f.label} className="flex justify-between gap-3 px-3 py-0.5">
                        <span className="shrink-0 text-muted-foreground">{f.label}</span>
                        <span className="truncate text-right font-mono text-[11px]" title={f.value}>
                            {f.value}
                        </span>
                    </div>
                ))}
            </Section>
            <Section title="Inspector">
                {inspector ? (
                    inspector.map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-3 px-3 py-0.5">
                            <span className="text-muted-foreground">{k}</span>
                            <span className="truncate font-mono text-[11px]">{v}</span>
                        </div>
                    ))
                ) : (
                    <div className="px-3 pb-2 text-muted-foreground">Click a byte to inspect it.</div>
                )}
            </Section>
            <Section title="Struct">
                <StructInspector bytes={bytes} offset={structAt} onSelectRange={onSelectRange} />
            </Section>
            {header?.tables.map((t) => (
                <Section key={t.title} title={`${t.title} (${t.rows.length})`}>
                    <div className="overflow-x-auto px-3 pb-2">
                        <table className="w-full font-mono text-[11px]">
                            <thead>
                                <tr className="text-left text-muted-foreground">
                                    {t.columns.map((c) => (
                                        <th key={c} className="pr-3 pb-1 font-normal whitespace-nowrap">
                                            {c}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {t.rows.slice(0, 500).map((r, i) => (
                                    <tr key={i} className="align-top hover:bg-accent/40">
                                        {r.map((c, j) => (
                                            <td key={j} className={cn('pr-3 whitespace-nowrap', j === r.length - 1 && t.columns.length === 2 && 'whitespace-normal break-all')}>
                                                {c}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Section>
            ))}
        </aside>
    );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="border-b border-border/60 pb-1">
            <div className="flex h-8 items-center px-3 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</div>
            {children}
        </section>
    );
}
