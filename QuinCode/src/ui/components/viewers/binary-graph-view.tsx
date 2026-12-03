/**
 * Control-flow graph canvas: basic blocks as boxes of instructions, orthogonal edges
 * (green = taken, red = fall-through of a conditional, blue = unconditional).
 * Pan by dragging, scroll to move, ctrl/cmd + wheel or pinch to zoom; viewport moves are eased.
 * Only blocks inside the viewport are rendered; far zoom levels draw text-less skeletons.
 */
import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import type { DisasmBlock, DisasmFunctionGraph, DisasmInstruction } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import { BLOCK, blockSize, EDGE_COLOR, hexAddr, mnemonicColor, TOKEN_COLOR, tokenize } from './binary-disasm';
import type { GraphLayout, LayoutEdge, LayoutNode, Point } from './binary-graph-layout';
import { runLayout } from './binary-graph-jobs';

type OkGraph = Extract<DisasmFunctionGraph, { ok: true }>;

export interface GraphViewHandle {
    fit(): void;
    zoomBy(factor: number): void;
    actualSize(): void;
}

interface View {
    x: number;
    y: number;
    k: number;
}

const MIN_K = 0.02;
const MAX_K = 2.5;
const SKELETON_K = 0.45;

const easeSmooth = (t: number) => 1 - Math.pow(1 - t, 4);

