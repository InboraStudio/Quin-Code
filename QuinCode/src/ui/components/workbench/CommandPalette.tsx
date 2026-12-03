/**
 * Quick open / command palette (cmdk).
 *   (no prefix)  files          >  commands
 *   :line[:col]  go to line     @  symbols in file     #  symbols in workspace
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Command as Cmdk } from 'cmdk';
import { CornerDownLeft, FileText, Hash, Search, Terminal as TermIcon, AtSign } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/ui/components/ui/dialog';
import { closePalette, useUI } from '@/ui/store/ui';
import { allCommands, executeCommand, isEnabled, useCommandsVersion } from '@/ui/commands/registry';
import { bindingFor } from '@/ui/commands/keybindings';
import { formatKeybinding } from '@/ui/lib/platform';
import { useWorkspace } from '@/ui/store/workspace';
import { activeTab, openFile, revealIn, useEditor } from '@/ui/store/editor';
import { getDoc } from '@/ui/store/documents';
import { api, SearchResult } from '@/ui/lib/api';
import { basename } from '@/ui/lib/paths';
import { fuzzy, highlightRuns } from '@/ui/lib/fuzzy';
import { isTextKind, ViewerKind } from '@/ui/lib/file-types';
import { FileIcon } from '@/ui/components/FileIcon';
import { markdownSymbols, regexSymbols, OutlineSymbol } from '@/ui/components/sidebar/OutlineView';
import { cn } from '@/ui/lib/utils';

const RECENT_KEY = 'quincode.recentCommands';
function recentCommands(): string[] {
    try {
        return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    } catch {
        return [];
    }
}
function pushRecentCommand(id: string) {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentCommands().filter((x) => x !== id)].slice(0, 8)));
}

type Mode = 'files' | 'commands' | 'line' | 'symbols' | 'workspaceSymbols';
function modeOf(q: string): Mode {
    if (q.startsWith('>')) return 'commands';
    if (q.startsWith(':')) return 'line';
    if (q.startsWith('@')) return 'symbols';
    if (q.startsWith('#')) return 'workspaceSymbols';
    return 'files';
}

function Highlighted({ text, indices }: { text: string; indices: number[] }) {
    return (
        <>
            {highlightRuns(text, indices).map((r, i) =>
                r.hit ? <span key={i} className="font-semibold text-foreground">{r.text}</span> : <span key={i}>{r.text}</span>,
            )}
        </>
    );
}

function Keys({ id }: { id: string }) {
    const b = bindingFor(id);
    if (!b) return null;
    return (
        <span className="ml-auto flex shrink-0 gap-1">
            {formatKeybinding(b).map((k, i) => (
                <kbd key={i} className="rounded border border-border bg-muted px-1.5 font-sans text-[10.5px] text-muted-foreground">{k}</kbd>
            ))}
        </span>
    );
}

function flatten(symbols: OutlineSymbol[], parent = ''): (OutlineSymbol & { container: string })[] {
    return symbols.flatMap((s) => [{ ...s, container: parent }, ...flatten(s.children, s.name)]);
}

const itemCls = 'flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground';

export function CommandPalette() {
    const open = useUI((s) => s.palette !== null);
    const initial = useUI((s) => s.paletteQuery);
    const paletteMode = useUI((s) => s.palette);
    const [q, setQ] = useState('');
    const root = useWorkspace((s) => s.root);
    useCommandsVersion((s) => s.v);
    const [fileResults, setFileResults] = useState<SearchResult[]>([]);
    const [wsSymbols, setWsSymbols] = useState<SearchResult[]>([]);
    const [docSymbols, setDocSymbols] = useState<(OutlineSymbol & { container: string })[]>([]);
    const searchSeq = useRef(0);

    useEffect(() => {
        if (!open) return;
        setQ(paletteMode === 'commands' ? '>' + initial.replace(/^>/, '') : initial);
    }, [open, paletteMode, initial]);

    const mode = modeOf(q);
    const term = mode === 'files' ? q.trim() : q.slice(1).trim();

    // Files & workspace symbols via the search engine.
    useEffect(() => {
        if (!open || !root || (mode !== 'files' && mode !== 'workspaceSymbols')) return;
        const id = ++searchSeq.current;
        if (mode === 'files' && !term) {
            setFileResults([]);
            return;
        }
        const t = setTimeout(async () => {
            try {
                const res = await api.search.query(root, term, { mode: mode === 'files' ? 'files' : 'symbols', maxResults: 60 });
                if (id !== searchSeq.current) return;
                if (mode === 'files') setFileResults(res.filter((r) => r.resultType === 'file'));
                else setWsSymbols(res.filter((r) => r.resultType === 'symbol'));
            } catch {
                /* ignore */
            }
        }, 60);
        return () => clearTimeout(t);
    }, [open, root, mode, term]);

    // Symbols in the current document.
    useEffect(() => {
        if (!open || mode !== 'symbols') return;
        const tab = activeTab();
        const doc = tab && isTextKind(tab.kind as ViewerKind) ? getDoc(tab.key) : undefined;
        if (!doc) return setDocSymbols([]);
        const lang = doc.model.getLanguageId();
        (async () => {
            let syms: OutlineSymbol[];
            if (lang === 'typescript' || lang === 'javascript') {
                const monaco = await import('monaco-editor');
                try {
                    const getWorker = lang === 'typescript' ? monaco.languages.typescript.getTypeScriptWorker : monaco.languages.typescript.getJavaScriptWorker;
                    const worker = await (await getWorker())(doc.model.uri);
                    const tree: any = await worker.getNavigationTree(doc.model.uri.toString());
                    const conv = (n: any): OutlineSymbol => {
                        const pos = doc.model.getPositionAt(n.spans?.[0]?.start ?? 0);
                        return { name: n.text, kind: n.kind, line: pos.lineNumber, column: pos.column, children: (n.childItems ?? []).map(conv) };
                    };
                    syms = (tree?.childItems ?? []).map(conv);
                } catch {
                    syms = regexSymbols(doc.model.getValue());
                }
            } else syms = lang === 'markdown' ? markdownSymbols(doc.model.getValue()) : regexSymbols(doc.model.getValue());
            setDocSymbols(flatten(syms).filter((s) => s.kind !== 'alias'));
        })();
    }, [open, mode]);

    // Recently used files: open tabs (MRU) first.
    const recentFiles = useMemo(() => {
        if (!open) return [];
        const s = useEditor.getState();
        const seen = new Set<string>();
        const out: string[] = [];
        for (const g of s.groups) for (const id of g.mru) {
            const t = g.tabs.find((x) => x.id === id);
            if (t?.path && !seen.has(t.path)) { seen.add(t.path); out.push(t.path); }
        }
        return out.slice(0, 12);
    }, [open]);

    const commandItems = useMemo(() => {
        if (mode !== 'commands') return [];
        const cmds = allCommands().filter((c) => !c.hidden && isEnabled(c));
        if (!term) {
            const recent = recentCommands();
            const rank = (id: string) => { const i = recent.indexOf(id); return i < 0 ? 999 : i; };
            return cmds
                .map((c) => ({ c, indices: [] as number[], recent: recent.includes(c.id) }))
                .sort((a, b) => rank(a.c.id) - rank(b.c.id) || `${a.c.category}${a.c.title}`.localeCompare(`${b.c.category}${b.c.title}`));
        }
        return cmds
            .map((c) => {
                const label = `${c.category}: ${c.title}`;
                const m = fuzzy(term, label) ?? fuzzy(term, c.id);
                return m ? { c, indices: fuzzy(term, label)?.indices ?? [], score: m.score, recent: false } : null;
            })
            .filter(Boolean)
            .sort((a, b) => b!.score - a!.score)
            .slice(0, 80) as { c: ReturnType<typeof allCommands>[number]; indices: number[]; recent: boolean }[];
    }, [mode, term]);

    const close = () => {
        closePalette();
        setQ('');
    };

    const runCommand = (id: string) => {
        close();
        pushRecentCommand(id);
        setTimeout(() => void executeCommand(id), 0);
    };

    const lineTarget = useMemo(() => {
        if (mode !== 'line') return null;
        const m = /^(\d+)(?::(\d+))?$/.exec(term);
        const tab = activeTab();
        const doc = tab && isTextKind(tab.kind as ViewerKind) ? getDoc(tab.key) : undefined;
        if (!doc || !tab) return { error: 'Open a text file to go to a line.' };
        const lines = doc.model.getLineCount();
        if (!m) return { hint: `Type a line number between 1 and ${lines}. Use :line:column to go to a column.` };
        const line = Math.min(Number(m[1]), lines);
        return { line, column: m[2] ? Number(m[2]) : 1, tabId: tab.id, lines };
    }, [mode, term]);

    const filteredSymbols = useMemo(() => {
        if (mode !== 'symbols') return [];
        return docSymbols
            .map((s) => ({ s, m: fuzzy(term, s.name) }))
            .filter((x) => x.m)
            .sort((a, b) => (term ? b.m!.score - a.m!.score : a.s.line - b.s.line))
            .slice(0, 200);
    }, [mode, term, docSymbols]);

    const placeholder = {
        files: root ? 'Search files by name (append : to go to a line, > for commands)' : 'Type > to run a command',
        commands: 'Type a command',
        line: 'Go to line',
        symbols: 'Go to symbol in editor',
        workspaceSymbols: 'Go to symbol in workspace',
    }[mode];

    return (
        <Dialog open={open} onOpenChange={(o) => !o && close()}>
            <DialogContent showCloseButton={false} className="top-[10%] max-w-[640px] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[640px]">
                <DialogTitle className="sr-only">Command Palette</DialogTitle>
                <DialogDescription className="sr-only">Search files, commands and symbols</DialogDescription>
                <Cmdk shouldFilter={false} loop className="flex flex-col" onKeyDown={(e) => e.key === 'Escape' && close()}>
                    <div className="flex h-11 items-center gap-2 border-b border-border px-3">
                        {mode === 'commands' ? <TermIcon className="size-4 text-muted-foreground" /> : mode === 'symbols' ? <AtSign className="size-4 text-muted-foreground" /> : mode === 'workspaceSymbols' ? <Hash className="size-4 text-muted-foreground" /> : <Search className="size-4 text-muted-foreground" />}
                        <Cmdk.Input autoFocus value={q} onValueChange={setQ} placeholder={placeholder} className="h-full flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground" />
                    </div>
                    <Cmdk.List className="max-h-[min(60vh,460px)] overflow-y-auto overflow-x-hidden p-1.5">
                        {mode === 'commands' && (
                            <>
                                <Cmdk.Empty className="px-3 py-6 text-center text-[13px] text-muted-foreground">No matching commands</Cmdk.Empty>
                                {commandItems.map(({ c, indices, recent }) => (
                                    <Cmdk.Item key={c.id} value={c.id} onSelect={() => runCommand(c.id)} className={itemCls}>
                                        <span className="min-w-0 truncate">
                                            <Highlighted text={`${c.category}: ${c.title}`} indices={indices} />
                                        </span>
                                        {recent && !term && <span className="text-[10.5px] text-muted-foreground">recently used</span>}
                                        <Keys id={c.id} />
                                    </Cmdk.Item>
                                ))}
                            </>
                        )}

                        {mode === 'files' && (
                            <>
                                {!root && (
                                    <Cmdk.Item value="open-folder" onSelect={() => runCommand('file.openFolder')} className={itemCls}>Open Folder…<Keys id="file.openFolder" /></Cmdk.Item>
                                )}
                                {root && !term && recentFiles.length > 0 && (
                                    <Cmdk.Group heading="Recently opened" className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted-foreground">
                                        {recentFiles.map((p) => (
                                            <Cmdk.Item key={p} value={p} onSelect={() => { close(); void openFile(p); }} className={itemCls}>
                                                <FileIcon path={p} />
                                                <span className="truncate">{basename(p)}</span>
                                                <span className="truncate text-[11.5px] text-muted-foreground">{p}</span>
                                            </Cmdk.Item>
                                        ))}
                                    </Cmdk.Group>
                                )}
                                {root && term && fileResults.length === 0 && <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">No matching files</div>}
                                {fileResults.map((r) => {
                                    const m = fuzzy(term, r.name);
                                    return (
                                        <Cmdk.Item key={r.path} value={r.path} onSelect={() => { close(); void openFile(r.path); }} className={itemCls}>
                                            <FileIcon path={r.path} />
                                            <span className="shrink-0"><Highlighted text={r.name} indices={m?.indices ?? []} /></span>
                                            <span className="truncate text-[11.5px] text-muted-foreground">{r.relativePath}</span>
                                        </Cmdk.Item>
                                    );
                                })}
                                {root && !term && (
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 px-2.5 pb-1 pt-2 text-[11.5px] text-muted-foreground">
                                        <span><b className="text-foreground">&gt;</b> commands</span>
                                        <span><b className="text-foreground">:</b> go to line</span>
                                        <span><b className="text-foreground">@</b> symbols in file</span>
                                        <span><b className="text-foreground">#</b> workspace symbols</span>
                                    </div>
                                )}
                            </>
                        )}

                        {mode === 'line' && lineTarget && (
                            'line' in lineTarget ? (
                                <Cmdk.Item value="goto" onSelect={() => { close(); revealIn(lineTarget.tabId!, lineTarget.line!, lineTarget.column); }} className={itemCls}>
                                    <CornerDownLeft className="size-4 text-muted-foreground" />
                                    Go to line {lineTarget.line}{(lineTarget.column ?? 1) > 1 ? `, column ${lineTarget.column}` : ''}
                                    <span className="ml-auto text-[11.5px] text-muted-foreground">of {lineTarget.lines}</span>
                                </Cmdk.Item>
                            ) : (
                                <div className={cn('px-3 py-4 text-[13px]', 'error' in lineTarget ? 'text-destructive' : 'text-muted-foreground')}>{'error' in lineTarget ? lineTarget.error : lineTarget.hint}</div>
                            )
                        )}

                        {mode === 'symbols' && (
                            <>
                                {filteredSymbols.length === 0 && <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">No symbols</div>}
                                {filteredSymbols.map(({ s, m }, i) => (
                                    <Cmdk.Item key={i} value={`${s.name}-${i}`} onSelect={() => { const t = activeTab(); close(); if (t) revealIn(t.id, s.line, s.column); }} className={itemCls}>
                                        <AtSign className="size-3.5 text-muted-foreground" />
                                        <span className="truncate"><Highlighted text={s.name} indices={m!.indices} /></span>
                                        <span className="truncate text-[11.5px] text-muted-foreground">{s.container}</span>
                                        <span className="ml-auto text-[11px] text-muted-foreground">{s.kind} · {s.line}</span>
                                    </Cmdk.Item>
                                ))}
                            </>
                        )}

                        {mode === 'workspaceSymbols' && (
                            <>
                                {!term && <div className="px-3 py-4 text-[13px] text-muted-foreground">Type the name of a class, function or variable.</div>}
                                {term && wsSymbols.length === 0 && <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">No matching symbols</div>}
                                {wsSymbols.map((r, i) => (
                                    <Cmdk.Item key={`${r.path}:${r.line}:${i}`} value={`${r.path}:${r.line}:${i}`} onSelect={() => { close(); void openFile(r.path, { line: r.line, column: r.column }); }} className={itemCls}>
                                        <FileText className="size-3.5 text-muted-foreground" />
                                        <span className="truncate">{r.name}</span>
                                        <span className="truncate text-[11.5px] text-muted-foreground">{r.relativePath}:{r.line}</span>
                                        {r.kind && <span className="ml-auto text-[11px] text-muted-foreground">{r.kind}</span>}
                                    </Cmdk.Item>
                                ))}
                            </>
                        )}
                    </Cmdk.List>
                </Cmdk>
            </DialogContent>
        </Dialog>
    );
}
