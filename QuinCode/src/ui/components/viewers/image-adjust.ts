/**
 * Colour adjustments and filters on raw RGBA pixel data (DOM-free; shared by the preview,
 * the full-resolution worker pass and the unit tests).
 *
 * Pipeline per pixel: exposure + temperature (channel gains) → saturation → hue rotation →
 * grayscale / sepia blends (all folded into one 3×3 matrix) → contrast, brightness, gamma,
 * invert and posterize (folded into one 256-entry LUT). Blur and sharpen run afterwards.
 */
import type { PixelBuffer, Rect } from './image-tools';

export interface AdjustParams {
    /** -100..100 */
    brightness: number;
    /** -100..100 */
    contrast: number;
    /** -100..100 */
    saturation: number;
    /** degrees, -180..180 */
    hue: number;
    /** stops, -3..3 */
    exposure: number;
    /** 0.2..3 (1 = neutral) */
    gamma: number;
    /** -100 (cool) .. 100 (warm) */
    temperature: number;
    invert: boolean;
    /** 0..100 */
    grayscale: number;
    /** 0..100 */
    sepia: number;
    /** 0 = off, otherwise 2..32 levels per channel */
    posterize: number;
    /** 0..100 */
    sharpen: number;
    /** radius in px, 0..50 */
    blur: number;
}

export const DEFAULT_ADJUST: AdjustParams = {
    brightness: 0,
    contrast: 0,
    saturation: 0,
    hue: 0,
    exposure: 0,
    gamma: 1,
    temperature: 0,
    invert: false,
    grayscale: 0,
    sepia: 0,
    posterize: 0,
    sharpen: 0,
    blur: 0,
};

export function isIdentity(p: AdjustParams): boolean {
    return (Object.keys(DEFAULT_ADJUST) as (keyof AdjustParams)[]).every((k) => p[k] === DEFAULT_ADJUST[k]);
}

type Mat3 = [number, number, number, number, number, number, number, number, number];
const I3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function mul(a: Mat3, b: Mat3): Mat3 {
    // a · b (apply b first, then a)
    const o = new Array(9) as Mat3;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
}

function lerpMat(a: Mat3, b: Mat3, t: number): Mat3 {
    return a.map((v, i) => v + (b[i] - v) * t) as Mat3;
}

// Rec. 709 luma, as used by the CSS/SVG filter spec.
const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;

export function saturationMatrix(s: number): Mat3 {
    return [
        LR + (1 - LR) * s, LG - LG * s, LB - LB * s,
        LR - LR * s, LG + (1 - LG) * s, LB - LB * s,
        LR - LR * s, LG - LG * s, LB + (1 - LB) * s,
    ];
}

export function hueMatrix(deg: number): Mat3 {
    const a = (deg * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
    ];
}

const SEPIA: Mat3 = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];

export function colorMatrix(p: AdjustParams): Mat3 {
    const gain = 2 ** p.exposure;
    const t = p.temperature / 100;
    let m: Mat3 = [gain * (1 + 0.18 * t), 0, 0, 0, gain * (1 + 0.03 * t), 0, 0, 0, gain * (1 - 0.18 * t)];
    if (p.saturation) m = mul(saturationMatrix(1 + p.saturation / 100), m);
    if (p.hue) m = mul(hueMatrix(p.hue), m);
    if (p.grayscale) m = mul(lerpMat(I3, saturationMatrix(0), p.grayscale / 100), m);
    if (p.sepia) m = mul(lerpMat(I3, SEPIA, p.sepia / 100), m);
    return m;
}

