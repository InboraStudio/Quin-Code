/**
 * Editor groups & tabs.
 * Tabs reference documents by key; text documents are shared across groups.
 * Non-text tabs (images, models, …) are never "saved" — Ctrl+S on them is a no-op (bug B2).
 */
import { create } from 'zustand';
import { basename, isWithin, rebase } from '../lib/paths';
import { isTextKind, viewerKind, ViewerKind } from '../lib/file-types';
import { acquireDocument, createUntitled, docKey, isDirty, onDocumentRekeyed, releaseDocument, saveDocument, untitledName, autoSaveOnFocusChange } from './documents';
import { askUnsaved } from './dialogs';
import { getSetting } from './settings';
import { notify } from './notifications';
import { api } from '../lib/api';

export type TabKind = ViewerKind | 'settings' | 'welcome' | 'keybindings';

export interface Tab {
    id: string;
    /** Document key for text kinds, file path for viewers, special id otherwise. */
    key: string;
    path: string | null;
    kind: TabKind;
    title: string;
    preview: boolean;
    pinned: boolean;
    /** Markdown/shader/svg tabs can toggle between source and preview. */
    mode?: 'source' | 'preview' | 'split';
}

export interface EditorGroup {
    id: string;
    tabs: Tab[];
    activeTabId: string | null;
    /** Most-recently-used tab ids for Ctrl+Tab and close fallback. */
    mru: string[];
}

export interface RevealRequest {
    tabId: string;
    line: number;
    column?: number;
    endColumn?: number;
    nonce: number;
}

interface EditorState {
    groups: EditorGroup[];
    activeGroupId: string;
    reveal: RevealRequest | null;
}

let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;
const makeGroup = (): EditorGroup => ({ id: newId('g'), tabs: [], activeTabId: null, mru: [] });

const initialGroup = makeGroup();
export const useEditor = create<EditorState>(() => ({ groups: [initialGroup], activeGroupId: initialGroup.id, reveal: null }));

// ---------------- selectors ----------------

export function getGroup(id: string): EditorGroup | undefined {
    return useEditor.getState().groups.find((g) => g.id === id);
}

export function activeGroup(): EditorGroup {
    const s = useEditor.getState();
    return s.groups.find((g) => g.id === s.activeGroupId) ?? s.groups[0];
}

export function activeTab(): Tab | null {
    const g = activeGroup();
    return g.tabs.find((t) => t.id === g.activeTabId) ?? null;
}

export function useActiveTab(): Tab | null {
    return useEditor((s) => {
        const g = s.groups.find((x) => x.id === s.activeGroupId) ?? s.groups[0];
        return g.tabs.find((t) => t.id === g.activeTabId) ?? null;
    });
}

function patchGroup(id: string, fn: (g: EditorGroup) => EditorGroup) {
    useEditor.setState((s) => ({ groups: s.groups.map((g) => (g.id === id ? fn(g) : g)) }));
}

function touchMru(g: EditorGroup, tabId: string): string[] {
    return [tabId, ...g.mru.filter((id) => id !== tabId)];
}

// ---------------- open ----------------

export interface OpenOptions {
    groupId?: string;
    preview?: boolean;
    pinned?: boolean;
    line?: number;
    column?: number;
    endColumn?: number;
    background?: boolean;
    /** Force open text even if large/binary. */
    force?: boolean;
    mode?: Tab['mode'];
}

function insertTab(g: EditorGroup, tab: Tab, replacePreview: boolean): EditorGroup {
    let tabs = [...g.tabs];
    const previewIdx = replacePreview ? tabs.findIndex((t) => t.preview && !isDirtyTab(t)) : -1;
    if (previewIdx >= 0) {
        const old = tabs[previewIdx];
        tabs.splice(previewIdx, 1, tab);
        disposeTabResources(old);
        return { ...g, tabs, mru: g.mru.filter((id) => id !== old.id) };
    }
    const activeIdx = tabs.findIndex((t) => t.id === g.activeTabId);
    const atEnd = !getSetting<boolean>('workbench.openTabsNextToActive') || activeIdx < 0;
    const pinnedCount = tabs.filter((t) => t.pinned).length;
    const index = atEnd ? tabs.length : Math.max(activeIdx + 1, pinnedCount);
    tabs.splice(index, 0, tab);
    return { ...g, tabs };
}

