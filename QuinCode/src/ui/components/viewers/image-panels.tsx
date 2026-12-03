/**
 * Right-hand inspector panels (Adjust, Extract text) and the small dialogs of the image editor
 * (resize, canvas size, save confirmation).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Link2, Link2Off, RotateCcw, ScanText, WifiOff, X } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/ui/components/ui/alert-dialog';
import { Button } from '@/ui/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/ui/dialog';
import { Progress } from '@/ui/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/ui/select';
import { Slider } from '@/ui/components/ui/slider';
import { Switch } from '@/ui/components/ui/switch';
import { Textarea } from '@/ui/components/ui/textarea';
import { cn } from '@/ui/lib/utils';
import { notify } from '@/ui/store/notifications';
import { applyAdjustments, DEFAULT_ADJUST, isIdentity, type AdjustParams } from './image-adjust';
import type { ImageDoc } from './image-doc';
import type { OcrEngine, OcrResult, OcrWord } from './image-ocr';
import { ANCHORS, type Anchor, type Rect, type Resample } from './image-tools';
import { NumberBox, QUIET_SLIDER } from './image-editor-ui';
import { clamp, copyText, errorMessage } from './shared';

// ---------------------------------------------------------------- inspector shell

export function Inspector({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
    return (
        <div className="flex w-72 shrink-0 animate-in flex-col border-l border-border/60 bg-panel duration-300 ease-smooth fade-in-0 slide-in-from-right-3">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-border/60 pr-1.5 pl-3">
                <span className="text-[12px] font-medium">{title}</span>
                <Button variant="ghost" size="icon-xs" aria-label="Close panel" className="text-muted-foreground hover:text-foreground" onClick={onClose}>
                    <X />
                </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
            {footer && <div className="flex shrink-0 items-center gap-2 border-t border-border/60 p-2.5">{footer}</div>}
        </div>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-3 border-b border-border/40 px-3 py-3 last:border-b-0">
            <span className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">{title}</span>
            {children}
        </div>
    );
}

function AdjustSlider({ label, value, min, max, step = 1, def, format, onChange }: { label: string; value: number; min: number; max: number; step?: number; def: number; format?: (v: number) => string; onChange: (v: number) => void }) {
    const changed = value !== def;
    return (
        <div className="group flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
                <button className={cn('text-left transition-colors', changed ? 'text-foreground' : 'text-muted-foreground')} title="Double-click to reset" onDoubleClick={() => onChange(def)}>
                    {label}
                </button>
                <span className={cn('tabular-nums', changed ? 'text-foreground' : 'text-muted-foreground')}>{format ? format(value) : value}</span>
            </div>
            <Slider className={cn(QUIET_SLIDER, def !== min && "[&_[data-slot=slider-range]]:bg-transparent")} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} onDoubleClick={() => onChange(def)} />
        </div>
    );
}

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

// ---------------------------------------------------------------- adjustments

const PREVIEW_MAX = 1280;

let adjustWorker: Worker | null = null;
let adjustSeq = 0;
function runAdjustWorker(img: ImageData, params: AdjustParams): Promise<Uint8ClampedArray> {
    return new Promise((resolve, reject) => {
        try {
            adjustWorker ??= new Worker(new URL('./image-adjust-worker.ts', import.meta.url), { type: 'module' });
        } catch (err) {
            reject(err);
            return;
        }
        const id = ++adjustSeq;
        const w = adjustWorker;
        const onMsg = (e: MessageEvent<{ id: number; data?: Uint8ClampedArray; error?: string }>) => {
            if (e.data.id !== id) return;
            w.removeEventListener('message', onMsg);
            w.removeEventListener('error', onErr);
            if (e.data.data) resolve(e.data.data);
            else reject(new Error(e.data.error ?? 'Adjustment failed'));
        };
        const onErr = (e: ErrorEvent) => {
            w.removeEventListener('message', onMsg);
            w.removeEventListener('error', onErr);
            adjustWorker = null;
            reject(new Error(e.message || 'Adjustment worker failed'));
        };
        w.addEventListener('message', onMsg);
        w.addEventListener('error', onErr);
        const copy = new Uint8ClampedArray(img.data);
        w.postMessage({ id, width: img.width, height: img.height, data: copy, params }, [copy.buffer]);
    });
}

/**
 * Live, non-destructive adjustments. The preview runs on a downscaled copy (≤ 1280px) on the
 * main thread; "Apply" runs the full-resolution pass in a worker and records one undo step.
 */
