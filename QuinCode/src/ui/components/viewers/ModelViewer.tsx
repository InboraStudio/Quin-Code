import { useEffect, useRef, useState } from 'react';
import { Axis3d, Box, Grid3x3, Info, Pause, Play, RotateCcw, Rotate3d } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { extname } from '@/ui/lib/paths';
import { cn } from '@/ui/lib/utils';
import type { Tab } from '@/ui/store/editor';
import { setSetting, useSetting } from '@/ui/store/settings';
import { disposeObject, loadModel } from './model-loader';
import { ModelScene, type ModelStats } from './model-scene';
import { errorMessage, Spinner, ToolButton, Toolbar, ToolSep, ToolSpacer, useFileReload, ViewerMessage } from './shared';

const BACKGROUNDS: Record<string, string> = {
    gradient: 'bg-[radial-gradient(ellipse_at_center,#3a3a44_0%,#1c1c22_70%,#141418_100%)]',
    dark: 'bg-[#16161a]',
    light: 'bg-[#e6e6ea]',
    transparent: 'qc-checker',
};

function fmt(n: number): string {
    return n.toLocaleString();
}

export default function ModelViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const sceneRef = useRef<ModelScene | null>(null);
    const loadToken = useRef(0);

    const grid = useSetting<boolean>('assets.model.grid');
    const axes = useSetting<boolean>('assets.model.axes');
    const autoRotate = useSetting<boolean>('assets.model.autoRotate');
    const background = useSetting<string>('assets.model.background');

    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [error, setError] = useState<string | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);
    const [stats, setStats] = useState<ModelStats | null>(null);
    const [missing, setMissing] = useState<string[]>([]);
    const [clips, setClips] = useState<string[]>([]);
    const [clip, setClip] = useState<number | null>(null);
    const [animPaused, setAnimPaused] = useState(false);
    const [wireframe, setWireframe] = useState(false);
    const [showStats, setShowStats] = useState(true);

    // ---- scene lifetime (once per mount)
    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        try {
            sceneRef.current = new ModelScene(host);
        } catch (err) {
            setWebglError(errorMessage(err) || 'WebGL is not available.');
            return;
        }
        return () => {
            loadToken.current++;
            sceneRef.current?.dispose();
            sceneRef.current = null;
        };
    }, []);

    // ---- load (token guards against stale loads when switching files quickly)
    useEffect(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const token = ++loadToken.current;
        setStatus('loading');
        setError(null);
        setStats(null);
        setMissing([]);
        loadModel(path)
            .then((model) => {
                if (token !== loadToken.current || sceneRef.current !== scene) {
                    // Stale: release what we just built.
                    disposeObject(model.object);
                    model.dispose();
                    return;
                }
                scene.setModel(model);
                setStats(scene.stats());
                setMissing(model.missing);
                setClips(model.animations.map((a, i) => a.name || `Animation ${i + 1}`));
                const first = model.animations.length ? 0 : null;
                setClip(first);
                setAnimPaused(false);
                scene.playAnimation(first);
                setStatus('ready');
            })
            .catch((err) => {
                if (token !== loadToken.current) return;
                scene.setModel(null);
                setError(errorMessage(err));
                setStatus('error');
            });
    }, [path, reload]);

    useEffect(() => {
        sceneRef.current?.setVisible(visible);
    }, [visible]);
    useEffect(() => {
        sceneRef.current?.setGrid(grid);
    }, [grid]);
    useEffect(() => {
        sceneRef.current?.setAxes(axes);
    }, [axes]);
    useEffect(() => {
        sceneRef.current?.setAutoRotate(autoRotate);
    }, [autoRotate]);
    useEffect(() => {
        sceneRef.current?.setWireframe(wireframe);
    }, [wireframe]);

    if (webglError) return <ViewerMessage tone="error" title="3D preview unavailable" detail={webglError} />;

    return (
        <div className="flex h-full w-full flex-col">
            <Toolbar>
                <ToolButton label="Reset camera" onClick={() => sceneRef.current?.resetCamera()}>
                    <RotateCcw />
                </ToolButton>
                <ToolButton label="Auto rotate" active={autoRotate} onClick={() => setSetting('assets.model.autoRotate', !autoRotate)}>
                    <Rotate3d />
                </ToolButton>
                <ToolSep />
                <ToolButton label="Wireframe" active={wireframe} onClick={() => setWireframe((w) => !w)}>
                    <Box />
                </ToolButton>
                <ToolButton label="Grid" active={grid} onClick={() => setSetting('assets.model.grid', !grid)}>
                    <Grid3x3 />
                </ToolButton>
                <ToolButton label="Axes" active={axes} onClick={() => setSetting('assets.model.axes', !axes)}>
                    <Axis3d />
                </ToolButton>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" className="text-[12px] text-muted-foreground hover:text-foreground">
                            Background
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                        <DropdownMenuRadioGroup value={background} onValueChange={(v) => setSetting('assets.model.background', v)}>
                            <DropdownMenuRadioItem value="gradient" className="text-[12px]">Studio gradient</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="dark" className="text-[12px]">Dark</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="light" className="text-[12px]">Light</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="transparent" className="text-[12px]">Checkerboard</DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
                {clips.length > 0 && (
                    <>
                        <ToolSep />
                        <ToolButton
                            label={animPaused || clip == null ? 'Play animation' : 'Pause animation'}
                            onClick={() => {
                                if (clip == null) {
                                    setClip(0);
                                    sceneRef.current?.playAnimation(0);
                                    setAnimPaused(false);
                                    return;
                                }
                                sceneRef.current?.setAnimationPaused(!animPaused);
                                setAnimPaused(!animPaused);
                            }}
                        >
                            {animPaused || clip == null ? <Play /> : <Pause />}
                        </ToolButton>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="xs" className="max-w-48 justify-start truncate text-[12px] text-muted-foreground hover:text-foreground">
                                    <span className="truncate">{clip == null ? 'No animation' : clips[clip]}</span>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
                                <DropdownMenuRadioGroup
                                    value={clip == null ? 'none' : String(clip)}
                                    onValueChange={(v) => {
                                        const idx = v === 'none' ? null : Number(v);
                                        setClip(idx);
                                        setAnimPaused(false);
                                        sceneRef.current?.playAnimation(idx);
                                    }}
                                >
                                    <DropdownMenuRadioItem value="none" className="text-[12px]">None (bind pose)</DropdownMenuRadioItem>
                                    {clips.map((name, i) => (
                                        <DropdownMenuRadioItem key={i} value={String(i)} className="text-[12px]">
                                            {name}
                                        </DropdownMenuRadioItem>
                                    ))}
                                </DropdownMenuRadioGroup>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
                <ToolSpacer />
                <ToolButton label="Statistics" active={showStats} onClick={() => setShowStats((s) => !s)}>
                    <Info />
                </ToolButton>
            </Toolbar>
            <div className={cn('relative min-h-0 flex-1 overflow-hidden', BACKGROUNDS[background] ?? BACKGROUNDS.gradient)}>
                <div ref={hostRef} className="absolute inset-0" />
                {status === 'loading' && <Spinner className="pointer-events-none absolute inset-0" label="Loading model…" />}
                {status === 'error' && (
                    <div className="absolute inset-0 bg-editor/80">
                        <ViewerMessage tone="error" title="Cannot load model" detail={error} />
                    </div>
                )}
                {showStats && stats && status === 'ready' && (
                    <div className="pointer-events-none absolute top-2 left-2 rounded-md border border-border/60 bg-popover/85 px-3 py-2 text-[11px] leading-5 tabular-nums shadow-sm backdrop-blur">
                        <div className="mb-0.5 font-medium text-foreground">{extname(path).toUpperCase()} model</div>
                        <StatRow label="Meshes" value={fmt(stats.meshes)} />
                        <StatRow label="Vertices" value={fmt(stats.vertices)} />
                        <StatRow label="Triangles" value={fmt(stats.triangles)} />
                        <StatRow label="Materials" value={fmt(stats.materials)} />
                        <StatRow label="Textures" value={fmt(stats.textures)} />
                        <StatRow label="Animations" value={fmt(stats.animations)} />
                        <StatRow label="Size" value={`${stats.size.x.toPrecision(3)} × ${stats.size.y.toPrecision(3)} × ${stats.size.z.toPrecision(3)}`} />
                    </div>
                )}
                {missing.length > 0 && status === 'ready' && (
                    <div className="absolute right-2 bottom-2 max-w-xs rounded-md border border-warning/40 bg-popover/90 px-3 py-2 text-[11px] text-warning shadow-sm" title={missing.join('\n')}>
                        Missing {missing.length} resource{missing.length > 1 ? 's' : ''}: {missing.slice(0, 3).join(', ')}
                        {missing.length > 3 ? '…' : ''}
                    </div>
                )}
            </div>
        </div>
    );
}

function StatRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between gap-6">
            <span className="text-muted-foreground">{label}</span>
            <span>{value}</span>
        </div>
    );
}