function isDirtyTab(t: Tab): boolean {
    return isTextKind(t.kind as ViewerKind) && isDirty(t.key);
}

function disposeTabResources(tab: Tab) {
    if (isTextKind(tab.kind as ViewerKind)) releaseDocument(tab.key);
}

const pendingOpens = new Map<string, Promise<Tab | null>>();

/** Opens (or focuses) a file. Concurrent opens of the same file in a group share one promise. */
export function openFile(path: string, opts: OpenOptions = {}): Promise<Tab | null> {
    const groupId = opts.groupId ?? useEditor.getState().activeGroupId;
    const k = `${groupId}\u0000${path}`;
    const pending = pendingOpens.get(k);
    if (pending) {
        // A click followed by a double-click: apply the stronger options once the first open lands.
        return pending.then((tab) => (tab ? openFileNow(path, { ...opts, groupId }) : null));
    }
    const p = openFileNow(path, { ...opts, groupId }).finally(() => pendingOpens.delete(k));
    pendingOpens.set(k, p);
    return p;
}

/** `.obj` is both Wavefront text and COFF object code: look at the bytes to tell them apart. */
async function sniffKind(path: string, kind: ViewerKind): Promise<ViewerKind> {
    if (kind !== 'model' || !/\.obj$/i.test(path)) return kind;
    try {
        const head = await api.fs.readBinary(path, { limit: 512, head: true });
        if (head.includes(0)) return 'binary';
    } catch {
        /* let the model viewer report the error */
    }
    return kind;
}

async function openFileNow(path: string, opts: OpenOptions = {}): Promise<Tab | null> {
    const state = useEditor.getState();
    const groupId = opts.groupId ?? state.activeGroupId;
    const group = getGroup(groupId) ?? activeGroup();
    const kind = await sniffKind(path, viewerKind(path));
    const key = isTextKind(kind) ? docKey(path) : path;

    // Already open in this group → activate (and make permanent if requested).
    const existing = group.tabs.find((t) => t.key === key);
    if (existing) {
        patchGroup(group.id, (g) => ({
            ...g,
            activeTabId: opts.background ? g.activeTabId : existing.id,
            mru: opts.background ? g.mru : touchMru(g, existing.id),
            tabs: g.tabs.map((t) => (t.id === existing.id && opts.preview === false ? { ...t, preview: false } : t)),
        }));
        if (!opts.background) useEditor.setState({ activeGroupId: group.id });
        if (opts.line) revealIn(existing.id, opts.line, opts.column, opts.endColumn);
        return existing;
    }

    if (isTextKind(kind)) {
        try {
            await acquireDocument(path, { force: opts.force });
        } catch (err: any) {
            if (err?.reason === 'binary') {
                return openViewerTab(group.id, path, 'binary', opts);
            }
            if (err?.reason === 'too-large') {
                notify.warning(`${basename(path)} is large`, err.message, { label: 'Open anyway', onClick: () => void openFile(path, { ...opts, force: true }) });
                return null;
            }
            notify.error(`Could not open ${basename(path)}`, err?.message ?? String(err));
            return null;
        }
    }
    return openViewerTab(group.id, path, kind, opts, key);
}

function openViewerTab(groupId: string, path: string, kind: TabKind, opts: OpenOptions, key = path): Tab {
    const preview = opts.preview ?? false;
    const usePreview = preview && getSetting<boolean>('workbench.previewTabs');
    const defaultMode: Tab['mode'] = kind === 'markdown' ? 'preview' : kind === 'shader' ? 'split' : kind === 'svg' ? 'preview' : undefined;
    const tab: Tab = { id: newId('t'), key, path, kind, title: basename(path), preview: usePreview, pinned: !!opts.pinned, mode: opts.mode ?? defaultMode };
    patchGroup(groupId, (g) => {
        const next = insertTab(g, tab, usePreview);
        return opts.background ? next : { ...next, activeTabId: tab.id, mru: touchMru(next, tab.id) };
    });
    if (!opts.background) useEditor.setState({ activeGroupId: groupId });
    if (opts.line) revealIn(tab.id, opts.line, opts.column, opts.endColumn);
    if (path) void api.recents.add(path, 'file').catch(() => undefined);
    return tab;
}