export function toneLut(p: AdjustParams): Uint8ClampedArray {
    const lut = new Uint8ClampedArray(256);
    const c = p.contrast * 2.55;
    const cf = (259 * (c + 255)) / (255 * (259 - c));
    const b = p.brightness * 1.28;
    const g = 1 / Math.max(0.01, p.gamma);
    const levels = p.posterize >= 2 ? Math.round(p.posterize) : 0;
    for (let i = 0; i < 256; i++) {
        let v = cf * (i - 128) + 128 + b;
        v = Math.max(0, Math.min(255, v));
        if (g !== 1) v = 255 * (v / 255) ** g;
        if (p.invert) v = 255 - v;
        if (levels) v = (Math.round((v / 255) * (levels - 1)) * 255) / (levels - 1);
        lut[i] = v;
    }
    return lut;
}

/**
 * Returns a new buffer with the adjustments applied. `scale` (≤ 1) shrinks radius-based
 * filters for downscaled previews so they look like the full-resolution result.
 */
export function applyAdjustments(src: PixelBuffer, p: AdjustParams, scale = 1): PixelBuffer {
    const out: PixelBuffer = { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
    const m = colorMatrix(p);
    const identityMatrix = m.every((v, i) => Math.abs(v - I3[i]) < 1e-9);
    const lut = toneLut(p);
    const identityLut = lut.every((v, i) => v === i);
    const d = out.data;
    if (!identityMatrix || !identityLut) {
        for (let i = 0; i < d.length; i += 4) {
            let r = d[i];
            let g = d[i + 1];
            let b = d[i + 2];
            if (!identityMatrix) {
                const nr = m[0] * r + m[1] * g + m[2] * b;
                const ng = m[3] * r + m[4] * g + m[5] * b;
                const nb = m[6] * r + m[7] * g + m[8] * b;
                r = nr < 0 ? 0 : nr > 255 ? 255 : nr + 0.5;
                g = ng < 0 ? 0 : ng > 255 ? 255 : ng + 0.5;
                b = nb < 0 ? 0 : nb > 255 ? 255 : nb + 0.5;
            }
            d[i] = lut[r | 0];
            d[i + 1] = lut[g | 0];
            d[i + 2] = lut[b | 0];
        }
    }
    if (p.blur > 0) gaussianBlur(out, p.blur * scale);
    if (p.sharpen > 0) sharpen(out, p.sharpen / 100);
    return out;
}

// ---------------------------------------------------------------- convolution filters

/** Box sizes for a 3-pass box blur approximating a gaussian with the given sigma. */
function boxesForGauss(sigma: number, n = 3): number[] {
    const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
    let wl = Math.floor(wIdeal);
    if (wl % 2 === 0) wl--;
    const wu = wl + 2;
    const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
    const m = Math.round(mIdeal);
    return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

function boxBlurH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
    const iarr = 1 / (r + r + 1);
    for (let y = 0; y < h; y++) {
        for (let c = 0; c < 4; c++) {
            const row = y * w;
            const first = src[row * 4 + c];
            const last = src[(row + w - 1) * 4 + c];
            let val = (r + 1) * first;
            for (let j = 0; j < r; j++) val += src[(row + Math.min(j, w - 1)) * 4 + c];
            for (let x = 0; x < w; x++) {
                const add = x + r < w ? src[(row + x + r) * 4 + c] : last;
                val += add;
                dst[(row + x) * 4 + c] = val * iarr;
                const sub = x - r >= 0 ? src[(row + x - r) * 4 + c] : first;
                val -= sub;
            }
        }
    }
}

function boxBlurV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number) {
    const iarr = 1 / (r + r + 1);
    for (let x = 0; x < w; x++) {
        for (let c = 0; c < 4; c++) {
            const first = src[x * 4 + c];
            const last = src[((h - 1) * w + x) * 4 + c];
            let val = (r + 1) * first;
            for (let j = 0; j < r; j++) val += src[(Math.min(j, h - 1) * w + x) * 4 + c];
            for (let y = 0; y < h; y++) {
                const add = y + r < h ? src[((y + r) * w + x) * 4 + c] : last;
                val += add;
                dst[(y * w + x) * 4 + c] = val * iarr;
                const sub = y - r >= 0 ? src[((y - r) * w + x) * 4 + c] : first;
                val -= sub;
            }
        }
    }
}

