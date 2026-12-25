/**
 * Window registry. Every window has its own context (workspace, launch request,
 * close-guard state). IPC handlers resolve the context from `event.sender`, so
 * multi-window works correctly (bug A9).
 */
import { app, BrowserWindow, dialog, screen, WebContents } from 'electron';
import * as path from 'path';
import type { LaunchRequest } from './cli';
import { windowStateFile, WindowState } from './store';
import { openExternalSafe } from './security';

export interface WindowContext {
    win: BrowserWindow;
    workspace: string | null;
    launch: LaunchRequest | null;
    allowClose: boolean;
    closeRequestedAt: number;
    disposers: Array<() => void>;
}

const contexts = new Map<number, WindowContext>();
const TITLEBAR_HEIGHT = 40;

export function contextFor(sender: WebContents): WindowContext | undefined {
    return contexts.get(sender.id);
}

export function allContexts(): WindowContext[] {
    return [...contexts.values()];
}

export function focusedContext(): WindowContext | undefined {
    const focused = BrowserWindow.getFocusedWindow();
    if (focused) return contexts.get(focused.webContents.id);
    return allContexts()[0];
}

export function onWindowDisposed(ctx: WindowContext, fn: () => void): void {
    ctx.disposers.push(fn);
}

function visibleOnSomeDisplay(state: WindowState): boolean {
    if (state.x === undefined || state.y === undefined) return false;
    return screen.getAllDisplays().some(({ workArea: a }) =>
        state.x! >= a.x - 50 && state.y! >= a.y - 50 && state.x! < a.x + a.width - 100 && state.y! < a.y + a.height - 100,
    );
}

export function titleBarOverlayFor(theme: 'dark' | 'light') {
    return theme === 'light'
        ? { color: '#ececf0', symbolColor: '#3f3f46', height: TITLEBAR_HEIGHT }
        : { color: '#0e0e10', symbolColor: '#ececef', height: TITLEBAR_HEIGHT };
}

