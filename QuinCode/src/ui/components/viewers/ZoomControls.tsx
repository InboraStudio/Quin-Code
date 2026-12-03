import { Grid2x2Check, Maximize, Minus, Plus, SquareDashed } from 'lucide-react';
import { setSetting, useSetting } from '@/ui/store/settings';
import type { ImageView } from './ImageStage';
import { ToolButton } from './shared';

export function ZoomControls({ imageView }: { imageView: ImageView }) {
    const pct = Math.round(imageView.view.zoom * 1000) / 10;
    return (
        <>
            <ToolButton label="Zoom out (-)" onClick={imageView.zoomOut}>
                <Minus />
            </ToolButton>
            <button
                className="h-7 min-w-14 rounded-md px-1 text-[12px] text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground"
                title="Actual size (1)"
                onClick={imageView.actual}
            >
                {pct}%
            </button>
            <ToolButton label="Zoom in (+)" onClick={imageView.zoomIn}>
                <Plus />
            </ToolButton>
            <ToolButton label="Fit to view (0)" active={imageView.fitted} onClick={imageView.fit}>
                <Maximize />
            </ToolButton>
        </>
    );
}

export function CheckerToggle() {
    const checker = useSetting<boolean>('assets.image.checkerboard');
    return (
        <ToolButton label="Transparency checkerboard" active={checker} onClick={() => setSetting('assets.image.checkerboard', !checker)}>
            <Grid2x2Check />
        </ToolButton>
    );
}

export function PixelatedToggle() {
    const pixelated = useSetting<boolean>('assets.image.pixelated');
    return (
        <ToolButton label="Pixel-art scaling (nearest neighbour)" active={pixelated} onClick={() => setSetting('assets.image.pixelated', !pixelated)}>
            <SquareDashed />
        </ToolButton>
    );
}
