/**
 * Pure (DOM-free) pixel helpers for the image editor: rectangles, flood fill, pixel-perfect
 * pencil lines, trimming, resampling, rotation/flip and crop / canvas-size math.
 * Everything here works on ImageData-like `{ width, height, data }` buffers so it can be unit-tested.
 */

export interface PixelBuffer {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
}

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export type RGBA = [number, number, number, number];

export function makeBuffer(width: number, height: number, fill?: RGBA): PixelBuffer {
    const data = new Uint8ClampedArray(width * height * 4);
    if (fill) for (let i = 0; i < data.length; i += 4) data.set(fill, i);
    return { width, height, data };
}

// ---------------------------------------------------------------- rectangles

export function rectFromPoints(ax: number, ay: number, bx: number, by: number): Rect {
    return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/** Expands to whole pixels and clips to the image. Returns null when empty. */
export function clipRect(r: Rect, width: number, height: number): Rect | null {
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(width, Math.ceil(r.x + r.w));
    const y1 = Math.min(height, Math.ceil(r.y + r.h));
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
    if (!a) return b;
    if (!b) return a;
    const x0 = Math.min(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const x1 = Math.max(a.x + a.w, b.x + b.w);
    const y1 = Math.max(a.y + a.h, b.y + b.h);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function inflateRect(r: Rect, by: number): Rect {
    return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

export function pointInRect(px: number, py: number, r: Rect): boolean {
    return px >= r.x && py >= r.y && px < r.x + r.w && py < r.y + r.h;
}

/** Copies a rectangle out of a buffer. */
export function extractRect(buf: PixelBuffer, r: Rect): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(r.w * r.h * 4);
    for (let y = 0; y < r.h; y++) {
        const src = ((r.y + y) * buf.width + r.x) * 4;
        out.set(buf.data.subarray(src, src + r.w * 4), y * r.w * 4);
    }
    return out;
}

/** Writes a rectangle's pixels back into a buffer. */
export function writeRect(buf: PixelBuffer, r: Rect, pixels: Uint8ClampedArray): void {
    for (let y = 0; y < r.h; y++) {
        const dst = ((r.y + y) * buf.width + r.x) * 4;
        buf.data.set(pixels.subarray(y * r.w * 4, (y + 1) * r.w * 4), dst);
    }
}

/** Smallest rectangle covering every pixel that differs between two equally sized buffers. */
export function diffRect(a: PixelBuffer, b: PixelBuffer): Rect | null {
    if (a.width !== b.width || a.height !== b.height) return { x: 0, y: 0, w: b.width, h: b.height };
    const { width, height } = a;
    let x0 = width;
    let y0 = height;
    let x1 = -1;
    let y1 = -1;
    const da = new Uint32Array(a.data.buffer, a.data.byteOffset, width * height);
    const db = new Uint32Array(b.data.buffer, b.data.byteOffset, width * height);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            if (da[row + x] !== db[row + x]) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                y1 = y;
            }
        }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ---------------------------------------------------------------- flood fill

export interface FillResult {
    /** 1 for every pixel that belongs to the filled region. */
    mask: Uint8Array;
    bounds: Rect | null;
    count: number;
}

/**
 * Contiguous (4-connected) flood fill selection starting at (sx, sy).
 * `tolerance` is 0–255 and compared against the largest channel difference (alpha included).
 */
export function floodFillMask(buf: PixelBuffer, sx: number, sy: number, tolerance: number): FillResult {
    const { width, height, data } = buf;
    const mask = new Uint8Array(width * height);
    sx = Math.floor(sx);
    sy = Math.floor(sy);
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) return { mask, bounds: null, count: 0 };
    const si = (sy * width + sx) * 4;
    const tr = data[si];
    const tg = data[si + 1];
    const tb = data[si + 2];
    const ta = data[si + 3];
    const tol = Math.max(0, Math.min(255, tolerance));
    const matches = (p: number) => {
        const i = p * 4;
        // Fully transparent pixels match each other regardless of their (meaningless) colour.
        if (ta === 0 && data[i + 3] === 0) return true;
        return Math.abs(data[i] - tr) <= tol && Math.abs(data[i + 1] - tg) <= tol && Math.abs(data[i + 2] - tb) <= tol && Math.abs(data[i + 3] - ta) <= tol;
    };
    let minX = sx;
    let maxX = sx;
    let minY = sy;
    let maxY = sy;
    let count = 0;
    // Scanline fill: far fewer stack pushes than a naive pixel stack.
    const stack: number[] = [sx, sy];
    while (stack.length) {
        const y = stack.pop()!;
        let x = stack.pop()!;
        let p = y * width + x;
        if (mask[p] || !matches(p)) continue;
        while (x > 0 && !mask[p - 1] && matches(p - 1)) {
            x--;
            p--;
        }
        let upOpen = false;
        let downOpen = false;
        while (x < width && !mask[p] && matches(p)) {
            mask[p] = 1;
            count++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (y > 0) {
                const up = p - width;
                const ok = !mask[up] && matches(up);
                if (ok && !upOpen) stack.push(x, y - 1);
                upOpen = ok;
            }
            if (y < height - 1) {
                const dn = p + width;
                const ok = !mask[dn] && matches(dn);
                if (ok && !downOpen) stack.push(x, y + 1);
                downOpen = ok;
            }
            x++;
            p++;
        }
    }
    return { mask, bounds: count ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null, count };
}

/** Paints `color` (straight alpha, source-over) into every masked pixel of `buf` inside `bounds`. */
export function applyFillMask(buf: PixelBuffer, fill: FillResult, color: RGBA, opacity = 1): void {
    if (!fill.bounds) return;
    const { x, y, w, h } = fill.bounds;
    const a = (color[3] / 255) * opacity;
    for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
            const p = yy * buf.width + xx;
            if (!fill.mask[p]) continue;
            const i = p * 4;
            if (a >= 1) {
                buf.data[i] = color[0];
                buf.data[i + 1] = color[1];
                buf.data[i + 2] = color[2];
                buf.data[i + 3] = 255;
                continue;
            }
            const da = buf.data[i + 3] / 255;
            const oa = a + da * (1 - a);
            if (oa <= 0) continue;
            for (let c = 0; c < 3; c++) buf.data[i + c] = (color[c] * a + buf.data[i + c] * da * (1 - a)) / oa;
            buf.data[i + 3] = oa * 255;
        }
    }
}