function toPremultiplied(d: Uint8ClampedArray): Float32Array {
    const f = new Float32Array(d.length);
    for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3] / 255;
        f[i] = d[i] * a;
        f[i + 1] = d[i + 1] * a;
        f[i + 2] = d[i + 2] * a;
        f[i + 3] = d[i + 3];
    }
    return f;
}

function fromPremultiplied(f: Float32Array, d: Uint8ClampedArray) {
    for (let i = 0; i < d.length; i += 4) {
        const a = f[i + 3];
        d[i + 3] = a;
        if (a > 0) {
            const k = 255 / a;
            d[i] = f[i] * k;
            d[i + 1] = f[i + 1] * k;
            d[i + 2] = f[i + 2] * k;
        }
    }
}

function blurFloat(f: Float32Array, w: number, h: number, sigma: number): Float32Array {
    let a = f;
    let b = new Float32Array(f.length);
    for (const size of boxesForGauss(sigma)) {
        const r = (size - 1) / 2;
        if (r < 1) continue;
        boxBlurH(a, b, w, h, r);
        boxBlurV(b, a, w, h, r);
    }
    return a;
}

/** In-place gaussian-ish blur (premultiplied alpha, edge clamped). */
export function gaussianBlur(buf: PixelBuffer, radius: number): void {
    const sigma = radius / 2;
    if (sigma < 0.3) return;
    const f = blurFloat(toPremultiplied(buf.data), buf.width, buf.height, sigma);
    fromPremultiplied(f, buf.data);
}

/** In-place unsharp mask; `amount` 0..1. */
export function sharpen(buf: PixelBuffer, amount: number): void {
    if (amount <= 0) return;
    const orig = new Uint8ClampedArray(buf.data);
    const blurred: PixelBuffer = { width: buf.width, height: buf.height, data: new Uint8ClampedArray(orig) };
    gaussianBlur(blurred, 2);
    const k = amount * 1.6;
    const d = buf.data;
    const bd = blurred.data;
    for (let i = 0; i < d.length; i += 4) {
        d[i] = orig[i] + (orig[i] - bd[i]) * k;
        d[i + 1] = orig[i + 1] + (orig[i + 1] - bd[i + 1]) * k;
        d[i + 2] = orig[i + 2] + (orig[i + 2] - bd[i + 2]) * k;
    }
}

/** In-place mosaic over `rect` (whole buffer by default) with square blocks of `block` px. */
export function pixelate(buf: PixelBuffer, block: number, rect?: Rect): void {
    const r = rect ?? { x: 0, y: 0, w: buf.width, h: buf.height };
    const bs = Math.max(1, Math.round(block));
    const d = buf.data;
    for (let by = r.y; by < r.y + r.h; by += bs) {
        for (let bx = r.x; bx < r.x + r.w; bx += bs) {
            const x1 = Math.min(r.x + r.w, bx + bs);
            const y1 = Math.min(r.y + r.h, by + bs);
            let sr = 0;
            let sg = 0;
            let sb = 0;
            let sa = 0;
            let n = 0;
            for (let y = by; y < y1; y++) {
                for (let x = bx; x < x1; x++) {
                    const i = (y * buf.width + x) * 4;
                    const a = d[i + 3];
                    sr += d[i] * a;
                    sg += d[i + 1] * a;
                    sb += d[i + 2] * a;
                    sa += a;
                    n++;
                }
            }
            const ar = sa / n;
            const cr = sa ? sr / sa : 0;
            const cg = sa ? sg / sa : 0;
            const cb = sa ? sb / sa : 0;
            for (let y = by; y < y1; y++) {
                for (let x = bx; x < x1; x++) {
                    const i = (y * buf.width + x) * 4;
                    d[i] = cr;
                    d[i + 1] = cg;
                    d[i + 2] = cb;
                    d[i + 3] = ar;
                }
            }
        }
    }
}
