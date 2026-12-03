/**
 * PDF viewer (pdf.js). Pages render lazily when they scroll near the viewport and are
 * released again when far away; the loading task/document is destroyed on unmount.
 */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { ChevronDown, ChevronUp, FileWarning, Minus, MoveHorizontal, Plus } from 'lucide-react';
import { Input } from '@/ui/components/ui/input';
import { api } from '@/ui/lib/api';
import type { Tab } from '@/ui/store/editor';
import { clamp, errorMessage, formatBytes, Spinner, ToolButton, Toolbar, ToolSep, ToolSpacer, useFileReload, ViewerMessage } from './shared';

pdfjsLib.GlobalWorkerOptions.workerSrc = './pdf.worker.min.js';

const CSS_UNITS = 96 / 72;
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

interface PageSize {
    w: number;
    h: number;
}

export default function PdfViewer({ tab }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
    const [sizes, setSizes] = useState<PageSize[]>([]);
    const [fileSize, setFileSize] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [zoom, setZoom] = useState(1);
    const [fitWidth, setFitWidth] = useState(true);
    const [page, setPage] = useState(1);
    const [pageInput, setPageInput] = useState('1');
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [viewportWidth, setViewportWidth] = useState(0);

    // ---- load / destroy
    useEffect(() => {
        let alive = true;
        let task: ReturnType<typeof pdfjsLib.getDocument> | null = null;
        setError(null);
        (async () => {
            const bytes = await api.fs.readBinary(path);
            if (!alive) return;
            setFileSize(bytes.byteLength);
            // pdf.js transfers the buffer to its worker, so hand it a copy.
            task = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false });
            const pdf = await task.promise;
            if (!alive) return;
            const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
            if (!alive) return;
            setSizes(Array.from({ length: pdf.numPages }, () => ({ w: first.width, h: first.height })));
            setDoc(pdf);
            // Fetch the real page sizes in the background (mixed-size documents).
            for (let i = 2; i <= pdf.numPages && alive; i++) {
                const vp = (await pdf.getPage(i)).getViewport({ scale: 1 });
                if (!alive) return;
                if (vp.width !== first.width || vp.height !== first.height) {
                    setSizes((s) => {
                        const next = [...s];
                        next[i - 1] = { w: vp.width, h: vp.height };
                        return next;
                    });
                }
            }
        })().catch((err) => {
            if (alive) setError(errorMessage(err));
        });
        return () => {
            alive = false;
            setDoc(null);
            void task?.destroy();
        };
    }, [path, reload]);

    // ---- width tracking for fit-width
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setViewportWidth(el.clientWidth));
        ro.observe(el);
        return () => ro.disconnect();
    }, [doc]);

    const maxW = sizes.reduce((m, s) => Math.max(m, s.w), 0);
    const scale = fitWidth && maxW && viewportWidth ? clamp((viewportWidth - 48) / (maxW * CSS_UNITS), 0.1, 5) : zoom;
    const effectiveZoom = Math.round(scale * 100);

    const setManualZoom = (z: number) => {
        setFitWidth(false);
        setZoom(clamp(z, 0.1, 5));
    };
    const zoomStep = (dir: 1 | -1) => {
        const cur = scale;
        const next = dir > 0 ? (ZOOMS.find((z) => z > cur + 0.001) ?? 5) : ([...ZOOMS].reverse().find((z) => z < cur - 0.001) ?? 0.25);
        setManualZoom(next);
    };

    // Ctrl+wheel zoom.
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            setFitWidth(false);
            setZoom((z) => clamp(z * Math.exp(-e.deltaY * 0.002), 0.1, 5));
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [doc]);

    // ---- current page from scroll position
    const onScroll = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const pages = el.querySelectorAll<HTMLElement>('[data-page]');
        const mid = el.scrollTop + el.clientHeight * 0.35;
        let current = 1;
        for (const p of pages) {
            if (p.offsetTop <= mid) current = Number(p.dataset.page);
            else break;
        }
        setPage(current);
    }, []);
    useEffect(() => {
        setPageInput(String(page));
    }, [page]);

    const goTo = (n: number) => {
        const el = scrollRef.current;
        if (!el || !doc) return;
        const target = el.querySelector<HTMLElement>(`[data-page="${clamp(n, 1, doc.numPages)}"]`);
        if (target) el.scrollTo({ top: target.offsetTop - 12 });
    };

    if (error) return <ViewerMessage tone="error" icon={<FileWarning strokeWidth={1.5} />} title="Cannot open PDF" detail={error} />;

    return (
        <div className="flex h-full w-full flex-col">
            <Toolbar>
                <ToolButton label="Previous page" disabled={!doc || page <= 1} onClick={() => goTo(page - 1)}>
                    <ChevronUp />
                </ToolButton>
                <ToolButton label="Next page" disabled={!doc || page >= (doc?.numPages ?? 1)} onClick={() => goTo(page + 1)}>
                    <ChevronDown />
                </ToolButton>
                <form
                    className="flex items-center gap-1 text-[12px] text-muted-foreground"
                    onSubmit={(e) => {
                        e.preventDefault();
                        const n = parseInt(pageInput, 10);
                        if (Number.isFinite(n)) goTo(n);
                    }}
                >
                    <Input value={pageInput} onChange={(e) => setPageInput(e.target.value)} className="h-6 w-11 px-1 text-center text-[12px] md:text-[12px]" aria-label="Page" />
                    <span className="tabular-nums">/ {doc?.numPages ?? '–'}</span>
                </form>
                <ToolSep />
                <ToolButton label="Zoom out" onClick={() => zoomStep(-1)}>
                    <Minus />
                </ToolButton>
                <button className="h-7 min-w-12 rounded-md px-1 text-[12px] text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground" title="Actual size" onClick={() => setManualZoom(1)}>
                    {effectiveZoom}%
                </button>
                <ToolButton label="Zoom in" onClick={() => zoomStep(1)}>
                    <Plus />
                </ToolButton>
                <ToolButton label="Fit width" active={fitWidth} onClick={() => setFitWidth(true)}>
                    <MoveHorizontal />
                </ToolButton>
                <ToolSpacer />
                <span className="text-[11px] text-muted-foreground">{formatBytes(fileSize)}</span>
            </Toolbar>
            <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto bg-editor" onScroll={onScroll}>
                {!doc ? (
                    <Spinner label="Loading PDF…" />
                ) : (
                    <div className="flex w-max min-w-full flex-col items-center gap-3 px-6 py-4">
                        {sizes.map((s, i) => (
                            <PdfPage key={i} doc={doc} index={i + 1} size={s} scale={scale} root={scrollRef} />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

const PdfPage = memo(function PdfPage({ doc, index, size, scale, root }: { doc: PDFDocumentProxy; index: number; size: PageSize; scale: number; root: React.RefObject<HTMLDivElement | null> }) {
    const holderRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [near, setNear] = useState(false);
    const [rendered, setRendered] = useState(false);
    const cssW = Math.floor(size.w * scale * CSS_UNITS);
    const cssH = Math.floor(size.h * scale * CSS_UNITS);

    useEffect(() => {
        const el = holderRef.current;
        if (!el) return;
        const io = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: root.current, rootMargin: '800px 0px' });
        io.observe(el);
        return () => io.disconnect();
    }, [root]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        if (!near) {
            // Release the bitmap of far-away pages.
            canvas.width = 0;
            canvas.height = 0;
            setRendered(false);
            return;
        }
        let task: RenderTask | null = null;
        let cancelled = false;
        // Debounce re-renders while zooming.
        const timer = setTimeout(async () => {
            try {
                const page = await doc.getPage(index);
                if (cancelled) return;
                const dpr = window.devicePixelRatio || 1;
                const viewport = page.getViewport({ scale: scale * CSS_UNITS * dpr });
                const off = document.createElement('canvas');
                off.width = Math.floor(viewport.width);
                off.height = Math.floor(viewport.height);
                const ctx = off.getContext('2d');
                if (!ctx) return;
                task = page.render({ canvasContext: ctx, viewport });
                await task.promise;
                if (cancelled) return;
                // Swap in one go so the old bitmap stays visible while re-rendering.
                canvas.width = off.width;
                canvas.height = off.height;
                canvas.getContext('2d')?.drawImage(off, 0, 0);
                off.width = off.height = 0;
                setRendered(true);
            } catch (err) {
                if ((err as { name?: string })?.name !== 'RenderingCancelledException' && !cancelled) console.warn('[pdf] render failed', err);
            }
        }, rendered ? 120 : 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            task?.cancel();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doc, index, scale, near]);

    return (
        <div ref={holderRef} data-page={index} className="relative shrink-0 bg-white shadow-md ring-1 ring-black/20" style={{ width: cssW, height: cssH }}>
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
            {!rendered && <div className="absolute inset-0 grid place-items-center text-[11px] text-neutral-400">{index}</div>}
        </div>
    );
});