export function AdjustPanel({ doc, onPreview, onClose }: { doc: ImageDoc; onPreview: (c: HTMLCanvasElement | null) => void; onClose: () => void }) {
    const [p, setP] = useState<AdjustParams>(DEFAULT_ADJUST);
    const [applying, setApplying] = useState(false);
    const set = (patch: Partial<AdjustParams>) => setP((old) => ({ ...old, ...patch }));
    const rev = doc.getState().revision;

    // Downscaled source for previews (rebuilt when the document changes).
    const preview = useMemo(() => {
        const k = Math.min(1, PREVIEW_MAX / Math.max(doc.width, doc.height));
        const w = Math.max(1, Math.round(doc.width * k));
        const h = Math.max(1, Math.round(doc.height * k));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(doc.base, 0, 0, w, h);
        return { canvas: c, ctx: g, src: g.getImageData(0, 0, w, h), scale: k };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doc, rev]);

    const raf = useRef<number | null>(null);
    useEffect(() => {
        if (raf.current != null) cancelAnimationFrame(raf.current);
        if (isIdentity(p)) {
            onPreview(null);
            return;
        }
        raf.current = requestAnimationFrame(() => {
            raf.current = null;
            const out = applyAdjustments({ width: preview.src.width, height: preview.src.height, data: preview.src.data }, p, preview.scale);
            preview.ctx.putImageData(new ImageData(out.data, out.width, out.height), 0, 0);
            onPreview(preview.canvas);
        });
        return () => {
            if (raf.current != null) cancelAnimationFrame(raf.current);
        };
    }, [p, preview, onPreview]);

    useEffect(() => () => onPreview(null), [onPreview]);

    const apply = async () => {
        if (isIdentity(p) || applying) return;
        setApplying(true);
        try {
            const img = doc.readAll();
            let data: Uint8ClampedArray;
            try {
                data = await runAdjustWorker(img, p);
            } catch {
                data = applyAdjustments({ width: img.width, height: img.height, data: img.data }, p, 1).data;
            }
            doc.commitPixels('Adjustments', { x: 0, y: 0, w: img.width, h: img.height }, new ImageData(new Uint8ClampedArray(data), img.width, img.height));
            setP(DEFAULT_ADJUST);
            onPreview(null);
        } catch (err) {
            notify.error('Could not apply adjustments', errorMessage(err));
        } finally {
            setApplying(false);
        }
    };

    const dirty = !isIdentity(p);
    return (
        <Inspector
            title="Adjust"
            onClose={onClose}
            footer={
                <>
                    <Button variant="ghost" size="sm" className="h-7 text-[12px] text-muted-foreground" disabled={!dirty || applying} onClick={() => setP(DEFAULT_ADJUST)}>
                        <RotateCcw />
                        Reset
                    </Button>
                    <div className="flex-1" />
                    <Button size="sm" className="h-7 text-[12px]" disabled={!dirty || applying} onClick={() => void apply()}>
                        {applying ? 'Applying…' : 'Apply'}
                    </Button>
                </>
            }
        >
            <Section title="Light">
                <AdjustSlider label="Exposure" value={p.exposure} min={-3} max={3} step={0.05} def={0} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`} onChange={(v) => set({ exposure: v })} />
                <AdjustSlider label="Brightness" value={p.brightness} min={-100} max={100} def={0} format={signed} onChange={(v) => set({ brightness: v })} />
                <AdjustSlider label="Contrast" value={p.contrast} min={-100} max={100} def={0} format={signed} onChange={(v) => set({ contrast: v })} />
                <AdjustSlider label="Gamma" value={p.gamma} min={0.2} max={3} step={0.01} def={1} format={(v) => v.toFixed(2)} onChange={(v) => set({ gamma: v })} />
            </Section>
            <Section title="Colour">
                <AdjustSlider label="Temperature" value={p.temperature} min={-100} max={100} def={0} format={signed} onChange={(v) => set({ temperature: v })} />
                <AdjustSlider label="Saturation" value={p.saturation} min={-100} max={100} def={0} format={signed} onChange={(v) => set({ saturation: v })} />
                <AdjustSlider label="Hue" value={p.hue} min={-180} max={180} def={0} format={(v) => `${v}°`} onChange={(v) => set({ hue: v })} />
            </Section>
            <Section title="Effects">
                <AdjustSlider label="Grayscale" value={p.grayscale} min={0} max={100} def={0} format={(v) => `${v}%`} onChange={(v) => set({ grayscale: v })} />
                <AdjustSlider label="Sepia" value={p.sepia} min={0} max={100} def={0} format={(v) => `${v}%`} onChange={(v) => set({ sepia: v })} />
                <AdjustSlider label="Posterize" value={p.posterize} min={0} max={32} def={0} format={(v) => (v < 2 ? 'Off' : `${v} levels`)} onChange={(v) => set({ posterize: v === 1 ? 2 : v })} />
                <label className="flex items-center justify-between text-[11px]">
                    <span className={p.invert ? 'text-foreground' : 'text-muted-foreground'}>Invert</span>
                    <Switch size="sm" checked={p.invert} onCheckedChange={(invert) => set({ invert })} />
                </label>
            </Section>
            <Section title="Detail">
                <AdjustSlider label="Sharpen" value={p.sharpen} min={0} max={100} def={0} onChange={(v) => set({ sharpen: v })} />
                <AdjustSlider label="Blur" value={p.blur} min={0} max={50} step={0.5} def={0} format={(v) => `${v} px`} onChange={(v) => set({ blur: v })} />
            </Section>
            {doc.width * doc.height > PREVIEW_MAX * PREVIEW_MAX && <p className="px-3 pb-3 text-[11px] leading-relaxed text-muted-foreground/80">Preview is rendered at reduced resolution; Apply processes the full image.</p>}
        </Inspector>
    );
}

// ---------------------------------------------------------------- OCR

const LANG_KEY = 'qc.imageEditor.ocrLang';

export function OcrPanel({
    getEngine,
    getRegion,
    hasSelection,
    runToken,
    onWords,
    onClose,
}: {
    getEngine: () => Promise<{ engine: OcrEngine; mod: typeof import('./image-ocr') }>;
    getRegion: () => { source: CanvasImageSource; rect: Rect } | null;
    hasSelection: boolean;
    /** Incrementing this starts a run (e.g. "Extract text" from the selection bar). */
    runToken: number;
    onWords: (w: OcrWord[] | null) => void;
    onClose: () => void;
}) {
    const [lang, setLang] = useState(() => localStorage.getItem(LANG_KEY) ?? 'eng');
    const [langs, setLangs] = useState<{ id: string; label: string }[]>([{ id: 'eng', label: 'English' }]);
    const [status, setStatus] = useState<{ label: string; fraction: number | null } | null>(null);
    const [result, setResult] = useState<OcrResult | null>(null);
    const [text, setText] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [boxes, setBoxes] = useState(true);
    const running = useRef(false);

    useEffect(() => {
        void import('./image-ocr').then((m) => setLangs(m.OCR_LANGUAGES));
    }, []);

    const run = useCallback(async () => {
        if (running.current) return;
        const region = getRegion();
        if (!region) return;
        running.current = true;
        setError(null);
        setStatus({ label: 'Loading OCR engine…', fraction: null });
        try {
            const { engine, mod } = await getEngine();
            const { canvas, scale } = mod.prepareOcrCanvas(region.source, region.rect);
            const res = await engine.recognize(canvas, lang, (label, fraction) => setStatus({ label, fraction }), scale, { x: region.rect.x, y: region.rect.y });
            setResult(res);
            setText(res.text);
            if (!res.text) setError('No text was found in this area.');
        } catch (err) {
            setResult(null);
            setError(errorMessage(err));
        } finally {
            running.current = false;
            setStatus(null);
        }
    }, [getEngine, getRegion, lang]);

    useEffect(() => {
        if (runToken > 0) void run();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [runToken]);

    useEffect(() => {
        onWords(boxes && result ? result.words : null);
    }, [boxes, result, onWords]);
    useEffect(() => () => onWords(null), [onWords]);

    const offline = error && /internet|download/i.test(error);
    return (
        <Inspector
            title="Extract text"
            onClose={onClose}
            footer={
                result?.text ? (
                    <>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                            {result.words.length} words · {Math.round(result.confidence)}% confidence
                        </span>
                        <div className="flex-1" />
                        <Button size="sm" className="h-7 text-[12px]" onClick={() => void copyText(text, 'Text copied')}>
                            <Copy />
                            Copy
                        </Button>
                    </>
                ) : undefined
            }
        >
            <div className="flex flex-col gap-3 p-3">
                <div className="flex items-center gap-2">
                    <Select
                        value={lang}
                        onValueChange={(v) => {
                            setLang(v);
                            localStorage.setItem(LANG_KEY, v);
                        }}
                    >
                        <SelectTrigger size="sm" className="h-7! flex-1 border-border/70 px-2 text-[12px] shadow-none">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {langs.map((l) => (
                                <SelectItem key={l.id} value={l.id} className="text-[12px]">
                                    {l.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button size="sm" variant="secondary" className="h-7 text-[12px]" disabled={!!status} onClick={() => void run()}>
                        <ScanText />
                        {result ? 'Run again' : 'Extract'}
                    </Button>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {hasSelection ? 'Reads the selected area.' : 'Reads the whole image. To read just part of it, switch to Edit and select an area (M).'}
                </p>
                {status && (
                    <div className="flex animate-in flex-col gap-1.5 duration-200 fade-in-0">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>{status.label}</span>
                            {status.fraction != null && <span className="tabular-nums">{Math.round(status.fraction * 100)}%</span>}
                        </div>
                        <Progress value={status.fraction != null ? status.fraction * 100 : 15} className={cn('h-1', status.fraction == null && 'animate-pulse')} />
                    </div>
                )}
                {error && (
                    <div className="flex animate-in gap-2 rounded-md border border-border/60 bg-muted/30 p-2.5 text-[11px] leading-relaxed text-muted-foreground duration-200 fade-in-0">
                        {offline && <WifiOff className="mt-0.5 size-3.5 shrink-0" />}
                        <span>{error}</span>
                    </div>
                )}
                {result?.text ? (
                    <div className="flex animate-in flex-col gap-2 duration-300 ease-soft fade-in-0">
                        <Textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} spellCheck={false} className="min-h-40 resize-y bg-editor/60 font-mono text-[12px] leading-relaxed md:text-[12px] dark:bg-editor/60" />
                        <label className="flex items-center justify-between text-[11px] text-muted-foreground">
                            Show word boxes
                            <Switch size="sm" checked={boxes} onCheckedChange={setBoxes} />
                        </label>
                    </div>
                ) : null}
                {!result && !status && !error && <p className="text-[11px] leading-relaxed text-muted-foreground/70">The first run downloads the language data (a few MB); it is cached afterwards.</p>}
            </div>
        </Inspector>
    );
}

/** Draws OCR word boxes in screen space. */
export function drawWordBoxes(ctx: CanvasRenderingContext2D, words: OcrWord[], view: { zoom: number; x: number; y: number }, dpr: number) {
    ctx.save();
    ctx.lineWidth = 1;
    for (const w of words) {
        const x = Math.round((view.x + w.x * view.zoom) * dpr) + 0.5;
        const y = Math.round((view.y + w.y * view.zoom) * dpr) + 0.5;
        const ww = Math.round(w.w * view.zoom * dpr);
        const hh = Math.round(w.h * view.zoom * dpr);
        ctx.fillStyle = w.confidence >= 60 ? 'rgba(80,140,255,0.12)' : 'rgba(255,170,60,0.14)';
        ctx.strokeStyle = w.confidence >= 60 ? 'rgba(80,140,255,0.75)' : 'rgba(255,170,60,0.8)';
        ctx.fillRect(x, y, ww, hh);
        ctx.strokeRect(x, y, ww, hh);
    }
    ctx.restore();
}

// ---------------------------------------------------------------- dialogs

function DialogField({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3 text-[12px]">
            <span className="text-muted-foreground">{label}</span>
            {children}
        </div>
    );
}

export function ResizeDialog({ open, onOpenChange, width, height, pixelArt, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; width: number; height: number; pixelArt: boolean; onApply: (w: number, h: number, mode: Resample) => void }) {
    const [w, setW] = useState(width);
    const [h, setH] = useState(height);
    const [lock, setLock] = useState(true);
    const [mode, setMode] = useState<Resample>(pixelArt ? 'nearest' : 'high');
    useEffect(() => {
        if (!open) return;
        setW(width);
        setH(height);
        setMode(pixelArt ? 'nearest' : 'high');
    }, [open, width, height, pixelArt]);
    const setWidth = (v: number) => {
        setW(v);
        if (lock) setH(Math.max(1, Math.round((v * height) / width)));
    };
    const setHeight = (v: number) => {
        setH(v);
        if (lock) setW(Math.max(1, Math.round((v * width) / height)));
    };
    const pct = Math.round((w / width) * 100);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="gap-5 p-5 sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle className="text-[14px]">Resize image</DialogTitle>
                </DialogHeader>
                <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-2">
                        <NumberBox value={w} min={1} max={16384} unit="px" onChange={setWidth} className="flex-1 [&_input]:h-7 [&_input]:w-full [&_input]:text-[12px]" />
                        <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" aria-label="Lock aspect ratio" aria-pressed={lock} onClick={() => setLock(!lock)}>
                            {lock ? <Link2 /> : <Link2Off />}
                        </Button>
                        <NumberBox value={h} min={1} max={16384} unit="px" onChange={setHeight} className="flex-1 [&_input]:h-7 [&_input]:w-full [&_input]:text-[12px]" />
                    </div>
                    <div className="flex gap-1">
                        {[25, 50, 200, 400].map((k) => (
                            <Button key={k} variant="ghost" size="xs" className={cn('flex-1 text-[11px] text-muted-foreground', pct === k && 'bg-accent text-foreground')} onClick={() => {
                                    setWidth(Math.max(1, Math.round((width * k) / 100)));
                                    if (!lock) setH(Math.max(1, Math.round((height * k) / 100)));
                                }}>
                                {k}%
                            </Button>
                        ))}
                    </div>
                    <DialogField label="Resampling">
                        <Select value={mode} onValueChange={(v) => setMode(v as Resample)}>
                            <SelectTrigger size="sm" className="h-7! w-44 px-2 text-[12px] shadow-none">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="nearest" className="text-[12px]">
                                    Nearest (pixel art)
                                </SelectItem>
                                <SelectItem value="bilinear" className="text-[12px]">
                                    Bilinear
                                </SelectItem>
                                <SelectItem value="high" className="text-[12px]">
                                    High quality
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </DialogField>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                        {width} × {height} → {w} × {h}
                    </p>
                </div>
                <DialogFooter>
                    <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button
                        size="sm"
                        onClick={() => {
                            onApply(w, h, mode);
                            onOpenChange(false);
                        }}
                    >
                        Resize
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function CanvasSizeDialog({ open, onOpenChange, width, height, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; width: number; height: number; onApply: (w: number, h: number, anchor: Anchor) => void }) {
    const [w, setW] = useState(width);
    const [h, setH] = useState(height);
    const [anchor, setAnchor] = useState<Anchor>('c');
    useEffect(() => {
        if (!open) return;
        setW(width);
        setH(height);
    }, [open, width, height]);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="gap-5 p-5 sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle className="text-[14px]">Canvas size</DialogTitle>
                </DialogHeader>
                <div className="flex gap-5">
                    <div className="flex flex-1 flex-col gap-2.5">
                        <DialogField label="Width">
                            <NumberBox value={w} min={1} max={16384} unit="px" onChange={setW} className="[&_input]:h-7 [&_input]:w-24 [&_input]:text-[12px]" />
                        </DialogField>
                        <DialogField label="Height">
                            <NumberBox value={h} min={1} max={16384} unit="px" onChange={setH} className="[&_input]:h-7 [&_input]:w-24 [&_input]:text-[12px]" />
                        </DialogField>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">New area is transparent. Shrinking crops the image.</p>
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                        <span className="text-[11px] text-muted-foreground">Anchor</span>
                        <div className="grid grid-cols-3 gap-1">
                            {ANCHORS.map((a) => (
                                <button
                                    key={a}
                                    aria-label={`Anchor ${a}`}
                                    onClick={() => setAnchor(a)}
                                    className={cn('flex size-6 items-center justify-center rounded border border-border/70 transition-colors hover:bg-accent/60', anchor === a && 'bg-accent')}
                                >
                                    <span className={cn('size-1.5 rounded-full bg-muted-foreground/50', anchor === a && 'bg-foreground')} />
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button
                        size="sm"
                        onClick={() => {
                            onApply(w, h, anchor);
                            onOpenChange(false);
                        }}
                    >
                        Apply
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function SaveConfirmDialog({ open, onOpenChange, fileName, format, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; fileName: string; format: 'png' | 'jpeg' | 'webp'; onConfirm: (quality: number) => void }) {
    const [q, setQ] = useState(92);
    const lossy = format !== 'png';
    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent className="gap-4 p-5 sm:max-w-sm">
                <AlertDialogHeader>
                    <AlertDialogTitle className="text-[14px]">Overwrite {fileName}?</AlertDialogTitle>
                    <AlertDialogDescription className="text-[12px]">The original file is replaced with the edited image. You can still undo in the editor while it stays open.</AlertDialogDescription>
                </AlertDialogHeader>
                {lossy && (
                    <div className="flex items-center gap-3 text-[12px]">
                        <span className="text-muted-foreground">Quality</span>
                        <Slider className={cn("flex-1", QUIET_SLIDER)} value={[q]} min={10} max={100} onValueChange={([v]) => setQ(v)} />
                        <span className="w-8 text-right tabular-nums">{q}</span>
                    </div>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
                    <AlertDialogAction size="sm" onClick={() => onConfirm(clamp(q, 10, 100) / 100)}>
                        <Check />
                        Overwrite
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
