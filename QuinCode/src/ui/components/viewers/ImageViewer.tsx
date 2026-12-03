import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eraser, Film, Grid3x3, ImageOff, Pipette } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { Progress } from '@/ui/components/ui/progress';
import { extname } from '@/ui/lib/paths';
import { cn } from '@/ui/lib/utils';
import { openFile, type Tab } from '@/ui/store/editor';
import { notify } from '@/ui/store/notifications';
import { setSetting, useSetting } from '@/ui/store/settings';
import { ImageStage, useImageView } from './ImageStage';
import { EXPORT_FORMATS, exportImageAs, removeBackgroundToFile, toHex, type ExportFormat } from './image-utils';
import { useDecodedImage } from './image-utils';
import { SpriteSheetPanel, useSpriteSheet } from './SpriteSheetPanel';
import { ZoomControls, CheckerToggle, PixelatedToggle } from './ZoomControls';
import { copyText, errorMessage, formatBytes, Spinner, StatusLine, ToolButton, Toolbar, ToolSep, ToolSpacer, useFileReload, ViewerMessage } from './shared';

interface Pick {
    x: number;
    y: number;
    rgba: [number, number, number, number] | null;
}

export default function ImageViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const { data, error, loading } = useDecodedImage(path, reload);
    const checker = useSetting<boolean>('assets.image.checkerboard');
    const pixelated = useSetting<boolean>('assets.image.pixelated');
    const pixelGrid = useSetting<boolean>('assets.image.pixelGrid');

    const width = data?.width ?? 0;
    const height = data?.height ?? 0;
    const imageView = useImageView(width, height, `${path}:${width}x${height}`);

    const [eyedropper, setEyedropper] = useState(false);
    const [spriteMode, setSpriteMode] = useState(false);
    const [hover, setHover] = useState<Pick | null>(null);
    const [busy, setBusy] = useState<{ label: string; fraction: number } | null>(null);
    const sprite = useSpriteSheet(path, width, height, spriteMode, visible);

    // Pixel data for the eyedropper, created lazily per image.
    const pixels = useRef<{ key: HTMLImageElement; data: ImageData } | null>(null);
    const sample = useCallback(
        (x: number, y: number): Pick['rgba'] => {
            if (!data) return null;
            if (!pixels.current || pixels.current.key !== data.image) {
                try {
                    const c = document.createElement('canvas');
                    c.width = data.width;
                    c.height = data.height;
                    const ctx = c.getContext('2d', { willReadFrequently: true })!;
                    ctx.drawImage(data.image, 0, 0);
                    pixels.current = { key: data.image, data: ctx.getImageData(0, 0, data.width, data.height) };
                } catch {
                    return null;
                }
            }
            const px = Math.floor(x);
            const py = Math.floor(y);
            const d = pixels.current.data;
            if (px < 0 || py < 0 || px >= d.width || py >= d.height) return null;
            const i = (py * d.width + px) * 4;
            return [d.data[i], d.data[i + 1], d.data[i + 2], d.data[i + 3]];
        },
        [data],
    );
    useEffect(() => {
        pixels.current = null;
    }, [data]);

    const onHover = useCallback(
        (p: { x: number; y: number } | null) => {
            if (!p) return setHover(null);
            setHover({ x: Math.floor(p.x), y: Math.floor(p.y), rgba: eyedropper ? sample(p.x, p.y) : null });
        },
        [eyedropper, sample],
    );

    const onPick = useCallback(
        (x: number, y: number) => {
            const c = sample(x, y);
            if (!c) return;
            void copyText(toHex(c[0], c[1], c[2], c[3]), 'Color copied');
        },
        [sample],
    );

    const doExport = async (format: ExportFormat) => {
        if (!data) return;
        try {
            const saved = await exportImageAs(path, data.image, data.width, data.height, format);
            if (saved) notify.info('Image exported', saved, { label: 'Open', onClick: () => void openFile(saved) });
        } catch (err) {
            notify.error('Export failed', errorMessage(err));
        }
    };

    const doRemoveBg = async () => {
        if (!data || busy) return;
        setBusy({ label: 'Starting…', fraction: 0 });
        try {
            const out = await removeBackgroundToFile(path, data.bytes, (label, fraction) => setBusy({ label, fraction }));
            notify.success('Background removed', out);
            void openFile(out);
        } catch (err) {
            notify.error('Background removal failed', errorMessage(err));
        } finally {
            setBusy(null);
        }
    };

    // Keyboard shortcuts while the viewer is focused.
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.target instanceof HTMLInputElement) return;
        if (e.key === '+' || e.key === '=') imageView.zoomIn();
        else if (e.key === '-') imageView.zoomOut();
        else if (e.key === '0') imageView.fit();
        else if (e.key === '1') imageView.actual();
        else if (e.key.toLowerCase() === 'i') setEyedropper((v) => !v);
        else return;
        e.preventDefault();
    };

    if (error) return <ViewerMessage tone="error" icon={<ImageOff strokeWidth={1.5} />} title="Cannot display image" detail={error} />;

    const ext = extname(path).toUpperCase();

    return (
        <div className="flex h-full w-full flex-col outline-none" tabIndex={-1} onKeyDown={onKeyDown}>
            <Toolbar>
                <ZoomControls imageView={imageView} />
                <ToolSep />
                <CheckerToggle />
                <PixelatedToggle />
                <ToolButton label="Pixel grid (zoom ≥ 800%)" active={pixelGrid} onClick={() => setSetting('assets.image.pixelGrid', !pixelGrid)}>
                    <Grid3x3 />
                </ToolButton>
                <ToolButton label="Eyedropper (I) — click to copy" active={eyedropper} onClick={() => setEyedropper((v) => !v)}>
                    <Pipette />
                </ToolButton>
                <ToolButton label="Sprite sheet" active={spriteMode} onClick={() => setSpriteMode((v) => !v)}>
                    <Film />
                </ToolButton>
                <ToolSpacer />
                {busy ? (
                    <div className="flex w-56 items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="truncate">{busy.label}</span>
                        <Progress value={Math.round(busy.fraction * 100)} className="h-1.5 flex-1" />
                    </div>
                ) : (
                    <Button variant="ghost" size="xs" className="text-[12px] text-muted-foreground hover:text-foreground" disabled={!data} onClick={() => void doRemoveBg()}>
                        <Eraser />
                        Remove background
                    </Button>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" className="text-[12px] text-muted-foreground hover:text-foreground" disabled={!data}>
                            <Download />
                            Export
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-40">
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground">Convert & save as</DropdownMenuLabel>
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
            <div className="flex min-h-0 flex-1">
                <div className="relative min-w-0 flex-1">
                    <ImageStage
                        imageView={imageView}
                        source={data?.image ?? null}
                        width={width}
                        height={height}
                        checkerboard={checker}
                        pixelated={pixelated}
                        pixelGrid={pixelGrid}
                        cursor={eyedropper ? 'crosshair' : undefined}
                        onImageClick={eyedropper ? onPick : undefined}
                        onImageHover={onHover}
                        drawOverlay={spriteMode ? sprite.drawOverlay : undefined}
                    >
                        {loading && !data && <Spinner className="absolute inset-0" />}
                        {eyedropper && hover?.rgba && <ColorChip rgba={hover.rgba} />}
                    </ImageStage>
                </div>
                {spriteMode && data && <SpriteSheetPanel sprite={sprite} source={data.image} pixelated={pixelated} />}
            </div>
            <StatusLine>
                <span>{data ? `${width} × ${height}` : '—'}</span>
                <span>{formatBytes(data?.bytes.byteLength)}</span>
                <span>{ext}</span>
                <span>{Math.round(imageView.view.zoom * 1000) / 10}%</span>
                {hover && (
                    <span>
                        {hover.x}, {hover.y}
                    </span>
                )}
                {eyedropper && hover?.rgba && <span className="text-foreground">{toHex(hover.rgba[0], hover.rgba[1], hover.rgba[2], hover.rgba[3])}</span>}
                <span className="ml-auto opacity-70">{eyedropper ? 'Click to copy color · Alt+drag to pan' : 'Drag to pan · wheel to zoom · double-click to fit'}</span>
            </StatusLine>
        </div>
    );
}

function ColorChip({ rgba }: { rgba: [number, number, number, number] }) {
    const [r, g, b, a] = rgba;
    return (
        <div className={cn('pointer-events-none absolute top-2 right-2 flex items-center gap-2 rounded-md border border-border bg-popover/95 px-2 py-1.5 text-[11px] shadow-md tabular-nums')}>
            <div className="qc-checker size-6 overflow-hidden rounded border border-border">
                <div className="size-full" style={{ background: `rgba(${r},${g},${b},${a / 255})` }} />
            </div>
            <div className="flex flex-col leading-tight">
                <span className="font-medium">{toHex(r, g, b, a)}</span>
                <span className="text-muted-foreground">
                    rgba({r}, {g}, {b}, {(a / 255).toFixed(2)})
                </span>
            </div>
        </div>
    );
}
