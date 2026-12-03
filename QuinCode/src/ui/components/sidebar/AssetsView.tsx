/**
 * Assets sidebar: workspace assets grouped by type, with filter, grid/list layouts,
 * lazy thumbnails and drag support.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { ChevronRight, LayoutGrid, List, RefreshCw, Search } from 'lucide-react';
import { FileIcon } from '@/ui/components/FileIcon';
import { Input } from '@/ui/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { api } from '@/ui/lib/api';
import { viewerKind } from '@/ui/lib/file-types';
import { basename, extname, isWithin, relative } from '@/ui/lib/paths';
import { useFileUrl } from '@/ui/lib/use-file-url';
import { cn } from '@/ui/lib/utils';
import { openFile } from '@/ui/store/editor';
import { useWorkspace } from '@/ui/store/workspace';

type Category = 'Images' | 'Models' | 'Audio' | 'Video' | 'Shaders' | 'Other';
const CATEGORIES: Category[] = ['Images', 'Models', 'Audio', 'Video', 'Shaders', 'Other'];

const SHADER_EXT = new Set(['frag', 'vert', 'fs', 'vs', 'glsl', 'fsh', 'vsh', 'hlsl', 'shader', 'cginc', 'compute', 'wgsl', 'gdshader', 'comp', 'geom', 'tesc', 'tese', 'metal', 'usf', 'ush']);
const OTHER_EXT = new Set([
    'pdf', 'ttf', 'otf', 'woff', 'woff2', 'fnt', 'blend', 'mtl', 'psd', 'aseprite', 'ase', 'kra', 'xcf', 'hdr', 'exr', 'ktx', 'ktx2', 'dds', 'basis',
    'atlas', 'tmx', 'tsx', 'ldtk', 'tscn', 'tres', 'unity', 'prefab', 'mat', 'anim', 'controller', 'spine', 'skel', 'usd', 'usdz', 'abc', '3ds', 'max', 'ma', 'mb',
]);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'out', '.next', '.cache', 'Library', 'Temp', 'obj', '.godot', '.import', '__pycache__', '.venv', 'venv']);
const THUMB_MAX_BYTES = 4 * 1024 * 1024;
const GROUP_PAGE = 300;

function categorize(path: string): Category | null {
    const ext = extname(path);
    if (SHADER_EXT.has(ext)) return 'Shaders';
    switch (viewerKind(path)) {
        case 'image':
        case 'svg':
            return 'Images';
        case 'model':
            return 'Models';
        case 'audio':
            return 'Audio';
        case 'video':
            return 'Video';
        default:
            return OTHER_EXT.has(ext) ? 'Other' : null;
    }
}

async function walk(root: string, limit: number): Promise<string[]> {
    const files: string[] = [];
    const queue = [root];
    while (queue.length && files.length < limit) {
        const dir = queue.shift()!;
        let entries;
        try {
            entries = await api.fs.readDir(dir);
        } catch {
            continue;
        }
        for (const e of entries) {
            if (e.isDirectory) {
                if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) queue.push(e.path);
            } else {
                files.push(e.path);
                if (files.length >= limit) break;
            }
        }
    }
    return files;
}

async function listAssets(root: string): Promise<string[]> {
    let paths: string[] = [];
    try {
        const results = await api.search.query(root, '', { mode: 'files', maxResults: 5000 });
        paths = results.filter((r) => r.resultType === 'file').map((r) => r.path);
    } catch {
        /* fall back to walking */
    }
    if (!paths.length) paths = await walk(root, 3000);
    return paths.filter((p) => isWithin(p, root) && !relative(root, p).split(/[\\/]/).slice(0, -1).some((seg) => SKIP_DIRS.has(seg) || seg.startsWith('.')) && categorize(p));
}

// ---------------------------------------------------------------- shared intersection observer

const observed = new WeakMap<Element, (visible: boolean) => void>();
let sharedObserver: IntersectionObserver | null = null;
function observe(el: Element, cb: (visible: boolean) => void): () => void {
    if (!sharedObserver) {
        sharedObserver = new IntersectionObserver(
            (entries) => {
                for (const e of entries) observed.get(e.target)?.(e.isIntersecting);
            },
            { rootMargin: '200px 0px' },
        );
    }
    observed.set(el, cb);
    sharedObserver.observe(el);
    return () => {
        observed.delete(el);
        sharedObserver?.unobserve(el);
    };
}

