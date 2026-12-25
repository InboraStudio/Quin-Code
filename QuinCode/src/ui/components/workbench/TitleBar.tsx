import { Fragment, useEffect, useState } from 'react';
import { PanelBottom, PanelLeft, Search, Columns2, Minus, Square, Copy, X } from 'lucide-react';
import {
    Menubar, MenubarContent, MenubarItem, MenubarMenu, MenubarSeparator, MenubarShortcut, MenubarSub, MenubarSubContent,
    MenubarSubTrigger, MenubarTrigger, MenubarCheckboxItem,
} from '@/ui/components/ui/menubar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { executeCommand, getCommand, isEnabled, useCommandsVersion } from '@/ui/commands/registry';
import { useBinding } from '@/ui/commands/keybindings';
import { formatKeybinding, isLinux, isMac } from '@/ui/lib/platform';
import { useWorkspace } from '@/ui/store/workspace';
import { useUI, openPalette } from '@/ui/store/ui';
import { useActiveTab, openFile } from '@/ui/store/editor';
import { useDocs } from '@/ui/store/documents';
import { api, RecentEntry } from '@/ui/lib/api';
import { basename } from '@/ui/lib/paths';
import { openFolder } from '@/ui/store/workspace';
import { useSetting, setSetting } from '@/ui/store/settings';
import { cn } from '@/ui/lib/utils';

type Item = string | '-' | { sub: string; items: Item[] } | { recent: true } | { toggle: string; label: string };

const MENUS: { label: string; items: Item[] }[] = [
    {
        label: 'File',
        items: ['file.new', 'file.newInExplorer', 'window.new', '-', 'file.open', 'file.openFolder', { recent: true }, '-', 'file.save', 'file.saveAs', 'file.saveAll', 'file.revert', '-',
            { toggle: 'files.autoSave', label: 'Auto Save' }, 'workbench.openSettings', '-', 'editor.closeTab', 'file.closeFolder', 'window.close'],
    },
    {
        label: 'Edit',
        items: ['edit.undo', 'edit.redo', '-', 'edit.cut', 'edit.copy', 'edit.paste', '-', 'edit.find', 'edit.replace', 'workbench.findInFiles', '-', 'edit.commentLine', 'edit.blockComment', 'edit.format'],
    },
    {
        label: 'Selection',
        items: ['edit.selectAll', 'edit.expandSelection', '-', 'edit.duplicateLine', 'edit.moveLineUp', 'edit.moveLineDown', 'edit.deleteLine', '-', 'edit.addCursorAbove', 'edit.addCursorBelow', 'edit.selectNextOccurrence'],
    },
    {
        label: 'View',
        items: ['workbench.commandPalette', '-', 'workbench.showExplorer', 'workbench.showSearch', 'workbench.showAssets', 'workbench.showOutline', '-',
            'workbench.showProblems', 'workbench.showOutput', 'workbench.toggleTerminal', '-',
            { sub: 'Appearance', items: ['workbench.toggleSidebar', 'workbench.togglePanel', 'workbench.zenMode', 'window.toggleFullScreen', '-', 'workbench.zoomIn', 'workbench.zoomOut', 'workbench.zoomReset', '-', 'edit.toggleMinimap', 'workbench.toggleTheme'] },
            { sub: 'Editor Layout', items: ['editor.split', 'editor.moveToNewGroup', '-', 'editor.closeAll', 'editor.closeSaved'] },
            'edit.toggleWordWrap', 'editor.togglePreview'],
    },
    {
        label: 'Go',
        items: ['workbench.quickOpen', 'editor.goToLine', 'editor.goToSymbol', '-', 'edit.goToDefinition', 'edit.peekReferences', '-', 'editor.nextTab', 'editor.prevTab', 'editor.reopenClosed'],
    },
    { label: 'Terminal', items: ['terminal.new', 'workbench.toggleTerminal'] },
    { label: 'Help', items: ['workbench.showWelcome', 'workbench.openKeybindings', '-', 'help.repo', 'workbench.toggleDevTools', 'workbench.reload', '-', 'help.about'] },
];

function CmdItem({ id }: { id: string }) {
    const cmd = getCommand(id);
    const binding = useBinding(id);
    if (!cmd) return null;
    return (
        <MenubarItem disabled={!isEnabled(cmd)} onSelect={() => void executeCommand(id)}>
            {cmd.title}
            {binding && <MenubarShortcut>{formatKeybinding(binding).join(' ')}</MenubarShortcut>}
        </MenubarItem>
    );
}

function RecentSub() {
    const [recents, setRecents] = useState<RecentEntry[]>([]);
    return (
        <MenubarSub onOpenChange={(o) => o && void api.recents.list().then(setRecents)}>
            <MenubarSubTrigger>Open Recent</MenubarSubTrigger>
            <MenubarSubContent className="max-w-md">
                {recents.length === 0 && <MenubarItem disabled>No recent items</MenubarItem>}
                {recents.slice(0, 12).map((r) => (
                    <MenubarItem key={r.path} onSelect={() => void (r.kind === 'folder' ? openFolder(r.path) : openFile(r.path))}>
                        <span className="truncate">{basename(r.path)}</span>
                        <span className="ml-auto truncate pl-4 text-xs text-muted-foreground">{r.path}</span>
                    </MenubarItem>
                ))}
                {recents.length > 0 && (
                    <>
                        <MenubarSeparator />
                        <MenubarItem onSelect={() => void api.recents.clear()}>Clear Recently Opened</MenubarItem>
                    </>
                )}
            </MenubarSubContent>
        </MenubarSub>
    );
}

function ToggleItem({ setting, label }: { setting: string; label: string }) {
    const value = useSetting<string>(setting);
    const on = value !== 'off';
    return (
        <MenubarCheckboxItem checked={on} onCheckedChange={(c) => setSetting(setting, c ? 'afterDelay' : 'off')}>
            {label}
        </MenubarCheckboxItem>
    );
}

