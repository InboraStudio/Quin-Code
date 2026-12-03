/**
 * "Copy text from image" — OCR with tesseract.js, loaded lazily (this module is only imported
 * when the user runs text extraction).
 *
 * The worker script and the WASM core are bundled locally (Vite `?url` assets, served from
 * 'self' so they satisfy `worker-src 'self' blob:`); only the language data is downloaded from
 * the jsDelivr CDN (allowed by the CSP) and cached in IndexedDB by tesseract.js afterwards.
 */
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreSimdUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import type Tesseract from 'tesseract.js';

export const OCR_LANGUAGES: { id: string; label: string }[] = [
    { id: 'eng', label: 'English' },
    { id: 'deu', label: 'German' },
    { id: 'fra', label: 'French' },
    { id: 'spa', label: 'Spanish' },
    { id: 'ita', label: 'Italian' },
    { id: 'por', label: 'Portuguese' },
    { id: 'nld', label: 'Dutch' },
    { id: 'pol', label: 'Polish' },
    { id: 'rus', label: 'Russian' },
    { id: 'jpn', label: 'Japanese' },
    { id: 'kor', label: 'Korean' },
    { id: 'chi_sim', label: 'Chinese (Simplified)' },
    { id: 'chi_tra', label: 'Chinese (Traditional)' },
];

export interface OcrWord {
    text: string;
    confidence: number;
    /** Bounding box in image pixels. */
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface OcrResult {
    text: string;
    confidence: number;
    words: OcrWord[];
}

export type OcrProgress = (label: string, fraction: number | null) => void;

// Minimal WASM SIMD probe (same bytes as wasm-feature-detect's `simd()`).
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
function hasSimd(): boolean {
    try {
        return WebAssembly.validate(SIMD_PROBE);
    } catch {
        return false;
    }
}

const abs = (u: string) => new URL(u, location.href).href;

function statusLabel(status: string): string {
    if (status.includes('loading tesseract core')) return 'Loading OCR engine…';
    if (status.includes('loading language') || status.includes('loaded language')) return 'Downloading language data…';
    if (status.includes('initializing')) return 'Initializing…';
    if (status.includes('recognizing')) return 'Recognizing text…';
    return 'Working…';
}

/** One tesseract worker, re-used across runs and re-initialised when the language changes. */
export class OcrEngine {
    private worker: Tesseract.Worker | null = null;
    private lang: string | null = null;
    private starting: Promise<Tesseract.Worker> | null = null;
    private progress: OcrProgress | null = null;
    private terminated = false;

    private async ensure(lang: string): Promise<Tesseract.Worker> {
        if (this.worker && this.lang === lang) return this.worker;
        if (this.worker) {
            this.progress?.('Switching language…', null);
            await this.worker.reinitialize(lang);
            this.lang = lang;
            return this.worker;
        }
        if (!this.starting) {
            this.starting = (async () => {
                const mod = (await import('tesseract.js')) as unknown as typeof Tesseract & { default?: typeof Tesseract };
                const createWorker = mod.createWorker ?? mod.default!.createWorker;
                const w = await createWorker(lang, 1 /* OEM.LSTM_ONLY */, {
                    workerPath: abs(workerUrl),
                    corePath: abs(hasSimd() ? coreSimdUrl : coreUrl),
                    workerBlobURL: false,
                    logger: (m: Tesseract.LoggerMessage) => this.progress?.(statusLabel(m.status), typeof m.progress === 'number' ? m.progress : null),
                    errorHandler: () => undefined,
                });
                this.lang = lang;
                return w;
            })();
        }
        try {
            const w = await this.starting;
            if (this.terminated) {
                await w.terminate();
                throw new Error('OCR was cancelled.');
            }
            this.worker = w;
            return w;
        } finally {
            this.starting = null;
        }
    }

    /**
     * Recognises text in `canvas`. `scale` is how much the canvas was enlarged relative to the
     * image and `offset` where it sits in the image, so word boxes come back in image pixels.
     */
    async recognize(canvas: HTMLCanvasElement, lang: string, onProgress: OcrProgress, scale = 1, offset = { x: 0, y: 0 }): Promise<OcrResult> {
        this.progress = onProgress;
        try {
            const worker = await this.ensure(lang);
            onProgress('Recognizing text…', 0);
            const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
            const words: OcrWord[] = [];
            for (const b of data.blocks ?? [])
                for (const p of b.paragraphs)
                    for (const l of p.lines)
                        for (const w of l.words) {
                            if (!w.text.trim()) continue;
                            words.push({
                                text: w.text,
                                confidence: w.confidence,
                                x: offset.x + w.bbox.x0 / scale,
                                y: offset.y + w.bbox.y0 / scale,
                                w: (w.bbox.x1 - w.bbox.x0) / scale,
                                h: (w.bbox.y1 - w.bbox.y0) / scale,
                            });
                        }
            return { text: data.text.replace(/\n{3,}/g, '\n\n').trim(), confidence: data.confidence, words };
        } catch (err) {
            throw new Error(describeOcrError(err));
        } finally {
            this.progress = null;
        }
    }

    async terminate(): Promise<void> {
        this.terminated = true;
        const w = this.worker;
        this.worker = null;
        this.lang = null;
        if (w) await w.terminate().catch(() => undefined);
    }
}

function describeOcrError(err: unknown): string {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (!navigator.onLine || /fetch|network|Failed to load|NetworkError|traineddata/i.test(msg)) {
        return 'Could not download the OCR language data. Check your internet connection — it is only needed once per language, then cached.';
    }
    return msg || 'Text recognition failed.';
}

/** Prepares a region for OCR: upscales small text (tesseract prefers ~30px glyphs) and flattens alpha on white. */
export function prepareOcrCanvas(source: CanvasImageSource, r: { x: number; y: number; w: number; h: number }): { canvas: HTMLCanvasElement; scale: number } {
    const longest = Math.max(r.w, r.h);
    const scale = longest < 600 ? 3 : longest < 1400 ? 2 : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(r.w * scale);
    c.height = Math.round(r.h * scale);
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    return { canvas: c, scale };
}
