/**
 * Whole-file overview: an entropy profile with section bands and a byte-class map
 * (zeros / text / data by entropy / high entropy). Works for any file; click to jump.
 * Statistics are computed in small time slices so the UI thread never stalls.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/ui/lib/utils';
import { formatBytes } from './shared';

export interface OverviewSection {
    name: string;
    offset: number;
    rawSize: number;
    exec: boolean;
}

interface Stats {
    blockSize: number;
    count: number;
    entropy: Float32Array;
    zero: Uint8Array; // fraction * 255
    ascii: Uint8Array;
    done: number;
}

const OV_THEME =
    '[--ov-zero:#232327] [--ov-text:#5677a3] [--ov-lo:#3b3b42] [--ov-hi:#8d8d96] [--ov-rand:#a86852] [--ov-line:#a0a0aa] [--ov-band:#ffffff08] [--ov-exec:#6488c41f] ' +
    '[.light_&]:[--ov-zero:#ececf0] [.light_&]:[--ov-text:#6b8fc4] [.light_&]:[--ov-lo:#d4d4da] [.light_&]:[--ov-hi:#8b8b95] [.light_&]:[--ov-rand:#c97b5e] [.light_&]:[--ov-line:#5f5f68] [.light_&]:[--ov-band:#0000000a] [.light_&]:[--ov-exec:#2f68c01a]';

const CHART_H = 96;
const CELL = 7;
const GAP = 1;

function useStats(bytes: Uint8Array, active: boolean): Stats | null {
    const [stats, setStats] = useState<Stats | null>(null);
    const [, tick] = useState(0);
    useEffect(() => {
        if (!active) return;
        const len = bytes.byteLength;
        if (!len) return setStats(null);
        let blockSize = len < 65536 ? 16 : 64;
        while (len / blockSize > 16384) blockSize *= 2;
        const count = Math.ceil(len / blockSize);
        const s: Stats = { blockSize, count, entropy: new Float32Array(count), zero: new Uint8Array(count), ascii: new Uint8Array(count), done: 0 };
        setStats(s);
        const hist = new Uint32Array(256);
        let cancelled = false;
        let timer = 0;
        const step = () => {
            const t0 = performance.now();
            while (s.done < count && performance.now() - t0 < 6) {
                const start = s.done * blockSize;
                const end = Math.min(len, start + blockSize);
                hist.fill(0);
                let text = 0;
                for (let i = start; i < end; i++) {
                    const b = bytes[i];
                    hist[b]++;
                    if ((b >= 0x20 && b < 0x7f) || b === 9 || b === 10 || b === 13) text++;
                }
                const n = end - start;
                let h = 0;
                for (let v = 0; v < 256; v++) {
                    if (!hist[v]) continue;
                    const p = hist[v] / n;
                    h -= p * Math.log2(p);
                }
                s.entropy[s.done] = h;
                s.zero[s.done] = Math.round((hist[0] / n) * 255);
                s.ascii[s.done] = Math.round((text / n) * 255);
                s.done++;
            }
            tick((t) => t + 1);
            if (s.done < count && !cancelled) timer = window.setTimeout(step, 0);
        };
        timer = window.setTimeout(step, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [bytes, active]);
    return stats;
}

export function OverviewView({ bytes, fileSize, sections, cursor, active, onPick }: { bytes: Uint8Array; fileSize: number; sections: OverviewSection[]; cursor: number | null; active: boolean; onPick(offset: number): void }) {
    const stats = useStats(bytes, active);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<HTMLCanvasElement | null>(null);
    const mapRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [hover, setHover] = useState<number | null>(null);

    useEffect(() => {
        const el = hostRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const len = bytes.byteLength;
    const mapH = Math.max(60, size.h - CHART_H - 64);
    const grid = useMemo(() => {
        const w = Math.max(0, size.w - 24);
        const cols = Math.max(1, Math.floor((w + GAP) / (CELL + GAP)));
        const maxRows = Math.max(1, Math.floor((mapH + GAP) / (CELL + GAP)));
        const cells = Math.min(cols * maxRows, Math.max(1, len));
        const rows = Math.ceil(cells / cols);
        return { cols, rows, cells, per: len / cells };
    }, [size.w, mapH, len]);

    const colors = useCallback(() => {
        const cs = getComputedStyle(hostRef.current!);
        const v = (n: string) => cs.getPropertyValue(n).trim();
        return { zero: v('--ov-zero'), text: v('--ov-text'), lo: v('--ov-lo'), hi: v('--ov-hi'), rand: v('--ov-rand'), line: v('--ov-line'), band: v('--ov-band'), exec: v('--ov-exec'), cursor: v('--primary'), fg: v('--muted-foreground') };
    }, []);

    const cellColor = useCallback((s: Stats, from: number, to: number, c: ReturnType<typeof colors>) => {
        const b0 = Math.floor(from / s.blockSize);
        const b1 = Math.max(b0 + 1, Math.ceil(to / s.blockSize));
        let e = 0;
        let z = 0;
        let a = 0;
        let n = 0;
        for (let b = b0; b < Math.min(b1, s.done); b++) {
            e += s.entropy[b];
            z += s.zero[b];
            a += s.ascii[b];
            n++;
        }
        if (!n) return null;
        e /= n;
        z /= n * 255;
        a /= n * 255;
        if (z > 0.92) return c.zero;
        if (a > 0.85 && e < 6) return c.text;
        if (e > 7.4) return c.rand;
        return mix(c.lo, c.hi, Math.min(1, Math.max(0, (e - 1) / 6)));
    }, []);

    // ---- draw
    useEffect(() => {
        if (!stats || !size.w || !active) return;
        const dpr = window.devicePixelRatio || 1;
        const c = colors();
        const chart = chartRef.current;
        const W = size.w - 24;
        if (chart) {
            chart.width = W * dpr;
            chart.height = CHART_H * dpr;
            const g = chart.getContext('2d')!;
            g.scale(dpr, dpr);
            g.clearRect(0, 0, W, CHART_H);
            // section bands
            sections.forEach((s, i) => {
                if (!s.rawSize) return;
                const x0 = (s.offset / len) * W;
                const x1 = ((s.offset + s.rawSize) / len) * W;
                g.fillStyle = s.exec ? c.exec : i % 2 ? c.band : 'transparent';
                g.fillRect(x0, 0, Math.max(1, x1 - x0), CHART_H);
                if (x1 - x0 > 34) {
                    g.fillStyle = c.fg;
                    g.font = '10px ui-sans-serif, system-ui, sans-serif';
                    g.fillText(s.name.slice(0, Math.floor((x1 - x0 - 6) / 6)), x0 + 4, 11);
                }
            });
            // entropy profile
            const top = 16;
            const hgt = CHART_H - top - 2;
            g.beginPath();
            g.moveTo(0, CHART_H - 1);
            for (let x = 0; x < W; x++) {
                const b0 = Math.floor(((x / W) * len) / stats.blockSize);
                const b1 = Math.max(b0 + 1, Math.floor((((x + 1) / W) * len) / stats.blockSize));
                let m = 0;
                for (let b = b0; b < Math.min(b1, stats.done); b++) m = Math.max(m, stats.entropy[b]);
                g.lineTo(x, CHART_H - 1 - (m / 8) * hgt);
            }
            g.lineTo(W, CHART_H - 1);
            g.closePath();
            g.fillStyle = withAlpha(c.line, 0.16);
            g.fill();
            g.strokeStyle = withAlpha(c.line, 0.7);
            g.lineWidth = 1;
            g.stroke();
            if (cursor != null) {
                g.fillStyle = c.cursor;
                g.fillRect(Math.round((cursor / len) * W), 0, 1, CHART_H);
            }
        }
        const map = mapRef.current;
        if (map) {
            const { cols, rows, cells, per } = grid;
            const mw = cols * (CELL + GAP);
            const mh = rows * (CELL + GAP);
            map.width = mw * dpr;
            map.height = mh * dpr;
            map.style.width = `${mw}px`;
            map.style.height = `${mh}px`;
            const g = map.getContext('2d')!;
            g.scale(dpr, dpr);
            for (let i = 0; i < cells; i++) {
                const col = cellColor(stats, i * per, (i + 1) * per, c);
                if (!col) continue;
                g.fillStyle = col;
                g.fillRect((i % cols) * (CELL + GAP), Math.floor(i / cols) * (CELL + GAP), CELL, CELL);
            }
            if (cursor != null) {
                const i = Math.min(cells - 1, Math.floor(cursor / per));
                g.strokeStyle = c.cursor;
                g.lineWidth = 1.5;
                g.strokeRect((i % cols) * (CELL + GAP) - 0.75, Math.floor(i / cols) * (CELL + GAP) - 0.75, CELL + 1.5, CELL + 1.5);
            }
        }
    }, [stats, stats?.done, size, grid, sections, cursor, len, colors, cellColor, active]);

    const sectionAt = (off: number) => sections.find((s) => s.rawSize && off >= s.offset && off < s.offset + s.rawSize);
    const chartOffset = (e: React.MouseEvent) => {
        const r = e.currentTarget.getBoundingClientRect();
        return Math.min(len - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * len)));
    };
    const mapOffset = (e: React.MouseEvent) => {
        const r = e.currentTarget.getBoundingClientRect();
        const col = Math.floor((e.clientX - r.left) / (CELL + GAP));
        const row = Math.floor((e.clientY - r.top) / (CELL + GAP));
        const i = row * grid.cols + col;
        if (col >= grid.cols || i >= grid.cells) return null;
        return Math.min(len - 1, Math.floor(i * grid.per));
    };
    const readout = hover ?? cursor;
    const blockEntropy = readout != null && stats && Math.floor(readout / stats.blockSize) < stats.done ? stats.entropy[Math.floor(readout / stats.blockSize)] : null;

    return (
        <div ref={hostRef} className={cn('flex h-full flex-col overflow-hidden bg-panel px-3 pt-3 text-[11px]', OV_THEME)}>
            <div className="mb-1.5 flex items-center gap-3 text-muted-foreground">
                <span className="font-medium text-foreground/80">Entropy</span>
                <span className="tabular-nums">
                    {formatBytes(fileSize)}
                    {fileSize > len ? ` (first ${formatBytes(len)})` : ''}
                </span>
                {stats && stats.done < stats.count && <span className="tabular-nums">Analysing {Math.round((stats.done / stats.count) * 100)}%</span>}
                <div className="flex-1" />
                {readout != null && (
                    <span className="truncate font-mono tabular-nums">
                        0x{readout.toString(16).toUpperCase()}
                        {sectionAt(readout) ? ` · ${sectionAt(readout)!.name}` : ''}
                        {blockEntropy != null ? ` · ${blockEntropy.toFixed(2)} bits/byte` : ''}
                    </span>
                )}
            </div>
            <canvas
                ref={chartRef}
                className="shrink-0 cursor-crosshair rounded-[3px] border border-border/60"
                style={{ width: '100%', height: CHART_H }}
                onMouseMove={(e) => setHover(chartOffset(e))}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => onPick(chartOffset(e))}
            />
            <div className="mt-2.5 mb-1.5 flex items-center gap-3.5 text-muted-foreground">
                <span className="font-medium text-foreground/80">Byte map</span>
                <Swatch color="var(--ov-zero)" label="Zero" />
                <Swatch color="var(--ov-text)" label="Text" />
                <Swatch color="linear-gradient(90deg, var(--ov-lo), var(--ov-hi))" label="Code / data" />
                <Swatch color="var(--ov-rand)" label="Compressed / random" />
                {grid.per > 1 && <span className="ml-auto tabular-nums">{formatBytes(Math.round(grid.per))} per cell</span>}
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
                <canvas
                    ref={mapRef}
                    className="cursor-crosshair"
                    onMouseMove={(e) => setHover(mapOffset(e))}
                    onMouseLeave={() => setHover(null)}
                    onClick={(e) => {
                        const o = mapOffset(e);
                        if (o != null) onPick(o);
                    }}
                />
            </div>
        </div>
    );
}

function Swatch({ color, label }: { color: string; label: string }) {
    return (
        <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] border border-border/60" style={{ background: color }} />
            {label}
        </span>
    );
}

function parseColor(c: string): [number, number, number, number] {
    const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
    if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16), m[2] ? parseInt(m[2], 16) / 255 : 1];
    return [128, 128, 128, 1];
}

function mix(a: string, b: string, t: number) {
    const x = parseColor(a);
    const y = parseColor(b);
    return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)}, ${Math.round(x[1] + (y[1] - x[1]) * t)}, ${Math.round(x[2] + (y[2] - x[2]) * t)})`;
}

function withAlpha(c: string, a: number) {
    const x = parseColor(c);
    return `rgba(${x[0]}, ${x[1]}, ${x[2]}, ${a})`;
}
