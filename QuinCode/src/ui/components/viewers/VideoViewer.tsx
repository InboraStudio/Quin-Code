import { useEffect, useRef, useState } from 'react';
import { extname } from '@/ui/lib/paths';
import { useFileUrl } from '@/ui/lib/use-file-url';
import type { Tab } from '@/ui/store/editor';
import { formatBytes, formatTime, Spinner, StatusLine, useFileReload, ViewerMessage } from './shared';

export default function VideoViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const { url, bytes, error } = useFileUrl(path, reload);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [meta, setMeta] = useState<{ w: number; h: number; duration: number } | null>(null);
    const [mediaError, setMediaError] = useState<string | null>(null);

    // Hidden tabs don't keep playing.
    useEffect(() => {
        if (!visible) videoRef.current?.pause();
    }, [visible]);

    if (error) return <ViewerMessage tone="error" title="Cannot open video" detail={error} />;
    if (!url) return <Spinner label="Loading video…" />;

    return (
        <div className="flex h-full w-full flex-col">
            <div className="flex min-h-0 flex-1 items-center justify-center bg-black/60 p-4">
                {mediaError ? (
                    <ViewerMessage tone="error" title="Cannot play this video" detail={mediaError} />
                ) : (
                    <video
                        ref={videoRef}
                        src={url}
                        controls
                        preload="metadata"
                        className="max-h-full max-w-full rounded-md bg-black shadow-lg outline-none"
                        onLoadedMetadata={(e) => setMeta({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight, duration: e.currentTarget.duration })}
                        onError={() => setMediaError('The codec or container is not supported by the runtime (try MP4/H.264 or WebM/VP9).')}
                    />
                )}
            </div>
            <StatusLine>
                <span>{meta ? `${meta.w} × ${meta.h}` : '—'}</span>
                <span>{meta ? formatTime(meta.duration) : '—'}</span>
                <span>{formatBytes(bytes?.byteLength)}</span>
                <span>{extname(path).toUpperCase()}</span>
            </StatusLine>
        </div>
    );
}
