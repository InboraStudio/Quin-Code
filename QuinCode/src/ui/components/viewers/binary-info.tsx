/**
 * "Info" mode of the disassembly pane: a navigator over the file's dump views (headers,
 * sections, imports, exports, strings, types, debug data, resources). Everything is computed in
 * the main process (`api.disasm.info` / `strings`); rows link to the hex view (click) and to
 * code / cross references (double-click).
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { api, type DisasmInfo, type InfoExport, type InfoGroup, type InfoImport, type InfoResource, type InfoSection, type InfoString, type InfoType } from '@/ui/lib/api';
import { cn } from '@/ui/lib/utils';
import { hexAddr } from './binary-disasm';
import { VTable, type Column } from './binary-table';
import { errorMessage, formatBytes, Spinner } from './shared';

type OkInfo = Extract<DisasmInfo, { ok: true }>;
export type InfoTab = 'headers' | 'sections' | 'imports' | 'exports' | 'strings' | 'types' | 'debug' | 'resources';

const TABS: { id: InfoTab; label: string }[] = [
    { id: 'headers', label: 'Headers' },
    { id: 'sections', label: 'Sections' },
    { id: 'imports', label: 'Imports' },
    { id: 'exports', label: 'Exports' },
    { id: 'strings', label: 'Strings' },
    { id: 'types', label: 'Types' },
    { id: 'debug', label: 'Debug' },
    { id: 'resources', label: 'Resources' },
];

export interface InfoActions {
    /** Select a file range in the hex view. */
    selectRange(offset: number, length: number): void;
    /** Select by virtual address (maps to the file offset). */
    selectVa(address: number, length: number): void;
    /** Open code at an address (function or instruction). */
    goTo(address: number): void;
    /** Show cross references to an address. */
    xrefs(address: number, title: string): void;
    isFunction(address: number): boolean;
}

