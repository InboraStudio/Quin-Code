/**
 * Pure audio math for the audio editor (no DOM / Web Audio dependencies, unit-tested):
 * fade curves, volume envelope, gain-curve sampling, non-destructive edit list,
 * multi-resolution peaks, WSOLA time-stretch and a deterministic reverb impulse.
 */

// ---------------------------------------------------------------- basics

export const ENV_MIN_DB = -40; // envelope floor: at or below this the gain is treated as silence
export const ENV_MAX_DB = 12;

export function dbToGain(db: number): number {
    return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
    return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}

function clamp(v: number, lo: number, hi: number): number {
    return v < lo ? lo : v > hi ? hi : v;
}

// ---------------------------------------------------------------- fades

export type FadeShape = 'linear' | 'exp' | 'scurve' | 'log';

export interface Fade {
    /** Length in seconds on the edited timeline (0 = no fade). */
    length: number;
    shape: FadeShape;
}

export const FADE_SHAPES: { value: FadeShape; label: string }[] = [
    { value: 'linear', label: 'Linear' },
    { value: 'exp', label: 'Exponential' },
    { value: 'scurve', label: 'S-curve' },
    { value: 'log', label: 'Logarithmic' },
];

/**
 * Rising fade curve: x in [0, 1] → gain in [0, 1], f(0) = 0, f(1) = 1, monotonic.
 * - linear: straight gain ramp
 * - exp: linear in dB over 60 dB (slow start, the "natural" musical fade-in)
 * - scurve: raised cosine (smooth at both ends)
 * - log: fast start, slow finish
 */
export function fadeCurve(shape: FadeShape, x: number): number {
    x = clamp(x, 0, 1);
    switch (shape) {
        case 'linear':
            return x;
        case 'exp':
            return (Math.pow(10, 3 * (x - 1)) - 0.001) / 0.999;
        case 'scurve':
            return 0.5 - 0.5 * Math.cos(Math.PI * x);
        case 'log':
            return Math.log10(1 + 9 * x);
    }
}

// ---------------------------------------------------------------- envelope

export interface EnvPoint {
    id: number;
    /** Seconds on the edited timeline. */
    t: number;
    /** Gain in dB, clamped to [ENV_MIN_DB, ENV_MAX_DB]; ENV_MIN_DB means silence. */
    db: number;
}

function envGain(db: number): number {
    return db <= ENV_MIN_DB ? 0 : dbToGain(db);
}

/** Envelope gain at time t. Points must be sorted by t. Interpolates in dB (in linear gain next to a silent point). */
export function envelopeGainAt(points: readonly EnvPoint[], t: number): number {
    const n = points.length;
    if (n === 0) return 1;
    if (t <= points[0].t) return envGain(points[0].db);
    if (t >= points[n - 1].t) return envGain(points[n - 1].db);
    // Binary search for the segment.
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (points[mid].t <= t) lo = mid;
        else hi = mid;
    }
    const a = points[lo];
    const b = points[hi];
    const span = b.t - a.t;
    const f = span <= 0 ? 1 : (t - a.t) / span;
    if (a.db <= ENV_MIN_DB || b.db <= ENV_MIN_DB) return envGain(a.db) + (envGain(b.db) - envGain(a.db)) * f;
    return dbToGain(a.db + (b.db - a.db) * f);
}

export function sortEnvelope(points: readonly EnvPoint[]): EnvPoint[] {
    return [...points].sort((a, b) => a.t - b.t || a.id - b.id);
}

// ---------------------------------------------------------------- clip gain (fades × envelope)

export interface ClipGain {
    duration: number; // edited timeline length (s)
    fadeIn: Fade;
    fadeOut: Fade;
    envelope: readonly EnvPoint[]; // sorted
}

export function clipGainAt(g: ClipGain, t: number): number {
    let v = envelopeGainAt(g.envelope, t);
    const fi = Math.min(g.fadeIn.length, g.duration);
    if (fi > 0 && t < fi) v *= fadeCurve(g.fadeIn.shape, t / fi);
    const fo = Math.min(g.fadeOut.length, g.duration);
    if (fo > 0 && t > g.duration - fo) v *= fadeCurve(g.fadeOut.shape, (g.duration - t) / fo);
    return v;
}

export function isUnityGain(g: ClipGain): boolean {
    return g.fadeIn.length <= 0 && g.fadeOut.length <= 0 && g.envelope.every((p) => p.db === 0);
}

