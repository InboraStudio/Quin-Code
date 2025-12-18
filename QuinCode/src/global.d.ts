// Global type declarations for Electron API

declare global {
    interface Window {
        electronAPI: {
            openFile: () => Promise<void>;
            openFolder: () => Promise<void>;
            saveFile: (defaultPath: string, content: string) => Promise<string | null>;
            readFile: (path: string) => Promise<{ success: boolean; content?: string; error?: string }>;
            readImage: (path: string) => Promise<{ success: boolean; dataUrl?: string; size?: number; mimeType?: string; error?: string }>;
            writeFile: (path: string, content: string) => Promise<{ success: boolean; error?: string }>;
            fileExists: (path: string) => Promise<boolean>;
            readFolder: (path: string) => Promise<any[]>;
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
        };
    }
}

export { };
