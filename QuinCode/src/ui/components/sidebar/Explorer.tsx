/**
 * File explorer: lazy tree, keyboard navigation, multi-select, inline create/rename,
 * drag & drop move/copy, context menu, files.exclude.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, FilePlus2, FolderPlus, RefreshCw, ChevronsDownUp, FolderOpen, Folder } from 'lucide-react';
import {
    ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from '@/ui/components/ui/context-menu';
import { Button } from '@/ui/components/ui/button';
import { FileIcon } from '@/ui/components/FileIcon';
import {
    beginCreate, beginRename, cancelEditing, collapseAll, commitCreate, commitRename, copyToClipboard, deletePaths, loadDir,
    movePaths, pasteFromClipboard, relativeToRoot, select, toggleDir, useWorkspace,
} from '@/ui/store/workspace';
import { openFile, splitEditor } from '@/ui/store/editor';
import { useActiveTab } from '@/ui/store/editor';
import { DirEntry, api } from '@/ui/lib/api';
import { dirname, isWithin } from '@/ui/lib/paths';
import { matchesAny } from '@/ui/lib/glob';
import { useSetting } from '@/ui/store/settings';
import { executeCommand } from '@/ui/commands/registry';
import { focusSearch } from '@/ui/store/ui';
import { isMac } from '@/ui/lib/platform';
import { PATHS_MIME } from '@/ui/components/editor/TabStrip';
import { cn } from '@/ui/lib/utils';
import { pickAndOpenFolder } from '@/ui/commands/builtin';

interface Row {
    entry: DirEntry;
    depth: number;
}

type EditRow = { kind: 'edit'; depth: number; parent: string; mode: 'newFile' | 'newFolder' };

function sortEntries(a: DirEntry, b: DirEntry) {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

function InlineInput({ initial, depth, isFolder, onCommit, onCancel }: { initial: string; depth: number; isFolder: boolean; onCommit(v: string): void; onCancel(): void }) {
    const ref = useRef<HTMLInputElement>(null);
    const done = useRef(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        const el = ref.current!;
        el.focus();
        const dot = initial.lastIndexOf('.');
        el.setSelectionRange(0, !isFolder && dot > 0 ? dot : initial.length);
    }, []);
    const validate = (v: string) => {
        if (/[<>:"|?*\x00-\x1f]/.test(v)) return 'Name contains invalid characters';
        if (/^\s|\s$/.test(v)) return 'Leading or trailing whitespace';
        return null;
    };
    const finish = (commit: boolean) => {
        if (done.current) return;
        const v = ref.current!.value;
        if (commit && v && validate(v)) return;
        done.current = true;
        commit && v ? onCommit(v) : onCancel();
    };
    return (
        <div className="relative flex h-[var(--row-h)] items-center gap-1.5 pr-2" style={{ paddingLeft: 8 + depth * 12 + 16 }}>
            {isFolder ? <Folder className="size-4 shrink-0 text-muted-foreground" /> : <FileIcon path={initial || 'file'} />}
            <input
                ref={ref}
                defaultValue={initial}
                spellCheck={false}
                className={cn('h-[calc(var(--row-h)-2px)] min-w-0 flex-1 rounded-sm border bg-background px-1 text-[13px] outline-none', error ? 'border-destructive' : 'border-ring')}
                onChange={(e) => setError(validate(e.target.value))}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') finish(true);
                    if (e.key === 'Escape') finish(false);
                }}
                onBlur={() => finish(true)}
            />
            {error && <div className="absolute left-6 right-2 top-full z-20 rounded-b border border-destructive bg-popover px-2 py-1 text-xs text-destructive">{error}</div>}
        </div>
    );
}

const TreeRow = memo(function TreeRow({ row, selected, focused, expanded, cut, active, order, editingRename }: {
    row: Row; selected: boolean; focused: boolean; expanded: boolean; cut: boolean; active: boolean; order: string[]; editingRename: boolean;
}) {
    const { entry, depth } = row;
    const [dropOver, setDropOver] = useState(false);
    if (editingRename) {
        return <InlineInput initial={entry.name} depth={depth} isFolder={entry.isDirectory} onCommit={(v) => void commitRename(entry.path, v)} onCancel={cancelEditing} />;
    }
    return (
        <div
            data-explorer-path={entry.path}
            role="treeitem"
            aria-selected={selected}
            aria-expanded={entry.isDirectory ? expanded : undefined}
            draggable
            onDragStart={(e) => {
                const sel = useWorkspace.getState().selection;
                const paths = sel.includes(entry.path) ? sel : [entry.path];
                e.dataTransfer.setData(PATHS_MIME, JSON.stringify(paths));
                e.dataTransfer.setData('text/plain', paths.join('\n'));
                e.dataTransfer.effectAllowed = 'copyMove';
            }}
            onDragOver={(e) => {
                if (!entry.isDirectory || !e.dataTransfer.types.includes(PATHS_MIME)) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = e.altKey || e.ctrlKey ? 'copy' : 'move';
                setDropOver(true);
            }}
            onDragLeave={() => setDropOver(false)}
            onDrop={(e) => {
                setDropOver(false);
                const data = e.dataTransfer.getData(PATHS_MIME);
                if (!entry.isDirectory || !data) return;
                e.preventDefault();
                e.stopPropagation();
                const paths = (JSON.parse(data) as string[]).filter((p) => !isWithin(entry.path, p));
                void movePaths(paths, entry.path, e.altKey || e.ctrlKey);
            }}
            onClick={(e) => {
                const multi = isMac() ? e.metaKey : e.ctrlKey;
                if (e.shiftKey) return select(entry.path, 'range', order);
                if (multi) return select(entry.path, 'toggle');
                select(entry.path);
                if (entry.isDirectory) void toggleDir(entry.path);
                else void openFile(entry.path, { preview: true });
            }}
            onDoubleClick={() => !entry.isDirectory && void openFile(entry.path, { preview: false })}
            onContextMenu={() => !selected && select(entry.path)}
            className={cn(
                'group/row relative flex h-[var(--row-h)] cursor-default items-center gap-1.5 pr-2 text-[13px] text-sidebar-foreground',
                selected ? 'bg-accent text-foreground' : 'hover:bg-accent/50',
                focused && 'outline outline-1 -outline-offset-1 outline-primary/60',
                dropOver && 'bg-accent ring-1 ring-inset ring-border',
                cut && 'opacity-50',
                active && !selected && 'text-foreground',
            )}
            style={{ paddingLeft: 8 + depth * 12 }}
        >
            {/* indent guides */}
            {Array.from({ length: depth }).map((_, i) => (
                <span key={i} className="absolute inset-y-0 w-px bg-border/0 group-hover/tree:bg-border/70" style={{ left: 15 + i * 12 }} />
            ))}
            {entry.isDirectory ? (
                <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')} />
            ) : (
                <span className="w-4 shrink-0" />
            )}
            {entry.isDirectory ? (
                expanded ? <FolderOpen className="size-4 shrink-0 text-muted-foreground" /> : <Folder className="size-4 shrink-0 text-muted-foreground" />
            ) : (
                <FileIcon path={entry.path} />
            )}
            <span className="truncate">{entry.name}</span>
            {entry.isSymlink && <span className="text-[10px] text-muted-foreground">↗</span>}
        </div>
    );
});