/**
 * Samples the clip gain between timeline positions t0..t1 for AudioParam.setValueCurveAtTime().
 * Values are evenly spaced in time (first = t0, last = t1); `rate` is points per timeline second.
 */
export function sampleClipGain(g: ClipGain, t0: number, t1: number, rate = 500): Float32Array {
    const span = Math.max(0, t1 - t0);
    const n = Math.max(2, Math.min(2_000_000, Math.ceil(span * rate) + 1));
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = clipGainAt(g, t0 + (span * i) / (n - 1));
    return out;
}

// ---------------------------------------------------------------- edit list

export type Edit =
    | { kind: 'trim'; start: number; end: number }
    | { kind: 'delete'; start: number; end: number }
    | { kind: 'insertSilence'; at: number; length: number }
    | { kind: 'reverse'; start: number; end: number }
    | { kind: 'normalize'; start: number; end: number; targetDb: number }
    | { kind: 'gain'; start: number; end: number; db: number }
    | { kind: 'silence'; start: number; end: number }
    | { kind: 'fade'; start: number; end: number; dir: 'in' | 'out'; shape: FadeShape };

/** All positions in an Edit are sample frames on the timeline produced by the previous edits. */
export function describeEdit(e: Edit): string {
    switch (e.kind) {
        case 'trim':
            return 'Trim to selection';
        case 'delete':
            return 'Delete selection';
        case 'insertSilence':
            return 'Insert silence';
        case 'reverse':
            return 'Reverse';
        case 'normalize':
            return `Normalize to ${e.targetDb} dBFS`;
        case 'gain':
            return `Gain ${e.db > 0 ? '+' : ''}${e.db} dB`;
        case 'silence':
            return 'Silence';
        case 'fade':
            return e.dir === 'in' ? 'Fade in selection' : 'Fade out selection';
    }
}

export function peakAbs(data: Float32Array, start = 0, end = data.length): number {
    let p = 0;
    for (let i = start; i < end; i++) {
        const v = data[i] < 0 ? -data[i] : data[i];
        if (v > p) p = v;
    }
    return p;
}

/** Applies one edit; never mutates the input arrays. */
export function applyEdit(channels: readonly Float32Array[], e: Edit): Float32Array[] {
    const n = channels[0]?.length ?? 0;
    const range = (s: number, en: number): [number, number] => {
        const a = clamp(Math.round(Math.min(s, en)), 0, n);
        const b = clamp(Math.round(Math.max(s, en)), 0, n);
        return [a, b];
    };
    switch (e.kind) {
        case 'trim': {
            const [a, b] = range(e.start, e.end);
            return channels.map((c) => c.slice(a, b));
        }
        case 'delete': {
            const [a, b] = range(e.start, e.end);
            return channels.map((c) => {
                const out = new Float32Array(n - (b - a));
                out.set(c.subarray(0, a), 0);
                out.set(c.subarray(b), a);
                return out;
            });
        }
        case 'insertSilence': {
            const at = clamp(Math.round(e.at), 0, n);
            const len = Math.max(0, Math.round(e.length));
            return channels.map((c) => {
                const out = new Float32Array(n + len);
                out.set(c.subarray(0, at), 0);
                out.set(c.subarray(at), at + len);
                return out;
            });
        }
        case 'reverse': {
            const [a, b] = range(e.start, e.end);
            return channels.map((c) => {
                const out = c.slice();
                out.subarray(a, b).reverse();
                return out;
            });
        }
        case 'normalize': {
            const [a, b] = range(e.start, e.end);
            let peak = 0;
            for (const c of channels) peak = Math.max(peak, peakAbs(c, a, b));
            const g = peak > 0 ? dbToGain(e.targetDb) / peak : 1;
            return channels.map((c) => {
                const out = c.slice();
                for (let i = a; i < b; i++) out[i] *= g;
                return out;
            });
        }
        case 'gain': {
            const [a, b] = range(e.start, e.end);
            const g = dbToGain(e.db);
            return channels.map((c) => {
                const out = c.slice();
                for (let i = a; i < b; i++) out[i] *= g;
                return out;
            });
        }
        case 'silence': {
            const [a, b] = range(e.start, e.end);
            return channels.map((c) => {
                const out = c.slice();
                out.fill(0, a, b);
                return out;
            });
        }
        case 'fade': {
            const [a, b] = range(e.start, e.end);
            const len = b - a;
            return channels.map((c) => {
                const out = c.slice();
                for (let i = a; i < b; i++) {
                    const x = len <= 1 ? 1 : (i - a) / (len - 1);
                    out[i] *= fadeCurve(e.shape, e.dir === 'in' ? x : 1 - x);
                }
                return out;
            });
        }
    }
}