// ---------------------------------------------------------------- lines

/** Integer pixels of a line from (x0,y0) to (x1,y1), both inclusive. */
export function bresenham(x0: number, y0: number, x1: number, y1: number): [number, number][] {
    x0 = Math.floor(x0);
    y0 = Math.floor(y0);
    x1 = Math.floor(x1);
    y1 = Math.floor(y1);
    const out: [number, number][] = [];
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
        out.push([x0, y0]);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x0 += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y0 += sy;
        }
    }
    return out;
}

/**
 * "Pixel perfect" filter used by pixel-art tools: removes the corner pixel of every L-shaped
 * step so 1px freehand lines have no doubled pixels.
 */
export function pixelPerfect(points: [number, number][]): [number, number][] {
    const out: [number, number][] = [];
    for (const p of points) {
        const last = out[out.length - 1];
        if (last && last[0] === p[0] && last[1] === p[1]) continue;
        out.push(p);
        if (out.length >= 3 && isLCorner(out[out.length - 3], out[out.length - 2], out[out.length - 1])) out.splice(out.length - 2, 1);
    }
    return out;
}

export function isLCorner(a: [number, number], b: [number, number], c: [number, number]): boolean {
    return (a[0] === b[0] || a[1] === b[1]) && (c[0] === b[0] || c[1] === b[1]) && a[0] !== c[0] && a[1] !== c[1];
}

/** Evenly spaced points between two positions (exclusive of the start), for stamping brushes. */
export function interpolate(ax: number, ay: number, bx: number, by: number, spacing: number): [number, number][] {
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(d / Math.max(0.25, spacing)));
    const out: [number, number][] = [];
    for (let i = 1; i <= n; i++) out.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
    return out;
}

/** Constrains a drag vector to 45° steps (Shift while drawing lines). */
export function snapAngle(ax: number, ay: number, bx: number, by: number): [number, number] {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return [ax + Math.cos(ang) * len, ay + Math.sin(ang) * len];
}

