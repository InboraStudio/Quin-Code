/**
 * Compact effects rack: one card per effect with an on/off switch and a few parameters.
 * Tweaking a parameter of a disabled effect enables it. Presets cover common game needs.
 */
import { ChevronDown, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { Button } from '@/ui/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { Slider } from '@/ui/components/ui/slider';
import { Switch } from '@/ui/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { cn } from '@/ui/lib/utils';
import { cloneEffects, DEFAULT_EFFECTS, PRESETS, type EffectKey, type EffectsState } from './audio-graph';

/** Calm slider: thin neutral track, small thumb (primary stays for small indicators only). */
export const QUIET_SLIDER =
    '[&_[data-slot=slider-track]]:h-1 [&_[data-slot=slider-range]]:bg-foreground/45 [&_[data-slot=slider-thumb]]:size-3 [&_[data-slot=slider-thumb]]:border-foreground/30 [&_[data-slot=slider-thumb]]:shadow-none [&_[data-slot=slider-thumb]]:transition-transform [&_[data-slot=slider-thumb]]:duration-150 [&_[data-slot=slider-thumb]]:hover:ring-2';

const fmtHz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} kHz` : `${Math.round(v)} Hz`);
const fmtDb = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`.replace('-', '−');
const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
const fmtMs = (v: number) => (v >= 1 ? `${v.toFixed(2)} s` : `${Math.round(v * 1000)} ms`);

function Param({
    label,
    value,
    min,
    max,
    step = 0.01,
    log,
    format,
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    log?: boolean;
    format(v: number): string;
    onChange(v: number): void;
}) {
    // Log sliders run over 0..1000 internally.
    const toSlider = (v: number) => (log ? (Math.log(v / min) / Math.log(max / min)) * 1000 : v);
    const fromSlider = (s: number) => (log ? min * Math.pow(max / min, s / 1000) : s);
    return (
        <div className="grid grid-cols-[4.5rem_1fr_3.75rem] items-center gap-2">
            <span className="truncate text-[11px] text-muted-foreground">{label}</span>
            <Slider
                className={QUIET_SLIDER}
                min={log ? 0 : min}
                max={log ? 1000 : max}
                step={log ? 1 : step}
                value={[toSlider(value)]}
                onValueChange={([s]) => onChange(fromSlider(s))}
                aria-label={label}
            />
            <span className="text-right text-[11px] text-foreground/80 tabular-nums">{format(value)}</span>
        </div>
    );
}

function Card({ title, on, onToggle, onReset, children, footer }: { title: string; on: boolean; onToggle(v: boolean): void; onReset(): void; children: ReactNode; footer?: ReactNode }) {
    return (
        <div className={cn('flex min-w-0 flex-col gap-2 rounded-lg border border-border/60 bg-panel/70 p-2.5 transition-colors duration-200 ease-soft', on && 'border-border bg-panel')}>
            <div className="flex h-5 items-center gap-2">
                <Switch size="sm" checked={on} onCheckedChange={onToggle} aria-label={`${title} on/off`} />
                <span className={cn('flex-1 truncate text-[12px] font-medium transition-colors duration-200', !on && 'text-muted-foreground')}>{title}</span>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-xs" className="size-5 text-muted-foreground/70 hover:text-foreground" aria-label={`Reset ${title}`} onClick={onReset}>
                            <RotateCcw className="size-3" />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>Reset</TooltipContent>
                </Tooltip>
            </div>
            <div className={cn('flex flex-col gap-1.5 transition-opacity duration-200 ease-soft', !on && 'opacity-55')}>{children}</div>
            {footer}
        </div>
    );
}

