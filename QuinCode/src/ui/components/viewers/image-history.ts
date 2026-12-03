/**
 * Undo/redo stack with a memory budget. Entries report their own size; the stack evicts the
 * oldest undo steps once it holds more than `maxEntries` or more than `maxBytes`.
 * Entries are opaque here (the editor stores region patches, invertible transforms and
 * compressed snapshots), which keeps this file pure and unit-testable.
 */

export interface HistoryEntry {
    label: string;
    /** Approximate memory held by this entry, in bytes. */
    bytes(): number;
    /** Optional cleanup when the entry is evicted or discarded. */
    dispose?(): void;
}

export interface HistoryOptions {
    maxEntries?: number;
    maxBytes?: number;
}

export class EditHistory<E extends HistoryEntry> {
    private undoStack: E[] = [];
    private redoStack: E[] = [];
    readonly maxEntries: number;
    readonly maxBytes: number;

    constructor(opts: HistoryOptions = {}) {
        this.maxEntries = opts.maxEntries ?? 100;
        this.maxBytes = opts.maxBytes ?? 512 * 1024 * 1024;
    }

    get canUndo(): boolean {
        return this.undoStack.length > 0;
    }
    get canRedo(): boolean {
        return this.redoStack.length > 0;
    }
    get undoCount(): number {
        return this.undoStack.length;
    }
    get redoCount(): number {
        return this.redoStack.length;
    }
    get nextUndo(): E | undefined {
        return this.undoStack[this.undoStack.length - 1];
    }
    get nextRedo(): E | undefined {
        return this.redoStack[this.redoStack.length - 1];
    }

    bytes(): number {
        let n = 0;
        for (const e of this.undoStack) n += e.bytes();
        for (const e of this.redoStack) n += e.bytes();
        return n;
    }

    /** Records a new step; drops the redo branch. Returns evicted entries (already disposed). */
    push(entry: E): E[] {
        for (const e of this.redoStack) e.dispose?.();
        this.redoStack = [];
        this.undoStack.push(entry);
        return this.trim();
    }

    /** Re-applies the budget (e.g. after entries got compressed or expanded). */
    trim(): E[] {
        const evicted: E[] = [];
        let total = this.bytes();
        while (this.undoStack.length > 1 && (this.undoStack.length > this.maxEntries || total > this.maxBytes)) {
            const e = this.undoStack.shift()!;
            total -= e.bytes();
            e.dispose?.();
            evicted.push(e);
        }
        return evicted;
    }

    /** Moves the newest undo step onto the redo stack and returns it (caller reverts it). */
    undo(): E | undefined {
        const e = this.undoStack.pop();
        if (e) this.redoStack.push(e);
        return e;
    }

    /** Moves the newest redo step back onto the undo stack and returns it (caller re-applies it). */
    redo(): E | undefined {
        const e = this.redoStack.pop();
        if (e) this.undoStack.push(e);
        return e;
    }

    /** All entries, oldest first (undo stack only). */
    entries(): readonly E[] {
        return this.undoStack;
    }

    clear(): void {
        for (const e of this.undoStack) e.dispose?.();
        for (const e of this.redoStack) e.dispose?.();
        this.undoStack = [];
        this.redoStack = [];
    }
}

/**
 * Tracks "has the document changed since it was saved" across undo/redo by counting how far
 * the current state is from the saved one. Pushing a new step after undoing past the saved
 * point makes the saved state unreachable.
 */
export class SavePoint {
    /** Steps from the saved state; null = unreachable. */
    private distance: number | null = 0;
    push() {
        if (this.distance !== null) this.distance = this.distance < 0 ? null : this.distance + 1;
    }
    undo() {
        if (this.distance !== null) this.distance--;
    }
    redo() {
        if (this.distance !== null) this.distance++;
    }
    /** History entries were evicted: if the saved state was among them it is gone. */
    evicted(count: number, undoCount: number) {
        if (this.distance !== null && count > 0 && this.distance > undoCount) this.distance = null;
    }
    markSaved() {
        this.distance = 0;
    }
    get dirty(): boolean {
        return this.distance !== 0;
    }
}
