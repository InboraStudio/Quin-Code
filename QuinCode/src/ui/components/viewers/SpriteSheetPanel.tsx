/**
 * Sprite-sheet tools for the image viewer: slice by columns/rows or by frame size,
 * draw the slicing grid over the image and play the frames as an animation.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';
import { Slider } from '@/ui/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/ui/toggle-group';
import type { DrawOverlay } from './ImageStage';
import { clamp, ToolButton } from './shared';

export interface SpriteConfig {
    by: 'grid' | 'size';
    cols: number;
    rows: number;
    frameW: number;
    frameH: number;
    /** 0 = all frames. */
    count: number;
    fps: number;
}

export interface SpriteLayout {
    frameW: number;
    frameH: number;
    cols: number;
    rows: number;
    frames: number;
}

// Remember slicing per file for the session.
const memory = new Map<string, SpriteConfig>();

function guess(width: number, height: number): SpriteConfig {
    let cols = 1;
    let rows = 1;
    if (width >= height * 2 && width % height === 0) cols = width / height;
    else if (height >= width * 2 && height % width === 0) rows = height / width;
    else if (width === height) {
        cols = rows = 4;
    }
    return { by: 'grid', cols, rows, frameW: Math.floor(width / cols), frameH: Math.floor(height / rows), count: 0, fps: 12 };
}

export function layoutOf(cfg: SpriteConfig, width: number, height: number): SpriteLayout {
    let frameW: number;
    let frameH: number;
    if (cfg.by === 'grid') {
        frameW = Math.max(1, Math.floor(width / Math.max(1, cfg.cols)));
        frameH = Math.max(1, Math.floor(height / Math.max(1, cfg.rows)));
    } else {
        frameW = clamp(Math.floor(cfg.frameW) || 1, 1, width);
        frameH = clamp(Math.floor(cfg.frameH) || 1, 1, height);
    }
    const cols = Math.max(1, Math.floor(width / frameW));
    const rows = Math.max(1, Math.floor(height / frameH));
    const total = cols * rows;
    const frames = cfg.count > 0 ? Math.min(cfg.count, total) : total;
    return { frameW, frameH, cols, rows, frames };
}

export function useSpriteSheet(path: string, width: number, height: number, enabled: boolean, visible: boolean) {
    const [cfg, setCfgState] = useState<SpriteConfig>(() => memory.get(path) ?? guess(width || 1, height || 1));
    const [frame, setFrame] = useState(0);
    const [playing, setPlaying] = useState(true);

    useEffect(() => {
        if (!width || !height) return;
        setCfgState(memory.get(path) ?? guess(width, height));
        setFrame(0);
    }, [path, width, height]);

    const setCfg = useCallback(
        (patch: Partial<SpriteConfig>) =>
            setCfgState((c) => {
                const next = { ...c, ...patch };
                memory.set(path, next);
                return next;
            }),
        [path],
    );

    const layout = useMemo(() => layoutOf(cfg, width || 1, height || 1), [cfg, width, height]);

    useEffect(() => {
        if (frame >= layout.frames) setFrame(0);
    }, [frame, layout.frames]);

    useEffect(() => {
        if (!enabled || !playing || !visible || layout.frames <= 1) return;
        const id = setInterval(() => setFrame((f) => (f + 1) % layout.frames), 1000 / clamp(cfg.fps, 1, 120));
        return () => clearInterval(id);
    }, [enabled, playing, visible, layout.frames, cfg.fps]);

    const drawOverlay = useCallback<DrawOverlay>(
        (ctx, view, dpr) => {
            const k = view.zoom * dpr;
            const ox = view.x * dpr;
            const oy = view.y * dpr;
            ctx.save();
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
            ctx.beginPath();
            for (let c = 0; c <= layout.cols; c++) {
                const x = Math.round(ox + c * layout.frameW * k) + 0.5;
                ctx.moveTo(x, oy);
                ctx.lineTo(x, oy + layout.rows * layout.frameH * k);
            }
            for (let r = 0; r <= layout.rows; r++) {
                const y = Math.round(oy + r * layout.frameH * k) + 0.5;
                ctx.moveTo(ox, y);
                ctx.lineTo(ox + layout.cols * layout.frameW * k, y);
            }
            ctx.stroke();
            // Dim frames beyond the configured count.
            ctx.fillStyle = 'rgba(0,0,0,0.45)';
            for (let i = layout.frames; i < layout.cols * layout.rows; i++) {
                const c = i % layout.cols;
                const r = Math.floor(i / layout.cols);
                ctx.fillRect(ox + c * layout.frameW * k, oy + r * layout.frameH * k, layout.frameW * k, layout.frameH * k);
            }
            const fc = frame % layout.cols;
            const fr = Math.floor(frame / layout.cols);
            ctx.lineWidth = 2 * dpr;
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.95)';
            ctx.strokeRect(ox + fc * layout.frameW * k, oy + fr * layout.frameH * k, layout.frameW * k, layout.frameH * k);
            ctx.restore();
        },
        [layout, frame],
    );

    return { cfg, setCfg, layout, frame, setFrame, playing, setPlaying, drawOverlay };
}

