/**
 * Archive browser: a Finder-like tree of the entries (virtualised, sortable, filterable) next to an
 * in-place preview. Nested archives open in place and stack up in the breadcrumb.
 * Only the directory is read up front; entries are decompressed when previewed or extracted.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Archive as ArchiveIcon, ChevronRight, ChevronsDownUp, Download, Folder, FolderOpen, Search, X } from 'lucide-react';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/ui/components/ui/context-menu';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/ui/components/ui/dropdown-menu';
import { Progress } from '@/ui/components/ui/progress';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ui/resizable';
import { FileIcon } from '@/ui/components/FileIcon';
import { api } from '@/ui/lib/api';
import { basename, dirname, join } from '@/ui/lib/paths';
import { cn } from '@/ui/lib/utils';
import { openFile, type Tab } from '@/ui/store/editor';
import { notify } from '@/ui/store/notifications';
import {
    ArchiveError,
    buildTree,
    collectFiles,
    flattenTree,
    indexTree,
    isArchiveName,
    openArchive,
    ratioOf,
    safeFileName,
    sortTree,
    type Archive,
    type ArchiveEntry,
    type Row,
    type SortKey,
    type TreeNode,
} from './archive-core';
import { ArchivePreview } from './archive-preview';
import { copyText, errorMessage, formatBytes, Spinner, StatusLine, ToolButton, Toolbar, useElementSize, useFileReload, ViewerMessage } from './shared';

const ROW_H = 22;
const OVERSCAN = 10;

interface LevelUi {
    expanded: Set<string>;
    selected: string | null;
    filter: string;
    scrollTop: number;
}

interface Level {
    name: string;
    archive: Archive;
    ui: LevelUi;
}

interface SortState {
    key: SortKey;
    desc: boolean;
}

const SORT_LABELS: Record<SortKey, string> = { name: 'Name', size: 'Size', csize: 'Packed size', ratio: 'Ratio', mtime: 'Modified', type: 'Type' };

function archiveStem(name: string): string {
    return name.replace(/\.(tar\.gz|tar\.bz2|tgz|unitypackage|[^.]+)$/i, '') || name;
}

function shortDate(ms: number | null): string {
    if (ms == null) return '';
    const d = new Date(ms);
    const now = new Date();
    return d.getFullYear() === now.getFullYear()
        ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function initialUi(archive: Archive): LevelUi {
    const root = buildTree(archive.entries);
    const expanded = new Set<string>();
    // A single top-level folder (very common) starts open.
    if (root.children.length === 1 && root.children[0].dir) expanded.add(root.children[0].key);
    return { expanded, selected: null, filter: '', scrollTop: 0 };
}

export default function ArchiveViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const fileName = basename(path);
    const reload = useFileReload(path);
    const [levels, setLevels] = useState<Level[]>([]);
    const [error, setError] = useState<unknown>(null);
    const [loading, setLoading] = useState(false);
    const [sort, setSort] = useState<SortState>({ key: 'name', desc: false });
    const loadedKey = useRef<string | null>(null);

    // ---- load the outer archive (only once visible)
    useEffect(() => {
        if (!visible) return;
        const key = `${path}\n${reload}`;
        if (loadedKey.current === key) return;
        loadedKey.current = key;
        let alive = true;
        let done = false;
        setLoading(true);
        setError(null);
        (async () => {
            const bytes = await api.fs.readBinary(path);
            const archive = await openArchive(bytes, fileName);
            if (!alive) return;
            setLevels([{ name: fileName, archive, ui: initialUi(archive) }]);
        })()
            .catch((err) => {
                if (alive) setError(err);
            })
            .finally(() => {
                done = true;
                if (alive) setLoading(false);
            });
        return () => {
            alive = false;
            // Hiding the tab must not throw away the loaded archive (and nested state); only an
            // interrupted load is retried.
            if (!done && loadedKey.current === key) loadedKey.current = null;
        };
    }, [path, reload, visible, fileName]);

    if (error) {
        const unsupported = error instanceof ArchiveError && /supported/i.test(error.title);
        return (
            <ViewerMessage
                tone={unsupported ? 'muted' : 'error'}
                icon={unsupported ? <ArchiveIcon strokeWidth={1.25} /> : undefined}
                title={error instanceof ArchiveError ? error.title : 'Couldn’t open this archive'}
                detail={errorMessage(error)}
            />
        );
    }
    if (loading || !levels.length) return visible || loading ? <Spinner label="Reading archive…" /> : null;
    // Each nesting level gets a fresh browser instance, initialised from that level's saved UI state.
    return <ArchiveBrowser key={`${path}\n${levels.length}`} path={path} levels={levels} setLevels={setLevels} visible={visible} sort={sort} setSort={setSort} />;
}

// ---------------------------------------------------------------- browser

function ArchiveBrowser({
    path,
    levels,
    setLevels,
    visible,
    sort,
    setSort,
}: {
    path: string;
    levels: Level[];
    setLevels: React.Dispatch<React.SetStateAction<Level[]>>;
    visible: boolean;
    sort: SortState;
    setSort: React.Dispatch<React.SetStateAction<SortState>>;
}) {
    const level = levels[levels.length - 1];
    const { archive } = level;
    const [ui, setUi] = useState<LevelUi>(level.ui);
    const [entering, setEntering] = useState<string | null>(null);
    const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
    const cancelExtract = useRef(false);
    const listRef = useRef<HTMLDivElement | null>(null);
    const filterRef = useRef<HTMLInputElement | null>(null);
    const [sizeRef, size] = useElementSize<HTMLDivElement>();
    const [scrollTop, setScrollTop] = useState(level.ui.scrollTop);

    // Restore the scroll position of this level (when coming back from a nested archive).
    useEffect(() => {
        const el = listRef.current;
        if (!el) return;
        el.scrollTop = level.ui.scrollTop;
        if (levels.length > 1 || level.ui.scrollTop) el.focus({ preventScroll: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ---- tree data (memoised)
    const tree = useMemo(() => buildTree(archive.entries), [archive]);
    const index = useMemo(() => indexTree(tree), [tree]);
    const byPath = useMemo(() => {
        const m = new Map<string, ArchiveEntry>();
        for (const e of archive.entries) if (!e.dir) m.set(e.path, e);
        return m;
    }, [archive]);
    const lookup = useCallback((p: string) => byPath.get(p), [byPath]);
    const sortedTree = useMemo(() => {
        sortTree(tree, sort.key, sort.desc);
        return { tree, sort };
    }, [tree, sort]);
    const rows = useMemo(() => flattenTree(sortedTree.tree, ui.expanded, ui.filter), [sortedTree, ui.expanded, ui.filter]);
    const rowIndex = useMemo(() => {
        const m = new Map<string, number>();
        rows.forEach((r, i) => m.set(r.node.key, i));
        return m;
    }, [rows]);
    const selected = ui.selected ? (index.get(ui.selected) ?? null) : null;
    const stats = useMemo(() => {
        let dirs = 0;
        for (const n of index.values()) if (n.dir && n !== tree) dirs++;
        return { files: tree.files, dirs, size: tree.size, csize: tree.csize };
    }, [index, tree]);

    // ---- selection helpers
    const scrollIntoView = useCallback((i: number) => {
        const el = listRef.current;
        if (!el) return;
        const top = i * ROW_H;
        if (top < el.scrollTop) el.scrollTop = top;
        else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
    }, []);

    const select = useCallback(
        (key: string | null, reveal = true) => {
            setUi((u) => (u.selected === key ? u : { ...u, selected: key }));
            if (reveal && key != null) {
                const i = rowIndex.get(key);
                if (i != null) requestAnimationFrame(() => scrollIntoView(i));
            }
        },
        [rowIndex, scrollIntoView],
    );

    const setExpanded = useCallback((key: string, open: boolean) => {
        setUi((u) => {
            if (u.expanded.has(key) === open) return u;
            const expanded = new Set(u.expanded);
            if (open) expanded.add(key);
            else expanded.delete(key);
            return { ...u, expanded };
        });
    }, []);

    const setFilter = useCallback((filter: string) => setUi((u) => ({ ...u, filter })), []);

    // Keep the selection on a visible row: default to the first row, and when a filter hides the
    // selected entry, jump to the first matching file.
    useEffect(() => {
        if (!rows.length) return;
        if (ui.selected && rowIndex.has(ui.selected)) return;
        const pick = (ui.filter ? rows.find((r) => !r.node.dir) : null) ?? rows[0];
        setUi((u) => ({ ...u, selected: pick.node.key }));
        if (listRef.current) listRef.current.scrollTop = Math.max(0, (rowIndex.get(pick.node.key) ?? 0) * ROW_H - 40);
    }, [rows, rowIndex, ui.selected, ui.filter]);

    // ---- nested archives
    const enter = useCallback(
        async (node: TreeNode) => {
            if (!node.entry || entering) return;
            setEntering(node.key);
            try {
                const bytes = await archive.read(node.entry);
                const child = await openArchive(bytes, node.name);
                const saved: LevelUi = { ...ui, selected: node.key, scrollTop: listRef.current?.scrollTop ?? 0 };
                setLevels((ls) => [...ls.slice(0, -1), { ...ls[ls.length - 1], ui: saved }, { name: node.name, archive: child, ui: initialUi(child) }]);
            } catch (err) {
                notify.error(`Can’t open ${node.name}`, err instanceof ArchiveError ? `${err.title}. ${err.message}` : errorMessage(err));
            } finally {
                setEntering(null);
            }
        },
        [archive, entering, setLevels, ui],
    );

    const popTo = useCallback(
        (depth: number) => {
            if (depth >= levels.length - 1) return;
            setLevels((ls) => ls.slice(0, depth + 1));
        },
        [levels.length, setLevels],
    );

    // ---- actions
    const extractFile = useCallback(
        async (node: TreeNode) => {
            if (!node.entry) return;
            try {
                const dest = await api.dialog.saveAs({ defaultPath: join(dirname(path), safeFileName(node.name)) });
                if (!dest) return;
                const bytes = await archive.read(node.entry);
                await api.fs.writeBinary(dest, bytes);
                notify.info('Extracted', dest, { label: 'Open', onClick: () => void openFile(dest) });
            } catch (err) {
                notify.error(`Couldn’t extract ${node.name}`, errorMessage(err));
            }
        },
        [archive, path],
    );

    const extractTree = useCallback(
        async (node: TreeNode) => {
            if (progress) return;
            const dest = await api.dialog.openFolder();
            if (!dest) return;
            const topName = safeFileName(node === tree ? archiveStem(level.name) : node.name);
            let top: string | null = null;
            for (let n = 1; n <= 50 && !top; n++) {
                try {
                    top = await api.fs.createFolder(dest, n === 1 ? topName : `${topName} (${n})`);
                } catch (err) {
                    if (!/exists/i.test(errorMessage(err))) {
                        notify.error('Extraction failed', errorMessage(err));
                        return;
                    }
                }
            }
            if (!top) return notify.error('Extraction failed', `Couldn’t create a folder for “${topName}” in ${dest}.`);

            const rel = (n: TreeNode) =>
                (node === tree ? n.path : n.path.slice(node.path.length + 1))
                    .split('/')
                    .filter(Boolean)
                    .map(safeFileName);
            const folders: TreeNode[] = [];
            const walk = (n: TreeNode) => {
                for (const c of n.children) if (c.dir) folders.push(c), walk(c);
            };
            walk(node);
            const files = collectFiles(node);
            const errors: string[] = [];
            cancelExtract.current = false;
            setProgress({ done: 0, total: files.length, label: topName });
            try {
                for (const f of folders) {
                    try {
                        await api.fs.createFolder(top, rel(f).join('/'));
                    } catch (err) {
                        if (!/exists/i.test(errorMessage(err))) errors.push(`${f.path}: ${errorMessage(err)}`);
                    }
                }
                let done = 0;
                let written = 0;
                let lastPaint = 0;
                for (const f of files) {
                    if (cancelExtract.current) break;
                    try {
                        if (f.entry?.unsupported) throw new Error(f.entry.encrypted ? 'encrypted' : f.entry.unsupported);
                        const bytes = await archive.read(f.entry!);
                        await api.fs.writeBinary(join(top, ...rel(f)), bytes);
                        written++;
                    } catch (err) {
                        errors.push(`${f.path}: ${errorMessage(err)}`);
                    }
                    done++;
                    const now = performance.now();
                    if (now - lastPaint > 60 || done === files.length) {
                        lastPaint = now;
                        setProgress({ done, total: files.length, label: topName });
                    }
                }
                if (cancelExtract.current) notify.warning('Extraction cancelled', `${written} of ${files.length} files written to ${top}`);
                else if (errors.length) notify.warning(`Extracted with ${errors.length} ${errors.length === 1 ? 'problem' : 'problems'}`, errors.slice(0, 4).join('\n') + (errors.length > 4 ? `\n… and ${errors.length - 4} more` : ''));
                else notify.success(`Extracted ${files.length.toLocaleString()} ${files.length === 1 ? 'file' : 'files'}`, top);
            } finally {
                setProgress(null);
            }
        },
        [archive, level.name, progress, tree],
    );

    const extract = useCallback((node: TreeNode) => void (node.dir ? extractTree(node) : extractFile(node)), [extractFile, extractTree]);
    const copyPath = useCallback((node: TreeNode) => void copyText(node.path, 'Path copied'), []);

    // ---- interaction
    const activate = useCallback(
        (node: TreeNode) => {
            if (node.dir) setExpanded(node.key, !(ui.expanded.has(node.key) || !!ui.filter));
            else if (isArchiveName(node.name) && !node.entry?.unsupported) void enter(node);
        },
        [enter, setExpanded, ui.expanded, ui.filter],
    );

    const onRowClick = useCallback(
        (node: TreeNode, e: React.MouseEvent) => {
            select(node.key, false);
            listRef.current?.focus({ preventScroll: true });
            // Folders toggle on click (like the explorer); nested archives open on click.
            if (node.dir ? e.detail === 1 : isArchiveName(node.name)) activate(node);
        },
        [activate, select],
    );

    const onRowContext = useCallback((node: TreeNode) => select(node.key, false), [select]);

    const onListKey = (e: ReactKeyboardEvent) => {
        if (!visible) return;
        const i = selected ? (rowIndex.get(selected.key) ?? -1) : -1;
        const move = (to: number) => {
            if (!rows.length) return;
            const j = Math.max(0, Math.min(rows.length - 1, to));
            select(rows[j].node.key);
        };
        const page = Math.max(1, Math.floor((listRef.current?.clientHeight ?? 300) / ROW_H) - 1);
        switch (e.key) {
            case 'ArrowDown':
                move(i + 1);
                break;
            case 'ArrowUp':
                move(i < 0 ? 0 : i - 1);
                break;
            case 'PageDown':
                move(i + page);
                break;
            case 'PageUp':
                move(i - page);
                break;
            case 'Home':
                move(0);
                break;
            case 'End':
                move(rows.length - 1);
                break;
            case 'ArrowRight':
                if (selected?.dir) {
                    if (!ui.expanded.has(selected.key) && !ui.filter) setExpanded(selected.key, true);
                    else if (rows[i + 1]?.node.parent === selected) move(i + 1);
                }
                break;
            case 'ArrowLeft':
                if (selected?.dir && ui.expanded.has(selected.key) && !ui.filter) setExpanded(selected.key, false);
                else if (selected?.parent && selected.parent !== tree) select(selected.parent.key);
                break;
            case 'Enter':
                if (selected) activate(selected);
                break;
            case 'Backspace':
                if (ui.filter) setFilter(ui.filter.slice(0, -1));
                else if (levels.length > 1) popTo(levels.length - 2);
                break;
            case 'Escape':
                if (ui.filter) setFilter('');
                else return;
                break;
            default:
                if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
                    setFilter(ui.filter + e.key);
                    filterRef.current?.focus();
                    break;
                }
                return;
        }
        e.preventDefault();
        e.stopPropagation();
    };

    const onFilterKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown' || e.key === 'Enter') {
            e.preventDefault();
            listRef.current?.focus();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setFilter('');
            listRef.current?.focus();
        }
    };

    // ---- breadcrumb
    const crumbs: { label: string; icon?: ReactNode; onClick?: () => void; current?: boolean }[] = [];
    levels.forEach((l, d) => {
        const last = d === levels.length - 1;
        crumbs.push({
            label: l.name,
            icon: <FileIcon path={l.name} className="size-3.5" />,
            onClick: last ? () => select(null) : () => popTo(d),
        });
    });
    if (selected) {
        const chain: TreeNode[] = [];
        for (let n: TreeNode | null = selected; n && n !== tree; n = n.parent) chain.unshift(n);
        chain.forEach((n, k) => crumbs.push({ label: n.name, current: k === chain.length - 1, onClick: () => select(n.key) }));
    }

    // ---- virtual window
    const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((scrollTop + (size.height || 600)) / ROW_H) + OVERSCAN);
    // Per-entry compression only exists in ZIP; tar(.gz) entries are stored as-is.
    const showPacked = size.width >= 470 && archive.format === 'zip';
    const showDate = size.width >= 600;
    const showSize = size.width >= 280;
    const visibleRows = rows.slice(first, last);
    const focusedKey = selected?.key ?? null;

    const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key === 'size' || key === 'csize' || key === 'mtime' || key === 'ratio' }));

    const header = (key: SortKey, label: string, className: string) => (
        <button
            type="button"
            onClick={() => toggleSort(key)}
            className={cn('flex items-center gap-0.5 transition-colors duration-150 ease-soft hover:text-foreground', sort.key === key && 'text-foreground', className)}
        >
            {label}
            {sort.key === key && (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
        </button>
    );

    return (
        <div className="flex h-full min-h-0 flex-col bg-editor">
            <Toolbar className="gap-1">
                {levels.length > 1 && (
                    <ToolButton label="Back to parent archive (Backspace)" onClick={() => popTo(levels.length - 2)}>
                        <ArrowLeft />
                    </ToolButton>
                )}
                <nav aria-label="Archive path" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
                    {crumbs.map((c, k) => (
                        <div key={k} className={cn('flex min-w-0 items-center gap-0.5', c.current ? 'shrink' : 'shrink-[3]')}>
                            {k > 0 && <ChevronRight className="size-3 shrink-0 text-muted-foreground/60" />}
                            <button
                                type="button"
                                onClick={c.onClick}
                                className={cn(
                                    'flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 transition-colors duration-150 ease-soft hover:bg-accent/60',
                                    c.current ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                                )}
                                title={c.label}
                            >
                                {c.icon}
                                <span className="truncate">{c.label}</span>
                            </button>
                        </div>
                    ))}
                </nav>
                {entering && <span className="shrink-0 animate-fade-in text-[11px] text-muted-foreground">Opening…</span>}
                <ToolButton label="Extract all…" onClick={() => void extractTree(tree)} disabled={!!progress || stats.files === 0}>
                    <Download />
                </ToolButton>
            </Toolbar>

            <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
                <ResizablePanel id="archive-tree" defaultSize="44%" minSize="22%">
                    <div className="flex h-full min-h-0 flex-col bg-editor">
                        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border/60 px-2">
                            <div className="relative min-w-0 flex-1">
                                <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/70" />
                                <input
                                    ref={filterRef}
                                    value={ui.filter}
                                    onChange={(e) => setFilter(e.target.value)}
                                    onKeyDown={onFilterKey}
                                    placeholder="Filter"
                                    spellCheck={false}
                                    className="h-6 w-full rounded-md border border-border/60 bg-transparent pr-6 pl-7 text-[12px] outline-none transition-colors duration-150 ease-soft placeholder:text-muted-foreground/60 focus:border-ring/60"
                                />
                                {ui.filter && (
                                    <button
                                        type="button"
                                        aria-label="Clear filter"
                                        onClick={() => {
                                            setFilter('');
                                            listRef.current?.focus();
                                        }}
                                        className="absolute top-1/2 right-1 flex size-4 -translate-y-1/2 animate-fade-in items-center justify-center rounded text-muted-foreground hover:text-foreground"
                                    >
                                        <X className="size-3" />
                                    </button>
                                )}
                            </div>
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <button
                                        type="button"
                                        className="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors duration-150 ease-soft hover:bg-accent/60 hover:text-foreground"
                                    >
                                        {SORT_LABELS[sort.key]}
                                        {sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-40">
                                    <DropdownMenuLabel className="text-[11px] text-muted-foreground">Sort by</DropdownMenuLabel>
                                    <DropdownMenuRadioGroup value={sort.key} onValueChange={(v) => setSort((s) => ({ ...s, key: v as SortKey }))}>
                                        {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                                            <DropdownMenuRadioItem key={k} value={k} className="text-[12px]">
                                                {SORT_LABELS[k]}
                                            </DropdownMenuRadioItem>
                                        ))}
                                    </DropdownMenuRadioGroup>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuRadioGroup value={sort.desc ? 'desc' : 'asc'} onValueChange={(v) => setSort((s) => ({ ...s, desc: v === 'desc' }))}>
                                        <DropdownMenuRadioItem value="asc" className="text-[12px]">
                                            Ascending
                                        </DropdownMenuRadioItem>
                                        <DropdownMenuRadioItem value="desc" className="text-[12px]">
                                            Descending
                                        </DropdownMenuRadioItem>
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <ToolButton label="Collapse all" onClick={() => setUi((u) => ({ ...u, expanded: new Set() }))} disabled={!ui.expanded.size}>
                                <ChevronsDownUp />
                            </ToolButton>
                        </div>

                        <div className="flex h-6 shrink-0 items-center border-b border-border/60 pr-3 pl-2 text-[11px] text-muted-foreground select-none">
                            {header('name', 'Name', 'min-w-0 flex-1 pl-5')}
                            {showSize && header('size', 'Size', 'w-[68px] justify-end')}
                            {showPacked && header('csize', 'Packed', 'w-[68px] justify-end')}
                            {showPacked && header('ratio', 'Ratio', 'w-[46px] justify-end')}
                            {showDate && header('mtime', 'Modified', 'w-[118px] justify-end')}
                        </div>

                        <ContextMenu>
                            <ContextMenuTrigger asChild>
                                <div
                                    ref={(el) => {
                                        listRef.current = el;
                                        sizeRef.current = el;
                                    }}
                                    tabIndex={0}
                                    role="tree"
                                    aria-label="Archive contents"
                                    aria-activedescendant={focusedKey ? `arow-${rowIndex.get(focusedKey)}` : undefined}
                                    onKeyDown={onListKey}
                                    onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                                    className="group/list relative min-h-0 flex-1 overflow-auto outline-none"
                                >
                                    {rows.length === 0 ? (
                                        <div className="animate-fade-in px-4 py-8 text-center text-[12px] text-muted-foreground">
                                            {ui.filter ? `No entries match “${ui.filter}”` : 'This archive is empty'}
                                        </div>
                                    ) : (
                                        <div style={{ height: rows.length * ROW_H }} className="relative">
                                            {visibleRows.map((r, k) => (
                                                <TreeRow
                                                    key={r.node.key}
                                                    id={`arow-${first + k}`}
                                                    row={r}
                                                    top={(first + k) * ROW_H}
                                                    selected={r.node.key === focusedKey}
                                                    expanded={!!ui.filter || ui.expanded.has(r.node.key)}
                                                    filter={ui.filter}
                                                    busy={entering === r.node.key}
                                                    showSize={showSize}
                                                    showPacked={showPacked}
                                                    showDate={showDate}
                                                    onClick={onRowClick}
                                                    onContext={onRowContext}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </ContextMenuTrigger>
                            {selected && (
                                <ContextMenuContent className="min-w-48">
                                    {!selected.dir && isArchiveName(selected.name) && (
                                        <ContextMenuItem className="text-[12px]" onSelect={() => void enter(selected)}>
                                            Open archive
                                        </ContextMenuItem>
                                    )}
                                    {selected.dir && !ui.filter && (
                                        <ContextMenuItem className="text-[12px]" onSelect={() => setExpanded(selected.key, !ui.expanded.has(selected.key))}>
                                            {ui.expanded.has(selected.key) ? 'Collapse' : 'Expand'}
                                        </ContextMenuItem>
                                    )}
                                    <ContextMenuItem className="text-[12px]" disabled={!selected.dir && !!selected.entry?.unsupported} onSelect={() => extract(selected)}>
                                        {selected.dir ? 'Extract folder…' : 'Extract…'}
                                    </ContextMenuItem>
                                    <ContextMenuItem className="text-[12px]" onSelect={() => void extractTree(tree)}>
                                        Extract all…
                                    </ContextMenuItem>
                                    <ContextMenuSeparator />
                                    <ContextMenuItem className="text-[12px]" onSelect={() => copyPath(selected)}>
                                        Copy path inside archive
                                    </ContextMenuItem>
                                    <ContextMenuItem className="text-[12px]" onSelect={() => void copyText(selected.name, 'Name copied')}>
                                        Copy name
                                    </ContextMenuItem>
                                </ContextMenuContent>
                            )}
                        </ContextMenu>
                    </div>
                </ResizablePanel>
                <ResizableHandle className="bg-border/60" />
                <ResizablePanel id="archive-preview" minSize="28%">
                    <div className="h-full min-h-0 bg-editor">
                        <ArchivePreview archive={archive} node={selected} lookup={lookup} onEnter={enter} onExtract={extract} onCopyPath={copyPath} />
                    </div>
                </ResizablePanel>
            </ResizablePanelGroup>

            <StatusLine>
                <span>{archive.label}</span>
                <span>
                    {stats.files.toLocaleString()} {stats.files === 1 ? 'file' : 'files'}
                    {stats.dirs > 0 && `, ${stats.dirs.toLocaleString()} ${stats.dirs === 1 ? 'folder' : 'folders'}`}
                </span>
                <span>
                    {formatBytes(stats.size)} → {formatBytes(archive.byteLength)}
                    {stats.size > 0 && ratioOf(stats.size, archive.byteLength) > 0.005 && ` (${Math.round(ratioOf(stats.size, archive.byteLength) * 100)}% smaller)`}
                </span>
                {archive.warnings.length > 0 && (
                    <span className="truncate text-warning" title={archive.warnings.join('\n')}>
                        {archive.warnings[0]}
                    </span>
                )}
                {archive.comment && (
                    <span className="truncate" title={archive.comment}>
                        {archive.comment}
                    </span>
                )}
                <div className="flex-1" />
                {progress && (
                    <div className="flex animate-fade-in items-center gap-2">
                        <span>
                            Extracting {progress.done.toLocaleString()} / {progress.total.toLocaleString()}
                        </span>
                        <Progress value={progress.total ? (progress.done / progress.total) * 100 : 0} className="h-1 w-28" />
                        <button type="button" className="hover:text-foreground" onClick={() => (cancelExtract.current = true)}>
                            Cancel
                        </button>
                    </div>
                )}
            </StatusLine>
        </div>
    );
}

// ---------------------------------------------------------------- row

function Highlight({ text, query }: { text: string; query: string }) {
    const q = query.trim().toLowerCase();
    if (!q || q.includes('/')) return <>{text}</>;
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return <>{text}</>;
    return (
        <>
            {text.slice(0, i)}
            <span className="qc-match">{text.slice(i, i + q.length)}</span>
            {text.slice(i + q.length)}
        </>
    );
}

const TreeRow = memo(function TreeRow({
    id,
    row,
    top,
    selected,
    expanded,
    filter,
    busy,
    showSize,
    showPacked,
    showDate,
    onClick,
    onContext,
}: {
    id: string;
    row: Row;
    top: number;
    selected: boolean;
    expanded: boolean;
    filter: string;
    busy: boolean;
    showSize: boolean;
    showPacked: boolean;
    showDate: boolean;
    onClick: (node: TreeNode, e: React.MouseEvent) => void;
    onContext: (node: TreeNode) => void;
}) {
    const { node, depth } = row;
    const ratio = ratioOf(node.size, node.csize);
    const locked = node.entry?.encrypted;
    const dimmed = !!node.entry?.unsupported && !node.dir;
    return (
        <div
            id={id}
            role="treeitem"
            aria-selected={selected}
            aria-expanded={node.dir ? expanded : undefined}
            onClick={(e) => onClick(node, e)}
            onContextMenu={() => onContext(node)}
            style={{ top, height: ROW_H }}
            className={cn(
                'absolute inset-x-0 flex cursor-default items-center pr-3 text-[12px] transition-colors duration-150 ease-soft select-none',
                selected ? 'bg-accent/60 text-foreground group-focus/list:bg-accent' : 'hover:bg-accent/40',
            )}
        >
            <div className="flex min-w-0 flex-1 items-center gap-1" style={{ paddingLeft: 6 + depth * 14 }}>
                <span data-chevron className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/80">
                    {node.dir && <ChevronRight className={cn('size-3.5 transition-transform duration-200 ease-smooth', expanded && 'rotate-90')} />}
                </span>
                {node.dir ? (
                    expanded ? (
                        <FolderOpen className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                    ) : (
                        <Folder className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                    )
                ) : (
                    <FileIcon path={node.name} className={cn(dimmed && 'opacity-50')} />
                )}
                <span className={cn('ml-1 truncate', dimmed && 'text-muted-foreground')} title={node.path}>
                    <Highlight text={node.name} query={filter} />
                </span>
                {locked && <span className="ml-1 shrink-0 text-[10px] text-muted-foreground">locked</span>}
                {busy && <span className="ml-1 size-1.5 shrink-0 animate-pulse rounded-full bg-primary" />}
            </div>
            {showSize && <span className="w-[68px] shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{formatBytes(node.size)}</span>}
            {showPacked && <span className="w-[68px] shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{formatBytes(node.csize)}</span>}
            {showPacked && <span className="w-[46px] shrink-0 text-right text-[11px] text-muted-foreground/80 tabular-nums">{node.size > 0 && ratio > 0.005 ? `${Math.round(ratio * 100)}%` : '—'}</span>}
            {showDate && <span className="w-[118px] shrink-0 truncate text-right text-[11px] text-muted-foreground tabular-nums">{shortDate(node.mtime)}</span>}
        </div>
    );
});
