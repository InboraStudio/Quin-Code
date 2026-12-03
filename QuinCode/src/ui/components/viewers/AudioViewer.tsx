/**
 * Audio player with a waveform. The waveform is decoded once with a short-lived
 * AudioContext that is always closed afterwards (no leaked contexts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileAudio, Pause, Play, Repeat, SkipBack, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { Slider } from '@/ui/components/ui/slider';
import { extname } from '@/ui/lib/paths';
import { useFileUrl } from '@/ui/lib/use-file-url';
import type { Tab } from '@/ui/store/editor';
import { useSetting } from '@/ui/store/settings';
import { clamp, errorMessage, formatBytes, formatTime, Spinner, ToolButton, useFileReload, ViewerMessage } from './shared';

interface Waveform {
    peaks: Float32Array; // [min0, max0, min1, max1, ...]
    duration: number;
    sampleRate: number;
    channels: number;
}

const BUCKETS = 4000;

async function decodeWaveform(bytes: Uint8Array): Promise<Waveform> {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    try {
        const buffer = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
        const len = buffer.length;
        const buckets = Math.min(BUCKETS, len);
        const peaks = new Float32Array(buckets * 2);
        const chans = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
        const per = len / buckets;
        for (let b = 0; b < buckets; b++) {
            const start = Math.floor(b * per);
            const end = Math.min(len, Math.floor((b + 1) * per));
            let min = 1;
            let max = -1;
            // Sub-sample long buckets for speed; still catches peaks well.
            const stride = Math.max(1, Math.floor((end - start) / 512));
            for (const data of chans) {
                for (let i = start; i < end; i += stride) {
                    const v = data[i];
                    if (v < min) min = v;
                    if (v > max) max = v;
                }
            }
            peaks[b * 2] = min > max ? 0 : min;
            peaks[b * 2 + 1] = min > max ? 0 : max;
        }
        return { peaks, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels };
    } finally {
        void ctx.close().catch(() => undefined);
    }
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

export default function AudioViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const { url, bytes, error } = useFileUrl(path, reload);
    const autoplay = useSetting<boolean>('assets.audio.autoplay');
    const loopDefault = useSetting<boolean>('assets.audio.loop');

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [wave, setWave] = useState<Waveform | null>(null);
    const [waveError, setWaveError] = useState<string | null>(null);
    const [playing, setPlaying] = useState(false);
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolume] = useState(1);
    const [muted, setMuted] = useState(false);
    const [loop, setLoop] = useState(loopDefault);
    const [speed, setSpeed] = useState(1);
    const [mediaError, setMediaError] = useState<string | null>(null);

    useEffect(() => {
        setLoop(loopDefault);
    }, [loopDefault]);

    useEffect(() => {
        if (!bytes) return;
        let alive = true;
        setWave(null);
        setWaveError(null);
        decodeWaveform(bytes)
            .then((w) => alive && setWave(w))
            .catch((err) => alive && setWaveError(errorMessage(err) || 'Could not decode audio'));
        return () => {
            alive = false;
        };
    }, [bytes]);

    // Keep media element props in sync.
    useEffect(() => {
        const a = audioRef.current;
        if (!a) return;
        a.volume = volume;
        a.muted = muted;
        a.loop = loop;
        a.playbackRate = speed;
    }, [volume, muted, loop, speed, url]);

    // ---- waveform drawing
    const draw = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, w, h);
        const styles = getComputedStyle(canvas);
        const played = styles.getPropertyValue('--wave-played').trim() || '#60a5fa';
        const rest = '#5c5c66';
        const a = audioRef.current;
        const dur = wave?.duration || duration || 0;
        const cur = a ? a.currentTime : 0;
        const progressX = dur > 0 ? (cur / dur) * w : 0;
        const mid = h / 2;
        // Centre line.
        ctx.fillStyle = rest;
        ctx.globalAlpha = 0.4;
        ctx.fillRect(0, Math.floor(mid), w, Math.max(1, dpr));
        ctx.globalAlpha = 1;
        if (wave) {
            const n = wave.peaks.length / 2;
            const barW = Math.max(1, Math.round(dpr));
            for (let x = 0; x < w; x += barW) {
                const b0 = Math.floor((x / w) * n);
                const b1 = Math.max(b0 + 1, Math.floor(((x + barW) / w) * n));
                let min = 0;
                let max = 0;
                for (let b = b0; b < b1 && b < n; b++) {
                    min = Math.min(min, wave.peaks[b * 2]);
                    max = Math.max(max, wave.peaks[b * 2 + 1]);
                }
                const y0 = mid - max * mid * 0.92;
                const y1 = mid - min * mid * 0.92;
                ctx.fillStyle = x < progressX ? played : rest;
                ctx.fillRect(x, y0, barW, Math.max(barW, y1 - y0));
            }
        }
        if (dur > 0) {
            ctx.fillStyle = '#fafafa';
            ctx.fillRect(Math.round(progressX), 0, Math.max(1, Math.round(dpr * 1.5)), h);
        }
    }, [wave, duration]);

    useEffect(() => {
        draw();
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ro = new ResizeObserver(() => draw());
        ro.observe(canvas);
        return () => ro.disconnect();
    }, [draw]);

    // Smooth playhead while playing and visible.
    useEffect(() => {
        if (!playing || !visible) return;
        let raf = 0;
        const tick = () => {
            draw();
            const a = audioRef.current;
            if (a) setTime(a.currentTime);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, visible, draw]);

    const toggle = () => {
        const a = audioRef.current;
        if (!a) return;
        if (a.paused) a.play().catch((err) => setMediaError(errorMessage(err)));
        else a.pause();
    };

    const seekTo = (sec: number) => {
        const a = audioRef.current;
        if (!a) return;
        const dur = a.duration || wave?.duration || 0;
        a.currentTime = clamp(sec, 0, dur || 0);
        setTime(a.currentTime);
        draw();
    };

    const seekDrag = useRef(false);
    const seekFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        const dur = audioRef.current?.duration || wave?.duration || 0;
        seekTo(((e.clientX - r.left) / r.width) * dur);
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.target instanceof HTMLInputElement) return;
        const a = audioRef.current;
        if (!a) return;
        if (e.key === ' ' || e.key === 'k') toggle();
        else if (e.key === 'ArrowLeft') seekTo(a.currentTime - 5);
        else if (e.key === 'ArrowRight') seekTo(a.currentTime + 5);
        else if (e.key === 'Home') seekTo(0);
        else return;
        e.preventDefault();
    };

    if (error) return <ViewerMessage tone="error" title="Cannot open audio file" detail={error} />;
    if (!url) return <Spinner label="Loading audio…" />;

    const dur = duration || wave?.duration || 0;

    return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-editor p-6 outline-none" tabIndex={-1} onKeyDown={onKeyDown}>
            <audio
                ref={audioRef}
                src={url}
                preload="auto"
                onLoadedMetadata={(e) => {
                    setDuration(e.currentTarget.duration);
                    setMediaError(null);
                    if (autoplay) e.currentTarget.play().catch(() => undefined);
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => {
                    setPlaying(false);
                    draw();
                }}
                onEnded={() => setPlaying(false)}
                onTimeUpdate={(e) => !playing && setTime(e.currentTarget.currentTime)}
                onError={() => setMediaError('This audio format cannot be played by the runtime.')}
            />
            <div className="flex w-full max-w-4xl flex-col gap-4 rounded-xl border border-border/60 bg-panel p-5 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-lg bg-pink-500/15 text-pink-400">
                        <FileAudio className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium">{tab.title}</div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                            {extname(path).toUpperCase()} · {formatBytes(bytes?.byteLength)}
                            {wave && ` · ${(wave.sampleRate / 1000).toFixed(1)} kHz · ${wave.channels === 1 ? 'mono' : wave.channels === 2 ? 'stereo' : `${wave.channels} ch`}`}
                            {dur > 0 && ` · ${formatTime(dur)}`}
                        </div>
                    </div>
                </div>
                <div className="relative h-36 w-full overflow-hidden rounded-md bg-background/60">
                    <canvas
                        ref={canvasRef}
                        className="h-full w-full cursor-pointer [--wave-played:var(--color-primary)]"
                        onPointerDown={(e) => {
                            seekDrag.current = true;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            seekFromEvent(e);
                        }}
                        onPointerMove={(e) => seekDrag.current && seekFromEvent(e)}
                        onPointerUp={() => (seekDrag.current = false)}
                    />
                    {!wave && !waveError && <Spinner className="absolute inset-0" label="Decoding waveform…" />}
                    {waveError && <div className="absolute inset-x-0 top-2 text-center text-[11px] text-muted-foreground">Waveform unavailable: {waveError}</div>}
                </div>
                <div className="flex items-center gap-2">
                    <ToolButton label="Back to start" onClick={() => seekTo(0)}>
                        <SkipBack />
                    </ToolButton>
                    <Button size="icon" className="size-9 rounded-full" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
                        {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
                    </Button>
                    <span className="w-28 text-[12px] text-muted-foreground tabular-nums">
                        {formatTime(time, true)} / {formatTime(dur, true)}
                    </span>
                    <Slider className="flex-1" min={0} max={Math.max(dur, 0.001)} step={0.01} value={[Math.min(time, dur)]} onValueChange={([v]) => seekTo(v)} aria-label="Seek" />
                    <ToolButton label={loop ? 'Loop: on' : 'Loop: off'} active={loop} onClick={() => setLoop((v) => !v)}>
                        <Repeat />
                    </ToolButton>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="xs" className="w-12 text-[12px] text-muted-foreground tabular-nums hover:text-foreground">
                                {speed}×
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuRadioGroup value={String(speed)} onValueChange={(v) => setSpeed(Number(v))}>
                                {SPEEDS.map((s) => (
                                    <DropdownMenuRadioItem key={s} value={String(s)} className="text-[12px]">
                                        {s}×
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <ToolButton label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted((m) => !m)}>
                        {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
                    </ToolButton>
                    <Slider className="w-24" min={0} max={1} step={0.01} value={[muted ? 0 : volume]} onValueChange={([v]) => {
                        setVolume(v);
                        if (v > 0) setMuted(false);
                    }} aria-label="Volume" />
                </div>
                {mediaError && <div className="text-[11px] text-destructive">{mediaError}</div>}
            </div>
        </div>
    );
}
