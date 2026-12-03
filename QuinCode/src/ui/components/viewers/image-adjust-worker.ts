/// <reference lib="webworker" />
/**
 * Full-resolution adjustment pass off the main thread. Receives raw RGBA (transferred) and
 * posts the processed pixels back (transferred).
 */
import { applyAdjustments, type AdjustParams } from './image-adjust';

interface Req {
    id: number;
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
    params: AdjustParams;
}

self.onmessage = (e: MessageEvent<Req>) => {
    const { id, width, height, data, params } = e.data;
    try {
        const out = applyAdjustments({ width, height, data }, params, 1);
        (self as unknown as Worker).postMessage({ id, data: out.data }, [out.data.buffer]);
    } catch (err) {
        (self as unknown as Worker).postMessage({ id, error: String(err) });
    }
};
