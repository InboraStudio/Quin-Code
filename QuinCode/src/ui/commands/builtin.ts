/**
 * Built-in commands. Menus, the command palette and keybindings all reference these ids.
 */
import { api } from '../lib/api';
import { basename } from '../lib/paths';
import { isTextKind, ViewerKind } from '../lib/file-types';
import { Command, registerCommands, executeCommand } from './registry';
import { closePalette, focusSearch, openPalette, showPanel, showSidebarView, toggleSidebar, togglePanel, useUI } from '../store/ui';
import {
    activateTabIndex, activeGroup, activeTab, closeActiveTab, closeAll, closeOthers, closeSaved, closeToRight, cycleTab,
    focusGroupIndex, openFile, openSpecial, openUntitled, reopenClosedTab, setTabMode, splitEditor, togglePin, useEditor,
} from '../store/editor';
import { dirtyKeys, getDoc, revertDocument, saveDocument } from '../store/documents';
import { beginCreate, closeFolder, collapseAll, openFolder, revealInExplorer, useWorkspace } from '../store/workspace';
import { getSetting, setSetting } from '../store/settings';
import { runEditorAction } from '../monaco/setup';
import { notify } from '../store/notifications';
import { createTerminal } from '../store/terminals';

const hasEditor = () => {
    const t = activeTab();
    return !!t && isTextKind(t.kind as ViewerKind);
};
const hasTab = () => !!activeTab();
const hasFolder = () => !!useWorkspace.getState().root;

function editorAction(id: string, title: string, monacoId: string, category = 'Edit'): Command {
    return { id, title, category, when: hasEditor, run: () => runEditorAction(useEditor.getState().activeGroupId, monacoId) };
}

export async function pickAndOpenFolder() {
    const folder = await api.dialog.openFolder();
    if (!folder) return;
    if (useWorkspace.getState().root && !(await closeAll())) return;
    await openFolder(folder);
}

export async function pickAndOpenFiles() {
    const files = await api.dialog.openFiles();
    for (const f of files) await openFile(f);
}

async function saveActive(saveAs = false) {
    const t = activeTab();
    if (!t) return;
    if (t.kind === 'image') {
        // The image viewer owns its edits; it saves (or no-ops when unchanged) itself.
        window.dispatchEvent(new CustomEvent('qc:image-save', { detail: { path: t.path ?? undefined, saveAs } }));
        return;
    }
    if (!isTextKind(t.kind as ViewerKind)) return; // never "save" other viewer tabs (bug B2)
    await saveDocument(t.key, { saveAs });
}

async function saveAll() {
    for (const key of dirtyKeys()) {
        const doc = getDoc(key);
        if (doc?.path) await saveDocument(key);
    }
}

function zoom(delta: number | null) {
    const current = getSetting<number>('workbench.zoomLevel');
    setSetting('workbench.zoomLevel', delta === null ? 100 : current + delta);
}

