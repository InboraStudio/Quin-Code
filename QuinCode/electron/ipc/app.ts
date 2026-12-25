/**
 * App-level IPC: settings, recents, session, window chrome, system stats, Discord.
 */
import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { native } from '../native';
import { grantRoot, guard, openExternalSafe } from '../security';
import { clearRecents, removeRecent, settingsFile, stateFile, UserSettings, SessionState, USER_DATA } from '../store';
import { cancelClose, confirmClose, contextFor, createWindow, titleBarOverlayFor } from '../windows';
import { discord, DiscordActivity } from '../discord';

// ---------------- system stats ----------------

let lastCpu = { idle: 0, total: 0 };
function cpuPercent(): number {
    let idle = 0;
    let total = 0;
    for (const cpu of os.cpus()) {
        for (const t of Object.values(cpu.times)) total += t;
        idle += cpu.times.idle;
    }
    const dIdle = idle - lastCpu.idle;
    const dTotal = total - lastCpu.total;
    lastCpu = { idle, total };
    return dTotal > 0 ? Math.round((100 - (100 * dIdle) / dTotal) * 10) / 10 : 0;
}
cpuPercent();

function systemStats() {
    if (native?.getSystemStats) {
        try {
            const s = native.getSystemStats();
            const total = Number(s.totalMemory);
            const used = Number(s.usedMemory);
            return { memTotal: total, memUsed: used, memPercent: Math.round((used / total) * 1000) / 10, cpuPercent: Math.round(s.cpuUsage * 10) / 10 };
        } catch {
            /* fall through */
        }
    }
    const total = os.totalmem();
    const used = total - os.freemem();
    return { memTotal: total, memUsed: used, memPercent: Math.round((used / total) * 1000) / 10, cpuPercent: cpuPercent() };
}

// ---------------- workspace line count (per-call state, in-flight dedupe — bug A27) ----------------

const CODE_EXT = new Set('js jsx ts tsx mjs cjs vue svelte py java cpp cc c h hpp cs go rs rb php swift kt kts scala dart lua gd gdshader glsl hlsl shader frag vert html css scss sass less json xml yaml yml toml md sql sh bash zsh ps1 bat'.split(' '));
const SKIP = new Set(['node_modules', '.git', 'target', 'dist', 'build', 'out', '.next', '__pycache__', 'venv', '.venv', 'Library', 'Temp', 'obj']);
const lineCounts = new Map<string, { at: number; value: Promise<number> }>();

async function countLines(root: string): Promise<number> {
    const deadline = Date.now() + 10000;
    let files = 0;
    let lines = 0;
    const stack = [root];
    while (stack.length && files < 20000 && Date.now() < deadline) {
        const dir = stack.pop()!;
        let entries: fs.Dirent[];
        try {
            entries = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const e of entries) {
            if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
            const full = path.join(dir, e.name);
            if (e.isDirectory()) stack.push(full);
            else if (e.isFile() && CODE_EXT.has(path.extname(e.name).slice(1).toLowerCase())) {
                files++;
                try {
                    const st = await fs.promises.stat(full);
                    if (st.size > 2 * 1024 * 1024) continue;
                    const buf = await fs.promises.readFile(full);
                    let n = 1;
                    for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
                    lines += n;
                } catch {
                    /* skip */
                }
            }
        }
    }
    return lines;
}

// ---------------- handlers ----------------

export function registerAppIpc(): void {
    ipcMain.handle('app:info', () => ({
        platform: process.platform,
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        userData: USER_DATA,
        home: os.homedir(),
        nativeModule: !!native,
    }));

    ipcMain.handle('app:launchRequest', (event) => {
        const ctx = contextFor(event.sender);
        const req = ctx?.launch ?? null;
        if (ctx) ctx.launch = null;
        return req;
    });

    ipcMain.on('app:confirmClose', (event) => confirmClose(event.sender));
    ipcMain.on('app:cancelClose', (event) => cancelClose(event.sender));

    ipcMain.handle('app:setTheme', (event, theme: 'dark' | 'light') => {
        nativeTheme.themeSource = theme;
        const win = BrowserWindow.fromWebContents(event.sender);
        if (win && process.platform === 'win32') {
            try {
                win.setTitleBarOverlay(titleBarOverlayFor(theme));
            } catch {
                /* overlay not supported */
            }
        }
    });
    ipcMain.handle('app:systemTheme', () => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light'));

    ipcMain.handle('window:toggleDevTools', (event) => event.sender.toggleDevTools());
    ipcMain.handle('window:reload', (event) => event.sender.reload());
    ipcMain.handle('window:toggleFullScreen', (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        win?.setFullScreen(!win.isFullScreen());
    });
    ipcMain.handle('window:new', () => {
        createWindow(null);
    });
    ipcMain.handle('window:close', (event) => BrowserWindow.fromWebContents(event.sender)?.close());
    ipcMain.handle('window:minimize', (event) => BrowserWindow.fromWebContents(event.sender)?.minimize());
    ipcMain.handle('window:toggleMaximize', (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win) return;
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
    });
    ipcMain.handle('window:isMaximized', (event) => BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false);

    // settings (user overrides only; schema/defaults live in the renderer)
    ipcMain.handle('settings:load', () => settingsFile.read());
    ipcMain.handle('settings:save', async (_e, value: UserSettings) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid settings');
        await settingsFile.write(value);
        for (const win of BrowserWindow.getAllWindows()) {
            if (win.webContents !== _e.sender && !win.webContents.isDestroyed()) win.webContents.send('settings:changed', value);
        }
    });
    ipcMain.handle('settings:path', () => path.join(USER_DATA, 'settings.json'));

    // recents & session
    ipcMain.handle('recents:list', () => stateFile.read().recents.filter((r) => fs.existsSync(r.path)));
    ipcMain.handle('recents:remove', (_e, p: string) => removeRecent(p));
    ipcMain.handle('recents:clear', () => clearRecents());
    ipcMain.handle('session:get', () => stateFile.read().session);
    ipcMain.handle('session:set', async (_e, session: SessionState) => {
        const state = stateFile.read();
        await stateFile.write({ ...state, session: { workspace: session?.workspace ?? null, layout: session?.layout } });
    });

    // system
    ipcMain.handle('system:stats', () => systemStats());
    ipcMain.handle('system:lineCount', (_e, workspace: string) => {
        const root = guard(workspace);
        const cached = lineCounts.get(root);
        if (cached && Date.now() - cached.at < 30000) return cached.value;
        const value = countLines(root);
        lineCounts.set(root, { at: Date.now(), value });
        return value;
    });

    ipcMain.handle('shell:openExternal', (_e, url: string) => openExternalSafe(url));

    // discord
    ipcMain.handle('discord:enable', () => discord.enable());
    ipcMain.handle('discord:disable', () => discord.disable());
    ipcMain.handle('discord:status', () => discord.getStatus());
    ipcMain.handle('discord:activity', (_e, activity: DiscordActivity | null) => discord.setActivity(activity));

    // Drag & drop grants come from the preload, which reads File.path from real DragEvents.
    // Page script cannot forge a File with a path, so this is a trusted grant source.
    ipcMain.on('dnd:grant', (_e, paths: unknown) => {
        if (!Array.isArray(paths)) return;
        for (const p of paths) if (typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p)) grantRoot(p);
    });
}
