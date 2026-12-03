/**
 * App bootstrap: settings, platform, theme, commands, session restore, window close guard,
 * launch requests (CLI / protocol / second instance), OS drag & drop, Discord presence.
 */
import { api, LaunchRequest } from './lib/api';
import { buildPresence, usePresence } from './lib/discord-presence';
import { setPlatform } from './lib/platform';
import { flushSettings, getSetting, useSettings } from './store/settings';
import { ACCENT_COLORS } from './settings/schema';
import { registerBuiltinCommands } from './commands/builtin';
import { executeCommand } from './commands/registry';
import { installKeybindingDispatcher } from './commands/keybindings';
import { applyEditorTheme, initMonaco } from './monaco/setup';
import { installMonacoKeybindingBridge } from './monaco/bridge';
import { installProblemsListener } from './store/problems';
import { installTerminalListeners } from './store/terminals';
import { openFolder, useWorkspace } from './store/workspace';
import { confirmCloseAll, openFile, openSpecial, restoreLayout, serializeLayout, useEditor, activeTab } from './store/editor';
import { autoSaveOnFocusChange } from './store/documents';
import { notify } from './store/notifications';
import { basename } from './lib/paths';

let systemDark = true;

function resolvedMode(): 'dark' | 'light' {
    const t = getSetting<string>('workbench.colorTheme');
    return t === 'system' ? (systemDark ? 'dark' : 'light') : t === 'light' ? 'light' : 'dark';
}

/** Apply appearance settings to the document and Monaco. */
function applyAppearance() {
    const html = document.documentElement;
    const mode = resolvedMode();
    html.classList.toggle('light', mode === 'light');
    html.classList.toggle('dark', mode === 'dark');
    const accent = ACCENT_COLORS.find((c) => c.value === getSetting('workbench.accentColor')) ?? ACCENT_COLORS[0];
    html.style.setProperty('--primary', accent.hex);
    html.style.setProperty('--ring', accent.hex);
    html.classList.remove('density-compact', 'density-comfortable');
    html.classList.add(`density-${getSetting('workbench.density')}`);
    html.classList.toggle('reduce-motion', !!getSetting('workbench.reduceMotion'));
    api.window.setZoom(getSetting<number>('workbench.zoomLevel') / 100);
    void api.app.setTheme(mode).catch(() => undefined);
    void applyEditorTheme(getSetting('editor.codeTheme'), mode, getSetting('editor.customThemePath'));
}

const APPEARANCE_KEYS = ['workbench.colorTheme', 'workbench.accentColor', 'workbench.density', 'workbench.reduceMotion', 'workbench.zoomLevel', 'editor.codeTheme', 'editor.customThemePath'];

async function handleLaunch(req: LaunchRequest | null) {
    if (!req) return;
    if (req.folder && req.folder !== useWorkspace.getState().root) await openFolder(req.folder);
    if (req.file) await openFile(req.file, { line: req.line, column: req.column });
}

async function saveSession() {
    const root = useWorkspace.getState().root;
    await api.session.set({ workspace: root, layout: serializeLayout() }).catch(() => undefined);
}

function installDiscord() {
    let last = '';
    const update = () => {
        if (!getSetting('integrations.discord.enabled')) return;
        const tab = activeTab();
        const ws = useWorkspace.getState();
        const activity = buildPresence(tab, {
            showFile: !!getSetting('integrations.discord.showFile'),
            workspace: getSetting('integrations.discord.showWorkspace') && ws.root ? ws.name : null,
            activity: tab && getSetting('integrations.discord.showActivity') ? (usePresence.getState().byTab[tab.key] ?? null) : null,
        });
        const sig = JSON.stringify(activity);
        if (sig !== last) {
            last = sig;
            void api.discord.setActivity(activity).catch(() => undefined);
        }
    };
    const sync = () => {
        if (getSetting('integrations.discord.enabled')) void api.discord.enable().then(update).catch(() => undefined);
        else void api.discord.disable().catch(() => undefined);
    };
    sync();
    useSettings.subscribe((s, p) => {
        if (s.overrides['integrations.discord.enabled'] !== p.overrides['integrations.discord.enabled']) sync();
        else update();
    });
    useEditor.subscribe(update);
    usePresence.subscribe(update);
    useWorkspace.subscribe((s, p) => s.root !== p.root && update());
}

