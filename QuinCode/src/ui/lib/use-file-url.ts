import { useEffect, useState } from 'react';
import { api } from './api';
import { extname } from './paths';

const MIME: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon',
    svg: 'image/svg+xml', avif: 'image/avif', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4',
    aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', pdf: 'application/pdf',
};

export function mimeFor(path: string): string {
    return MIME[extname(path)] ?? 'application/octet-stream';
}

/** Reads a file through the bridge and exposes it as a blob: URL (revoked on change/unmount). */
export function useFileUrl(path: string | null | undefined, reloadToken = 0): { url: string | null; bytes: Uint8Array | null; error: string | null } {
    const [state, setState] = useState<{ url: string | null; bytes: Uint8Array | null; error: string | null }>({ url: null, bytes: null, error: null });
    useEffect(() => {
        if (!path) {
            setState({ url: null, bytes: null, error: null });
            return;
        }
        let url: string | null = null;
        let alive = true;
        api.fs
            .readBinary(path)
            .then((bytes) => {
                if (!alive) return;
                url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeFor(path) }));
                setState({ url, bytes, error: null });
            })
            .catch((err) => alive && setState({ url: null, bytes: null, error: err?.message ?? String(err) }));
        return () => {
            alive = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [path, reloadToken]);
    return state;
}