function useInView<T extends Element>(): [React.RefObject<T | null>, boolean] {
    const ref = useRef<T | null>(null);
    const [seen, setSeen] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (!el || seen) return;
        return observe(el, (v) => v && setSeen(true));
    }, [seen]);
    return [ref, seen];
}

// ---------------------------------------------------------------- thumbnails

function ThumbImage({ path }: { path: string }) {
    const { url, error } = useFileUrl(path);
    if (error || !url) return <FileIcon path={path} className="size-6 opacity-60" />;
    return (
        <img
            src={url}
            alt=""
            draggable={false}
            className="max-h-full max-w-full object-contain"
            // Small sprites are scaled up crisply; larger images keep smooth downscaling.
            onLoad={(e) => e.currentTarget.naturalWidth <= 64 && e.currentTarget.naturalHeight <= 64 && (e.currentTarget.style.imageRendering = 'pixelated')}
        />
    );
}

function Thumb({ path, inView }: { path: string; inView: boolean }) {
    const isImage = categorize(path) === 'Images' && extname(path) !== 'tga';
    const [size, setSize] = useState<number | null>(null);
    useEffect(() => {
        if (!inView || !isImage) return;
        let alive = true;
        api.fs
            .stat(path)
            .then((s) => alive && setSize(s.size))
            .catch(() => alive && setSize(Infinity));
        return () => {
            alive = false;
        };
    }, [path, inView, isImage]);
    if (isImage && inView && size != null && size < THUMB_MAX_BYTES) return <ThumbImage path={path} />;
    return <FileIcon path={path} className="size-7" />;
}

// ---------------------------------------------------------------- items

interface ItemProps {
    path: string;
    root: string;
    layout: 'grid' | 'list';
}

function dragStart(e: React.DragEvent, path: string) {
    e.dataTransfer.setData('application/x-quincode-paths', JSON.stringify([path]));
    e.dataTransfer.setData('text/plain', path);
    e.dataTransfer.effectAllowed = 'copyMove';
}

const AssetItem = memo(function AssetItem({ path, root, layout }: ItemProps) {
    const [ref, inView] = useInView<HTMLDivElement>();
    const name = basename(path);
    const rel = relative(root, path);
    const common = {
        draggable: true,
        title: rel,
        onClick: () => void openFile(path, { preview: true }),
        onDoubleClick: () => void openFile(path, { preview: false }),
        onDragStart: (e: React.DragEvent) => dragStart(e, path),
        onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter') void openFile(path, { preview: false });
            else if (e.key === ' ') {
                e.preventDefault();
                void openFile(path, { preview: true });
            }
        },
        tabIndex: 0,
        role: 'button',
    };
    if (layout === 'list') {
        return (
            <div ref={ref} {...common} className="flex h-6 cursor-pointer items-center gap-2 rounded-sm px-2 text-[12px] outline-none select-none hover:bg-accent/60 focus-visible:bg-accent">
                <FileIcon path={path} className="size-3.5" />
                <span className="truncate">{name}</span>
                <span className="ml-auto max-w-[45%] shrink truncate text-[11px] text-muted-foreground/70">{rel.slice(0, Math.max(0, rel.length - name.length - 1))}</span>
            </div>
        );
    }
    return (
        <div ref={ref} {...common} className="group flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-md p-1 outline-none select-none hover:bg-accent/60 focus-visible:bg-accent">
            <div className="qc-checker grid aspect-square w-full place-items-center overflow-hidden rounded border border-border/50 p-1">
                <Thumb path={path} inView={inView} />
            </div>
            <span className="w-full truncate text-center text-[11px] text-muted-foreground group-hover:text-foreground">{name}</span>
        </div>
    );
});

