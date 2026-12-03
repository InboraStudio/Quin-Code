/**
 * Layered (Sugiyama-style) layout for control-flow graphs, written for basic blocks:
 *
 *  1. back edges found by DFS from the entry are reversed (so loops point upward),
 *  2. longest-path layering, entry on top,
 *  3. long edges are split by virtual nodes; back edges get a column of virtual nodes that
 *     spans the layers of both ends, so they leave the bottom of the source and enter the top
 *     of the target like in IDA,
 *  4. barycentric crossing reduction (alternating sweeps, best ordering kept),
 *  5. x coordinates: per-layer weighted isotonic regression (pool-adjacent-violators) toward
 *     the neighbours' centres under minimum separation — straight long edges, no overlaps,
 *  6. orthogonal routing: horizontal segments get tracks in the gap between layers (interval
 *     colouring), the gap grows with its track count.
 *
 * Pure and DOM-free so it can run in a worker and in unit tests.
 */

export interface LayoutNodeInput {
    id: number;
    width: number;
    height: number;
}

export interface LayoutEdgeInput {
    from: number;
    to: number;
    kind: string;
}

export interface Point {
    x: number;
    y: number;
}

export interface LayoutNode {
    id: number;
    x: number;
    y: number;
    width: number;
    height: number;
    layer: number;
}

export interface LayoutEdge {
    from: number;
    to: number;
    kind: string;
    back: boolean;
    points: Point[];
}

export interface GraphLayout {
    nodes: LayoutNode[];
    edges: LayoutEdge[];
    width: number;
    height: number;
}

export interface LayoutOptions {
    nodeGap: number;
    dummyGap: number;
    minLayerGap: number;
    trackSpacing: number;
    margin: number;
    sweeps: number;
}

const DEFAULTS: LayoutOptions = { nodeGap: 36, dummyGap: 10, minLayerGap: 44, trackSpacing: 8, margin: 24, sweeps: 8 };

interface Item {
    /** Index into nodes for real items, -1 for virtual. */
    node: number;
    layer: number;
    width: number;
    order: number;
    x: number; // centre
    up: number[]; // neighbours (item indices) in layer - 1
    down: number[]; // neighbours in layer + 1
    /** Virtual end of a back-edge column: sits beside this real item in the same layer. */
    anchor: number;
    selfLoop: boolean;
}

interface Chain {
    edge: number;
    /** Item indices top-down. For back edges: [target, dummies..., source]. */
    items: number[];
    back: boolean;
}