function ExplorerContextMenu({ children }: { children: React.ReactNode }) {
    const sel = useWorkspace((s) => s.selection);
    const focusedPath = useWorkspace((s) => s.focused);
    const root = useWorkspace((s) => s.root);
    const clipboard = useWorkspace((s) => s.clipboard);
    const children_ = useWorkspace((s) => s.children);
    const target = focusedPath ?? root;
    const isDir = !!target && (target === root || !!children_[dirname(target)]?.find((e) => e.path === target)?.isDirectory);
    const mod = isMac() ? '⌘' : 'Ctrl+';
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
            <ContextMenuContent className="w-64">
                <ContextMenuItem onSelect={() => void beginCreate('newFile', target)}>New File…</ContextMenuItem>
                <ContextMenuItem onSelect={() => void beginCreate('newFolder', target)}>New Folder…</ContextMenuItem>
                {target && !isDir && (
                    <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => void openFile(target)}>Open</ContextMenuItem>
                        <ContextMenuItem onSelect={async () => { await openFile(target); await splitEditor(); }}>Open to the Side</ContextMenuItem>
                    </>
                )}
                {target && isDir && (
                    <ContextMenuItem onSelect={() => focusSearch()}>Find in Folder…</ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem disabled={!target || target === root} onSelect={() => copyToClipboard(true)}>Cut<ContextMenuShortcut>{mod}X</ContextMenuShortcut></ContextMenuItem>
                <ContextMenuItem disabled={!target || target === root} onSelect={() => copyToClipboard(false)}>Copy<ContextMenuShortcut>{mod}C</ContextMenuShortcut></ContextMenuItem>
                <ContextMenuItem disabled={!clipboard} onSelect={() => void pasteFromClipboard(target ?? undefined)}>Paste<ContextMenuShortcut>{mod}V</ContextMenuShortcut></ContextMenuItem>
                <ContextMenuSeparator />
                {target && (
                    <>
                        <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(target)}>Copy Path</ContextMenuItem>
                        <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(relativeToRoot(target))}>Copy Relative Path</ContextMenuItem>
                        <ContextMenuItem onSelect={() => void api.shell.reveal(target)}>Reveal in File Manager</ContextMenuItem>
                        {isDir && <ContextMenuItem onSelect={() => void executeCommand('terminal.new')}>Open in Terminal</ContextMenuItem>}
                        <ContextMenuSeparator />
                    </>
                )}
                <ContextMenuItem disabled={!target || target === root} onSelect={() => beginRename(target ?? undefined)}>Rename…<ContextMenuShortcut>{isMac() ? '↵' : 'F2'}</ContextMenuShortcut></ContextMenuItem>
                <ContextMenuItem disabled={!target || target === root} variant="destructive" onSelect={() => void deletePaths()}>
                    Delete{sel.length > 1 ? ` ${sel.length} items` : ''}<ContextMenuShortcut>{isMac() ? '⌘⌫' : 'Del'}</ContextMenuShortcut>
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    );
}

