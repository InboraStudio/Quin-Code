/**
 * Chrome-style tab strip: rounded-top tabs that flow into the editor, + button, drag to
 * reorder / move between groups, drop files from the explorer, middle-click to close.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Pin, Plus, X, Settings, Keyboard, Sparkles, MoreHorizontal, Columns2 } from 'lucide-react';
import {
    ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from '@/ui/components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { FileIcon } from '@/ui/components/FileIcon';
import {
    closeOthers, closeSaved, closeTab, closeToRight, EditorGroup, keepOpen, moveTab, openFile, openUntitled, setActiveTab,
    splitEditor, Tab, togglePin, closeGroup,
} from '@/ui/store/editor';
import { useDocs } from '@/ui/store/documents';
import { relativeToRoot, revealInExplorer } from '@/ui/store/workspace';
import { useUI } from '@/ui/store/ui';
import { api } from '@/ui/lib/api';
import { useSetting } from '@/ui/store/settings';
import { formatKeybinding } from '@/ui/lib/platform';
import { bindingFor } from '@/ui/commands/keybindings';
import { cn } from '@/ui/lib/utils';

export const TAB_MIME = 'application/x-quincode-tab';
export const PATHS_MIME = 'application/x-quincode-paths';

function TabIcon({ tab }: { tab: Tab }) {
    if (tab.kind === 'settings') return <Settings className="size-4 shrink-0 text-muted-foreground" />;
    if (tab.kind === 'keybindings') return <Keyboard className="size-4 shrink-0 text-muted-foreground" />;
    if (tab.kind === 'welcome') return <Sparkles className="size-4 shrink-0 text-muted-foreground" />;
    return <FileIcon path={tab.path ?? tab.title} />;
}

const shortcut = (id: string) => {
    const b = bindingFor(id);
    return b ? formatKeybinding(b).join(' ') : '';
};

interface TabProps {
    tab: Tab;
    group: EditorGroup;
    index: number;
    active: boolean;
    focusedGroup: boolean;
    dropSide: 'left' | 'right' | null;
    onDragOverTab(index: number, side: 'left' | 'right'): void;
}

const TabItem = memo(function TabItem({ tab, group, index, active, focusedGroup, dropSide, onDragOverTab }: TabProps) {
    const dirty = useDocs((s) => !!s.dirty[tab.key]);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [active]);
    const tooltip = tab.path ? relativeToRoot(tab.path) || tab.path : tab.title;

    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>
                <div
                    ref={ref}
                    role="tab"
                    aria-selected={active}
                    data-active={active}
                    title={tooltip}
                    draggable
                    onDragStart={(e) => {
                        e.dataTransfer.setData(TAB_MIME, JSON.stringify({ groupId: group.id, tabId: tab.id }));
                        if (tab.path) e.dataTransfer.setData('text/plain', tab.path);
                        e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                        if (!e.dataTransfer.types.includes(TAB_MIME) && !e.dataTransfer.types.includes(PATHS_MIME)) return;
                        e.preventDefault();
                        const r = e.currentTarget.getBoundingClientRect();
                        onDragOverTab(index, e.clientX < r.left + r.width / 2 ? 'left' : 'right');
                    }}
                    onMouseDown={(e) => {
                        if (e.button === 1) e.preventDefault();
                    }}
                    onAuxClick={(e) => {
                        if (e.button === 1) void closeTab(group.id, tab.id);
                    }}
                    onClick={() => setActiveTab(group.id, tab.id)}
                    onDoubleClick={() => keepOpen(group.id, tab.id)}
                    className={cn(
                        'qc-tab group/tab flex h-[34px] min-w-0 cursor-default items-center gap-2 rounded-t-[10px] pl-3 pr-1.5 text-[12.5px] transition-[background-color,color] duration-200 ease-soft',
                        'group-data-[compact=true]/strip:h-9 group-data-[compact=true]/strip:rounded-none group-data-[compact=true]/strip:border-r group-data-[compact=true]/strip:border-border/60',
                        tab.pinned ? 'max-w-[140px] shrink-0' : 'w-[200px] min-w-[88px] shrink',
                        active ? cn('z-[1] bg-tab-active', focusedGroup ? 'text-foreground' : 'text-foreground/60') : 'text-muted-foreground hover:bg-tab-hover hover:text-foreground',
                    )}
                >
                    {dropSide && <span className={cn('absolute inset-y-1.5 w-0.5 rounded-full bg-primary', dropSide === 'left' ? '-left-px' : '-right-px')} />}
                    <TabIcon tab={tab} />
                    <span className={cn('min-w-0 flex-1 truncate', tab.preview && 'italic')}>{tab.title}</span>
                    {tab.pinned ? (
                        <button className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" onClick={(e) => { e.stopPropagation(); togglePin(group.id, tab.id); }} aria-label="Unpin">
                            {dirty ? <span className="size-2 rounded-full bg-foreground/80" /> : <Pin className="size-3" />}
                        </button>
                    ) : (
                        <button
                            className={cn(
                                'grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
                                !active && !dirty && 'opacity-0 group-hover/tab:opacity-100',
                            )}
                            onClick={(e) => { e.stopPropagation(); void closeTab(group.id, tab.id); }}
                            aria-label={`Close ${tab.title}`}
                        >
                            {dirty ? (
                                <>
                                    <span className="size-2 rounded-full bg-foreground/80 group-hover/tab:hidden" />
                                    <X className="hidden size-3.5 group-hover/tab:block" />
                                </>
                            ) : (
                                <X className="size-3.5" />
                            )}
                        </button>
                    )}
                </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-60">
                <ContextMenuItem onSelect={() => void closeTab(group.id, tab.id)}>Close<ContextMenuShortcut>{shortcut('editor.closeTab')}</ContextMenuShortcut></ContextMenuItem>
                <ContextMenuItem onSelect={() => void closeOthers(group.id, tab.id)}>Close Others</ContextMenuItem>
                <ContextMenuItem onSelect={() => void closeToRight(group.id, tab.id)}>Close to the Right</ContextMenuItem>
                <ContextMenuItem onSelect={() => void closeSaved(group.id)}>Close Saved</ContextMenuItem>
                <ContextMenuItem onSelect={() => void closeGroup(group.id)}>Close All</ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => togglePin(group.id, tab.id)}>{tab.pinned ? 'Unpin' : 'Pin'}</ContextMenuItem>
                {tab.preview && <ContextMenuItem onSelect={() => keepOpen(group.id, tab.id)}>Keep Open</ContextMenuItem>}
                <ContextMenuItem onSelect={() => void splitEditor(tab.id, group.id)}>Split Right<ContextMenuShortcut>{shortcut('editor.split')}</ContextMenuShortcut></ContextMenuItem>
                <ContextMenuItem onSelect={() => void splitEditor(tab.id, group.id, true)}>Move into New Group</ContextMenuItem>
                {tab.path && (
                    <>
                        <ContextMenuSeparator />
                        <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(tab.path!)}>Copy Path</ContextMenuItem>
                        <ContextMenuItem onSelect={() => void navigator.clipboard.writeText(relativeToRoot(tab.path!))}>Copy Relative Path</ContextMenuItem>
                        <ContextMenuItem onSelect={() => { useUI.setState({ sidebarView: 'explorer', sidebarVisible: true }); void revealInExplorer(tab.path!); }}>Reveal in Explorer</ContextMenuItem>
                        <ContextMenuItem onSelect={() => void api.shell.reveal(tab.path!)}>Reveal in File Manager</ContextMenuItem>
                    </>
                )}
            </ContextMenuContent>
        </ContextMenu>
    );
});

export function TabStrip({ group, focused }: { group: EditorGroup; focused: boolean }) {
    const [drop, setDrop] = useState<{ index: number; side: 'left' | 'right' } | null>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const compact = useSetting<string>('workbench.tabStyle') === 'compact';

    const handleDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        const target = drop ? drop.index + (drop.side === 'right' ? 1 : 0) : group.tabs.length;
        setDrop(null);
        const tabData = e.dataTransfer.getData(TAB_MIME);
        if (tabData) {
            const { groupId, tabId } = JSON.parse(tabData);
            moveTab(groupId, tabId, group.id, target);
            return;
        }
        const paths = e.dataTransfer.getData(PATHS_MIME);
        if (paths) for (const p of JSON.parse(paths) as string[]) await openFile(p, { groupId: group.id });
    };

    return (
        <div className={cn('flex shrink-0 items-end bg-tabbar pr-1', compact ? 'h-9' : 'h-10')} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDrop(null)}>
            <div
                ref={scroller}
                role="tablist"
                data-compact={compact}
                className={cn('group/strip flex min-w-0 flex-1 items-end gap-0 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', compact ? 'px-0 pt-0' : 'px-2 pt-1.5')}
                onWheel={(e) => {
                    if (scroller.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scroller.current.scrollLeft += e.deltaY;
                }}
                onDragOver={(e) => {
                    if (e.dataTransfer.types.includes(TAB_MIME) || e.dataTransfer.types.includes(PATHS_MIME)) e.preventDefault();
                }}
                onDrop={handleDrop}
                onDoubleClick={(e) => e.target === e.currentTarget && openUntitled()}
            >
                {group.tabs.map((t, i) => (
                    <TabItem
                        key={t.id}
                        tab={t}
                        group={group}
                        index={i}
                        active={t.id === group.activeTabId}
                        focusedGroup={focused}
                        dropSide={drop?.index === i ? drop.side : null}
                        onDragOverTab={(index, side) => setDrop((d) => (d?.index === index && d.side === side ? d : { index, side }))}
                    />
                ))}
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button className="mb-1 ml-1 grid size-7 shrink-0 place-items-center self-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" onClick={() => openUntitled()} aria-label="New file">
                            <Plus className="size-4" />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent>New Text File <span className="ml-1 opacity-70">{shortcut('file.new')}</span></TooltipContent>
                </Tooltip>
            </div>
            <div className="mb-1 flex shrink-0 items-center gap-0.5 self-center">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => void splitEditor(undefined, group.id)} aria-label="Split editor">
                            <Columns2 className="size-4" />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent>Split Editor Right <span className="ml-1 opacity-70">{shortcut('editor.split')}</span></TooltipContent>
                </Tooltip>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent" aria-label="More actions">
                            <MoreHorizontal className="size-4" />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        {group.tabs.length > 0 && (
                            <>
                                {group.tabs.map((t) => (
                                    <DropdownMenuItem key={t.id} onSelect={() => setActiveTab(group.id, t.id)}>
                                        <TabIcon tab={t} />
                                        <span className="truncate">{t.title}</span>
                                    </DropdownMenuItem>
                                ))}
                                <DropdownMenuSeparator />
                            </>
                        )}
                        <DropdownMenuItem onSelect={() => void closeSaved(group.id)}>Close Saved</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void closeGroup(group.id)}>Close All</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    );
}
