import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, Cpu, MemoryStick, XCircle, Zap, FolderOpen, Keyboard } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { useUI, showPanel } from '@/ui/store/ui';
import { useActiveTab } from '@/ui/store/editor';
import { getDoc, setDocumentEol, setDocumentLanguage, useDocs } from '@/ui/store/documents';
import { useSetting } from '@/ui/store/settings';
import { useWorkspace } from '@/ui/store/workspace';
import { useLog } from '@/ui/store/notifications';
import { useKeybindingState } from '@/ui/commands/keybindings';
import { formatKeybinding } from '@/ui/lib/platform';
import { isTextKind, ViewerKind, LANGUAGE_LABELS } from '@/ui/lib/file-types';
import { executeCommand } from '@/ui/commands/registry';
import { api } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';

function Item({ children, onClick, title, className }: { children: React.ReactNode; onClick?: () => void; title?: string; className?: string }) {
    return (
        <button title={title} onClick={onClick} className={cn('flex h-full items-center gap-1.5 rounded px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground', !onClick && 'pointer-events-none', className)}>
            {children}
        </button>
    );
}

function SystemStats() {
    const showCpu = useSetting<boolean>('statusBar.cpu');
    const showMem = useSetting<boolean>('statusBar.memory');
    const [stats, setStats] = useState<{ cpuPercent: number; memPercent: number; memUsed: number; memTotal: number } | null>(null);
    useEffect(() => {
        if (!showCpu && !showMem) return;
        let alive = true;
        const tick = () => api.system.stats().then((s) => alive && setStats(s)).catch(() => undefined);
        tick();
        const t = setInterval(() => document.visibilityState === 'visible' && tick(), 3000);
        return () => { alive = false; clearInterval(t); };
    }, [showCpu, showMem]);
    if (!stats) return null;
    const gb = (b: number) => (b / 1024 ** 3).toFixed(1);
    return (
        <>
            {showCpu && <Item title="CPU usage"><Cpu className="size-3.5" />{Math.round(stats.cpuPercent)}%</Item>}
            {showMem && <Item title={`${gb(stats.memUsed)} / ${gb(stats.memTotal)} GB`}><MemoryStick className="size-3.5" />{Math.round(stats.memPercent)}%</Item>}
        </>
    );
}

function LineCount() {
    const show = useSetting<boolean>('statusBar.lineCount');
    const root = useWorkspace((s) => s.root);
    const [n, setN] = useState<number | null>(null);
    useEffect(() => {
        setN(null);
        if (!show || !root) return;
        let alive = true;
        const t = setTimeout(() => api.system.lineCount(root).then((c) => alive && setN(c)).catch(() => undefined), 1500);
        return () => { alive = false; clearTimeout(t); };
    }, [show, root]);
    if (n === null) return null;
    return <Item title="Lines of code in workspace">{n.toLocaleString()} LOC</Item>;
}

const COMMON_LANGS = ['plaintext', 'typescript', 'javascript', 'json', 'markdown', 'html', 'css', 'python', 'csharp', 'cpp', 'rust', 'go', 'lua', 'shell', 'yaml', 'xml'];