export function Explorer() {
    const root = useWorkspace((s) => s.root);
    const name = useWorkspace((s) => s.name);
    const childrenMap = useWorkspace((s) => s.children);
    const expanded = useWorkspace((s) => s.expanded);
    const selection = useWorkspace((s) => s.selection);
    const focusedPath = useWorkspace((s) => s.focused);
    const editing = useWorkspace((s) => s.editing);
    const clipboard = useWorkspace((s) => s.clipboard);
    const exclude = useSetting<string[]>('files.exclude');
    const activeTab = useActiveTab();
    const [rootDrop, setRootDrop] = useState(false);
    const treeRef = useRef<HTMLDivElement>(null);
    const [view, setView] = useState({ top: 0, height: 800, rowH: 24 });

    // Flatten visible rows.
    const rows = useMemo(() => {
        const out: (Row | EditRow)[] = [];
        if (!root) return out;
        const walk = (dir: string, depth: number) => {
            if (editing && editing.kind !== 'rename' && editing.parent === dir) out.push({ kind: 'edit', depth, parent: dir, mode: editing.kind });
            const entries = (childrenMap[dir] ?? []).filter((e) => !exclude?.length || !matchesAny(relativeToRoot(e.path), exclude)).sort(sortEntries);
            for (const e of entries) {
                out.push({ entry: e, depth });
                if (e.isDirectory && expanded[e.path]) walk(e.path, depth + 1);
            }
        };
        walk(root, 0);
        return out;
    }, [root, childrenMap, expanded, editing, exclude]);

    const order = useMemo(() => rows.filter((r): r is Row => 'entry' in r).map((r) => r.entry.path), [rows]);

    // ---- Windowed rendering: only rows on screen (+ overscan) are in the DOM, so huge
    // folders (node_modules, asset dumps) stay smooth. Small trees render fully.
    useEffect(() => {
        const el = treeRef.current;
        if (!el) return;
        const measure = () => {
            const rowH = parseFloat(getComputedStyle(el).getPropertyValue('--row-h')) || 24;
            setView((v) => (v.top === el.scrollTop && v.height === el.clientHeight && v.rowH === rowH ? v : { top: el.scrollTop, height: el.clientHeight, rowH }));
        };
        let raf = 0;
        const onScroll = () => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(measure);
        };
        measure();
        el.addEventListener('scroll', onScroll, { passive: true });
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => {
            cancelAnimationFrame(raf);
            el.removeEventListener('scroll', onScroll);
            ro.disconnect();
        };
    }, [root]);

    const win = useMemo(() => {
        const n = rows.length;
        if (n <= 300) return { start: 0, end: n, top: 0, bottom: 0 };
        const overscan = 30;
        const start = Math.max(0, Math.floor(view.top / view.rowH) - overscan);
        const end = Math.min(n, Math.ceil((view.top + view.height) / view.rowH) + overscan);
        return { start, end, top: start * view.rowH, bottom: (n - end) * view.rowH };
    }, [rows.length, view]);

    // Keep a row on screen without needing its DOM node (it may not be rendered).
    const rowsRef = useRef(rows);
    rowsRef.current = rows;
    const ensureVisible = (path: string): boolean => {
        const el = treeRef.current;
        if (!el) return false;
        const i = rowsRef.current.findIndex((r) => 'entry' in r && r.entry.path === path);
        if (i < 0) return false;
        const rowH = parseFloat(getComputedStyle(el).getPropertyValue('--row-h')) || 24;
        const y = i * rowH;
        if (y < el.scrollTop) el.scrollTop = y;
        else if (y + rowH > el.scrollTop + el.clientHeight) el.scrollTop = y + rowH - el.clientHeight;
        return true;
    };
    // Reveal-in-explorer and keyboard focus both land here. A reveal may arrive before the
    // parent folders have loaded, so keep it pending until the row exists (never re-scroll later).
    const pendingReveal = useRef<string | null>(null);
    useEffect(() => {
        pendingReveal.current = focusedPath;
    }, [focusedPath]);
    useEffect(() => {
        const p = pendingReveal.current;
        if (!p) return;
        const raf = requestAnimationFrame(() => {
            if (ensureVisible(p)) pendingReveal.current = null;
        });
        return () => cancelAnimationFrame(raf);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedPath, rows]);
    const selSet = useMemo(() => new Set(selection), [selection]);
    const cutSet = useMemo(() => new Set(clipboard?.cut ? clipboard.paths : []), [clipboard]);

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (editing) return;
        const s = useWorkspace.getState();
        const idx = s.focused ? order.indexOf(s.focused) : -1;
        const entryAt = (p: string) => (rows.find((r) => 'entry' in r && r.entry.path === p) as Row | undefined)?.entry;
        const mod = isMac() ? e.metaKey : e.ctrlKey;
        const move = (to: number) => {
            const p = order[Math.max(0, Math.min(order.length - 1, to))];
            if (!p) return;
            select(p, e.shiftKey ? 'range' : 'replace', order);
            if (!e.shiftKey) useWorkspace.setState({ focused: p });
            ensureVisible(p);
        };
        switch (e.key) {
            case 'ArrowDown': e.preventDefault(); move(idx + 1); break;
            case 'ArrowUp': e.preventDefault(); move(idx - 1); break;
            case 'Home': e.preventDefault(); move(0); break;
            case 'End': e.preventDefault(); move(order.length - 1); break;
            case 'ArrowRight': {
                const en = s.focused ? entryAt(s.focused) : undefined;
                if (en?.isDirectory) { e.preventDefault(); if (!expanded[en.path]) void toggleDir(en.path, true); else move(idx + 1); }
                break;
            }
            case 'ArrowLeft': {
                const en = s.focused ? entryAt(s.focused) : undefined;
                if (!en) break;
                e.preventDefault();
                if (en.isDirectory && expanded[en.path]) void toggleDir(en.path, false);
                else if (dirname(en.path) !== root) move(order.indexOf(dirname(en.path)));
                break;
            }
            case 'Enter': {
                const en = s.focused ? entryAt(s.focused) : undefined;
                if (!en) break;
                e.preventDefault();
                if (isMac()) beginRename(en.path);
                else if (en.isDirectory) void toggleDir(en.path);
                else void openFile(en.path);
                break;
            }
            case ' ': {
                const en = s.focused ? entryAt(s.focused) : undefined;
                if (en && !en.isDirectory) { e.preventDefault(); void openFile(en.path, { preview: true }); }
                break;
            }
            case 'F2': e.preventDefault(); beginRename(); break;
            case 'Delete': e.preventDefault(); void deletePaths(); break;
            case 'Backspace': if (mod) { e.preventDefault(); void deletePaths(); } break;
            case 'Escape': useWorkspace.setState({ selection: [], clipboard: null }); break;
            default:
                if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); copyToClipboard(false); }
                else if (mod && e.key.toLowerCase() === 'x') { e.preventDefault(); copyToClipboard(true); }
                else if (mod && e.key.toLowerCase() === 'v') { e.preventDefault(); void pasteFromClipboard(); }
                else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); useWorkspace.setState({ selection: order }); }
        }
    };

    if (!root) {
        return (
            <div className="flex flex-col gap-3 p-4 text-[13px] text-muted-foreground">
                <p>You have not yet opened a folder.</p>
                <Button size="sm" onClick={() => void pickAndOpenFolder()}><FolderOpen className="size-4" />Open Folder</Button>
                <Button size="sm" variant="secondary" onClick={() => void executeCommand('file.open')}>Open File…</Button>
                <p className="text-xs">You can also drag a folder onto the window.</p>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="group/header flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" title={root}>{name}</span>
                <div className="flex items-center opacity-70 transition-opacity group-hover/header:opacity-100">
                    {[
                        { icon: FilePlus2, label: 'New File', run: () => beginCreate('newFile') },
                        { icon: FolderPlus, label: 'New Folder', run: () => beginCreate('newFolder') },
                        { icon: RefreshCw, label: 'Refresh', run: async () => { const st = useWorkspace.getState(); await Promise.all([st.root!, ...Object.keys(st.expanded)].map((d) => loadDir(d))); } },
                        { icon: ChevronsDownUp, label: 'Collapse All', run: collapseAll },
                    ].map(({ icon: Icon, label, run }) => (
                        <button key={label} title={label} aria-label={label} onClick={() => void run()} className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground">
                            <Icon className="size-3.5" />
                        </button>
                    ))}
                </div>
            </div>
            <ExplorerContextMenu>
                <div
                    ref={treeRef}
                    role="tree"
                    tabIndex={0}
                    aria-label="Files"
                    onKeyDown={onKeyDown}
                    className={cn('group/tree min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-8 outline-none', rootDrop && 'bg-accent/40')}
                    onContextMenu={(e) => {
                        if (e.target === e.currentTarget) useWorkspace.setState({ focused: root, selection: [] });
                    }}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) useWorkspace.setState({ selection: [], focused: null });
                    }}
                    onDragOver={(e) => {
                        if (!e.dataTransfer.types.includes(PATHS_MIME)) return;
                        e.preventDefault();
                        setRootDrop(true);
                    }}
                    onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setRootDrop(false)}
                    onDrop={(e) => {
                        setRootDrop(false);
                        const data = e.dataTransfer.getData(PATHS_MIME);
                        if (!data) return;
                        e.preventDefault();
                        void movePaths(JSON.parse(data), root, e.altKey || e.ctrlKey);
                    }}
                >
                    {win.top > 0 && <div style={{ height: win.top }} aria-hidden />}
                    {rows.slice(win.start, win.end).map((r) =>
                        'entry' in r ? (
                            <TreeRow
                                key={r.entry.path}
                                row={r}
                                order={order}
                                selected={selSet.has(r.entry.path)}
                                focused={focusedPath === r.entry.path}
                                expanded={!!expanded[r.entry.path]}
                                cut={cutSet.has(r.entry.path)}
                                active={activeTab?.path === r.entry.path}
                                editingRename={editing?.kind === 'rename' && editing.path === r.entry.path}
                            />
                        ) : (
                            <InlineInput
                                key={`edit-${r.parent}`}
                                initial=""
                                depth={r.depth}
                                isFolder={r.mode === 'newFolder'}
                                onCommit={(v) => void commitCreate(r.mode, r.parent, v)}
                                onCancel={cancelEditing}
                            />
                        ),
                    )}
                    {win.bottom > 0 && <div style={{ height: win.bottom }} aria-hidden />}
                </div>
            </ExplorerContextMenu>
        </div>
    );
}

