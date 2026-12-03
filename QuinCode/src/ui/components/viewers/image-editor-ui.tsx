/**
 * Chrome for the image editor: the left tool rail, the contextual options bar, the colour
 * picker and the in-canvas text box. Restrained, monochrome, Figma/Pixelmator-like.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
    ArrowUpRight,
    Bold,
    Check,
    Circle,
    Copy,
    Crop,
    Eraser,
    Hand,
    Minus,
    PaintBucket,
    Paintbrush,
    Pencil,
    Pipette,
    ScanText,
    Shapes,
    Square,
    SquareDashed,
    Trash2,
    Type,
    VenetianMask,
    X,
} from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { Input } from '@/ui/components/ui/input';
import { Kbd } from '@/ui/components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/ui/select';
import { Slider } from '@/ui/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { cn } from '@/ui/lib/utils';
import type { ImageView } from './ImageStage';
import { ASPECTS, FONTS, fontString, type EditorTools, type ShapeKind, type TextDraft, type ToolId, type ToolSettings } from './image-editor';
import { parseHex, rgbaToHex, type Rect } from './image-tools';
import { clamp, copyText } from './shared';

// ---------------------------------------------------------------- tool rail

const RAIL: ({ id: ToolId; label: string; key: string; icon: ReactNode } | '-')[] = [
    { id: 'move', label: 'Move / pan', key: 'H', icon: <Hand /> },
    { id: 'select', label: 'Rectangle select', key: 'M', icon: <SquareDashed /> },
    { id: 'crop', label: 'Crop', key: 'C', icon: <Crop /> },
    '-',
    { id: 'brush', label: 'Brush', key: 'B', icon: <Paintbrush /> },
    { id: 'pencil', label: 'Pencil (pixel)', key: 'N', icon: <Pencil /> },
    { id: 'eraser', label: 'Eraser', key: 'E', icon: <Eraser /> },
    { id: 'fill', label: 'Fill bucket', key: 'G', icon: <PaintBucket /> },
    '-',
    { id: 'shape', label: 'Shapes', key: 'U', icon: <Shapes /> },
    { id: 'text', label: 'Text', key: 'T', icon: <Type /> },
    { id: 'redact', label: 'Blur / pixelate region', key: 'R', icon: <VenetianMask /> },
    { id: 'eyedropper', label: 'Eyedropper', key: 'I', icon: <Pipette /> },
];

export function ToolRail({ tool, onTool, settings, setSettings }: { tool: ToolId; onTool: (t: ToolId) => void; settings: ToolSettings; setSettings: (p: Partial<ToolSettings>) => void }) {
    return (
        <div className="flex w-10 shrink-0 animate-in flex-col items-center gap-0.5 border-r border-border/60 bg-panel py-1.5 duration-300 ease-smooth fade-in-0 slide-in-from-left-2">
            {RAIL.map((t, i) =>
                t === '-' ? (
                    <div key={i} className="my-1 h-px w-5 bg-border/80" />
                ) : (
                    <Tooltip key={t.id}>
                        <TooltipTrigger asChild>
                            <button
                                aria-label={t.label}
                                aria-pressed={tool === t.id}
                                onClick={() => onTool(t.id)}
                                className={cn(
                                    'flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 ease-soft hover:bg-accent/60 hover:text-foreground [&_svg]:size-4',
                                    tool === t.id && 'bg-accent text-foreground hover:bg-accent',
                                )}
                            >
                                {t.icon}
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side="right" className="flex items-center gap-2">
                            {t.label}
                            <Kbd>{t.key}</Kbd>
                        </TooltipContent>
                    </Tooltip>
                ),
            )}
            <div className="flex-1" />
            <ColorSwatchButton settings={settings} setSettings={setSettings} />
        </div>
    );
}

// ---------------------------------------------------------------- colour picker

function hexToHsv(hex: string): [number, number, number] {
    const c = parseHex(hex) ?? [0, 0, 0, 255];
    const r = c[0] / 255;
    const g = c[1] / 255;
    const b = c[2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    return [h, max ? d / max : 0, max];
}

function hsvToHex(h: number, s: number, v: number): string {
    const f = (n: number) => {
        const k = (n + h / 60) % 6;
        return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return rgbaToHex([f(5) * 255, f(3) * 255, f(1) * 255, 255]);
}

const PALETTE = ['#000000', '#ffffff', '#8e8e93', '#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff', '#6e56cf', '#d6409f', '#a18072'];

function ColorSwatchButton({ settings, setSettings }: { settings: ToolSettings; setSettings: (p: Partial<ToolSettings>) => void }) {
    return (
        <Popover>
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                        <button aria-label="Colour" className="mb-1 flex size-8 items-center justify-center rounded-md hover:bg-accent/60">
                            <span className="size-5 rounded-full border border-white/15 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]" style={{ background: settings.color }} />
                        </button>
                    </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Colour · {settings.color}</TooltipContent>
            </Tooltip>
            <PopoverContent side="right" align="end" sideOffset={8} className="w-60 p-3" onOpenAutoFocus={(e) => e.preventDefault()}>
                <ColorPicker value={settings.color} recent={settings.recent} onChange={(color) => setSettings({ color })} />
            </PopoverContent>
        </Popover>
    );
}

export function ColorPicker({ value, recent, onChange }: { value: string; recent: string[]; onChange: (hex: string) => void }) {
    const [hsv, setHsv] = useState(() => hexToHsv(value));
    const [hex, setHex] = useState(value);
    const lastEmitted = useRef(value);
    useEffect(() => {
        if (value.toLowerCase() === lastEmitted.current.toLowerCase()) return;
        lastEmitted.current = value;
        setHsv(hexToHsv(value));
        setHex(value);
    }, [value]);
    const emit = (h: number, s: number, v: number) => {
        setHsv([h, s, v]);
        const x = hsvToHex(h, s, v);
        lastEmitted.current = x;
        setHex(x);
        onChange(x);
    };
    const drag = (el: HTMLElement, e: React.PointerEvent, fn: (fx: number, fy: number) => void) => {
        el.setPointerCapture(e.pointerId);
        const r = el.getBoundingClientRect();
        const at = (cx: number, cy: number) => fn(clamp((cx - r.left) / r.width, 0, 1), clamp((cy - r.top) / r.height, 0, 1));
        at(e.clientX, e.clientY);
        const move = (ev: PointerEvent) => at(ev.clientX, ev.clientY);
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
    };
    const [h, s, v] = hsv;
    return (
        <div className="flex flex-col gap-2.5">
            <div
                className="relative h-32 w-full cursor-crosshair touch-none rounded-md"
                style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))` }}
                onPointerDown={(e) => drag(e.currentTarget, e, (fx, fy) => emit(h, fx, 1 - fy))}
            >
                <span
                    className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
                    style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%` }}
                />
            </div>
            <div
                className="relative h-2.5 w-full cursor-pointer touch-none rounded-full"
                style={{ background: 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)' }}
                onPointerDown={(e) => drag(e.currentTarget, e, (fx) => emit(fx * 360, s, v))}
            >
                <span
                    className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
                    style={{ left: `${(h / 360) * 100}%` }}
                />
            </div>
            <div className="flex items-center gap-2">
                <span className="size-6 shrink-0 rounded border border-border" style={{ background: value }} />
                <Input
                    value={hex}
                    spellCheck={false}
                    className="h-6 px-1.5 font-mono text-[11px] md:text-[11px]"
                    onChange={(e) => {
                        setHex(e.target.value);
                        const c = parseHex(e.target.value);
                        if (c) {
                            const x = rgbaToHex(c);
                            lastEmitted.current = x;
                            setHsv(hexToHsv(x));
                            onChange(x);
                        }
                    }}
                />
                <Button variant="ghost" size="icon-xs" aria-label="Copy colour" className="text-muted-foreground" onClick={() => void copyText(value, 'Colour copied')}>
                    <Copy />
                </Button>
            </div>
            <SwatchRow colors={PALETTE} value={value} onPick={onChange} />
            {recent.length > 0 && (
                <div className="flex flex-col gap-1">
                    <span className="text-[10px] tracking-wide text-muted-foreground uppercase">Recent</span>
                    <SwatchRow colors={recent} value={value} onPick={onChange} />
                </div>
            )}
        </div>
    );
}

function SwatchRow({ colors, value, onPick }: { colors: string[]; value: string; onPick: (c: string) => void }) {
    return (
        <div className="grid grid-cols-12 gap-1">
            {colors.map((c) => (
                <button
                    key={c}
                    title={c}
                    onClick={() => onPick(c)}
                    className={cn('aspect-square rounded-[3px] border border-white/10 transition-transform duration-150 ease-soft hover:scale-110', c.toLowerCase() === value.toLowerCase() && 'outline outline-1 outline-offset-1 outline-foreground/70')}
                    style={{ background: c }}
                />
            ))}
        </div>
    );
}

// ---------------------------------------------------------------- options bar

/** Compact, neutral slider styling (no accent fill) for tool options and the inspector. */
export const QUIET_SLIDER =
    '[&_[data-slot=slider-thumb]]:size-3 [&_[data-slot=slider-thumb]]:border-foreground/30 [&_[data-slot=slider-thumb]]:shadow-[0_1px_2px_rgba(0,0,0,0.4)] [&_[data-slot=slider-track]]:h-[3px] [&_[data-slot=slider-range]]:bg-foreground/45';

