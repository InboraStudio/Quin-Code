/**
 * Canvas-based zoom/pan surface for raster (and rasterised SVG) images.
 * Drawing into a viewport-sized canvas keeps huge zoom levels cheap and crisp, and lets us
 * paint the checkerboard, the pixel grid and overlays (sprite grids) in screen space.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/ui/lib/utils';
import { clamp } from './shared';

export interface ViewState {
    zoom: number;
    x: number;
    y: number;
}

export type DrawOverlay = (ctx: CanvasRenderingContext2D, view: ViewState, dpr: number) => void;

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 128;
const PRESETS = [0.02, 0.05, 0.1, 0.125, 0.25, 0.333, 0.5, 0.667, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128];

export interface ImageView {
    containerRef: React.RefObject<HTMLDivElement | null>;
    view: ViewState;
    containerSize: { width: number; height: number };
    fitted: boolean;
    fit(): void;
    actual(): void;
    zoomIn(): void;
    zoomOut(): void;
    zoomAt(factor: number, clientX?: number, clientY?: number): void;
    panBy(dx: number, dy: number): void;
    /** Client coordinates → image pixel coordinates (fractional). */
    toImage(clientX: number, clientY: number): { x: number; y: number };
}

/** Owns zoom/pan state for a `width × height` image inside a container. */
export function useImageView(width: number, height: number, contentKey: string): ImageView {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [view, setView] = useState<ViewState>({ zoom: 1, x: 0, y: 0 });
    // While "auto" we re-fit on resize; any manual zoom/pan turns it off.
    const [mode, setMode] = useState<'auto' | 'fit' | 'manual'>('auto');
    const viewRef = useRef(view);
    viewRef.current = view;
    const anim = useRef<number | null>(null);
    const stopAnim = () => {
        if (anim.current != null) cancelAnimationFrame(anim.current);
        anim.current = null;
    };
    /** Gently tweens to a target view (zoom-to-fit, buttons); instant under reduced motion. */
    const animateTo = useCallback((target: ViewState) => {
        stopAnim();
        const from = viewRef.current;
        const reduce = document.documentElement.classList.contains('reduce-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduce || (from.zoom === target.zoom && from.x === target.x && from.y === target.y)) {
            setView(target);
            return;
        }
        const t0 = performance.now();
        const dur = 240;
        // Interpolate zoom logarithmically and keep the screen-space anchor consistent.
        const lz0 = Math.log(from.zoom);
        const lz1 = Math.log(target.zoom);
        const step = (now: number) => {
            const t = Math.min(1, (now - t0) / dur);
            const e = 1 - Math.pow(1 - t, 3);
            const zoom = Math.exp(lz0 + (lz1 - lz0) * e);
            const k = lz1 === lz0 ? e : (zoom - from.zoom) / (target.zoom - from.zoom);
            setView({ zoom, x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k });
            if (t < 1) anim.current = requestAnimationFrame(step);
            else {
                anim.current = null;
                setView(target);
            }
        };
        anim.current = requestAnimationFrame(step);
    }, []);
    useEffect(() => stopAnim, []);

    useLayoutEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const update = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // New content → back to automatic framing.
    useEffect(() => {
        setMode('auto');
    }, [contentKey]);

    const computeFit = useCallback(
        (exact: boolean): ViewState => {
            if (!width || !height || !size.width || !size.height) return viewRef.current;
            const pad = 24;
            const contain = Math.min((size.width - pad * 2) / width, (size.height - pad * 2) / height);
            let zoom = clamp(contain, MIN_ZOOM, MAX_ZOOM);
            // Automatic framing never blurs small sprites: integer up-scaling, at most 8×.
            if (!exact && contain >= 1) zoom = Math.max(1, Math.min(8, Math.floor(contain)));
            return { zoom, x: Math.round((size.width - width * zoom) / 2), y: Math.round((size.height - height * zoom) / 2) };
        },
        [width, height, size.width, size.height],
    );

    const skipFitSnap = useRef(false);
    const setModeAfterAnim = (m: 'fit') => {
        if (mode === m) return;
        skipFitSnap.current = true;
        setMode(m);
    };
    useLayoutEffect(() => {
        if (skipFitSnap.current) {
            skipFitSnap.current = false;
            return;
        }
        if (mode === 'auto') setView(computeFit(false));
        else if (mode === 'fit') setView(computeFit(true));
    }, [mode, computeFit]);

    const zoomTo = useCallback(
        (zoom: number, clientX?: number, clientY?: number, animated = false) => {
            stopAnim();
            const el = containerRef.current;
            const v = viewRef.current;
            const z = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
            let ax = size.width / 2;
            let ay = size.height / 2;
            if (el && clientX != null && clientY != null) {
                const r = el.getBoundingClientRect();
                ax = clientX - r.left;
                ay = clientY - r.top;
            }
            const ix = (ax - v.x) / v.zoom;
            const iy = (ay - v.y) / v.zoom;
            setMode('manual');
            const next = { zoom: z, x: ax - ix * z, y: ay - iy * z };
            if (animated) animateTo(next);
            else setView(next);
        },
        [size.width, size.height, animateTo],
    );

    return {
        containerRef,
        view,
        containerSize: size,
        fitted: mode !== 'manual',
        fit: () => {
            // Animate first, then switch to 'fit' so resizes keep re-fitting.
            animateTo(computeFit(true));
            setModeAfterAnim('fit');
        },
        actual: () => zoomTo(1, undefined, undefined, true),
        zoomIn: () => zoomTo(PRESETS.find((p) => p > viewRef.current.zoom * 1.001) ?? MAX_ZOOM, undefined, undefined, true),
        zoomOut: () => zoomTo([...PRESETS].reverse().find((p) => p < viewRef.current.zoom * 0.999) ?? MIN_ZOOM, undefined, undefined, true),
        zoomAt: (factor, cx, cy) => zoomTo(viewRef.current.zoom * factor, cx, cy),
        panBy: (dx, dy) => {
            stopAnim();
            setMode('manual');
            setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        },
        toImage: (clientX, clientY) => {
            const el = containerRef.current;
            const v = viewRef.current;
            if (!el) return { x: -1, y: -1 };
            const r = el.getBoundingClientRect();
            return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
        },
    };
}

