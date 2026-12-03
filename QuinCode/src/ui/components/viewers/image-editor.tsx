/**
 * Editing tools for the image viewer. All per-pointer work happens in refs and canvases
 * (no React render per move): strokes are drawn into the document overlay, composited into the
 * view canvas for the dirty rect only, and the stage repaints on the next animation frame.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DrawOverlay, ImageView, StageHandle, StageTool, ViewState } from './ImageStage';
import type { CompositeMode, ImageDoc } from './image-doc';
import { gaussianBlur, pixelate } from './image-adjust';
import {
    applyFillMask,
    bresenham,
    clipRect,
    dragHandle,
    fitAspect,
    floodFillMask,
    inflateRect,
    isLCorner,
    moveRectWithin,
    nearestPowerOfTwo,
    parseHex,
    pointInRect,
    rectFromPoints,
    snapAngle,
    unionRect,
    extractRect,
    type Handle,
    type Rect,
    type RGBA,
} from './image-tools';

// ---------------------------------------------------------------- tools & settings

export type ToolId = 'move' | 'select' | 'brush' | 'pencil' | 'eraser' | 'fill' | 'eyedropper' | 'shape' | 'text' | 'crop' | 'redact';
export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse';

export const TOOL_KEYS: Record<string, ToolId> = { h: 'move', v: 'move', m: 'select', b: 'brush', n: 'pencil', e: 'eraser', g: 'fill', i: 'eyedropper', u: 'shape', t: 'text', c: 'crop', r: 'redact' };

export interface ToolSettings {
    color: string;
    recent: string[];
    brushSize: number;
    brushHardness: number;
    brushOpacity: number;
    smoothing: number;
    pencilSize: number;
    pixelPerfect: boolean;
    pencilOpacity: number;
    eraserSize: number;
    eraserHardness: number;
    eraserOpacity: number;
    eraserPixel: boolean;
    fillTolerance: number;
    fillOpacity: number;
    shape: ShapeKind;
    shapeWidth: number;
    shapeFill: boolean;
    fontFamily: string;
    fontSize: number;
    fontBold: boolean;
    cropAspect: string;
    redactMode: 'pixelate' | 'blur';
    redactStrength: number;
}

const RECENT_KEY = 'qc.imageEditor.recentColors';
function loadRecent(): string[] {
    try {
        const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
        return Array.isArray(v) ? v.filter((s) => typeof s === 'string').slice(0, 12) : [];
    } catch {
        return [];
    }
}

// Settings survive switching files/tabs for the session.
let memory: ToolSettings | null = null;
function defaults(): ToolSettings {
    return {
        color: '#e5484d',
        recent: loadRecent(),
        brushSize: 12,
        brushHardness: 80,
        brushOpacity: 100,
        smoothing: 30,
        pencilSize: 1,
        pixelPerfect: true,
        pencilOpacity: 100,
        eraserSize: 24,
        eraserHardness: 80,
        eraserOpacity: 100,
        eraserPixel: false,
        fillTolerance: 24,
        fillOpacity: 100,
        shape: 'rect',
        shapeWidth: 4,
        shapeFill: false,
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 32,
        fontBold: false,
        cropAspect: 'free',
        redactMode: 'pixelate',
        redactStrength: 12,
    };
}

export function useToolSettings(): [ToolSettings, (patch: Partial<ToolSettings>) => void] {
    const [s, setS] = useState<ToolSettings>(() => (memory ??= defaults()));
    const update = useCallback((patch: Partial<ToolSettings>) => {
        setS((prev) => {
            const next = { ...prev, ...patch };
            memory = next;
            return next;
        });
    }, []);
    return [s, update];
}

/** Pushes a colour to the front of the recent list (persisted). */
export function withRecent(recent: string[], color: string): string[] {
    const c = color.toLowerCase();
    const next = [c, ...recent.filter((r) => r.toLowerCase() !== c)].slice(0, 12);
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        /* storage unavailable */
    }
    return next;
}

export const ASPECTS: { id: string; label: string; value: number | 'original' | null }[] = [
    { id: 'free', label: 'Free', value: null },
    { id: 'original', label: 'Original', value: 'original' },
    { id: '1:1', label: '1 : 1', value: 1 },
    { id: '4:3', label: '4 : 3', value: 4 / 3 },
    { id: '3:2', label: '3 : 2', value: 3 / 2 },
    { id: '16:9', label: '16 : 9', value: 16 / 9 },
    { id: '9:16', label: '9 : 16', value: 9 / 16 },
];

export const FONTS: { id: string; label: string }[] = [
    { id: 'Inter, system-ui, sans-serif', label: 'Sans' },
    { id: 'Georgia, "Times New Roman", serif', label: 'Serif' },
    { id: '"JetBrains Mono", "Cascadia Code", Consolas, monospace', label: 'Mono' },
    { id: 'Impact, "Arial Black", sans-serif', label: 'Impact' },
    { id: '"Comic Sans MS", "Comic Neue", cursive', label: 'Casual' },
];

// ---------------------------------------------------------------- text draft

export interface TextDraft {
    x: number;
    y: number;
    text: string;
}

export function fontString(s: Pick<ToolSettings, 'fontBold' | 'fontSize' | 'fontFamily'>): string {
    return `${s.fontBold ? 700 : 400} ${s.fontSize}px ${s.fontFamily}`;
}