/** Applies a whole edit list to the original channels (the original is never modified). */
export function applyEdits(original: readonly Float32Array[], edits: readonly Edit[]): Float32Array[] {
    let cur = original as Float32Array[];
    for (const e of edits) cur = applyEdit(cur, e);
    return cur;
}

// ---------------------------------------------------------------- peaks (mip levels)

export const PEAK_BASE = 64; // samples per bucket at level 0

export interface PeakLevel {
    /** Samples per bucket. */
    bucket: number;
    /** Interleaved [min0, max0, min1, max1, ...]. */
    data: Float32Array;
}

/** Multi-resolution min/max peaks for one channel. Level k has bucket = base * 2^k; stops when ≤ 2 buckets. */
export function computePeakLevels(data: Float32Array, base = PEAK_BASE): PeakLevel[] {
    const levels: PeakLevel[] = [];
    const n0 = Math.ceil(data.length / base);
    const l0 = new Float32Array(Math.max(1, n0) * 2);
    for (let b = 0; b < n0; b++) {
        const s = b * base;
        const e = Math.min(data.length, s + base);
        let min = Infinity;
        let max = -Infinity;
        for (let i = s; i < e; i++) {
            const v = data[i];
            if (v < min) min = v;
            if (v > max) max = v;
        }
        l0[b * 2] = min;
        l0[b * 2 + 1] = max;
    }
    levels.push({ bucket: base, data: l0 });
    let prev = l0;
    let bucket = base;
    while (prev.length / 2 > 2) {
        const pn = prev.length / 2;
        const nn = Math.ceil(pn / 2);
        const next = new Float32Array(nn * 2);
        for (let b = 0; b < nn; b++) {
            const i = b * 2;
            const j = Math.min(pn - 1, i + 1);
            next[b * 2] = Math.min(prev[i * 2], prev[j * 2]);
            next[b * 2 + 1] = Math.max(prev[i * 2 + 1], prev[j * 2 + 1]);
        }
        bucket *= 2;
        levels.push({ bucket, data: next });
        prev = next;
    }
    return levels;
}

/** Picks the coarsest level whose bucket still fits in one pixel (or null → use raw samples). */
export function pickPeakLevel(levels: readonly PeakLevel[], samplesPerPixel: number): PeakLevel | null {
    let best: PeakLevel | null = null;
    for (const l of levels) if (l.bucket <= samplesPerPixel) best = l;
    return best;
}

/**
 * Min/max of samples [s, e) using a peak level (or raw data when level is null).
 * `stride` > 1 sub-samples raw data (approximate, used only while peaks are being computed).
 */
export function rangeMinMax(raw: Float32Array, level: PeakLevel | null, s: number, e: number, stride = 1): [number, number] {
    let min = Infinity;
    let max = -Infinity;
    if (!level) {
        const a = Math.max(0, Math.floor(s));
        const b = Math.min(raw.length, Math.max(a + 1, Math.ceil(e)));
        for (let i = a; i < b; i += stride) {
            const v = raw[i];
            if (v < min) min = v;
            if (v > max) max = v;
        }
    } else {
        const nb = level.data.length / 2;
        const a = Math.max(0, Math.floor(s / level.bucket));
        const b = Math.min(nb, Math.max(a + 1, Math.ceil(e / level.bucket)));
        for (let i = a; i < b; i++) {
            if (level.data[i * 2] < min) min = level.data[i * 2];
            if (level.data[i * 2 + 1] > max) max = level.data[i * 2 + 1];
        }
    }
    return min > max ? [0, 0] : [min, max];
}

// ---------------------------------------------------------------- speed / pitch

/**
 * Speed & pitch model. The playback buffer is the edited audio time-stretched by `stretch`
 * (WSOLA, pitch preserved), then played with AudioBufferSourceNode.playbackRate = `rate`
 * (resampling: changes speed and pitch together).
 *   - pitch ratio p = 2^(semitones/12)
 *   - rate = p × (preservePitch ? 1 : speed)
 *   - stretch = rate / speed  (1 → no stretch needed, cheap path)
 * Timeline seconds advance at `speed` per real second either way.
 */
export function speedPlan(speed: number, semitones: number, preservePitch: boolean): { rate: number; stretch: number } {
    const p = Math.pow(2, semitones / 12);
    const rate = p * (preservePitch ? 1 : speed);
    const stretch = rate / speed;
    return { rate, stretch: Math.abs(stretch - 1) < 1e-4 ? 1 : stretch };
}