let checkerTile: HTMLCanvasElement | null = null;
function getCheckerTile(): HTMLCanvasElement {
    if (checkerTile) return checkerTile;
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2a2a2e';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#3a3a3f';
    g.fillRect(0, 0, 8, 8);
    g.fillRect(8, 8, 8, 8);
    checkerTile = c;
    return c;
}

/** Imperative handle: lets editors repaint without a React render per pointer move. */
export interface StageHandle {
    /** Schedules a repaint on the next animation frame (batched). */
    redraw(): void;
}

/** Pointer handlers for an editing tool. Points are fractional image coordinates. */
export interface StageTool {
    onPointerDown(p: { x: number; y: number }, e: PointerEvent): void;
    onPointerMove(p: { x: number; y: number }, e: PointerEvent): void;
    onPointerUp(p: { x: number; y: number }, e: PointerEvent): void;
}

export interface ImageStageProps {
    imageView: ImageView;
    source: CanvasImageSource | null;
    width: number;
    height: number;
    checkerboard: boolean;
    pixelated: boolean;
    pixelGrid: boolean;
    /** Cursor style for the surface (e.g. crosshair for the eyedropper). */
    cursor?: string;
    /** If set, left-click calls this instead of starting a pan (middle/right drag still pans). */
    onImageClick?: (x: number, y: number) => void;
    onImageHover?: (p: { x: number; y: number } | null) => void;
    drawOverlay?: DrawOverlay;
    /** Changing this forces a redraw (e.g. animated overlay). */
    redrawKey?: unknown;
    className?: string;
    children?: ReactNode;
    /** Receives the imperative handle (editing). */
    stageRef?: React.RefObject<StageHandle | null>;
    /** Editing tool: left-button drags go to the tool instead of panning. */
    tool?: StageTool | null;
    /** Temporarily pan with the left button even when a tool is active (Space held). */
    forcePan?: boolean;
    /** Disable double-click zoom toggling (e.g. while editing). */
    noDoubleClickZoom?: boolean;
}