export function openUntitled(content = '', language = 'plaintext'): Tab {
    const doc = createUntitled(content, language);
    const g = activeGroup();
    const tab: Tab = { id: newId('t'), key: doc.key, path: null, kind: 'text', title: untitledName(doc.key), preview: false, pinned: false };
    patchGroup(g.id, (grp) => {
        const next = insertTab(grp, tab, false);
        return { ...next, activeTabId: tab.id, mru: touchMru(next, tab.id) };
    });
    return tab;
}

/** Singleton tabs (settings, keybindings, welcome). */
export function openSpecial(kind: 'settings' | 'welcome' | 'keybindings', title: string, opts: { background?: boolean } = {}): void {
    const s = useEditor.getState();
    for (const g of s.groups) {
        const t = g.tabs.find((x) => x.kind === kind);
        if (t) {
            if (!opts.background) setActiveTab(g.id, t.id);
            return;
        }
    }
    const g = activeGroup();
    const tab: Tab = { id: newId('t'), key: `special:${kind}`, path: null, kind, title, preview: false, pinned: false };
    patchGroup(g.id, (grp) => {
        const next = insertTab(grp, tab, false);
        if (opts.background && next.activeTabId) return next;
        return { ...next, activeTabId: tab.id, mru: touchMru(next, tab.id) };
    });
}

export function revealIn(tabId: string, line: number, column?: number, endColumn?: number) {
    useEditor.setState({ reveal: { tabId, line, column, endColumn, nonce: Date.now() + Math.random() } });
}

// ---------------- activation ----------------

export function setActiveTab(groupId: string, tabId: string) {
    const prev = activeTab();
    patchGroup(groupId, (g) => ({ ...g, activeTabId: tabId, mru: touchMru(g, tabId) }));
    useEditor.setState({ activeGroupId: groupId });
    if (prev && prev.id !== tabId) autoSaveOnFocusChange();
}

export function setActiveGroup(groupId: string) {
    if (useEditor.getState().activeGroupId !== groupId) useEditor.setState({ activeGroupId: groupId });
}

export function keepOpen(groupId: string, tabId: string) {
    patchGroup(groupId, (g) => ({ ...g, tabs: g.tabs.map((t) => (t.id === tabId ? { ...t, preview: false } : t)) }));
}

/** Any edit promotes a preview tab to a permanent one. */
export function promotePreviewForKey(key: string) {
    useEditor.setState((s) => ({
        groups: s.groups.map((g) => (g.tabs.some((t) => t.key === key && t.preview) ? { ...g, tabs: g.tabs.map((t) => (t.key === key ? { ...t, preview: false } : t)) } : g)),
    }));
}

export function setTabMode(groupId: string, tabId: string, mode: Tab['mode']) {
    patchGroup(groupId, (g) => ({ ...g, tabs: g.tabs.map((t) => (t.id === tabId ? { ...t, mode } : t)) }));
}

export function cycleTab(delta: 1 | -1, byMru = false) {
    const g = activeGroup();
    if (g.tabs.length < 2) return;
    if (byMru) {
        const target = g.mru[1] ?? g.tabs[0].id;
        setActiveTab(g.id, target);
        return;
    }
    const idx = g.tabs.findIndex((t) => t.id === g.activeTabId);
    const next = g.tabs[(idx + delta + g.tabs.length) % g.tabs.length];
    setActiveTab(g.id, next.id);
}

export function activateTabIndex(index: number) {
    const g = activeGroup();
    const tab = index === 9 ? g.tabs[g.tabs.length - 1] : g.tabs[index - 1];
    if (tab) setActiveTab(g.id, tab.id);
}

export function togglePin(groupId: string, tabId: string) {
    patchGroup(groupId, (g) => {
        const tab = g.tabs.find((t) => t.id === tabId);
        if (!tab) return g;
        const rest = g.tabs.filter((t) => t.id !== tabId);
        const updated = { ...tab, pinned: !tab.pinned, preview: false };
        const pinnedCount = rest.filter((t) => t.pinned).length;
        rest.splice(updated.pinned ? pinnedCount : pinnedCount, 0, updated);
        return { ...g, tabs: rest };
    });
}