export const EffectsRack = memo(function EffectsRack({
    effects,
    onChange,
    open,
    onOpenChange,
    stretching,
}: {
    effects: EffectsState;
    onChange(e: EffectsState): void;
    open: boolean;
    onOpenChange(v: boolean): void;
    stretching: boolean;
}) {
    const set = <K extends EffectKey>(key: K, patch: Partial<EffectsState[K]>, enable = true) => {
        onChange({ ...effects, [key]: { ...effects[key], ...patch, ...(enable && !('on' in patch) ? { on: true } : null) } });
    };
    const reset = (key: EffectKey) => onChange({ ...effects, [key]: { ...cloneEffects(DEFAULT_EFFECTS)[key], on: effects[key].on } });
    const activeCount = (Object.keys(effects) as EffectKey[]).filter((k) => effects[k].on).length;
    const e = effects;

    return (
        <div className="shrink-0 border-t border-border/60 bg-panel">
            <div className="flex h-8 items-center gap-1 px-2">
                <button
                    type="button"
                    className="flex h-6 items-center gap-1.5 rounded-md px-1.5 text-[12px] font-medium text-foreground/90 transition-colors duration-150 hover:bg-accent"
                    onClick={() => onOpenChange(!open)}
                    aria-expanded={open}
                >
                    <ChevronDown className={cn('size-3.5 text-muted-foreground transition-transform duration-300 ease-smooth', !open && '-rotate-90')} />
                    Effects
                    {activeCount > 0 && (
                        <span className="ml-0.5 flex items-center gap-1 text-[11px] font-normal text-muted-foreground tabular-nums">
                            <span className="size-1.5 rounded-full bg-primary" />
                            {activeCount} on
                        </span>
                    )}
                </button>
                <div className="flex-1" />
                {stretching && (
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground animate-fade-in">
                        <Loader2 className="size-3 animate-spin" /> Time-stretching…
                    </span>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" className="text-[12px] font-normal text-muted-foreground hover:text-foreground">
                            <Sparkles /> Presets
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-60">
                        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Game presets</DropdownMenuLabel>
                        {PRESETS.map((p) => (
                            <DropdownMenuItem
                                key={p.name}
                                className="flex flex-col items-start gap-0 text-[12px]"
                                onSelect={() => {
                                    onChange(p.apply(effects));
                                    onOpenChange(true);
                                }}
                            >
                                <span>{p.name}</span>
                                <span className="text-[11px] text-muted-foreground">{p.description}</span>
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-[12px]" onSelect={() => onChange(cloneEffects(DEFAULT_EFFECTS))}>
                            Clear all effects
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            {/* Soft open / close via grid-rows interpolation */}
            <div className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-smooth', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
                <div className="min-h-0 overflow-hidden">
                    <div className="grid max-h-[34vh] grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2 overflow-y-auto px-2 pb-2">
                        <Card title="Equalizer" on={e.eq.on} onToggle={(on) => set('eq', { on })} onReset={() => reset('eq')}>
                            <Param label="Low" value={e.eq.low} min={-18} max={18} step={0.5} format={fmtDb} onChange={(low) => set('eq', { low })} />
                            <Param label="Mid" value={e.eq.mid} min={-18} max={18} step={0.5} format={fmtDb} onChange={(mid) => set('eq', { mid })} />
                            <Param label="Mid freq" value={e.eq.midFreq} min={200} max={8000} log format={fmtHz} onChange={(midFreq) => set('eq', { midFreq })} />
                            <Param label="High" value={e.eq.high} min={-18} max={18} step={0.5} format={fmtDb} onChange={(high) => set('eq', { high })} />
                        </Card>
                        <Card title="Filter" on={e.filter.on} onToggle={(on) => set('filter', { on })} onReset={() => reset('filter')}>
                            <Param label="High-pass" value={e.filter.highpass} min={20} max={4000} log format={fmtHz} onChange={(highpass) => set('filter', { highpass })} />
                            <Param label="Low-pass" value={e.filter.lowpass} min={200} max={20000} log format={fmtHz} onChange={(lowpass) => set('filter', { lowpass })} />
                        </Card>
                        <Card title="Compressor" on={e.comp.on} onToggle={(on) => set('comp', { on })} onReset={() => reset('comp')}>
                            <Param label="Threshold" value={e.comp.threshold} min={-60} max={0} step={0.5} format={fmtDb} onChange={(threshold) => set('comp', { threshold })} />
                            <Param label="Ratio" value={e.comp.ratio} min={1} max={20} step={0.1} format={(v) => `${v.toFixed(1)}:1`} onChange={(ratio) => set('comp', { ratio })} />
                            <Param label="Attack" value={e.comp.attack} min={0.001} max={0.2} log format={fmtMs} onChange={(attack) => set('comp', { attack })} />
                            <Param label="Release" value={e.comp.release} min={0.02} max={1} log format={fmtMs} onChange={(release) => set('comp', { release })} />
                            <Param label="Makeup" value={e.comp.makeup} min={0} max={24} step={0.5} format={fmtDb} onChange={(makeup) => set('comp', { makeup })} />
                        </Card>
                        <Card title="Reverb" on={e.reverb.on} onToggle={(on) => set('reverb', { on })} onReset={() => reset('reverb')}>
                            <Param label="Mix" value={e.reverb.mix} min={0} max={1} format={fmtPct} onChange={(mix) => set('reverb', { mix })} />
                            <Param label="Size" value={e.reverb.size} min={0.2} max={6} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={(size) => set('reverb', { size })} />
                            <Param label="Damping" value={e.reverb.damping} min={0} max={0.9} format={fmtPct} onChange={(damping) => set('reverb', { damping })} />
                        </Card>
                        <Card title="Echo" on={e.echo.on} onToggle={(on) => set('echo', { on })} onReset={() => reset('echo')}>
                            <Param label="Time" value={e.echo.time} min={0.02} max={1.5} log format={fmtMs} onChange={(time) => set('echo', { time })} />
                            <Param label="Feedback" value={e.echo.feedback} min={0} max={0.9} format={fmtPct} onChange={(feedback) => set('echo', { feedback })} />
                            <Param label="Mix" value={e.echo.mix} min={0} max={1} format={fmtPct} onChange={(mix) => set('echo', { mix })} />
                        </Card>
                        <Card
                            title="Speed & pitch"
                            on={e.speed.on}
                            onToggle={(on) => set('speed', { on })}
                            onReset={() => reset('speed')}
                            footer={
                                <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                                    <Switch size="sm" checked={e.speed.preservePitch} onCheckedChange={(preservePitch) => set('speed', { preservePitch })} />
                                    Preserve pitch when changing speed
                                </label>
                            }
                        >
                            <Param label="Speed" value={e.speed.speed} min={0.5} max={2} log format={(v) => `${v.toFixed(2)}×`} onChange={(speed) => set('speed', { speed })} />
                            <Param label="Pitch" value={e.speed.semitones} min={-12} max={12} step={0.5} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} st`.replace('-', '−')} onChange={(semitones) => set('speed', { semitones })} />
                        </Card>
                        <Card title="Stereo & output" on={e.stereo.on} onToggle={(on) => set('stereo', { on })} onReset={() => reset('stereo')}>
                            <Param
                                label="Pan"
                                value={e.stereo.pan}
                                min={-1}
                                max={1}
                                format={(v) => (Math.abs(v) < 0.005 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`)}
                                onChange={(pan) => set('stereo', { pan })}
                            />
                            <Param label="Output" value={e.stereo.output} min={-24} max={12} step={0.5} format={fmtDb} onChange={(output) => set('stereo', { output })} />
                        </Card>
                    </div>
                </div>
            </div>
        </div>
    );
});