function textBounds(g: CanvasRenderingContext2D, draft: TextDraft, s: ToolSettings): Rect {
    g.font = fontString(s);
    const lines = draft.text.split('\n');
    const lh = Math.round(s.fontSize * 1.25);
    const w = Math.max(...lines.map((l) => g.measureText(l).width), 1);
    return { x: draft.x - 2, y: draft.y - 2, w: w + s.fontSize * 0.5 + 4, h: lines.length * lh + s.fontSize * 0.3 + 4 };
}

// ---------------------------------------------------------------- the hook

interface Options {
    doc: ImageDoc | null;
    imageView: ImageView;
    stageRef: React.RefObject<StageHandle | null>;
    tool: ToolId;
    settings: ToolSettings;
    setSettings: (patch: Partial<ToolSettings>) => void;
    /** Called when a colour is picked (eyedropper / Alt-click). */
    onPick?: (hex: string) => void;
}

type Drag =
    | { kind: 'select-new'; ax: number; ay: number; rect: Rect | null }
    | { kind: 'select-move'; ax: number; ay: number; src: Rect; dst: Rect; floating: HTMLCanvasElement; copy: boolean }
    | { kind: 'crop-new'; ax: number; ay: number }
    | { kind: 'crop-move'; ax: number; ay: number; orig: Rect }
    | { kind: 'crop-handle'; handle: Handle; orig: Rect }
    | { kind: 'shape'; ax: number; ay: number; prev: Rect | null; last: { x: number; y: number } }
    | { kind: 'redact'; ax: number; ay: number; rect: Rect | null };

interface Stroke {
    pixel: boolean;
    erase: boolean;
    size: number;
    mode: CompositeMode;
    rect: Rect | null;
    last: { x: number; y: number };
    mid: { x: number; y: number };
    smooth: { x: number; y: number };
    pts: [number, number][];
}

export interface EditorTools {
    stageTool: StageTool | null;
    drawOverlay: DrawOverlay;
    cursor: string | undefined;
    /** Brush outline (DOM, moved imperatively). */
    cursorRef: React.RefObject<HTMLDivElement | null>;
    selection: Rect | null;
    setSelection(r: Rect | null): void;
    crop: Rect | null;
    setCrop(r: Rect | null): void;
    applyCrop(): void;
    resetCrop(): void;
    snapCropPow2(): void;
    setCropAspect(id: string): void;
    textDraft: TextDraft | null;
    setTextDraft(d: TextDraft | null): void;
    commitText(): void;
    /** Commits anything in progress (text) before undo/ops/tool switches. */
    commitPending(): void;
    selectAll(): void;
    deleteSelection(): void;
    cropToSelection(): void;
    hoverOff(): void;
}

const HANDLE_PX = 8;

