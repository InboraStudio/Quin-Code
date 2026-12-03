/**
 * Image decoding/encoding helpers for the image viewer.
 * Only real browser encoders are offered (PNG, JPEG, WebP) — no fake BMP/ICO "conversions".
 */
import { useEffect, useState } from 'react';
import { api } from '@/ui/lib/api';
import { mimeFor } from '@/ui/lib/use-file-url';
import { basename, dirname, extname, join } from '@/ui/lib/paths';
import { getSetting } from '@/ui/store/settings';
import { errorMessage } from './shared';

export interface DecodedImage {
    image: HTMLImageElement;
    url: string;
    bytes: Uint8Array;
    width: number;
    height: number;
}

export type ExportFormat = 'png' | 'jpeg' | 'webp';
export const EXPORT_FORMATS: { id: ExportFormat; label: string; mime: string; ext: string; lossy: boolean }[] = [
    { id: 'png', label: 'PNG', mime: 'image/png', ext: 'png', lossy: false },
    { id: 'jpeg', label: 'JPEG', mime: 'image/jpeg', ext: 'jpg', lossy: true },
    { id: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp', lossy: true },
];

async function tgaToBlob(bytes: Uint8Array): Promise<Blob> {
    const { TGALoader } = await import('three/examples/jsm/loaders/TGALoader.js');
    const copy = bytes.slice().buffer as ArrayBuffer;
    // The typings claim a DataTexture; at runtime `parse` returns raw texture data.
    const tex = new TGALoader().parse(copy) as unknown as { data: Uint8Array; width: number; height: number };
    const canvas = document.createElement('canvas');
    canvas.width = tex.width;
    canvas.height = tex.height;
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(tex.data), tex.width, tex.height), 0, 0);
    return canvasToBlob(canvas, 'image/png');
}

export async function decodeImageBlob(blob: Blob): Promise<{ image: HTMLImageElement; url: string }> {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    try {
        await image.decode();
    } catch (err) {
        URL.revokeObjectURL(url);
        throw new Error('The image could not be decoded (unsupported or corrupt file).');
    }
    return { image, url };
}

