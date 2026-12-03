/** Start page: actions, recent projects, first-run setup and feature tour. */
import { useEffect, useState } from 'react';
import { Boxes, Check, FilePlus2, FileUp, FolderOpen, Keyboard, Palette, Search, Settings, Sparkles, SquareTerminal, Image as ImageIcon, X, Folder, File as FileIcon, Command } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { Switch } from '@/ui/components/ui/switch';
import { executeCommand } from '@/ui/commands/registry';
import { CommandShortcut } from '@/ui/components/Shortcut';
import { api, RecentEntry } from '@/ui/lib/api';
import { basename, dirname } from '@/ui/lib/paths';
import { openFolder } from '@/ui/store/workspace';
import { openFile, closeAll } from '@/ui/store/editor';
import { setSetting, useSetting } from '@/ui/store/settings';
import { ACCENT_COLORS } from '@/ui/settings/schema';
import { cn } from '@/ui/lib/utils';

function Action({ icon: Icon, label, command }: { icon: typeof FilePlus2; label: string; command: string }) {
    return (
        <button onClick={() => void executeCommand(command)} className="group/action flex items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] transition-colors hover:bg-accent">
            <Icon className="size-4 text-primary" />
            <span className="flex-1">{label}</span>
            <CommandShortcut id={command} className="opacity-60 group-hover/action:opacity-100" />
        </button>
    );
}

function Choice({ active, onClick, children, className }: { active: boolean; onClick(): void; children: React.ReactNode; className?: string }) {
    return (
        <button onClick={onClick} className={cn('relative rounded-lg border-2 p-3 text-left text-[12.5px] transition-colors', active ? 'border-primary bg-primary/10' : 'border-border hover:border-muted-foreground/40', className)}>
            {active && <Check className="absolute right-2 top-2 size-3.5 text-primary" />}
            {children}
        </button>
    );
}

function Setup() {
    const theme = useSetting<string>('workbench.colorTheme');
    const accent = useSetting<string>('workbench.accentColor');
    const preset = useSetting<string>('keybindings.preset');
    const bg = useSetting<boolean>('background.enabled');
    const autoSave = useSetting<string>('files.autoSave');
    return (
        <section className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card p-6">
            <div className="mb-5 flex items-center gap-2">
                <Sparkles className="size-5 text-primary" />
                <h2 className="text-[15px] font-semibold">Make QuinCode yours</h2>
                <span className="text-[12px] text-muted-foreground">— you can change all of this later in Settings</span>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
                <div>
                    <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">Theme</h3>
                    <div className="grid grid-cols-3 gap-2">
                        {[['dark', 'Dark'], ['light', 'Light'], ['system', 'System']].map(([v, l]) => (
                            <Choice key={v} active={theme === v} onClick={() => setSetting('workbench.colorTheme', v)}>
                                <div className={cn('mb-2 h-10 rounded-md border border-border', v === 'dark' ? 'bg-[#161618]' : v === 'light' ? 'bg-[#f4f4f5]' : 'bg-gradient-to-r from-[#161618] to-[#f4f4f5]')} />
                                {l}
                            </Choice>
                        ))}
                    </div>
                </div>
                <div>
                    <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">Accent color</h3>
                    <div className="flex flex-wrap gap-2.5 pt-1">
                        {ACCENT_COLORS.map((c) => (
                            <button key={c.value} title={c.label} onClick={() => setSetting('workbench.accentColor', c.value)} className={cn('grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-background transition-transform', accent === c.value ? 'ring-2 ring-foreground' : 'hover:scale-110')} style={{ background: c.hex }}>
                                {accent === c.value && <Check className="size-4 text-black/70" />}
                            </button>
                        ))}
                    </div>
                </div>
                <div>
                    <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">Keyboard shortcuts</h3>
                    <div className="grid grid-cols-2 gap-2">
                        <Choice active={preset === 'default'} onClick={() => setSetting('keybindings.preset', 'default')}><b className="block font-medium">QuinCode</b><span className="text-muted-foreground">Our defaults</span></Choice>
                        <Choice active={preset === 'vscode'} onClick={() => setSetting('keybindings.preset', 'vscode')}><b className="block font-medium">VS Code</b><span className="text-muted-foreground">Familiar muscle memory</span></Choice>
                    </div>
                </div>
                <div className="flex flex-col gap-3">
                    <h3 className="text-[12px] font-medium text-muted-foreground">Preferences</h3>
                    <label className="flex items-center justify-between gap-3 text-[13px]">Anime background in the editor<Switch checked={bg} onCheckedChange={(v) => setSetting('background.enabled', v)} /></label>
                    <label className="flex items-center justify-between gap-3 text-[13px]">Auto save files<Switch checked={autoSave !== 'off'} onCheckedChange={(v) => setSetting('files.autoSave', v ? 'afterDelay' : 'off')} /></label>
                </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => void executeCommand('workbench.openSettings')}>All settings</Button>
                <Button onClick={() => setSetting('onboarding.completed', true)}>Done <Check className="size-4" /></Button>
            </div>
        </section>
    );
}

