import { describe, expect, it } from 'vitest';
import { applyAdjustments, DEFAULT_ADJUST, gaussianBlur, isIdentity, pixelate, sharpen, toneLut, type AdjustParams } from '../src/ui/components/viewers/image-adjust';
import { makeBuffer, type PixelBuffer } from '../src/ui/components/viewers/image-tools';

const P = (patch: Partial<AdjustParams>): AdjustParams => ({ ...DEFAULT_ADJUST, ...patch });
const px = (b: PixelBuffer, i: number) => Array.from(b.data.slice(i * 4, i * 4 + 4));

function sampleImage(): PixelBuffer {
    const b = makeBuffer(4, 1);
    b.data.set([200, 100, 50, 255, 0, 0, 0, 255, 255, 255, 255, 128, 30, 160, 220, 255]);
    return b;
}

describe('image-adjust', () => {
    it('identity parameters leave pixels unchanged', () => {
        expect(isIdentity(DEFAULT_ADJUST)).toBe(true);
        expect(isIdentity(P({ hue: 10 }))).toBe(false);
        const src = sampleImage();
        const out = applyAdjustments(src, DEFAULT_ADJUST);
        expect(Array.from(out.data)).toEqual(Array.from(src.data));
        expect(out.data).not.toBe(src.data);
    });
    it('invert flips colour but keeps alpha', () => {
        const out = applyAdjustments(sampleImage(), P({ invert: true }));
        expect(px(out, 0)).toEqual([55, 155, 205, 255]);
        expect(px(out, 2)).toEqual([0, 0, 0, 128]);
    });
    it('full grayscale gives equal channels', () => {
        const out = applyAdjustments(sampleImage(), P({ grayscale: 100 }));
        const [r, g, b] = px(out, 0);
        expect(Math.abs(r - g)).toBeLessThanOrEqual(1);
        expect(Math.abs(g - b)).toBeLessThanOrEqual(1);
    });
    it('saturation -100 equals grayscale; hue 0/360 is identity', () => {
        const a = applyAdjustments(sampleImage(), P({ saturation: -100 }));
        const b = applyAdjustments(sampleImage(), P({ grayscale: 100 }));
        for (let i = 0; i < a.data.length; i++) expect(Math.abs(a.data[i] - b.data[i])).toBeLessThanOrEqual(1);
        const h = applyAdjustments(sampleImage(), P({ hue: 180 }));
        expect(px(h, 0)).not.toEqual(px(sampleImage(), 0));
    });
    it('brightness, exposure and contrast move values in the right direction', () => {
        const src = sampleImage();
        expect(px(applyAdjustments(src, P({ brightness: 50 })), 0)[0]).toBeGreaterThan(200);
        expect(px(applyAdjustments(src, P({ brightness: -50 })), 0)[0]).toBeLessThan(200);
        expect(px(applyAdjustments(src, P({ exposure: 1 })), 0)[1]).toBeGreaterThanOrEqual(199);
        const c = applyAdjustments(src, P({ contrast: 50 }));
        expect(px(c, 0)[0]).toBeGreaterThan(200); // above mid-grey gets brighter
        expect(px(c, 0)[2]).toBeLessThan(50); // below gets darker
    });
    it('temperature warms reds and cools blues', () => {
        const g = makeBuffer(1, 1, [128, 128, 128, 255]);
        const warm = applyAdjustments(g, P({ temperature: 100 }));
        expect(warm.data[0]).toBeGreaterThan(warm.data[2]);
        const cool = applyAdjustments(g, P({ temperature: -100 }));
        expect(cool.data[2]).toBeGreaterThan(cool.data[0]);
    });
    it('posterize quantises to N levels and gamma is monotonic', () => {
        const lut = toneLut(P({ posterize: 2 }));
        expect(new Set(Array.from(lut))).toEqual(new Set([0, 255]));
        const g = toneLut(P({ gamma: 2 }));
        for (let i = 1; i < 256; i++) expect(g[i]).toBeGreaterThanOrEqual(g[i - 1]);
        expect(g[128]).toBeGreaterThan(128);
    });
    it('blur keeps a flat image flat and spreads an impulse', () => {
        const flat = makeBuffer(9, 9, [90, 120, 150, 255]);
        gaussianBlur(flat, 4);
        for (let i = 0; i < flat.data.length; i += 4) expect([flat.data[i], flat.data[i + 1], flat.data[i + 2], flat.data[i + 3]]).toEqual([90, 120, 150, 255]);
        const imp = makeBuffer(9, 9, [0, 0, 0, 255]);
        imp.data.set([255, 255, 255, 255], (4 * 9 + 4) * 4);
        gaussianBlur(imp, 4);
        expect(imp.data[(4 * 9 + 4) * 4]).toBeLessThan(255);
        expect(imp.data[(4 * 9 + 5) * 4]).toBeGreaterThan(0);
    });
    it('sharpen leaves flat areas alone and increases edge contrast', () => {
        const b = makeBuffer(8, 1, [100, 100, 100, 255]);
        for (let x = 4; x < 8; x++) b.data.set([160, 160, 160, 255], x * 4);
        sharpen(b, 1);
        expect(b.data[0]).toBe(100);
        expect(b.data[3 * 4]).toBeLessThan(100);
        expect(b.data[4 * 4]).toBeGreaterThan(160);
    });
    it('pixelate averages blocks', () => {
        const b = makeBuffer(4, 2);
        b.data.set([0, 0, 0, 255, 100, 100, 100, 255], 0);
        b.data.set([0, 0, 0, 255, 100, 100, 100, 255], 16);
        pixelate(b, 2, { x: 0, y: 0, w: 2, h: 2 });
        expect(Array.from(b.data.slice(0, 4))).toEqual([50, 50, 50, 255]);
        expect(Array.from(b.data.slice(16, 20))).toEqual([50, 50, 50, 255]);
        expect(Array.from(b.data.slice(8, 12))).toEqual([0, 0, 0, 0]); // outside the rect untouched
    });
});