// ---------------- closing ----------------

/** Ask about unsaved docs that would be dropped by closing `tabs`. Returns false if cancelled. */
async function confirmClose(tabs: Tab[]): Promise<boolean> {
    const s = useEditor.getState();
    const closingIds = new Set(tabs.map((t) => t.id));
    const keys = new Set<string>();
    for (const t of tabs) {
        if (!isDirtyTab(t)) continue;
        // Still visible in another tab that stays open? Then nothing is lost.
        const elsewhere = s.groups.some((g) => g.tabs.some((x) => x.key === t.key && !closingIds.has(x.id)));
        if (!elsewhere) keys.add(t.key);
    }
    if (keys.size === 0) return true;
    const names = [...keys].map((k) => tabs.find((t) => t.key === k)!.title);
    const choice = await askUnsaved(names);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
        for (const k of keys) {
            const ok = await saveDocument(k);
            if (!ok) return false;
        }
    }
    return true;
}

const closedStack: { path: string; groupId: string; mode?: Tab['mode'] }[] = [];

export async function reopenClosedTab(): Promise<void> {
    while (closedStack.length) {
        const last = closedStack.pop()!;
        const stat = await api.fs.stat(last.path).catch(() => null);
        if (!stat?.exists) continue;
        await openFile(last.path, { groupId: getGroup(last.groupId) ? last.groupId : undefined, mode: last.mode });
        return;
    }
}

function removeTabs(groupId: string, ids: Set<string>) {
    const g = getGroup(groupId);
    if (!g) return;
    const removed = g.tabs.filter((t) => ids.has(t.id));
    for (const t of removed) if (t.path) closedStack.push({ path: t.path, groupId, mode: t.mode });
    if (closedStack.length > 30) closedStack.splice(0, closedStack.length - 30);
    const tabs = g.tabs.filter((t) => !ids.has(t.id));
    const mru = g.mru.filter((id) => !ids.has(id));
    const activeTabId = g.activeTabId && !ids.has(g.activeTabId) ? g.activeTabId : mru.find((id) => tabs.some((t) => t.id === id)) ?? tabs[tabs.length - 1]?.id ?? null;
    patchGroup(groupId, () => ({ ...g, tabs, mru, activeTabId }));
    removed.forEach(disposeTabResources);
    // Empty secondary groups collapse automatically.
    const s = useEditor.getState();
    if (tabs.length === 0 && s.groups.length > 1) {
        const idx = s.groups.findIndex((x) => x.id === groupId);
        const groups = s.groups.filter((x) => x.id !== groupId);
        useEditor.setState({ groups, activeGroupId: s.activeGroupId === groupId ? groups[Math.max(0, idx - 1)].id : s.activeGroupId });
    }
}

export async function closeTabs(groupId: string, tabIds: string[], opts?: { force?: boolean }): Promise<boolean> {
    const g = getGroup(groupId);
    if (!g) return true;
    const tabs = g.tabs.filter((t) => tabIds.includes(t.id));
    if (!tabs.length) return true;
    if (!opts?.force && !(await confirmClose(tabs))) return false;
    removeTabs(groupId, new Set(tabs.map((t) => t.id)));
    return true;
}

export function closeTab(groupId: string, tabId: string) {
    return closeTabs(groupId, [tabId]);
}

export function closeActiveTab() {
    const g = activeGroup();
    if (g.activeTabId) return closeTab(g.id, g.activeTabId);
}

export function closeOthers(groupId: string, tabId: string) {
    const g = getGroup(groupId);
    if (g) return closeTabs(groupId, g.tabs.filter((t) => t.id !== tabId && !t.pinned).map((t) => t.id));
}

export function closeToRight(groupId: string, tabId: string) {
    const g = getGroup(groupId);
    if (!g) return;
    const idx = g.tabs.findIndex((t) => t.id === tabId);
    return closeTabs(groupId, g.tabs.slice(idx + 1).filter((t) => !t.pinned).map((t) => t.id));
}