function Field({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex shrink-0 items-center gap-2">
            <span className="text-[11px] text-muted-foreground">{label}</span>
            {children}
        </div>
    );
}

export function SliderField({ label, value, min, max, step = 1, unit = '', width = 'w-24', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; width?: string; onChange: (v: number) => void }) {
    return (
        <Field label={label}>
            <Slider className={cn(width, QUIET_SLIDER)} value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
            <NumberBox value={value} min={min} max={max} unit={unit} onChange={onChange} />
        </Field>
    );
}

export function NumberBox({ value, min, max, unit, onChange, className }: { value: number; min: number; max: number; unit?: string; onChange: (v: number) => void; className?: string }) {
    const [text, setText] = useState(String(value));
    useEffect(() => setText(String(value)), [value]);
    const commit = () => {
        const n = Number(text);
        if (Number.isFinite(n)) onChange(clamp(Math.round(n), min, max));
        else setText(String(value));
    };
    return (
        <div className={cn('relative', className)}>
            <input
                value={text}
                inputMode="numeric"
                onChange={(e) => setText(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        commit();
                        (e.target as HTMLInputElement).blur();
                    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        onChange(clamp(value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1), min, max));
                    }
                    e.stopPropagation();
                }}
                className={cn('h-6 w-11 rounded-md border border-border/70 bg-transparent px-1.5 text-right text-[11px] tabular-nums outline-none focus:border-ring', unit && 'pr-4')}
            />
            {unit && <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground">{unit}</span>}
        </div>
    );
}

