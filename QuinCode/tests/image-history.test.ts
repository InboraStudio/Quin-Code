import { describe, expect, it } from 'vitest';
import { EditHistory, SavePoint, type HistoryEntry } from '../src/ui/components/viewers/image-history';
import { diffRect, extractRect, makeBuffer, writeRect } from '../src/ui/components/viewers/image-tools';

interface E extends HistoryEntry {
    size: number;
    disposed: boolean;
}
const entry = (label: string, size = 10): E => {
    const e: E = { label, size, disposed: false, bytes: () => e.size, dispose: () => void (e.disposed = true) };
    return e;
};

describe('EditHistory', () => {
    it('undo/redo moves entries between stacks and push drops the redo branch', () => {
        const h = new EditHistory<E>();
        const a = entry('a');
        const b = entry('b');
        h.push(a);
        h.push(b);
        expect(h.undoCount).toBe(2);
        expect(h.undo()).toBe(b);
        expect(h.canRedo).toBe(true);
        expect(h.nextRedo).toBe(b);
        expect(h.redo()).toBe(b);
        expect(h.undo()).toBe(b);
        h.push(entry('c'));
        expect(h.canRedo).toBe(false);
        expect(b.disposed).toBe(true);
        expect(h.entries().map((e) => e.label)).toEqual(['a', 'c']);
        expect(h.undo()?.label).toBe('c');
        expect(h.undo()?.label).toBe('a');
        expect(h.undo()).toBeUndefined();
    });
    it('keeps at least 50 small steps and evicts beyond maxEntries', () => {
        const h = new EditHistory<E>({ maxEntries: 60 });
        for (let i = 0; i < 100; i++) h.push(entry(String(i)));
        expect(h.undoCount).toBe(60);
        expect(h.entries()[0].label).toBe('40');
    });
    it('evicts the oldest steps when over the memory budget (never the newest)', () => {
        const h = new EditHistory<E>({ maxBytes: 100 });
        const first = entry('first', 60);
        h.push(first);
        const ev = h.push(entry('second', 60));
        expect(ev).toEqual([first]);
        expect(first.disposed).toBe(true);
        expect(h.undoCount).toBe(1);
        const huge = new EditHistory<E>({ maxBytes: 10 });
        huge.push(entry('big', 1000));
        expect(huge.undoCount).toBe(1);
    });
    it('re-trims after entries shrink or grow', () => {
        const h = new EditHistory<E>({ maxBytes: 100 });
        const a = entry('a', 40);
        const b = entry('b', 40);
        h.push(a);
        h.push(b);
        b.size = 90;
        expect(h.trim()).toEqual([a]);
    });
});

describe('SavePoint', () => {
    it('tracks dirty state through undo/redo', () => {
        const s = new SavePoint();
        expect(s.dirty).toBe(false);
        s.push();
        expect(s.dirty).toBe(true);
        s.undo();
        expect(s.dirty).toBe(false);
        s.redo();
        s.markSaved();
        expect(s.dirty).toBe(false);
        s.undo();
        expect(s.dirty).toBe(true);
        s.redo();
        expect(s.dirty).toBe(false);
    });
    it('becomes permanently dirty when the saved state is overwritten', () => {
        const s = new SavePoint();
        s.push();
        s.undo();
        s.undo(); // before the saved state
        s.push(); // new branch: saved state unreachable
        s.undo();
        s.redo();
        expect(s.dirty).toBe(true);
    });
});

describe('region patches (undo by rectangle)', () => {
    it('restores exactly the changed region', () => {
        const img = makeBuffer(16, 16, [20, 30, 40, 255]);
        const original = new Uint8ClampedArray(img.data);
        const r = { x: 3, y: 4, w: 5, h: 2 };
        const before = extractRect(img, r);
        // "draw" inside r
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) img.data.set([255, 0, 0, 255], (y * 16 + x) * 4);
        const after = extractRect(img, r);
        expect(diffRect({ width: 16, height: 16, data: original }, img)).toEqual(r);
        writeRect(img, r, before); // undo
        expect(Array.from(img.data)).toEqual(Array.from(original));
        writeRect(img, r, after); // redo
        expect(diffRect({ width: 16, height: 16, data: original }, img)).toEqual(r);
        // A patch is far smaller than a full snapshot.
        expect(before.byteLength + after.byteLength).toBeLessThan(img.data.byteLength);
    });
});