export function closeSaved(groupId: string) {
    const g = getGroup(groupId);
    if (g) return closeTabs(groupId, g.tabs.filter((t) => !isDirtyTab(t) && !t.pinned).map((t) => t.id));
}

export async function closeAll(): Promise<boolean> {
    const all = useEditor.getState().groups.flatMap((g) => g.tabs);
    if (!(await confirmClose(all))) return false;
    for (const g of [...useEditor.getState().groups]) removeTabs(g.id, new Set(g.tabs.map((t) => t.id)));
    return true;
}

/** Window close guard (bug B5): returns true if it is safe to close. */
export async function confirmCloseAll(): Promise<boolean> {
    const all = useEditor.getState().groups.flatMap((g) => g.tabs);
    return confirmClose(all);
}

// ---------------- moving / splitting ----------------

export function reorderTab(groupId: string, tabId: string, toIndex: number) {
    patchGroup(groupId, (g) => {
        const from = g.tabs.findIndex((t) => t.id === tabId);
        if (from < 0) return g;
        const tabs = [...g.tabs];
        const [tab] = tabs.splice(from, 1);
        tabs.splice(Math.min(Math.max(toIndex > from ? toIndex - 1 : toIndex, 0), tabs.length), 0, tab);
        return { ...g, tabs };
    });
}

/**
 * Move a tab to another group, keeping the same document (dirty state, undo history, untitled
 * path all preserved — bug B7). If the target already shows that document, just activate it.
 */
export function moveTab(fromGroupId: string, tabId: string, toGroupId: string, toIndex?: number) {
    if (fromGroupId === toGroupId) {
        if (toIndex !== undefined) reorderTab(fromGroupId, tabId, toIndex);
        return;
    }
    const from = getGroup(fromGroupId);
    const to = getGroup(toGroupId);
    const tab = from?.tabs.find((t) => t.id === tabId);
    if (!from || !to || !tab) return;
    const dup = to.tabs.find((t) => t.key === tab.key);
    if (dup) {
        setActiveTab(to.id, dup.id);
        removeTabs(from.id, new Set([tab.id]));
        return;
    }
    // Transfer ownership: the document ref moves with the tab (no release/acquire).
    patchGroup(to.id, (g) => {
        const tabs = [...g.tabs];
        tabs.splice(toIndex ?? tabs.length, 0, { ...tab, preview: false });
        return { ...g, tabs, activeTabId: tab.id, mru: touchMru(g, tab.id) };
    });
    // Remove from source without disposing the doc.
    const src = getGroup(from.id)!;
    const tabs = src.tabs.filter((t) => t.id !== tab.id);
    const mru = src.mru.filter((id) => id !== tab.id);
    patchGroup(from.id, () => ({ ...src, tabs, mru, activeTabId: src.activeTabId === tab.id ? mru[0] ?? tabs[tabs.length - 1]?.id ?? null : src.activeTabId }));
    const s = useEditor.getState();
    if (tabs.length === 0 && s.groups.length > 1) useEditor.setState({ groups: s.groups.filter((g) => g.id !== from.id) });
    useEditor.setState({ activeGroupId: to.id });
}

/** Split: open the given (or active) tab in a new group to the right. */
export async function splitEditor(tabId?: string, sourceGroupId?: string, move = false): Promise<void> {
    const s = useEditor.getState();
    const src = getGroup(sourceGroupId ?? s.activeGroupId) ?? activeGroup();
    const tab = src.tabs.find((t) => t.id === (tabId ?? src.activeTabId));
    if (s.groups.length >= 4) {
        notify.info('Maximum of 4 editor groups');
        return;
    }
    const g = makeGroup();
    const idx = s.groups.findIndex((x) => x.id === src.id);
    const groups = [...s.groups];
    groups.splice(idx + 1, 0, g);
    useEditor.setState({ groups, activeGroupId: g.id });
    if (!tab) return;
    if (move) {
        moveTab(src.id, tab.id, g.id);
        return;
    }
    if (tab.path && tab.kind !== 'settings' && tab.kind !== 'welcome' && tab.kind !== 'keybindings') {
        await openFile(tab.path, { groupId: g.id, mode: tab.mode });
    } else if (isTextKind(tab.kind as ViewerKind)) {
        // Untitled: share the same document.
        const { getDoc } = await import('./documents');
        const doc = getDoc(tab.key);
        if (doc) doc.refs++;
        const copy: Tab = { ...tab, id: newId('t'), preview: false };
        patchGroup(g.id, (grp) => ({ ...grp, tabs: [copy], activeTabId: copy.id, mru: [copy.id] }));
    }
}

