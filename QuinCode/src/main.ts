// QuinCode Editor - Main Entry Point
import * as monaco from 'monaco-editor';
import { SettingsManager } from './core/settings';
import { ThemeManager } from './core/theme';
import { TabManager } from './components/tabs';
import { FileExplorer } from './components/file-explorer';
import { StatusBar } from './components/status-bar';
import { FindReplace } from './components/find-replace';
import { EditorManager } from './components/editor';
import { KeybindingsManager } from './core/keybindings';
import { ImagePreview } from './components/image-preview';
import { MenuBarManager } from './components/menubar';
import { LayoutManager } from './components/layout';
import { DiscordRPC } from './tools/DiscordRPC';

// Initialize managers
let settingsManager: SettingsManager;
let themeManager: ThemeManager;
let tabManager: TabManager;
let fileExplorer: FileExplorer;
let statusBar: StatusBar;
let findReplace: FindReplace;
let editorManager: EditorManager;
let keybindingsManager: KeybindingsManager;
let imagePreview: ImagePreview;
let menuBarManager: MenuBarManager;

// Monaco workers are handled by vite-plugin-monaco-editor

// Initialize the application
async function init() {
    console.log('🚀 QuinCode Editor initializing...');

    // Load settings
    settingsManager = new SettingsManager();
    await settingsManager.load();

    // Initialize theme
    themeManager = new ThemeManager(settingsManager);
    themeManager.init();

    // Initialize status bar
    statusBar = new StatusBar();

    // Initialize Discord RPC
    const discordRpc = DiscordRPC.getInstance();
    statusBar.setupDiscord(discordRpc);

    // Initialize editor manager
    editorManager = new EditorManager(settingsManager, statusBar);
    await editorManager.init();

    // Initialize image preview
    imagePreview = new ImagePreview();
    imagePreview.init();

    // Initialize tab manager (needs imagePreview)
    tabManager = new TabManager(editorManager, settingsManager, imagePreview);
    tabManager.init();

    // Initialize file explorer
    fileExplorer = new FileExplorer(tabManager, imagePreview);
    fileExplorer.init();

    // Initialize find/replace
    findReplace = new FindReplace(editorManager);
    findReplace.init();

    // Initialize keybindings
    keybindingsManager = new KeybindingsManager(
        editorManager,
        tabManager,
        findReplace,
        settingsManager,
        themeManager
    );
    keybindingsManager.init();

    // Initialize custom menu bar
    menuBarManager = new MenuBarManager();
    menuBarManager.init();

    // Initialize layout manager
    const layoutManager = new LayoutManager();
    layoutManager.init();

    // Setup UI event listeners
    setupUIListeners();

    // Setup IPC listeners
    setupIPCListeners();

    // Load recent files
    await loadRecentFiles();

    console.log('✅ QuinCode Editor ready!');
}

function setupUIListeners() {
    // Toolbar buttons
    document.getElementById('btn-new')?.addEventListener('click', () => tabManager.createNewTab());
    document.getElementById('btn-open')?.addEventListener('click', () => window.electronAPI.openFile());
    document.getElementById('btn-save')?.addEventListener('click', () => tabManager.saveCurrentTab());
    document.getElementById('btn-find')?.addEventListener('click', () => findReplace.show('find'));
    document.getElementById('btn-replace')?.addEventListener('click', () => findReplace.show('replace'));
    document.getElementById('btn-settings')?.addEventListener('click', () => toggleSettingsPanel());
    document.getElementById('btn-theme')?.addEventListener('click', () => themeManager.toggle());

    // Sidebar buttons
    document.getElementById('btn-open-folder')?.addEventListener('click', () => window.electronAPI.openFolder());
    document.getElementById('btn-open-folder-empty')?.addEventListener('click', () => window.electronAPI.openFolder());

    // Welcome screen buttons
    document.getElementById('welcome-new')?.addEventListener('click', () => tabManager.createNewTab());
    document.getElementById('welcome-open')?.addEventListener('click', () => window.electronAPI.openFile());
    document.getElementById('welcome-folder')?.addEventListener('click', () => window.electronAPI.openFolder());

    // Settings panel
    document.getElementById('settings-close')?.addEventListener('click', () => hideSettingsPanel());
    document.getElementById('settings-save')?.addEventListener('click', () => saveSettingsFromPanel());
    document.getElementById('settings-reset')?.addEventListener('click', () => resetSettings());

    // Settings inputs
    setupSettingsInputListeners();
}