/** Reads + decodes an image file (TGA is decoded in JS). Revokes its blob URL on change/unmount. */
export function useDecodedImage(path: string | null, reloadToken: number): { data: DecodedImage | null; error: string | null; loading: boolean } {
    const [state, setState] = useState<{ data: DecodedImage | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
    useEffect(() => {
        if (!path) return;
        let alive = true;
        let url: string | null = null;
        setState((s) => ({ ...s, loading: true }));
        (async () => {
            const bytes = await api.fs.readBinary(path);
            const blob = extname(path) === 'tga' ? await tgaToBlob(bytes) : new Blob([bytes as BlobPart], { type: mimeFor(path) });
            const decoded = await decodeImageBlob(blob);
            if (!alive) {
                URL.revokeObjectURL(decoded.url);
                return;
            }
            url = decoded.url;
            setState({ data: { ...decoded, bytes, width: decoded.image.naturalWidth, height: decoded.image.naturalHeight }, error: null, loading: false });
        })().catch((err) => alive && setState({ data: null, error: errorMessage(err), loading: false }));
        return () => {
            alive = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [path, reloadToken]);
    return state;
}

export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
    return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Encoding to ${mime} failed.`))), mime, quality),
    );
}

export function imageToCanvas(source: CanvasImageSource, width: number, height: number, background?: string): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    if (background) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(source, 0, 0, width, height);
    return canvas;
}

/** Encodes with a real encoder and verifies the browser didn't silently fall back to PNG. */
export async function encodeImage(source: CanvasImageSource, width: number, height: number, format: ExportFormat, quality = 0.92): Promise<Blob> {
    const spec = EXPORT_FORMATS.find((f) => f.id === format)!;
    const canvas = imageToCanvas(source, width, height, format === 'jpeg' ? '#ffffff' : undefined);
    const blob = await canvasToBlob(canvas, spec.mime, spec.lossy ? quality : undefined);
    if (blob.type !== spec.mime) throw new Error(`${spec.label} encoding is not supported by this runtime.`);
    return blob;
}

/** Shows a Save As dialog and writes the encoded image. Returns the saved path or null if cancelled. */
export async function exportImageAs(srcPath: string, source: CanvasImageSource, width: number, height: number, format: ExportFormat, quality?: number): Promise<string | null> {
    const spec = EXPORT_FORMATS.find((f) => f.id === format)!;
    const stem = basename(srcPath).replace(/\.[^.]+$/, '');
    const target = await api.dialog.saveAs({
        defaultPath: join(dirname(srcPath), `${stem}.${spec.ext}`),
        filters: [{ name: `${spec.label} image`, extensions: spec.id === 'jpeg' ? ['jpg', 'jpeg'] : [spec.ext] }],
    });
    if (!target) return null;
    const blob = await encodeImage(source, width, height, format, quality);
    // Make sure the extension matches the real encoding.
    const ext = extname(target);
    const okExt = spec.id === 'jpeg' ? ext === 'jpg' || ext === 'jpeg' : ext === spec.ext;
    const finalPath = okExt ? target : `${target}.${spec.ext}`;
    await api.fs.writeBinary(finalPath, new Uint8Array(await blob.arrayBuffer()));
    return finalPath;
}

/** Runs @imgly/background-removal (lazy-loaded) and writes `<name>-nobg.<png|webp>` next to the source. */
export async function removeBackgroundToFile(srcPath: string, bytes: Uint8Array, onProgress: (label: string, fraction: number) => void): Promise<string> {
    const quality = getSetting<string>('assets.bgRemoval.quality');
    const fmt = getSetting<string>('assets.bgRemoval.format') === 'webp' ? 'webp' : 'png';
    onProgress('Loading background remover…', 0);
    const { removeBackground } = await import('@imgly/background-removal');
    const input = new Blob([bytes as BlobPart], { type: mimeFor(srcPath) });
    const result = await removeBackground(input, {
        model: quality === 'low' ? 'isnet_quint8' : quality === 'high' ? 'isnet' : 'isnet_fp16',
        output: { format: fmt === 'webp' ? 'image/webp' : 'image/png', quality: 0.9 },
        progress: (key: string, current: number, total: number) => {
            const frac = total > 0 ? current / total : 0;
            onProgress(key.includes('fetch') ? 'Downloading model…' : key.includes('compute') || key.includes('inference') ? 'Processing…' : 'Working…', frac);
        },
    });
    const stem = basename(srcPath).replace(/\.[^.]+$/, '');
    const out = join(dirname(srcPath), `${stem}-nobg.${fmt}`);
    await api.fs.writeBinary(out, new Uint8Array(await result.arrayBuffer()));
    return out;
}

export function toHex(r: number, g: number, b: number, a?: number): string {
    const h = (n: number) => n.toString(16).padStart(2, '0');
    return `#${h(r)}${h(g)}${h(b)}${a != null && a < 255 ? h(a) : ''}`;
}

/** Formats the editor can write back in place; others (GIF/BMP/ICO/TGA/AVIF…) are Save As only. */
export function writableFormat(path: string): ExportFormat | null {
    const ext = extname(path);
    if (ext === 'png') return 'png';
    if (ext === 'jpg' || ext === 'jpeg') return 'jpeg';
    if (ext === 'webp') return 'webp';
    return null;
}

/** Re-encodes `source` in the file's own format and overwrites it. */
export async function saveImageInPlace(path: string, source: CanvasImageSource, width: number, height: number, quality?: number): Promise<void> {
    const format = writableFormat(path);
    if (!format) throw new Error(`Saving .${extname(path)} files is not supported — use Save As.`);
    const blob = await encodeImage(source, width, height, format, quality);
    await api.fs.writeBinary(path, new Uint8Array(await blob.arrayBuffer()));
}

/** Puts a PNG of `source` on the system clipboard. */
export async function copyImageToClipboard(source: CanvasImageSource, width: number, height: number): Promise<void> {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('Copying images is not supported here.');
    // Passing a promise keeps the user-activation window open while encoding large images.
    const blob = canvasToBlob(imageToCanvas(source, width, height), 'image/png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}