const FEATURES = [
    { icon: Boxes, title: '3D model viewer', text: 'GLTF, FBX, OBJ + MTL, STL, DAE and PLY with textures, animations and stats.' },
    { icon: ImageIcon, title: 'Sprite & image tools', text: 'Pixel grid, color picker, sprite-sheet animation preview, background removal.' },
    { icon: Sparkles, title: 'Live shader preview', text: 'Shadertoy-style GLSL with live recompilation and inline errors.' },
    { icon: Search, title: 'Native search', text: 'Rust-powered workspace index for instant file, symbol and content search.' },
    { icon: SquareTerminal, title: 'Integrated terminals', text: 'Multiple shells side by side, with links and copy on select.' },
    { icon: Command, title: 'Command palette', text: 'Every action is searchable and every shortcut is rebindable.' },
];

export function Welcome() {
    const [recents, setRecents] = useState<RecentEntry[]>([]);
    const onboarded = useSetting<boolean>('onboarding.completed');
    const showOnStartup = useSetting<boolean>('workbench.startupPage');
    useEffect(() => {
        void api.recents.list().then(setRecents).catch(() => undefined);
    }, []);

    const openRecent = async (r: RecentEntry) => {
        if (r.kind === 'folder') {
            if (await closeAll()) await openFolder(r.path);
        } else await openFile(r.path);
    };

    return (
        <div className="h-full overflow-y-auto">
            <div className="mx-auto flex max-w-5xl flex-col gap-8 px-8 py-12">
                <header className="flex items-center gap-4">
                    <img src="./icon.png" alt="" className="size-14 rounded-xl" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
                    <div>
                        <h1 className="text-3xl font-semibold tracking-tight">QuinCode</h1>
                        <p className="text-[14px] text-muted-foreground">The all-in-one editor for game developers</p>
                    </div>
                </header>

                {!onboarded && <Setup />}

                <div className="grid gap-8 md:grid-cols-2">
                    <section>
                        <h2 className="mb-2 px-3 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Start</h2>
                        <div className="flex flex-col">
                            <Action icon={FilePlus2} label="New File" command="file.new" />
                            <Action icon={FileUp} label="Open File…" command="file.open" />
                            <Action icon={FolderOpen} label="Open Folder…" command="file.openFolder" />
                            <Action icon={Command} label="Command Palette" command="workbench.commandPalette" />
                            <Action icon={Settings} label="Settings" command="workbench.openSettings" />
                            <Action icon={Keyboard} label="Keyboard Shortcuts" command="workbench.openKeybindings" />
                            <Action icon={Palette} label="Toggle Light / Dark" command="workbench.toggleTheme" />
                        </div>
                    </section>
                    <section>
                        <div className="mb-2 flex items-center px-3">
                            <h2 className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Recent</h2>
                            {recents.length > 0 && <button className="text-[11.5px] text-muted-foreground hover:text-foreground" onClick={() => void api.recents.clear().then(setRecents)}>Clear</button>}
                        </div>
                        {recents.length === 0 && <p className="px-3 text-[13px] text-muted-foreground">Projects and files you open appear here.</p>}
                        <div className="flex flex-col">
                            {recents.slice(0, 10).map((r) => (
                                <div key={r.path} className="group/recent flex items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-accent">
                                    {r.kind === 'folder' ? <Folder className="size-4 shrink-0 text-primary/80" /> : <FileIcon className="size-4 shrink-0 text-muted-foreground" />}
                                    <button className="min-w-0 flex-1 text-left" onClick={() => void openRecent(r)} title={r.path}>
                                        <span className="text-[13px] text-primary group-hover/recent:underline">{basename(r.path)}</span>
                                        <span className="ml-2 truncate text-[11.5px] text-muted-foreground">{dirname(r.path)}</span>
                                    </button>
                                    <button title="Remove from list" className="hidden size-5 place-items-center rounded hover:bg-foreground/10 group-hover/recent:grid" onClick={() => void api.recents.remove(r.path).then(setRecents)}>
                                        <X className="size-3" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                <section>
                    <h2 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Built for game dev</h2>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {FEATURES.map(({ icon: Icon, title, text }) => (
                            <div key={title} className="rounded-xl border border-border bg-card p-4">
                                <Icon className="mb-2 size-5 text-primary" />
                                <div className="text-[13px] font-medium">{title}</div>
                                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{text}</p>
                            </div>
                        ))}
                    </div>
                </section>

                <label className="flex items-center gap-2 self-center text-[12.5px] text-muted-foreground">
                    <Switch checked={showOnStartup} onCheckedChange={(v) => setSetting('workbench.startupPage', v)} />
                    Show start page when nothing is open
                </label>
            </div>
        </div>
    );
}