export function registerBuiltinCommands(): () => void {
    const list: Command[] = [
        // ---------- workbench ----------
        { id: 'workbench.commandPalette', title: 'Show All Commands', category: 'View', global: true, run: () => openPalette('commands') },
        { id: 'workbench.quickOpen', title: 'Go to File…', category: 'Go', global: true, run: () => openPalette('files') },
        { id: 'workbench.openSettings', title: 'Open Settings', category: 'Preferences', global: true, run: () => openSpecial('settings', 'Settings') },
        { id: 'workbench.openKeybindings', title: 'Open Keyboard Shortcuts', category: 'Preferences', global: true, run: () => openSpecial('keybindings', 'Keyboard Shortcuts') },
        { id: 'workbench.openSettingsJson', title: 'Open Settings (JSON)', category: 'Preferences', run: async () => openFile(await api.settings.path()) },
        { id: 'workbench.toggleSidebar', title: 'Toggle Primary Sidebar', category: 'View', global: true, run: toggleSidebar },
        { id: 'workbench.togglePanel', title: 'Toggle Panel', category: 'View', global: true, run: () => togglePanel() },
        { id: 'workbench.toggleTerminal', title: 'Toggle Terminal', category: 'View', global: true, run: () => togglePanel('terminal') },
        { id: 'workbench.showExplorer', title: 'Show Explorer', category: 'View', global: true, run: () => showSidebarView('explorer') },
        { id: 'workbench.showSearch', title: 'Show Search', category: 'View', run: () => focusSearch() },
        { id: 'workbench.showAssets', title: 'Show Assets', category: 'View', run: () => showSidebarView('assets') },
        { id: 'workbench.showOutline', title: 'Show Outline', category: 'View', run: () => showSidebarView('outline') },
        { id: 'workbench.showProblems', title: 'Show Problems', category: 'View', run: () => showPanel('problems') },
        { id: 'workbench.showOutput', title: 'Show Output', category: 'View', run: () => showPanel('output') },
        {
            id: 'workbench.findInFiles', title: 'Find in Files', category: 'Search', global: true, when: hasFolder,
            run: () => {
                const ed = activeTab();
                let selected = '';
                if (ed && isTextKind(ed.kind as ViewerKind)) {
                    const sel = window.getSelection()?.toString() ?? '';
                    selected = sel.includes('\n') ? '' : sel;
                }
                focusSearch(selected || undefined);
            },
        },
        { id: 'workbench.zoomIn', title: 'Zoom In', category: 'View', global: true, run: () => zoom(10) },
        { id: 'workbench.zoomOut', title: 'Zoom Out', category: 'View', global: true, run: () => zoom(-10) },
        { id: 'workbench.zoomReset', title: 'Reset Zoom', category: 'View', global: true, run: () => zoom(null) },
        {
            id: 'workbench.zenMode', title: 'Toggle Zen Mode', category: 'View', global: true,
            run: () => useUI.setState((s) => ({ zen: !s.zen, sidebarVisible: s.zen, panelVisible: false })),
        },
        { id: 'workbench.toggleTheme', title: 'Toggle Light/Dark Theme', category: 'Preferences', run: () => setSetting('workbench.colorTheme', getSetting('workbench.colorTheme') === 'light' ? 'dark' : 'light') },
        { id: 'workbench.showWelcome', title: 'Show Start Page', category: 'Help', run: () => openSpecial('welcome', 'Welcome') },
        { id: 'workbench.reload', title: 'Reload Window', category: 'Developer', run: () => api.window.reload() },
        { id: 'workbench.toggleDevTools', title: 'Toggle Developer Tools', category: 'Developer', run: () => api.window.toggleDevTools() },
        { id: 'window.new', title: 'New Window', category: 'File', global: true, run: () => api.window.newWindow() },
        { id: 'window.close', title: 'Close Window', category: 'File', run: () => api.window.close() },
        { id: 'window.toggleFullScreen', title: 'Toggle Full Screen', category: 'View', run: () => api.window.toggleFullScreen() },

        // ---------- files ----------
        { id: 'file.new', title: 'New Text File', category: 'File', global: true, run: () => openUntitled() },
        { id: 'file.newInExplorer', title: 'New File…', category: 'File', when: hasFolder, run: () => { showSidebarView('explorer'); useUI.setState({ sidebarView: 'explorer', sidebarVisible: true }); return beginCreate('newFile'); } },
        { id: 'file.newFolder', title: 'New Folder…', category: 'File', when: hasFolder, run: () => { useUI.setState({ sidebarView: 'explorer', sidebarVisible: true }); return beginCreate('newFolder'); } },
        { id: 'file.open', title: 'Open File…', category: 'File', global: true, run: pickAndOpenFiles },
        { id: 'file.openFolder', title: 'Open Folder…', category: 'File', global: true, run: pickAndOpenFolder },
        { id: 'file.closeFolder', title: 'Close Folder', category: 'File', when: hasFolder, run: async () => { if (await closeAll()) await closeFolder(); } },
        { id: 'file.save', title: 'Save', category: 'File', global: true, run: () => saveActive() },
        { id: 'file.saveAs', title: 'Save As…', category: 'File', global: true, run: () => saveActive(true) },
        { id: 'file.saveAll', title: 'Save All', category: 'File', global: true, run: saveAll },
        { id: 'file.revert', title: 'Revert File', category: 'File', when: hasEditor, run: () => { const t = activeTab(); if (t) return revertDocument(t.key); } },
        { id: 'file.revealInExplorer', title: 'Reveal Active File in Explorer', category: 'File', when: () => !!activeTab()?.path && hasFolder(), run: () => { useUI.setState({ sidebarView: 'explorer', sidebarVisible: true }); return revealInExplorer(activeTab()!.path!); } },
        { id: 'file.revealInOS', title: 'Reveal in File Manager', category: 'File', when: () => !!activeTab()?.path, run: () => api.shell.reveal(activeTab()!.path!) },
        { id: 'file.copyPath', title: 'Copy Path of Active File', category: 'File', when: () => !!activeTab()?.path, run: () => navigator.clipboard.writeText(activeTab()!.path!) },
        { id: 'explorer.collapseAll', title: 'Collapse Folders in Explorer', category: 'Explorer', when: hasFolder, run: collapseAll },

        // ---------- editor tabs / groups ----------
        { id: 'editor.closeTab', title: 'Close Editor', category: 'View', global: true, when: hasTab, run: closeActiveTab },
        { id: 'editor.closeAll', title: 'Close All Editors', category: 'View', global: true, run: closeAll },
        { id: 'editor.closeOthers', title: 'Close Other Editors', category: 'View', when: hasTab, run: () => closeOthers(activeGroup().id, activeTab()!.id) },
        { id: 'editor.closeToRight', title: 'Close Editors to the Right', category: 'View', when: hasTab, run: () => closeToRight(activeGroup().id, activeTab()!.id) },
        { id: 'editor.closeSaved', title: 'Close Saved Editors', category: 'View', run: () => closeSaved(activeGroup().id) },
        { id: 'editor.reopenClosed', title: 'Reopen Closed Editor', category: 'View', global: true, run: reopenClosedTab },
        { id: 'editor.pin', title: 'Pin / Unpin Editor', category: 'View', when: hasTab, run: () => togglePin(activeGroup().id, activeTab()!.id) },
        { id: 'editor.nextTab', title: 'Next Editor', category: 'View', global: true, run: () => cycleTab(1) },
        { id: 'editor.prevTab', title: 'Previous Editor', category: 'View', global: true, run: () => cycleTab(-1) },
        { id: 'editor.split', title: 'Split Editor Right', category: 'View', global: true, run: () => splitEditor() },
        { id: 'editor.moveToNewGroup', title: 'Move Editor into New Group', category: 'View', when: hasTab, run: () => splitEditor(undefined, undefined, true) },
        { id: 'editor.focusGroup1', title: 'Focus First Editor Group', category: 'View', hidden: true, run: () => focusGroupIndex(0) },
        { id: 'editor.focusGroup2', title: 'Focus Second Editor Group', category: 'View', hidden: true, run: () => focusGroupIndex(1) },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: `editor.tab${n}`, title: n === 9 ? 'Open Last Editor' : `Open Editor ${n}`, category: 'View', global: true, hidden: true, run: () => activateTabIndex(n) })),
        {
            id: 'editor.togglePreview', title: 'Toggle Preview', category: 'View', global: true,
            when: () => ['markdown', 'shader', 'svg'].includes(activeTab()?.kind ?? ''),
            run: () => {
                const t = activeTab()!;
                const next = t.mode === 'preview' ? 'source' : t.mode === 'source' ? (t.kind === 'shader' ? 'split' : 'preview') : 'preview';
                setTabMode(activeGroup().id, t.id, next);
            },
        },
        { id: 'editor.goToLine', title: 'Go to Line…', category: 'Go', global: true, when: hasEditor, run: () => openPalette('line', ':') },
        { id: 'editor.goToSymbol', title: 'Go to Symbol in Editor…', category: 'Go', global: true, when: hasEditor, run: () => openPalette('symbols', '@') },
        { id: 'workbench.showAllSymbols', title: 'Go to Symbol in Workspace…', category: 'Go', global: true, when: hasFolder, run: () => openPalette('symbols', '#') },

        // ---------- edit (Monaco actions; menus work even when focus is elsewhere — bug D19) ----------
        editorAction('edit.undo', 'Undo', 'undo'),
        editorAction('edit.redo', 'Redo', 'redo'),
        editorAction('edit.cut', 'Cut', 'editor.action.clipboardCutAction'),
        editorAction('edit.copy', 'Copy', 'editor.action.clipboardCopyAction'),
        editorAction('edit.paste', 'Paste', 'editor.action.clipboardPasteAction'),
        editorAction('edit.selectAll', 'Select All', 'editor.action.selectAll', 'Selection'),
        editorAction('edit.find', 'Find', 'actions.find'),
        editorAction('edit.replace', 'Replace', 'editor.action.startFindReplaceAction'),
        editorAction('edit.commentLine', 'Toggle Line Comment', 'editor.action.commentLine'),
        editorAction('edit.blockComment', 'Toggle Block Comment', 'editor.action.blockComment'),
        editorAction('edit.format', 'Format Document', 'editor.action.formatDocument'),
        editorAction('edit.duplicateLine', 'Duplicate Line', 'editor.action.copyLinesDownAction', 'Selection'),
        editorAction('edit.deleteLine', 'Delete Line', 'editor.action.deleteLines'),
        editorAction('edit.moveLineUp', 'Move Line Up', 'editor.action.moveLinesUpAction', 'Selection'),
        editorAction('edit.moveLineDown', 'Move Line Down', 'editor.action.moveLinesDownAction', 'Selection'),
        editorAction('edit.addCursorAbove', 'Add Cursor Above', 'editor.action.insertCursorAbove', 'Selection'),
        editorAction('edit.addCursorBelow', 'Add Cursor Below', 'editor.action.insertCursorBelow', 'Selection'),
        editorAction('edit.selectNextOccurrence', 'Add Next Occurrence', 'editor.action.addSelectionToNextFindMatch', 'Selection'),
        editorAction('edit.expandSelection', 'Expand Selection', 'editor.action.smartSelect.expand', 'Selection'),
        editorAction('edit.foldAll', 'Fold All', 'editor.foldAll', 'View'),
        editorAction('edit.unfoldAll', 'Unfold All', 'editor.unfoldAll', 'View'),
        editorAction('edit.rename', 'Rename Symbol', 'editor.action.rename'),
        editorAction('edit.goToDefinition', 'Go to Definition', 'editor.action.revealDefinition', 'Go'),
        editorAction('edit.peekReferences', 'Peek References', 'editor.action.referenceSearch.trigger', 'Go'),
        editorAction('edit.quickFix', 'Quick Fix…', 'editor.action.quickFix'),
        editorAction('edit.toggleWordWrap', 'Toggle Word Wrap', 'editor.action.toggleWordWrap', 'View'),
        { id: 'edit.toggleMinimap', title: 'Toggle Minimap', category: 'View', run: () => setSetting('editor.minimap', !getSetting('editor.minimap')) },

        // ---------- terminal ----------
        { id: 'terminal.new', title: 'New Terminal', category: 'Terminal', global: true, run: () => { showPanel('terminal'); return createTerminal(); } },

        // ---------- help ----------
        { id: 'help.about', title: 'About QuinCode', category: 'Help', run: async () => { const i = await api.app.info(); notify.info(`QuinCode ${i.version}`, `Electron ${i.electron} · Chromium ${i.chrome} · Node ${i.node} · Native search: ${i.nativeModule ? 'on' : 'off'}`); } },
        { id: 'help.repo', title: 'Open Project on GitHub', category: 'Help', run: () => api.shell.openExternal('https://github.com/InboraStudio/Quin-Code') },
        { id: 'palette.close', title: 'Close Palette', category: 'View', hidden: true, run: closePalette },
    ];
    return registerCommands(list);
}

export { executeCommand, basename };
