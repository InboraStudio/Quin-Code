/**
 * Settings app: category navigation, search across everything, per-setting reset with
 * "modified" markers, live preview, background picker, import / export / JSON.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Brush, Code2, FileCog, LayoutPanelTop, Image as ImageIcon, SquareTerminal, Boxes, PanelBottom, Plug, Keyboard, Wrench,
    Search, RotateCcw, Download, Upload, FileJson, FolderOpen, Check, Sparkles,
} from 'lucide-react';
import { Input } from '@/ui/components/ui/input';
import { Switch } from '@/ui/components/ui/switch';
import { Slider } from '@/ui/components/ui/slider';
import { Button } from '@/ui/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/ui/select';
import { Badge } from '@/ui/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { ACCENT_COLORS, BACKGROUND_IMAGES, CATEGORIES, CategoryId, SETTINGS, SettingDef } from '@/ui/settings/schema';
import { setSetting, useSettings } from '@/ui/store/settings';
import { loadShells, useTerminals } from '@/ui/store/terminals';
import { api } from '@/ui/lib/api';
import { executeCommand } from '@/ui/commands/registry';
import { ask } from '@/ui/store/dialogs';
import { notify } from '@/ui/store/notifications';
import { cn } from '@/ui/lib/utils';

const CAT_ICON: Record<CategoryId, typeof Brush> = {
    appearance: Brush, editor: Code2, files: FileCog, workbench: LayoutPanelTop, background: ImageIcon, terminal: SquareTerminal,
    assets: Boxes, statusBar: PanelBottom, integrations: Plug, keybindings: Keyboard, advanced: Wrench,
};

const FILE_PICKERS: Record<string, { name: string; extensions: string[] }[]> = {
    'editor.customThemePath': [{ name: 'VS Code theme', extensions: ['json', 'jsonc'] }],
    'background.customPath': [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
};

function useValue(key: string) {
    return useSettings((s) => (key in s.overrides ? s.overrides[key] : SETTINGS.find((d) => d.key === key)?.default));
}

function TextControl({ def, value }: { def: SettingDef; value: string }) {
    const [draft, setDraft] = useState(value);
    useEffect(() => { setDraft(value); }, [value]);
    const commit = () => draft !== value && setSetting(def.key, draft);
    const picker = FILE_PICKERS[def.key];
    return (
        <div className="flex w-full max-w-md gap-2">
            <Input value={draft} placeholder={def.placeholder} spellCheck={false} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} className="h-8" />
            {picker && (
                <Button variant="secondary" size="sm" className="h-8" onClick={async () => {
                    const [file] = await api.dialog.openFiles({ filters: picker, multi: false });
                    if (file) setSetting(def.key, file);
                }}>
                    <FolderOpen className="size-3.5" />Browse
                </Button>
            )}
        </div>
    );
}

function NumberControl({ def, value }: { def: SettingDef; value: number }) {
    const [draft, setDraft] = useState(String(value));
    useEffect(() => { setDraft(String(value)); }, [value]);
    if (def.slider) {
        return (
            <div className="flex w-full max-w-sm items-center gap-3">
                <Slider value={[value]} min={def.min} max={def.max} step={def.step ?? 1} onValueChange={([v]) => setSetting(def.key, v)} className="flex-1" />
                <span className="w-14 text-right font-mono text-[12px] tabular-nums text-muted-foreground">{value}{def.unit ?? ''}</span>
            </div>
        );
    }
    const commit = () => {
        const n = Number(draft);
        if (Number.isFinite(n)) setSetting(def.key, n);
        else setDraft(String(value));
    };
    return (
        <div className="flex items-center gap-2">
            <Input type="number" value={draft} min={def.min} max={def.max} step={def.step} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} className="h-8 w-32" />
            {def.unit && <span className="text-[12px] text-muted-foreground">{def.unit}</span>}
        </div>
    );
}

function ListControl({ def, value }: { def: SettingDef; value: string[] }) {
    const [draft, setDraft] = useState(value.join(', '));
    useEffect(() => { setDraft(value.join(', ')); }, [value.join('\u0000')]);
    const commit = () => setSetting(def.key, draft.split(',').map((s) => s.trim()).filter(Boolean));
    return <Input value={draft} placeholder={def.placeholder ?? 'comma, separated, values'} spellCheck={false} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} className="h-8 max-w-md font-mono text-[12px]" />;
}

function ShellSelect({ def, value }: { def: SettingDef; value: string }) {
    const shells = useTerminals((s) => s.shells);
    useEffect(() => {
        if (!shells.length) void loadShells();
    }, []);
    return (
        <Select value={value} onValueChange={(v) => setSetting(def.key, v)}>
            <SelectTrigger size="sm" className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
                <SelectItem value="auto">Auto (system default)</SelectItem>
                {shells.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
        </Select>
    );
}

function BackgroundPicker({ value }: { value: string }) {
    return (
        <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
            {BACKGROUND_IMAGES.map((b) => (
                <button key={b.id} onClick={() => setSetting('background.imageId', b.id)} title={b.label}
                    className={cn('group/bg relative aspect-[3/4] overflow-hidden rounded-lg border-2 bg-muted transition-[border-color,transform] duration-200 ease-soft', value === b.id ? 'border-foreground/60' : 'border-transparent hover:border-border')}>
                    <img src={encodeURI(b.path)} alt={b.label} loading="lazy" className="size-full object-cover transition-transform group-hover/bg:scale-105" />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 pb-1 pt-4 text-left text-[10.5px] text-white">{b.label}</span>
                    {value === b.id && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-foreground text-background"><Check className="size-3" /></span>}
                </button>
            ))}
            <button onClick={() => setSetting('background.imageId', 'custom')}
                className={cn('grid aspect-[3/4] place-items-center rounded-lg border-2 border-dashed text-[11px] text-muted-foreground', value === 'custom' ? 'border-foreground/60 text-foreground' : 'border-border hover:text-foreground')}>
                <span className="flex flex-col items-center gap-1"><Upload className="size-4" />Custom</span>
            </button>
        </div>
    );
}

function Control({ def }: { def: SettingDef }) {
    const value = useValue(def.key) as any;
    if (def.key === 'terminal.defaultShell') return <ShellSelect def={def} value={value} />;
    if (def.key === 'background.imageId') return <BackgroundPicker value={value} />;
    switch (def.type) {
        case 'boolean':
            return <Switch checked={!!value} onCheckedChange={(v) => setSetting(def.key, v)} />;
        case 'number':
            return <NumberControl def={def} value={value} />;
        case 'string':
            return <TextControl def={def} value={value ?? ''} />;
        case 'stringList':
            return <ListControl def={def} value={value ?? []} />;
        case 'color':
            return (
                <div className="flex flex-wrap gap-2">
                    {ACCENT_COLORS.map((c) => (
                        <Tooltip key={c.value}>
                            <TooltipTrigger asChild>
                                <button aria-label={c.label} onClick={() => setSetting(def.key, c.value)} className={cn('grid size-7 place-items-center rounded-full ring-offset-2 ring-offset-background transition-all', value === c.value ? 'ring-2 ring-foreground' : 'hover:scale-110')} style={{ background: c.hex }}>
                                    {value === c.value && <Check className="size-3.5 text-black/70" />}
                                </button>
                            </TooltipTrigger>
                            <TooltipContent>{c.label}</TooltipContent>
                        </Tooltip>
                    ))}
                </div>
            );
        case 'enum':
            if ((def.options?.length ?? 0) <= 3 && def.options!.every((o) => o.label.length < 18)) {
                return (
                    <div className="inline-flex rounded-lg bg-muted p-0.5">
                        {def.options!.map((o) => (
                            <button key={o.value} onClick={() => setSetting(def.key, o.value)} className={cn('rounded-md px-3 py-1 text-[12.5px] capitalize transition-colors', value === o.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                                {o.label}
                            </button>
                        ))}
                    </div>
                );
            }
            return (
                <Select value={String(value)} onValueChange={(v) => setSetting(def.key, v)}>
                    <SelectTrigger size="sm" className="w-64 capitalize"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        {def.options!.map((o) => <SelectItem key={o.value} value={o.value} className="capitalize">{o.label}</SelectItem>)}
                    </SelectContent>
                </Select>
            );
        default:
            return null;
    }
}

function SettingRow({ def, highlight }: { def: SettingDef; highlight?: string }) {
    const modified = useSettings((s) => def.key in s.overrides);
    const visible = useSettings((s) => !def.visibleIf || def.visibleIf((k) => (k in s.overrides ? s.overrides[k] : SETTINGS.find((d) => d.key === k)?.default)));
    if (!visible) return null;
    const wide = def.key === 'background.imageId' || def.type === 'string' || def.type === 'stringList' || (def.type === 'number' && def.slider);
    const mark = (text: string) => {
        if (!highlight) return text;
        const i = text.toLowerCase().indexOf(highlight);
        if (i < 0) return text;
        return <>{text.slice(0, i)}<mark className="qc-match">{text.slice(i, i + highlight.length)}</mark>{text.slice(i + highlight.length)}</>;
    };
    return (
        <div className={cn('group/setting relative flex gap-x-6 gap-y-2.5 px-5 py-3.5', wide ? 'flex-col' : 'items-center justify-between')} data-setting={def.key}>
            {modified && <span className="absolute inset-y-3 left-0 w-0.5 rounded-full bg-primary" title="Modified" />}
            <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                    {mark(def.label)}
                    {modified && (
                        <button className="flex items-center gap-1 rounded px-1 text-[11px] font-normal text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover/setting:opacity-100" onClick={() => useSettings.getState().reset(def.key)} title="Reset to default">
                            <RotateCcw className="size-3" />Reset
                        </button>
                    )}
                </div>
                {def.description && <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">{mark(def.description)}</p>}
                <p className="mt-0.5 font-mono text-[10.5px] text-muted-foreground/60">{def.key}</p>
            </div>
            <div className={cn('shrink-0', wide && 'w-full')}><Control def={def} /></div>
        </div>
    );
}

function Section({ title, defs, highlight }: { title?: string; defs: SettingDef[]; highlight?: string }) {
    return (
        <div className="mb-5">
            {title && <h3 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>}
            <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
                {defs.map((d) => <SettingRow key={d.key} def={d} highlight={highlight} />)}
            </div>
        </div>
    );
}

function KeybindingsSummary() {
    return (
        <div className="mb-5 flex items-center justify-between rounded-xl border border-border bg-card p-5">
            <div>
                <div className="text-[13px] font-medium">Customize every shortcut</div>
                <p className="text-[12px] text-muted-foreground">Search commands, record new key combinations, and resolve conflicts.</p>
            </div>
            <Button size="sm" onClick={() => void executeCommand('workbench.openKeybindings')}><Keyboard className="size-4" />Open Shortcuts Editor</Button>
        </div>
    );
}

function AdvancedActions() {
    const exportSettings = async () => {
        const path = await api.dialog.saveAs({ defaultPath: 'quincode-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (!path) return;
        await api.fs.writeText(path, JSON.stringify(useSettings.getState().overrides, null, 2) + '\n');
        notify.success('Settings exported', path);
    };
    const importSettings = async () => {
        const [file] = await api.dialog.openFiles({ filters: [{ name: 'JSON', extensions: ['json'] }], multi: false });
        if (!file) return;
        const res = await api.fs.readText(file);
        if (!res.ok) return notify.error('Not a text file');
        try {
            useSettings.getState().replaceAll(JSON.parse(res.content));
            notify.success('Settings imported');
        } catch (err: any) {
            notify.error('Invalid settings file', err?.message);
        }
    };
    const resetAll = async () => {
        const c = await ask({ title: 'Reset all settings?', description: 'Every setting returns to its default. Keyboard shortcuts are kept.', actions: [{ value: 'no', label: 'Cancel', variant: 'outline' }, { value: 'yes', label: 'Reset All', variant: 'destructive' }], cancelValue: 'no' });
        if (c === 'yes') useSettings.getState().resetAll();
    };
    return (
        <div className="mb-5 grid gap-2 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
            <Button variant="secondary" onClick={exportSettings}><Download className="size-4" />Export settings…</Button>
            <Button variant="secondary" onClick={importSettings}><Upload className="size-4" />Import settings…</Button>
            <Button variant="secondary" onClick={() => void executeCommand('workbench.openSettingsJson')}><FileJson className="size-4" />Open settings.json</Button>
            <Button variant="secondary" onClick={async () => api.shell.openPath((await api.settings.path()).replace(/[\\/][^\\/]+$/, ''))}><FolderOpen className="size-4" />Open data folder</Button>
            <Button variant="secondary" onClick={() => { setSetting('onboarding.completed', false); void executeCommand('workbench.showWelcome'); }}><Sparkles className="size-4" />Re-run first-time setup</Button>
            <Button variant="destructive" onClick={resetAll}><RotateCcw className="size-4" />Reset all settings</Button>
        </div>
    );
}

export function SettingsEditor() {
    const [category, setCategory] = useState<CategoryId | 'modified'>('appearance');
    const [query, setQuery] = useState('');
    const overrides = useSettings((s) => s.overrides);
    const searchRef = useRef<HTMLInputElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    useEffect(() => { searchRef.current?.focus(); }, []);
    useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [category]);

    const visibleDefs = SETTINGS.filter((d) => !d.hidden);
    const q = query.trim().toLowerCase();
    const results = useMemo(() => {
        if (q) return visibleDefs.filter((d) => [d.label, d.description ?? '', d.key, d.section ?? '', ...(d.tags ?? []), ...(d.options?.map((o) => o.label) ?? [])].join(' ').toLowerCase().includes(q));
        if (category === 'modified') return visibleDefs.filter((d) => d.key in overrides);
        return visibleDefs.filter((d) => d.category === category);
    }, [q, category, overrides]);

    const modifiedCount = Object.keys(overrides).filter((k) => !SETTINGS.find((d) => d.key === k)?.hidden).length;
    const countFor = (id: CategoryId) => visibleDefs.filter((d) => d.category === id && d.key in overrides).length;

    // Group results: by category when searching, by section otherwise.
    const groups = useMemo(() => {
        const m = new Map<string, SettingDef[]>();
        for (const d of results) {
            const key = q || category === 'modified' ? CATEGORIES.find((c) => c.id === d.category)!.label + (d.section ? ` › ${d.section}` : '') : d.section ?? '';
            m.set(key, [...(m.get(key) ?? []), d]);
        }
        return [...m.entries()];
    }, [results, q, category]);

    const cat = CATEGORIES.find((c) => c.id === category);

    return (
        <div className="flex h-full min-h-0">
            <nav className="flex w-60 shrink-0 flex-col gap-0.5 border-r border-border bg-sidebar p-3">
                <div className="mb-3 px-2 pt-1">
                    <h1 className="text-[15px] font-semibold">Settings</h1>
                    <p className="text-[11.5px] text-muted-foreground">Changes apply instantly</p>
                </div>
                {CATEGORIES.map((c) => {
                    const Icon = CAT_ICON[c.id];
                    const n = countFor(c.id);
                    return (
                        <button key={c.id} onClick={() => { setCategory(c.id); setQuery(''); }}
                            className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors', category === c.id && !q ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')}>
                            <Icon className="size-4" />
                            <span className="flex-1 text-left">{c.label}</span>
                            {n > 0 && <span className="size-1.5 rounded-full bg-primary" title={`${n} modified`} />}
                        </button>
                    );
                })}
                <div className="my-2 h-px bg-border" />
                <button onClick={() => { setCategory('modified'); setQuery(''); }}
                    className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px]', category === 'modified' && !q ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')}>
                    <RotateCcw className="size-4" /><span className="flex-1 text-left">Modified</span>
                    <Badge variant="secondary" className="h-5 px-1.5 text-[10.5px]">{modifiedCount}</Badge>
                </button>
            </nav>
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center gap-3 border-b border-border px-6 py-3">
                    <div className="relative max-w-xl flex-1">
                        <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
                        <Input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${visibleDefs.length} settings`} className="h-8 pl-8" onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
                    </div>
                    {q && <span className="text-[12px] text-muted-foreground">{results.length} found</span>}
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void executeCommand('workbench.openSettingsJson')}><FileJson className="size-4" />JSON</Button>
                </div>
                <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
                    <div className="mx-auto max-w-3xl px-6 py-6">
                        {!q && (
                            <div className="mb-5 flex items-end justify-between gap-4">
                                <div>
                                    <h2 className="text-xl font-semibold tracking-tight">{category === 'modified' ? 'Modified settings' : cat?.label}</h2>
                                    <p className="text-[13px] text-muted-foreground">{category === 'modified' ? 'Everything you changed from the defaults.' : cat?.description}</p>
                                </div>
                                {category !== 'modified' && countFor(category) > 0 && (
                                    <Button variant="outline" size="sm" onClick={() => useSettings.getState().resetCategory(results.map((d) => d.key))}><RotateCcw className="size-3.5" />Reset section</Button>
                                )}
                            </div>
                        )}
                        {!q && category === 'keybindings' && <KeybindingsSummary />}
                        {groups.map(([title, defs]) => <Section key={title} title={title || undefined} defs={defs} highlight={q || undefined} />)}
                        {!q && category === 'advanced' && <AdvancedActions />}
                        {results.length === 0 && (
                            <div className="py-16 text-center text-[13px] text-muted-foreground">{q ? `No settings match "${query}".` : 'Nothing modified yet — every setting is at its default.'}</div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

