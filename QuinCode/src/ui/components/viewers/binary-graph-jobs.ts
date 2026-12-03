/**
 * Promise wrapper around the layout worker. Small graphs are laid out inline (cheaper than a
 * round trip); everything else goes to one shared worker, with a main-thread fallback.
 */
import { layoutGraph, type GraphLayout, type LayoutEdgeInput, type LayoutNodeInput } from './binary-graph-layout';
import type { LayoutRequest, LayoutResponse } from './binary-graph-layout.worker';

const INLINE_LIMIT = 40;
let worker: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, (r: LayoutResponse) => void>();

function getWorker(): Worker | null {
    if (worker !== undefined) return worker;
    try {
        worker = new Worker(new URL('./binary-graph-layout.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<LayoutResponse>) => {
            const cb = pending.get(e.data.id);
            pending.delete(e.data.id);
            cb?.(e.data);
        };
        worker.onerror = () => {
            const w = worker;
            worker = null;
            w?.terminate();
            for (const [id, cb] of pending) cb({ id, error: '__worker_failed__' });
            pending.clear();
        };
    } catch {
        worker = null;
    }
    return worker;
}

export function runLayout(nodes: LayoutNodeInput[], edges: LayoutEdgeInput[], entry: number): Promise<GraphLayout> {
    const w = nodes.length > INLINE_LIMIT ? getWorker() : null;
    if (!w) return new Promise((res) => setTimeout(() => res(layoutGraph(nodes, edges, entry)), 0));
    const id = ++seq;
    return new Promise((resolve, reject) => {
        pending.set(id, (r) => {
            if ('layout' in r) resolve(r.layout);
            else if (r.error === '__worker_failed__') resolve(layoutGraph(nodes, edges, entry));
            else reject(new Error(r.error));
        });
        w.postMessage({ id, nodes, edges, entry } satisfies LayoutRequest);
    });
}
