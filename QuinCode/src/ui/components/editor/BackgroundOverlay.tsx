import { useSetting } from '@/ui/store/settings';
import { BACKGROUND_IMAGES } from '@/ui/settings/schema';
import { useFileUrl } from '@/ui/lib/use-file-url';

const POS: Record<string, [number, number]> = {
    'top-left': [0, 0], 'top-right': [100, 0], center: [50, 50], 'bottom-left': [0, 100], 'bottom-right': [100, 100],
};

/** Decorative image over the editor (never intercepts input). */
export function BackgroundOverlay() {
    const enabled = useSetting<boolean>('background.enabled');
    const imageId = useSetting<string>('background.imageId');
    const customPath = useSetting<string>('background.customPath');
    const position = useSetting<string>('background.position');
    const x = useSetting<number>('background.customX');
    const y = useSetting<number>('background.customY');
    const opacity = useSetting<number>('background.opacity');
    const size = useSetting<number>('background.size');
    const rotation = useSetting<number>('background.rotation');
    const flip = useSetting<boolean>('background.flipHorizontal');
    const blur = useSetting<number>('background.blur');
    const custom = useFileUrl(enabled && imageId === 'custom' && customPath ? customPath : null);
    if (!enabled) return null;
    const src = imageId === 'custom' ? custom.url : BACKGROUND_IMAGES.find((b) => b.id === imageId)?.path;
    if (!src) return null;
    const [px, py] = position === 'custom' ? [x, y] : POS[position] ?? [100, 100];
    return (
        <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[5] overflow-hidden"
            style={{
                backgroundImage: `url("${encodeURI(src)}")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: `${flip ? 100 - px : px}% ${py}%`,
                backgroundSize: `auto ${size}%`,
                opacity: opacity / 100,
                filter: blur ? `blur(${blur}px)` : undefined,
                transform: `${flip ? 'scaleX(-1) ' : ''}rotate(${rotation}deg)`,
            }}
        />
    );
}