type Sprite = ReturnType<typeof useSpriteSheet>;

function NumberField({ label, value, onChange, min = 1, max }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
    return (
        <div className="flex flex-col gap-1">
            <Label className="text-[11px] font-normal text-muted-foreground">{label}</Label>
            <Input
                type="number"
                className="h-7 px-2 text-[12px] md:text-[12px]"
                value={value}
                min={min}
                max={max}
                onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) onChange(clamp(v, min, max ?? 100000));
                }}
            />
        </div>
    );
}

export function SpriteSheetPanel({ sprite, source, pixelated }: { sprite: Sprite; source: CanvasImageSource | null; pixelated: boolean }) {
    const { cfg, setCfg, layout, frame, setFrame, playing, setPlaying } = sprite;
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const box = 200;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !source) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = box * dpr;
        canvas.height = box * dpr;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        let scale = Math.min(box / layout.frameW, box / layout.frameH);
        if (pixelated && scale >= 1) scale = Math.floor(scale);
        const dw = layout.frameW * scale * dpr;
        const dh = layout.frameH * scale * dpr;
        ctx.imageSmoothingEnabled = !pixelated;
        const c = frame % layout.cols;
        const r = Math.floor(frame / layout.cols);
        try {
            ctx.drawImage(source, c * layout.frameW, r * layout.frameH, layout.frameW, layout.frameH, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
        } catch {
            /* not ready */
        }
    }, [source, layout, frame, pixelated]);

    const step = (d: number) => {
        setPlaying(false);
        setFrame((f) => (f + d + layout.frames) % layout.frames);
    };

    return (
        <aside className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border/60 bg-panel p-3 text-[12px]">
            <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Sprite sheet</div>
            <div className="qc-checker mx-auto grid place-items-center overflow-hidden rounded-md border border-border/60" style={{ width: box, height: box }}>
                <canvas ref={canvasRef} style={{ width: box, height: box }} />
            </div>
            <div className="flex items-center justify-center gap-1">
                <ToolButton label="Previous frame" onClick={() => step(-1)}>
                    <ChevronLeft />
                </ToolButton>
                <ToolButton label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)}>
                    {playing ? <Pause /> : <Play />}
                </ToolButton>
                <ToolButton label="Next frame" onClick={() => step(1)}>
                    <ChevronRight />
                </ToolButton>
                <span className="ml-2 w-16 text-[11px] text-muted-foreground tabular-nums">
                    {frame + 1} / {layout.frames}
                </span>
            </div>
            <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                    <Label className="text-[11px] font-normal text-muted-foreground">Speed</Label>
                    <span className="text-[11px] tabular-nums">{cfg.fps} fps</span>
                </div>
                <Slider min={1} max={60} step={1} value={[cfg.fps]} onValueChange={([v]) => setCfg({ fps: v })} />
            </div>
            <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                className="w-full"
                value={cfg.by}
                onValueChange={(v) => v && setCfg(v === 'size' ? { by: 'size', frameW: layout.frameW, frameH: layout.frameH } : { by: 'grid', cols: layout.cols, rows: layout.rows })}
            >
                <ToggleGroupItem value="grid" className="flex-1 text-[12px]">
                    Columns × rows
                </ToggleGroupItem>
                <ToggleGroupItem value="size" className="flex-1 text-[12px]">
                    Frame size
                </ToggleGroupItem>
            </ToggleGroup>
            {cfg.by === 'grid' ? (
                <div className="grid grid-cols-2 gap-2">
                    <NumberField label="Columns" value={cfg.cols} onChange={(v) => setCfg({ cols: v })} max={4096} />
                    <NumberField label="Rows" value={cfg.rows} onChange={(v) => setCfg({ rows: v })} max={4096} />
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-2">
                    <NumberField label="Frame width" value={cfg.frameW} onChange={(v) => setCfg({ frameW: v })} max={16384} />
                    <NumberField label="Frame height" value={cfg.frameH} onChange={(v) => setCfg({ frameH: v })} max={16384} />
                </div>
            )}
            <NumberField label="Frame count (0 = all)" value={cfg.count} min={0} max={layout.cols * layout.rows} onChange={(v) => setCfg({ count: v })} />
            <div className="text-[11px] text-muted-foreground tabular-nums">
                {layout.cols} × {layout.rows} grid · {layout.frameW} × {layout.frameH} px frames
            </div>
        </aside>
    );
}
