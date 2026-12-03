/** Runs the CFG layout off the UI thread (see binary-graph-layout.ts). */
import { layoutGraph, type GraphLayout, type LayoutEdgeInput, type LayoutNodeInput } from './binary-graph-layout';

export interface LayoutRequest {
    id: number;
    nodes: LayoutNodeInput[];
    edges: LayoutEdgeInput[];
    entry: number;
}
export type LayoutResponse = { id: number; layout: GraphLayout } | { id: number; error: string };

const ctx = self as unknown as {
    onmessage: ((e: MessageEvent<LayoutRequest>) => void) | null;
    postMessage(msg: LayoutResponse): void;
};

ctx.onmessage = (e) => {
    const { id, nodes, edges, entry } = e.data;
    try {
        ctx.postMessage({ id, layout: layoutGraph(nodes, edges, entry) });
    } catch (err) {
        ctx.postMessage({ id, error: String(err) });
    }
};
