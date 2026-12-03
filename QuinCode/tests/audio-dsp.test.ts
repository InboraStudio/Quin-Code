import { describe, expect, it } from 'vitest';
import {
    applyEdit,
    applyEdits,
    clipGainAt,
    computePeakLevels,
    dbToGain,
    envelopeGainAt,
    fadeCurve,
    FADE_SHAPES,
    gainToDb,
    generateImpulse,
    isUnityGain,
    pickPeakLevel,
    rangeMinMax,
    rulerStep,
    sampleClipGain,
    speedPlan,
    timeStretch,
    ENV_MIN_DB,
    type ClipGain,
    type EnvPoint,
} from '../src/ui/components/viewers/audio-dsp';

const ramp = (n: number) => Float32Array.from({ length: n }, (_, i) => i);
const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('fade curves', () => {
    it('start at 0, end at 1 and are monotonic for every shape', () => {
        for (const { value } of FADE_SHAPES) {
            close(fadeCurve(value, 0), 0);
            close(fadeCurve(value, 1), 1);
            let prev = -1;
            for (let i = 0; i <= 100; i++) {
                const v = fadeCurve(value, i / 100);
                expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
                prev = v;
            }
        }
    });
    it('has the expected character at the midpoint', () => {
        close(fadeCurve('linear', 0.5), 0.5);
        close(fadeCurve('scurve', 0.5), 0.5);
        expect(fadeCurve('exp', 0.5)).toBeLessThan(0.1); // slow start (−30 dB)
        expect(fadeCurve('log', 0.5)).toBeGreaterThan(0.7); // fast start
    });
    it('clamps input', () => {
        expect(fadeCurve('linear', -1)).toBe(0);
        expect(fadeCurve('linear', 2)).toBe(1);
    });
});

describe('dB helpers', () => {
    it('round-trips', () => {
        close(dbToGain(0), 1);
        close(dbToGain(-6.0206), 0.5, 1e-4);
        close(gainToDb(dbToGain(-12.5)), -12.5);
        expect(gainToDb(0)).toBe(-Infinity);
    });
});

describe('envelope', () => {
    const pts: EnvPoint[] = [
        { id: 1, t: 1, db: 0 },
        { id: 2, t: 3, db: -20 },
        { id: 3, t: 5, db: ENV_MIN_DB },
    ];
    it('is unity without points', () => {
        expect(envelopeGainAt([], 2)).toBe(1);
    });
    it('holds the first / last value outside the points', () => {
        close(envelopeGainAt(pts, 0), 1);
        expect(envelopeGainAt(pts, 10)).toBe(0);
    });
    it('interpolates in dB between points', () => {
        close(envelopeGainAt(pts, 2), dbToGain(-10));
        close(envelopeGainAt(pts, 3), dbToGain(-20));
    });
    it('interpolates linearly in gain towards a silent point', () => {
        close(envelopeGainAt(pts, 4), dbToGain(-20) / 2);
    });
});

describe('clip gain', () => {
    const g: ClipGain = { duration: 10, fadeIn: { length: 2, shape: 'linear' }, fadeOut: { length: 4, shape: 'linear' }, envelope: [] };
    it('combines fades', () => {
        close(clipGainAt(g, 0), 0);
        close(clipGainAt(g, 1), 0.5);
        close(clipGainAt(g, 5), 1);
        close(clipGainAt(g, 8), 0.5);
        close(clipGainAt(g, 10), 0);
    });
    it('samples a curve with endpoints included', () => {
        const c = sampleClipGain(g, 0, 2, 10);
        expect(c.length).toBe(21);
        close(c[0], 0);
        close(c[10], 0.5);
        close(c[20], 1);
    });
    it('detects unity', () => {
        expect(isUnityGain({ ...g, fadeIn: { length: 0, shape: 'linear' }, fadeOut: { length: 0, shape: 'linear' } })).toBe(true);
        expect(isUnityGain(g)).toBe(false);
    });
});

