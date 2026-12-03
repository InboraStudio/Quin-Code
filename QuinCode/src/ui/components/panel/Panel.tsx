import { useEffect, useMemo } from 'react';
import { AlertTriangle, ChevronDown, Info, Maximize2, Minimize2, Plus, SquareTerminal, Trash2, X, XCircle, Eraser, ChevronRight } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { useUI, PanelTab } from '@/ui/store/ui';
import { createTerminal, killTerminal, loadShells, setActiveTerminal, useTerminals } from '@/ui/store/terminals';
import { useProblems, Problem } from '@/ui/store/problems';
import { useLog } from '@/ui/store/notifications';
import { openFile } from '@/ui/store/editor';
import { FileIcon } from '@/ui/components/FileIcon';
import { basename } from '@/ui/lib/paths';
import { relativeToRoot } from '@/ui/store/workspace';
import { TerminalView } from './TerminalView';
import { cn } from '@/ui/lib/utils';
import { useState } from 'react';

function PanelTabButton({ id, label, badge }: { id: PanelTab; label: string; badge?: number }) {
    const active = useUI((s) => s.panelTab === id);
    return (
        <button
            onClick={() => useUI.setState({ panelTab: id })}
            className={cn('relative flex h-full items-center gap-1.5 px-1 text-[11.5px] font-medium uppercase tracking-wide transition-colors', active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
            {label}
            {!!badge && <span className="rounded-full bg-muted px-1.5 text-[10px] text-foreground">{badge}</span>}
            <span className={cn('absolute inset-x-0 bottom-0 h-px origin-center bg-foreground/70 transition-[transform,opacity] duration-300 ease-smooth', active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0')} />
        </button>
    );
}

function TerminalToolbar() {
    const sessions = useTerminals((s) => s.sessions);
    const activeId = useTerminals((s) => s.activeId);
    const shells = useTerminals((s) => s.shells);
    return (
        <div className="flex items-center gap-0.5">
            <button title="New Terminal" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => createTerminal()}>
                <Plus className="size-3.5" />
            </button>
            <DropdownMenu onOpenChange={(o) => o && !shells.length && void loadShells()}>
                <DropdownMenuTrigger asChild>
                    <button title="Launch Profile…" className="grid h-6 w-4 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground">
                        <ChevronDown className="size-3" />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuLabel>New terminal with…</DropdownMenuLabel>
                    {shells.map((s) => (
                        <DropdownMenuItem key={s.id} onSelect={() => createTerminal(s.id)}>
                            <SquareTerminal className="size-4" />{s.name}
                        </DropdownMenuItem>
                    ))}
                    {!shells.length && <DropdownMenuItem disabled>Detecting shells…</DropdownMenuItem>}
                </DropdownMenuContent>
            </DropdownMenu>
            {activeId && (
                <button title="Kill Terminal" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => void killTerminal(activeId)}>
                    <Trash2 className="size-3.5" />
                </button>
            )}
            {sessions.length > 1 && <span className="mx-1 h-4 w-px bg-border" />}
        </div>
    );
}

function TerminalArea() {
    const sessions = useTerminals((s) => s.sessions);
    const activeId = useTerminals((s) => s.activeId);
    const visible = useUI((s) => s.panelVisible && s.panelTab === 'terminal');

    useEffect(() => {
        if (visible && sessions.length === 0) {
            void loadShells().then(() => {
                if (useTerminals.getState().sessions.length === 0) createTerminal();
            });
        }
    }, [visible, sessions.length]);

    return (
        <div className="flex h-full min-h-0">
            <div className="relative min-w-0 flex-1">
                {sessions.map((s) => (
                    <TerminalView key={s.id} id={s.id} visible={visible && s.id === activeId} />
                ))}
            </div>
            {sessions.length > 1 && (
                <div className="w-44 shrink-0 overflow-y-auto border-l border-border/60 py-1">
                    {sessions.map((s) => (
                        <div
                            key={s.id}
                            onClick={() => setActiveTerminal(s.id)}
                            className={cn('group/term flex h-6 cursor-default items-center gap-1.5 px-2 text-[12px]', s.id === activeId ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60')}
                        >
                            <SquareTerminal className="size-3.5 shrink-0" />
                            <span className="truncate">{s.title}</span>
                            {s.status === 'exited' && <span className="text-[10px] opacity-60">exited</span>}
                            <button className="ml-auto hidden size-4 place-items-center rounded hover:bg-foreground/10 group-hover/term:grid" onClick={(e) => { e.stopPropagation(); void killTerminal(s.id); }}>
                                <X className="size-3" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

const SEV_ICON = { error: XCircle, warning: AlertTriangle, info: Info } as const;
const SEV_COLOR = { error: 'text-destructive', warning: 'text-warning', info: 'text-info' } as const;

function ProblemsArea() {
    const items = useProblems((s) => s.items);
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
    const grouped = useMemo(() => {
        const m = new Map<string, Problem[]>();
        for (const p of items) m.set(p.path, [...(m.get(p.path) ?? []), p]);
        for (const arr of m.values()) arr.sort((a, b) => (a.severity === b.severity ? a.line - b.line : a.severity === 'error' ? -1 : 1));
        return [...m.entries()];
    }, [items]);
    if (!items.length) return <div className="p-3 text-[13px] text-muted-foreground">No problems have been detected in open files.</div>;
    return (
        <div className="h-full overflow-y-auto py-1">
            {grouped.map(([path, list]) => (
                <div key={path}>
                    <div className="flex h-6 cursor-default items-center gap-1.5 px-2 text-[12.5px] hover:bg-accent/60" onClick={() => setCollapsed((c) => ({ ...c, [path]: !c[path] }))}>
                        <ChevronRight className={cn('size-4 text-muted-foreground transition-transform', !collapsed[path] && 'rotate-90')} />
                        <FileIcon path={path} />
                        <span>{basename(path)}</span>
                        <span className="truncate text-[11px] text-muted-foreground">{relativeToRoot(path)}</span>
                        <span className="rounded-full bg-muted px-1.5 text-[10px]">{list.length}</span>
                    </div>
                    {!collapsed[path] &&
                        list.map((p, i) => {
                            const Icon = SEV_ICON[p.severity];
                            return (
                                <div key={i} className="flex h-6 cursor-default items-center gap-2 pl-9 pr-3 text-[12.5px] hover:bg-accent/60" onClick={() => void openFile(p.path, { line: p.line, column: p.column, endColumn: p.endColumn })}>
                                    <Icon className={cn('size-3.5 shrink-0', SEV_COLOR[p.severity])} />
                                    <span className="truncate">{p.message}</span>
                                    {p.source && <span className="shrink-0 text-[11px] text-muted-foreground">{p.source}{p.code ? `(${p.code})` : ''}</span>}
                                    <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">[Ln {p.line}, Col {p.column}]</span>
                                </div>
                            );
                        })}
                </div>
            ))}
        </div>
    );
}

const LEVEL_COLOR = { info: 'text-info', success: 'text-success', warning: 'text-warning', error: 'text-destructive' } as const;

function OutputArea() {
    const entries = useLog((s) => s.entries);
    useEffect(() => { useLog.getState().markRead(); }, [entries.length]);
    if (!entries.length) return <div className="p-3 text-[13px] text-muted-foreground">No output yet. Notifications and background task messages appear here.</div>;
    return (
        <div className="h-full select-text overflow-y-auto p-2 font-mono text-[12px] leading-5">
            {entries.map((e) => (
                <div key={e.id} className="flex gap-2">
                    <span className="shrink-0 text-muted-foreground">{new Date(e.time).toLocaleTimeString()}</span>
                    <span className={cn('w-14 shrink-0 uppercase', LEVEL_COLOR[e.level])}>[{e.level}]</span>
                    <span className="min-w-0 break-words">
                        {e.title}
                        {e.detail && <span className="text-muted-foreground"> — {e.detail}</span>}
                    </span>
                </div>
            ))}
        </div>
    );
}

export function Panel() {
    const tab = useUI((s) => s.panelTab);
    const maximized = useUI((s) => s.panelMaximized);
    const problems = useProblems((s) => s.items.length);
    return (
        <div className="flex h-full min-h-0 flex-col border-t border-border/60 bg-panel">
            <div className="flex h-9 shrink-0 items-center gap-4 px-3">
                <PanelTabButton id="terminal" label="Terminal" />
                <PanelTabButton id="problems" label="Problems" badge={problems} />
                <PanelTabButton id="output" label="Output" />
                <div className="ml-auto flex items-center gap-0.5">
                    {tab === 'terminal' && <TerminalToolbar />}
                    {tab === 'output' && (
                        <button title="Clear Output" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => useLog.getState().clear()}>
                            <Eraser className="size-3.5" />
                        </button>
                    )}
                    <button title={maximized ? 'Restore Panel Size' : 'Maximize Panel'} className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => useUI.setState({ panelMaximized: !maximized })}>
                        {maximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
                    </button>
                    <button title="Close Panel" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => useUI.setState({ panelVisible: false, panelMaximized: false })}>
                        <X className="size-3.5" />
                    </button>
                </div>
            </div>
            <div className="relative min-h-0 flex-1">
                {/* Terminal stays mounted so buffers survive tab switches. */}
                <div className="absolute inset-0" style={{ display: tab === 'terminal' ? 'block' : 'none' }}><TerminalArea /></div>
                {tab === 'problems' && <div className="h-full animate-fade-in"><ProblemsArea /></div>}
                {tab === 'output' && <div className="h-full animate-fade-in"><OutputArea /></div>}
            </div>
        </div>
    );
}
