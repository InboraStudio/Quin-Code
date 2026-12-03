/**
 * Off-main-thread DSP for the audio editor: multi-resolution peaks and WSOLA time-stretch.
 */
import { computePeakLevels, timeStretch, type PeakLevel } from './audio-dsp';

export type DspRequest =
    | { id: number; type: 'peaks'; channels: Float32Array[] }
    | { id: number; type: 'stretch'; channels: Float32Array[]; sampleRate: number; factor: number };

export type DspResponse =
    | { id: number; ok: true; peaks?: PeakLevel[][]; channels?: Float32Array[] }
    | { id: number; ok: false; error: string };

const ctx = self as unknown as {
    onmessage: ((e: MessageEvent<DspRequest>) => void) | null;
    postMessage(msg: DspResponse, transfer?: Transferable[]): void;
};

ctx.onmessage = (e: MessageEvent<DspRequest>) => {
    const req = e.data;
    try {
        if (req.type === 'peaks') {
            const peaks = req.channels.map((c) => computePeakLevels(c));
            const transfer = peaks.flatMap((ls) => ls.map((l) => l.data.buffer as ArrayBuffer));
            ctx.postMessage({ id: req.id, ok: true, peaks } satisfies DspResponse, transfer);
        } else {
            const channels = timeStretch(req.channels, req.sampleRate, req.factor);
            ctx.postMessage({ id: req.id, ok: true, channels } satisfies DspResponse, channels.map((c) => c.buffer as ArrayBuffer));
        }
    } catch (err) {
        ctx.postMessage({ id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies DspResponse);
    }
};
