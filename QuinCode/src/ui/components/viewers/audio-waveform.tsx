/**
 * Zoomable, scrollable, DPR-aware waveform editor surface.
 *
 * Layers (all sized to the visible viewport, never to the full content width):
 *   - two offscreen canvases holding the waveform in "rest" and "played" colours, rebuilt only
 *     on zoom / scroll / resize / data change from precomputed peak mip levels;
 *   - the visible wave canvas, which per animation frame only composites those two layers
 *     (2 × drawImage) so the played tint follows the playhead cheaply;
 *   - an overlay canvas for selection, fades and the volume envelope (redrawn on change);
 *   - a ruler canvas and a DOM playhead line (transform only).
 * Horizontal scrolling uses a native thin scrollbar strip; wheel / trackpad scroll it,
 * ctrl/cmd + wheel zooms around the pointer, button zooms animate softly.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import {
    envelopeGainAt,
    ENV_MAX_DB,
    ENV_MIN_DB,
    fadeCurve,
    formatClock,
    gainToDb,
    pickPeakLevel,
    rangeMinMax,
    rulerStep,
    sortEnvelope,
    type EnvPoint,
    type Fade,
    type PeakLevel,
} from './audio-dsp';

export interface TimeRange {
    start: number;
    end: number;
}

export type EditTool = 'select' | 'envelope';
export type DragPhase = 'start' | 'move' | 'end';

export interface WaveformHandle {
    zoomBy(factor: number): void;
    fit(): void;
    zoomToRange(r: TimeRange): void;
    /** Called every animation frame while playing (and once on stop). */
    setPlayhead(t: number, follow: boolean): void;
    reveal(t: number): void;
}

export interface WaveformProps {
    ref?: Ref<WaveformHandle>;
    duration: number;
    sampleRate: number;
    channels: readonly Float32Array[];
    peaks: PeakLevel[][] | null;
    merged: boolean;
    tool: EditTool;
    selection: TimeRange | null;
    loopRegion: TimeRange | null;
    cursor: number;
    fadeIn: Fade;
    fadeOut: Fade;
    envelope: readonly EnvPoint[];
    onSelect(r: TimeRange | null): void;
    onSeek(t: number): void;
    onFade(which: 'in' | 'out', length: number, phase: DragPhase): void;
    onEnvelope(points: EnvPoint[], phase: DragPhase): void;
    onZoom?(pxPerSec: number, fitPxPerSec: number): void;
}

const RULER_H = 22;
const PAD = 6; // vertical padding inside each lane (css px)
const MAX_CONTENT_PX = 16_000_000;

// ---------------------------------------------------------------- colours

interface Palette {
    rest: string;
    played: string;
    line: string;
    fg: string;
    muted: string;
    primary: string;
    dark: boolean;
}

function parseColor(c: string): [number, number, number] | null {
    c = c.trim();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (hex) {
        let h = hex[1];
        if (h.length === 3) h = h.replace(/./g, (x) => x + x);
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    const rgb = /rgba?\(([^)]+)\)/.exec(c);
    if (rgb) {
        const [r, g, b] = rgb[1].split(/[ ,/]+/).map(Number);
        return [r, g, b];
    }
    return null;
}

const rgba = ([r, g, b]: [number, number, number], a: number) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function readPalette(el: Element): Palette {
    const s = getComputedStyle(el);
    const v = (n: string, d: string) => parseColor(s.getPropertyValue(n)) ?? parseColor(d)!;
    const fg = v('--foreground', '#ececef');
    const muted = v('--muted-foreground', '#9a9aa3');
    const primary = v('--primary', '#a78bfa');
    const bg = v('--editor', '#1e1e21');
    const dark = bg[0] + bg[1] + bg[2] < 384;
    const rest = mix(bg, muted, dark ? 0.62 : 0.62);
    // Played portion: a touch brighter (dark) / deeper (light) than the rest, lightly primary-tinted.
    const played = mix(mix(rest, dark ? fg : muted, dark ? 0.2 : 0.45), primary, dark ? 0.15 : 0.2);
    return {
        rest: rgba(rest, 1),
        played: rgba(played, 1),
        line: rgba(muted, dark ? 0.16 : 0.25),
        fg: rgba(fg, 1),
        muted: rgba(muted, 1),
        primary: rgba(primary, 1),
        dark,
    };
}

// ---------------------------------------------------------------- envelope y mapping

/** dB → 0..1 (1 = top). */
export function envToUnit(db: number): number {
    if (db <= ENV_MIN_DB) return 0;
    return (db - ENV_MIN_DB) / (ENV_MAX_DB - ENV_MIN_DB);
}

export function unitToEnv(u: number): number {
    const db = ENV_MIN_DB + Math.max(0, Math.min(1, u)) * (ENV_MAX_DB - ENV_MIN_DB);
    return Math.round(db * 10) / 10;
}

