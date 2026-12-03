import { describe, expect, it } from 'vitest';
import {
    anchorOffset,
    applyFillMask,
    bresenham,
    clipRect,
    diffRect,
    dragHandle,
    extractRect,
    fitAspect,
    flipBuffer,
    floodFillMask,
    isPowerOfTwo,
    makeBuffer,
    nearestPowerOfTwo,
    opaqueBounds,
    parseHex,
    pixelPerfect,
    resampleBuffer,
    rgbaToHex,
    rotateBuffer,
    unionRect,
    writeRect,
    type PixelBuffer,
} from '../src/ui/components/viewers/image-tools';

const px = (b: PixelBuffer, x: number, y: number) => Array.from(b.data.slice((y * b.width + x) * 4, (y * b.width + x) * 4 + 4));
const set = (b: PixelBuffer, x: number, y: number, c: number[]) => b.data.set(c, (y * b.width + x) * 4);

describe('image-tools: rects', () => {
    it('clips to whole pixels inside the image', () => {
        expect(clipRect({ x: -2.5, y: 1.2, w: 5, h: 3 }, 4, 4)).toEqual({ x: 0, y: 1, w: 3, h: 3 });
        expect(clipRect({ x: 10, y: 10, w: 2, h: 2 }, 4, 4)).toBeNull();
        expect(unionRect({ x: 0, y: 0, w: 2, h: 2 }, { x: 3, y: 1, w: 1, h: 4 })).toEqual({ x: 0, y: 0, w: 4, h: 5 });
        expect(unionRect(null, { x: 1, y: 1, w: 1, h: 1 })).toEqual({ x: 1, y: 1, w: 1, h: 1 });
    });
    it('extracts and writes back rectangles', () => {
        const b = makeBuffer(4, 3);
        for (let i = 0; i < b.data.length; i++) b.data[i] = i % 256;
        const r = { x: 1, y: 1, w: 2, h: 2 };
        const part = extractRect(b, r);
        expect(part.length).toBe(16);
        expect(Array.from(part.slice(0, 4))).toEqual(px(b, 1, 1));
        const c = makeBuffer(4, 3);
        writeRect(c, r, part);
        expect(px(c, 2, 2)).toEqual(px(b, 2, 2));
        expect(px(c, 0, 0)).toEqual([0, 0, 0, 0]);
    });
    it('finds the changed region between two buffers', () => {
        const a = makeBuffer(8, 8, [10, 10, 10, 255]);
        const b = makeBuffer(8, 8, [10, 10, 10, 255]);
        expect(diffRect(a, b)).toBeNull();
        set(b, 2, 3, [0, 0, 0, 255]);
        set(b, 5, 6, [0, 0, 0, 255]);
        expect(diffRect(a, b)).toEqual({ x: 2, y: 3, w: 4, h: 4 });
    });
});

describe('image-tools: flood fill', () => {
    it('fills a contiguous region bounded by walls', () => {
        const b = makeBuffer(5, 5, [255, 255, 255, 255]);
        for (let y = 0; y < 5; y++) set(b, 2, y, [0, 0, 0, 255]); // vertical wall
        const f = floodFillMask(b, 0, 0, 0);
        expect(f.count).toBe(10);
        expect(f.bounds).toEqual({ x: 0, y: 0, w: 2, h: 5 });
        applyFillMask(b, f, [255, 0, 0, 255]);
        expect(px(b, 1, 4)).toEqual([255, 0, 0, 255]);
        expect(px(b, 3, 0)).toEqual([255, 255, 255, 255]);
        expect(px(b, 2, 2)).toEqual([0, 0, 0, 255]);
    });
    it('respects tolerance', () => {
        const b = makeBuffer(3, 1, [100, 100, 100, 255]);
        set(b, 1, 0, [110, 100, 100, 255]);
        set(b, 2, 0, [100, 100, 100, 255]);
        expect(floodFillMask(b, 0, 0, 5).count).toBe(1);
        expect(floodFillMask(b, 0, 0, 10).count).toBe(3);
    });
    it('treats all fully transparent pixels as equal and handles out-of-range starts', () => {
        const b = makeBuffer(3, 3);
        set(b, 1, 1, [255, 0, 0, 0]);
        expect(floodFillMask(b, 0, 0, 0).count).toBe(9);
        expect(floodFillMask(b, -1, 0, 0).count).toBe(0);
    });
    it('blends semi-transparent fills over existing pixels', () => {
        const b = makeBuffer(1, 1, [0, 0, 0, 255]);
        const f = floodFillMask(b, 0, 0, 0);
        applyFillMask(b, f, [255, 255, 255, 255], 0.5);
        expect(px(b, 0, 0)[0]).toBeGreaterThanOrEqual(127);
        expect(px(b, 0, 0)[0]).toBeLessThanOrEqual(128);
        expect(px(b, 0, 0)[3]).toBe(255);
    });
});