function Group({ title, paths, root, layout, open, onToggle }: { title: Category; paths: string[]; root: string; layout: 'grid' | 'list'; open: boolean; onToggle: () => void }) {
    const [limit, setLimit] = useState(GROUP_PAGE);
    return (
        <section>
            <button className="sticky top-0 z-10 flex h-6 w-full items-center gap-1 bg-sidebar px-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase hover:text-foreground" onClick={onToggle}>
                <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
                {title}
                <span className="ml-auto rounded-full bg-muted px-1.5 text-[10px] font-normal tabular-nums">{paths.length}</span>
            </button>
            {open && (
                <div className={cn('px-1.5 pb-2', layout === 'grid' ? 'grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1' : 'flex flex-col')}>
                    {paths.slice(0, limit).map((p) => (
                        <AssetItem key={p} path={p} root={root} layout={layout} />
                    ))}
                    {paths.length > limit && (
                        <button className="col-span-full h-6 rounded-sm text-[11px] text-primary hover:bg-accent/60" onClick={() => setLimit((l) => l + GROUP_PAGE * 3)}>
                            Show more ({paths.length - limit} hidden)
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}

// ---------------------------------------------------------------- view

const LAYOUT_KEY = 'quincode.assets.layout';

export function AssetsView(): JSX.Element {
    const root = useWorkspace((s) => s.root);
    const [paths, setPaths] = useState<string[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [filter, setFilter] = useState('');
    const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'));
    const [collapsed, setCollapsed] = useState<Partial<Record<Category, boolean>>>({});
    const loadSeq = useRef(0);

    const refresh = useCallback(async () => {
        if (!root) return;
        const seq = ++loadSeq.current;
        setLoading(true);
        try {
            const list = await listAssets(root);
            if (seq === loadSeq.current) setPaths(list);
        } finally {
            if (seq === loadSeq.current) setLoading(false);
        }
    }, [root]);

    useEffect(() => {
        setPaths(null);
        void refresh();
    }, [refresh]);

    // Refresh (debounced) when asset files are added/removed.
    useEffect(() => {
        if (!root) return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const off = api.fs.onChanged(({ changes }) => {
            if (!changes.some((c) => (c.type === 'add' || c.type === 'unlink' || c.type === 'unlinkDir') && (c.type === 'unlinkDir' || categorize(c.path)))) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => void refresh(), 800);
        });
        return () => {
            off();
            if (timer) clearTimeout(timer);
        };
    }, [root, refresh]);

    useEffect(() => {
        localStorage.setItem(LAYOUT_KEY, layout);
    }, [layout]);

    const groups = useMemo(() => {
        const q = filter.trim().toLowerCase();
        const out: Record<Category, string[]> = { Images: [], Models: [], Audio: [], Video: [], Shaders: [], Other: [] };
        if (!paths || !root) return out;
        for (const p of paths) {
            if (q && !relative(root, p).toLowerCase().includes(q)) continue;
            const c = categorize(p);
            if (c) out[c].push(p);
        }
        for (const c of CATEGORIES) out[c].sort((a, b) => basename(a).localeCompare(basename(b), undefined, { numeric: true, sensitivity: 'base' }));
        return out;
    }, [paths, filter, root]);

    const total = CATEGORIES.reduce((n, c) => n + groups[c].length, 0);

    return (
        <TooltipProvider delayDuration={400}>
            <div className="flex h-full w-full min-w-0 flex-col bg-sidebar text-sidebar-foreground">
                <div className="flex h-9 shrink-0 items-center px-3 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    <span className="flex-1 truncate">Assets</span>
                    {root && (
                        <div className="flex items-center gap-0.5">
                            <HeaderButton label={layout === 'grid' ? 'List view' : 'Grid view'} onClick={() => setLayout((l) => (l === 'grid' ? 'list' : 'grid'))}>
                                {layout === 'grid' ? <List /> : <LayoutGrid />}
                            </HeaderButton>
                            <HeaderButton label="Refresh" onClick={() => void refresh()}>
                                <RefreshCw className={cn(loading && 'animate-spin')} />
                            </HeaderButton>
                        </div>
                    )}
                </div>
                {!root ? (
                    <div className="px-4 py-6 text-center text-[12px] text-muted-foreground">Open a folder to browse assets</div>
                ) : (
                    <>
                        <div className="relative shrink-0 px-2 pb-2">
                            <Search className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground" />
                            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter assets" className="h-7 pl-7 text-[12px] md:text-[12px]" />
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto">
                            {paths == null ? (
                                <div className="px-4 py-6 text-center text-[12px] text-muted-foreground">Scanning workspace…</div>
                            ) : total === 0 ? (
                                <div className="px-4 py-6 text-center text-[12px] text-muted-foreground">{filter ? 'No assets match the filter' : 'No assets found in this folder'}</div>
                            ) : (
                                CATEGORIES.filter((c) => groups[c].length).map((c) => (
                                    <Group key={c} title={c} paths={groups[c]} root={root} layout={layout} open={!collapsed[c]} onToggle={() => setCollapsed((s) => ({ ...s, [c]: !s[c] }))} />
                                ))
                            )}
                        </div>
                    </>
                )}
            </div>
        </TooltipProvider>
    );
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button aria-label={label} onClick={onClick} className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-3.5">
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
    );
}
