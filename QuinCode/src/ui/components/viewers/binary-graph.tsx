/**
 * Middle pane of the binary viewer: function list + Graph (CFG) / Listing / Pseudocode /
 * Overview / Info. Disassembly, decompilation and dumps run in the main process (`api.disasm`);
 * this pane renders them, links the selection with the hex view in both directions, keeps a
 * back/forward history, and handles the IDA-style keys (G go to, X xrefs, N rename, ; comment).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, Hash, Maximize, MessageSquareText, Minus, Navigation, PanelLeft, PenLine, Plus, Search, Waypoints } from 'lucide-react';
import { api, type DisasmAnalysis, type DisasmAnnotations, type DisasmFunction, type DisasmFunctionGraph, type DisasmInstruction, type DisasmPseudocode, type DisasmSection, type DisasmXref, type PseudoLine } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import { ASM_THEME, findInstruction, functionAt, hexAddr, monoCharWidth, offsetToVa } from './binary-disasm';
import { GraphView, type GraphViewHandle } from './binary-graph-view';
import { InfoView, type InfoActions, type InfoTab } from './binary-info';
import { ListingView, listingText } from './binary-listing';
import { OverviewView } from './binary-overview';
import { PromptBar, XrefPanel } from './binary-overlays';
import { PseudoView, pseudoText } from './binary-pseudo';
import { errorMessage, Spinner, ToolButton } from './shared';
import { reportPresence } from '@/ui/lib/discord-presence';

export interface HexCursor {
    offset: number;
    seq: number;
    source: 'hex' | 'pane';
}

type Mode = 'graph' | 'listing' | 'pseudo' | 'overview' | 'info';
type CodeMode = 'graph' | 'listing' | 'pseudo';
type OkAnalysis = Extract<DisasmAnalysis, { ok: true }>;
type OkGraph = Extract<DisasmFunctionGraph, { ok: true }>;
type Overlay =
    | { kind: 'goto' }
    | { kind: 'rename'; address: number; current: string }
    | { kind: 'comment'; address: number; current: string }
    | { kind: 'xrefs'; address: number; title: string; list: DisasmXref[] | null };

const PREFERRED = ['main', 'wmain', 'WinMain', 'wWinMain', 'DllMain', '_main'];
const MODES: { id: Mode; label: string; key?: string }[] = [
    { id: 'graph', label: 'Graph', key: 'Space toggles Graph / Listing' },
    { id: 'listing', label: 'Listing' },
    { id: 'pseudo', label: 'Pseudocode', key: 'Tab toggles Pseudocode' },
    { id: 'overview', label: 'Overview' },
    { id: 'info', label: 'Info' },
];
const isCode = (m: Mode): m is CodeMode => m === 'graph' || m === 'listing' || m === 'pseudo';

function vaToOffset(sections: DisasmSection[], va: number): number {
    for (const s of sections) if (va >= s.address && va < s.address + Math.max(s.size, s.rawSize)) return va - s.address < s.rawSize ? s.offset + (va - s.address) : -1;
    return -1;
}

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
    const [mode, setModeState] = useState<Mode>('graph');
    const lastCode = useRef<CodeMode>('graph');
    const setMode = useCallback((m: Mode) => {
        if (isCode(m)) lastCode.current = m;
        setModeState(m);
    }, []);
    const [infoTab, setInfoTab] = useState<InfoTab>('headers');
    const [current, setCurrent] = useState<number | null>(null);
    const [history, setHistory] = useState<{ back: number[]; fwd: number[] }>({ back: [], fwd: [] });
    const [graph, setGraph] = useState<DisasmFunctionGraph | null>(null);
    const [pseudo, setPseudo] = useState<DisasmPseudocode | null>(null);
    const [selected, setSelected] = useState<number | null>(null);
    const [highlight, setHighlight] = useState<Set<number> | null>(null);
    const [activeLine, setActiveLine] = useState<number | null>(null);
    const [focus, setFocus] = useState<{ address: number; seq: number } | null>(null);
    const [notes, setNotes] = useState<DisasmAnnotations>({ names: {}, comments: {} });
    const [overlay, setOverlay] = useState<Overlay | null>(null);
    /** Bumped after a rename: cached graphs / pseudocode carry the old names. */
    const [version, setVersion] = useState(0);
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
    const pseudoCache = useRef(new Map<number, DisasmPseudocode>());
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
        setPseudo(null);
        setCurrent(null);
        setHistory({ back: [], fwd: [] });
        setOverlay(null);
        graphCache.current.clear();
        pseudoCache.current.clear();
        api.disasm
            .analyze(path)
            .then((a) => {
                if (!alive) return;
                setAnalysis(a);
                if (!a.ok || !a.functions.length) return setMode(!a.ok && a.format ? 'info' : 'overview');
                const byName = new Map(a.functions.map((f) => [f.name, f]));
                const pick = PREFERRED.map((n) => byName.get(n)).find(Boolean) ?? (a.entry != null ? a.functions.find((f) => f.address === a.entry) : undefined) ?? a.functions[0];
                setCurrent(pick.address);
                api.disasm
                    .annotations(path)
                    .then((n) => alive && setNotes(n))
                    .catch(() => undefined);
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
    }, [path, reload, visible, setMode]);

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
    }, [path, current, version]);

    // ---- pseudocode (only when its tab is shown)
    useEffect(() => {
        if (current == null || mode !== 'pseudo') return;
        const hit = pseudoCache.current.get(current);
        if (hit) return setPseudo(hit);
        let alive = true;
        setPseudo(null);
        api.disasm
            .pseudocode(path, current)
            .then((p) => {
                pseudoCache.current.set(current, p);
                if (alive) setPseudo(p);
            })
            .catch((err) => alive && setPseudo({ ok: false, address: current, reason: errorMessage(err) }));
        return () => {
            alive = false;
        };
    }, [path, current, mode, version]);

    const rawGraph = graph?.ok && graph.address === current ? graph : null;
    // User comments shown next to the instruction (in front of any automatic comment).
    const okGraph: OkGraph | null = useMemo(() => {
        if (!rawGraph || !Object.keys(notes.comments).length) return rawGraph;
        return {
            ...rawGraph,
            blocks: rawGraph.blocks.map((b) => ({
                ...b,
                instructions: b.instructions.map((ins) => {
                    const c = notes.comments[ins.address];
                    return c ? { ...ins, comment: ins.comment ? `${c} | ${ins.comment}` : c } : ins;
                }),
            })),
        };
    }, [rawGraph, notes.comments]);
    const okPseudo = pseudo?.ok && pseudo.address === current ? pseudo : null;

    const requestFocus = useCallback((address: number) => {
        focusSeq.current++;
        setFocus({ address, seq: focusSeq.current });
    }, []);

    const navigate = useCallback(
        (address: number, opts: { select?: number; push?: boolean } = {}) => {
            if (current != null && current !== address && opts.push !== false) setHistory((h) => ({ back: [...h.back.slice(-63), current], fwd: [] }));
            setCurrent(address);
            setSelected(opts.select ?? null);
            setHighlight(null);
            setActiveLine(null);
            if (opts.select != null) requestFocus(opts.select);
        },
        [current, requestFocus],
    );
    const goBack = useCallback(() => {
        if (!history.back.length || current == null) return;
        setCurrent(history.back[history.back.length - 1]);
        setSelected(null);
        setHighlight(null);
        setHistory({ back: history.back.slice(0, -1), fwd: [current, ...history.fwd] });
    }, [history, current]);
    const goForward = useCallback(() => {
        if (!history.fwd.length || current == null) return;
        setCurrent(history.fwd[0]);
        setSelected(null);
        setHighlight(null);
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
                setHighlight(null);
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
    // Once a graph navigated to from elsewhere arrives, select the instruction at the pending offset.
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
            setHighlight(null);
            setActiveLine(null);
            if (ins.offset >= 0) onSelectRange(ins.offset, ins.size);
        },
        [onSelectRange],
    );
    const fnByAddr = useMemo(() => new Map(ok?.functions.map((f) => [f.address, f]) ?? []), [ok]);
    const fnByName = useMemo(() => {
        const m = new Map<string, DisasmFunction>();
        for (const f of ok?.functions ?? []) if (!m.has(f.name)) m.set(f.name, f);
        return m;
    }, [ok]);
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

    /** Opens any address: a function, an instruction inside one, or data (selected in the hex view). */
    const goToAddress = useCallback(
        (va: number): boolean => {
            if (!ok) return false;
            const off = vaToOffset(ok.sections, va);
            const fn = fnByAddr.get(va) ?? functionAt(ok.functions, ok.sections, va);
            if (fn) {
                if (!isCode(mode)) setMode(lastCode.current);
                if (fn.address === va) navigate(va);
                else if (fn.address === current) {
                    setSelected(va);
                    requestFocus(va);
                } else {
                    pendingSelect.current = off >= 0 ? off : null;
                    navigate(fn.address, { select: va });
                }
                if (off >= 0) onSelectRange(off, 1);
                return true;
            }
            if (off >= 0) {
                onSelectRange(off, 1);
                return true;
            }
            return false;
        },
        [ok, fnByAddr, mode, setMode, navigate, current, requestFocus, onSelectRange],
    );

    // ---- pseudocode <-> instructions
    const insByAddr = useMemo(() => {
        const m = new Map<number, DisasmInstruction>();
        for (const b of okGraph?.blocks ?? []) for (const ins of b.instructions) m.set(ins.address, ins);
        return m;
    }, [okGraph]);
    const onPickLine = useCallback(
        (i: number, line: PseudoLine) => {
            const set = new Set(line.addrs);
            setActiveLine(i);
            setHighlight(set);
            setSelected(line.addrs[0]);
            const ins = line.addrs.map((a) => insByAddr.get(a)).filter((x): x is DisasmInstruction => !!x && x.offset >= 0);
            if (!ins.length) return;
            const lo = Math.min(...ins.map((x) => x.offset));
            const hi = Math.max(...ins.map((x) => x.offset + x.size));
            if (hi - lo <= 256) onSelectRange(lo, hi - lo);
            else onSelectRange(ins[0].offset, ins[0].size);
        },
        [insByAddr, onSelectRange],
    );
    const onActivateLine = useCallback(
        (_i: number, line: PseudoLine) => {
            // Double-click: open the first function named on the line.
            for (const m of line.text.matchAll(/[A-Za-z_$?@][\w$?@:<>~.]*/g)) {
                const f = fnByName.get(m[0]) ?? (/^sub_[0-9a-f]+$/.test(m[0]) ? fnByAddr.get(parseInt(m[0].slice(4), 16)) : undefined);
                if (f && f.address !== current) return navigate(f.address);
            }
        },
        [fnByName, fnByAddr, current, navigate],
    );

    // ---- annotations / navigation commands
    const selectedIns = selected != null ? insByAddr.get(selected) : undefined;
    const nameAt = useCallback((a: number) => fnByAddr.get(a)?.name ?? `sub_${hexAddr(a)}`, [fnByAddr]);
    const refreshNames = useCallback(async () => {
        graphCache.current.clear();
        pseudoCache.current.clear();
        const a = await api.disasm.analyze(path);
        setAnalysis(a);
        setVersion((v) => v + 1);
    }, [path]);
    const openXrefs = useCallback(
        (address: number, title: string) => {
            setOverlay({ kind: 'xrefs', address, title, list: null });
            api.disasm
                .xrefs(path, address)
                .then((list) => setOverlay((o) => (o?.kind === 'xrefs' && o.address === address ? { ...o, list } : o)))
                .catch(() => setOverlay((o) => (o?.kind === 'xrefs' && o.address === address ? { ...o, list: [] } : o)));
        },
        [path],
    );
    const command = useCallback(
        (cmd: 'goto' | 'xrefs' | 'rename' | 'comment') => {
            if (!ok) return;
            const target = selectedIns?.target != null && (fnByAddr.has(selectedIns.target) || selectedIns.kind === 'call') ? selectedIns.target : current;
            if (cmd === 'goto') setOverlay({ kind: 'goto' });
            else if (cmd === 'xrefs' && target != null) openXrefs(target, nameAt(target));
            else if (cmd === 'rename' && target != null) setOverlay({ kind: 'rename', address: target, current: nameAt(target) });
            else if (cmd === 'comment') {
                const at = selected ?? current;
                if (at != null) setOverlay({ kind: 'comment', address: at, current: notes.comments[at] ?? '' });
            }
        },
        [ok, selectedIns, fnByAddr, current, selected, notes, openXrefs, nameAt],
    );
    const submitGoto = (text: string): string | null => {
        const t = text.trim();
        if (!t || !ok) return 'Type an address or a name.';
        const byName = fnByName.get(t) ?? ok.functions.find((f) => f.name.toLowerCase() === t.toLowerCase());
        if (byName) {
            goToAddress(byName.address);
            setOverlay(null);
            return null;
        }
        const h = t.replace(/^0x/i, '').replace(/^sub_|^loc_/i, '');
        if (/^[0-9a-f]+$/i.test(h)) {
            if (goToAddress(parseInt(h, 16))) {
                setOverlay(null);
                return null;
            }
            return `0x${h} is not inside this file's sections.`;
        }
        const partial = ok.functions.filter((f) => f.name.toLowerCase().includes(t.toLowerCase()));
        if (partial.length === 1) {
            goToAddress(partial[0].address);
            setOverlay(null);
            return null;
        }
        return partial.length ? `${partial.length} functions match; be more specific.` : 'No function with that name.';
    };
    const submitRename = async (address: number, text: string) => {
        const n = await api.disasm.annotate(path, { address, name: text.trim() || null });
        setNotes(n);
        setOverlay(null);
        await refreshNames();
    };
    const submitComment = async (address: number, text: string) => {
        const n = await api.disasm.annotate(path, { address, comment: text.trim() || null });
        setNotes(n);
        pseudoCache.current.delete(current ?? -1);
        setOverlay(null);
        if (mode === 'pseudo') setVersion((v) => v + 1);
    };

    const exportCurrent = async () => {
        const name = (currentFn?.name ?? 'function').replace(/[^\w.-]+/g, '_').slice(0, 80);
        const asPseudo = mode === 'pseudo' && okPseudo;
        const text = asPseudo ? pseudoText(okPseudo) : okGraph ? listingText(okGraph) : null;
        if (!text) return;
        const target = await api.dialog.saveAs({ defaultPath: `${name}.${asPseudo ? 'c' : 'asm'}`, filters: [asPseudo ? { name: 'C source', extensions: ['c'] } : { name: 'Assembly listing', extensions: ['asm', 'txt'] }] });
        if (target) await api.fs.writeText(target, text);
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.ctrlKey || e.metaKey) return;
        const key = e.key;
        if (overlay && key === 'Escape') {
            e.preventDefault();
            setOverlay(null);
        } else if ((e.altKey && key === 'ArrowLeft') || key === 'Escape') {
            e.preventDefault();
            goBack();
        } else if (e.altKey && key === 'ArrowRight') {
            e.preventDefault();
            goForward();
        } else if (key === ' ' && codeAvailable) {
            e.preventDefault();
            setMode(mode === 'graph' ? 'listing' : 'graph');
        } else if (key === 'Tab' && codeAvailable && !e.shiftKey) {
            e.preventDefault();
            setMode(mode === 'pseudo' ? (lastCodeNonPseudo.current ?? 'graph') : 'pseudo');
        } else if (!e.altKey && codeAvailable && (key === 'g' || key === 'G')) {
            e.preventDefault();
            command('goto');
        } else if (!e.altKey && codeAvailable && (key === 'x' || key === 'X')) {
            e.preventDefault();
            command('xrefs');
        } else if (!e.altKey && codeAvailable && (key === 'n' || key === 'N')) {
            e.preventDefault();
            command('rename');
        } else if (!e.altKey && codeAvailable && key === ';') {
            e.preventDefault();
            command('comment');
        }
    };
    const lastCodeNonPseudo = useRef<CodeMode>('graph');
    useEffect(() => {
        if (mode === 'graph' || mode === 'listing') lastCodeNonPseudo.current = mode;
    }, [mode]);

    const infoActions: InfoActions = useMemo(
        () => ({
            selectRange: (o, n) => onSelectRange(o, n),
            selectVa: (va, n) => {
                const off = ok ? vaToOffset(ok.sections, va) : -1;
                if (off >= 0) onSelectRange(off, n);
            },
            goTo: (va) => {
                goToAddress(va);
            },
            xrefs: openXrefs,
            isFunction: (va) => fnByAddr.has(va),
        }),
        [ok, onSelectRange, goToAddress, openXrefs, fnByAddr],
    );

    const sections = useMemo(() => ok?.sections ?? (analysis && !analysis.ok ? (analysis.sections ?? []) : []), [ok, analysis]);
    const currentFn = current != null ? fnByAddr.get(current) : undefined;

    // Discord presence: "Pseudocode · DriverEntry".
    const fnLabel = currentFn ? (notes.names[String(currentFn.address)] ?? currentFn.name) : null;
    useEffect(() => {
        if (!visible) return;
        const view = { graph: 'Control-flow graph', listing: 'Disassembly', pseudo: 'Pseudocode', overview: 'Overview', info: 'Headers & imports' }[mode];
        reportPresence(path, isCode(mode) && fnLabel ? `${view} · ${fnLabel}` : view);
    }, [path, mode, fnLabel, visible]);
    useEffect(() => () => reportPresence(path, null), [path]);
    const codeAvailable = !!ok && ok.functions.length > 0;
    const infoAvailable = !!analysis && (analysis.ok || !!analysis.format);
    const effectiveMode: Mode = isCode(mode) && !codeAvailable ? 'overview' : mode === 'info' && !infoAvailable ? 'overview' : mode;
    const unavailable = analysisError ?? (analysis && !analysis.ok ? analysis.reason : ok && !ok.functions.length ? 'No functions were found in this file.' : null);
    const modeEnabled = (m: Mode) => (isCode(m) ? codeAvailable : m === 'info' ? infoAvailable : true);

    return (
        <div ref={rootRef} className={cn('relative flex h-full min-w-0 flex-col bg-panel outline-none [font-variant-ligatures:none]', ASM_THEME)} tabIndex={-1} onKeyDown={onKeyDown}>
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
                <div className="mx-1 flex shrink-0 items-center rounded-md bg-muted/60 p-0.5">
                    {MODES.map((m) => (
                        <button
                            key={m.id}
                            disabled={!modeEnabled(m.id)}
                            onClick={() => setMode(m.id)}
                            title={m.key}
                            className={cn(
                                'h-5 rounded-[4px] px-2 text-[11.5px] whitespace-nowrap transition-colors duration-150 ease-soft disabled:opacity-40',
                                effectiveMode === m.id ? 'bg-accent text-foreground shadow-[0_0_0_1px_var(--border)]' : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
                {codeAvailable && isCode(effectiveMode) && currentFn && (
                    <div className="ml-1 flex min-w-0 items-baseline gap-2 truncate">
                        <span className="truncate font-mono text-[12px]" style={{ color: 'var(--asm-name)' }} title={currentFn.name}>
                            {currentFn.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{hexAddr(currentFn.address)}</span>
                        {okGraph && effectiveMode !== 'pseudo' && (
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
                        <button className="h-6 w-11 shrink-0 rounded-md text-[11px] text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground" onClick={() => graphRef.current?.actualSize()} title="Actual size">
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
                {codeAvailable && isCode(effectiveMode) && (
                    <>
                        {effectiveMode !== 'pseudo' && (
                            <ToolButton label="Show addresses" active={showAddr} onClick={() => setShowAddr((s) => !s)}>
                                <Hash />
                            </ToolButton>
                        )}
                        <ToolButton label="Go to address or name (G)" onClick={() => command('goto')}>
                            <Navigation />
                        </ToolButton>
                        <ToolButton label="Cross references (X)" onClick={() => command('xrefs')}>
                            <Waypoints />
                        </ToolButton>
                        <ToolButton label="Rename (N)" onClick={() => command('rename')}>
                            <PenLine />
                        </ToolButton>
                        <ToolButton label="Comment (;)" onClick={() => command('comment')}>
                            <MessageSquareText />
                        </ToolButton>
                        <ToolButton label={effectiveMode === 'pseudo' ? 'Export pseudocode' : 'Export listing'} disabled={effectiveMode === 'pseudo' ? !okPseudo : !okGraph} onClick={() => void exportCurrent()}>
                            <Download />
                        </ToolButton>
                    </>
                )}
            </div>
            <div className="flex min-h-0 flex-1">
                {codeAvailable && showList && isCode(effectiveMode) && <FunctionList functions={ok!.functions} current={current} truncated={ok!.truncated} onPick={(f) => navigate(f.address)} />}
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
                    {effectiveMode === 'info' && (
                        <div className="flex h-full flex-col">
                            {unavailable && <div className="shrink-0 border-b border-border/60 px-3 py-1.5 text-[11.5px] text-muted-foreground">{unavailable}</div>}
                            <div className="min-h-0 flex-1">
                                <InfoView path={path} reload={reload + version * 1000} active={visible} tab={infoTab} onTab={setInfoTab} actions={infoActions} />
                            </div>
                        </div>
                    )}
                    {isCode(effectiveMode) && !analysis && !analysisError && <Spinner label="Analysing…" />}
                    {isCode(effectiveMode) && codeAvailable && !okGraph && graph && !graph.ok && graph.address === current && effectiveMode !== 'pseudo' && <div className="flex h-full items-center justify-center p-6 text-center text-[12px] text-muted-foreground">{graph.reason}</div>}
                    {(effectiveMode === 'graph' || effectiveMode === 'listing') && codeAvailable && !graph && <Spinner label="Disassembling…" />}
                    {effectiveMode === 'graph' && okGraph && (
                        <GraphView ref={graphRef} graph={okGraph} charW={charW} showAddress={showAddr} selected={selected} highlight={highlight} focus={focus} active={visible} onSelect={onSelect} onActivate={onActivate} onZoom={setZoom} />
                    )}
                    {effectiveMode === 'listing' && okGraph && <ListingView graph={okGraph} selected={selected} highlight={highlight} focus={focus} onSelect={onSelect} onActivate={onActivate} />}
                    {effectiveMode === 'pseudo' && codeAvailable && (
                        <>
                            {!pseudo && <Spinner label="Decompiling…" />}
                            {pseudo && !pseudo.ok && pseudo.address === current && <div className="flex h-full items-center justify-center p-6 text-center text-[12px] text-muted-foreground">{pseudo.reason}</div>}
                            {okPseudo && <PseudoView result={okPseudo} selected={selected} activeLine={activeLine} onPickLine={onPickLine} onActivateLine={onActivateLine} />}
                        </>
                    )}
                </div>
            </div>
            {overlay?.kind === 'goto' && <PromptBar title="Go to address or name" placeholder="0x140001000, main, sub_1400…" hint="Functions, instructions and data addresses · Enter to go · Esc to cancel" onSubmit={submitGoto} onCancel={() => setOverlay(null)} />}
            {overlay?.kind === 'rename' && <PromptBar title={`Rename ${overlay.current} (0x${hexAddr(overlay.address)})`} initial={overlay.current} hint="Leave empty to restore the original name · saved with this file's annotations" onSubmit={(v) => submitRename(overlay.address, v)} onCancel={() => setOverlay(null)} />}
            {overlay?.kind === 'comment' && <PromptBar title={`Comment at 0x${hexAddr(overlay.address)}`} initial={overlay.current} placeholder="Note for this instruction" hint="Leave empty to remove · saved with this file's annotations" onSubmit={(v) => submitComment(overlay.address, v)} onCancel={() => setOverlay(null)} />}
            {overlay?.kind === 'xrefs' && (
                <XrefPanel
                    title={overlay.title}
                    xrefs={overlay.list}
                    onClose={() => setOverlay(null)}
                    onPick={(x) => {
                        setOverlay(null);
                        if (x.func != null) {
                            if (!isCode(mode)) setMode(lastCode.current);
                            if (x.func === current) {
                                setSelected(x.from);
                                setHighlight(null);
                                requestFocus(x.from);
                            } else navigate(x.func, { select: x.from });
                            const off = ok ? vaToOffset(ok.sections, x.from) : -1;
                            if (off >= 0) onSelectRange(off, 1);
                        } else goToAddress(x.from);
                    }}
                />
            )}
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
