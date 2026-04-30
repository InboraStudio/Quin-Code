// Global type declarations for Electron API

declare global {
    interface Window {
        electronAPI: {
            openFile: () => Promise<void>;
            openFolder: () => Promise<void>;
            saveFile: (defaultPath: string, content: string) => Promise<string | null>;
            readFile: (path: string) => Promise<{ success: boolean; content?: string; error?: string }>;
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

            // File operations
            renameFile: (oldPath: string, newPath: string) => Promise<{ success: boolean; error?: string }>;
            deleteFile: (path: string) => Promise<{ success: boolean; error?: string }>;
            createFile: (dirPath: string, fileName: string) => Promise<{ success: boolean; path?: string; fileName?: string; error?: string }>;
            createFolder: (dirPath: string, folderName: string) => Promise<{ success: boolean; path?: string; error?: string }>;
            moveFile: (sourcePath: string, destPath: string) => Promise<{ success: boolean; newPath?: string; error?: string }>;
            copyFile: (sourcePath: string, destPath: string) => Promise<{ success: boolean; newPath?: string; error?: string }>;
            showItemInFolder: (path: string) => Promise<{ success: boolean; error?: string }>;

            // Drag and Drop APIs
            checkIsDirectory: (path: string) => Promise<{ isDirectory: boolean; error?: string }>;
            openFolderInNewWindow: (folderPath: string) => Promise<{ success: boolean; error?: string }>;

            loadSettings: () => Promise<any>;
            saveSettings: (settings: any) => Promise<any>;
            loadRecentFiles: () => Promise<string[]>;
            clearRecentFiles: () => Promise<string[]>;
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
            // Terminal
            terminal: {
                create: (options: { id: string; cwd?: string; shell?: string }) => Promise<{ success: boolean; error?: string }>;
                write: (id: string, data: string) => Promise<void>;
                resize: (id: string, cols: number, rows: number) => Promise<void>;
                kill: (id: string) => Promise<void>;
                onData: (callback: (event: any, data: { id: string; data: string }) => void) => void;
                onExit: (callback: (event: any, data: { id: string; code?: number }) => void) => void;
            };
            getWorkspaceLineCount: (workspacePath: string | null) => Promise<number>;
            getSystemStats: () => Promise<{
                ram: { total: number; used: number; free: number; usagePercent: number };
                cpu: { usagePercent: number };
            }>;
            getInitialArgs: () => Promise<{
                file?: string;
                folder?: string;
                protocolUrl?: string;
            }>;
        };
    }
}

// Vite asset type declarations
declare module '*?url' {
    const url: string;
    export default url;
}

export { };
