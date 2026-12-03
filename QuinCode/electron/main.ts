/**
 * QuinCode main process entry.
 * Responsibilities: single-instance lock, launch-argument routing, app menu,
 * and registering IPC modules. Feature logic lives in ./ipc/*.
 */
import { app, BrowserWindow, dialog, Menu, MenuItemConstructorOptions } from 'electron';
import * as path from 'path';
import { hasTarget, LaunchRequest, parseArgv } from './cli';
import { featureFlags } from './feature-flags';
import { grantRoot, initSecurityRoots } from './security';
import { migrateLegacySettings, stateFile } from './store';
import { allContexts, createWindow, focusedContext } from './windows';
import { registerAppIpc } from './ipc/app';
import { registerFsIpc } from './ipc/fs';
import { registerSearchIpc } from './ipc/search';
import { registerTerminalIpc } from './ipc/terminal';
import { registerDisasmIpc } from './ipc/disasm';

// ---------------- single instance (bug A10: losing instance exits immediately) ----------------
if (!app.requestSingleInstanceLock()) {
    app.exit(0);
} else {
    bootstrap();
}

function bootstrap(): void {
    const pendingUrls: string[] = [];
    let ready = false;

    process.on('uncaughtException', (err) => {
        // Pipe errors from killed child processes are harmless; anything else is a real bug (bug A29).
        if (/EPIPE|ERR_STREAM_DESTROYED/.test(String(err?.message))) return;
        console.error('[main] uncaught exception:', err);
        if (ready) dialog.showErrorBox('QuinCode encountered an error', String(err?.stack || err));
    });

    // ---------------- protocol registration (bug A11) ----------------
    if (featureFlags.getFlag('protocolHandlerEnabled')) {
        if (process.defaultApp && process.argv.length >= 2) {
            app.setAsDefaultProtocolClient('quincode', process.execPath, [path.resolve(process.argv[1])]);
        } else if (!process.defaultApp) {
            app.setAsDefaultProtocolClient('quincode');
        }
    }

    // macOS delivers URLs / files via events, possibly before `ready` (bug A12).
    app.on('open-url', (event, url) => {
        event.preventDefault();
        if (!ready) pendingUrls.push(url);
        else route(parseArgv(['', url], process.cwd(), false));
    });
    app.on('open-file', (event, file) => {
        event.preventDefault();
        if (!ready) pendingUrls.push(file);
        else route(parseArgv(['', file], process.cwd(), false));
    });

    app.on('second-instance', (_event, argv, workingDirectory) => {
        route(parseArgv(argv, workingDirectory, !!process.defaultApp));
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow(null);
    });

    app.whenReady().then(() => {
        initSecurityRoots();
        migrateLegacySettings();
        // Previously granted workspaces/files stay accessible (they were granted by the user before).
        const { recents, session } = stateFile.read();
        for (const r of recents) grantRoot(r.path);
        if (session.workspace) grantRoot(session.workspace);

        registerAppIpc();
        registerFsIpc();
        registerSearchIpc();
        registerTerminalIpc();
        registerDisasmIpc();
        buildMenu();

        ready = true;
        const initial = parseArgv(process.argv, process.cwd(), !!process.defaultApp);
        for (const url of pendingUrls.splice(0)) Object.assign(initial, parseArgv(['', url], process.cwd(), false));
        if (hasTarget(initial)) route(initial, true);
        else createWindow(null);
    });
}

/**
 * Send a launch request to an existing window or open a new one.
 * Paths from the CLI/OS are trusted grant sources; protocol URLs ask first (bug A30).
 */
async function route(req: LaunchRequest, isStartup = false): Promise<void> {
    if (!hasTarget(req)) {
        const ctx = focusedContext();
        if (ctx) {
            if (ctx.win.isMinimized()) ctx.win.restore();
            ctx.win.focus();
        } else createWindow(null);
        return;
    }
    if (!featureFlags.isCliEnabled() && !req.fromProtocol) {
        // Never leave a windowless process behind (bug A14).
        if (allContexts().length === 0) createWindow(null);
        return;
    }
    if (req.fromProtocol) {
        const target = req.folder ?? req.file!;
        const parent = focusedContext()?.win;
        const opts = {
            type: 'question' as const,
            buttons: ['Open', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
            message: 'Open from link?',
            detail: `A link wants to open:\n${target}`,
        };
        const { response } = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
        if (response !== 0) {
            if (isStartup && allContexts().length === 0) createWindow(null);
            return;
        }
    }
    if (req.folder) grantRoot(req.folder);
    if (req.file) grantRoot(req.file);

    const existing = focusedContext();
    if (!req.newWindow && existing && featureFlags.shouldReuseWindow() && !isStartup) {
        if (existing.win.isMinimized()) existing.win.restore();
        existing.win.focus();
        existing.win.webContents.send('app:launch', req);
    } else {
        createWindow(req);
    }
}

// ---------------- application menu (bug A28) ----------------
// The visible menubar is rendered by the app (React). This native menu is hidden on
// Windows/Linux but keeps standard edit roles (Cmd+C/V/X/A/Z in inputs on macOS),
// reload/devtools, and forwards commands to the renderer's command registry.
function buildMenu(): void {
    const send = (command: string) => () => focusedContext()?.win.webContents.send('app:command', command);
    const isMac = process.platform === 'darwin';
    const template: MenuItemConstructorOptions[] = [
        ...(isMac
            ? [{
                label: app.name,
                submenu: [
                    { role: 'about' },
                    { type: 'separator' },
                    { label: 'Settings…', accelerator: 'Cmd+,', click: send('workbench.openSettings') },
                    { type: 'separator' },
                    { role: 'hide' },
                    { role: 'hideOthers' },
                    { role: 'unhide' },
                    { type: 'separator' },
                    { role: 'quit' },
                ],
            } as MenuItemConstructorOptions]
            : []),
        {
            label: 'File',
            submenu: [
                { label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', click: () => createWindow(null) },
                { type: 'separator' },
                isMac ? { role: 'close' } : { role: 'quit' },
            ],
        },
        {
            label: 'Edit',
            submenu: [
                { role: 'undo' },
                { role: 'redo' },
                { type: 'separator' },
                { role: 'cut' },
                { role: 'copy' },
                { role: 'paste' },
                { role: 'selectAll' },
            ],
        },
        {
            label: 'View',
            submenu: [
                { role: 'reload', accelerator: 'CmdOrCtrl+Shift+R' },
                { role: 'toggleDevTools', accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I' },
                { type: 'separator' },
                { role: 'togglefullscreen' },
            ],
        },
        { role: 'windowMenu' },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
