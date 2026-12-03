/** Keyboard shortcuts: search, record new bindings (chords too), conflicts, presets, reset. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Keyboard, Pencil, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Input } from '@/ui/components/ui/input';
import { Button } from '@/ui/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/ui/select';
import { allCommands, getCommand, useCommandsVersion } from '@/ui/commands/registry';
import { conflictsFor, effectiveBindings, eventToKey, normalizeBinding, PRESETS, Preset, suspendKeybindings } from '@/ui/commands/keybindings';
import { getSetting, setSetting, useSettings } from '@/ui/store/settings';
import { KeyCombo } from '@/ui/components/Shortcut';
import { formatKeybinding } from '@/ui/lib/platform';
import { cn } from '@/ui/lib/utils';

const MONACO_ACTION_TITLES: Record<string, string> = {
    'editor.action.formatDocument': 'Format Document',
    'editor.action.copyLinesDownAction': 'Duplicate Line (Copy Line Down)',
    'editor.action.deleteLines': 'Delete Line',
    'editor.action.commentLine': 'Toggle Line Comment',
    'editor.action.moveLinesUpAction': 'Move Line Up',
    'editor.action.moveLinesDownAction': 'Move Line Down',
    'editor.action.rename': 'Rename Symbol',
    'editor.action.quickFix': 'Quick Fix',
};

interface Row {
    id: string;
    title: string;
    category: string;
    binding?: string;
    source: 'default' | 'user' | 'none';
}

function setCustom(id: string, binding: string | null) {
    const custom = { ...(getSetting<Record<string, string>>('keybindings.custom') ?? {}) };
    const preset = (getSetting<string>('keybindings.preset') as Preset) || 'default';
    const def = PRESETS[preset]?.[id];
    if (binding === null) delete custom[id]; // reset → preset default
    else if (def && normalizeBinding(def) === normalizeBinding(binding)) delete custom[id];
    else custom[id] = binding; // '' = removed
    setSetting('keybindings.custom', custom);
}

function Recorder({ row, onClose }: { row: Row; onClose(): void }) {
    const [parts, setParts] = useState<string[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        suspendKeybindings(true);
        const onKey = (e: KeyboardEvent) => {
            const key = eventToKey(e);
            e.preventDefault();
            e.stopPropagation();
            if (!key) return;
            if (key === 'escape' && parts.length === 0) return onClose();
            if (key === 'enter' && parts.length) return;
            setParts((p) => (p.length >= 2 ? [key] : [...p, key]));
            clearTimeout(timer.current);
        };
        window.addEventListener('keydown', onKey, true);
        return () => {
            window.removeEventListener('keydown', onKey, true);
            suspendKeybindings(false);
        };
    }, [parts.length]);
    const binding = parts.join(' ');
    const conflicts = binding ? conflictsFor(normalizeBinding(binding), row.id) : [];
    const save = () => {
        if (!binding) return;
        setCustom(row.id, normalizeBinding(binding));
        onClose();
    };
    return (
        <Dialog open onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="sm:max-w-md" onKeyDownCapture={(e) => e.key === 'Enter' && parts.length && (e.preventDefault(), save())}>
                <DialogHeader>
                    <DialogTitle>Change shortcut</DialogTitle>
                    <DialogDescription>{row.category}: {row.title}</DialogDescription>
                </DialogHeader>
                <div className="grid min-h-24 place-items-center rounded-lg border border-dashed border-border bg-muted/40 p-4">
                    {binding ? <KeyCombo binding={binding} className="scale-125" /> : <span className="text-[13px] text-muted-foreground">Press the desired key combination…</span>}
                </div>
                <p className="text-[12px] text-muted-foreground">Press a second combination within the dialog to create a chord (e.g. {formatKeybinding('mod+k mod+s').join(' ')}). Enter saves, Escape cancels.</p>
                {conflicts.length > 0 && (
                    <div className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-[12px] text-warning">
                        <AlertTriangle className="size-4 shrink-0" />
                        <span>Also used by: {conflicts.map((c) => getCommand(c)?.title ?? MONACO_ACTION_TITLES[c] ?? c).join(', ')}</span>
                    </div>
                )}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => setParts([])} disabled={!parts.length} className="sm:mr-auto">Clear</Button>
                    <Button variant="outline" onClick={onClose}>Cancel</Button>
                    <Button onClick={save} disabled={!binding}>Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function KeybindingsEditor() {
    useCommandsVersion((s) => s.v);
    const custom = useSettings((s) => s.overrides['keybindings.custom'] as Record<string, string> | undefined) ?? {};
    const preset = useSettings((s) => (s.overrides['keybindings.preset'] as string) ?? 'default');
    const [query, setQuery] = useState('');
    const [recording, setRecording] = useState<Row | null>(null);
    const [filter, setFilter] = useState<'all' | 'user' | 'bound'>('all');

    const rows = useMemo<Row[]>(() => {
        const bindings = effectiveBindings();
        const cmdRows: Row[] = allCommands()
            .filter((c) => !c.id.startsWith('palette.'))
            .map((c) => ({ id: c.id, title: c.title, category: c.category, binding: bindings[c.id], source: c.id in custom ? 'user' : bindings[c.id] ? 'default' : 'none' }));
        const editorRows: Row[] = Object.entries(MONACO_ACTION_TITLES).map(([id, title]) => ({ id, title, category: 'Editor', binding: bindings[id], source: id in custom ? 'user' : bindings[id] ? 'default' : 'none' }));
        return [...cmdRows, ...editorRows].sort((a, b) => `${a.category}${a.title}`.localeCompare(`${b.category}${b.title}`));
    }, [custom, preset]);

    const q = query.trim().toLowerCase();
    const visible = rows.filter((r) => {
        if (filter === 'user' && r.source !== 'user') return false;
        if (filter === 'bound' && !r.binding) return false;
        if (!q) return true;
        const keys = r.binding ? formatKeybinding(r.binding).join(' ').toLowerCase() + ' ' + r.binding : '';
        return `${r.category} ${r.title} ${r.id} ${keys}`.toLowerCase().includes(q);
    });

    const dupes = useMemo(() => {
        const count = new Map<string, number>();
        for (const r of rows) if (r.binding) count.set(normalizeBinding(r.binding), (count.get(normalizeBinding(r.binding)) ?? 0) + 1);
        return count;
    }, [rows]);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="shrink-0 border-b border-border px-6 py-4">
                <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
                    <div className="mr-auto flex items-center gap-2.5">
                        <div className="grid size-9 place-items-center rounded-lg bg-muted text-foreground"><Keyboard className="size-5" /></div>
                        <div>
                            <h1 className="text-[15px] font-semibold">Keyboard Shortcuts</h1>
                            <p className="text-[12px] text-muted-foreground">Double-click a row to change its shortcut</p>
                        </div>
                    </div>
                    <span className="text-[12px] text-muted-foreground">Preset</span>
                    <Select value={preset} onValueChange={(v) => setSetting('keybindings.preset', v)}>
                        <SelectTrigger size="sm" className="w-36"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="default">QuinCode</SelectItem>
                            <SelectItem value="vscode">VS Code</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button variant="outline" size="sm" disabled={!Object.keys(custom).length} onClick={() => setSetting('keybindings.custom', {})}><RotateCcw className="size-3.5" />Reset all</Button>
                </div>
                <div className="mx-auto mt-3 flex max-w-5xl gap-2">
                    <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-2 size-4 text-muted-foreground" />
                        <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by command name, id or keys (e.g. ctrl+s)" className="h-8 pl-8" />
                    </div>
                    <div className="inline-flex rounded-lg bg-muted p-0.5">
                        {(['all', 'bound', 'user'] as const).map((f) => (
                            <button key={f} onClick={() => setFilter(f)} className={cn('rounded-md px-3 text-[12.5px]', filter === f ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                                {f === 'all' ? 'All' : f === 'bound' ? 'With shortcut' : 'Customized'}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <table className="mx-auto w-full max-w-5xl text-[13px]">
                    <thead className="sticky top-0 z-[1] bg-background text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                        <tr className="border-b border-border">
                            <th className="w-[45%] px-6 py-2 font-medium">Command</th>
                            <th className="px-3 py-2 font-medium">Shortcut</th>
                            <th className="px-3 py-2 font-medium">Source</th>
                            <th className="w-24" />
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map((r) => {
                            const conflict = r.binding && (dupes.get(normalizeBinding(r.binding)) ?? 0) > 1;
                            return (
                                <tr key={r.id} className="group/kb border-b border-border/50 hover:bg-accent/40" onDoubleClick={() => setRecording(r)}>
                                    <td className="px-6 py-2">
                                        <div>{r.title}</div>
                                        <div className="font-mono text-[10.5px] text-muted-foreground">{r.category} · {r.id}</div>
                                    </td>
                                    <td className="px-3 py-2">
                                        {r.binding ? (
                                            <span className="flex items-center gap-2">
                                                <KeyCombo binding={r.binding} />
                                                {conflict && <span title="Conflicting shortcut"><AlertTriangle className="size-3.5 text-warning" /></span>}
                                            </span>
                                        ) : (
                                            <span className="text-muted-foreground/60">—</span>
                                        )}
                                    </td>
                                    <td className="px-3 py-2 text-[12px] text-muted-foreground">{r.source === 'user' ? <span className="text-foreground">User</span> : r.source === 'default' ? 'Default' : ''}</td>
                                    <td className="px-3 py-2">
                                        <div className="flex justify-end gap-0.5 opacity-0 transition-opacity group-hover/kb:opacity-100">
                                            <button title="Change" className="grid size-7 place-items-center rounded hover:bg-accent" onClick={() => setRecording(r)}><Pencil className="size-3.5" /></button>
                                            {r.binding && <button title="Remove" className="grid size-7 place-items-center rounded hover:bg-accent" onClick={() => setCustom(r.id, '')}><Trash2 className="size-3.5" /></button>}
                                            {r.source === 'user' && <button title="Reset" className="grid size-7 place-items-center rounded hover:bg-accent" onClick={() => setCustom(r.id, null)}><RotateCcw className="size-3.5" /></button>}
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {visible.length === 0 && <div className="py-16 text-center text-[13px] text-muted-foreground">No commands match.</div>}
            </div>
            {recording && <Recorder row={recording} onClose={() => setRecording(null)} />}
        </div>
    );
}