export function createWindow(launch: LaunchRequest | null = null): WindowContext {
    const saved = windowStateFile.read();
    const offset = contexts.size > 0 ? 28 * contexts.size : 0; // cascade extra windows
    const isMac = process.platform === 'darwin';
    const isLinux = process.platform === 'linux';

    const win = new BrowserWindow({
        width: Math.max(saved.width || 1400, 900),
        height: Math.max(saved.height || 900, 600),
        ...(visibleOnSomeDisplay(saved) ? { x: saved.x! + offset, y: saved.y! + offset } : {}),
        minWidth: 720,
        minHeight: 480,
        show: false,
        backgroundColor: '#0e0e10',
        // Linux window managers handle titleBarOverlay inconsistently; use a clean frameless
        // window with renderer-drawn window controls so min/max/close always work.
        ...(isLinux
            ? { frame: false }
            : {
                  titleBarStyle: 'hidden',
                  ...(isMac ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: titleBarOverlayFor('dark') }),
              }),
        // The app draws its own menus; the native menu only provides shortcuts/roles.
        autoHideMenuBar: true,
        // Vite copies public/ into dist/, which is what ships inside the asar.
        icon: path.join(__dirname, app.isPackaged ? '../dist/icon.png' : '../public/icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true, // bug A36
            spellcheck: false,
        },
    });

    const ctx: WindowContext = { win, workspace: null, launch, allowClose: false, closeRequestedAt: 0, disposers: [] };
    const id = win.webContents.id;
    contexts.set(id, ctx);

    // ---- navigation lock (bug A35): the app never navigates away from itself ----
    win.webContents.setWindowOpenHandler(({ url }) => {
        void openExternalSafe(url);
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
        const devUrl = process.env.VITE_DEV_SERVER_URL;
        const isAppUrl = devUrl ? url.startsWith(devUrl) : url.startsWith('file://') && url.includes('/dist/index.html');
        if (!isAppUrl) {
            event.preventDefault();
            void openExternalSafe(url);
        }
    });
    win.webContents.on('will-attach-webview', (event) => event.preventDefault());

    if (saved.maximized && contexts.size === 1) win.maximize();
    if (!isMac) win.setMenuBarVisibility(false);
    win.once('ready-to-show', () => win.show());

    // A crashed renderer must never leave a black window: reload it (the session is restored
    // on boot). Repeated crashes in a short time get a dialog instead of a reload loop.
    const crashes: number[] = [];
    win.webContents.on('render-process-gone', (_event, details) => {
        if (details.reason === 'clean-exit' || win.isDestroyed()) return;
        console.error('[window] renderer gone:', details.reason, details.exitCode);
        const now = Date.now();
        crashes.push(now);
        while (crashes.length && now - crashes[0] > 60_000) crashes.shift();
        if (crashes.length <= 2) {
            win.webContents.reload();
            return;
        }
        void dialog
            .showMessageBox(win, {
                type: 'error',
                title: 'QuinCode',
                message: 'The window stopped responding several times.',
                detail: `Reason: ${details.reason}. You can reload it or close it.`,
                buttons: ['Reload', 'Close'],
                defaultId: 0,
            })
            .then(({ response }) => {
                if (win.isDestroyed()) return;
                if (response === 0) win.webContents.reload();
                else win.destroy();
            });
    });

    if (process.env.VITE_DEV_SERVER_URL) {
        void win.loadURL(process.env.VITE_DEV_SERVER_URL);
    } else {
        void win.loadFile(path.join(__dirname, '../dist/index.html'));
    }

    // ---- window state persistence (bug A32: debounced, skip fullscreen, flush on close) ----
    let saveTimer: NodeJS.Timeout | null = null;
    const snapshot = (): WindowState => {
        const b = win.getNormalBounds();
        return { width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized() };
    };
    const scheduleSave = () => {
        if (win.isFullScreen() || win.isMinimized()) return;
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => void windowStateFile.write(snapshot()).catch(() => undefined), 400);
    };
    win.on('resize', scheduleSave);
    win.on('move', scheduleSave);
    win.on('maximize', () => {
        scheduleSave();
        if (!win.webContents.isDestroyed()) win.webContents.send('window:maximized', true);
    });
    win.on('unmaximize', () => {
        scheduleSave();
        if (!win.webContents.isDestroyed()) win.webContents.send('window:maximized', false);
    });

    // ---- unsaved-changes guard (bug B5) ----
    win.on('close', (event) => {
        if (ctx.allowClose || win.webContents.isDestroyed() || win.webContents.isCrashed()) {
            if (saveTimer) clearTimeout(saveTimer);
            if (!win.isFullScreen()) {
                try {
                    windowStateFile.writeSync(snapshot());
                } catch {
                    /* ignore */
                }
            }
            return;
        }
        event.preventDefault();
        const now = Date.now();
        // If the renderer did not answer a previous request within 5s it is hung: let the user close.
        if (ctx.closeRequestedAt && now - ctx.closeRequestedAt > 5000) {
            ctx.allowClose = true;
            win.close();
            return;
        }
        ctx.closeRequestedAt = now;
        win.webContents.send('app:close-requested');
    });

    win.on('closed', () => {
        for (const dispose of ctx.disposers.splice(0)) {
            try {
                dispose();
            } catch (err) {
                console.warn('[windows] dispose failed:', err);
            }
        }
        contexts.delete(id);
    });

    return ctx;
}

/** Renderer confirmed (all saved / user chose don't save). */
export function confirmClose(sender: WebContents): void {
    const ctx = contextFor(sender);
    if (!ctx) return;
    ctx.allowClose = true;
    ctx.win.close();
}

/** Renderer cancelled the close. */
export function cancelClose(sender: WebContents): void {
    const ctx = contextFor(sender);
    if (ctx) ctx.closeRequestedAt = 0;
}

export function quitAll(): void {
    for (const ctx of allContexts()) ctx.win.close();
    if (allContexts().length === 0) app.quit();
}
