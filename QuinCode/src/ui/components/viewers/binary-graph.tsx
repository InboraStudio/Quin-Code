/**
 * Middle pane of the binary viewer: function list + Graph (CFG) / Listing / Overview.
 * Disassembly runs in the main process (`api.disasm`); this pane only renders and links the
 * selection with the hex view in both directions, with back/forward navigation history.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Hash, Maximize, Minus, PanelLeft, Plus, Search } from 'lucide-react';
import { api, type DisasmAnalysis, type DisasmFunction, type DisasmFunctionGraph, type DisasmInstruction } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import { ASM_THEME, findInstruction, functionAt, hexAddr, monoCharWidth, offsetToVa } from './binary-disasm';
import { GraphView, type GraphViewHandle } from './binary-graph-view';
import { ListingView } from './binary-listing';
import { OverviewView } from './binary-overview';
import { errorMessage, Spinner, ToolButton } from './shared';

export interface HexCursor {
    offset: number;
    seq: number;
    source: 'hex' | 'pane';
}

type Mode = 'graph' | 'listing' | 'overview';
type OkAnalysis = Extract<DisasmAnalysis, { ok: true }>;

const PREFERRED = ['main', 'wmain', 'WinMain', 'wWinMain', 'DllMain', '_main'];

export function DisasmPane({
    path,
    reload,
    bytes,
    fileSize,
    visible,
    cursor,
    onSelectRange,
}: {
    path: string;
    reload: number;
    bytes: Uint8Array;
    fileSize: number;
    visible: boolean;
    cursor: HexCursor | null;
    onSelectRange(offset: number, length: number): void;
}) {
    const [analysis, setAnalysis] = useState<DisasmAnalysis | null>(null);
    const [analysisError, setAnalysisError] = useState<string | null>(null);
    const [mode, setMode] = useState<Mode>('graph');
    const [current, setCurrent] = useState<number | null>(null);
    const [history, setHistory] = useState<{ back: number[]; fwd: number[] }>({ back: [], fwd: [] });
    const [graph, setGraph] = useState<DisasmFunctionGraph | null>(null);
    const [selected, setSelected] = useState<number | null>(null);
    const [focus, setFocus] = useState<{ address: number; seq: number } | null>(null);
    /** null = automatic (shown when the pane is wide enough). */
    const [listPref, setListPref] = useState<boolean | null>(null);
    const [paneW, setPaneW] = useState(1000);
    const showList = listPref ?? paneW >= 640;
    const [showAddr, setShowAddr] = useState(false);
    const rootRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const el = rootRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setPaneW(el.clientWidth));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const [zoom, setZoom] = useState(1);
    const graphRef = useRef<GraphViewHandle | null>(null);
    const graphCache = useRef(new Map<number, DisasmFunctionGraph>());
    const focusSeq = useRef(0);
    const requested = useRef<string | null>(null);
    const charW = useMemo(() => monoCharWidth(), []);

    // ---- analysis (only once the tab is visible)
    useEffect(() => {
        const key = `${path}:${reload}`;
        if (!visible || requested.current === key) return;
        requested.current = key;
        let alive = true;
        setAnalysis(null);
        setAnalysisError(null);
        setGraph(null);
        setCurrent(null);
        setHistory({ back: [], fwd: [] });
        graphCache.current.clear();
        api.disasm
            .analyze(path)
            .then((a) => {
                if (!alive) return;
                setAnalysis(a);
                if (!a.ok || !a.functions.length) return setMode('overview');
                const byName = new Map(a.functions.map((f) => [f.name, f]));
                const pick = PREFERRED.map((n) => byName.get(n)).find(Boolean) ?? (a.entry != null ? a.functions.find((f) => f.address === a.entry) : undefined) ?? a.functions[0];
                setCurrent(pick.address);
            })
            .catch((err) => {
                if (!alive) return;
                setAnalysisError(errorMessage(err));
                setMode('overview');
            });
        return () => {
            alive = false;
            requested.current = null;
        };
    }, [path, reload, visible]);

    const ok: OkAnalysis | null = analysis?.ok ? analysis : null;

    // ---- current function graph
    useEffect(() => {
        if (current == null) return;
        const hit = graphCache.current.get(current);
        if (hit) return setGraph(hit);
        let alive = true;
        api.disasm
            .function(path, current)
            .then((g) => {
                graphCache.current.set(current, g);
                if (alive) setGraph(g);
            })
            .catch((err) => alive && setGraph({ ok: false, address: current, reason: errorMessage(err) }));
        return () => {
            alive = false;
        };
    }, [path, current]);

    const okGraph = graph?.ok && graph.address === current ? graph : null;

    const requestFocus = useCallback((address: number) => {
        focusSeq.current++;
        setFocus({ address, seq: focusSeq.current });
    }, []);

    const navigate = useCallback(
        (address: number, opts: { select?: number; push?: boolean } = {}) => {
            if (current != null && current !== address && opts.push !== false) setHistory((h) => ({ back: [...h.back.slice(-63), current], fwd: [] }));
            setCurrent(address);
            setSelected(opts.select ?? null);
            if (opts.select != null) requestFocus(opts.select);
        },
        [current, requestFocus],
    );
    const goBack = useCallback(() => {
        if (!history.back.length || current == null) return;
        setCurrent(history.back[history.back.length - 1]);
        setSelected(null);
        setHistory({ back: history.back.slice(0, -1), fwd: [current, ...history.fwd] });
    }, [history, current]);
    const goForward = useCallback(() => {
        if (!history.fwd.length || current == null) return;
        setCurrent(history.fwd[0]);
        setSelected(null);
        setHistory({ back: [...history.back, current], fwd: history.fwd.slice(1) });
    }, [history, current]);

    // ---- hex -> pane
    const lastCursor = useRef(-1);
    const pendingSelect = useRef<number | null>(null);
    useEffect(() => {
        if (!cursor || cursor.source !== 'hex' || cursor.seq === lastCursor.current || !ok) return;
        lastCursor.current = cursor.seq;
        if (okGraph) {
            const hit = findInstruction(okGraph.blocks, cursor.offset);
            if (hit) {
                setSelected(hit.ins.address);
                requestFocus(hit.ins.address);
                return;
            }
        }
        const va = offsetToVa(ok.sections, cursor.offset);
        if (va == null) return;
        const fn = functionAt(ok.functions, ok.sections, va);
        if (!fn || fn.address === current) return;
        pendingSelect.current = cursor.offset;
        navigate(fn.address);
    }, [cursor, ok, okGraph, current, navigate, requestFocus]);
    // Once a graph navigated to from the hex view arrives, select the instruction under the cursor.
    useEffect(() => {
        if (!okGraph || pendingSelect.current == null) return;
        const hit = findInstruction(okGraph.blocks, pendingSelect.current);
        pendingSelect.current = null;
        if (hit) {
            setSelected(hit.ins.address);
            requestFocus(hit.ins.address);
        }
    }, [okGraph, requestFocus]);

    // ---- pane -> hex
    const onSelect = useCallback(
        (ins: DisasmInstruction) => {
            setSelected(ins.address);
            if (ins.offset >= 0) onSelectRange(ins.offset, ins.size);
        },
        [onSelectRange],
    );
    const fnByAddr = useMemo(() => new Map(ok?.functions.map((f) => [f.address, f]) ?? []), [ok]);
    const onActivate = useCallback(
        (ins: DisasmInstruction) => {
            const t = ins.target;
            if (t == null) return;
            if (okGraph?.blocks.some((b) => b.start === t) && ins.kind !== 'call') {
                setSelected(t);
                requestFocus(t);
                return;
            }
            if (fnByAddr.has(t) || ins.kind === 'call' || ins.kind === 'jump') navigate(t);
        },
        [okGraph, fnByAddr, navigate, requestFocus],
    );

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.target instanceof HTMLInputElement) return;
        if ((e.altKey && e.key === 'ArrowLeft') || e.key === 'Escape') {
            e.preventDefault();
            goBack();
        } else if (e.altKey && e.key === 'ArrowRight') {
            e.preventDefault();
            goForward();
        } else if (e.key === ' ' && ok) {
            e.preventDefault();
            setMode((m) => (m === 'graph' ? 'listing' : 'graph'));
        }
    };

    const sections = useMemo(() => ok?.sections ?? (analysis && !analysis.ok ? (analysis.sections ?? []) : []), [ok, analysis]);
    const currentFn = current != null ? fnByAddr.get(current) : undefined;
    const codeAvailable = !!ok && ok.functions.length > 0;
    const effectiveMode: Mode = codeAvailable ? mode : 'overview';
    const unavailable = analysisError ?? (analysis && !analysis.ok ? analysis.reason : ok && !ok.functions.length ? 'No functions were found in this file.' : null);

    return (
        <div ref={rootRef} className={cn('flex h-full min-w-0 flex-col bg-panel outline-none', ASM_THEME)} tabIndex={-1} onKeyDown={onKeyDown}>
            <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border/60 px-1.5 text-[12px] [scrollbar-width:none]">
                <ToolButton label="Toggle function list" active={showList && codeAvailable} disabled={!codeAvailable} onClick={() => setListPref(!showList)}>
                    <PanelLeft />
                </ToolButton>
                <ToolButton label="Back (Esc)" disabled={!history.back.length} onClick={goBack}>
                    <ArrowLeft />
                </ToolButton>
                <ToolButton label="Forward (Alt+Right)" disabled={!history.fwd.length} onClick={goForward}>
                    <ArrowRight />
                </ToolButton>
                <div className="mx-1 flex items-center rounded-md bg-muted/60 p-0.5">
                    {(['graph', 'listing', 'overview'] as Mode[]).map((m) => (
                        <button
                            key={m}
                            disabled={m !== 'overview' && !codeAvailable}
                            onClick={() => setMode(m)}
                            className={cn(
                                'h-5 rounded-[4px] px-2 text-[11.5px] capitalize transition-colors duration-150 ease-soft disabled:opacity-40',
                                effectiveMode === m ? 'bg-accent text-foreground shadow-[0_0_0_1px_var(--border)]' : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {m}
                        </button>
                    ))}
                </div>
                {codeAvailable && effectiveMode !== 'overview' && currentFn && (
                    <div className="ml-1 flex min-w-0 items-baseline gap-2 truncate">
                        <span className="truncate font-mono text-[12px]" style={{ color: 'var(--asm-name)' }} title={currentFn.name}>
                            {currentFn.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{hexAddr(currentFn.address)}</span>
                        {okGraph && (
                            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                                {okGraph.blocks.length} blocks{okGraph.truncated ? ' (truncated)' : ''}
                            </span>
                        )}
                    </div>
                )}
                <div className="flex-1" />
                {effectiveMode === 'graph' && okGraph && (
                    <>
                        <ToolButton label="Zoom out" onClick={() => graphRef.current?.zoomBy(1 / 1.25)}>
                            <Minus />
                        </ToolButton>
                        <button className="h-6 w-11 rounded-md text-[11px] text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground" onClick={() => graphRef.current?.actualSize()} title="Actual size">
                            {Math.round(zoom * 100)}%
                        </button>
                        <ToolButton label="Zoom in" onClick={() => graphRef.current?.zoomBy(1.25)}>
                            <Plus />
                        </ToolButton>
                        <ToolButton label="Fit to view" onClick={() => graphRef.current?.fit()}>
                            <Maximize />
                        </ToolButton>
                    </>
                )}
                {codeAvailable && effectiveMode !== 'overview' && (
                    <ToolButton label="Show addresses" active={showAddr} onClick={() => setShowAddr((s) => !s)}>
                        <Hash />
                    </ToolButton>
                )}
            </div>
            <div className="flex min-h-0 flex-1">
                {codeAvailable && showList && effectiveMode !== 'overview' && <FunctionList functions={ok!.functions} current={current} truncated={ok!.truncated} onPick={(f) => navigate(f.address)} />}
                <div className="relative min-w-0 flex-1">
                    {effectiveMode === 'overview' && (
                        <div className="flex h-full flex-col">
                            {unavailable && <div className="shrink-0 border-b border-border/60 px-3 py-1.5 text-[11.5px] text-muted-foreground">{unavailable}</div>}
                            {!analysis && !analysisError && visible && <div className="shrink-0 border-b border-border/60 px-3 py-1.5 text-[11.5px] text-muted-foreground">Analysing…</div>}
                            <div className="min-h-0 flex-1">
                                <OverviewView bytes={bytes} fileSize={fileSize} sections={sections} cursor={cursor?.offset ?? null} active={visible} onPick={(o) => onSelectRange(o, 1)} />
                            </div>
                        </div>
                    )}
                    {effectiveMode !== 'overview' && !analysis && !analysisError && <Spinner label="Analysing…" />}
                    {effectiveMode !== 'overview' && codeAvailable && !okGraph && graph && !graph.ok && graph.address === current && <div className="flex h-full items-center justify-center p-6 text-center text-[12px] text-muted-foreground">{graph.reason}</div>}
                    {effectiveMode !== 'overview' && codeAvailable && !graph && <Spinner label="Disassembling…" />}
                    {effectiveMode === 'graph' && okGraph && (
                        <GraphView ref={graphRef} graph={okGraph} charW={charW} showAddress={showAddr} selected={selected} focus={focus} active={visible} onSelect={onSelect} onActivate={onActivate} onZoom={setZoom} />
                    )}
                    {effectiveMode === 'listing' && okGraph && <ListingView graph={okGraph} selected={selected} focus={focus} onSelect={onSelect} onActivate={onActivate} />}
                </div>
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ function list

const FN_ROW = 22;

function FunctionList({ functions, current, truncated, onPick }: { functions: DisasmFunction[]; current: number | null; truncated: boolean; onPick(f: DisasmFunction): void }) {
    const [query, setQuery] = useState('');
    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return functions;
        const isHex = /^(0x)?[0-9a-f]+$/.test(q);
        const h = q.replace(/^0x/, '');
        return functions.filter((f) => f.name.toLowerCase().includes(q) || (isHex && hexAddr(f.address).includes(h)));
    }, [functions, query]);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [top, setTop] = useState(0);
    const [h, setH] = useState(400);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setH(el.clientHeight));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // Keep the current function in view when it changes from elsewhere.
    useEffect(() => {
        const el = scrollRef.current;
        if (!el || current == null) return;
        const i = filtered.findIndex((f) => f.address === current);
        if (i < 0) return;
        const y = i * FN_ROW;
        if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - FN_ROW) el.scrollTo({ top: Math.max(0, y - el.clientHeight / 3), behavior: 'smooth' });
    }, [current, filtered]);
    const first = Math.max(0, Math.floor(top / FN_ROW) - 10);
    const last = Math.min(filtered.length, Math.ceil((top + h) / FN_ROW) + 10);
    const digits = Math.max(4, hexAddr(functions[functions.length - 1]?.address ?? 0).length);

    return (
        <div className="flex w-52 shrink-0 animate-fade-in flex-col border-r border-border/60 bg-panel">
            <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-border/60 px-2">
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${functions.length}${truncated ? '+' : ''} functions`} className="h-full min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground/70" />
            </div>
            <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
                <div className="relative" style={{ height: filtered.length * FN_ROW }}>
                    {filtered.slice(first, last).map((f, i) => (
                        <button
                            key={f.address}
                            onClick={() => onPick(f)}
                            title={`${f.name}\n0x${hexAddr(f.address)}${f.size ? ` · ${f.size} bytes` : ''} · ${f.source}`}
                            className={cn('absolute right-0 left-0 flex items-center gap-2 px-2 text-left font-mono text-[11.5px] transition-colors duration-150 ease-soft', f.address === current ? 'bg-accent text-foreground' : 'text-foreground/85 hover:bg-accent/50')}
                            style={{ top: (first + i) * FN_ROW, height: FN_ROW }}
                        >
                            <span className="min-w-0 flex-1 truncate">{f.name}</span>
                            <span className="shrink-0 text-[10.5px] text-muted-foreground/80">{hexAddr(f.address).padStart(digits, '0')}</span>
                        </button>
                    ))}
                    {!filtered.length && <div className="px-3 py-2 text-[12px] text-muted-foreground">No matches</div>}
                </div>
            </div>
        </div>
    );
}
