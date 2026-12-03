/**
 * Workspace & explorer state.
 * - Directories load lazily, one level per expand (bug A19 / P2).
 * - Expanded folders and selection live in the store, so watcher refreshes never
 *   collapse the tree (bug B11).
 * - File operations update open tabs and documents (bug B20).
 */
import { create } from 'zustand';
import { api, DirEntry, FsChange } from '../lib/api';
import { basename, dirname, isWithin, join } from '../lib/paths';
import { notify } from './notifications';
import { ask, prompt } from './dialogs';
import { getSetting } from './settings';
import { documentChangedOnDisk, documentDeletedOnDisk, documentPathChanged } from './documents';
import { pathDeleted, pathRenamed } from './editor';

export type EditingState = { kind: 'rename'; path: string } | { kind: 'newFile' | 'newFolder'; parent: string } | null;

interface WorkspaceState {
    root: string | null;
    name: string;
    children: Record<string, DirEntry[]>;
    expanded: Record<string, true>;
    selection: string[];
    focused: string | null;
    editing: EditingState;
    clipboard: { paths: string[]; cut: boolean } | null;
    indexing: boolean;
    nativeSearch: boolean;
}

export const useWorkspace = create<WorkspaceState>(() => ({
    root: null,
    name: '',
    children: {},
    expanded: {},
    selection: [],
    focused: null,
    editing: null,
    clipboard: null,
    indexing: false,
    nativeSearch: false,
}));

let unwatch: (() => void) | null = null;

export async function loadDir(dir: string): Promise<DirEntry[]> {
    try {
        const entries = await api.fs.readDir(dir);
        useWorkspace.setState((s) => ({ children: { ...s.children, [dir]: entries } }));
        return entries;
    } catch (err: any) {
        notify.error(`Could not read ${basename(dir)}`, err?.message);
        useWorkspace.setState((s) => ({ children: { ...s.children, [dir]: [] } }));
        return [];
    }
}

export async function openFolder(path: string, opts?: { expanded?: string[] }): Promise<boolean> {
    try {
        const info = await api.workspace.open(path);
        const expanded: Record<string, true> = {};
        for (const p of opts?.expanded ?? []) if (isWithin(p, info.path)) expanded[p] = true;
        useWorkspace.setState({ root: info.path, name: info.name, children: {}, expanded, selection: [], focused: null, editing: null });
        await loadDir(info.path);
        await Promise.all(Object.keys(expanded).map((d) => loadDir(d)));
        unwatch?.();
        unwatch = api.fs.onChanged((e) => {
            if (e.root === useWorkspace.getState().root) void applyChanges(e.changes);
        });
        useWorkspace.setState({ indexing: true });
        api.search
            .index(info.path)
            .then((r) => useWorkspace.setState({ indexing: false, nativeSearch: r.native }))
            .catch(() => useWorkspace.setState({ indexing: false }));
        return true;
    } catch (err: any) {
        notify.error('Could not open folder', err?.message ?? String(err));
        return false;
    }
}

export async function closeFolder(): Promise<void> {
    unwatch?.();
    unwatch = null;
    await api.workspace.close().catch(() => undefined);
    useWorkspace.setState({ root: null, name: '', children: {}, expanded: {}, selection: [], focused: null, editing: null });
}

/** Reload only the loaded directories affected by a batch of changes. */
async function applyChanges(changes: FsChange[]): Promise<void> {
    const { children } = useWorkspace.getState();
    const dirs = new Set<string>();
    for (const c of changes) {
        const parent = dirname(c.path);
        if (c.type !== 'change' && children[parent]) dirs.add(parent);
        if (c.type === 'change') void documentChangedOnDisk(c.path);
        if (c.type === 'unlink') documentDeletedOnDisk(c.path);
    }
    if (dirs.size) {
        await Promise.all([...dirs].map((d) => loadDir(d)));
        // Drop cache entries of folders that no longer exist.
        useWorkspace.setState((s) => {
            const next = { ...s.children };
            const exp = { ...s.expanded };
            for (const c of changes) {
                if (c.type === 'unlinkDir') {
                    for (const k of Object.keys(next)) if (isWithin(k, c.path)) delete next[k];
                    for (const k of Object.keys(exp)) if (isWithin(k, c.path)) delete exp[k];
                }
            }
            return { children: next, expanded: exp };
        });
    }
}