function installDragAndDrop() {
    window.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    });
    window.addEventListener('drop', async (e) => {
        if (!e.dataTransfer?.files.length || e.defaultPrevented) return;
        e.preventDefault();
        const paths = api.app.droppedPaths();
        for (const p of paths) {
            const st = await api.fs.stat(p).catch(() => null);
            if (!st?.exists) continue;
            if (st.isDirectory) {
                if (await (await import('./store/editor')).closeAll()) await openFolder(p);
                return;
            }
            await openFile(p);
        }
    });
}

let booting: Promise<void> | null = null;

/** Idempotent (React StrictMode runs effects twice in development). */
export function boot(): Promise<void> {
    return (booting ??= doBoot());
}

async function doBoot(): Promise<void> {
    await useSettings.getState().load();

    try {
        const info = await api.app.info();
        setPlatform(info.platform);
        document.documentElement.dataset.platform = info.platform;
    } catch {
        /* browser preview */
    }
    try {
        systemDark = (await api.app.systemTheme()) === 'dark';
    } catch { /* ignore */ }
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
        systemDark = e.matches;
        if (getSetting('workbench.colorTheme') === 'system') applyAppearance();
    });

    initMonaco();
    applyAppearance();
    useSettings.subscribe((s, p) => {
        if (APPEARANCE_KEYS.some((k) => s.overrides[k] !== p.overrides[k])) applyAppearance();
    });

    registerBuiltinCommands();
    installKeybindingDispatcher();
    installMonacoKeybindingBridge();
    installProblemsListener();
    installTerminalListeners();
    installDragAndDrop();

    api.app.onCommand((id) => void executeCommand(id));
    api.app.onLaunch((req) => void handleLaunch(req));
    window.addEventListener('blur', () => autoSaveOnFocusChange());

    // Close guard (bug B5): ask about unsaved files, persist session + settings, then allow close.
    api.app.onCloseRequested(async () => {
        try {
            const ok = await confirmCloseAll();
            if (!ok) return api.app.cancelClose();
            await saveSession();
            await flushSettings();
            api.app.confirmClose();
        } catch {
            api.app.confirmClose();
        }
    });
    window.addEventListener('beforeunload', () => void flushSettings());

    // Session restore, then any launch request from the command line takes priority.
    const launch = await api.app.launchRequest().catch(() => null);
    const restore = getSetting<boolean>('workbench.restoreSession');
    if (restore && !(launch && (launch.folder || launch.newWindow))) {
        const session = await api.session.get().catch(() => null);
        if (session?.workspace) {
            const st = await api.fs.stat(session.workspace).catch(() => null);
            if (st?.exists && st.isDirectory && (await openFolder(session.workspace))) {
                await restoreLayout(session.layout as never).catch(() => undefined);
            }
        }
    }
    await handleLaunch(launch);

    // Persist the session periodically and when the workspace changes.
    let sessionTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSession = () => {
        if (sessionTimer) clearTimeout(sessionTimer);
        sessionTimer = setTimeout(() => void saveSession(), 1500);
    };
    useEditor.subscribe(scheduleSession);
    useWorkspace.subscribe((s, p) => {
        if (s.root !== p.root) {
            scheduleSession();
            if (s.root) void api.recents.add(s.root, 'folder').catch(() => undefined);
        }
    });

    const nothingOpen = useEditor.getState().groups.every((g) => g.tabs.length === 0);
    if (!getSetting('onboarding.completed') || (nothingOpen && getSetting('workbench.startupPage') && !useWorkspace.getState().root)) {
        // First run with a file from the command line: add Welcome behind it, don't steal focus.
        openSpecial('welcome', 'Welcome', { background: !nothingOpen });
    }

    installDiscord();
    notify.log(`QuinCode started${useWorkspace.getState().root ? ` in ${basename(useWorkspace.getState().root!)}` : ''}`);
}