describe('image-tools: lines', () => {
    it('rasterises lines with inclusive end points', () => {
        expect(bresenham(0, 0, 3, 0)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
        expect(bresenham(0, 0, 2, 2)).toEqual([[0, 0], [1, 1], [2, 2]]);
        expect(bresenham(1.7, 1.2, 1.9, 1.9)).toEqual([[1, 1]]);
    });
    it('removes L-shaped corner pixels (pixel perfect)', () => {
        expect(pixelPerfect([[0, 0], [1, 0], [1, 1], [2, 1]])).toEqual([[0, 0], [1, 1], [2, 1]]);
        expect(pixelPerfect([[0, 0], [1, 0], [2, 0]])).toEqual([[0, 0], [1, 0], [2, 0]]);
        expect(pixelPerfect([[0, 0], [0, 0], [1, 1]])).toEqual([[0, 0], [1, 1]]);
    });
});

describe('image-tools: transforms', () => {
    const grid = () => {
        // 3×2: pixel value = index in red channel
        const b = makeBuffer(3, 2);
        for (let i = 0; i < 6; i++) b.data.set([i, 0, 0, 255], i * 4);
        return b;
    };
    it('rotates clockwise and back', () => {
        const r = rotateBuffer(grid(), 'cw');
        expect([r.width, r.height]).toEqual([2, 3]);
        // top-left of a CW rotation is the bottom-left of the source
        expect(px(r, 0, 0)[0]).toBe(3);
        expect(px(r, 1, 0)[0]).toBe(0);
        const back = rotateBuffer(r, 'ccw');
        expect(Array.from(back.data)).toEqual(Array.from(grid().data));
    });
    it('flips', () => {
        const h = flipBuffer(grid(), 'h');
        expect(px(h, 0, 0)[0]).toBe(2);
        const v = flipBuffer(grid(), 'v');
        expect(px(v, 0, 0)[0]).toBe(3);
        expect(Array.from(flipBuffer(h, 'h').data)).toEqual(Array.from(grid().data));
    });
    it('finds opaque bounds for trimming', () => {
        const b = makeBuffer(6, 6);
        expect(opaqueBounds(b)).toBeNull();
        set(b, 2, 1, [1, 1, 1, 255]);
        set(b, 4, 3, [1, 1, 1, 10]);
        expect(opaqueBounds(b)).toEqual({ x: 2, y: 1, w: 3, h: 3 });
        expect(opaqueBounds(b, 20)).toEqual({ x: 2, y: 1, w: 1, h: 1 });
    });
    it('resamples with nearest and bilinear', () => {
        const b = makeBuffer(2, 1);
        set(b, 0, 0, [0, 0, 0, 255]);
        set(b, 1, 0, [200, 200, 200, 255]);
        const n = resampleBuffer(b, 4, 1, 'nearest');
        expect([px(n, 0, 0)[0], px(n, 1, 0)[0], px(n, 2, 0)[0], px(n, 3, 0)[0]]).toEqual([0, 0, 200, 200]);
        const l = resampleBuffer(b, 4, 1, 'bilinear');
        expect(px(l, 1, 0)[0]).toBeGreaterThan(0);
        expect(px(l, 1, 0)[0]).toBeLessThan(200);
        // transparent neighbours must not darken colours (premultiplied)
        const t = makeBuffer(2, 1);
        set(t, 0, 0, [255, 0, 0, 255]);
        const tl = resampleBuffer(t, 4, 1, 'bilinear');
        expect(px(tl, 1, 0)[0]).toBe(255);
    });
});

describe('image-tools: crop & canvas math', () => {
    it('places the old image by anchor', () => {
        expect(anchorOffset(10, 10, 20, 30, 'tl')).toEqual({ x: 0, y: 0 });
        expect(anchorOffset(10, 10, 20, 30, 'c')).toEqual({ x: 5, y: 10 });
        expect(anchorOffset(10, 10, 20, 30, 'br')).toEqual({ x: 10, y: 20 });
        expect(anchorOffset(10, 10, 4, 4, 'c')).toEqual({ x: -3, y: -3 });
    });
    it('powers of two', () => {
        expect(isPowerOfTwo(256)).toBe(true);
        expect(isPowerOfTwo(300)).toBe(false);
        expect(nearestPowerOfTwo(300)).toBe(256);
        expect(nearestPowerOfTwo(400)).toBe(512);
        expect(nearestPowerOfTwo(1)).toBe(1);
    });
    it('drags crop handles, keeping aspect and staying inside the image', () => {
        const r = { x: 10, y: 10, w: 20, h: 20 };
        expect(dragHandle(r, 'se', 50, 40, 100, 100, null)).toEqual({ x: 10, y: 10, w: 40, h: 30 });
        expect(dragHandle(r, 'nw', 0, 0, 100, 100, null)).toEqual({ x: 0, y: 0, w: 30, h: 30 });
        const a = dragHandle(r, 'se', 60, 20, 100, 100, 2);
        expect(a.w / a.h).toBeCloseTo(2, 1);
        const clamped = dragHandle(r, 'se', 500, 500, 100, 100, 1);
        expect(clamped.x + clamped.w).toBeLessThanOrEqual(100);
        expect(clamped.y + clamped.h).toBeLessThanOrEqual(100);
        expect(dragHandle(r, 'e', 5, 0, 100, 100, null).w).toBeGreaterThanOrEqual(1);
    });
    it('fits an aspect ratio inside the image', () => {
        expect(fitAspect(200, 100, 1)).toEqual({ x: 50, y: 0, w: 100, h: 100 });
        expect(fitAspect(160, 160, 16 / 9)).toEqual({ x: 0, y: 35, w: 160, h: 90 });
    });
});

describe('image-tools: colour', () => {
    it('parses and formats hex', () => {
        expect(parseHex('#f00')).toEqual([255, 0, 0, 255]);
        expect(parseHex('00ff0080')).toEqual([0, 255, 0, 128]);
        expect(parseHex('nope')).toBeNull();
        expect(rgbaToHex([255, 128, 0, 255])).toBe('#ff8000');
        expect(rgbaToHex([255, 128, 0, 128], true)).toBe('#ff800080');
    });
});