export function layoutGraph(nodesIn: LayoutNodeInput[], edgesIn: LayoutEdgeInput[], entry: number, opts: Partial<LayoutOptions> = {}): GraphLayout {
    const o = { ...DEFAULTS, ...opts };
    const n = nodesIn.length;
    if (!n) return { nodes: [], edges: [], width: 0, height: 0 };
    const index = new Map<number, number>();
    nodesIn.forEach((nd, i) => index.set(nd.id, i));
    const edges = edgesIn.filter((e) => index.has(e.from) && index.has(e.to));

    // ---- 1. back edges (DFS from the entry first, then from every unvisited node)
    const out: number[][] = Array.from({ length: n }, () => []);
    edges.forEach((e, i) => out[index.get(e.from)!].push(i));
    const state = new Uint8Array(n); // 0 new, 1 on stack, 2 done
    const back = new Uint8Array(edges.length);
    const dfsOrder: number[] = [];
    const roots = [index.get(entry) ?? 0, ...Array.from({ length: n }, (_, i) => i)];
    for (const root of roots) {
        if (state[root]) continue;
        const stack: [number, number][] = [[root, 0]];
        state[root] = 1;
        dfsOrder.push(root);
        while (stack.length) {
            const top = stack[stack.length - 1];
            const [v, k] = top;
            if (k < out[v].length) {
                top[1]++;
                const ei = out[v][k];
                const w = index.get(edges[ei].to)!;
                if (w === v) continue; // self loop, handled separately
                if (state[w] === 1) back[ei] = 1;
                else if (state[w] === 0) {
                    state[w] = 1;
                    dfsOrder.push(w);
                    stack.push([w, 0]);
                }
            } else {
                state[v] = 2;
                stack.pop();
            }
        }
    }

    // ---- 2. longest-path layering on the DAG
    const preds: number[][] = Array.from({ length: n }, () => []);
    const succs: number[][] = Array.from({ length: n }, () => []);
    edges.forEach((e, i) => {
        let a = index.get(e.from)!;
        let b = index.get(e.to)!;
        if (a === b) return;
        if (back[i]) [a, b] = [b, a];
        succs[a].push(b);
        preds[b].push(a);
    });
    const layer = new Int32Array(n);
    const indeg = preds.map((p) => p.length);
    const queue: number[] = [];
    for (let i = 0; i < n; i++) if (!indeg[i]) queue.push(i);
    for (let qi = 0; qi < queue.length; qi++) {
        const v = queue[qi];
        for (const w of succs[v]) {
            layer[w] = Math.max(layer[w], layer[v] + 1);
            if (--indeg[w] === 0) queue.push(w);
        }
    }
    const layers = Math.max(...layer) + 1;

    // ---- 3. items (real + virtual) and chains
    const items: Item[] = nodesIn.map((nd, i) => ({ node: i, layer: layer[i], width: nd.width, order: 0, x: 0, up: [], down: [], anchor: -1, selfLoop: false }));
    const addVirtual = (l: number, anchor = -1) => {
        items.push({ node: -1, layer: l, width: 0, order: 0, x: 0, up: [], down: [], anchor, selfLoop: false });
        return items.length - 1;
    };
    const link = (a: number, b: number) => {
        items[a].down.push(b);
        items[b].up.push(a);
    };
    const chains: Chain[] = [];
    edges.forEach((e, i) => {
        const u = index.get(e.from)!;
        const v = index.get(e.to)!;
        if (u === v) {
            items[u].selfLoop = true;
            chains.push({ edge: i, items: [u], back: true });
            return;
        }
        if (!back[i]) {
            const seq = [u];
            for (let l = layer[u] + 1; l < layer[v]; l++) seq.push(addVirtual(l));
            seq.push(v);
            for (let k = 0; k + 1 < seq.length; k++) link(seq[k], seq[k + 1]);
            chains.push({ edge: i, items: seq, back: false });
        } else {
            // v is above u. Column of virtual nodes from layer[v] to layer[u] inclusive.
            const seq = [v];
            for (let l = layer[v]; l <= layer[u]; l++) seq.push(addVirtual(l, l === layer[v] ? v : l === layer[u] ? u : -1));
            seq.push(u);
            for (let k = 1; k + 2 < seq.length; k++) link(seq[k], seq[k + 1]);
            chains.push({ edge: i, items: seq, back: true });
        }
    });

    // ---- 4. ordering
    const byLayer: number[][] = Array.from({ length: layers }, () => []);
    const rank = new Float64Array(items.length);
    dfsOrder.forEach((v, i) => (rank[v] = i));
    // Virtual nodes start next to the node that created them.
    for (const c of chains) {
        const origin = c.back ? c.items[c.items.length - 1] : c.items[0];
        for (const it of c.items) if (items[it].node < 0) rank[it] = rank[origin] + 0.5;
    }
    items.forEach((it, i) => byLayer[it.layer].push(i));
    for (const L of byLayer) {
        L.sort((a, b) => rank[a] - rank[b]);
        L.forEach((it, k) => (items[it].order = k));
    }
    const bary = (it: number, dir: 'up' | 'down') => {
        const item = items[it];
        if (item.anchor >= 0) return items[item.anchor].order + 0.5;
        const nb = item[dir];
        if (!nb.length) return item.order;
        let s = 0;
        for (const w of nb) s += items[w].order;
        return s / nb.length;
    };
    const sortLayer = (l: number, dir: 'up' | 'down') => {
        const L = byLayer[l];
        const key = new Map<number, number>();
        for (const it of L) key.set(it, bary(it, dir));
        L.sort((a, b) => key.get(a)! - key.get(b)! || items[a].order - items[b].order);
        L.forEach((it, k) => (items[it].order = k));
    };
    const crossings = () => {
        let total = 0;
        for (let l = 0; l + 1 < layers; l++) {
            const segs: [number, number][] = [];
            for (const it of byLayer[l]) for (const w of items[it].down) segs.push([items[it].order, items[w].order]);
            if (segs.length > 1500) return Number.NaN; // too big to count cheaply; keep last ordering
            for (let a = 0; a < segs.length; a++) for (let b = a + 1; b < segs.length; b++) if ((segs[a][0] - segs[b][0]) * (segs[a][1] - segs[b][1]) < 0) total++;
        }
        return total;
    };
    let best = crossings();
    let bestOrder = items.map((it) => it.order);
    for (let s = 0; s < o.sweeps && best !== 0; s++) {
        for (let l = 1; l < layers; l++) sortLayer(l, 'up');
        for (let l = layers - 2; l >= 0; l--) sortLayer(l, 'down');
        const c = crossings();
        if (Number.isNaN(c)) {
            bestOrder = items.map((it) => it.order);
            continue;
        }
        if (c < best) {
            best = c;
            bestOrder = items.map((it) => it.order);
        }
    }
    items.forEach((it, i) => (it.order = bestOrder[i]));
    for (const L of byLayer) L.sort((a, b) => items[a].order - items[b].order);

    // ---- 5. x coordinates
    const half = (it: Item) => it.width / 2 + (it.selfLoop ? 14 : 0);
    const sep = (a: Item, b: Item) => {
        const gap = a.node >= 0 && b.node >= 0 ? o.nodeGap : a.node < 0 && b.node < 0 ? o.dummyGap : (o.nodeGap + o.dummyGap) / 2;
        return a.width / 2 + (a.selfLoop ? 28 : 0) + gap + b.width / 2;
    };
    for (const L of byLayer) {
        let x = 0;
        L.forEach((it, k) => {
            if (k) x += sep(items[L[k - 1]], items[it]);
            items[it].x = x;
        });
    }
    const weight = (a: Item, b: Item) => (a.node < 0 && b.node < 0 ? 8 : a.node < 0 || b.node < 0 ? 2 : 1);
    const place = (l: number, dirs: ('up' | 'down')[]) => {
        const L = byLayer[l];
        if (!L.length) return;
        const desired: number[] = [];
        const w: number[] = [];
        for (const it of L) {
            const item = items[it];
            let s = 0;
            let ws = 0;
            for (const d of dirs)
                for (const nb of item[d]) {
                    const wt = weight(item, items[nb]);
                    s += items[nb].x * wt;
                    ws += wt;
                }
            if (item.anchor >= 0) {
                const a = items[item.anchor];
                const side = item.order > a.order ? 1 : -1;
                s += (a.x + side * (half(a) + o.nodeGap / 2)) * 4;
                ws += 4;
            }
            desired.push(ws ? s / ws : item.x);
            w.push(ws || 0.25);
        }
        const offs = [0];
        for (let k = 1; k < L.length; k++) offs.push(offs[k - 1] + sep(items[L[k - 1]], items[L[k]]));
        const xs = isotonic(desired.map((d, k) => d - offs[k]), w);
        L.forEach((it, k) => (items[it].x = xs[k] + offs[k]));
    };
    for (let round = 0; round < 6; round++) {
        for (let l = 1; l < layers; l++) place(l, ['up']);
        for (let l = layers - 2; l >= 0; l--) place(l, ['down']);
    }
    for (let l = 0; l < layers; l++) place(l, ['up', 'down']);

    // Normalise so the leftmost edge sits at the margin.
    let minX = Infinity;
    for (const it of items) minX = Math.min(minX, it.x - it.width / 2);
    for (const it of items) it.x += o.margin - minX;

    // ---- 6. routing
    // Ports: out-edges leave the bottom of their source, in-edges enter the top of their target.
    interface Route {
        chain: Chain;
        outX: number;
        inX: number;
    }
    const routes: Route[] = chains.map((chain) => ({ chain, outX: 0, inX: 0 }));
    const srcItem = (r: Route) => (r.chain.back ? r.chain.items[r.chain.items.length - 1] : r.chain.items[0]);
    const dstItem = (r: Route) => (r.chain.back ? r.chain.items[0] : r.chain.items[r.chain.items.length - 1]);
    const nextX = (r: Route) => {
        const c = r.chain.items;
        return r.chain.back ? items[c[c.length - 2]].x : items[c[1]].x;
    };
    const prevX = (r: Route) => {
        const c = r.chain.items;
        if (r.chain.back) return items[c[1]].x;
        return c.length > 2 ? items[c[c.length - 2]].x : r.outX;
    };
    const spread = (it: Item, xs: number[], wanted: number[]) => {
        const left = it.x - it.width / 2;
        if (xs.length === 1) return [Math.min(Math.max(wanted[0], left + 14), left + it.width - 14)];
        const span = Math.min(it.width - 24, Math.max(24 * (xs.length - 1), it.width * 0.5));
        const start = it.x - span / 2;
        return xs.map((_, k) => start + (span * k) / (xs.length - 1));
    };
    const outBy = new Map<number, Route[]>();
    const inBy = new Map<number, Route[]>();
    for (const r of routes) {
        if (r.chain.items.length === 1) continue; // self loop
        const s = srcItem(r);
        const d = dstItem(r);
        if (!outBy.has(s)) outBy.set(s, []);
        if (!inBy.has(d)) inBy.set(d, []);
        outBy.get(s)!.push(r);
        inBy.get(d)!.push(r);
    }
    const kindRank = (k: string) => (k === 'true' ? 0 : k === 'false' ? 2 : 1);
    for (const [s, rs] of outBy) {
        rs.sort((a, b) => nextX(a) - nextX(b) || kindRank(edges[a.chain.edge].kind) - kindRank(edges[b.chain.edge].kind));
        const xs = spread(items[s], rs.map(nextX), rs.map(nextX));
        rs.forEach((r, k) => (r.outX = xs[k]));
    }
    for (const [d, rs] of inBy) {
        rs.sort((a, b) => prevX(a) - prevX(b));
        const xs = spread(items[d], rs.map(prevX), rs.map(prevX));
        rs.forEach((r, k) => (r.inX = xs[k]));
    }

    // Horizontal segments per gap. Gap g lies above layer g (gap 0 above the first layer,
    // gap `layers` below the last).
    interface Seg {
        gap: number;
        x1: number;
        x2: number;
        track: number;
    }
    const gaps: Seg[][] = Array.from({ length: layers + 1 }, () => []);
    const addSeg = (gap: number, x1: number, x2: number): Seg | null => {
        if (Math.abs(x1 - x2) < 0.5) return null;
        const seg = { gap, x1: Math.min(x1, x2), x2: Math.max(x1, x2), track: 0 };
        gaps[gap].push(seg);
        return seg;
    };
    const plans: { route: Route; steps: { x: number; seg: Seg | null; gap: number }[] }[] = [];
    for (const r of routes) {
        const c = r.chain.items;
        if (c.length === 1) continue;
        const steps: { x: number; seg: Seg | null; gap: number }[] = [];
        if (!r.chain.back) {
            // xs along the chain: outX, dummy xs..., inX
            const xs = [r.outX, ...c.slice(1, -1).map((it) => items[it].x), r.inX];
            for (let k = 0; k + 1 < xs.length; k++) {
                const gap = items[c[k]].layer + 1;
                steps.push({ x: xs[k + 1], seg: addSeg(gap, xs[k], xs[k + 1]), gap });
            }
        } else {
            // From the source (bottom) up the column to the target (top).
            const col = c.slice(1, -1).reverse(); // bottom-up virtual items
            const src = items[c[c.length - 1]];
            const xs = [r.outX, ...col.map((it) => items[it].x), r.inX];
            let gap = src.layer + 1;
            for (let k = 0; k + 1 < xs.length; k++) {
                steps.push({ x: xs[k + 1], seg: addSeg(gap, xs[k], xs[k + 1]), gap });
                gap--;
            }
        }
        plans.push({ route: r, steps });
    }
    // Interval colouring per gap.
    const trackCount = gaps.map((segs) => {
        segs.sort((a, b) => a.x1 - b.x1 || a.x2 - b.x2);
        const ends: number[] = [];
        for (const s of segs) {
            let t = ends.findIndex((e) => e + 6 < s.x1);
            if (t < 0) {
                t = ends.length;
                ends.push(s.x2);
            } else ends[t] = s.x2;
            s.track = t;
        }
        return ends.length;
    });

    // Layer heights and y positions.
    const layerH = new Array(layers).fill(0);
    items.forEach((it) => {
        if (it.node >= 0) layerH[it.layer] = Math.max(layerH[it.layer], nodesIn[it.node].height);
    });
    const hasLoopAt = new Array(layers).fill(false);
    items.forEach((it) => it.selfLoop && (hasLoopAt[it.layer] = true));
    const gapH = trackCount.map((t, g) => {
        const inner = g > 0 && g < layers;
        const loops = (g < layers && hasLoopAt[g]) || (g > 0 && hasLoopAt[g - 1]);
        const need = t ? 16 + (t - 1) * o.trackSpacing + 16 : loops ? 20 : 0;
        return inner ? Math.max(o.minLayerGap, need) : need;
    });
    const layerTop: number[] = [];
    let y = o.margin + gapH[0];
    for (let l = 0; l < layers; l++) {
        layerTop.push(y);
        y += layerH[l] + gapH[l + 1];
    }
    const height = y + o.margin;
    const gapTop = (g: number) => (g === 0 ? o.margin : layerTop[g - 1] + layerH[g - 1]);
    const trackY = (seg: Seg) => {
        const g = seg.gap;
        const t = trackCount[g];
        const top = gapTop(g);
        const h = gapH[g];
        const span = (t - 1) * o.trackSpacing;
        return top + (h - span) / 2 + seg.track * o.trackSpacing;
    };

    const outNodes: LayoutNode[] = nodesIn.map((nd, i) => ({ id: nd.id, x: items[i].x - nd.width / 2, y: layerTop[layer[i]], width: nd.width, height: nd.height, layer: layer[i] }));
    const outEdges: LayoutEdge[] = [];
    for (const { route, steps } of plans) {
        const e = edges[route.chain.edge];
        const c = route.chain.items;
        const s = route.chain.back ? c[c.length - 1] : c[0];
        const d = route.chain.back ? c[0] : c[c.length - 1];
        const sn = outNodes[s];
        const dn = outNodes[d];
        const pts: Point[] = [{ x: route.outX, y: sn.y + sn.height }];
        let x = route.outX;
        for (const st of steps) {
            if (!st.seg) continue; // sub-pixel shift: stay in the same column
            const ty = trackY(st.seg);
            pts.push({ x, y: ty }, { x: st.x, y: ty });
            x = st.x;
        }
        pts.push({ x: Math.abs(x - route.inX) < 0.5 ? x : route.inX, y: dn.y });
        outEdges.push({ from: e.from, to: e.to, kind: e.kind, back: route.chain.back, points: simplify(pts) });
    }
    // Self loops: out of the bottom-right corner, around the right side, into the top.
    for (const r of routes) {
        if (r.chain.items.length !== 1) continue;
        const e = edges[r.chain.edge];
        const nd = outNodes[r.chain.items[0]];
        const right = nd.x + nd.width;
        const px = right - 18;
        const below = nd.y + nd.height + Math.min(12, gapH[nd.layer + 1] / 2);
        const above = nd.y - Math.min(12, gapH[nd.layer] / 2);
        outEdges.push({ from: e.from, to: e.to, kind: e.kind, back: true, points: [{ x: px, y: nd.y + nd.height }, { x: px, y: below }, { x: right + 14, y: below }, { x: right + 14, y: above }, { x: px, y: above }, { x: px, y: nd.y }] });
    }

    let width = 0;
    for (const nd of outNodes) width = Math.max(width, nd.x + nd.width + (items[index.get(nd.id)!].selfLoop ? 28 : 0));
    for (const e of outEdges) for (const p of e.points) width = Math.max(width, p.x);
    return { nodes: outNodes, edges: outEdges, width: width + o.margin, height };
}

