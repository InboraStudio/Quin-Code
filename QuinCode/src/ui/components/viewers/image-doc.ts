/**
 * The editable image document: a base bitmap, an in-progress overlay (current stroke, shape,
 * floating selection…) and the composited view canvas that the stage displays.
 *
 * History is memory-aware: brush strokes, fills, etc. store only the pixels of the region they
 * touched (before + after), rotations/flips store nothing (they are invertible), and large
 * snapshots are PNG-compressed in the background so 50+ steps on a 4K image stay cheap.
 */
import { EditHistory, SavePoint, type HistoryEntry } from './image-history';
import { anchorOffset, clipRect, type Anchor, type Rect, type Resample, type RGBA } from './image-tools';

export type TransformOp = 'cw' | 'ccw' | 'flipH' | 'flipV';

const COMPRESS_THRESHOLD = 1 << 20; // patches larger than 1 MB get PNG-compressed when idle

function newCanvas(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    return c;
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
    return c.getContext('2d')!;
}

/** A pixel rectangle held raw, or PNG-compressed once it has been idle for a while. */
class PixelSnapshot {
    private raw: ImageData | null;
    private blob: Blob | null = null;
    private compressing = false;
    readonly width: number;
    readonly height: number;

    constructor(data: ImageData) {
        this.raw = data;
        this.width = data.width;
        this.height = data.height;
    }

    bytes(): number {
        return this.raw ? this.raw.data.byteLength : (this.blob?.size ?? 0);
    }

    async get(): Promise<ImageData> {
        if (this.raw) return this.raw;
        const bmp = await createImageBitmap(this.blob!, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        const c = newCanvas(this.width, this.height);
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(bmp, 0, 0);
        bmp.close();
        return g.getImageData(0, 0, this.width, this.height);
    }

    /** Synchronous access when the pixels are still raw (null once compressed). */
    peek(): ImageData | null {
        return this.raw;
    }

    async compress(): Promise<void> {
        if (!this.raw || this.compressing || this.raw.data.byteLength < COMPRESS_THRESHOLD) return;
        this.compressing = true;
        try {
            const c = newCanvas(this.width, this.height);
            ctx2d(c).putImageData(this.raw, 0, 0);
            this.blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png'));
            this.raw = null;
        } catch {
            /* keep raw */
        } finally {
            this.compressing = false;
        }
    }
}

type Entry = HistoryEntry &
    (
        | { kind: 'patch'; rect: Rect; before: PixelSnapshot; after: PixelSnapshot }
        | { kind: 'transform'; op: TransformOp }
        | { kind: 'replace'; before: PixelSnapshot; after: PixelSnapshot }
    );

/** How the overlay is composited over the base while a tool is active. */
export interface CompositeMode {
    op: GlobalCompositeOperation;
    alpha: number;
    /** Softness in image px (canvas blur filter on the overlay). */
    blur: number;
    /** Area of the base hidden while previewing (e.g. a selection being moved). */
    hole?: Rect | null;
}

export interface DocState {
    revision: number;
    width: number;
    height: number;
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string | null;
    redoLabel: string | null;
    dirty: boolean;
    busy: boolean;
}

export class ImageDoc {
    width: number;
    height: number;
    readonly base: HTMLCanvasElement;
    readonly overlay: HTMLCanvasElement;
    readonly view: HTMLCanvasElement;
    private bctx: CanvasRenderingContext2D;
    private octx: CanvasRenderingContext2D;
    private vctx: CanvasRenderingContext2D;
    private composite: CompositeMode | null = null;
    private history = new EditHistory<Entry>({ maxEntries: 100, maxBytes: 768 * 1024 * 1024 });
    private savePoint = new SavePoint();
    private listeners = new Set<() => void>();
    private state: DocState;
    private revision = 0;
    private pending = 0;
    private queue: Promise<void> = Promise.resolve();
    private compressTimer: ReturnType<typeof setTimeout> | null = null;
    /** Called whenever the view canvas changed (the stage schedules a redraw). */
    onDisplay: (() => void) | null = null;

    constructor(source: CanvasImageSource, width: number, height: number) {
        this.width = width;
        this.height = height;
        this.base = newCanvas(width, height);
        this.overlay = newCanvas(width, height);
        this.view = newCanvas(width, height);
        this.bctx = ctx2d(this.base);
        this.octx = ctx2d(this.overlay);
        this.vctx = ctx2d(this.view);
        this.bctx.drawImage(source, 0, 0, width, height);
        this.state = this.computeState();
        this.refresh();
    }