function renderItems(items: Item[]) {
    return items.map((it, i) => {
        if (it === '-') return <MenubarSeparator key={i} />;
        if (typeof it === 'string') return <CmdItem key={it} id={it} />;
        if ('recent' in it) return <RecentSub key="recent" />;
        if ('toggle' in it) return <ToggleItem key={it.toggle} setting={it.toggle} label={it.label} />;
        return (
            <MenubarSub key={it.sub}>
                <MenubarSubTrigger>{it.sub}</MenubarSubTrigger>
                <MenubarSubContent>{renderItems(it.items)}</MenubarSubContent>
            </MenubarSub>
        );
    });
}

function IconButton({ label, command, active, children }: { label: string; command: string; active?: boolean; children: React.ReactNode }) {
    const binding = useBinding(command);
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    className={cn('no-drag grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground', active && 'text-foreground')}
                    onClick={() => void executeCommand(command)}
                    aria-label={label}
                >
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent>
                {label}
                {binding && <span className="ml-2 opacity-70">{formatKeybinding(binding).join(' ')}</span>}
            </TooltipContent>
        </Tooltip>
    );
}

function WindowControls() {
    const [maximized, setMaximized] = useState(false);

    useEffect(() => {
        let alive = true;
        void api.window.isMaximized().then((m) => alive && setMaximized(m)).catch(() => undefined);
        const off = api.window.onMaximizeChange((m) => setMaximized(m));
        return () => {
            alive = false;
            off();
        };
    }, []);

    return (
        <div className="no-drag ml-1 flex h-full shrink-0 items-center">
            <button
                className="grid h-full w-11 place-items-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                onClick={() => void api.window.minimize()}
                aria-label="Minimize"
                title="Minimize"
            >
                <Minus className="size-3.5" />
            </button>
            <button
                className="grid h-full w-11 place-items-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                onClick={() => void api.window.toggleMaximize()}
                aria-label={maximized ? 'Restore' : 'Maximize'}
                title={maximized ? 'Restore' : 'Maximize'}
            >
                {maximized ? <Copy className="size-3 -scale-x-100" /> : <Square className="size-3" />}
            </button>
            <button
                className="grid h-full w-11 place-items-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
                onClick={() => void api.window.close()}
                aria-label="Close"
                title="Close"
            >
                <X className="size-3.5" />
            </button>
        </div>
    );
}

export function TitleBar() {
    useCommandsVersion((s) => s.v);
    const name = useWorkspace((s) => s.name);
    const root = useWorkspace((s) => s.root);
    const tab = useActiveTab();
    const dirty = useDocs((s) => (tab ? !!s.dirty[tab.key] : false));
    const sidebarVisible = useUI((s) => s.sidebarVisible);
    const panelVisible = useUI((s) => s.panelVisible);
    const quickOpen = useBinding('workbench.quickOpen');
    const mac = isMac();
    const linux = isLinux();

    useEffect(() => {
        const parts = [tab ? `${dirty ? '● ' : ''}${tab.title}` : null, root ? name : null, 'QuinCode'].filter(Boolean);
        document.title = parts.join(' — ');
    }, [tab?.title, dirty, root, name]);

    return (
        <header
            className="drag flex h-10 shrink-0 select-none items-center gap-1 border-b border-border/60 bg-titlebar text-[13px]"
            style={{ paddingLeft: mac ? 78 : 6, paddingRight: mac ? 8 : linux ? 0 : 144 }}
            onDoubleClick={(e) => e.target === e.currentTarget && void api.window.toggleMaximize()}
        >
            {!mac && (
                <div className="no-drag mr-1 grid size-7 place-items-center">
                    <img src="./icon.png" alt="" className="size-[18px] rounded-sm" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
                </div>
            )}
            <Menubar className="no-drag h-8 shrink-0 gap-0 border-none bg-transparent p-0 shadow-none">
                {MENUS.map((m) => (
                    <MenubarMenu key={m.label}>
                        <MenubarTrigger className="h-7 px-2.5 text-[13px] font-normal text-muted-foreground data-[state=open]:text-foreground">{m.label}</MenubarTrigger>
                        <MenubarContent className="min-w-64">{renderItems(m.items)}</MenubarContent>
                    </MenubarMenu>
                ))}
            </Menubar>

            {/* Center: command center pill (flex, so it never overlaps the menus) */}
            <div className="flex min-w-0 flex-1 justify-center px-2">
                <button
                    className="no-drag flex h-7 w-full max-w-[520px] items-center gap-2 rounded-lg border border-border/70 bg-background/40 px-3 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-accent/60 hover:text-foreground"
                    onClick={() => openPalette('files')}
                >
                    <Search className="size-3.5 shrink-0" />
                    <span className="truncate">{root ? name : 'Search files, commands…'}</span>
                    <span className="ml-auto flex shrink-0 gap-0.5 opacity-80">{quickOpen && formatKeybinding(quickOpen).map((k, i) => <Fragment key={i}><kbd className="rounded bg-muted px-1 font-sans text-[10px]">{k}</kbd></Fragment>)}</span>
                </button>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
                <IconButton label="Toggle Primary Sidebar" command="workbench.toggleSidebar" active={sidebarVisible}>
                    <PanelLeft className="size-4" />
                </IconButton>
                <IconButton label="Toggle Panel" command="workbench.togglePanel" active={panelVisible}>
                    <PanelBottom className="size-4" />
                </IconButton>
                <IconButton label="Split Editor" command="editor.split">
                    <Columns2 className="size-4" />
                </IconButton>
            </div>

            {linux && <WindowControls />}
        </header>
    );
}