export function GraphView({
    graph,
    charW,
    showAddress,
    selected,
    highlight,
    focus,
    active,
    onSelect,
    onActivate,
    onZoom,
    ref,
}: {
    graph: OkGraph;
    charW: number;
    showAddress: boolean;
    /** Address of the selected instruction. */
    selected: number | null;
    /** Secondary highlight (e.g. the instructions of a pseudocode line). */
    highlight?: Set<number> | null;
    /** Centre this address (eased) whenever `seq` changes. */
    focus: { address: number; seq: number } | null;
    active: boolean;
    onSelect(ins: DisasmInstruction): void;
    /** Double-click on an instruction with a target. */
    onActivate(ins: DisasmInstruction): void;
    onZoom?(k: number): void;
    ref?: Ref<GraphViewHandle>;
}) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [laid, setLaid] = useState<{ graph: OkGraph; layout: GraphLayout } | null>(null);
    const layout = laid?.graph === graph ? laid.layout : null;
    const [layoutError, setLayoutError] = useState<string | null>(null);
    const viewRef = useRef<View>({ x: 0, y: 0, k: 1 });
    const [view, setViewState] = useState<View>(viewRef.current);
    const anim = useRef<number | null>(null);
    const sizeRef = useRef(size);
    sizeRef.current = size;
    const placedFor = useRef<OkGraph | null>(null);

    const addressDigits = useMemo(() => Math.max(4, ...graph.blocks.map((b) => hexAddr(b.end).length)), [graph]);
    const labelOf = useCallback((b: DisasmBlock) => (b.start === graph.address ? graph.name : `loc_${hexAddr(b.start)}`), [graph]);

    // ---- layout (memoised per graph + text metrics, computed off-thread for big graphs)
    useEffect(() => {
        let alive = true;
        setLayoutError(null);
        const opts = { showAddress, addressDigits };
        const nodes = graph.blocks.map((b) => ({ id: b.start, ...blockSize(b, labelOf(b), opts, charW) }));
        runLayout(nodes, graph.edges, graph.address)
            .then((l) => alive && setLaid({ graph, layout: l }))
            .catch((err) => alive && setLayoutError(String(err)));
        return () => {
            alive = false;
        };
    }, [graph, charW, showAddress, addressDigits, labelOf]);

    useLayoutEffect(() => {
        const el = hostRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        setSize({ w: el.clientWidth, h: el.clientHeight });
        return () => ro.disconnect();
    }, []);

    // ---- viewport
    const setView = useCallback(
        (v: View) => {
            viewRef.current = v;
            setViewState(v);
            onZoom?.(v.k);
        },
        [onZoom],
    );
    const stopAnim = () => {
        if (anim.current != null) cancelAnimationFrame(anim.current);
        anim.current = null;
    };
    const animateTo = useCallback(
        (to: View, ms = 300) => {
            stopAnim();
            const from = viewRef.current;
            if (ms <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return setView(to);
            const t0 = performance.now();
            const step = (now: number) => {
                const t = Math.min(1, (now - t0) / ms);
                const e = easeSmooth(t);
                // Zoom interpolates geometrically and the graph point under the viewport centre
                // linearly, so the motion stays anchored on the content.
                const k = from.k * Math.pow(to.k / from.k, e);
                const cx = sizeRef.current.w / 2;
                const cy = sizeRef.current.h / 2;
                const gx0 = (cx - from.x) / from.k;
                const gy0 = (cy - from.y) / from.k;
                const gx1 = (cx - to.x) / to.k;
                const gy1 = (cy - to.y) / to.k;
                setView(t >= 1 ? to : { k, x: cx - (gx0 + (gx1 - gx0) * e) * k, y: cy - (gy0 + (gy1 - gy0) * e) * k });
                anim.current = t < 1 ? requestAnimationFrame(step) : null;
            };
            anim.current = requestAnimationFrame(step);
        },
        [setView],
    );
    useEffect(() => stopAnim, []);

    const fitView = useCallback((): View | null => {
        if (!layout || !size.w || !size.h) return null;
        const k = Math.min(1, Math.max(MIN_K, Math.min((size.w - 32) / layout.width, (size.h - 32) / layout.height)));
        return { k, x: (size.w - layout.width * k) / 2, y: Math.max(16, (size.h - layout.height * k) / 2) };
    }, [layout, size]);

    const nodeById = useMemo(() => new Map(layout?.nodes.map((n) => [n.id, n]) ?? []), [layout]);

    /** View that centres node `n` (top part for tall nodes) at zoom k. */
    const viewFor = useCallback(
        (n: LayoutNode, k: number, lineY?: number): View => {
            const cy = lineY != null ? n.y + lineY : n.y + Math.min(n.height, size.h / k) / 2;
            return { k, x: size.w / 2 - (n.x + n.width / 2) * k, y: size.h / 2 - cy * k };
        },
        [size],
    );

    // Initial placement for a new graph: fit small graphs, otherwise entry block at the top.
    useEffect(() => {
        if (!layout || !size.w || placedFor.current === graph) return;
        placedFor.current = graph;
        const fit = fitView();
        const entry = nodeById.get(graph.address);
        if (!fit || !entry) return;
        if (fit.k >= 0.75) setView(fit);
        else setView({ k: 1, x: size.w / 2 - (entry.x + entry.width / 2), y: 24 - entry.y });
    }, [layout, size, graph, fitView, nodeById, setView]);

    // External focus requests (navigation, hex selection).
    const lastFocus = useRef<number>(-1);
    useEffect(() => {
        if (!focus || !layout || !size.w || placedFor.current !== graph || focus.seq === lastFocus.current) return;
        lastFocus.current = focus.seq;
        const block = graph.blocks.find((b) => focus.address >= b.start && focus.address < b.end);
        const n = block && nodeById.get(block.start);
        if (!n || !block) return;
        const v = viewRef.current;
        const line = block.instructions.findIndex((i) => i.address === focus.address);
        const ly = BLOCK.padY + (line + 1.5) * BLOCK.lineH;
        const sx = (n.x + n.width / 2) * v.k + v.x;
        const sy = (n.y + ly) * v.k + v.y;
        const inside = sx > 40 && sx < size.w - 40 && sy > 40 && sy < size.h - 40;
        if (inside && v.k >= 0.6) return;
        animateTo(viewFor(n, Math.max(v.k, v.k < 0.6 ? 1 : v.k), ly));
    }, [focus, layout, size, graph, nodeById, animateTo, viewFor]);

    useImperativeHandle(
        ref,
        () => ({
            fit: () => {
                const f = fitView();
                if (f) animateTo(f);
            },
            zoomBy: (factor) => {
                const v = viewRef.current;
                const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
                const cx = size.w / 2;
                const cy = size.h / 2;
                animateTo({ k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k }, 200);
            },
            actualSize: () => {
                const v = viewRef.current;
                const cx = size.w / 2;
                const cy = size.h / 2;
                animateTo({ k: 1, x: cx - (cx - v.x) / v.k, y: cy - (cy - v.y) / v.k }, 250);
            },
        }),
        [fitView, animateTo, size],
    );

    // ---- input: wheel (pan / zoom), drag to pan, click to select
    useEffect(() => {
        const el = hostRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            stopAnim();
            const v = viewRef.current;
            const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.h : 1;
            if (e.ctrlKey || e.metaKey) {
                const r = el.getBoundingClientRect();
                const mx = e.clientX - r.left;
                const my = e.clientY - r.top;
                const k = Math.min(MAX_K, Math.max(MIN_K, v.k * Math.exp(-e.deltaY * scale * 0.0022)));
                setView({ k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k });
            } else {
                const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * scale;
                const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * scale;
                setView({ ...v, x: v.x - dx, y: v.y - dy });
            }
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [setView, size.h]);

    const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean; id: number } | null>(null);
    const [panning, setPanning] = useState(false);
    const insByAddr = useMemo(() => {
        const m = new Map<number, DisasmInstruction>();
        for (const b of graph.blocks) for (const i of b.instructions) m.set(i.address, i);
        return m;
    }, [graph]);
    const insFromEvent = (e: React.MouseEvent) => {
        const row = (e.target as HTMLElement).closest('[data-addr]') as HTMLElement | null;
        return row ? insByAddr.get(Number(row.dataset.addr)) : undefined;
    };

    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0 && e.button !== 1) return;
        stopAnim();
        drag.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false, id: e.pointerId };
    };
    const onPointerMove = (e: React.PointerEvent) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        if (!d.moved) {
            d.moved = true;
            setPanning(true);
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }
        setView({ ...viewRef.current, x: d.vx + dx, y: d.vy + dy });
    };
    const onPointerUp = (e: React.PointerEvent) => {
        const d = drag.current;
        drag.current = null;
        if (panning) setPanning(false);
        if (!d || d.moved) return;
        const ins = insFromEvent(e);
        if (ins) onSelect(ins);
    };
    const onDoubleClick = (e: React.MouseEvent) => {
        const ins = insFromEvent(e);
        if (!ins) return;
        if (ins.target != null) {
            const block = graph.blocks.find((b) => b.start === ins.target);
            const n = block && nodeById.get(block.start);
            if (n && ins.kind !== 'call') {
                const first = block!.instructions[0];
                onSelect(first);
                animateTo(viewFor(n, Math.max(viewRef.current.k, 0.8), BLOCK.padY + 1.5 * BLOCK.lineH));
                return;
            }
        }
        onActivate(ins);
    };

    // ---- culling
    const { x, y, k } = view;
    const visibleRect = useMemo(() => {
        const pad = 120 / k;
        return { x0: -x / k - pad, y0: -y / k - pad, x1: (size.w - x) / k + pad, y1: (size.h - y) / k + pad };
    }, [x, y, k, size]);
    const visibleNodes = useMemo(() => (layout ? layout.nodes.filter((n) => n.x < visibleRect.x1 && n.x + n.width > visibleRect.x0 && n.y < visibleRect.y1 && n.y + n.height > visibleRect.y0) : []), [layout, visibleRect]);
    const blockById = useMemo(() => new Map(graph.blocks.map((b) => [b.start, b])), [graph]);
    const selectedBlock = useMemo(() => (selected == null ? null : (graph.blocks.find((b) => selected >= b.start && selected < b.end)?.start ?? null)), [graph, selected]);
    const skeleton = k < SKELETON_K || (visibleNodes.length > 160 && k < 0.8);

    if (layoutError) return <div className="flex h-full items-center justify-center text-[12px] text-muted-foreground">Layout failed: {layoutError}</div>;

    return (
        <div
            ref={hostRef}
            className={cn('relative h-full w-full touch-none overflow-hidden bg-panel outline-none select-none', panning ? 'cursor-grabbing' : 'cursor-default')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => {
                drag.current = null;
                setPanning(false);
            }}
            onDoubleClick={onDoubleClick}
        >
            {layout && placedFor.current === graph && (
                <div key={graph.address} className="absolute inset-0 animate-fade-in">
                    <Edges edges={layout.edges} selectedBlock={selectedBlock} rect={visibleRect} view={view} size={size} />
                    {visibleNodes.map((n) => {
                        const b = blockById.get(n.id)!;
                        const sel = selected != null && selected >= b.start && selected < b.end ? selected : null;
                        const hl = highlight && b.instructions.some((ins) => highlight.has(ins.address)) ? highlight : null;
                        return (
                            <div key={n.id} className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${n.x * k + x}px, ${n.y * k + y}px) scale(${k})` }}>
                                <BlockBox node={n} block={b} label={labelOf(b)} entry={b.start === graph.address} selected={sel} highlight={hl} active={selectedBlock === b.start} skeleton={skeleton} scale={skeleton ? Math.round(k * 50) / 50 : 1} showAddress={showAddress} addressDigits={addressDigits} />
                            </div>
                        );
                    })}
                </div>
            )}
            {!layout && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-muted-foreground">Laying out {graph.blocks.length} blocks…</div>}
            {layout && active && <MiniMap layout={layout} view={view} size={size} onMove={(v) => setView(v)} />}
        </div>
    );
}

// ------------------------------------------------------------------ blocks

const BlockBox = memo(function BlockBox({
    node,
    block,
    label,
    entry,
    selected,
    highlight,
    active,
    skeleton,
    scale,
    showAddress,
    addressDigits,
}: {
    node: LayoutNode;
    block: DisasmBlock;
    label: string;
    entry: boolean;
    selected: number | null;
    highlight: Set<number> | null;
    active: boolean;
    skeleton: boolean;
    scale: number;
    showAddress: boolean;
    addressDigits: number;
}) {
    const style = { left: 0, top: 0, width: node.width, height: node.height };
    if (skeleton) {
        // Far zoom: no text, just the block silhouette with faint "lines" (kept ~1px on screen).
        const px = 1 / Math.max(scale, 0.02);
        return (
            <div className={cn('absolute rounded-[3px]', active ? 'bg-foreground/30' : 'bg-muted-foreground/25')} style={{ ...style, boxShadow: `inset 0 0 0 ${px}px ${entry ? 'var(--primary)' : 'transparent'}` }}>
                {scale > 0.12 && (
                    <div
                        className="absolute inset-x-2 top-[5px] bottom-[5px] opacity-40"
                        style={{ backgroundImage: `repeating-linear-gradient(to bottom, var(--muted-foreground) 0 7px, transparent 7px ${BLOCK.lineH}px)`, backgroundSize: '70% 100%', backgroundRepeat: 'no-repeat' }}
                    />
                )}
            </div>
        );
    }
    return (
        <div
            className={cn('absolute overflow-hidden rounded-[3px] border bg-editor font-mono whitespace-pre shadow-[0_1px_3px_rgb(0_0_0/0.22)] transition-[border-color] duration-150 ease-soft', active ? 'border-foreground/40' : 'border-foreground/[0.14]')}
            style={{ ...style, fontSize: BLOCK.fontSize, lineHeight: `${BLOCK.lineH}px`, padding: `${BLOCK.padY}px 0` }}
        >
            {entry && <div className="absolute top-0 left-0 h-full w-[2px] bg-primary/70" />}
            <div className="overflow-hidden text-ellipsis" style={{ height: BLOCK.lineH, paddingLeft: BLOCK.padX, paddingRight: BLOCK.padX, color: entry ? 'var(--asm-name)' : 'var(--asm-addr)' }}>
                {label}:
            </div>
            {block.instructions.map((ins) => (
                <div
                    key={ins.address}
                    data-addr={ins.address}
                    className={cn('overflow-hidden text-ellipsis', ins.address === selected ? 'bg-accent' : highlight?.has(ins.address) ? 'bg-accent/55' : 'hover:bg-accent/40')}
                    style={{ height: BLOCK.lineH, paddingLeft: BLOCK.padX, paddingRight: BLOCK.padX }}
                >
                    <InstructionText ins={ins} showAddress={showAddress} addressDigits={addressDigits} />
                </div>
            ))}
        </div>
    );
});

export const InstructionText = memo(function InstructionText({ ins, showAddress, addressDigits }: { ins: DisasmInstruction; showAddress: boolean; addressDigits: number }) {
    const tokens = useMemo(() => tokenize(ins.operands), [ins.operands]);
    return (
        <>
            {showAddress && <span style={{ color: 'var(--asm-addr)' }}>{hexAddr(ins.address).padStart(addressDigits, '0')}  </span>}
            <span style={{ color: ins.kind === 'invalid' ? 'var(--edge-false)' : mnemonicColor(ins) }}>{ins.mnemonic.padEnd(BLOCK.mnemonicCols - 1)}</span>{' '}
            {tokens.map((t, i) => (
                <span key={i} style={{ color: t.kind === 'name' && ins.target != null ? 'var(--asm-name)' : TOKEN_COLOR[t.kind] }}>
                    {t.text}
                </span>
            ))}
            {ins.comment && <span style={{ color: 'var(--asm-cmt)' }}>{'  ; ' + ins.comment}</span>}
        </>
    );
});

// ------------------------------------------------------------------ edges

function roundedPath(pts: Point[], r = 6): string {
    if (pts.length < 2) return '';
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i];
        const a = pts[i - 1];
        const b = pts[i + 1];
        const l1 = Math.hypot(p.x - a.x, p.y - a.y);
        const l2 = Math.hypot(b.x - p.x, b.y - p.y);
        const rr = Math.min(r, l1 / 2, l2 / 2);
        const p1 = { x: p.x + ((a.x - p.x) / l1) * rr, y: p.y + ((a.y - p.y) / l1) * rr };
        const p2 = { x: p.x + ((b.x - p.x) / l2) * rr, y: p.y + ((b.y - p.y) / l2) * rr };
        d += ` L${p1.x},${p1.y} Q${p.x},${p.y} ${p2.x},${p2.y}`;
    }
    const last = pts[pts.length - 1];
    return d + ` L${last.x},${last.y}`;
}

const ARROW_PX = 6;

const Edges = memo(function Edges({ edges, selectedBlock, rect, view, size }: { edges: LayoutEdge[]; selectedBlock: number | null; rect: { x0: number; y0: number; x1: number; y1: number }; view: View; size: { w: number; h: number } }) {
    const k = view.k;
    const ARROW = Math.round(ARROW_PX / Math.min(1, Math.max(k, 0.25)));
    const paths = useMemo(
        () =>
            edges.map((e) => {
                const pts = e.points.slice();
                const end = pts[pts.length - 1];
                pts[pts.length - 1] = { x: end.x, y: end.y - ARROW + 1 };
                let x0 = Infinity;
                let y0 = Infinity;
                let x1 = -Infinity;
                let y1 = -Infinity;
                for (const p of e.points) {
                    x0 = Math.min(x0, p.x);
                    y0 = Math.min(y0, p.y);
                    x1 = Math.max(x1, p.x);
                    y1 = Math.max(y1, p.y);
                }
                return { e, d: roundedPath(pts), end, box: { x0, y0, x1, y1 } };
            }),
        [edges, ARROW],
    );
    // Constant ~1.2px on screen at any zoom (thicker in graph units when zoomed out).
    const w = 1.2 / Math.min(1, Math.max(k, 0.02));
    // Selected block's edges are drawn last (on top) and slightly heavier.
    const ordered = selectedBlock == null ? paths : [...paths.filter((p) => p.e.from !== selectedBlock && p.e.to !== selectedBlock), ...paths.filter((p) => p.e.from === selectedBlock || p.e.to === selectedBlock)];
    return (
        <svg className="pointer-events-none absolute top-0 left-0" width={size.w} height={size.h}>
            <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
            {ordered.map(({ e, d, end, box }, i) => {
                if (box.x1 < rect.x0 || box.x0 > rect.x1 || box.y1 < rect.y0 || box.y0 > rect.y1) return null;
                const hot = selectedBlock != null && (e.from === selectedBlock || e.to === selectedBlock);
                const dim = selectedBlock != null && !hot;
                const color = EDGE_COLOR[e.kind] ?? EDGE_COLOR.jump;
                return (
                    <g key={i} style={{ color, opacity: dim ? 0.55 : 1 }} className="transition-opacity duration-200 ease-soft">
                        <path d={d} fill="none" stroke="currentColor" strokeWidth={hot ? w * 1.8 : w} strokeLinejoin="round" />
                        <path d={`M${end.x - ARROW / 2 - 0.5},${end.y - ARROW} L${end.x + ARROW / 2 + 0.5},${end.y - ARROW} L${end.x},${end.y} Z`} fill="currentColor" />
                    </g>
                );
            })}
            </g>
        </svg>
    );
});

// ------------------------------------------------------------------ minimap

function MiniMap({ layout, view, size, onMove }: { layout: GraphLayout; view: View; size: { w: number; h: number }; onMove(v: View): void }) {
    const W = 168;
    const H = 120;
    const s = Math.min(W / layout.width, H / layout.height);
    const fitsAlready = layout.width * view.k <= size.w && layout.height * view.k <= size.h && view.x >= 0 && view.y >= 0;
    const mw = layout.width * s;
    const mh = layout.height * s;
    const vx = (-view.x / view.k) * s;
    const vy = (-view.y / view.k) * s;
    const vw = (size.w / view.k) * s;
    const vh = (size.h / view.k) * s;
    const move = (e: React.PointerEvent) => {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const gx = (e.clientX - r.left - (W - mw) / 2) / s;
        const gy = (e.clientY - r.top - (H - mh) / 2) / s;
        onMove({ k: view.k, x: size.w / 2 - gx * view.k, y: size.h / 2 - gy * view.k });
    };
    if (fitsAlready || layout.nodes.length < 2) return null;
    return (
        <div
            className="absolute right-3 bottom-3 animate-fade-in overflow-hidden rounded-md border border-border/60 bg-panel/90 backdrop-blur-sm"
            style={{ width: W, height: H }}
            onPointerDown={(e) => {
                e.stopPropagation();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                move(e);
            }}
            onPointerMove={(e) => e.buttons & 1 && (e.stopPropagation(), move(e))}
            onPointerUp={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            <svg width={W} height={H} shapeRendering="crispEdges">
                {layout.nodes.map((n) => (
                    <rect key={n.id} x={(W - mw) / 2 + n.x * s} y={(H - mh) / 2 + n.y * s} width={Math.max(1.5, n.width * s)} height={Math.max(1.5, n.height * s)} fill="var(--muted-foreground)" opacity={0.55} />
                ))}
                <rect x={(W - mw) / 2 + vx} y={(H - mh) / 2 + vy} width={vw} height={vh} fill="var(--foreground)" fillOpacity={0.06} stroke="var(--foreground)" strokeOpacity={0.4} strokeWidth={1} />
            </svg>
        </div>
    );
}