describe('edit list', () => {
    const orig = [ramp(10), ramp(10).map((v) => -v)];
    it('never mutates the original', () => {
        applyEdits(orig, [{ kind: 'reverse', start: 0, end: 10 }, { kind: 'silence', start: 0, end: 5 }]);
        expect(Array.from(orig[0])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });
    it('trims, deletes and inserts silence', () => {
        expect(Array.from(applyEdit(orig, { kind: 'trim', start: 2, end: 5 })[0])).toEqual([2, 3, 4]);
        expect(Array.from(applyEdit(orig, { kind: 'delete', start: 2, end: 8 })[0])).toEqual([0, 1, 8, 9]);
        expect(Array.from(applyEdit(orig, { kind: 'insertSilence', at: 2, length: 2 })[0])).toEqual([0, 1, 0, 0, 2, 3, 4, 5, 6, 7, 8, 9]);
    });
    it('reverses a range', () => {
        expect(Array.from(applyEdit(orig, { kind: 'reverse', start: 1, end: 4 })[0])).toEqual([0, 3, 2, 1, 4, 5, 6, 7, 8, 9]);
    });
    it('normalizes using the peak of all channels', () => {
        const out = applyEdit([Float32Array.of(0.25, -0.5), Float32Array.of(0.1, 0.2)], { kind: 'normalize', start: 0, end: 2, targetDb: 0 });
        close(out[0][1], -1);
        close(out[0][0], 0.5);
        close(out[1][1], 0.4);
    });
    it('applies gain and selection fades', () => {
        const g = applyEdit([Float32Array.of(1, 1)], { kind: 'gain', start: 0, end: 1, db: -6.0206 });
        close(g[0][0], 0.5, 1e-4);
        expect(g[0][1]).toBe(1);
        const f = applyEdit([new Float32Array(5).fill(1)], { kind: 'fade', start: 0, end: 5, dir: 'in', shape: 'linear' });
        expect(Array.from(f[0])).toEqual([0, 0.25, 0.5, 0.75, 1]);
    });
    it('clamps out-of-range edits and accepts reversed ranges', () => {
        expect(Array.from(applyEdit(orig, { kind: 'trim', start: 8, end: 50 })[0])).toEqual([8, 9]);
        expect(Array.from(applyEdit(orig, { kind: 'trim', start: 5, end: 3 })[0])).toEqual([3, 4]);
    });
    it('chains edits on the previous result', () => {
        const out = applyEdits(orig, [
            { kind: 'trim', start: 2, end: 8 }, // 2..7
            { kind: 'delete', start: 0, end: 2 }, // 4..7
            { kind: 'reverse', start: 0, end: 4 },
        ]);
        expect(Array.from(out[0])).toEqual([7, 6, 5, 4]);
        expect(Array.from(out[1])).toEqual([-7, -6, -5, -4]);
    });
});

describe('peaks', () => {
    const data = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10) * (i < 500 ? 0.5 : 1));
    const levels = computePeakLevels(data, 16);
    it('builds halving mip levels', () => {
        expect(levels[0].bucket).toBe(16);
        expect(levels[0].data.length).toBe(Math.ceil(1000 / 16) * 2);
        for (let i = 1; i < levels.length; i++) expect(levels[i].bucket).toBe(levels[i - 1].bucket * 2);
        expect(levels[levels.length - 1].data.length / 2).toBeLessThanOrEqual(2);
    });
    it('keeps exact extremes at every level', () => {
        for (const l of levels) {
            let min = Infinity;
            let max = -Infinity;
            for (let i = 0; i < l.data.length; i += 2) {
                min = Math.min(min, l.data[i]);
                max = Math.max(max, l.data[i + 1]);
            }
            close(min, Math.min(...data));
            close(max, Math.max(...data));
        }
    });
    it('picks a level and matches raw min/max', () => {
        expect(pickPeakLevel(levels, 8)).toBeNull();
        expect(pickPeakLevel(levels, 40)?.bucket).toBe(32);
        const lvl = pickPeakLevel(levels, 64)!;
        const [mn, mx] = rangeMinMax(data, lvl, 0, 512);
        const [rmn, rmx] = rangeMinMax(data, null, 0, 512);
        close(mn, rmn);
        close(mx, rmx);
    });
});

describe('speed plan & time-stretch', () => {
    it('computes rate and stretch', () => {
        expect(speedPlan(1, 0, true)).toEqual({ rate: 1, stretch: 1 });
        expect(speedPlan(2, 0, false)).toEqual({ rate: 2, stretch: 1 });
        const p = speedPlan(2, 0, true);
        expect(p.rate).toBe(1);
        close(p.stretch, 0.5);
        const q = speedPlan(1, 12, true);
        close(q.rate, 2);
        close(q.stretch, 2);
    });
    it('stretches length and preserves the dominant frequency', () => {
        const sr = 8000;
        const f = 440;
        const x = Float32Array.from({ length: sr }, (_, i) => Math.sin((2 * Math.PI * f * i) / sr));
        const [y] = timeStretch([x], sr, 1.5);
        expect(y.length).toBe(Math.round(sr * 1.5));
        // Count zero crossings in the steady middle part → frequency.
        const a = Math.round(y.length * 0.2);
        const b = Math.round(y.length * 0.8);
        let zc = 0;
        for (let i = a + 1; i < b; i++) if (y[i - 1] < 0 !== y[i] < 0) zc++;
        const est = (zc / 2) * (sr / (b - a));
        expect(Math.abs(est - f)).toBeLessThan(15);
    });
});

describe('impulse & ruler', () => {
    it('is deterministic and decays', () => {
        const [l1] = generateImpulse(8000, 1);
        const [l2, r2] = generateImpulse(8000, 1);
        expect(Array.from(l1.subarray(0, 200))).toEqual(Array.from(l2.subarray(0, 200)));
        expect(l2[500]).not.toBe(r2[500]);
        const energy = (s: Float32Array) => s.reduce((a, v) => a + v * v, 0);
        expect(energy(l1.subarray(0, 2000))).toBeGreaterThan(energy(l1.subarray(6000, 8000)) * 100);
    });
    it('chooses readable ruler steps', () => {
        expect(rulerStep(100)).toBe(1);
        expect(rulerStep(1000)).toBe(0.1);
        expect(rulerStep(5)).toBe(15);
    });
});
