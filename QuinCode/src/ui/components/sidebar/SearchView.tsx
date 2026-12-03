/** Find (and replace) in files, results grouped by file with highlighted matches. */
import { useEffect, useMemo, useRef, useState } from 'react';

/** Files rendered per page of results (more load as the list is scrolled). */
const FILE_PAGE = 40;
import { CaseSensitive, ChevronRight, Regex, WholeWord, Replace, ReplaceAll, X, ChevronsDownUp, Loader2 } from 'lucide-react';
import { Input } from '@/ui/components/ui/input';
import { FileIcon } from '@/ui/components/FileIcon';
import { useUI } from '@/ui/store/ui';
import { useWorkspace } from '@/ui/store/workspace';
import { openFile } from '@/ui/store/editor';
import { useSetting } from '@/ui/store/settings';
import { api, SearchResult } from '@/ui/lib/api';
import { basename } from '@/ui/lib/paths';
import { docKey, getDoc } from '@/ui/store/documents';
import { ask } from '@/ui/store/dialogs';
import { notify } from '@/ui/store/notifications';
import { cn } from '@/ui/lib/utils';

function Toggle({ on, onClick, title, children }: { on: boolean; onClick(): void; title: string; children: React.ReactNode }) {
    return (
        <button
            type="button"
            title={title}
            aria-pressed={on}
            onClick={onClick}
            className={cn('grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground', on && 'bg-accent text-foreground ring-1 ring-inset ring-border hover:text-foreground')}
        >
            {children}
        </button>
    );
}

