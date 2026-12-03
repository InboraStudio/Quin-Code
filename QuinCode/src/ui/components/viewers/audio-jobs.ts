/**
 * Promise wrapper around the DSP worker, with a main-thread fallback when workers are unavailable.
 * One shared worker for all audio tabs; channel data is copied (structured clone), never transferred,
 * so the caller keeps its buffers.
 */
import { computePeakLevels, timeStretch, type PeakLevel } from './audio-dsp';
import type { DspRequest, DspResponse } from './audio-dsp.worker';

type Pending = { resolve(r: DspResponse): void };

let worker: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
    if (worker !== undefined) return worker;
    try {
        worker = new Worker(new URL('./audio-dsp.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<DspResponse>) => {
            const p = pending.get(e.data.id);
            if (!p) return;
            pending.delete(e.data.id);
            p.resolve(e.data);
        };
        worker.onerror = () => {
            // Worker failed to load: fail pending jobs over to the main thread.
            const w = worker;
            worker = null;
            w?.terminate();
            for (const [id, p] of pending) p.resolve({ id, ok: false, error: '__worker_failed__' });
            pending.clear();
        };
    } catch {
        worker = null;
    }
    return worker;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

function run(req: DistributiveOmit<DspRequest, 'id'>): Promise<DspResponse | null> {
    const w = getWorker();
    if (!w) return Promise.resolve(null);
    const id = ++seq;
    return new Promise((resolve) => {
        pending.set(id, { resolve });
        w.postMessage({ ...req, id } as DspRequest);
    });
}

const idle = () => new Promise<void>((r) => setTimeout(r, 0));

export async function computePeaksAsync(channels: Float32Array[]): Promise<PeakLevel[][]> {
    const res = await run({ type: 'peaks', channels });
    if (res?.ok && res.peaks) return res.peaks;
    if (res && !res.ok && res.error !== '__worker_failed__') throw new Error(res.error);
    // Fallback: one channel per macrotask so the UI stays responsive.
    const out: PeakLevel[][] = [];
    for (const c of channels) {
        await idle();
        out.push(computePeakLevels(c));
    }
    return out;
}

export async function timeStretchAsync(channels: Float32Array[], sampleRate: number, factor: number): Promise<Float32Array[]> {
    const res = await run({ type: 'stretch', channels, sampleRate, factor });
    if (res?.ok && res.channels) return res.channels;
    if (res && !res.ok && res.error !== '__worker_failed__') throw new Error(res.error);
    await idle();
    return timeStretch(channels, sampleRate, factor);
}