// ---------------------------------------------------------------- trim / transforms

/** Bounds of all pixels with alpha > threshold, or null when the image is fully transparent. */
export function opaqueBounds(buf: PixelBuffer, threshold = 0): Rect | null {
    const { width, height, data } = buf;
    let x0 = width;
    let y0 = height;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < height; y++) {
        let rowHit = false;
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] > threshold) {
                rowHit = true;
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
            }
        }
        if (rowHit) {
            if (y < y0) y0 = y;
            y1 = y;
        }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function rotateBuffer(buf: PixelBuffer, dir: 'cw' | 'ccw'): PixelBuffer {
    const { width: w, height: h, data } = buf;
    const out = new Uint8ClampedArray(data.length);
    const s = new Uint32Array(data.buffer, data.byteOffset, w * h);
    const d = new Uint32Array(out.buffer);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            // cw: (x, y) → (h-1-y, x) in a h×w image
            const nx = dir === 'cw' ? h - 1 - y : y;
            const ny = dir === 'cw' ? x : w - 1 - x;
            d[ny * h + nx] = s[y * w + x];
        }
    }
    return { width: h, height: w, data: out };
}

export function flipBuffer(buf: PixelBuffer, axis: 'h' | 'v'): PixelBuffer {
    const { width: w, height: h, data } = buf;
    const out = new Uint8ClampedArray(data.length);
    const s = new Uint32Array(data.buffer, data.byteOffset, w * h);
    const d = new Uint32Array(out.buffer);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[axis === 'h' ? y * w + (w - 1 - x) : (h - 1 - y) * w + x] = s[y * w + x];
    return { width: w, height: h, data: out };
}

export type Resample = 'nearest' | 'bilinear' | 'high';

/** CPU resampler (nearest / bilinear). The editor uses canvas smoothing for 'high'. */
export function resampleBuffer(buf: PixelBuffer, nw: number, nh: number, mode: 'nearest' | 'bilinear'): PixelBuffer {
    const out = new Uint8ClampedArray(nw * nh * 4);
    const { width: w, height: h, data } = buf;
    const sx = w / nw;
    const sy = h / nh;
    for (let y = 0; y < nh; y++) {
        for (let x = 0; x < nw; x++) {
            const o = (y * nw + x) * 4;
            if (mode === 'nearest') {
                const ix = Math.min(w - 1, Math.floor((x + 0.5) * sx));
                const iy = Math.min(h - 1, Math.floor((y + 0.5) * sy));
                const i = (iy * w + ix) * 4;
                out[o] = data[i];
                out[o + 1] = data[i + 1];
                out[o + 2] = data[i + 2];
                out[o + 3] = data[i + 3];
                continue;
            }
            const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5));
            const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5));
            const x0 = Math.floor(fx);
            const y0 = Math.floor(fy);
            const x1 = Math.min(w - 1, x0 + 1);
            const y1 = Math.min(h - 1, y0 + 1);
            const tx = fx - x0;
            const ty = fy - y0;
            const i00 = (y0 * w + x0) * 4;
            const i10 = (y0 * w + x1) * 4;
            const i01 = (y1 * w + x0) * 4;
            const i11 = (y1 * w + x1) * 4;
            // Premultiplied interpolation so transparent pixels don't bleed dark fringes.
            const a00 = data[i00 + 3];
            const a10 = data[i10 + 3];
            const a01 = data[i01 + 3];
            const a11 = data[i11 + 3];
            const w00 = (1 - tx) * (1 - ty);
            const w10 = tx * (1 - ty);
            const w01 = (1 - tx) * ty;
            const w11 = tx * ty;
            const a = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
            out[o + 3] = a;
            if (a > 0) {
                for (let c = 0; c < 3; c++) {
                    out[o + c] = (data[i00 + c] * a00 * w00 + data[i10 + c] * a10 * w10 + data[i01 + c] * a01 * w01 + data[i11 + c] * a11 * w11) / a;
                }
            }
        }
    }
    return { width: nw, height: nh, data: out };
}

// ---------------------------------------------------------------- crop / canvas math

export type Anchor = 'tl' | 't' | 'tr' | 'l' | 'c' | 'r' | 'bl' | 'b' | 'br';
export const ANCHORS: Anchor[] = ['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br'];

