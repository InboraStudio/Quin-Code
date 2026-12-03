/**
 * SVG preview: sanitised with DOMPurify (SVG profile) and shown through a blob <img>,
 * so scripts never run. Follows the live Monaco model for split view.
 */
import { useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import { Download, ImageOff } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { openFile, type Tab } from '@/ui/store/editor';
import { notify } from '@/ui/store/notifications';
import { useSetting } from '@/ui/store/settings';
import { ImageStage, useImageView } from './ImageStage';
import { EXPORT_FORMATS, exportImageAs, type ExportFormat } from './image-utils';
import { CheckerToggle, ZoomControls } from './ZoomControls';
import { errorMessage, formatBytes, Spinner, StatusLine, Toolbar, ToolSep, ToolSpacer, useDocText, ViewerMessage } from './shared';

function intrinsicSize(svg: string): { w: number; h: number } | null {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const el = doc.documentElement;
    if (!el || el.nodeName.toLowerCase() !== 'svg') return null;
    const num = (v: string | null) => {
        if (!v || v.trim().endsWith('%')) return NaN;
        return parseFloat(v);
    };
    let w = num(el.getAttribute('width'));
    let h = num(el.getAttribute('height'));
    const vb = el.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
        if (!Number.isFinite(w) && !Number.isFinite(h)) {
            w = vb[2];
            h = vb[3];
        } else if (!Number.isFinite(w)) w = (h * vb[2]) / vb[3];
        else if (!Number.isFinite(h)) h = (w * vb[3]) / vb[2];
    }
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

export default function SvgViewer({ tab }: { tab: Tab; visible: boolean }) {
    const { text, error: readError } = useDocText(tab, 200);
    const checker = useSetting<boolean>('assets.image.checkerboard');
    const [state, setState] = useState<{ image: HTMLImageElement; w: number; h: number; size: number } | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (text == null) return;
        let alive = true;
        const clean = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true } });
        if (!clean.trim()) {
            setError('The file contains no renderable SVG.');
            return;
        }
        const size = intrinsicSize(clean) ?? { w: 512, h: 512 };
        // Give the root explicit dimensions so the browser rasterises at the intended size.
        let sized = clean;
        if (!/^<svg[^>]*\swidth=/i.test(clean) || !/^<svg[^>]*\sheight=/i.test(clean)) {
            sized = clean.replace(/^<svg\b/i, `<svg width="${size.w}" height="${size.h}"`);
        }
        const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
        const img = new Image();
        img.src = url;
        img.decode()
            .then(() => {
                if (!alive) return;
                setError(null);
                setState({ image: img, w: Math.max(1, Math.round(img.naturalWidth || size.w)), h: Math.max(1, Math.round(img.naturalHeight || size.h)), size: new Blob([text]).size });
            })
            .catch(() => alive && setError('The SVG could not be rendered (invalid markup?).'));
        return () => {
            alive = false;
            // Keep the URL alive until the next image has replaced this one in the canvas.
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
    }, [text]);

    const imageView = useImageView(state?.w ?? 0, state?.h ?? 0, `${tab.path}:${state?.w}x${state?.h}`);

    const doExport = async (format: ExportFormat) => {
        if (!state || !tab.path) return;
        try {
            const scale = Math.max(1, Math.round(1024 / Math.max(state.w, state.h)));
            const saved = await exportImageAs(tab.path, state.image, state.w * scale, state.h * scale, format);
            if (saved) notify.info('Image exported', saved, { label: 'Open', onClick: () => void openFile(saved) });
        } catch (err) {
            notify.error('Export failed', errorMessage(err));
        }
    };

    const err = readError ?? (state ? null : error);
    if (err) return <ViewerMessage tone="error" icon={<ImageOff strokeWidth={1.5} />} title="Cannot preview SVG" detail={err} />;

    return (
        <div className="flex h-full w-full flex-col">
            <Toolbar>
                <ZoomControls imageView={imageView} />
                <ToolSep />
                <CheckerToggle />
                <ToolSpacer />
                {error && <span className="mr-2 truncate text-[11px] text-warning">{error}</span>}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" className="text-[12px] text-muted-foreground hover:text-foreground" disabled={!state}>
                            <Download />
                            Export
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-40">
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground">Rasterise & save as</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {EXPORT_FORMATS.map((f) => (
                            <DropdownMenuItem key={f.id} className="text-[12px]" onSelect={() => void doExport(f.id)}>
                                {f.label}
                                <span className="ml-auto text-[11px] text-muted-foreground">.{f.ext}</span>
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            </Toolbar>
            <div className="relative min-h-0 flex-1">
                <ImageStage imageView={imageView} source={state?.image ?? null} width={state?.w ?? 0} height={state?.h ?? 0} checkerboard={checker} pixelated={false} pixelGrid={false}>
                    {!state && <Spinner className="absolute inset-0" />}
                </ImageStage>
            </div>
            <StatusLine>
                <span>{state ? `${state.w} × ${state.h}` : '—'}</span>
                <span>{formatBytes(state?.size)}</span>
                <span>SVG (sanitised)</span>
                <span>{Math.round(imageView.view.zoom * 1000) / 10}%</span>
            </StatusLine>
        </div>
    );
}