    // ------------------------------------------------------------ subscription (useSyncExternalStore)

    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => void this.listeners.delete(fn);
    };
    getState = (): DocState => this.state;

    private computeState(): DocState {
        return {
            revision: this.revision,
            width: this.width,
            height: this.height,
            canUndo: this.history.canUndo,
            canRedo: this.history.canRedo,
            undoLabel: this.history.nextUndo?.label ?? null,
            redoLabel: this.history.nextRedo?.label ?? null,
            dirty: this.savePoint.dirty,
            busy: this.pending > 0,
        };
    }

    private emit() {
        this.revision++;
        this.state = this.computeState();
        for (const l of this.listeners) l();
    }

    // ------------------------------------------------------------ display

    get overlayCtx(): CanvasRenderingContext2D {
        return this.octx;
    }
    get baseCtx(): CanvasRenderingContext2D {
        return this.bctx;
    }

    setComposite(mode: CompositeMode | null) {
        this.composite = mode;
    }

    private drawComposite(g: CanvasRenderingContext2D, r: Rect, mode: CompositeMode) {
        g.save();
        g.globalAlpha = mode.alpha;
        g.globalCompositeOperation = mode.op;
        if (mode.blur > 0.3) {
            // Read a margin around the rect so the blur sees the neighbouring stroke pixels.
            const m = Math.ceil(mode.blur * 3);
            const src = clipRect({ x: r.x - m, y: r.y - m, w: r.w + m * 2, h: r.h + m * 2 }, this.width, this.height)!;
            g.filter = `blur(${mode.blur}px)`;
            g.drawImage(this.overlay, src.x, src.y, src.w, src.h, src.x, src.y, src.w, src.h);
        } else {
            g.drawImage(this.overlay, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
        }
        g.restore();
    }

    /** Re-composites the view canvas inside `rect` (whole image by default). */
    refresh(rect?: Rect | null) {
        const r = rect ? clipRect(rect, this.width, this.height) : { x: 0, y: 0, w: this.width, h: this.height };
        if (!r) return;
        const g = this.vctx;
        g.save();
        g.beginPath();
        g.rect(r.x, r.y, r.w, r.h);
        g.clip();
        g.clearRect(r.x, r.y, r.w, r.h);
        g.drawImage(this.base, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
        const mode = this.composite;
        if (mode) {
            if (mode.hole) g.clearRect(mode.hole.x, mode.hole.y, mode.hole.w, mode.hole.h);
            this.drawComposite(g, r, mode);
        }
        g.restore();
        this.onDisplay?.();
    }

    clearOverlay(rect?: Rect | null) {
        if (rect) this.octx.clearRect(rect.x, rect.y, rect.w, rect.h);
        else this.octx.clearRect(0, 0, this.width, this.height);
    }

    // ------------------------------------------------------------ pixel access

    readRegion(r: Rect): ImageData {
        return this.bctx.getImageData(r.x, r.y, r.w, r.h);
    }
    readAll(): ImageData {
        return this.readRegion({ x: 0, y: 0, w: this.width, h: this.height });
    }
    sample(x: number, y: number): RGBA | null {
        const px = Math.floor(x);
        const py = Math.floor(y);
        if (px < 0 || py < 0 || px >= this.width || py >= this.height) return null;
        const d = this.bctx.getImageData(px, py, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
    }
    /** Copy of the base (optionally a region) as a standalone canvas. */
    snapshotCanvas(r?: Rect): HTMLCanvasElement {
        const rr = r ?? { x: 0, y: 0, w: this.width, h: this.height };
        const c = newCanvas(rr.w, rr.h);
        ctx2d(c).drawImage(this.base, rr.x, rr.y, rr.w, rr.h, 0, 0, rr.w, rr.h);
        return c;
    }

    // ------------------------------------------------------------ editing

    private record(entry: Entry) {
        const evicted = this.history.push(entry);
        this.savePoint.push();
        this.savePoint.evicted(evicted.length, this.history.undoCount);
        this.scheduleCompress();
        this.emit();
    }

    /** Applies `mutate` to the base inside `rect` and records it as one undo step. */
    commitRegion(label: string, rect: Rect, mutate: (g: CanvasRenderingContext2D) => void): boolean {
        const r = clipRect(rect, this.width, this.height);
        if (!r) return false;
        const before = this.readRegion(r);
        this.bctx.save();
        this.bctx.beginPath();
        this.bctx.rect(r.x, r.y, r.w, r.h);
        this.bctx.clip();
        mutate(this.bctx);
        this.bctx.restore();
        const after = this.readRegion(r);
        this.record(this.patchEntry(label, r, before, after));
        this.refresh(r);
        return true;
    }

    /** Writes raw pixels at rect.x/rect.y and records the change. */
    commitPixels(label: string, rect: Rect, pixels: ImageData): void {
        const before = this.readRegion(rect);
        this.bctx.putImageData(pixels, rect.x, rect.y);
        this.record(this.patchEntry(label, rect, before, pixels));
        this.refresh(rect);
    }

    /** Composites the overlay onto the base inside `rect` (stroke commit) and clears it. */
    commitOverlay(label: string, rect: Rect, mode: CompositeMode): boolean {
        const r = clipRect(rect, this.width, this.height);
        this.composite = null;
        if (!r) {
            this.clearOverlay();
            return false;
        }
        const ok = this.commitRegion(label, r, (g) => this.drawComposite(g, r, mode));
        this.clearOverlay(r);
        this.refresh(r);
        return ok;
    }

    private patchEntry(label: string, rect: Rect, before: ImageData, after: ImageData): Entry {
        const b = new PixelSnapshot(before);
        const a = new PixelSnapshot(after);
        return { kind: 'patch', label, rect, before: b, after: a, bytes: () => b.bytes() + a.bytes() };
    }

    private resizeCanvases(w: number, h: number) {
        this.width = w;
        this.height = h;
        for (const c of [this.base, this.overlay, this.view]) {
            c.width = w;
            c.height = h;
        }
    }

    private drawTransformed(src: HTMLCanvasElement, op: TransformOp) {
        const w = src.width;
        const h = src.height;
        const rot = op === 'cw' || op === 'ccw';
        this.resizeCanvases(rot ? h : w, rot ? w : h);
        const g = this.bctx;
        g.save();
        if (op === 'cw') g.setTransform(0, 1, -1, 0, h, 0);
        else if (op === 'ccw') g.setTransform(0, -1, 1, 0, 0, w);
        else if (op === 'flipH') g.setTransform(-1, 0, 0, 1, w, 0);
        else g.setTransform(1, 0, 0, -1, 0, h);
        g.drawImage(src, 0, 0);
        g.restore();
    }

    private applyTransform(op: TransformOp) {
        const copy = this.snapshotCanvas();
        this.drawTransformed(copy, op);
        this.clearOverlay();
        this.refresh();
    }

    transform(op: TransformOp) {
        this.applyTransform(op);
        this.record({ kind: 'transform', op, label: TRANSFORM_LABELS[op], bytes: () => 0 });
    }

    /** Replaces the whole image (crop, resize, canvas size, trim, adjustments…). */
    replace(label: string, next: HTMLCanvasElement | ImageData) {
        const before = new PixelSnapshot(this.readAll());
        if (next instanceof ImageData) {
            this.resizeCanvases(next.width, next.height);
            this.bctx.putImageData(next, 0, 0);
        } else {
            this.resizeCanvases(next.width, next.height);
            this.bctx.drawImage(next, 0, 0);
        }
        const after = new PixelSnapshot(this.readAll());
        this.record({ kind: 'replace', label, before, after, bytes: () => before.bytes() + after.bytes() });
        this.refresh();
    }

    crop(r: Rect) {
        const rr = clipRect(r, this.width, this.height);
        if (!rr || (rr.w === this.width && rr.h === this.height && rr.x === 0 && rr.y === 0)) return;
        this.replace('Crop', this.snapshotCanvas(rr));
    }

    resize(w: number, h: number, mode: Resample) {
        w = Math.max(1, Math.round(w));
        h = Math.max(1, Math.round(h));
        if (w === this.width && h === this.height) return;
        this.replace('Resize image', resampleCanvas(this.base, w, h, mode));
    }

    canvasSize(w: number, h: number, anchor: Anchor, fill?: string) {
        w = Math.max(1, Math.round(w));
        h = Math.max(1, Math.round(h));
        if (w === this.width && h === this.height) return;
        const c = newCanvas(w, h);
        const g = ctx2d(c);
        if (fill) {
            g.fillStyle = fill;
            g.fillRect(0, 0, w, h);
        }
        const o = anchorOffset(this.width, this.height, w, h, anchor);
        g.drawImage(this.base, o.x, o.y);
        this.replace('Canvas size', c);
    }

    // ------------------------------------------------------------ undo / redo

    private run(fn: () => Promise<void>): Promise<void> {
        this.pending++;
        this.state = this.computeState();
        const p = this.queue.then(fn).finally(() => {
            this.pending--;
            this.emit();
        });
        this.queue = p.catch(() => undefined);
        return p;
    }

    undo(): Promise<void> {
        return this.run(async () => {
            const e = this.history.undo();
            if (!e) return;
            this.savePoint.undo();
            await this.revert(e, true);
        });
    }

    redo(): Promise<void> {
        return this.run(async () => {
            const e = this.history.redo();
            if (!e) return;
            this.savePoint.redo();
            await this.revert(e, false);
        });
    }

    private async revert(e: Entry, undo: boolean) {
        this.composite = null;
        this.clearOverlay();
        if (e.kind === 'patch') {
            const px = await (undo ? e.before : e.after).get();
            this.bctx.putImageData(px, e.rect.x, e.rect.y);
            this.refresh(e.rect);
        } else if (e.kind === 'transform') {
            this.applyTransform(undo ? INVERSE[e.op] : e.op);
        } else {
            const px = await (undo ? e.before : e.after).get();
            this.resizeCanvases(px.width, px.height);
            this.bctx.putImageData(px, 0, 0);
            this.refresh();
        }
    }

    private scheduleCompress() {
        if (this.compressTimer) clearTimeout(this.compressTimer);
        this.compressTimer = setTimeout(() => {
            this.compressTimer = null;
            void (async () => {
                // Keep the 3 newest steps raw for instant undo; compress the rest.
                const list = this.history.entries();
                for (let i = 0; i < list.length - 3; i++) {
                    const e = list[i];
                    if (e.kind === 'patch' || e.kind === 'replace') {
                        await e.before.compress();
                        await e.after.compress();
                    }
                }
                this.history.trim();
            })();
        }, 1500);
    }

    // ------------------------------------------------------------ save state

    markSaved() {
        this.savePoint.markSaved();
        this.emit();
    }

    /** Bytes held by the undo history (for diagnostics). */
    historyBytes(): number {
        return this.history.bytes();
    }

    dispose() {
        if (this.compressTimer) clearTimeout(this.compressTimer);
        this.history.clear();
        this.listeners.clear();
        this.onDisplay = null;
        // Release GPU memory eagerly.
        for (const c of [this.base, this.overlay, this.view]) {
            c.width = 1;
            c.height = 1;
        }
    }
}

const TRANSFORM_LABELS: Record<TransformOp, string> = { cw: 'Rotate 90° CW', ccw: 'Rotate 90° CCW', flipH: 'Flip horizontal', flipV: 'Flip vertical' };
const INVERSE: Record<TransformOp, TransformOp> = { cw: 'ccw', ccw: 'cw', flipH: 'flipH', flipV: 'flipV' };

/**
 * Resamples a canvas. 'nearest' keeps pixel art crisp; 'bilinear' is the plain canvas filter;
 * 'high' halves repeatedly before the final step so large downscales don't alias.
 */
export function resampleCanvas(src: HTMLCanvasElement, w: number, h: number, mode: Resample): HTMLCanvasElement {
    if (mode === 'high') {
        let cur = src;
        while (cur.width / 2 >= w && cur.height / 2 >= h) {
            const half = newCanvas(Math.round(cur.width / 2), Math.round(cur.height / 2));
            const g = ctx2d(half);
            g.imageSmoothingQuality = 'high';
            g.drawImage(cur, 0, 0, half.width, half.height);
            cur = half;
        }
        src = cur;
    }
    const out = newCanvas(w, h);
    const g = ctx2d(out);
    g.imageSmoothingEnabled = mode !== 'nearest';
    g.imageSmoothingQuality = mode === 'high' ? 'high' : 'low';
    g.drawImage(src, 0, 0, w, h);
    return out;
}