/** Where the old image lands inside a new canvas of `nw × nh` for a given anchor. */
export function anchorOffset(w: number, h: number, nw: number, nh: number, anchor: Anchor): { x: number; y: number } {
    const col = anchor.includes('l') ? 0 : anchor.includes('r') ? 2 : 1;
    const row = anchor.startsWith('t') ? 0 : anchor.startsWith('b') ? 2 : 1;
    return { x: col === 0 ? 0 : col === 2 ? nw - w : Math.round((nw - w) / 2), y: row === 0 ? 0 : row === 2 ? nh - h : Math.round((nh - h) / 2) };
}

export function isPowerOfTwo(n: number): boolean {
    return n > 0 && (n & (n - 1)) === 0;
}

export function nearestPowerOfTwo(n: number): number {
    if (n <= 1) return 1;
    const lo = 2 ** Math.floor(Math.log2(n));
    const hi = lo * 2;
    return n - lo <= hi - n ? lo : hi;
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * Resizes `r` by dragging `handle` to (px, py), keeping `aspect` (w/h) when given and
 * clamping to the image. Returns an integer rectangle at least 1×1.
 */
export function dragHandle(r: Rect, handle: Handle, px: number, py: number, width: number, height: number, aspect: number | null): Rect {
    let x0 = r.x;
    let y0 = r.y;
    let x1 = r.x + r.w;
    let y1 = r.y + r.h;
    px = Math.max(0, Math.min(width, Math.round(px)));
    py = Math.max(0, Math.min(height, Math.round(py)));
    if (handle.includes('w')) x0 = Math.min(px, x1 - 1);
    if (handle.includes('e')) x1 = Math.max(px, x0 + 1);
    if (handle.includes('n')) y0 = Math.min(py, y1 - 1);
    if (handle.includes('s')) y1 = Math.max(py, y0 + 1);
    let out: Rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    if (aspect) {
        const horizontalOnly = handle === 'e' || handle === 'w';
        const verticalOnly = handle === 'n' || handle === 's';
        let w = out.w;
        let h = out.h;
        if (horizontalOnly) h = w / aspect;
        else if (verticalOnly) w = h * aspect;
        else if (w / h > aspect) h = w / aspect;
        else w = h * aspect;
        // Fit inside the image while keeping the opposite edge fixed.
        const maxW = handle.includes('w') ? x1 : width - x0;
        const maxH = handle.includes('n') ? y1 : height - y0;
        const k = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * k));
        h = Math.max(1, Math.round(h * k));
        const nx = handle.includes('w') ? x1 - w : x0;
        const ny = handle.includes('n') ? y1 - h : y0;
        out = { x: nx, y: ny, w, h };
    }
    return out;
}

/** Largest centred rectangle of the given aspect that fits the image. */
export function fitAspect(width: number, height: number, aspect: number): Rect {
    let w = width;
    let h = Math.round(width / aspect);
    if (h > height) {
        h = height;
        w = Math.round(height * aspect);
    }
    return { x: Math.floor((width - w) / 2), y: Math.floor((height - h) / 2), w, h };
}

/** Moves a rect by (dx, dy) without leaving the image. */
export function moveRectWithin(r: Rect, dx: number, dy: number, width: number, height: number): Rect {
    return { ...r, x: Math.max(0, Math.min(width - r.w, Math.round(r.x + dx))), y: Math.max(0, Math.min(height - r.h, Math.round(r.y + dy))) };
}

// ---------------------------------------------------------------- colour

export function parseHex(hex: string): RGBA | null {
    const m = /^#?([0-9a-f]{3,8})$/i.exec(hex.trim());
    if (!m) return null;
    let s = m[1];
    if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join('');
    if (s.length !== 6 && s.length !== 8) return null;
    const n = (i: number) => parseInt(s.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), s.length === 8 ? n(6) : 255];
}

export function rgbaToHex(c: RGBA, withAlpha = false): string {
    const h = (n: number) => Math.round(n).toString(16).padStart(2, '0');
    return `#${h(c[0])}${h(c[1])}${h(c[2])}${withAlpha && c[3] < 255 ? h(c[3]) : ''}`;
}