function sourceSize(s: CanvasImageSource): { w: number; h: number } | null {
    if (s instanceof HTMLImageElement) return { w: s.naturalWidth, h: s.naturalHeight };
    if (s instanceof HTMLVideoElement) return { w: s.videoWidth, h: s.videoHeight };
    const any = s as { width?: unknown; height?: unknown };
    if (typeof any.width === 'number' && typeof any.height === 'number') return { w: any.width, h: any.height };
    return null;
}

export function ImageStage({
    imageView,
    source,
    width,
    height,
    checkerboard,
    pixelated,
    pixelGrid,
    cursor,
    onImageClick,
    onImageHover,
    drawOverlay,
    redrawKey,
    className,
    children,
    stageRef,
    tool,
    forcePan,
    noDoubleClickZoom,
}: ImageStageProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const { view, containerSize, containerRef } = imageView;
    const drag = useRef<{ id: number; x: number; y: number; moved: boolean; pan: boolean; tool: boolean } | null>(null);
    const [panning, setPanning] = useState(false);

    // ---- draw (latest props live in a ref so imperative redraws use current state)
    const paint = useRef<() => void>(() => undefined);
    paint.current = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const cw = Math.max(1, Math.round(containerSize.width * dpr));
        const ch = Math.max(1, Math.round(containerSize.height * dpr));
        if (canvas.width !== cw) canvas.width = cw;
        if (canvas.height !== ch) canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cw, ch);
        if (!source || !width || !height) return;
        const x = view.x * dpr;
        const y = view.y * dpr;
        const w = width * view.zoom * dpr;
        const h = height * view.zoom * dpr;
        // Visible part of the image rect (avoid filling gigantic areas).
        const vx0 = Math.max(0, x);
        const vy0 = Math.max(0, y);
        const vx1 = Math.min(cw, x + w);
        const vy1 = Math.min(ch, y + h);
        if (vx1 <= vx0 || vy1 <= vy0) {
            drawOverlay?.(ctx, view, dpr);
            return;
        }
        if (checkerboard) {
            const pattern = ctx.createPattern(getCheckerTile(), 'repeat');
            if (pattern) {
                pattern.setTransform(new DOMMatrix().translate(x, y).scale(dpr));
                ctx.fillStyle = pattern;
                ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
            }
        }
        ctx.imageSmoothingEnabled = !(pixelated && view.zoom >= 1);
        ctx.imageSmoothingQuality = 'high';
        // The source may be smaller than the image (downscaled adjustment preview).
        const ss = sourceSize(source);
        const kx = ss && ss.w ? ss.w / width : 1;
        const ky = ss && ss.h ? ss.h / height : 1;
        if (view.zoom > 4) {
            // Draw only the visible source region: keeps precision at extreme zoom.
            const sx0 = Math.floor((vx0 - x) / (view.zoom * dpr));
            const sy0 = Math.floor((vy0 - y) / (view.zoom * dpr));
            const sx1 = Math.min(width, Math.ceil((vx1 - x) / (view.zoom * dpr)));
            const sy1 = Math.min(height, Math.ceil((vy1 - y) / (view.zoom * dpr)));
            const k = view.zoom * dpr;
            try {
                ctx.drawImage(source, sx0 * kx, sy0 * ky, (sx1 - sx0) * kx, (sy1 - sy0) * ky, x + sx0 * k, y + sy0 * k, (sx1 - sx0) * k, (sy1 - sy0) * k);
            } catch {
                /* source not ready */
            }
        } else {
            try {
                ctx.drawImage(source, x, y, w, h);
            } catch {
                /* source not ready */
            }
        }
        if (pixelGrid && view.zoom >= 8) {
            const k = view.zoom * dpr;
            const c0 = Math.max(0, Math.floor((vx0 - x) / k));
            const c1 = Math.min(width, Math.ceil((vx1 - x) / k));
            const r0 = Math.max(0, Math.floor((vy0 - y) / k));
            const r1 = Math.min(height, Math.ceil((vy1 - y) / k));
            ctx.beginPath();
            for (let c = c0; c <= c1; c++) {
                const px = Math.round(x + c * k) + 0.5;
                ctx.moveTo(px, vy0);
                ctx.lineTo(px, vy1);
            }
            for (let r = r0; r <= r1; r++) {
                const py = Math.round(y + r * k) + 0.5;
                ctx.moveTo(vx0, py);
                ctx.lineTo(vx1, py);
            }
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(140,140,150,0.38)';
            ctx.stroke();
        }
        drawOverlay?.(ctx, view, dpr);
    };

    const raf = useRef<number | null>(null);
    const requestDraw = useCallback(() => {
        if (raf.current != null) return;
        raf.current = requestAnimationFrame(() => {
            raf.current = null;
            paint.current();
        });
    }, []);
    useEffect(
        () => () => {
            // Reset too: StrictMode re-runs effects, and a stale id would block all later draws.
            if (raf.current != null) cancelAnimationFrame(raf.current);
            raf.current = null;
        },
        [],
    );
    useEffect(() => {
        if (!stageRef) return;
        stageRef.current = { redraw: requestDraw };
        return () => {
            stageRef.current = null;
        };
    }, [stageRef, requestDraw]);

    useEffect(() => {
        requestDraw();
    }, [source, width, height, view, containerSize, checkerboard, pixelated, pixelGrid, drawOverlay, redrawKey, requestDraw]);

    // ---- wheel zoom (non-passive so we can preventDefault)
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            if (e.shiftKey && !e.ctrlKey) {
                imageViewRef.current.panBy(-e.deltaY, 0);
                return;
            }
            const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
            imageViewRef.current.zoomAt(Math.exp(-delta * 0.0018), e.clientX, e.clientY);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [containerRef]);
    const imageViewRef = useRef(imageView);
    imageViewRef.current = imageView;

    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button === 2) return;
        const useTool = !!tool && e.button === 0 && !forcePan;
        const pan = !useTool && (e.button === 1 || forcePan || !!tool || !onImageClick || e.altKey);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, pan, tool: useTool };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        if (pan) setPanning(true);
        if (useTool) tool!.onPointerDown(imageView.toImage(e.clientX, e.clientY), e.nativeEvent);
        e.preventDefault();
    };
    const onPointerMove = (e: React.PointerEvent) => {
        const d = drag.current;
        if (d && d.id === e.pointerId && d.tool) {
            tool?.onPointerMove(imageView.toImage(e.clientX, e.clientY), e.nativeEvent);
        } else if (d && d.id === e.pointerId) {
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (!d.moved && Math.abs(dx) + Math.abs(dy) > 3) {
                d.moved = true;
                if (!d.pan) {
                    d.pan = true;
                    setPanning(true);
                }
            }
            if (d.pan && d.moved) {
                imageView.panBy(dx, dy);
                d.x = e.clientX;
                d.y = e.clientY;
            }
        } else if (tool && !d) {
            // Hover moves also reach the tool (brush cursor, handle hit-testing).
            tool.onPointerMove(imageView.toImage(e.clientX, e.clientY), e.nativeEvent);
        }
        if (onImageHover) {
            const p = imageView.toImage(e.clientX, e.clientY);
            onImageHover(p.x >= 0 && p.y >= 0 && p.x < width && p.y < height ? p : null);
        }
    };
    const onPointerUp = (e: React.PointerEvent) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        drag.current = null;
        setPanning(false);
        if (d.tool) {
            tool?.onPointerUp(imageView.toImage(e.clientX, e.clientY), e.nativeEvent);
            return;
        }
        if (!d.moved && onImageClick && e.button === 0) {
            const p = imageView.toImage(e.clientX, e.clientY);
            if (p.x >= 0 && p.y >= 0 && p.x < width && p.y < height) onImageClick(p.x, p.y);
        }
    };

    return (
        <div
            ref={containerRef}
            className={cn('relative h-full w-full touch-none overflow-hidden bg-editor select-none', className)}
            style={{ cursor: panning ? 'grabbing' : forcePan ? 'grab' : (cursor ?? 'grab') }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => onImageHover?.(null)}
            onDoubleClick={() => {
                if (noDoubleClickZoom) return;
                if (imageView.fitted) imageView.actual();
                else imageView.fit();
            }}
            onContextMenu={(e) => e.preventDefault()}
        >
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
            {children}
        </div>
    );
}
