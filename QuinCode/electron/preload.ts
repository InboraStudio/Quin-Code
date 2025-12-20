import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods to the renderer process
contextBridge.exposeInMainWorld('electronAPI', {
    // File operations
    openFile: () => ipcRenderer.invoke('dialog:openFile'),
    openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
    saveFile: (defaultPath: string, content: string) =>
        ipcRenderer.invoke('dialog:saveFile', { defaultPath, content }),
    readFile: (path: string) => ipcRenderer.invoke('file:read', path),
    readImage: (path: string) => ipcRenderer.invoke('file:readImage', path),
    readBinary: (path: string) => ipcRenderer.invoke('file:readBinary', path),
    writeFile: (path: string, content: string) =>
        ipcRenderer.invoke('file:write', { path, content }),
    fileExists: (path: string) => ipcRenderer.invoke('file:exists', path),
    readFolder: (path: string) => ipcRenderer.invoke('folder:read', path),

    // Settings
    loadSettings: () => ipcRenderer.invoke('settings:load'),
    saveSettings: (settings: any) => ipcRenderer.invoke('settings:save', settings),

    // Recent files
    loadRecentFiles: () => ipcRenderer.invoke('recentFiles:load'),
    clearRecentFiles: () => ipcRenderer.invoke('recentFiles:clear'),

    // System monitoring
    getSystemStats: () => ipcRenderer.invoke('system:getStats'),
    getWorkspaceLineCount: (workspacePath: string | null) => ipcRenderer.invoke('workspace:getLineCount', workspacePath),

    // Menu events
    onNewFile: (callback: () => void) =>
        ipcRenderer.on('menu:new-file', callback),
    onSave: (callback: () => void) =>
        ipcRenderer.on('menu:save', callback),
    onSaveAs: (callback: () => void) =>
        ipcRenderer.on('menu:save-as', callback),
    onFind: (callback: () => void) =>
        ipcRenderer.on('menu:find', callback),
    onReplace: (callback: () => void) =>
        ipcRenderer.on('menu:replace', callback),
    onFileOpened: (callback: (event: any, data: { path: string, content: string }) => void) =>
        ipcRenderer.on('file:opened', callback),
    onFolderOpened: (callback: (event: any, data: { path: string, tree: any[] }) => void) =>
        ipcRenderer.on('folder:opened', callback),

    // Remove listeners
    removeAllListeners: (channel: string) =>
        ipcRenderer.removeAllListeners(channel),

    // Discord RPC
    discord: {
        connect: () => ipcRenderer.invoke('discord:connect'),
        disconnect: () => ipcRenderer.invoke('discord:disconnect'),
        setActivity: (details: any) => ipcRenderer.invoke('discord:setActivity', details),
        getStatus: () => ipcRenderer.invoke('discord:status')
    },

    // Terminal
    terminal: {
        create: (options: { id: string; cwd?: string; shell?: string }) =>
            ipcRenderer.invoke('terminal:create', options),
        write: (id: string, data: string) =>
            ipcRenderer.invoke('terminal:write', { id, data }),
        resize: (id: string, cols: number, rows: number) =>
            ipcRenderer.invoke('terminal:resize', { id, cols, rows }),
        kill: (id: string) =>
            ipcRenderer.invoke('terminal:kill', { id }),
        onData: (callback: (event: any, data: { id: string; data: string }) => void) =>
            ipcRenderer.on('terminal:data', callback),
        onExit: (callback: (event: any, data: { id: string; code?: number }) => void) =>
            ipcRenderer.on('terminal:exit', callback)
    }
});

// Type definitions for TypeScript
declare global {
    interface Window {
        electronAPI: {
            openFile: () => Promise<void>;
            openFolder: () => Promise<void>;
            saveFile: (defaultPath: string, content: string) => Promise<string | null>;
            readFile: (path: string) => Promise<{ success: boolean; content?: string; error?: string }>;
            readImage: (path: string) => Promise<{ success: boolean; dataUrl?: string; size?: number; mimeType?: string; error?: string }>;
            readBinary: (path: string) => Promise<{ success: boolean; data?: ArrayBuffer; size?: number; error?: string }>;
            writeFile: (path: string, content: string) => Promise<{ success: boolean; error?: string }>;
            fileExists: (path: string) => Promise<boolean>;
            readFolder: (path: string) => Promise<any[]>;
            loadSettings: () => Promise<any>;
            saveSettings: (settings: any) => Promise<any>;
            loadRecentFiles: () => Promise<string[]>;
            clearRecentFiles: () => Promise<string[]>;
            getSystemStats: () => Promise<{
                ram: { total: number; used: number; free: number; usagePercent: number };
                cpu: { usagePercent: number };
            }>;
            getWorkspaceLineCount: (workspacePath: string | null) => Promise<number>;
            onNewFile: (callback: () => void) => void;
            onSave: (callback: () => void) => void;
            onSaveAs: (callback: () => void) => void;
            onFind: (callback: () => void) => void;
            onReplace: (callback: () => void) => void;
            onFileOpened: (callback: (event: any, data: { path: string; content: string }) => void) => void;
            onFolderOpened: (callback: (event: any, data: { path: string; tree: any[] }) => void) => void;
            removeAllListeners: (channel: string) => void;
            // Discord RPC
            discord: {
                connect: () => Promise<boolean>;
                disconnect: () => Promise<void>;
                setActivity: (details: any) => Promise<void>;
                getStatus: () => Promise<boolean>;
            };
        };
    }
}
