/**
 * Preload bridge: exposes a typed, minimal `window.quin` API.
 * - Event subscriptions return an unsubscribe function (bugs B12, D11) and never leak ipcRenderer.
 * - Drag & drop: real DragEvents are inspected here (isolated world) and the dropped paths are
 *   granted in the main process. Page script cannot forge File objects with paths.
 */
import { contextBridge, ipcRenderer, IpcRendererEvent, webFrame, webUtils } from 'electron';

type Unsubscribe = () => void;

function on<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
    const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
}

const invoke = ipcRenderer.invoke.bind(ipcRenderer);

// ---- trusted drag & drop path capture ----
let lastDropped: string[] = [];
window.addEventListener(
    'drop',
    (event) => {
        const files = event.dataTransfer?.files;
        if (!files?.length) return;
        const paths: string[] = [];
        for (let i = 0; i < files.length; i++) {
            // File.path was removed in Electron 32; webUtils is the supported way to get the OS path.
            const p = webUtils.getPathForFile(files[i]);
            if (p) paths.push(p);
        }
        lastDropped = paths;
        if (paths.length) ipcRenderer.send('dnd:grant', paths);
    },
    true,
);

const api = {
    app: {
        info: () => invoke('app:info'),
        launchRequest: () => invoke('app:launchRequest'),
        onLaunch: (cb: (req: unknown) => void) => on('app:launch', cb),
        onCommand: (cb: (command: string) => void) => on('app:command', cb),
        onCloseRequested: (cb: () => void) => on('app:close-requested', () => cb()),
        confirmClose: () => ipcRenderer.send('app:confirmClose'),
        cancelClose: () => ipcRenderer.send('app:cancelClose'),
        setTheme: (theme: 'dark' | 'light') => invoke('app:setTheme', theme),
        systemTheme: () => invoke('app:systemTheme'),
        /** Paths of files dropped in the most recent drop event (already granted). */
        droppedPaths: () => [...lastDropped],
    },
    window: {
        newWindow: () => invoke('window:new'),
        close: () => invoke('window:close'),
        minimize: () => invoke('window:minimize'),
        toggleMaximize: () => invoke('window:toggleMaximize'),
        isMaximized: () => invoke('window:isMaximized'),
        onMaximizeChange: (cb: (maximized: boolean) => void) => on('window:maximized', cb),
        toggleFullScreen: () => invoke('window:toggleFullScreen'),
        toggleDevTools: () => invoke('window:toggleDevTools'),
        reload: () => invoke('window:reload'),
        setZoom: (factor: number) => webFrame.setZoomFactor(Math.min(Math.max(factor, 0.5), 3)),
        getZoom: () => webFrame.getZoomFactor(),
    },
    dialog: {
        openFolder: () => invoke('dialog:openFolder'),
        openFiles: (opts?: { filters?: { name: string; extensions: string[] }[]; title?: string; multi?: boolean }) => invoke('dialog:openFiles', opts),
        saveAs: (opts?: { defaultPath?: string; filters?: { name: string; extensions: string[] }[] }) => invoke('dialog:saveAs', opts ?? {}),
    },
    workspace: {
        open: (root: string) => invoke('workspace:open', root),
        close: () => invoke('workspace:close'),
    },
    fs: {
        readDir: (dir: string) => invoke('fs:readDir', dir),
        stat: (p: string) => invoke('fs:stat', p),
        readText: (p: string, opts?: { force?: boolean; limit?: number }) => invoke('fs:readText', p, opts),
        readBinary: (p: string, opts?: { limit?: number; head?: boolean }) => invoke('fs:readBinary', p, opts),
        writeText: (p: string, content: string, opts?: { eol?: 'LF' | 'CRLF'; bom?: boolean }) => invoke('fs:writeText', p, content, opts),
        writeBinary: (p: string, data: Uint8Array | ArrayBuffer) => invoke('fs:writeBinary', p, data),
        writeDataUrl: (p: string, dataUrl: string) => invoke('fs:writeDataUrl', p, dataUrl),
        createFile: (dir: string, name: string) => invoke('fs:createFile', dir, name),
        createFolder: (dir: string, name: string) => invoke('fs:createFolder', dir, name),
        rename: (p: string, newName: string) => invoke('fs:rename', p, newName),
        move: (p: string, destDir: string) => invoke('fs:move', p, destDir),
        copy: (p: string, destDir: string) => invoke('fs:copy', p, destDir),
        delete: (p: string, opts?: { permanent?: boolean }) => invoke('fs:delete', p, opts),
        onChanged: (cb: (e: { root: string; changes: { type: string; path: string }[] }) => void) => on('fs:changed', cb),
    },
    shell: {
        reveal: (p: string) => invoke('shell:reveal', p),
        openPath: (p: string) => invoke('shell:openPath', p),
        openExternal: (url: string) => invoke('shell:openExternal', url),
    },
    settings: {
        load: () => invoke('settings:load'),
        save: (value: Record<string, unknown>) => invoke('settings:save', value),
        path: () => invoke('settings:path'),
        onChanged: (cb: (value: Record<string, unknown>) => void) => on('settings:changed', cb),
    },
    recents: {
        list: () => invoke('recents:list'),
        add: (p: string, kind: 'file' | 'folder') => invoke('recents:add', p, kind),
        remove: (p: string) => invoke('recents:remove', p),
        clear: () => invoke('recents:clear'),
    },
    session: {
        get: () => invoke('session:get'),
        set: (session: { workspace: string | null; layout?: unknown }) => invoke('session:set', session),
    },
    search: {
        index: (workspace: string) => invoke('search:index', workspace),
        query: (workspace: string, query: string, options?: Record<string, unknown>) => invoke('search:query', workspace, query, options),
        dropIndex: (workspace: string) => invoke('search:dropIndex', workspace),
    },
    system: {
        stats: () => invoke('system:stats'),
        lineCount: (workspace: string) => invoke('system:lineCount', workspace),
    },
    terminal: {
        shells: () => invoke('terminal:shells'),
        create: (opts: { id: string; cwd?: string; shellId?: string; cols?: number; rows?: number }) => invoke('terminal:create', opts),
        write: (id: string, data: string) => ipcRenderer.send('terminal:write', id, data),
        resize: (id: string, cols: number, rows: number) => ipcRenderer.send('terminal:resize', id, cols, rows),
        kill: (id: string) => invoke('terminal:kill', id),
        onData: (cb: (e: { id: string; data: string }) => void) => on('terminal:data', cb),
        onExit: (cb: (e: { id: string; code?: number }) => void) => on('terminal:exit', cb),
    },
    disasm: {
        analyze: (p: string) => invoke('disasm:analyze', p),
        function: (p: string, address: number) => invoke('disasm:function', p, address),
        pseudocode: (p: string, address: number) => invoke('disasm:pseudocode', p, address),
        info: (p: string) => invoke('disasm:info', p),
        strings: (p: string, minLen: number) => invoke('disasm:strings', p, minLen),
        xrefs: (p: string, address: number) => invoke('disasm:xrefs', p, address),
        annotations: (p: string) => invoke('disasm:annotations', p),
        annotate: (p: string, change: { address: number; name?: string | null; comment?: string | null }) => invoke('disasm:annotate', p, change),
    },
    discord: {
        enable: () => invoke('discord:enable'),
        disable: () => invoke('discord:disable'),
        status: () => invoke('discord:status'),
        setActivity: (activity: Record<string, string> | null) => invoke('discord:activity', activity),
        onStatus: (cb: (status: string) => void) => on('discord:status', cb),
    },
};

export type QuinAPI = typeof api;

contextBridge.exposeInMainWorld('quin', api);