export function InfoView({ path, reload, active, tab, onTab, actions }: { path: string; reload: number; active: boolean; tab: InfoTab; onTab(t: InfoTab): void; actions: InfoActions }) {
    const [info, setInfo] = useState<DisasmInfo | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!active) return;
        let alive = true;
        setInfo(null);
        setError(null);
        api.disasm
            .info(path)
            .then((i) => alive && setInfo(i))
            .catch((e) => alive && setError(errorMessage(e)));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path, reload, active && 1]);

    if (error) return <div className="p-4 text-[12px] text-muted-foreground">{error}</div>;
    if (!info) return <Spinner label="Reading headers…" />;
    if (!info.ok) return <div className="p-4 text-[12px] text-muted-foreground">{info.reason}</div>;
    const counts: Partial<Record<InfoTab, number>> = {
        sections: info.sections.length,
        imports: info.imports.length,
        exports: info.exports.length,
        types: info.types.length,
        resources: info.resources.length,
        debug: info.debug.length + (info.rich ? 1 : 0),
    };
    return (
        <div className="flex h-full min-w-0">
            <nav className="flex w-36 shrink-0 flex-col gap-px border-r border-border/60 bg-panel p-1.5 text-[12px]">
                <div className="truncate px-2 pt-0.5 pb-1.5 text-[11px] text-muted-foreground" title={info.format}>
                    {info.format}
                </div>
                {TABS.map((t) => (
                    <button
                        key={t.id}
                        onClick={() => onTab(t.id)}
                        className={cn('flex h-6 items-center justify-between rounded-[5px] px-2 text-left transition-colors duration-150 ease-soft', tab === t.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground')}
                    >
                        <span>{t.label}</span>
                        {counts[t.id] != null && <span className="text-[10.5px] text-muted-foreground/80 tabular-nums">{counts[t.id]}</span>}
                    </button>
                ))}
            </nav>
            <div key={tab} className="flex min-w-0 flex-1 animate-fade-in flex-col">
                {tab === 'headers' && <Groups groups={info.headers} actions={actions} />}
                {tab === 'sections' && <Sections sections={info.sections} actions={actions} />}
                {tab === 'imports' && <Imports imports={info.imports} libraries={info.libraries} actions={actions} />}
                {tab === 'exports' && <Exports exports={info.exports} actions={actions} />}
                {tab === 'strings' && <Strings path={path} reload={reload} actions={actions} />}
                {tab === 'types' && <Types types={info.types} actions={actions} />}
                {tab === 'debug' && <Groups groups={[...info.debug, ...(info.rich ? [info.rich] : [])]} actions={actions} empty="No debug directory or Rich header." />}
                {tab === 'resources' && <Resources resources={info.resources} actions={actions} />}
                {info.warnings.map((w) => (
                    <div key={w} className="border-t border-border/60 px-3 py-1 text-[11px] text-warning">
                        {w}
                    </div>
                ))}
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ shared bits

function SearchBox({ value, onChange, placeholder, children }: { value: string; onChange(v: string): void; placeholder: string; children?: React.ReactNode }) {
    return (
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border/60 px-3">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-full min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground/70" />
            {children}
        </div>
    );
}

const hx = (n: number | null | undefined) => (n == null ? '' : hexAddr(n));

function useFilter<T>(rows: T[], query: string, text: (r: T) => string) {
    return useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter((r) => text(r).toLowerCase().includes(q));
    }, [rows, query, text]);
}

// ------------------------------------------------------------------ headers / debug

function Groups({ groups, actions, empty }: { groups: InfoGroup[]; actions: InfoActions; empty?: string }) {
    const [sel, setSel] = useState<string | null>(null);
    if (!groups.length) return <div className="p-4 text-[12px] text-muted-foreground">{empty ?? 'Nothing here.'}</div>;
    return (
        <div className="min-h-0 flex-1 overflow-auto pb-4 text-[11.5px]">
            {groups.map((g, gi) => (
                <section key={gi} className="border-b border-border/60 last:border-b-0">
                    <div className="sticky top-0 z-10 flex h-7 items-center bg-panel px-3 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{g.title}</div>
                    {g.fields && (
                        <div className="grid grid-cols-[minmax(10rem,auto)_minmax(0,1fr)_auto] gap-x-4 px-1">
                            {g.fields.map((f, i) => {
                                const id = `${gi}:${i}`;
                                return (
                                    <div
                                        key={i}
                                        className={cn('col-span-3 grid grid-cols-subgrid items-baseline rounded-[4px] px-2 py-[2px] transition-colors duration-100 ease-soft', sel === id ? 'bg-accent' : 'hover:bg-accent/45')}
                                        onClick={() => {
                                            setSel(id);
                                            if (f.offset != null) actions.selectRange(f.offset, f.size ?? 1);
                                        }}
                                        title={f.note}
                                    >
                                        <span className="truncate text-muted-foreground">{f.name}</span>
                                        <span className="font-mono text-[11px] break-all">
                                            {f.value}
                                            {f.note && <span className="ml-2 font-sans text-muted-foreground/80">· {f.note}</span>}
                                        </span>
                                        <span className="font-mono text-[10.5px] text-muted-foreground/70">{f.offset != null ? `+${f.offset.toString(16)}` : ''}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {g.rows && g.columns && (
                        <div className="overflow-x-auto px-1 pb-1">
                            <table className="w-full font-mono text-[11px]">
                                <thead>
                                    <tr className="text-left text-muted-foreground">
                                        {g.columns.map((c) => (
                                            <th key={c} className="px-2 pb-1 font-sans font-normal whitespace-nowrap">
                                                {c}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {g.rows.map((r, i) => {
                                        const id = `${gi}:r${i}`;
                                        return (
                                            <tr
                                                key={i}
                                                className={cn('transition-colors duration-100 ease-soft', sel === id ? 'bg-accent' : 'hover:bg-accent/45')}
                                                onClick={() => {
                                                    setSel(id);
                                                    if (r.offset != null) actions.selectRange(r.offset, Math.min(r.size ?? 1, 1 << 20));
                                                }}
                                                onDoubleClick={() => r.address != null && actions.isFunction(r.address) && actions.goTo(r.address)}
                                            >
                                                {r.cells.map((c, j) => (
                                                    <td key={j} className="px-2 py-[2px] whitespace-nowrap">
                                                        {c}
                                                    </td>
                                                ))}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {g.note && <div className="px-3 pb-2 text-[11px] text-muted-foreground">{g.note}</div>}
                </section>
            ))}
        </div>
    );
}

// ------------------------------------------------------------------ sections

function Sections({ sections, actions }: { sections: InfoSection[]; actions: InfoActions }) {
    const [sel, setSel] = useState<string | null>(null);
    const cols: Column<InfoSection>[] = [
        { key: 'name', label: 'Name', width: '14ch', mono: true, render: (s) => s.name },
        { key: 'va', label: 'Address', width: '13ch', mono: true, render: (s) => hx(s.address) },
        { key: 'size', label: 'Size', width: '9ch', align: 'right', render: (s) => formatBytes(s.size) },
        { key: 'off', label: 'File offset', width: '10ch', mono: true, render: (s) => (s.rawSize ? hx(s.offset) : '—') },
        { key: 'raw', label: 'Raw size', width: '9ch', align: 'right', render: (s) => formatBytes(s.rawSize) },
        { key: 'perm', label: 'Perm', width: '5ch', mono: true, render: (s) => s.perms },
        {
            key: 'ent',
            label: 'Entropy',
            render: (s) => (
                <span className="flex items-center gap-2" title={s.entropy > 7.2 ? 'High entropy: compressed or encrypted data' : undefined}>
                    <span className="relative h-[5px] w-24 overflow-hidden rounded-full bg-muted">
                        <span className={cn('absolute inset-y-0 left-0 rounded-full', s.entropy > 7.2 ? 'bg-[var(--edge-false)]' : 'bg-muted-foreground/60')} style={{ width: `${(s.entropy / 8) * 100}%` }} />
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">{s.entropy.toFixed(2)}</span>
                </span>
            ),
        },
    ];
    return (
        <VTable
            rows={sections}
            columns={cols}
            rowKey={(s, i) => `${i}:${s.name}`}
            selected={sel}
            onSelect={(s, i) => {
                setSel(`${i}:${s.name}`);
                if (s.rawSize) actions.selectRange(s.offset, s.rawSize);
            }}
        />
    );
}

// ------------------------------------------------------------------ imports / exports

function Imports({ imports, libraries, actions }: { imports: InfoImport[]; libraries: string[]; actions: InfoActions }) {
    const [q, setQ] = useState('');
    const [sel, setSel] = useState<string | null>(null);
    const filtered = useFilter(imports, q, (r) => `${r.module} ${r.name}`);
    const cols: Column<InfoImport>[] = [
        { key: 'name', label: 'Name', mono: true, width: 'minmax(12rem,2fr)', render: (r) => <span style={{ color: 'var(--asm-name)' }}>{r.name}</span>, title: (r) => r.name },
        { key: 'mod', label: 'Library', width: 'minmax(8rem,1fr)', render: (r) => r.module || <span className="text-muted-foreground">—</span> },
        { key: 'addr', label: libraries.length && imports.some((i) => i.module) ? 'IAT slot' : 'PLT stub', width: '14ch', mono: true, render: (r) => hx(r.address) },
    ];
    const key = (r: InfoImport, i: number) => `${i}:${r.module}:${r.name}`;
    return (
        <>
            <SearchBox value={q} onChange={setQ} placeholder={`Search ${imports.length} imports`}>
                <span className="truncate text-[11px] text-muted-foreground" title={libraries.join('\n')}>
                    {libraries.length} {libraries.length === 1 ? 'library' : 'libraries'}
                </span>
            </SearchBox>
            <VTable
                rows={filtered}
                columns={cols}
                rowKey={key}
                selected={sel}
                empty={q ? 'No matches.' : 'This file imports nothing.'}
                onSelect={(r, i) => {
                    setSel(key(r, i));
                    if (r.address != null) actions.selectVa(r.address, 8);
                }}
                onActivate={(r) => r.address != null && actions.xrefs(r.address, `${r.name}${r.module ? ` (${r.module})` : ''}`)}
            />
            <div className="shrink-0 border-t border-border/60 px-3 py-1 text-[11px] text-muted-foreground">Double-click an import to list the code that uses it.</div>
        </>
    );
}

function Exports({ exports, actions }: { exports: InfoExport[]; actions: InfoActions }) {
    const [q, setQ] = useState('');
    const [sel, setSel] = useState<string | null>(null);
    const filtered = useFilter(exports, q, (r) => `${r.name} ${r.forwarder ?? ''}`);
    const cols: Column<InfoExport>[] = [
        { key: 'ord', label: 'Ordinal', width: '7ch', align: 'right', render: (r) => (r.ordinal != null ? String(r.ordinal) : '') },
        { key: 'name', label: 'Name', mono: true, width: 'minmax(12rem,2fr)', render: (r) => <span style={{ color: 'var(--asm-name)' }}>{r.name}</span>, title: (r) => r.name },
        { key: 'addr', label: 'Address', width: '14ch', mono: true, render: (r) => (r.forwarder ? <span className="text-muted-foreground">→ {r.forwarder}</span> : hx(r.address)) },
    ];
    const key = (r: InfoExport, i: number) => `${i}:${r.name}`;
    return (
        <>
            <SearchBox value={q} onChange={setQ} placeholder={`Search ${exports.length} exports`} />
            <VTable
                rows={filtered}
                columns={cols}
                rowKey={key}
                selected={sel}
                empty={q ? 'No matches.' : 'This file exports nothing.'}
                onSelect={(r, i) => {
                    setSel(key(r, i));
                    if (r.address != null) actions.selectVa(r.address, 1);
                }}
                onActivate={(r) => r.address != null && (actions.isFunction(r.address) ? actions.goTo(r.address) : actions.xrefs(r.address, r.name))}
            />
        </>
    );
}

// ------------------------------------------------------------------ strings

function Strings({ path, reload, actions }: { path: string; reload: number; actions: InfoActions }) {
    const [minLen, setMinLen] = useState(5);
    const [q, setQ] = useState('');
    const [enc, setEnc] = useState<'all' | 'ascii' | 'utf16'>('all');
    const [onlyRefs, setOnlyRefs] = useState(false);
    const [data, setData] = useState<{ strings: InfoString[]; truncated: boolean } | null>(null);
    const [sel, setSel] = useState<number | null>(null);
    useEffect(() => {
        let alive = true;
        setData(null);
        const t = setTimeout(() => {
            api.disasm
                .strings(path, minLen)
                .then((d) => alive && setData(d))
                .catch(() => alive && setData({ strings: [], truncated: false }));
        }, 150);
        return () => {
            alive = false;
            clearTimeout(t);
        };
    }, [path, reload, minLen]);
    const rows = useMemo(() => {
        if (!data) return [];
        const ql = q.trim().toLowerCase();
        return data.strings.filter((s) => (enc === 'all' || s.encoding === enc) && (!onlyRefs || (s.xrefs ?? 0) > 0) && (!ql || s.text.toLowerCase().includes(ql)));
    }, [data, q, enc, onlyRefs]);
    const cols: Column<InfoString>[] = [
        { key: 'addr', label: 'Address', width: '13ch', mono: true, render: (s) => (s.address != null ? hx(s.address) : `+${s.offset.toString(16)}`) },
        { key: 'sec', label: 'Section', width: '9ch', mono: true, render: (s) => s.section },
        { key: 'len', label: 'Len', width: '5ch', align: 'right', render: (s) => String(s.length) },
        { key: 'enc', label: 'Type', width: '6ch', render: (s) => (s.encoding === 'utf16' ? 'UTF-16' : 'ASCII') },
        { key: 'x', label: 'Xrefs', width: '5ch', align: 'right', render: (s) => (s.xrefs ? String(s.xrefs) : <span className="text-muted-foreground/50">0</span>) },
        { key: 'text', label: 'String', mono: true, render: (s) => <span style={{ color: 'var(--c-str)' }}>{s.text}</span>, title: (s) => s.text },
    ];
    const seg = (v: typeof enc, label: string) => (
        <button onClick={() => setEnc(v)} className={cn('h-5 rounded-[4px] px-1.5 text-[11px] transition-colors duration-150 ease-soft', enc === v ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
            {label}
        </button>
    );
    return (
        <>
            <SearchBox value={q} onChange={setQ} placeholder={data ? `Search ${data.strings.length}${data.truncated ? '+' : ''} strings` : 'Searching strings…'}>
                <div className="flex shrink-0 items-center rounded-md bg-muted/60 p-0.5">
                    {seg('all', 'All')}
                    {seg('ascii', 'ASCII')}
                    {seg('utf16', 'UTF-16')}
                </div>
                <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                    <input type="checkbox" checked={onlyRefs} onChange={(e) => setOnlyRefs(e.target.checked)} className="size-3 accent-[var(--primary)]" />
                    Referenced
                </label>
                <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
                    Min
                    <input type="number" min={3} max={64} value={minLen} onChange={(e) => setMinLen(Math.max(3, Math.min(64, Number(e.target.value) || 5)))} className="h-5 w-10 rounded-[4px] bg-muted/60 px-1 text-center text-[11px] text-foreground outline-none" />
                </label>
            </SearchBox>
            {!data ? (
                <Spinner label="Scanning strings and cross references…" />
            ) : (
                <VTable
                    rows={rows}
                    columns={cols}
                    rowKey={(s) => s.offset * 2 + (s.encoding === 'utf16' ? 1 : 0)}
                    selected={sel}
                    empty={q ? 'No matches.' : 'No strings found.'}
                    onSelect={(s) => {
                        setSel(s.offset * 2 + (s.encoding === 'utf16' ? 1 : 0));
                        actions.selectRange(s.offset, s.length * (s.encoding === 'utf16' ? 2 : 1));
                    }}
                    onActivate={(s) => s.address != null && s.xrefs && actions.xrefs(s.address, JSON.stringify(s.text.length > 40 ? s.text.slice(0, 40) + '…' : s.text))}
                />
            )}
            <div className="shrink-0 border-t border-border/60 px-3 py-1 text-[11px] text-muted-foreground">Click to select the bytes; double-click a referenced string to list the code that uses it.</div>
        </>
    );
}

// ------------------------------------------------------------------ types

function Types({ types, actions }: { types: InfoType[]; actions: InfoActions }) {
    const [q, setQ] = useState('');
    const [open, setOpen] = useState<Set<string>>(() => new Set(types.slice(0, 3).map((t) => t.raw)));
    const filtered = useFilter(types, q, (t) => `${t.name} ${t.raw} ${(t.bases ?? []).join(' ')}`);
    const toggle = (k: string) =>
        setOpen((s) => {
            const n = new Set(s);
            if (n.has(k)) n.delete(k);
            else n.add(k);
            return n;
        });
    if (!types.length)
        return (
            <div className="p-4 text-[12px] leading-relaxed text-muted-foreground">
                No C++ type information found. Types come from MSVC RTTI (class names, base classes, vtables) or from Itanium vtable / method symbols (GCC, Clang, MinGW). Stripped binaries built without RTTI have none.
            </div>
        );
    return (
        <>
            <SearchBox value={q} onChange={setQ} placeholder={`Search ${types.length} types`} />
            <div className="min-h-0 flex-1 overflow-auto py-1 text-[11.5px]">
                {filtered.slice(0, 2000).map((t) => {
                    const isOpen = open.has(t.raw);
                    const methods = t.vtables.reduce((n, v) => n + v.methods.length, 0);
                    return (
                        <div key={t.raw}>
                            <button className="flex w-full items-center gap-1.5 px-2 py-[3px] text-left transition-colors duration-100 ease-soft hover:bg-accent/45" onClick={() => toggle(t.raw)} title={t.raw}>
                                <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ease-soft', isOpen && 'rotate-90')} />
                                <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--c-kw)' }}>
                                    {t.kind === 'struct' ? 'struct' : 'class'}
                                </span>
                                <span className="truncate font-mono text-[11px]" style={{ color: 'var(--c-type)' }}>
                                    {t.name}
                                </span>
                                {!!t.bases?.length && <span className="truncate font-mono text-[11px] text-muted-foreground">: {t.bases.join(', ')}</span>}
                                <span className="ml-auto shrink-0 pl-2 text-[10.5px] text-muted-foreground">
                                    {t.source === 'msvc-rtti' ? 'RTTI' : t.source === 'itanium-rtti' ? 'vtable' : 'symbols'}
                                    {methods ? ` · ${methods}` : ''}
                                </span>
                            </button>
                            {isOpen && (
                                <div className="animate-fade-in pb-1 pl-8 font-mono text-[11px]">
                                    {t.address != null && (
                                        <div className="cursor-default py-[1px] text-muted-foreground hover:text-foreground" onClick={() => actions.selectVa(t.address!, 16)}>
                                            {t.source === 'msvc-rtti' ? 'TypeDescriptor' : 'vtable'} @ {hx(t.address)} <span className="text-muted-foreground/70">{t.raw}</span>
                                        </div>
                                    )}
                                    {t.vtables.map((vt, i) => (
                                        <div key={i}>
                                            <div className="py-[1px] text-muted-foreground">{vt.offset >= 0 ? `vftable @ ${hx(vt.address)}${vt.offset ? ` (subobject +${vt.offset.toString(16)})` : ''}` : 'methods (from symbols)'}</div>
                                            {vt.methods.map((m, j) => (
                                                <div key={j} className="flex cursor-default gap-3 rounded-[3px] py-[1px] pl-3 transition-colors duration-100 ease-soft hover:bg-accent/45" onClick={() => actions.selectVa(m.address, 1)} onDoubleClick={() => actions.goTo(m.address)} title="Double-click to open">
                                                    {vt.offset >= 0 && <span className="w-6 shrink-0 text-right text-muted-foreground/70">{j}</span>}
                                                    <span className="w-[14ch] shrink-0 text-muted-foreground">{hx(m.address)}</span>
                                                    <span className="truncate" style={{ color: 'var(--c-fn)' }}>
                                                        {m.name}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </>
    );
}

// ------------------------------------------------------------------ resources

function Resources({ resources, actions }: { resources: InfoResource[]; actions: InfoActions }) {
    const [sel, setSel] = useState<string | null>(null);
    const cols: Column<InfoResource>[] = [
        { key: 'type', label: 'Type', width: '14ch', render: (r) => r.type },
        { key: 'name', label: 'Name', width: '12ch', mono: true, render: (r) => r.name },
        { key: 'lang', label: 'Lang', width: '6ch', mono: true, render: (r) => (r.lang ? r.lang.toString(16).padStart(4, '0') : '—') },
        { key: 'size', label: 'Size', width: '9ch', align: 'right', render: (r) => formatBytes(r.size) },
        { key: 'off', label: 'Offset', width: '10ch', mono: true, render: (r) => r.offset.toString(16) },
        { key: 'pre', label: 'Preview', render: (r) => <span className="text-muted-foreground">{r.preview ?? ''}</span>, title: (r) => r.preview ?? '' },
    ];
    const key = (r: InfoResource, i: number) => `${i}:${r.type}:${r.name}`;
    return (
        <VTable
            rows={resources}
            columns={cols}
            rowKey={key}
            selected={sel}
            empty="No resources."
            onSelect={(r, i) => {
                setSel(key(r, i));
                actions.selectRange(r.offset, r.size);
            }}
        />
    );
}