export function StatusBar() {
    const tab = useActiveTab();
    useDocs((s) => s.revision);
    const cursor = useUI((s) => s.cursor);
    const problems = useUI((s) => s.problems);
    const chord = useKeybindingState((s) => s.chordPrefix);
    const unread = useLog((s) => s.unread);
    const root = useWorkspace((s) => s.root);
    const indexing = useWorkspace((s) => s.indexing);
    const nativeSearch = useWorkspace((s) => s.nativeSearch);
    const tabSize = useSetting<number>('editor.tabSize');
    const insertSpaces = useSetting<boolean>('editor.insertSpaces');
    const show = {
        cursor: useSetting<boolean>('statusBar.cursor'),
        indent: useSetting<boolean>('statusBar.indentation'),
        enc: useSetting<boolean>('statusBar.encoding'),
        lang: useSetting<boolean>('statusBar.language'),
        problems: useSetting<boolean>('statusBar.problems'),
    };
    const isText = !!tab && isTextKind(tab.kind as ViewerKind);
    const doc = isText ? getDoc(tab!.key) : undefined;
    const lang = doc?.model.getLanguageId();
    const opts = doc?.model.getOptions();

    return (
        <footer className="flex h-6 shrink-0 select-none items-center gap-0.5 border-t border-border/60 bg-statusbar px-1 text-[11.5px]">
            {root ? (
                <Item onClick={() => void executeCommand('workbench.showExplorer')} title="Workspace"><FolderOpen className="size-3.5" />{useWorkspace.getState().name}</Item>
            ) : (
                <Item onClick={() => void executeCommand('file.openFolder')}><FolderOpen className="size-3.5" />Open Folder</Item>
            )}
            {show.problems && (
                <Item onClick={() => showPanel('problems')} title="Problems">
                    <XCircle className={cn('size-3.5', problems.errors && 'text-destructive')} />{problems.errors}
                    <AlertTriangle className={cn('ml-1 size-3.5', problems.warnings && 'text-warning')} />{problems.warnings}
                </Item>
            )}
            {indexing && <Item><Zap className="size-3.5 animate-pulse text-primary" />Indexing…</Item>}
            {!indexing && root && <Item title={nativeSearch ? 'Native (Rust) search engine' : 'JavaScript search fallback'}><Zap className={cn('size-3.5', nativeSearch ? 'text-success' : 'text-muted-foreground')} />{nativeSearch ? 'Native' : 'JS'}</Item>}
            {chord && <Item className="text-foreground"><Keyboard className="size-3.5" />({formatKeybinding(chord).join('')}) was pressed. Waiting for second key…</Item>}

            <div className="ml-auto flex h-full items-center gap-0.5">
                <SystemStats />
                <LineCount />
                {isText && show.cursor && (
                    <Item onClick={() => void executeCommand('editor.goToLine')} title="Go to Line">
                        Ln {cursor.line}, Col {cursor.column}{cursor.selected ? ` (${cursor.selected} selected)` : ''}{cursor.selections > 1 ? ` · ${cursor.selections} cursors` : ''}
                    </Item>
                )}
                {isText && show.indent && opts && <Item title="Indentation">{insertSpaces ? 'Spaces' : 'Tab Size'}: {opts.tabSize ?? tabSize}</Item>}
                {isText && show.enc && doc && (
                    <>
                        <Item title="Encoding">UTF-8{doc.bom ? ' with BOM' : ''}</Item>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button className="flex h-full items-center rounded px-2 text-muted-foreground hover:bg-accent hover:text-foreground">{doc.eol}</button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuLabel>Line Endings</DropdownMenuLabel>
                                <DropdownMenuItem onSelect={() => setDocumentEol(doc.key, 'LF')}>LF (\n)</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setDocumentEol(doc.key, 'CRLF')}>CRLF (\r\n)</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
                {isText && show.lang && doc && lang && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button className="flex h-full items-center rounded px-2 text-muted-foreground hover:bg-accent hover:text-foreground">{LANGUAGE_LABELS[lang] ?? lang}</button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-h-80 overflow-auto">
                            <DropdownMenuLabel>Language Mode</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {COMMON_LANGS.map((l) => (
                                <DropdownMenuItem key={l} onSelect={() => setDocumentLanguage(doc.key, l)}>{LANGUAGE_LABELS[l] ?? l}</DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                {tab && !isText && <Item>{tab.kind.toUpperCase()}</Item>}
                <Item onClick={() => { useLog.getState().markRead(); showPanel('output'); }} title="Notifications">
                    <Bell className={cn('size-3.5', unread > 0 && 'text-warning')} />{unread > 0 ? unread : ''}
                </Item>
            </div>
        </footer>
    );
}