function Toggle({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    aria-label={label}
                    aria-pressed={active}
                    onClick={onClick}
                    className={cn('flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground [&_svg]:size-3.5', active && 'bg-accent text-foreground')}
                >
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

function BarButton({ children, onClick, disabled, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; title?: string }) {
    return (
        <Button variant="ghost" size="xs" title={title} disabled={disabled} className="h-6 text-[11px] font-normal text-muted-foreground hover:text-foreground" onClick={onClick}>
            {children}
        </Button>
    );
}

function Hint({ children }: { children: ReactNode }) {
    return <span className="truncate text-[11px] text-muted-foreground/80">{children}</span>;
}

const Sep = () => <div className="mx-1 h-4 w-px shrink-0 bg-border/80" />;

const SHAPES: { id: ShapeKind; label: string; icon: ReactNode }[] = [
    { id: 'line', label: 'Line', icon: <Minus /> },
    { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight /> },
    { id: 'rect', label: 'Rectangle', icon: <Square /> },
    { id: 'ellipse', label: 'Ellipse', icon: <Circle /> },
];

export function OptionsBar({
    tool,
    settings: s,
    set,
    editor,
    onExtractText,
    onCopySelection,
}: {
    tool: ToolId;
    settings: ToolSettings;
    set: (p: Partial<ToolSettings>) => void;
    editor: EditorTools;
    onExtractText: () => void;
    onCopySelection: () => void;
}) {
    let body: ReactNode;
    switch (tool) {
        case 'move':
            body = <Hint>Drag to pan · scroll to zoom · hold Space with any tool to pan</Hint>;
            break;
        case 'select': {
            const sel = editor.selection;
            body = sel ? (
                <>
                    <span className="text-[11px] text-foreground tabular-nums">
                        {sel.w} × {sel.h}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                        at {sel.x}, {sel.y}
                    </span>
                    <Sep />
                    <BarButton onClick={onCopySelection} title="Copy (Ctrl+C)">
                        <Copy />
                        Copy
                    </BarButton>
                    <BarButton onClick={editor.cropToSelection}>
                        <Crop />
                        Crop
                    </BarButton>
                    <BarButton onClick={editor.deleteSelection} title="Delete (Del)">
                        <Trash2 />
                        Delete
                    </BarButton>
                    <BarButton onClick={onExtractText}>
                        <ScanText />
                        Extract text
                    </BarButton>
                    <Sep />
                    <BarButton onClick={() => editor.setSelection(null)} title="Deselect (Esc)">
                        Deselect
                    </BarButton>
                    <Hint>Drag inside to move · Alt+drag to duplicate</Hint>
                </>
            ) : (
                <>
                    <Hint>Drag to select · Shift for a square · Ctrl+A selects all</Hint>
                    <BarButton onClick={editor.selectAll}>Select all</BarButton>
                </>
            );
            break;
        }
        case 'brush':
            body = (
                <>
                    <SliderField label="Size" value={s.brushSize} min={1} max={400} unit="px" onChange={(v) => set({ brushSize: v })} />
                    <SliderField label="Hardness" value={s.brushHardness} min={0} max={100} unit="%" onChange={(v) => set({ brushHardness: v })} />
                    <SliderField label="Opacity" value={s.brushOpacity} min={1} max={100} unit="%" onChange={(v) => set({ brushOpacity: v })} />
                    <SliderField label="Smoothing" value={s.smoothing} min={0} max={90} unit="%" width="w-20" onChange={(v) => set({ smoothing: v })} />
                    <Hint>[ ] size · Shift+click for a straight line · Alt+click picks colour</Hint>
                </>
            );
            break;
        case 'pencil':
            body = (
                <>
                    <SliderField label="Size" value={s.pencilSize} min={1} max={64} unit="px" onChange={(v) => set({ pencilSize: v })} />
                    <SliderField label="Opacity" value={s.pencilOpacity} min={1} max={100} unit="%" onChange={(v) => set({ pencilOpacity: v })} />
                    <Toggle label="Remove doubled corner pixels on 1px lines" active={s.pixelPerfect} onClick={() => set({ pixelPerfect: !s.pixelPerfect })}>
                        Pixel perfect
                    </Toggle>
                    <Hint>Aliased, whole pixels · Shift+click for a straight line</Hint>
                </>
            );
            break;
        case 'eraser':
            body = (
                <>
                    <SliderField label="Size" value={s.eraserSize} min={1} max={400} unit="px" onChange={(v) => set({ eraserSize: v })} />
                    {!s.eraserPixel && <SliderField label="Hardness" value={s.eraserHardness} min={0} max={100} unit="%" onChange={(v) => set({ eraserHardness: v })} />}
                    <SliderField label="Opacity" value={s.eraserOpacity} min={1} max={100} unit="%" onChange={(v) => set({ eraserOpacity: v })} />
                    <Toggle label="Erase whole pixels (pixel art)" active={s.eraserPixel} onClick={() => set({ eraserPixel: !s.eraserPixel })}>
                        Pixel
                    </Toggle>
                    <Hint>Erases to transparency</Hint>
                </>
            );
            break;
        case 'fill':
            body = (
                <>
                    <SliderField label="Tolerance" value={s.fillTolerance} min={0} max={255} onChange={(v) => set({ fillTolerance: v })} />
                    <SliderField label="Opacity" value={s.fillOpacity} min={1} max={100} unit="%" onChange={(v) => set({ fillOpacity: v })} />
                    <Hint>Fills the contiguous area under the cursor</Hint>
                </>
            );
            break;
        case 'eyedropper':
            body = (
                <>
                    <span className="size-4 rounded-sm border border-border" style={{ background: s.color }} />
                    <span className="font-mono text-[11px]">{s.color}</span>
                    <BarButton onClick={() => void copyText(s.color, 'Colour copied')}>
                        <Copy />
                        Copy colour
                    </BarButton>
                    <Hint>Click to pick a colour for the brush</Hint>
                </>
            );
            break;
        case 'shape':
            body = (
                <>
                    <ToggleGroup type="single" size="sm" value={s.shape} onValueChange={(v) => v && set({ shape: v as ShapeKind })} className="gap-0.5">
                        {SHAPES.map((x) => (
                            <Tooltip key={x.id}>
                                <TooltipTrigger asChild>
                                    <ToggleGroupItem value={x.id} aria-label={x.label} className="h-6 min-w-6 rounded-md px-1 text-muted-foreground aria-checked:bg-accent aria-checked:text-foreground data-[state=on]:text-foreground [&_svg]:size-3.5">
                                        {x.icon}
                                    </ToggleGroupItem>
                                </TooltipTrigger>
                                <TooltipContent>{x.label}</TooltipContent>
                            </Tooltip>
                        ))}
                    </ToggleGroup>
                    <Sep />
                    {(s.shape === 'line' || s.shape === 'arrow' || !s.shapeFill) && <SliderField label="Width" value={s.shapeWidth} min={1} max={64} unit="px" onChange={(v) => set({ shapeWidth: v })} />}
                    {(s.shape === 'rect' || s.shape === 'ellipse') && (
                        <ToggleGroup type="single" size="sm" value={s.shapeFill ? 'fill' : 'stroke'} onValueChange={(v) => v && set({ shapeFill: v === 'fill' })} className="gap-0.5">
                            <ToggleGroupItem value="stroke" className="h-6 rounded-md px-2 text-[11px] text-muted-foreground data-[state=on]:text-foreground">
                                Stroke
                            </ToggleGroupItem>
                            <ToggleGroupItem value="fill" className="h-6 rounded-md px-2 text-[11px] text-muted-foreground data-[state=on]:text-foreground">
                                Fill
                            </ToggleGroupItem>
                        </ToggleGroup>
                    )}
                    <Hint>Shift constrains · Alt draws from the centre</Hint>
                </>
            );
            break;
        case 'text':
            body = (
                <>
                    <Select value={s.fontFamily} onValueChange={(v) => set({ fontFamily: v })}>
                        <SelectTrigger size="sm" className="h-6! w-24 gap-1 border-border/70 px-2 text-[11px] shadow-none">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {FONTS.map((f) => (
                                <SelectItem key={f.id} value={f.id} className="text-[12px]" style={{ fontFamily: f.id }}>
                                    {f.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <SliderField label="Size" value={s.fontSize} min={6} max={400} unit="px" onChange={(v) => set({ fontSize: v })} />
                    <Toggle label="Bold" active={s.fontBold} onClick={() => set({ fontBold: !s.fontBold })}>
                        <Bold />
                    </Toggle>
                    <Sep />
                    {editor.textDraft ? (
                        <>
                            <BarButton onClick={editor.commitText} title="Commit (Ctrl+Enter)">
                                <Check />
                                Commit
                            </BarButton>
                            <BarButton onClick={() => editor.setTextDraft(null)} title="Cancel (Esc)">
                                <X />
                                Cancel
                            </BarButton>
                        </>
                    ) : (
                        <Hint>Click on the image to add text</Hint>
                    )}
                </>
            );
            break;
        case 'crop': {
            const cr = editor.crop;
            body = (
                <>
                    <Select value={s.cropAspect} onValueChange={editor.setCropAspect}>
                        <SelectTrigger size="sm" className="h-6! w-24 gap-1 border-border/70 px-2 text-[11px] shadow-none">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {ASPECTS.map((a) => (
                                <SelectItem key={a.id} value={a.id} className="text-[12px]">
                                    {a.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {cr && <CropSize crop={cr} onChange={editor.setCrop} />}
                    <BarButton onClick={editor.snapCropPow2} title="Snap width and height to powers of two (textures)">
                        Power of two
                    </BarButton>
                    <Sep />
                    <BarButton onClick={editor.applyCrop} title="Apply (Enter)">
                        <Check />
                        Apply
                    </BarButton>
                    <BarButton onClick={editor.resetCrop} title="Reset (Esc)">
                        Reset
                    </BarButton>
                </>
            );
            break;
        }
        case 'redact':
            body = (
                <>
                    <ToggleGroup type="single" size="sm" value={s.redactMode} onValueChange={(v) => v && set({ redactMode: v as ToolSettings['redactMode'] })} className="gap-0.5">
                        <ToggleGroupItem value="pixelate" className="h-6 rounded-md px-2 text-[11px] text-muted-foreground data-[state=on]:text-foreground">
                            Pixelate
                        </ToggleGroupItem>
                        <ToggleGroupItem value="blur" className="h-6 rounded-md px-2 text-[11px] text-muted-foreground data-[state=on]:text-foreground">
                            Blur
                        </ToggleGroupItem>
                    </ToggleGroup>
                    <SliderField label="Strength" value={s.redactStrength} min={2} max={64} unit="px" onChange={(v) => set({ redactStrength: v })} />
                    <Hint>Drag over the area to hide</Hint>
                </>
            );
            break;
    }
    return (
        <div key={tool} className="flex h-9 shrink-0 animate-in items-center gap-3 overflow-x-auto border-b border-border/60 bg-panel px-3 duration-200 ease-soft fade-in-0 [scrollbar-width:none]">
            {body}
        </div>
    );
}

function CropSize({ crop, onChange }: { crop: Rect; onChange: (r: Rect) => void }) {
    return (
        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <NumberBox value={crop.w} min={1} max={65535} onChange={(w) => onChange({ ...crop, w })} className="[&_input]:w-14" />
            <span>×</span>
            <NumberBox value={crop.h} min={1} max={65535} onChange={(h) => onChange({ ...crop, h })} className="[&_input]:w-14" />
        </div>
    );
}

// ---------------------------------------------------------------- in-canvas widgets

/** Brush outline that follows the pointer (moved imperatively by the editor hook). */
export function BrushCursor({ cursorRef }: { cursorRef: React.RefObject<HTMLDivElement | null> }) {
    return (
        <div
            ref={cursorRef}
            className="pointer-events-none absolute top-0 left-0 border border-white/90 opacity-0 shadow-[0_0_0_1px_rgba(0,0,0,0.55)] mix-blend-difference"
            style={{ willChange: 'transform' }}
        />
    );
}

/** Editable text box shown until the text is committed (rasterised). */
export function TextDraftBox({ draft, settings, imageView, onChange, onCommit, onCancel }: { draft: TextDraft; settings: ToolSettings; imageView: ImageView; onChange: (d: TextDraft) => void; onCommit: () => void; onCancel: () => void }) {
    const ref = useRef<HTMLTextAreaElement | null>(null);
    const v = imageView.view;
    const fs = settings.fontSize * v.zoom;
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.width = '0px';
        el.style.height = '0px';
        el.style.width = `${Math.max(fs * 2, el.scrollWidth + fs * 0.6)}px`;
        el.style.height = `${el.scrollHeight}px`;
    }, [draft.text, fs, settings.fontFamily, settings.fontBold]);
    useEffect(() => {
        const t = setTimeout(() => ref.current?.focus(), 0);
        return () => clearTimeout(t);
    }, []);
    return (
        <textarea
            ref={ref}
            value={draft.text}
            placeholder="Type…"
            spellCheck={false}
            wrap="off"
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onChange({ ...draft, text: e.target.value })}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') onCancel();
                else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onCommit();
            }}
            className="absolute animate-in resize-none overflow-hidden bg-transparent p-0 outline outline-1 outline-offset-2 outline-white/50 duration-150 fade-in-0 placeholder:text-white/40"
            style={{
                left: v.x + draft.x * v.zoom,
                top: v.y + draft.y * v.zoom,
                font: fontString({ ...settings, fontSize: fs }),
                lineHeight: `${Math.round(settings.fontSize * 1.25) * v.zoom}px`,
                paddingTop: settings.fontSize * 0.1 * v.zoom,
                color: settings.color,
                caretColor: settings.color,
            }}
        />
    );
}