/**
 * WSOLA time-stretch (pitch preserved). factor = output length / input length.
 * Mono-mixdown similarity search with a coarse-to-fine cross-correlation keeps it fast.
 */
export function timeStretch(channels: readonly Float32Array[], sampleRate: number, factor: number): Float32Array[] {
    const inLen = channels[0]?.length ?? 0;
    if (inLen === 0 || Math.abs(factor - 1) < 1e-4) return channels.map((c) => c.slice());
    let N = Math.round(sampleRate * 0.046);
    N += N & 1;
    const Hs = N / 2;
    const tol = Math.round(N / 8);
    const Ha = Hs / factor;
    const outLen = Math.max(1, Math.round(inLen * factor));
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    // Mono mixdown for the similarity measure.
    const mono = new Float32Array(inLen);
    for (const c of channels) for (let i = 0; i < inLen; i++) mono[i] += c[i];
    const out = channels.map(() => new Float32Array(outLen + N));
    const norm = new Float32Array(outLen + N);
    const at = (i: number) => (i >= 0 && i < inLen ? mono[i] : 0);
    const corr = (p: number, q: number, step: number) => {
        let s = 0;
        for (let i = 0; i < Hs; i += step) s += at(p + i) * at(q + i);
        return s;
    };
    let prev = 0;
    for (let k = 0; k * Hs < outLen; k++) {
        const nominal = Math.round(k * Ha);
        let pos = nominal;
        if (k > 0) {
            const target = prev + Hs; // natural continuation of the previous frame
            let best = 0;
            let bestV = -Infinity;
            for (let d = -tol; d <= tol; d += 4) {
                const v = corr(nominal + d, target, 8);
                if (v > bestV) {
                    bestV = v;
                    best = d;
                }
            }
            const coarse = best;
            bestV = -Infinity;
            for (let d = Math.max(-tol, coarse - 3); d <= Math.min(tol, coarse + 3); d++) {
                const v = corr(nominal + d, target, 1);
                if (v > bestV) {
                    bestV = v;
                    best = d;
                }
            }
            pos = nominal + best;
        }
        const o = k * Hs;
        for (let ch = 0; ch < channels.length; ch++) {
            const src = channels[ch];
            const dst = out[ch];
            for (let i = 0; i < N; i++) {
                const si = pos + i;
                if (si >= 0 && si < inLen) dst[o + i] += src[si] * win[i];
            }
        }
        for (let i = 0; i < N; i++) norm[o + i] += win[i];
        prev = pos;
    }
    return out.map((c) => {
        const r = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) r[i] = norm[i] > 1e-3 ? c[i] / norm[i] : c[i];
        return r;
    });
}

// ---------------------------------------------------------------- reverb impulse

function mulberry32(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Deterministic stereo impulse response: decorrelated noise with an exponential decay
 * (−60 dB at `seconds`), a gentle high-frequency damping and a short pre-delay.
 * Deterministic so live playback and offline render sound identical.
 */
export function generateImpulse(sampleRate: number, seconds: number, damping = 0.5, seed = 1): [Float32Array, Float32Array] {
    const len = Math.max(1, Math.round(sampleRate * seconds));
    const pre = Math.round(sampleRate * 0.012);
    const chans: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
    for (let c = 0; c < 2; c++) {
        const rnd = mulberry32(seed * 7919 + c * 104729);
        const data = chans[c];
        let lp = 0;
        for (let i = pre; i < len; i++) {
            const t = (i - pre) / (len - pre);
            const env = Math.pow(10, (-60 * t) / 20);
            const noise = rnd() * 2 - 1;
            // One-pole low-pass whose cutoff falls over time (darker tail).
            const k = 1 - clamp(damping, 0, 0.95) * t;
            lp += k * (noise - lp);
            data[i] = lp * env;
        }
    }
    return chans;
}

// ---------------------------------------------------------------- time formatting

export function formatClock(sec: number, decimals = 3): string {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    const ss = s.toFixed(decimals).padStart(decimals > 0 ? 3 + decimals : 2, '0');
    return `${m}:${ss}`;
}

/** Nice tick step (seconds) for a ruler so labels are at least `minPx` apart. */
export function rulerStep(pxPerSec: number, minPx = 70): number {
    const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    for (const s of steps) if (s * pxPerSec >= minPx) return s;
    return 1200;
}