export function useEditorTools({ doc, imageView, stageRef, tool, settings, setSettings, onPick }: Options): EditorTools {
    const viewRef = useRef(imageView);
    viewRef.current = imageView;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const docRef = useRef(doc);
    docRef.current = doc;
    const onPickRef = useRef(onPick);
    onPickRef.current = onPick;

    const [selection, setSelState] = useState<Rect | null>(null);
    const selRef = useRef<Rect | null>(null);
    const [crop, setCropState] = useState<Rect | null>(null);
    const cropRef = useRef<Rect | null>(null);
    const [textDraft, setTextDraftState] = useState<TextDraft | null>(null);
    const textRef = useRef<TextDraft | null>(null);
    const [hoverCursor, setHoverCursor] = useState<string | undefined>(undefined);
    const drag = useRef<Drag | null>(null);
    const stroke = useRef<Stroke | null>(null);
    const lastEnd = useRef<{ x: number; y: number } | null>(null);
    const cursorRef = useRef<HTMLDivElement | null>(null);

    const redraw = useCallback(() => stageRef.current?.redraw(), [stageRef]);

    const setSelection = useCallback(
        (r: Rect | null) => {
            selRef.current = r;
            setSelState(r);
            redraw();
        },
        [redraw],
    );
    const setCrop = useCallback(
        (r: Rect | null) => {
            cropRef.current = r;
            setCropState(r);
            redraw();
        },
        [redraw],
    );
    const setTextDraft = useCallback((d: TextDraft | null) => {
        textRef.current = d;
        setTextDraftState(d);
    }, []);

    // Reset per-document state when the document is replaced.
    useEffect(() => {
        setSelection(null);
        setCrop(null);
        setTextDraft(null);
        stroke.current = null;
        drag.current = null;
        lastEnd.current = null;
    }, [doc, setSelection, setCrop, setTextDraft]);

    // Keep selection/crop inside the image when its size changes (rotate, resize, undo…).
    const docW = doc?.width ?? 0;
    const docH = doc?.height ?? 0;
    useEffect(() => {
        // Coordinates are meaningless after rotate/resize/crop/undo of those: start fresh.
        if (selRef.current) setSelection(null);
        if (cropRef.current) setCrop({ x: 0, y: 0, w: docW, h: docH });
    }, [docW, docH, setSelection, setCrop]);

    // ------------------------------------------------------------ text

    const commitText = useCallback(() => {
        const d = textRef.current;
        const dc = docRef.current;
        setTextDraft(null);
        if (!d || !dc || !d.text.trim()) return;
        const s = settingsRef.current;
        const g = dc.baseCtx;
        const r = textBounds(g, d, s);
        dc.commitRegion('Text', r, (ctx) => {
            ctx.font = fontString(s);
            ctx.fillStyle = s.color;
            // Matches the CSS line box of the editable textarea (glyphs centred in each line).
            ctx.textBaseline = 'middle';
            const lh = Math.round(s.fontSize * 1.25);
            d.text.split('\n').forEach((line, i) => ctx.fillText(line, d.x, d.y + s.fontSize * 0.1 + i * lh + lh / 2));
        });
        setSettings({ recent: withRecent(s.recent, s.color) });
    }, [setTextDraft, setSettings]);

    const commitPending = useCallback(() => {
        if (textRef.current) commitText();
    }, [commitText]);

    // Switching tools commits text and initialises the crop box.
    useEffect(() => {
        if (tool !== 'text') commitPending();
        const dc = docRef.current;
        if (tool === 'crop' && dc) {
            const sel = selRef.current;
            setCrop(sel && sel.w > 1 && sel.h > 1 ? sel : { x: 0, y: 0, w: dc.width, h: dc.height });
        } else if (cropRef.current) setCrop(null);
        setHoverCursor(undefined);
        if (cursorRef.current) cursorRef.current.style.opacity = '0';
        redraw();
    }, [tool, doc, commitPending, setCrop, redraw]);

    // ------------------------------------------------------------ helpers

    const toScreen = (x: number, y: number, v: ViewState = viewRef.current.view) => ({ x: v.x + x * v.zoom, y: v.y + y * v.zoom });

    const updateBrushCursor = (p: { x: number; y: number } | null) => {
        const el = cursorRef.current;
        if (!el) return;
        const t = tool;
        const s = settingsRef.current;
        const v = viewRef.current.view;
        const size = t === 'brush' ? s.brushSize : t === 'eraser' ? s.eraserSize : t === 'pencil' ? s.pencilSize : 0;
        const square = t === 'pencil' || (t === 'eraser' && s.eraserPixel);
        if (!p || !size || drag.current) {
            el.style.opacity = '0';
            return;
        }
        const d = size * v.zoom;
        if (d < 4 && !square) {
            el.style.opacity = '0';
            return;
        }
        let cx = p.x;
        let cy = p.y;
        if (square) {
            cx = Math.floor(p.x) - Math.floor(size / 2) + size / 2;
            cy = Math.floor(p.y) - Math.floor(size / 2) + size / 2;
        }
        const sp = toScreen(cx, cy, v);
        el.style.opacity = '1';
        el.style.width = el.style.height = `${Math.max(2, d)}px`;
        el.style.borderRadius = square ? '0' : '50%';
        el.style.transform = `translate(${sp.x - d / 2}px, ${sp.y - d / 2}px)`;
    };

    const pick = (x: number, y: number) => {
        const dc = docRef.current;
        const c = dc?.sample(x, y);
        if (!c) return;
        const hex = `#${[c[0], c[1], c[2]].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
        setSettings({ color: hex, recent: withRecent(settingsRef.current.recent, hex) });
        onPickRef.current?.(hex);
    };

    const cropAspectValue = (): number | null => {
        const a = ASPECTS.find((x) => x.id === settingsRef.current.cropAspect)?.value ?? null;
        const dc = docRef.current;
        if (a === 'original') return dc ? dc.width / dc.height : null;
        return a;
    };

    const hitHandle = (r: Rect, sx: number, sy: number): Handle | null => {
        const a = toScreen(r.x, r.y);
        const b = toScreen(r.x + r.w, r.y + r.h);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const pts: [Handle, number, number][] = [
            ['nw', a.x, a.y], ['n', mx, a.y], ['ne', b.x, a.y], ['e', b.x, my],
            ['se', b.x, b.y], ['s', mx, b.y], ['sw', a.x, b.y], ['w', a.x, my],
        ];
        for (const [h, x, y] of pts) if (Math.abs(sx - x) <= HANDLE_PX && Math.abs(sy - y) <= HANDLE_PX) return h;
        return null;
    };

    // ------------------------------------------------------------ strokes

    const beginStroke = (p: { x: number; y: number }, e: PointerEvent) => {
        const dc = docRef.current!;
        const s = settingsRef.current;
        const erase = tool === 'eraser';
        const pixel = tool === 'pencil' || (erase && s.eraserPixel);
        const size = tool === 'brush' ? s.brushSize : tool === 'pencil' ? s.pencilSize : s.eraserSize;
        const hardness = tool === 'brush' ? s.brushHardness : tool === 'eraser' ? s.eraserHardness : 100;
        const opacity = (tool === 'brush' ? s.brushOpacity : tool === 'pencil' ? s.pencilOpacity : s.eraserOpacity) / 100;
        const blur = pixel ? 0 : ((100 - hardness) / 100) * size * 0.3;
        const mode: CompositeMode = { op: erase ? 'destination-out' : 'source-over', alpha: opacity, blur };
        const g = dc.overlayCtx;
        g.save();
        g.fillStyle = g.strokeStyle = erase ? '#000' : s.color;
        g.lineWidth = blur > 0 ? Math.max(1, size - blur) : size;
        g.lineCap = g.lineJoin = 'round';
        g.restore();
        dc.setComposite(mode);
        const st: Stroke = { pixel, erase, size, mode, rect: null, last: p, mid: p, smooth: p, pts: [] };
        stroke.current = st;
        // Shift-click continues with a straight line from the previous stroke's end.
        const from = e.shiftKey && lastEnd.current ? lastEnd.current : null;
        if (pixel) {
            const start = from ?? p;
            const line = bresenham(start.x, start.y, p.x, p.y);
            for (const [x, y] of line) stampPixel(st, x, y);
        } else if (from) {
            segment(st, from, p, true);
        } else {
            dot(st, p);
        }
        st.last = p;
        st.mid = p;
        st.smooth = p;
        flush(st);
    };

    const pad = (st: Stroke) => st.size / 2 + st.mode.blur * 3 + 2;

    const grow = (st: Stroke, r: Rect) => {
        st.rect = unionRect(st.rect, r);
        pending.current = unionRect(pending.current, r);
    };
    const pending = useRef<Rect | null>(null);
    const flush = (st: Stroke) => {
        const dc = docRef.current;
        if (!dc || !pending.current) return;
        dc.refresh(inflateRect(pending.current, Math.ceil(st.mode.blur * 3) + 1));
        pending.current = null;
    };

    const strokeStyleFor = (st: Stroke) => {
        const g = docRef.current!.overlayCtx;
        g.fillStyle = g.strokeStyle = st.erase ? '#000' : settingsRef.current.color;
        g.lineWidth = st.mode.blur > 0 ? Math.max(1, st.size - st.mode.blur) : st.size;
        g.lineCap = g.lineJoin = 'round';
        return g;
    };

    const dot = (st: Stroke, p: { x: number; y: number }) => {
        const g = strokeStyleFor(st);
        g.beginPath();
        g.arc(p.x, p.y, Math.max(0.5, g.lineWidth / 2), 0, Math.PI * 2);
        g.fill();
        const r = pad(st);
        grow(st, { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 });
    };

    const segment = (st: Stroke, a: { x: number; y: number }, b: { x: number; y: number }, straight = false, ctrl?: { x: number; y: number }) => {
        const g = strokeStyleFor(st);
        g.beginPath();
        g.moveTo(a.x, a.y);
        if (ctrl && !straight) g.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y);
        else g.lineTo(b.x, b.y);
        g.stroke();
        const r = pad(st);
        const xs = [a.x, b.x, ctrl?.x ?? a.x];
        const ys = [a.y, b.y, ctrl?.y ?? a.y];
        const x0 = Math.min(...xs) - r;
        const y0 = Math.min(...ys) - r;
        grow(st, { x: x0, y: y0, w: Math.max(...xs) + r - x0, h: Math.max(...ys) + r - y0 });
    };

    const stampPixel = (st: Stroke, x: number, y: number) => {
        const g = strokeStyleFor(st);
        const half = Math.floor(st.size / 2);
        const pts = st.pts;
        const last = pts[pts.length - 1];
        if (last && last[0] === x && last[1] === y) return;
        pts.push([x, y]);
        g.fillRect(x - half, y - half, st.size, st.size);
        grow(st, { x: x - half - 1, y: y - half - 1, w: st.size + 2, h: st.size + 2 });
        // Pixel-perfect: drop the corner pixel of L-shaped steps (1px pencil only).
        if (settingsRef.current.pixelPerfect && st.size === 1 && !st.erase && pts.length >= 3) {
            const [a, b, c] = pts.slice(-3);
            if (isLCorner(a, b, c)) {
                g.clearRect(b[0], b[1], 1, 1);
                pts.splice(pts.length - 2, 1);
            }
        }
    };

    const continueStroke = (e: PointerEvent) => {
        const st = stroke.current;
        if (!st) return;
        const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        const list = events.length ? events : [e];
        const v = viewRef.current;
        const k = st.pixel ? 0 : Math.min(0.85, settingsRef.current.smoothing / 100) * (tool === 'brush' ? 1 : 0.5);
        for (const ev of list) {
            const p = v.toImage(ev.clientX, ev.clientY);
            if (st.pixel) {
                const line = bresenham(st.last.x, st.last.y, p.x, p.y);
                for (const [x, y] of line.slice(1)) stampPixel(st, x, y);
                st.last = p;
                continue;
            }
            // Light stabiliser (exponential smoothing), then midpoint quadratic curves.
            const sp = { x: st.smooth.x + (p.x - st.smooth.x) * (1 - k), y: st.smooth.y + (p.y - st.smooth.y) * (1 - k) };
            st.smooth = sp;
            const mid = { x: (st.last.x + sp.x) / 2, y: (st.last.y + sp.y) / 2 };
            segment(st, st.mid, mid, false, st.last);
            st.last = sp;
            st.mid = mid;
        }
        flush(st);
    };

    const endStroke = () => {
        const st = stroke.current;
        const dc = docRef.current;
        stroke.current = null;
        if (!st || !dc) return;
        if (!st.pixel) segment(st, st.mid, st.last, true);
        lastEnd.current = st.last;
        pending.current = null;
        if (st.rect) dc.commitOverlay(tool === 'eraser' ? 'Erase' : tool === 'pencil' ? 'Pencil' : 'Brush', inflateRect(st.rect, Math.ceil(st.mode.blur * 3) + 1), st.mode);
        else {
            dc.setComposite(null);
            dc.clearOverlay();
            dc.refresh();
        }
        if (!st.erase) setSettings({ recent: withRecent(settingsRef.current.recent, settingsRef.current.color) });
    };

    // ------------------------------------------------------------ shapes

    const drawShape = (g: CanvasRenderingContext2D, kind: ShapeKind, ax: number, ay: number, bx: number, by: number): Rect => {
        const s = settingsRef.current;
        const lw = s.shapeWidth;
        g.save();
        g.strokeStyle = g.fillStyle = s.color;
        g.lineWidth = lw;
        g.lineCap = 'round';
        g.lineJoin = kind === 'rect' ? 'miter' : 'round';
        let r: Rect;
        if (kind === 'line' || kind === 'arrow') {
            const ang = Math.atan2(by - ay, bx - ax);
            const head = Math.max(lw * 3.2, 10);
            let ex = bx;
            let ey = by;
            if (kind === 'arrow') {
                // Stop the shaft inside the head so the tip stays sharp.
                ex = bx - Math.cos(ang) * head * 0.6;
                ey = by - Math.sin(ang) * head * 0.6;
            }
            g.beginPath();
            g.moveTo(ax, ay);
            g.lineTo(ex, ey);
            g.stroke();
            if (kind === 'arrow') {
                g.beginPath();
                g.moveTo(bx, by);
                g.lineTo(bx - Math.cos(ang - 0.42) * head, by - Math.sin(ang - 0.42) * head);
                g.lineTo(bx - Math.cos(ang + 0.42) * head, by - Math.sin(ang + 0.42) * head);
                g.closePath();
                g.fill();
            }
            r = inflateRect(rectFromPoints(ax, ay, bx, by), head + lw + 2);
        } else {
            const rr = rectFromPoints(ax, ay, bx, by);
            g.beginPath();
            if (kind === 'rect') g.rect(rr.x, rr.y, rr.w, rr.h);
            else g.ellipse(rr.x + rr.w / 2, rr.y + rr.h / 2, rr.w / 2, rr.h / 2, 0, 0, Math.PI * 2);
            if (s.shapeFill) g.fill();
            else g.stroke();
            r = inflateRect(rr, lw + 2);
        }
        g.restore();
        return r;
    };

    const shapeEnd = (d: Extract<Drag, { kind: 'shape' }>, p: { x: number; y: number }, e: PointerEvent): [number, number, number, number] => {
        const kind = settingsRef.current.shape;
        let { ax, ay } = d;
        let bx = p.x;
        let by = p.y;
        if (kind === 'line' || kind === 'arrow') {
            if (e.shiftKey) [bx, by] = snapAngle(ax, ay, bx, by);
        } else {
            if (e.shiftKey) {
                const m = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
                bx = ax + Math.sign(bx - ax || 1) * m;
                by = ay + Math.sign(by - ay || 1) * m;
            }
            if (e.altKey) {
                ax = ax - (bx - ax);
                ay = ay - (by - ay);
            }
        }
        return [ax, ay, bx, by];
    };

    // ------------------------------------------------------------ selection / crop / redact

    const imgClamp = (p: { x: number; y: number }) => {
        const dc = docRef.current!;
        return { x: Math.max(0, Math.min(dc.width, p.x)), y: Math.max(0, Math.min(dc.height, p.y)) };
    };
    const intRect = (ax: number, ay: number, bx: number, by: number, square = false): Rect => {
        if (square) {
            const m = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
            bx = ax + Math.sign(bx - ax || 1) * m;
            by = ay + Math.sign(by - ay || 1) * m;
        }
        const dc = docRef.current!;
        const r = rectFromPoints(Math.round(ax), Math.round(ay), Math.round(bx), Math.round(by));
        return clipRect(r, dc.width, dc.height) ?? { x: Math.round(ax), y: Math.round(ay), w: 0, h: 0 };
    };

    const applyRedact = (r: Rect) => {
        const dc = docRef.current!;
        const rr = clipRect(r, dc.width, dc.height);
        if (!rr || rr.w < 2 || rr.h < 2) return;
        const s = settingsRef.current;
        const img = dc.readRegion(rr);
        const buf = { width: img.width, height: img.height, data: img.data };
        if (s.redactMode === 'pixelate') pixelate(buf, Math.max(2, s.redactStrength));
        else gaussianBlur(buf, Math.max(2, s.redactStrength));
        dc.commitPixels(s.redactMode === 'pixelate' ? 'Pixelate' : 'Blur region', rr, img);
    };

    const fillAt = (x: number, y: number) => {
        const dc = docRef.current!;
        const s = settingsRef.current;
        const color = parseHex(s.color) as RGBA | null;
        if (!color) return;
        const all = dc.readAll();
        const buf = { width: all.width, height: all.height, data: all.data };
        const fill = floodFillMask(buf, x, y, s.fillTolerance);
        if (!fill.bounds) return;
        applyFillMask(buf, fill, color, s.fillOpacity / 100);
        const r = fill.bounds;
        dc.commitPixels('Fill', r, new ImageData(extractRect(buf, r), r.w, r.h));
        setSettings({ recent: withRecent(s.recent, s.color) });
    };

    // ------------------------------------------------------------ pointer dispatch

    const stageTool = useMemo<StageTool | null>(() => {
        if (!doc || tool === 'move') return null;
        return {
            onPointerDown(p, e) {
                const dc = docRef.current;
                if (!dc) return;
                const s = settingsRef.current;
                if (tool !== 'text') commitPending();
                if ((tool === 'brush' || tool === 'pencil' || tool === 'fill' || tool === 'shape' || tool === 'text') && e.altKey) {
                    pick(p.x, p.y);
                    return;
                }
                switch (tool) {
                    case 'brush':
                    case 'pencil':
                    case 'eraser':
                        updateBrushCursor(null);
                        beginStroke(p, e);
                        break;
                    case 'fill':
                        fillAt(p.x, p.y);
                        break;
                    case 'eyedropper':
                        pick(p.x, p.y);
                        break;
                    case 'shape': {
                        const d: Drag = { kind: 'shape', ax: p.x, ay: p.y, prev: null, last: p };
                        drag.current = d;
                        dc.setComposite({ op: 'source-over', alpha: 1, blur: 0 });
                        break;
                    }
                    case 'text': {
                        if (textRef.current) {
                            commitText();
                            return;
                        }
                        if (p.x < 0 || p.y < 0 || p.x > dc.width || p.y > dc.height) return;
                        setTextDraft({ x: Math.round(p.x), y: Math.round(p.y - s.fontSize * 0.6), text: '' });
                        break;
                    }
                    case 'select': {
                        const sel = selRef.current;
                        if (sel && sel.w > 0 && sel.h > 0 && pointInRect(p.x, p.y, sel)) {
                            const floating = dc.snapshotCanvas(sel);
                            const copy = e.altKey;
                            drag.current = { kind: 'select-move', ax: p.x, ay: p.y, src: sel, dst: sel, floating, copy };
                            dc.setComposite({ op: 'source-over', alpha: 1, blur: 0, hole: copy ? null : sel });
                            dc.overlayCtx.drawImage(floating, sel.x, sel.y);
                            dc.refresh(sel);
                        } else {
                            const c = imgClamp(p);
                            drag.current = { kind: 'select-new', ax: c.x, ay: c.y, rect: null };
                            setSelection(null);
                        }
                        break;
                    }
                    case 'crop': {
                        const cr = cropRef.current ?? { x: 0, y: 0, w: dc.width, h: dc.height };
                        const sp = toScreen(p.x, p.y);
                        const h = hitHandle(cr, sp.x, sp.y);
                        if (h) drag.current = { kind: 'crop-handle', handle: h, orig: cr };
                        else if (pointInRect(p.x, p.y, cr)) drag.current = { kind: 'crop-move', ax: p.x, ay: p.y, orig: cr };
                        else {
                            const c = imgClamp(p);
                            drag.current = { kind: 'crop-new', ax: c.x, ay: c.y };
                        }
                        break;
                    }
                    case 'redact': {
                        const c = imgClamp(p);
                        drag.current = { kind: 'redact', ax: c.x, ay: c.y, rect: null };
                        break;
                    }
                }
            },
            onPointerMove(p, e) {
                const dc = docRef.current;
                if (!dc) return;
                if (stroke.current) {
                    continueStroke(e);
                    return;
                }
                const d = drag.current;
                if (!d) {
                    // Hover feedback.
                    updateBrushCursor(p);
                    if (tool === 'crop' && cropRef.current) {
                        const sp = toScreen(p.x, p.y);
                        const h = hitHandle(cropRef.current, sp.x, sp.y);
                        const c = h ? `${h === 'n' || h === 's' ? 'ns' : h === 'e' || h === 'w' ? 'ew' : h === 'ne' || h === 'sw' ? 'nesw' : 'nwse'}-resize` : pointInRect(p.x, p.y, cropRef.current) ? 'move' : 'crosshair';
                        setHoverCursor((old) => (old === c ? old : c));
                    } else if (tool === 'select') {
                        const sel = selRef.current;
                        const c = sel && pointInRect(p.x, p.y, sel) ? 'move' : 'crosshair';
                        setHoverCursor((old) => (old === c ? old : c));
                    }
                    return;
                }
                switch (d.kind) {
                    case 'shape': {
                        const [ax, ay, bx, by] = shapeEnd(d, p, e);
                        if (d.prev) dc.clearOverlay(clipRect(d.prev, dc.width, dc.height));
                        const r = drawShape(dc.overlayCtx, settingsRef.current.shape, ax, ay, bx, by);
                        dc.refresh(unionRect(d.prev, r));
                        d.prev = r;
                        d.last = p;
                        break;
                    }
                    case 'select-new': {
                        const c = imgClamp(p);
                        d.rect = intRect(d.ax, d.ay, c.x, c.y, e.shiftKey);
                        selRef.current = d.rect;
                        redraw();
                        break;
                    }
                    case 'select-move': {
                        const dx = Math.round(p.x - d.ax);
                        const dy = Math.round(p.y - d.ay);
                        const next = { ...d.src, x: d.src.x + dx, y: d.src.y + dy };
                        dc.clearOverlay(clipRect(d.dst, dc.width, dc.height));
                        dc.overlayCtx.drawImage(d.floating, next.x, next.y);
                        dc.refresh(unionRect(unionRect(d.dst, next), d.src));
                        d.dst = next;
                        selRef.current = next;
                        redraw();
                        break;
                    }
                    case 'crop-new': {
                        const c = imgClamp(p);
                        let r = intRect(d.ax, d.ay, c.x, c.y);
                        const a = cropAspectValue();
                        if (a && r.w > 0) r = dragHandle({ x: d.ax, y: d.ay, w: 1, h: 1 }, c.x >= d.ax ? (c.y >= d.ay ? 'se' : 'ne') : c.y >= d.ay ? 'sw' : 'nw', c.x, c.y, dc.width, dc.height, a);
                        if (r.w > 0 && r.h > 0) {
                            cropRef.current = r;
                            redraw();
                        }
                        break;
                    }
                    case 'crop-move':
                        cropRef.current = moveRectWithin(d.orig, p.x - d.ax, p.y - d.ay, dc.width, dc.height);
                        redraw();
                        break;
                    case 'crop-handle':
                        cropRef.current = dragHandle(d.orig, d.handle, p.x, p.y, dc.width, dc.height, cropAspectValue());
                        redraw();
                        break;
                    case 'redact': {
                        const c = imgClamp(p);
                        d.rect = intRect(d.ax, d.ay, c.x, c.y);
                        redraw();
                        break;
                    }
                }
            },
            onPointerUp(p, e) {
                const dc = docRef.current;
                if (!dc) return;
                if (stroke.current) {
                    endStroke();
                    updateBrushCursor(p);
                    return;
                }
                const d = drag.current;
                drag.current = null;
                if (!d) return;
                switch (d.kind) {
                    case 'shape': {
                        const [ax, ay, bx, by] = shapeEnd(d, p, e);
                        if (d.prev) dc.clearOverlay(clipRect(d.prev, dc.width, dc.height));
                        if (Math.hypot(bx - ax, by - ay) < 1) {
                            dc.setComposite(null);
                            dc.refresh(d.prev);
                            break;
                        }
                        const r = drawShape(dc.overlayCtx, settingsRef.current.shape, ax, ay, bx, by);
                        dc.commitOverlay('Shape', unionRect(d.prev, r)!, { op: 'source-over', alpha: 1, blur: 0 });
                        setSettings({ recent: withRecent(settingsRef.current.recent, settingsRef.current.color) });
                        break;
                    }
                    case 'select-new':
                        setSelection(d.rect && d.rect.w > 0 && d.rect.h > 0 ? d.rect : null);
                        break;
                    case 'select-move': {
                        const { src, dst, floating, copy } = d;
                        dc.setComposite(null);
                        dc.clearOverlay();
                        if (dst.x === src.x && dst.y === src.y) {
                            dc.refresh(src);
                            setSelection(src);
                            break;
                        }
                        dc.commitRegion(copy ? 'Duplicate selection' : 'Move selection', unionRect(src, dst)!, (g) => {
                            if (!copy) g.clearRect(src.x, src.y, src.w, src.h);
                            g.drawImage(floating, dst.x, dst.y);
                        });
                        dc.refresh(unionRect(src, dst));
                        setSelection(clipRect(dst, dc.width, dc.height));
                        break;
                    }
                    case 'crop-new':
                    case 'crop-move':
                    case 'crop-handle':
                        setCrop(cropRef.current);
                        break;
                    case 'redact':
                        if (d.rect) applyRedact(d.rect);
                        redraw();
                        break;
                }
            },
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doc, tool, commitPending, commitText, setSelection, setCrop, setTextDraft, setSettings, redraw]);

    // ------------------------------------------------------------ overlay (screen space)

    const drawOverlay = useCallback<DrawOverlay>(
        (ctx, view, dpr) => {
            const dc = docRef.current;
            if (!dc) return;
            const S = (x: number, y: number) => ({ x: (view.x + x * view.zoom) * dpr, y: (view.y + y * view.zoom) * dpr });
            const dashed = (r: Rect) => {
                const a = S(r.x, r.y);
                const b = S(r.x + r.w, r.y + r.h);
                const x = Math.round(a.x) + 0.5;
                const y = Math.round(a.y) + 0.5;
                const w = Math.round(b.x) - Math.round(a.x);
                const h = Math.round(b.y) - Math.round(a.y);
                ctx.save();
                ctx.lineWidth = 1;
                ctx.setLineDash([4 * dpr, 4 * dpr]);
                ctx.strokeStyle = 'rgba(255,255,255,0.95)';
                ctx.strokeRect(x, y, w, h);
                ctx.lineDashOffset = 4 * dpr;
                ctx.strokeStyle = 'rgba(0,0,0,0.85)';
                ctx.strokeRect(x, y, w, h);
                ctx.restore();
            };
            const label = (text: string, x: number, y: number) => {
                ctx.save();
                ctx.font = `${11 * dpr}px Inter, system-ui, sans-serif`;
                const w = ctx.measureText(text).width + 10 * dpr;
                const h = 18 * dpr;
                ctx.fillStyle = 'rgba(20,20,22,0.82)';
                ctx.beginPath();
                ctx.roundRect(x - w / 2, y, w, h, 4 * dpr);
                ctx.fill();
                ctx.fillStyle = 'rgba(255,255,255,0.92)';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(text, x, y + h / 2 + 0.5);
                ctx.restore();
            };

            const d = drag.current;
            const sel = selRef.current;
            if (tool !== 'crop' && sel && sel.w > 0 && sel.h > 0) {
                dashed(sel);
                if (d && (d.kind === 'select-new' || d.kind === 'select-move')) {
                    const b = S(sel.x + sel.w / 2, sel.y + sel.h);
                    label(d.kind === 'select-move' ? `${sel.x}, ${sel.y}` : `${sel.w} × ${sel.h}`, b.x, b.y + 6 * dpr);
                }
            }
            if (d?.kind === 'redact' && d.rect && d.rect.w > 0) {
                dashed(d.rect);
            }
            const cr = tool === 'crop' ? cropRef.current : null;
            if (cr) {
                const a = S(cr.x, cr.y);
                const b = S(cr.x + cr.w, cr.y + cr.h);
                const i0 = S(0, 0);
                const i1 = S(dc.width, dc.height);
                ctx.save();
                // Dim everything outside the crop box.
                ctx.fillStyle = 'rgba(0,0,0,0.55)';
                ctx.beginPath();
                ctx.rect(i0.x, i0.y, i1.x - i0.x, i1.y - i0.y);
                ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
                ctx.fill('evenodd');
                // Rule of thirds.
                ctx.strokeStyle = 'rgba(255,255,255,0.22)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                for (let i = 1; i < 3; i++) {
                    const x = Math.round(a.x + ((b.x - a.x) * i) / 3) + 0.5;
                    const y = Math.round(a.y + ((b.y - a.y) * i) / 3) + 0.5;
                    ctx.moveTo(x, a.y);
                    ctx.lineTo(x, b.y);
                    ctx.moveTo(a.x, y);
                    ctx.lineTo(b.x, y);
                }
                ctx.stroke();
                ctx.strokeStyle = 'rgba(255,255,255,0.9)';
                ctx.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x - a.x), Math.round(b.y - a.y));
                // Handles.
                const hs = 7 * dpr;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                ctx.fillStyle = '#ffffff';
                ctx.strokeStyle = 'rgba(0,0,0,0.45)';
                for (const [x, y] of [[a.x, a.y], [mx, a.y], [b.x, a.y], [b.x, my], [b.x, b.y], [mx, b.y], [a.x, b.y], [a.x, my]]) {
                    ctx.beginPath();
                    ctx.rect(Math.round(x - hs / 2) + 0.5, Math.round(y - hs / 2) + 0.5, hs, hs);
                    ctx.fill();
                    ctx.stroke();
                }
                ctx.restore();
                if (d && (d.kind === 'crop-new' || d.kind === 'crop-handle' || d.kind === 'crop-move')) label(`${cr.w} × ${cr.h}`, mx, b.y + 8 * dpr);
            }
        },
        [tool],
    );

    // ------------------------------------------------------------ commands

    const selectAll = useCallback(() => {
        const dc = docRef.current;
        if (dc) setSelection({ x: 0, y: 0, w: dc.width, h: dc.height });
    }, [setSelection]);

    const deleteSelection = useCallback(() => {
        const dc = docRef.current;
        const sel = selRef.current;
        if (!dc || !sel) return;
        dc.commitRegion('Delete', sel, (g) => g.clearRect(sel.x, sel.y, sel.w, sel.h));
    }, []);

    const cropToSelection = useCallback(() => {
        const dc = docRef.current;
        const sel = selRef.current;
        if (!dc || !sel) return;
        dc.crop(sel);
        setSelection(null);
    }, [setSelection]);

    const applyCrop = useCallback(() => {
        const dc = docRef.current;
        const cr = cropRef.current;
        if (!dc || !cr) return;
        setSelection(null);
        dc.crop(cr);
        setCrop({ x: 0, y: 0, w: dc.width, h: dc.height });
    }, [setCrop, setSelection]);

    const resetCrop = useCallback(() => {
        const dc = docRef.current;
        if (dc) setCrop({ x: 0, y: 0, w: dc.width, h: dc.height });
    }, [setCrop]);

    const snapCropPow2 = useCallback(() => {
        const dc = docRef.current;
        const cr = cropRef.current;
        if (!dc || !cr) return;
        const fit = (n: number, max: number) => {
            let p = nearestPowerOfTwo(n);
            while (p > max) p /= 2;
            return Math.max(1, p);
        };
        const w = fit(cr.w, dc.width);
        const h = fit(cr.h, dc.height);
        const cx = cr.x + cr.w / 2;
        const cy = cr.y + cr.h / 2;
        setCrop(moveRectWithin({ x: cx - w / 2, y: cy - h / 2, w, h }, 0, 0, dc.width, dc.height));
    }, [setCrop]);

    const setCropAspect = useCallback(
        (id: string) => {
            setSettings({ cropAspect: id });
            const dc = docRef.current;
            if (!dc) return;
            const a = ASPECTS.find((x) => x.id === id)?.value ?? null;
            const v = a === 'original' ? dc.width / dc.height : a;
            if (v) setCrop(fitAspect(dc.width, dc.height, v));
        },
        [setCrop, setSettings],
    );

    const hoverOff = useCallback(() => {
        if (cursorRef.current) cursorRef.current.style.opacity = '0';
    }, []);

    const cursor =
        tool === 'move'
            ? undefined
            : tool === 'text'
              ? 'text'
              : tool === 'crop' || tool === 'select'
                ? (hoverCursor ?? 'crosshair')
                : tool === 'brush' || tool === 'eraser' || tool === 'pencil'
                  ? 'crosshair'
                  : 'crosshair';

    return {
        stageTool,
        drawOverlay,
        cursor,
        cursorRef,
        selection,
        setSelection,
        crop,
        setCrop,
        applyCrop,
        resetCrop,
        snapCropPow2,
        setCropAspect,
        textDraft,
        setTextDraft,
        commitText,
        commitPending,
        selectAll,
        deleteSelection,
        cropToSelection,
        hoverOff,
    };
}