export async function toggleDir(dir: string, force?: boolean): Promise<void> {
    const s = useWorkspace.getState();
    const open = force ?? !s.expanded[dir];
    const expanded = { ...s.expanded };
    if (open) {
        expanded[dir] = true;
        useWorkspace.setState({ expanded });
        if (!s.children[dir]) await loadDir(dir);
    } else {
        delete expanded[dir];
        useWorkspace.setState({ expanded });
    }
}

export function collapseAll() {
    useWorkspace.setState({ expanded: {} });
}

/** Expand all ancestors of `path` so it becomes visible, then select it. */
export async function revealInExplorer(path: string): Promise<void> {
    const root = useWorkspace.getState().root;
    if (!root || !isWithin(path, root)) return;
    const chain: string[] = [];
    let d = dirname(path);
    while (d && isWithin(d, root) && d !== root) {
        chain.unshift(d);
        const parent = dirname(d);
        if (parent === d) break;
        d = parent;
    }
    for (const dir of chain) await toggleDir(dir, true);
    useWorkspace.setState({ selection: [path], focused: path });
    requestAnimationFrame(() => document.querySelector(`[data-explorer-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: 'nearest' }));
}

export function select(path: string, mode: 'replace' | 'toggle' | 'range' = 'replace', visibleOrder?: string[]) {
    const s = useWorkspace.getState();
    if (mode === 'toggle') {
        const has = s.selection.includes(path);
        useWorkspace.setState({ selection: has ? s.selection.filter((p) => p !== path) : [...s.selection, path], focused: path });
    } else if (mode === 'range' && s.focused && visibleOrder) {
        const a = visibleOrder.indexOf(s.focused);
        const b = visibleOrder.indexOf(path);
        if (a >= 0 && b >= 0) {
            const [from, to] = a < b ? [a, b] : [b, a];
            useWorkspace.setState({ selection: visibleOrder.slice(from, to + 1) });
            return;
        }
        useWorkspace.setState({ selection: [path], focused: path });
    } else {
        useWorkspace.setState({ selection: [path], focused: path });
    }
}

// ---------------- file operations ----------------

function targetDir(path?: string | null): string | null {
    const s = useWorkspace.getState();
    const p = path ?? s.focused ?? s.root;
    if (!p) return null;
    const parent = dirname(p);
    const isDir = p === s.root || !!s.children[p] || !!s.children[parent]?.find((e) => e.path === p && e.isDirectory);
    return isDir ? p : parent;
}

export async function beginCreate(kind: 'newFile' | 'newFolder', at?: string | null) {
    const parent = targetDir(at);
    if (!parent) return;
    const root = useWorkspace.getState().root;
    if (parent !== root) await toggleDir(parent, true);
    useWorkspace.setState({ editing: { kind, parent } });
}

export function beginRename(path?: string) {
    const p = path ?? useWorkspace.getState().focused;
    if (p && p !== useWorkspace.getState().root) useWorkspace.setState({ editing: { kind: 'rename', path: p } });
}

export function cancelEditing() {
    useWorkspace.setState({ editing: null });
}

export async function commitCreate(kind: 'newFile' | 'newFolder', parent: string, name: string): Promise<string | null> {
    useWorkspace.setState({ editing: null });
    if (!name.trim()) return null;
    try {
        const created = kind === 'newFile' ? await api.fs.createFile(parent, name) : await api.fs.createFolder(parent, name);
        await loadDir(parent);
        // Nested names like "src/utils/math.ts" create intermediate folders.
        const createdParent = dirname(created);
        if (createdParent !== parent) {
            let d = createdParent;
            const chain: string[] = [];
            while (d !== parent && isWithin(d, parent)) {
                chain.unshift(d);
                d = dirname(d);
            }
            for (const c of chain) await toggleDir(c, true);
        }
        useWorkspace.setState({ selection: [created], focused: created });
        if (kind === 'newFile') {
            const { openFile } = await import('./editor');
            await openFile(created);
        }
        return created;
    } catch (err: any) {
        notify.error(kind === 'newFile' ? 'Could not create file' : 'Could not create folder', err?.message);
        return null;
    }
}

export async function commitRename(path: string, newName: string): Promise<void> {
    useWorkspace.setState({ editing: null });
    if (!newName.trim() || newName === basename(path)) return;
    try {
        const isFolder = !!useWorkspace.getState().children[path] || !!useWorkspace.getState().children[dirname(path)]?.find((e) => e.path === path)?.isDirectory;
        const dest = await api.fs.rename(path, newName);
        documentPathChanged(path, dest, isFolder);
        pathRenamed(path, dest);
        remapExpanded(path, dest);
        await loadDir(dirname(path));
        useWorkspace.setState({ selection: [dest], focused: dest });
    } catch (err: any) {
        notify.error('Rename failed', err?.message);
    }
}

function remapExpanded(oldPath: string, newPath: string) {
    useWorkspace.setState((s) => {
        const expanded: Record<string, true> = {};
        for (const k of Object.keys(s.expanded)) expanded[isWithin(k, oldPath) ? newPath + k.slice(oldPath.length) : k] = true;
        const children = { ...s.children };
        for (const k of Object.keys(children)) if (isWithin(k, oldPath)) delete children[k];
        return { expanded, children };
    });
}

export async function deletePaths(paths?: string[]): Promise<void> {
    const s = useWorkspace.getState();
    const targets = (paths ?? (s.selection.length ? s.selection : s.focused ? [s.focused] : [])).filter((p) => p !== s.root);
    if (!targets.length) return;
    if (getSetting<boolean>('files.confirmDelete')) {
        const choice = await ask({
            title: targets.length === 1 ? `Delete "${basename(targets[0])}"?` : `Delete ${targets.length} items?`,
            description: 'Items are moved to the system trash and can be restored from there.',
            detail: targets.length > 1 ? targets.map((t) => basename(t)) : undefined,
            actions: [
                { value: 'cancel', label: 'Cancel', variant: 'outline' },
                { value: 'delete', label: 'Move to Trash', variant: 'destructive' },
            ],
            cancelValue: 'cancel',
        });
        if (choice !== 'delete') return;
    }
    for (const p of targets) {
        try {
            await api.fs.delete(p);
            pathDeleted(p);
        } catch (err: any) {
            notify.error(`Could not delete ${basename(p)}`, err?.message);
        }
    }
    await Promise.all([...new Set(targets.map(dirname))].map((d) => loadDir(d)));
    useWorkspace.setState({ selection: [] });
}

export async function movePaths(paths: string[], destDir: string, copy = false): Promise<void> {
    for (const p of paths) {
        if (dirname(p) === destDir && !copy) continue;
        try {
            if (copy) {
                await api.fs.copy(p, destDir);
            } else {
                const isFolder = !!useWorkspace.getState().children[p];
                const dest = await api.fs.move(p, destDir);
                documentPathChanged(p, dest, isFolder);
                pathRenamed(p, dest);
                remapExpanded(p, dest);
            }
        } catch (err: any) {
            notify.error(`Could not ${copy ? 'copy' : 'move'} ${basename(p)}`, err?.message);
        }
    }
    const dirs = new Set([destDir, ...paths.map(dirname)]);
    await Promise.all([...dirs].map((d) => loadDir(d)));
}

export function copyToClipboard(cut: boolean) {
    const s = useWorkspace.getState();
    const paths = s.selection.length ? s.selection : s.focused ? [s.focused] : [];
    if (paths.length) useWorkspace.setState({ clipboard: { paths, cut } });
}

export async function pasteFromClipboard(at?: string) {
    const s = useWorkspace.getState();
    const dir = targetDir(at);
    if (!s.clipboard || !dir) return;
    await movePaths(s.clipboard.paths, dir, !s.clipboard.cut);
    if (s.clipboard.cut) useWorkspace.setState({ clipboard: null });
}

export async function newFileWithPrompt() {
    const root = useWorkspace.getState().root;
    if (!root) return;
    const name = await prompt({ title: 'New file', placeholder: 'path/to/file.ts', okLabel: 'Create' });
    if (name) await commitCreate('newFile', targetDir() ?? root, name);
}

export function relativeToRoot(path: string): string {
    const root = useWorkspace.getState().root;
    if (!root || !isWithin(path, root)) return path;
    return path.slice(root.length + 1);
}

export function joinRoot(...parts: string[]): string | null {
    const root = useWorkspace.getState().root;
    return root ? join(root, ...parts) : null;
}
