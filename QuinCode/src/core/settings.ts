// Settings Manager - JSON-based configuration system

export interface EditorSettings {
    fontSize: number;
    fontFamily: string;
    tabSize: number;
    wordWrap: string;
    minimap: boolean;
    autoSave: boolean;
    autoSaveDelay: number;
    lineNumbers: string;
    renderWhitespace: string;
    autoIndent?: boolean;
    backgroundImage?: {
        enabled: boolean;
        imageId?: string;
        imagePath: string;
        position: string;
        opacity: number;
        size: number;
        rotation?: number;
        flipHorizontal?: boolean;
        customX?: number;
        customY?: number;
    };
}

export interface FeaturesSettings {
    showWorkspaceLines: boolean;
    showMemoryUsage: boolean;
    showCPUUsage: boolean;
    showDiscord: boolean;
    showMinimap: boolean; // Moving minimap here too effectively, or syncing it
}

export interface ThemeSettings {
    current: string;
    sidebarOpacity?: number; // Transparency percentage (0-100)
    codeHighlightTheme?: string; // Code syntax highlighting theme: 'quincode' or 'tokyo-night'
    customThemePath?: string;  // Optional path to custom VS Code theme JSON
}

export interface WindowSettings {
    width: number;
    height: number;
    maximized: boolean;
}

export interface ShortcutSettings {
    preset: 'default' | 'vscode' | 'custom';
    customOverrides: Record<string, any>;
    showWelcome: boolean;
}

export interface ImageToolsSettings {
    backgroundRemoval: {
        quality: 'low' | 'medium' | 'high';
        outputFormat: 'png' | 'webp';
        autoPreview: boolean;
    };
}

export interface AppSettings {
    editor: EditorSettings;
    theme: ThemeSettings;
    window: WindowSettings;
    shortcuts?: ShortcutSettings;
    imageTools?: ImageToolsSettings;
    features?: FeaturesSettings;
}

const DEFAULT_SETTINGS: AppSettings = {
    editor: {
        fontSize: 14,
        fontFamily: 'JetBrains Mono, Consolas, Courier New, monospace',
        tabSize: 2,
        wordWrap: 'on',
        minimap: true,
        autoSave: true,
        autoSaveDelay: 1000,
        lineNumbers: 'off',
        renderWhitespace: 'selection',
        autoIndent: true,
        backgroundImage: {
            enabled: true,
            imageId: 'beauty-hunt',
            imagePath: './UwU Hehe/Beauty Hunt.png',
            position: 'bottom-right',
            opacity: 30,
            size: 40,
            rotation: 0,
            flipHorizontal: false,
            customX: 80,
            customY: 80
        }
    },
    theme: {
        current: 'dark',
        sidebarOpacity: 60,
        codeHighlightTheme: 'quincode'
    },
    window: {
        width: 1200,
        height: 800,
        maximized: false
    },
    shortcuts: {
        preset: 'default',
        customOverrides: {},
        showWelcome: true
    },
    imageTools: {
        backgroundRemoval: {
            quality: 'medium',
            outputFormat: 'png',
            autoPreview: true
        }
    },
    features: {
        showWorkspaceLines: true,
        showMemoryUsage: true,
        showCPUUsage: true,
        showDiscord: true,
        showMinimap: true
    }
};

export class SettingsManager {
    private settings: AppSettings = DEFAULT_SETTINGS;
    private listeners: ((settings: AppSettings) => void)[] = [];

    async load(): Promise<AppSettings> {
        try {
            const loaded = await window.electronAPI.loadSettings();
            this.settings = this.mergeSettings(DEFAULT_SETTINGS, loaded);
        } catch (e) {
            console.error('Failed to load settings:', e);
            this.settings = DEFAULT_SETTINGS;
        }
        return this.settings;
    }

    private mergeSettings(defaults: AppSettings, loaded: Partial<AppSettings>): AppSettings {
        return {
            editor: {
                ...defaults.editor,
                ...loaded?.editor,
                // Deep merge backgroundImage to preserve all properties
                backgroundImage: loaded?.editor?.backgroundImage ? {
                    ...defaults.editor.backgroundImage,
                    ...loaded.editor.backgroundImage
                } : defaults.editor.backgroundImage
            },
            theme: { 
                ...defaults.theme, 
                ...loaded?.theme,
                sidebarOpacity: loaded?.theme?.sidebarOpacity ?? defaults.theme.sidebarOpacity ?? 60
            },
            window: { ...defaults.window, ...loaded?.window },
            shortcuts: {
                preset: loaded?.shortcuts?.preset || defaults.shortcuts?.preset || 'default',
                customOverrides: loaded?.shortcuts?.customOverrides || defaults.shortcuts?.customOverrides || {},
                showWelcome: loaded?.shortcuts?.showWelcome !== undefined ? loaded.shortcuts.showWelcome : (defaults.shortcuts?.showWelcome ?? true)
            },
            imageTools: {
                backgroundRemoval: {
                    quality: loaded?.imageTools?.backgroundRemoval?.quality || defaults.imageTools?.backgroundRemoval?.quality || 'medium',
                    outputFormat: loaded?.imageTools?.backgroundRemoval?.outputFormat || defaults.imageTools?.backgroundRemoval?.outputFormat || 'png',
                    autoPreview: loaded?.imageTools?.backgroundRemoval?.autoPreview ?? defaults.imageTools?.backgroundRemoval?.autoPreview ?? true
                }
            },
            features: {
                showWorkspaceLines: loaded?.features?.showWorkspaceLines ?? defaults.features?.showWorkspaceLines ?? true,
                showMemoryUsage: loaded?.features?.showMemoryUsage ?? defaults.features?.showMemoryUsage ?? true,
                showCPUUsage: loaded?.features?.showCPUUsage ?? defaults.features?.showCPUUsage ?? true,
                showDiscord: loaded?.features?.showDiscord ?? defaults.features?.showDiscord ?? true,
                showMinimap: loaded?.features?.showMinimap ?? defaults.features?.showMinimap ?? true
            }
        };
    }

    getSettings(): AppSettings {
        return this.settings;
    }

    get<K extends keyof AppSettings>(key: K): AppSettings[K] {
        return this.settings[key];
    }

    async update(partial: Partial<AppSettings>): Promise<void> {
        console.log('💾 SettingsManager.update() called with:', partial);
        this.settings = this.mergeSettings(this.settings, partial);
        console.log('💾 Merged settings (backgroundImage):', this.settings.editor.backgroundImage);
        await window.electronAPI.saveSettings(this.settings);
        console.log('✅ Settings saved to file');
        this.notifyListeners();
    }

    async reset(): Promise<void> {
        this.settings = DEFAULT_SETTINGS;
        await window.electronAPI.saveSettings(this.settings);
        this.notifyListeners();
    }

    onChange(callback: (settings: AppSettings) => void): () => void {
        this.listeners.push(callback);
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index > -1) this.listeners.splice(index, 1);
        };
    }

    private notifyListeners(): void {
        this.listeners.forEach(cb => cb(this.settings));
    }
}
