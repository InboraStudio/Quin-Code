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
    writeImage: (path: string, dataUrl: string) => ipcRenderer.invoke('file:writeImage', { path, dataUrl }),
    readBinary: (path: string) => ipcRenderer.invoke('file:readBinary', path),
    writeBinary: (path: string, data: number[]) => ipcRenderer.invoke('file:writeBinary', { path, data }),
    writeFile: (path: string, content: string) =>
        ipcRenderer.invoke('file:write', { path, content }),
    fileExists: (path: string) => ipcRenderer.invoke('file:exists', path),
    readFolder: (path: string) => ipcRenderer.invoke('folder:read', path),
    watchFolder: (path: string) => ipcRenderer.invoke('folder:watch', path),
    unwatchFolder: (path: string) => ipcRenderer.invoke('folder:unwatch', path),
    onFolderChanged: (callback: (event: any, data: { workspacePath: string; eventType: string; filename: string }) => void) =>
        ipcRenderer.on('folder:changed', callback),

    // File operations
    renameFile: (oldPath: string, newPath: string) => ipcRenderer.invoke('file:rename', { oldPath, newPath }),
    deleteFile: (path: string) => ipcRenderer.invoke('file:delete', path),
    createFile: (dirPath: string, fileName: string) => ipcRenderer.invoke('file:createFile', { dirPath, fileName }),
    createFolder: (dirPath: string, folderName: string) => ipcRenderer.invoke('file:createFolder', { dirPath, folderName }),
    moveFile: (sourcePath: string, destPath: string) => ipcRenderer.invoke('file:move', { sourcePath, destPath }),
    copyFile: (sourcePath: string, destPath: string) => ipcRenderer.invoke('file:copy', { sourcePath, destPath }),
    showItemInFolder: (path: string) => ipcRenderer.invoke('shell:showItemInFolder', path),
    checkIsDirectory: (path: string) => ipcRenderer.invoke('file:checkIsDirectory', path),
    openFolderInNewWindow: (folderPath: string) => ipcRenderer.invoke('folder:openInNewWindow', folderPath),

    // Settings
    getInitialArgs: () => ipcRenderer.invoke('app:getInitialArgs'),
    loadSettings: () => ipcRenderer.invoke('settings:load'),
    saveSettings: (settings: any) => ipcRenderer.invoke('settings:save', settings),

    // Recent files
    loadRecentFiles: () => ipcRenderer.invoke('recentFiles:load'),
    clearRecentFiles: () => ipcRenderer.invoke('recentFiles:clear'),

    // Fast search (Rust-powered)
    searchFiles: (directory: string, pattern: string, options?: any) =>
        ipcRenderer.invoke('file:search', { directory, pattern, options }),
    countFiles: (directory: string, maxDepth?: number) =>
        ipcRenderer.invoke('file:countFiles', { directory, maxDepth }),

    // Global Search APIs
    search: {
        init: (workspacePath: string) =>
            ipcRenderer.invoke('search:init', workspacePath),
        query: (workspace: string, query: string, options?: any) =>
            ipcRenderer.invoke('search:query', { workspace, query, options }),
        updateFile: (workspace: string, filePath: string) =>
            ipcRenderer.invoke('search:updateFile', { workspace, filePath }),
    },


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

    // Open external URLs
    openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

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
            readFile: (path: string, workspacePath?: string | null) => Promise<{ success: boolean; content?: string; error?: string }>;
            readImage: (path: string) => Promise<{ success: boolean; dataUrl?: string; size?: number; mimeType?: string; error?: string }>;
            writeImage: (path: string, dataUrl: string) => Promise<{ success: boolean; error?: string }>;
            readBinary: (path: string) => Promise<{ success: boolean; data?: ArrayBuffer; size?: number; error?: string }>;
            writeBinary: (path: string, data: number[]) => Promise<{ success: boolean; error?: string }>;
            writeFile: (path: string, content: string) => Promise<{ success: boolean; error?: string }>;
            fileExists: (path: string) => Promise<boolean>;
            readFolder: (path: string) => Promise<any[]>;
            watchFolder: (path: string) => Promise<boolean>;
            unwatchFolder: (path: string) => Promise<{ success: boolean }>;
            onFolderChanged: (callback: (event: any, data: { workspacePath: string; eventType: string; filename: string }) => void) => void;
            getInitialArgs: () => Promise<any>;
            loadSettings: () => Promise<any>;
            saveSettings: (settings: any) => Promise<any>;
            loadRecentFiles: () => Promise<Array<{ filePath: string; workspacePath: string | null }>>;
            clearRecentFiles: () => Promise<Array<{ filePath: string; workspacePath: string | null }>>;

            // Drag and Drop APIs
            checkIsDirectory: (path: string) => Promise<{ isDirectory: boolean; error?: string }>;
            openFolderInNewWindow: (folderPath: string) => Promise<{ success: boolean; error?: string }>;

            // Fast search (Rust-powered)
            searchFiles: (directory: string, pattern: string, options?: {
                maxDepth?: number;
                caseSensitive?: boolean;
                includeHidden?: boolean;
                fileExtensions?: string[];
            }) => Promise<{ success: boolean; results?: string[]; time?: number; error?: string }>;
            countFiles: (directory: string, maxDepth?: number) => Promise<{ success: boolean; count?: number; error?: string }>;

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
            openExternal: (url: string) => Promise<void>;
            // Discord RPC
            discord: {
                connect: () => Promise<boolean>;
                disconnect: () => Promise<void>;
                setActivity: (details: any) => Promise<void>;
                getStatus: () => Promise<boolean>;
            };
            // Terminal API
            terminal: {
                create: (options: { id: string; cwd?: string; shell?: string }) => Promise<{ success: boolean; mode?: string; error?: string }>;
                write: (id: string, data: string) => Promise<void>;
                resize: (id: string, cols: number, rows: number) => Promise<{ success: boolean }>;
                kill: (id: string) => Promise<{ success: boolean }>;
                onData: (callback: (event: any, data: { id: string; data: string }) => void) => void;
                onExit: (callback: (event: any, data: { id: string; code?: number }) => void) => void;
            };
        };
    }
}