function escapeRegExp(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function SearchView() {
    const root = useWorkspace((s) => s.root);
    const query = useUI((s) => s.searchQuery);
    const focusNonce = useUI((s) => s.searchFocusNonce);
    const searchExclude = useSetting<string[]>('search.exclude');
    const [replace, setReplace] = useState('');
    const [showReplace, setShowReplace] = useState(false);
    const [showDetails, setShowDetails] = useState(false);
    const [include, setInclude] = useState('');
    const [exclude, setExclude] = useState('');
    const [opts, setOpts] = useState({ caseSensitive: false, wholeWord: false, regex: false });
    const [results, setResults] = useState<SearchResult[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
    const inputRef = useRef<HTMLInputElement>(null);
    const seq = useRef(0);

    useEffect(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
    }, [focusNonce]);

    const run = async () => {
        const id = ++seq.current;
        setError(null);
        if (!root || !query.trim()) {
            setResults([]);
            return;
        }
        if (opts.regex) {
            try {
                new RegExp(query);
            } catch (err: any) {
                setError(err.message);
                return;
            }
        }
        setBusy(true);
        try {
            const split = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
            const res = await api.search.query(root, query, {
                mode: 'content',
                ...opts,
                include: split(include),
                exclude: [...split(exclude), ...(searchExclude ?? [])],
                maxResults: 5000,
            });
            if (id === seq.current) setResults(res.filter((r) => r.resultType === 'content'));
        } catch (err: any) {
            if (id === seq.current) setError(err?.message ?? String(err));
        } finally {
            if (id === seq.current) setBusy(false);
        }
    };

    // Debounced live search.
    useEffect(() => {
        const t = setTimeout(run, 250);
        return () => clearTimeout(t);
    }, [query, opts, include, exclude, root, searchExclude]);

    const [shownFiles, setShownFiles] = useState(FILE_PAGE);
    const grouped = useMemo(() => {
        const m = new Map<string, SearchResult[]>();
        for (const r of results) {
            const arr = m.get(r.path) ?? [];
            arr.push(r);
            m.set(r.path, arr);
        }
        return [...m.entries()];
    }, [results]);
    useEffect(() => {
        setShownFiles(FILE_PAGE);
    }, [results]);

    const buildRegex = () => {
        let src = opts.regex ? query : escapeRegExp(query);
        if (opts.wholeWord) src = `\\b${src}\\b`;
        return new RegExp(src, opts.caseSensitive ? 'g' : 'gi');
    };

    const replaceInFiles = async (paths: string[]) => {
        if (!paths.length) return;
        const count = results.filter((r) => paths.includes(r.path)).length;
        const choice = await ask({
            title: `Replace ${count} occurrence${count === 1 ? '' : 's'} in ${paths.length} file${paths.length === 1 ? '' : 's'}?`,
            description: `"${query}" → "${replace}"`,
            actions: [{ value: 'cancel', label: 'Cancel', variant: 'outline' }, { value: 'ok', label: 'Replace', variant: 'default' }],
            cancelValue: 'cancel',
        });
        if (choice !== 'ok') return;
        const re = buildRegex();
        let changed = 0;
        for (const p of paths) {
            try {
                const doc = getDoc(docKey(p));
                if (doc) {
                    // Open document: apply as an undoable edit, the user saves it.
                    const text = doc.model.getValue();
                    const next = text.replace(re, replace);
                    if (next !== text) {
                        doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: next }], () => null);
                        changed++;
                    }
                } else {
                    const res = await api.fs.readText(p);
                    if (!res.ok) continue;
                    const next = res.content.replace(re, replace);
                    if (next !== res.content) {
                        await api.fs.writeText(p, next, { eol: res.eol, bom: res.bom });
                        changed++;
                    }
                }
            } catch (err: any) {
                notify.error(`Replace failed in ${basename(p)}`, err?.message);
            }
        }
        notify.success(`Replaced in ${changed} file${changed === 1 ? '' : 's'}`);
        void run();
    };

    if (!root) return <div className="p-4 text-[13px] text-muted-foreground">Open a folder to search its files.</div>;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-9 shrink-0 items-center pl-3 pr-1.5">
                <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Search</span>
                <button title="Collapse All" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setCollapsed(Object.fromEntries(grouped.map(([p]) => [p, true])))}>
                    <ChevronsDownUp className="size-3.5" />
                </button>
                <button title="Clear" className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => { useUI.setState({ searchQuery: '' }); setReplace(''); }}>
                    <X className="size-3.5" />
                </button>
            </div>
            <div className="flex gap-1 px-2 pb-2">
                <button title="Toggle Replace" className="grid w-5 shrink-0 place-items-start pt-1.5 text-muted-foreground hover:text-foreground" onClick={() => setShowReplace((v) => !v)}>
                    <ChevronRight className={cn('size-4 transition-transform', showReplace && 'rotate-90')} />
                </button>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="relative">
                        <Input
                            ref={inputRef}
                            value={query}
                            placeholder="Search"
                            spellCheck={false}
                            onChange={(e) => useUI.setState({ searchQuery: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && void run()}
                            className={cn('h-7 pr-[78px] text-[13px]', error && 'border-destructive')}
                        />
                        <div className="absolute right-1 top-0.5 flex">
                            <Toggle on={opts.caseSensitive} title="Match Case" onClick={() => setOpts((o) => ({ ...o, caseSensitive: !o.caseSensitive }))}><CaseSensitive className="size-4" /></Toggle>
                            <Toggle on={opts.wholeWord} title="Match Whole Word" onClick={() => setOpts((o) => ({ ...o, wholeWord: !o.wholeWord }))}><WholeWord className="size-4" /></Toggle>
                            <Toggle on={opts.regex} title="Use Regular Expression" onClick={() => setOpts((o) => ({ ...o, regex: !o.regex }))}><Regex className="size-4" /></Toggle>
                        </div>
                    </div>
                    {showReplace && (
                        <div className="relative">
                            <Input value={replace} placeholder="Replace" spellCheck={false} onChange={(e) => setReplace(e.target.value)} className="h-7 pr-8 text-[13px]" />
                            <div className="absolute right-1 top-0.5">
                                <Toggle on={false} title="Replace All" onClick={() => void replaceInFiles(grouped.map(([p]) => p))}><ReplaceAll className="size-4" /></Toggle>
                            </div>
                        </div>
                    )}
                    <button className="self-end text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setShowDetails((v) => !v)}>{showDetails ? 'Hide' : 'Show'} filters</button>
                    {showDetails && (
                        <>
                            <Input value={include} placeholder="files to include (e.g. src/**, *.ts)" onChange={(e) => setInclude(e.target.value)} className="h-7 text-[12px]" />
                            <Input value={exclude} placeholder="files to exclude" onChange={(e) => setExclude(e.target.value)} className="h-7 text-[12px]" />
                        </>
                    )}
                </div>
            </div>
            <div className="flex items-center gap-2 px-3 pb-1 text-[11.5px] text-muted-foreground">
                {busy && <Loader2 className="size-3 animate-spin" />}
                {error ? <span className="text-destructive">{error}</span> : query && !busy && <span>{results.length >= 5000 ? '5000+' : results.length} results in {grouped.length} files</span>}
            </div>
            <div
                className="min-h-0 flex-1 overflow-y-auto pb-6"
                onScroll={(e) => {
                    // Render results in pages: thousands of highlighted rows at once stall the UI.
                    const el = e.currentTarget;
                    if (shownFiles < grouped.length && el.scrollTop + el.clientHeight > el.scrollHeight - 600) setShownFiles((n) => n + FILE_PAGE);
                }}
            >
                {grouped.slice(0, shownFiles).map(([path, matches]) => (
                    <div key={path}>
                        <div
                            className="group/file flex h-[var(--row-h)] cursor-default items-center gap-1.5 pl-2 pr-2 text-[13px] hover:bg-accent/60"
                            onClick={() => setCollapsed((c) => ({ ...c, [path]: !c[path] }))}
                            title={path}
                        >
                            <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', !collapsed[path] && 'rotate-90')} />
                            <FileIcon path={path} />
                            <span className="truncate">{basename(path)}</span>
                            <span className="truncate text-[11px] text-muted-foreground">{matches[0].relativePath.slice(0, Math.max(0, matches[0].relativePath.length - basename(path).length - 1))}</span>
                            <span className="ml-auto rounded-full bg-muted px-1.5 text-[10.5px] text-muted-foreground group-hover/file:hidden">{matches.length}</span>
                            {showReplace && (
                                <button title="Replace in file" className="ml-auto hidden size-5 place-items-center rounded hover:bg-accent group-hover/file:grid" onClick={(e) => { e.stopPropagation(); void replaceInFiles([path]); }}>
                                    <Replace className="size-3.5" />
                                </button>
                            )}
                        </div>
                        {!collapsed[path] &&
                            matches.map((m, i) => {
                                const pre = m.preview ?? '';
                                const s = m.matchStart ?? 0;
                                const e = m.matchEnd ?? s;
                                return (
                                    <div
                                        key={i}
                                        className="flex h-[var(--row-h)] cursor-default items-center gap-2 pl-9 pr-2 text-[12.5px] text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                                        onClick={() => void openFile(path, { preview: true, line: m.line, column: m.column, endColumn: (m.column ?? 1) + (e - s) })}
                                        onDoubleClick={() => void openFile(path, { preview: false, line: m.line, column: m.column, endColumn: (m.column ?? 1) + (e - s) })}
                                    >
                                        <span className="truncate whitespace-pre font-mono text-[12px]">
                                            {pre.slice(0, s)}
                                            {showReplace && replace ? (
                                                <>
                                                    <span className="bg-destructive/30 line-through">{pre.slice(s, e)}</span>
                                                    <span className="bg-success/30">{replace}</span>
                                                </>
                                            ) : (
                                                <mark className="qc-match">{pre.slice(s, e)}</mark>
                                            )}
                                            {pre.slice(e)}
                                        </span>
                                        <span className="ml-auto shrink-0 text-[10.5px] opacity-60">{m.line}</span>
                                    </div>
                                );
                            })}
                    </div>
                ))}
                {shownFiles < grouped.length && (
                    <button className="mx-3 mt-1 h-6 w-[calc(100%-1.5rem)] rounded text-[11.5px] text-muted-foreground hover:bg-accent/60 hover:text-foreground" onClick={() => setShownFiles((n) => n + FILE_PAGE * 2)}>
                        Show more ({grouped.length - shownFiles} more files)
                    </button>
                )}
            </div>
        </div>
    );
}