function setupSettingsInputListeners() {
    const fontSizeInput = document.getElementById('setting-font-size') as HTMLInputElement;
    const tabSizeInput = document.getElementById('setting-tab-size') as HTMLInputElement;
    const wordWrapInput = document.getElementById('setting-word-wrap') as HTMLSelectElement;
    const minimapInput = document.getElementById('setting-minimap') as HTMLInputElement;
    const autosaveInput = document.getElementById('setting-autosave') as HTMLInputElement;
    const themeInput = document.getElementById('setting-theme') as HTMLSelectElement;

    // Load current settings into inputs
    const settings = settingsManager.getSettings();
    fontSizeInput.value = settings.editor.fontSize.toString();
    tabSizeInput.value = settings.editor.tabSize.toString();
    wordWrapInput.value = settings.editor.wordWrap;
    minimapInput.checked = settings.editor.minimap;
    autosaveInput.checked = settings.editor.autoSave;
    themeInput.value = settings.theme.current;
}

function toggleSettingsPanel() {
    const panel = document.getElementById('settings-panel');
    panel?.classList.toggle('hidden');
    if (!panel?.classList.contains('hidden')) {
        setupSettingsInputListeners();
    }
}

function hideSettingsPanel() {
    document.getElementById('settings-panel')?.classList.add('hidden');
}

async function saveSettingsFromPanel() {
    const fontSizeInput = document.getElementById('setting-font-size') as HTMLInputElement;
    const tabSizeInput = document.getElementById('setting-tab-size') as HTMLInputElement;
    const wordWrapInput = document.getElementById('setting-word-wrap') as HTMLSelectElement;
    const minimapInput = document.getElementById('setting-minimap') as HTMLInputElement;
    const autosaveInput = document.getElementById('setting-autosave') as HTMLInputElement;
    const themeInput = document.getElementById('setting-theme') as HTMLSelectElement;

    const newSettings = {
        editor: {
            ...settingsManager.getSettings().editor,
            fontSize: parseInt(fontSizeInput.value) || 14,
            tabSize: parseInt(tabSizeInput.value) || 2,
            wordWrap: wordWrapInput.value,
            minimap: minimapInput.checked,
            autoSave: autosaveInput.checked
        },
        theme: {
            current: themeInput.value
        }
    };

    await settingsManager.update(newSettings);
    editorManager.applySettings();
    themeManager.setTheme(themeInput.value);
    hideSettingsPanel();
}

async function resetSettings() {
    await settingsManager.reset();
    setupSettingsInputListeners();
    editorManager.applySettings();
    themeManager.init();
}

function setupIPCListeners() {
    // Menu events
    window.electronAPI.onNewFile(() => tabManager.createNewTab());
    window.electronAPI.onSave(() => tabManager.saveCurrentTab());
    window.electronAPI.onSaveAs(() => tabManager.saveCurrentTabAs());
    window.electronAPI.onFind(() => findReplace.show('find'));
    window.electronAPI.onReplace(() => findReplace.show('replace'));

    // File opened from menu
    window.electronAPI.onFileOpened((_event, data) => {
        tabManager.openFile(data.path, data.content);
        hideWelcomeScreen();
    });

    // Folder opened from menu
    window.electronAPI.onFolderOpened((_event, data) => {
        fileExplorer.loadTree(data.path, data.tree);
        hideWelcomeScreen();
    });
}

async function loadRecentFiles() {
    const recentFiles = await window.electronAPI.loadRecentFiles();
    const listEl = document.getElementById('recent-files-list');
    const containerEl = document.getElementById('recent-files-container');

    if (!listEl || !containerEl) return;

    if (recentFiles.length === 0) {
        containerEl.style.display = 'none';
        return;
    }

    containerEl.style.display = 'block';
    listEl.innerHTML = '';

    recentFiles.slice(0, 5).forEach(filePath => {
        const li = document.createElement('li');
        const fileName = filePath.split(/[/\\]/).pop() || filePath;
        li.innerHTML = `<span class="file-name">${fileName}</span><span class="file-path">${filePath}</span>`;
        li.addEventListener('click', async () => {
            const result = await window.electronAPI.readFile(filePath);
            if (result.success && result.content !== undefined) {
                tabManager.openFile(filePath, result.content);
                hideWelcomeScreen();
            }
        });
        listEl.appendChild(li);
    });
}

function hideWelcomeScreen() {
    document.getElementById('welcome-screen')?.classList.add('hidden');
}

// Start the application
init().catch(console.error);

// Export for use in other modules
export {
    settingsManager,
    themeManager,
    tabManager,
    fileExplorer,
    statusBar,
    findReplace,
    editorManager,
    keybindingsManager,
    imagePreview,
    hideWelcomeScreen
};