export function focusGroupIndex(index: number) {
    const g = useEditor.getState().groups[index];
    if (g) setActiveGroup(g.id);
}

export function closeGroup(groupId: string) {
    const g = getGroup(groupId);
    if (g) return closeTabs(groupId, g.tabs.map((t) => t.id));
}

// ---------------- file system sync (bug B20) ----------------

export function pathRenamed(oldPath: string, newPath: string) {
    useEditor.setState((s) => ({
        groups: s.groups.map((g) => ({
            ...g,
            tabs: g.tabs.map((t) => {
                if (!t.path || !isWithin(t.path, oldPath)) return t;
                const p = rebase(t.path, oldPath, newPath);
                return { ...t, path: p, title: basename(p), key: isTextKind(t.kind as ViewerKind) ? docKey(p) : p };
            }),
        })),
    }));
}

export function pathDeleted(path: string) {
    for (const g of useEditor.getState().groups) {
        const ids = g.tabs.filter((t) => t.path && isWithin(t.path, path) && !isDirtyTab(t)).map((t) => t.id);
        if (ids.length) removeTabs(g.id, new Set(ids));
    }
}

// Re-point tabs when a document is re-keyed (Save As on untitled, renames).
onDocumentRekeyed((oldKey, newKey, newPath) => {
    useEditor.setState((s) => ({
        groups: s.groups.map((g) => ({
            ...g,
            tabs: g.tabs.map((t) => (t.key === oldKey ? { ...t, key: newKey, path: newPath, title: basename(newPath), kind: viewerKind(newPath) } : t)),
        })),
    }));
});

// ---------------- session ----------------

export interface SerializedLayout {
    groups: { tabs: { path: string; kind: TabKind; pinned: boolean; mode?: Tab['mode'] }[]; active: number }[];
    activeGroup: number;
}

export function serializeLayout(): SerializedLayout {
    const s = useEditor.getState();
    return {
        groups: s.groups.map((g) => {
            const tabs = g.tabs.filter((t) => t.path);
            return { tabs: tabs.map((t) => ({ path: t.path!, kind: t.kind, pinned: t.pinned, mode: t.mode })), active: Math.max(0, tabs.findIndex((t) => t.id === g.activeTabId)) };
        }).filter((g) => g.tabs.length),
        activeGroup: Math.max(0, s.groups.findIndex((g) => g.id === s.activeGroupId)),
    };
}

export async function restoreLayout(layout: SerializedLayout | undefined): Promise<void> {
    if (!layout?.groups?.length) return;
    for (let gi = 0; gi < layout.groups.length; gi++) {
        const spec = layout.groups[gi];
        let groupId = useEditor.getState().groups[gi]?.id;
        if (!groupId) {
            const g = makeGroup();
            useEditor.setState((s) => ({ groups: [...s.groups, g] }));
            groupId = g.id;
        }
        for (const t of spec.tabs) {
            const stat = await api.fs.stat(t.path).catch(() => null);
            if (!stat?.exists) continue;
            await openFile(t.path, { groupId, pinned: t.pinned, mode: t.mode, background: true });
        }
        const g = getGroup(groupId);
        const active = g?.tabs[spec.active] ?? g?.tabs[0];
        if (g && active) patchGroup(g.id, (x) => ({ ...x, activeTabId: active.id, mru: [active.id] }));
    }
    // Drop groups that ended up empty.
    useEditor.setState((s) => {
        const groups = s.groups.filter((g, i) => g.tabs.length || i === 0);
        return { groups, activeGroupId: groups[Math.min(layout.activeGroup, groups.length - 1)]?.id ?? groups[0].id };
    });
}