export function formatDb(db: number): string {
    if (!Number.isFinite(db) || db <= ENV_MIN_DB) return '−∞ dB';
    const s = Math.abs(db) < 0.05 ? '0.0' : db.toFixed(1);
    return `${db > 0.05 ? '+' : ''}${s.replace('-', '−')} dB`;
}

// ---------------------------------------------------------------- component

type Drag =
    | { kind: 'select'; anchor: number; x0: number; moved: boolean }
    | { kind: 'edge'; fixed: number }
    | { kind: 'fade'; which: 'in' | 'out' }
    | { kind: 'env'; id: number; points: EnvPoint[] }
    | { kind: 'scrub' };

export function Waveform(props: WaveformProps) {
    const P = useRef(props);
    P.current = props;

    const rootRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const rulerRef = useRef<HTMLCanvasElement | null>(null);
    const waveRef = useRef<HTMLCanvasElement | null>(null);
    const overlayRef = useRef<HTMLCanvasElement | null>(null);
    const scrollerRef = useRef<HTMLDivElement | null>(null);
    const spacerRef = useRef<HTMLDivElement | null>(null);
    const playheadRef = useRef<HTMLDivElement | null>(null);
    const tipRef = useRef<HTMLDivElement | null>(null);
    const layers = useRef<{ rest: HTMLCanvasElement; played: HTMLCanvasElement } | null>(null);

    const view = useRef({ pps: 0, scroll: 0, width: 0, height: 0, dpr: 1, fitted: true, playhead: 0 });
    const palette = useRef<Palette | null>(null);
    const hover = useRef<{ kind: 'fade-in' | 'fade-out' | 'point' | 'edge' | null; id?: number; x: number; y: number } | null>(null);
    const drag = useRef<Drag | null>(null);
    const anim = useRef(0);

    // ------------------------------------------------------------ geometry helpers
    const fitPps = () => {
        const v = view.current;
        return v.width > 0 && P.current.duration > 0 ? v.width / P.current.duration : 100;
    };
    const maxPps = () => Math.max(fitPps(), Math.min(P.current.sampleRate * 8, MAX_CONTENT_PX / Math.max(0.001, P.current.duration)));
    const tx = (t: number) => t * view.current.pps - view.current.scroll; // time → css x
    const xt = (x: number) => (x + view.current.scroll) / view.current.pps; // css x → time
    const lanesH = () => view.current.height;
    const envY = (db: number) => PAD + (1 - envToUnit(db)) * (lanesH() - PAD * 2);
    const yEnv = (y: number) => unitToEnv(1 - (y - PAD) / (lanesH() - PAD * 2));

    // ------------------------------------------------------------ rendering
    const renderLayers = useCallback(() => {
        const v = view.current;
        const wave = waveRef.current;
        if (!wave || v.width <= 0 || v.height <= 0) return;
        const pal = (palette.current ??= readPalette(wave));
        const { channels, peaks, merged, sampleRate } = P.current;
        const dpr = v.dpr;
        const W = Math.round(v.width * dpr);
        const H = Math.round(v.height * dpr);
        if (!layers.current) layers.current = { rest: document.createElement('canvas'), played: document.createElement('canvas') };
        const { rest, played } = layers.current;
        for (const c of [rest, played, wave]) {
            if (c.width !== W) c.width = W;
            if (c.height !== H) c.height = H;
        }
        const rc = rest.getContext('2d')!;
        const pc = played.getContext('2d')!;
        rc.clearRect(0, 0, W, H);
        pc.clearRect(0, 0, W, H);
        const nch = channels.length;
        const lanes: number[][] = merged || nch <= 1 ? [channels.map((_, i) => i)] : channels.map((_, i) => [i]);
        const laneH = H / lanes.length;
        const spp = sampleRate / (v.pps * dpr); // samples per device pixel
        const startSample = v.scroll * dpr * spp;
        const len = channels[0]?.length ?? 0;
        for (let li = 0; li < lanes.length; li++) {
            const top = li * laneH;
            const mid = top + laneH / 2;
            const amp = laneH / 2 - PAD * dpr;
            for (const ctx of [rc, pc]) {
                ctx.fillStyle = pal.line;
                ctx.fillRect(0, Math.round(mid), W, Math.max(1, Math.round(dpr * 0.75)));
                if (li > 0) ctx.fillRect(0, Math.round(top), W, Math.max(1, Math.round(dpr)));
            }
            const chs = lanes[li];
            if (spp >= 1) {
                // Until peaks are ready, sub-sample raw data (~64 reads per pixel) so we never show a blank lane.
                const stride = peaks ? 1 : Math.max(1, Math.floor(spp / 64));
                const lv = chs.map((c) => (peaks ? pickPeakLevel(peaks[c], spp) : null));
                const tops: number[] = [];
                const bots: number[] = [];
                for (let x = 0; x < W; x++) {
                    const s0 = startSample + x * spp;
                    if (s0 >= len) break;
                    let mn = Infinity;
                    let mx = -Infinity;
                    for (let k = 0; k < chs.length; k++) {
                        const [a, b] = rangeMinMax(channels[chs[k]], lv[k], s0, s0 + spp, stride);
                        if (a < mn) mn = a;
                        if (b > mx) mx = b;
                    }
                    let y0 = mid - Math.min(1, mx) * amp;
                    let y1 = mid - Math.max(-1, mn) * amp;
                    if (y1 - y0 < dpr) {
                        const c = (y0 + y1) / 2;
                        y0 = c - dpr / 2;
                        y1 = c + dpr / 2;
                    }
                    tops.push(y0);
                    bots.push(y1);
                }
                if (!tops.length) continue;
                const path = new Path2D();
                path.moveTo(0, tops[0]);
                for (let x = 1; x < tops.length; x++) path.lineTo(x, tops[x]);
                path.lineTo(tops.length, tops[tops.length - 1]);
                path.lineTo(tops.length, bots[bots.length - 1]);
                for (let x = bots.length - 1; x >= 0; x--) path.lineTo(x, bots[x]);
                path.closePath();
                rc.fillStyle = pal.rest;
                rc.fill(path);
                pc.fillStyle = pal.played;
                pc.fill(path);
            } else {
                // Zoomed past one sample per pixel: draw the actual sample line (+ dots when very close).
                const i0 = Math.max(0, Math.floor(startSample) - 1);
                const i1 = Math.min(len - 1, Math.ceil(startSample + W * spp) + 1);
                const path = new Path2D();
                const val = (i: number) => {
                    let s = 0;
                    for (const c of chs) s += channels[c][i];
                    return s / chs.length;
                };
                for (let i = i0; i <= i1; i++) {
                    const x = (i - startSample) / spp;
                    const y = mid - Math.max(-1, Math.min(1, val(i))) * amp;
                    if (i === i0) path.moveTo(x, y);
                    else path.lineTo(x, y);
                }
                for (const [ctx, col] of [
                    [rc, pal.rest],
                    [pc, pal.played],
                ] as const) {
                    ctx.strokeStyle = col;
                    ctx.lineWidth = Math.max(1, dpr * 1.25);
                    ctx.lineJoin = 'round';
                    ctx.stroke(path);
                    if (spp < 0.14) {
                        ctx.fillStyle = col;
                        for (let i = i0; i <= i1; i++) {
                            const x = (i - startSample) / spp;
                            const y = mid - Math.max(-1, Math.min(1, val(i))) * amp;
                            ctx.beginPath();
                            ctx.arc(x, y, 2 * dpr, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                }
            }
        }
        composite();
    }, []);

    const composite = useCallback(() => {
        const v = view.current;
        const wave = waveRef.current;
        const L = layers.current;
        if (!wave || !L || !wave.width) return;
        const ctx = wave.getContext('2d')!;
        const W = wave.width;
        const H = wave.height;
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(L.rest, 0, 0);
        const px = Math.round(tx(v.playhead) * v.dpr);
        if (px > 0) {
            const w = Math.min(W, px);
            ctx.clearRect(0, 0, w, H);
            ctx.drawImage(L.played, 0, 0, w, H, 0, 0, w, H);
        }
        const ph = playheadRef.current;
        if (ph) {
            const x = tx(v.playhead);
            ph.style.transform = `translateX(${Math.round(x * v.dpr) / v.dpr}px)`;
            ph.style.opacity = x < -1 || x > v.width + 1 ? '0' : '1';
        }
    }, []);

    const renderRuler = useCallback(() => {
        const v = view.current;
        const c = rulerRef.current;
        if (!c || v.width <= 0) return;
        const pal = (palette.current ??= readPalette(c));
        const dpr = v.dpr;
        const W = Math.round(v.width * dpr);
        const H = Math.round(RULER_H * dpr);
        if (c.width !== W) c.width = W;
        if (c.height !== H) c.height = H;
        const ctx = c.getContext('2d')!;
        ctx.clearRect(0, 0, W, H);
        const { selection, loopRegion, duration } = P.current;
        if (selection) {
            const a = tx(selection.start) * dpr;
            const b = tx(selection.end) * dpr;
            ctx.fillStyle = pal.dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
            ctx.fillRect(a, 0, b - a, H);
        }
        if (loopRegion) {
            const a = tx(loopRegion.start) * dpr;
            const b = tx(loopRegion.end) * dpr;
            ctx.fillStyle = pal.primary;
            ctx.globalAlpha = 0.7;
            ctx.fillRect(a, H - 2 * dpr, b - a, 2 * dpr);
            ctx.globalAlpha = 1;
        }
        const step = rulerStep(v.pps);
        const minor = step / (String(step).startsWith('2') || String(step).startsWith('0.2') ? 4 : 5);
        const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
        const t0 = Math.max(0, Math.floor(xt(0) / minor) * minor);
        const t1 = Math.min(duration, xt(v.width) + minor);
        ctx.fillStyle = pal.muted;
        ctx.font = `${10 * dpr}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
        ctx.textBaseline = 'top';
        const n = Math.ceil((t1 - t0) / minor) + 1;
        for (let i = 0; i < n && i < 5000; i++) {
            const t = t0 + i * minor;
            if (t > duration + 1e-9) break;
            const x = Math.round(tx(t) * dpr);
            const isMajor = Math.abs(t / step - Math.round(t / step)) < 1e-6;
            ctx.globalAlpha = isMajor ? 0.55 : 0.28;
            const h = isMajor ? 7 * dpr : 4 * dpr;
            ctx.fillRect(x, H - h, Math.max(1, Math.round(dpr)), h);
            if (isMajor) {
                ctx.globalAlpha = 0.85;
                ctx.fillText(formatClock(t, decimals), x + 4 * dpr, 4 * dpr);
            }
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.line;
        ctx.fillRect(0, H - Math.max(1, Math.round(dpr)), W, Math.max(1, Math.round(dpr)));
    }, []);

    const renderOverlay = useCallback(() => {
        const v = view.current;
        const c = overlayRef.current;
        if (!c || v.width <= 0) return;
        const pal = (palette.current ??= readPalette(c));
        const dpr = v.dpr;
        const W = Math.round(v.width * dpr);
        const H = Math.round(v.height * dpr);
        if (c.width !== W) c.width = W;
        if (c.height !== H) c.height = H;
        const ctx = c.getContext('2d')!;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.scale(dpr, dpr);
        const h = v.height;
        const { selection, fadeIn, fadeOut, envelope, tool, duration } = P.current;
        const hv = hover.current;
        const dr = drag.current;

        // Selection.
        if (selection && selection.end > selection.start) {
            const a = tx(selection.start);
            const b = tx(selection.end);
            ctx.fillStyle = pal.dark ? 'rgba(255,255,255,0.075)' : 'rgba(0,0,0,0.07)';
            ctx.fillRect(a, 0, b - a, h);
            ctx.fillStyle = pal.dark ? 'rgba(255,255,255,0.32)' : 'rgba(0,0,0,0.3)';
            ctx.fillRect(Math.round(a * dpr) / dpr, 0, 1 / dpr, h);
            ctx.fillRect(Math.round(b * dpr) / dpr, 0, 1 / dpr, h);
        }

        // Fades: shade the attenuated area above the curve, draw the curve and a small handle.
        const fade = (which: 'in' | 'out', f: Fade) => {
            const len = Math.min(f.length, duration);
            const xa = which === 'in' ? tx(0) : tx(duration - len);
            const xb = which === 'in' ? tx(len) : tx(duration);
            if (len > 0 && xb > -2 && xa < v.width + 2) {
                const N = Math.max(8, Math.min(256, Math.ceil((xb - xa) / 2)));
                const top = 1;
                const bot = h - 1;
                const pts: [number, number][] = [];
                for (let i = 0; i <= N; i++) {
                    const u = i / N;
                    const g = fadeCurve(f.shape, which === 'in' ? u : 1 - u);
                    pts.push([xa + (xb - xa) * u, bot - g * (bot - top)]);
                }
                ctx.beginPath();
                ctx.moveTo(xa, top);
                for (const [x, y] of pts) ctx.lineTo(x, y);
                ctx.lineTo(xb, top);
                ctx.closePath();
                ctx.fillStyle = pal.dark ? 'rgba(0,0,0,0.38)' : 'rgba(255,255,255,0.55)';
                ctx.fill();
                ctx.beginPath();
                pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
                ctx.strokeStyle = pal.fg;
                ctx.globalAlpha = 0.5;
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            const hx = which === 'in' ? xb : xa;
            const active = (hv?.kind === `fade-${which}` && !dr) || (dr?.kind === 'fade' && dr.which === which);
            const s = active ? 9 : 7;
            if (hx < -s || hx > v.width + s) return; // handle scrolled out of view
            const x = Math.max(s / 2 + 1, Math.min(v.width - s / 2 - 1, hx));
            ctx.fillStyle = pal.fg;
            ctx.globalAlpha = active ? 0.95 : 0.6;
            ctx.beginPath();
            ctx.roundRect(x - s / 2, 2, s, s, 2);
            ctx.fill();
            ctx.globalAlpha = 1;
        };
        fade('in', fadeIn);
        fade('out', fadeOut);

        // Volume envelope.
        const showEnv = tool === 'envelope' || envelope.some((p) => p.db !== 0);
        if (showEnv) {
            const editing = tool === 'envelope';
            if (editing) {
                ctx.setLineDash([2, 3]);
                ctx.strokeStyle = pal.muted;
                ctx.globalAlpha = 0.35;
                ctx.beginPath();
                const y0 = Math.round(envY(0)) + 0.5;
                ctx.moveTo(0, y0);
                ctx.lineTo(v.width, y0);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            ctx.globalAlpha = editing ? 0.9 : 0.4;
            ctx.strokeStyle = pal.fg;
            ctx.lineWidth = editing ? 1.25 : 1;
            ctx.beginPath();
            const xEnd = Math.min(v.width, tx(duration));
            for (let x = Math.max(0, tx(0)); x <= xEnd + 1; x += 2) {
                const g = envelopeGainAt(envelope, xt(Math.min(x, xEnd)));
                const y = envY(gainToDb(g));
                if (x <= Math.max(0, tx(0))) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
            ctx.globalAlpha = 1;
            if (editing) {
                for (const p of envelope) {
                    const x = tx(p.t);
                    if (x < -6 || x > v.width + 6) continue;
                    const y = envY(p.db);
                    const active = (hv?.kind === 'point' && hv.id === p.id) || (dr?.kind === 'env' && dr.id === p.id);
                    ctx.beginPath();
                    ctx.arc(x, y, active ? 4.5 : 3.5, 0, Math.PI * 2);
                    ctx.fillStyle = active ? pal.fg : pal.dark ? '#1e1e21' : '#ffffff';
                    ctx.fill();
                    ctx.lineWidth = 1.25;
                    ctx.strokeStyle = pal.fg;
                    ctx.stroke();
                }
            }
        }
    }, []);

    const renderAll = useCallback(() => {
        renderLayers();
        renderRuler();
        renderOverlay();
    }, [renderLayers, renderRuler, renderOverlay]);

    // ------------------------------------------------------------ zoom & scroll
    const applyView = useCallback(
        (pps: number, scroll: number) => {
            const v = view.current;
            v.pps = Math.max(fitPps(), Math.min(maxPps(), pps));
            v.fitted = Math.abs(v.pps - fitPps()) < 1e-6;
            const content = P.current.duration * v.pps;
            v.scroll = Math.max(0, Math.min(Math.max(0, content - v.width), scroll));
            if (spacerRef.current) spacerRef.current.style.width = `${content}px`;
            const sc = scrollerRef.current;
            if (sc && Math.abs(sc.scrollLeft - v.scroll) > 0.5) sc.scrollLeft = v.scroll;
            renderAll();
            P.current.onZoom?.(v.pps, fitPps());
        },
        [renderAll],
    );

    const zoomAround = useCallback(
        (target: number, anchorX: number, animate: boolean) => {
            cancelAnimationFrame(anim.current);
            const v = view.current;
            const to = Math.max(fitPps(), Math.min(maxPps(), target));
            const anchorT = xt(anchorX);
            if (!animate) return applyView(to, anchorT * to - anchorX);
            const from = v.pps;
            const t0 = performance.now();
            const dur = 220;
            const step = (now: number) => {
                const k = Math.min(1, (now - t0) / dur);
                const e = 1 - Math.pow(1 - k, 3); // ease-out cubic
                const pps = Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * e);
                applyView(pps, anchorT * pps - anchorX);
                if (k < 1) anim.current = requestAnimationFrame(step);
            };
            anim.current = requestAnimationFrame(step);
        },
        [applyView],
    );

    const scrollToAnimated = useCallback(
        (target: number) => {
            cancelAnimationFrame(anim.current);
            const from = view.current.scroll;
            const t0 = performance.now();
            const step = (now: number) => {
                const k = Math.min(1, (now - t0) / 260);
                const e = 1 - Math.pow(1 - k, 3);
                applyView(view.current.pps, from + (target - from) * e);
                if (k < 1) anim.current = requestAnimationFrame(step);
            };
            anim.current = requestAnimationFrame(step);
        },
        [applyView],
    );

    useImperativeHandle(
        props.ref,
        () => ({
            zoomBy: (f) => zoomAround(view.current.pps * f, tx(view.current.playhead) >= 0 && tx(view.current.playhead) <= view.current.width ? tx(view.current.playhead) : view.current.width / 2, true),
            fit: () => zoomAround(fitPps(), 0, true),
            zoomToRange: (r) => {
                const v = view.current;
                const span = Math.max(0.001, r.end - r.start);
                const pps = Math.max(fitPps(), Math.min(maxPps(), (v.width * 0.9) / span));
                cancelAnimationFrame(anim.current);
                const from = v.pps;
                const fromScroll = v.scroll;
                const toScroll = r.start * pps - v.width * 0.05;
                const t0 = performance.now();
                const step = (now: number) => {
                    const k = Math.min(1, (now - t0) / 260);
                    const e = 1 - Math.pow(1 - k, 3);
                    const p = Math.exp(Math.log(from) + (Math.log(pps) - Math.log(from)) * e);
                    // Interpolate the left edge in time so the motion feels like one move.
                    const leftT = fromScroll / from + (toScroll / pps - fromScroll / from) * e;
                    applyView(p, leftT * p);
                    if (k < 1) anim.current = requestAnimationFrame(step);
                };
                anim.current = requestAnimationFrame(step);
            },
            setPlayhead: (t, follow) => {
                const v = view.current;
                v.playhead = t;
                if (follow && !drag.current) {
                    const x = tx(t);
                    if (x > v.width * 0.92 || x < 0) {
                        if (x >= -2 && x < v.width + 40) scrollToAnimated(t * v.pps - v.width * 0.08);
                        else applyView(v.pps, t * v.pps - v.width * 0.08);
                        return;
                    }
                }
                composite();
            },
            reveal: (t) => {
                const v = view.current;
                const x = tx(t);
                if (x < 0 || x > v.width) scrollToAnimated(t * v.pps - v.width * 0.3);
            },
        }),
        [zoomAround, composite, applyView, scrollToAnimated],
    );

    // Resize / DPR.
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const measure = () => {
            const r = stage.getBoundingClientRect();
            const v = view.current;
            const dpr = window.devicePixelRatio || 1;
            const w = Math.max(0, Math.floor(r.width));
            const h = Math.max(0, Math.floor(r.height));
            if (w === v.width && h === v.height && dpr === v.dpr) return;
            const wasFit = v.fitted || v.pps === 0;
            const leftT = v.pps > 0 ? v.scroll / v.pps : 0;
            v.width = w;
            v.height = h;
            v.dpr = dpr;
            palette.current = null;
            const pps = wasFit ? fitPps() : v.pps;
            applyView(pps, leftT * pps);
        };
        const ro = new ResizeObserver(measure);
        ro.observe(stage);
        measure();
        const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
        mq.addEventListener?.('change', measure);
        // Theme switches change the palette.
        const mo = new MutationObserver(() => {
            palette.current = null;
            renderAll();
        });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
        return () => {
            ro.disconnect();
            mq.removeEventListener?.('change', measure);
            mo.disconnect();
            cancelAnimationFrame(anim.current);
        };
    }, [applyView, renderAll]);

    // Data changes → rebuild layers (keep zoom; re-clamp when the duration changed).
    useEffect(() => {
        const v = view.current;
        if (v.width <= 0) return;
        applyView(v.fitted ? fitPps() : v.pps, v.scroll);
    }, [props.channels, props.peaks, props.merged, props.duration, applyView]);

    useEffect(() => {
        renderOverlay();
        renderRuler();
    }, [props.selection, props.loopRegion, props.fadeIn, props.fadeOut, props.envelope, props.tool, renderOverlay, renderRuler]);

    useEffect(() => {
        view.current.playhead = props.cursor;
        composite();
    }, [props.cursor, composite]);

    // Wheel: ctrl/cmd zooms around the pointer, otherwise horizontal scroll.
    useEffect(() => {
        const el = rootRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            const v = view.current;
            const r = stageRef.current!.getBoundingClientRect();
            const x = e.clientX - r.left;
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50;
                const f = notch ? (e.deltaY < 0 ? 1.4 : 1 / 1.4) : Math.exp(-e.deltaY * 0.01);
                zoomAround(v.pps * f, x, notch);
                return;
            }
            const dx = e.deltaX !== 0 && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            const content = P.current.duration * v.pps;
            if (content <= v.width + 1) return;
            e.preventDefault();
            cancelAnimationFrame(anim.current);
            applyView(v.pps, v.scroll + dx * (e.deltaMode === 1 ? 16 : 1));
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [zoomAround, applyView]);

    // ------------------------------------------------------------ pointer interaction
    const localXY = (e: { clientX: number; clientY: number }) => {
        const r = overlayRef.current!.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const hitTest = (x: number, y: number): NonNullable<typeof hover.current> => {
        const { fadeIn, fadeOut, duration, tool, envelope, selection } = P.current;
        const v = view.current;
        if (y <= 16) {
            const vis = (hx: number) => (hx < -8 || hx > v.width + 8 ? NaN : Math.max(5, Math.min(v.width - 5, hx)));
            const fi = vis(tx(Math.min(fadeIn.length, duration)));
            const fo = vis(tx(duration - Math.min(fadeOut.length, duration)));
            if (Math.abs(x - fi) <= 7) return { kind: 'fade-in', x, y };
            if (Math.abs(x - fo) <= 7) return { kind: 'fade-out', x, y };
        }
        if (tool === 'envelope') {
            let best: EnvPoint | null = null;
            let bd = 8;
            for (const p of envelope) {
                const d = Math.hypot(tx(p.t) - x, envY(p.db) - y);
                if (d < bd) {
                    bd = d;
                    best = p;
                }
            }
            if (best) return { kind: 'point', id: best.id, x, y };
            return { kind: null, x, y };
        }
        if (selection && selection.end > selection.start) {
            if (Math.abs(tx(selection.start) - x) <= 5 || Math.abs(tx(selection.end) - x) <= 5) return { kind: 'edge', x, y };
        }
        return { kind: null, x, y };
    };

    const showTip = (text: string | null, x = 0, y = 0) => {
        const tip = tipRef.current;
        if (!tip) return;
        if (!text) {
            tip.style.opacity = '0';
            return;
        }
        tip.textContent = text;
        const w = tip.offsetWidth;
        const vx = Math.max(4, Math.min(view.current.width - w - 4, x + 12));
        const vy = Math.max(4, y - 30);
        tip.style.transform = `translate(${vx}px, ${vy}px)`;
        tip.style.opacity = '1';
    };

    const updateCursor = (h: NonNullable<typeof hover.current>) => {
        const el = overlayRef.current;
        if (!el) return;
        const tool = P.current.tool;
        el.style.cursor = h.kind === 'fade-in' || h.kind === 'fade-out' || h.kind === 'edge' ? 'ew-resize' : h.kind === 'point' ? 'grab' : tool === 'envelope' ? 'crosshair' : 'text';
    };

    const autoScroll = (x: number) => {
        const v = view.current;
        if (x < 0) applyView(v.pps, v.scroll + Math.max(-40, x));
        else if (x > v.width) applyView(v.pps, v.scroll + Math.min(40, x - v.width));
    };

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.button !== 0) return;
        const { x, y } = localXY(e);
        const h = hitTest(x, y);
        const p = P.current;
        e.currentTarget.setPointerCapture(e.pointerId);
        cancelAnimationFrame(anim.current);
        if (h.kind === 'fade-in' || h.kind === 'fade-out') {
            const which = h.kind === 'fade-in' ? 'in' : 'out';
            drag.current = { kind: 'fade', which };
            p.onFade(which, which === 'in' ? p.fadeIn.length : p.fadeOut.length, 'start');
            renderOverlay();
            return;
        }
        if (p.tool === 'envelope') {
            let points = sortEnvelope(p.envelope);
            let id = h.kind === 'point' ? h.id! : -1;
            if (id < 0) {
                const t = Math.max(0, Math.min(p.duration, xt(x)));
                const nextId = points.reduce((m, q) => Math.max(m, q.id), 0) + 1;
                // First point: anchor both ends at 0 dB so the change stays local.
                if (points.length === 0) points = [{ id: nextId + 1, t: 0, db: 0 }, { id: nextId + 2, t: p.duration, db: 0 }];
                id = nextId;
                points = sortEnvelope([...points, { id, t, db: yEnv(y) }]);
            }
            drag.current = { kind: 'env', id, points };
            p.onEnvelope(points, 'start');
            e.currentTarget.style.cursor = 'grabbing';
            const pt = points.find((q) => q.id === id)!;
            showTip(`${formatClock(pt.t)} · ${formatDb(pt.db)}`, tx(pt.t), envY(pt.db));
            return;
        }
        if (h.kind === 'edge' && p.selection) {
            const nearStart = Math.abs(tx(p.selection.start) - x) < Math.abs(tx(p.selection.end) - x);
            drag.current = { kind: 'edge', fixed: nearStart ? p.selection.end : p.selection.start };
            return;
        }
        const t = Math.max(0, Math.min(p.duration, xt(x)));
        if (e.shiftKey) {
            const anchor = p.selection ? (Math.abs(t - p.selection.start) < Math.abs(t - p.selection.end) ? p.selection.end : p.selection.start) : p.cursor;
            drag.current = { kind: 'select', anchor, x0: x, moved: true };
            p.onSelect({ start: Math.min(anchor, t), end: Math.max(anchor, t) });
            return;
        }
        drag.current = { kind: 'select', anchor: t, x0: x, moved: false };
    };

    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const { x, y } = localXY(e);
        const p = P.current;
        const d = drag.current;
        if (!d) {
            const h = hitTest(x, y);
            const prev = hover.current;
            hover.current = h;
            updateCursor(h);
            if (prev?.kind !== h.kind || prev?.id !== h.id) renderOverlay();
            if (p.tool === 'envelope') {
                if (h.kind === 'point') {
                    const pt = p.envelope.find((q) => q.id === h.id);
                    if (pt) showTip(`${formatClock(pt.t)} · ${formatDb(pt.db)}`, x, y);
                } else {
                    const t = xt(x);
                    showTip(`${formatDb(yEnv(y))}  ·  line ${formatDb(gainToDb(envelopeGainAt(p.envelope, t)))}`, x, y);
                }
            } else if (h.kind === 'fade-in' || h.kind === 'fade-out') {
                const f = h.kind === 'fade-in' ? p.fadeIn : p.fadeOut;
                showTip(`Fade ${h.kind === 'fade-in' ? 'in' : 'out'} · ${f.length.toFixed(2)} s`, x, y);
            } else showTip(null);
            return;
        }
        autoScroll(x);
        const t = Math.max(0, Math.min(p.duration, xt(x)));
        if (d.kind === 'fade') {
            const len = d.which === 'in' ? Math.min(t, p.duration - p.fadeOut.length) : Math.min(p.duration - t, p.duration - p.fadeIn.length);
            const snapped = Math.max(0, Math.round(len * 1000) / 1000);
            p.onFade(d.which, snapped, 'move');
            showTip(`Fade ${d.which} · ${snapped.toFixed(2)} s`, x, y);
        } else if (d.kind === 'env') {
            const db = yEnv(y);
            d.points = sortEnvelope(d.points.map((q) => (q.id === d.id ? { ...q, t, db } : q)));
            p.onEnvelope(d.points, 'move');
            showTip(`${formatClock(t)} · ${formatDb(db)}`, x, y);
        } else if (d.kind === 'edge') {
            p.onSelect({ start: Math.min(d.fixed, t), end: Math.max(d.fixed, t) });
            showTip(`${formatClock(Math.abs(t - d.fixed))} selected`, x, y);
        } else if (d.kind === 'select') {
            if (!d.moved && Math.abs(x - d.x0) < 3) return;
            d.moved = true;
            p.onSelect({ start: Math.min(d.anchor, t), end: Math.max(d.anchor, t) });
            showTip(`${formatClock(Math.abs(t - d.anchor))} selected`, x, y);
        }
    };

    const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const d = drag.current;
        drag.current = null;
        const p = P.current;
        showTip(null);
        if (!d) return;
        if (d.kind === 'fade') p.onFade(d.which, d.which === 'in' ? p.fadeIn.length : p.fadeOut.length, 'end');
        else if (d.kind === 'env') {
            p.onEnvelope(d.points, 'end');
            e.currentTarget.style.cursor = 'grab';
        } else if (d.kind === 'select' && !d.moved) {
            p.onSelect(null);
            p.onSeek(d.anchor);
        } else if (d.kind === 'select' || d.kind === 'edge') {
            const s = p.selection;
            if (s && s.end - s.start < 0.002) p.onSelect(null);
        }
        renderOverlay();
    };

    const deletePointAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const p = P.current;
        if (p.tool !== 'envelope') return false;
        const { x, y } = localXY(e);
        const h = hitTest(x, y);
        if (h.kind !== 'point') return false;
        const pts = p.envelope.filter((q) => q.id !== h.id);
        p.onEnvelope(pts, 'start');
        p.onEnvelope(pts, 'end');
        hover.current = null;
        showTip(null);
        return true;
    };

    const onRulerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { kind: 'scrub' };
        const r = e.currentTarget.getBoundingClientRect();
        P.current.onSeek(Math.max(0, Math.min(P.current.duration, xt(e.clientX - r.left))));
    };
    const onRulerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (drag.current?.kind !== 'scrub') return;
        const r = e.currentTarget.getBoundingClientRect();
        P.current.onSeek(Math.max(0, Math.min(P.current.duration, xt(e.clientX - r.left))));
    };

    return (
        <div ref={rootRef} className="relative flex min-h-0 flex-1 flex-col select-none">
            <canvas
                ref={rulerRef}
                className="block w-full shrink-0 cursor-pointer"
                style={{ height: RULER_H }}
                onPointerDown={onRulerDown}
                onPointerMove={onRulerMove}
                onPointerUp={() => (drag.current = null)}
            />
            <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden">
                <canvas ref={waveRef} className="absolute inset-0 h-full w-full" />
                <canvas
                    ref={overlayRef}
                    className="absolute inset-0 h-full w-full touch-none"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onPointerLeave={() => {
                        if (drag.current) return;
                        hover.current = null;
                        showTip(null);
                        renderOverlay();
                    }}
                    onDoubleClick={(e) => deletePointAt(e)}
                    onContextMenu={(e) => {
                        if (deletePointAt(e)) e.preventDefault();
                    }}
                />
                {/* Envelope / drag readout */}
                <div
                    ref={tipRef}
                    className="pointer-events-none absolute top-0 left-0 rounded-md border border-border/60 bg-popover/95 px-1.5 py-0.5 text-[11px] whitespace-nowrap text-popover-foreground tabular-nums opacity-0 shadow-sm transition-opacity duration-150 ease-soft"
                />
            </div>
            {/* Playhead spans ruler + lanes */}
            <div ref={playheadRef} className="pointer-events-none absolute top-0 bottom-2.5 left-0 w-px bg-primary transition-opacity duration-150">
                <div className="absolute -top-px -left-[3.5px] size-0 border-x-4 border-t-[5px] border-x-transparent border-t-primary" />
            </div>
            <div
                ref={scrollerRef}
                className="h-2.5 shrink-0 overflow-x-auto overflow-y-hidden [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]"
                onScroll={(e) => {
                    const sl = e.currentTarget.scrollLeft;
                    if (Math.abs(sl - view.current.scroll) > 0.5) {
                        cancelAnimationFrame(anim.current);
                        applyView(view.current.pps, sl);
                    }
                }}
            >
                <div ref={spacerRef} className="h-px" />
            </div>
        </div>
    );
}