/** Weighted isotonic regression (non-decreasing) via pool-adjacent-violators. */
export function isotonic(values: number[], weights: number[]): number[] {
    const mean: number[] = [];
    const wsum: number[] = [];
    const count: number[] = [];
    for (let i = 0; i < values.length; i++) {
        mean.push(values[i]);
        wsum.push(weights[i]);
        count.push(1);
        while (mean.length > 1 && mean[mean.length - 2] > mean[mean.length - 1]) {
            const w = wsum[wsum.length - 2] + wsum[wsum.length - 1];
            const m = (mean[mean.length - 2] * wsum[wsum.length - 2] + mean[mean.length - 1] * wsum[wsum.length - 1]) / w;
            const c = count[count.length - 2] + count[count.length - 1];
            mean.splice(-2, 2, m);
            wsum.splice(-2, 2, w);
            count.splice(-2, 2, c);
        }
    }
    const outv: number[] = [];
    mean.forEach((m, i) => {
        for (let k = 0; k < count[i]; k++) outv.push(m);
    });
    return outv;
}

/** Drops duplicate and collinear points. */
function simplify(pts: Point[]): Point[] {
    const outp: Point[] = [];
    for (const p of pts) {
        const last = outp[outp.length - 1];
        if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
        if (outp.length >= 2) {
            const a = outp[outp.length - 2];
            const b = last!;
            if ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5)) {
                outp[outp.length - 1] = p;
                continue;
            }
        }
        outp.push(p);
    }
    return outp;
}
