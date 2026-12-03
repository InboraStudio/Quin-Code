/**
 * Small UI pieces for the audio editor: fade popover with curve picker, curve glyphs,
 * and the <audio>-element fallback player (used when the runtime cannot decode the file).
 */
import { useEffect, useRef, useState } from 'react';
import { FileAudio, Pause, Play, Repeat, SkipBack, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/ui/popover';
import { Slider } from '@/ui/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { cn } from '@/ui/lib/utils';
import { fadeCurve, FADE_SHAPES, type Fade, type FadeShape } from './audio-dsp';
import { QUIET_SLIDER } from './audio-effects-rack';
import { clamp, errorMessage, formatTime, ToolButton } from './shared';

export function CurveGlyph({ shape, dir = 'in', className }: { shape: FadeShape; dir?: 'in' | 'out'; className?: string }) {
    const pts = Array.from({ length: 17 }, (_, i) => {
        const u = i / 16;
        const g = fadeCurve(shape, dir === 'in' ? u : 1 - u);
        return `${(1 + u * 14).toFixed(2)},${(15 - g * 14).toFixed(2)}`;
    }).join(' ');
    return (
        <svg viewBox="0 0 16 16" className={cn('size-4', className)} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
            <polyline points={pts} />
        </svg>
    );
}

export function FadeControl({
    which,
    fade,
    max,
    onChange,
    onCommit,
}: {
    which: 'in' | 'out';
    fade: Fade;
    max: number;
    onChange(f: Fade): void;
    onCommit(): void;
}) {
    const label = which === 'in' ? 'Fade in' : 'Fade out';
    const active = fade.length > 0;
    return (
        <Popover onOpenChange={(open) => !open && onCommit()}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                        <Button
                            variant="ghost"
                            size="xs"
                            className={cn('gap-1.5 text-[12px] font-normal text-muted-foreground tabular-nums hover:text-foreground', active && 'text-foreground')}
                            aria-label={label}
                        >
                            <CurveGlyph shape={fade.shape} dir={which} className="size-3.5" />
                            <span className="hidden @[760px]:inline">{label}</span>
                            <span className={cn('text-[11px]', !active && 'text-muted-foreground/70')}>{active ? `${fade.length.toFixed(2)}s` : 'off'}</span>
                        </Button>
                    </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent side="top">{label} — or drag the handle on the waveform</TooltipContent>
            </Tooltip>
            <PopoverContent side="top" align="center" className="w-64 p-3 animate-pop-in">
                <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                        <span className="text-[12px] font-medium">{label}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">{fade.length.toFixed(2)} s</span>
                    </div>
                    <Slider
                        className={QUIET_SLIDER}
                        min={0}
                        max={Math.max(0.01, max)}
                        step={0.01}
                        value={[Math.min(fade.length, max)]}
                        onValueChange={([length]) => onChange({ ...fade, length })}
                        onValueCommit={() => onCommit()}
                        aria-label={`${label} length`}
                    />
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] text-muted-foreground">Curve</span>
                        <ToggleGroup
                            type="single"
                            variant="outline"
                            size="sm"
                            className="w-full"
                            value={fade.shape}
                            onValueChange={(v) => {
                                if (!v) return;
                                onChange({ ...fade, shape: v as FadeShape });
                                onCommit();
                            }}
                        >
                            {FADE_SHAPES.map((s) => (
                                <Tooltip key={s.value}>
                                    <TooltipTrigger asChild>
                                        <ToggleGroupItem value={s.value} className="flex-1 text-muted-foreground data-[state=on]:text-foreground" aria-label={s.label}>
                                            <CurveGlyph shape={s.value} dir={which} />
                                        </ToggleGroupItem>
                                    </TooltipTrigger>
                                    <TooltipContent>{s.label}</TooltipContent>
                                </Tooltip>
                            ))}
                        </ToggleGroup>
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Basic <audio>-element player for files the runtime can play but not decode (or that are too large to edit). */
export function FallbackPlayer({ url, title, meta, notice, autoplay, loopDefault }: { url: string; title: string; meta: string; notice: string; autoplay: boolean; loopDefault: boolean }) {
    const ref = useRef<HTMLAudioElement | null>(null);
    const [playing, setPlaying] = useState(false);
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolume] = useState(1);
    const [muted, setMuted] = useState(false);
    const [loop, setLoop] = useState(loopDefault);
    const [speed, setSpeed] = useState(1);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const a = ref.current;
        if (!a) return;
        a.volume = volume;
        a.muted = muted;
        a.loop = loop;
        a.playbackRate = speed;
        a.preservesPitch = true;
    }, [volume, muted, loop, speed]);

    useEffect(() => {
        if (!playing) return;
        let raf = 0;
        const tick = () => {
            if (ref.current) setTime(ref.current.currentTime);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing]);

    const toggle = () => {
        const a = ref.current;
        if (!a) return;
        if (a.paused) a.play().catch((err) => setError(errorMessage(err)));
        else a.pause();
    };
    const seek = (t: number) => {
        const a = ref.current;
        if (!a) return;
        a.currentTime = clamp(t, 0, a.duration || 0);
        setTime(a.currentTime);
    };

    return (
        <div
            className="flex h-full w-full items-center justify-center bg-editor p-6 outline-none"
            tabIndex={-1}
            onKeyDown={(e) => {
                if (e.key === ' ') {
                    e.preventDefault();
                    toggle();
                }
            }}
        >
            <audio
                ref={ref}
                src={url}
                preload="auto"
                onLoadedMetadata={(e) => {
                    setDuration(e.currentTarget.duration);
                    if (autoplay) e.currentTarget.play().catch(() => undefined);
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onError={() => setError('This audio format cannot be played by the runtime.')}
            />
            <div className="flex w-full max-w-3xl flex-col gap-4 rounded-xl border border-border/60 bg-panel p-5 animate-fade-in">
                <div className="flex items-center gap-3">
                    <div className="grid size-9 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <FileAudio className="size-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium">{title}</div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">{meta}</div>
                    </div>
                </div>
                <div className="rounded-md border border-border/60 bg-editor px-3 py-2 text-[12px] text-muted-foreground">{notice}</div>
                <div className="flex items-center gap-2">
                    <ToolButton label="Back to start" onClick={() => seek(0)}>
                        <SkipBack />
                    </ToolButton>
                    <Button size="icon-sm" variant="secondary" className="rounded-full" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
                        {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
                    </Button>
                    <span className="w-24 text-[12px] text-muted-foreground tabular-nums">
                        {formatTime(time, true)} / {formatTime(duration, true)}
                    </span>
                    <Slider className={cn('flex-1', QUIET_SLIDER)} min={0} max={Math.max(duration, 0.001)} step={0.01} value={[Math.min(time, duration)]} onValueChange={([v]) => seek(v)} aria-label="Seek" />
                    <ToolButton label={loop ? 'Loop: on' : 'Loop: off'} active={loop} onClick={() => setLoop((v) => !v)}>
                        <Repeat />
                    </ToolButton>
                    <Button variant="ghost" size="xs" className="w-11 text-[12px] text-muted-foreground tabular-nums" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])}>
                        {speed}×
                    </Button>
                    <ToolButton label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted((m) => !m)}>
                        {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
                    </ToolButton>
                    <Slider className={cn('w-20', QUIET_SLIDER)} min={0} max={1} step={0.01} value={[muted ? 0 : volume]} onValueChange={([v]) => (setVolume(v), v > 0 && setMuted(false))} aria-label="Volume" />
                </div>
                {error && <div className="text-[11px] text-destructive">{error}</div>}
            </div>
        </div>
    );
}
