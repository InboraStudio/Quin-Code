// QuinCode Editor - Main Entry Point
import * as monaco from 'monaco-editor';
import { SettingsManager } from './core/settings';
import { ThemeManager } from './core/theme';
import { TabManager } from './components/tabs';
import { FileExplorer } from './components/file-explorer';
import { StatusBar } from './components/status-bar';
import { FindReplace } from './components/find-replace';
import { EditorManager } from './components/editor';
import { ImagePreview } from './components/image-preview';
import { BinaryViewer } from './components/binary-viewer';
import { ModelViewer } from './components/model-viewer';
import { AudioViewer } from './components/audio-viewer';
import { MarkdownPreview } from './components/markdown-preview';
import { MenuBarManager } from './components/menubar';
import { LayoutManager } from './components/layout';
import { DiscordRPC } from './tools/DiscordRPC';
import { TerminalManager } from './components/terminal-manager';
import { SystemMonitor } from './components/system-monitor';
import { errorHandler, handleError, ErrorCategory, ErrorSeverity } from './utils/error-handler';
import { shortcutsManager, ShortcutsManager, ShortcutSettings, PresetName } from './core/shortcuts-manager';
import { ShortcutsPanel } from './components/shortcuts-panel';
import { ShortcutsWelcome } from './components/shortcuts-welcome';
import { AlgorithmVisualizer } from './components/algorithm-visualizer';
import { UnsupportedFileWarning } from './components/unsupported-file-warning';

// Extended settings interface for shortcuts
interface ExtendedSettings {
    shortcuts?: ShortcutSettings;
    [key: string]: any;
}
// Initialize managers
let settingsManager: SettingsManager;
let themeManager: ThemeManager;
let tabManager: TabManager;
let fileExplorer: FileExplorer;
let statusBar: StatusBar;
let findReplace: FindReplace;
let editorManager: EditorManager;
let imagePreview: ImagePreview;
let binaryViewer: BinaryViewer;
let modelViewer: ModelViewer;
let audioViewer: AudioViewer;
let markdownPreview: MarkdownPreview;
let menuBarManager: MenuBarManager;
let terminalManager: TerminalManager;
let systemMonitor: SystemMonitor;
let shortcutsPanel: ShortcutsPanel;
let shortcutsWelcome: ShortcutsWelcome;
let algorithmVisualizer: AlgorithmVisualizer;
let unsupportedFileWarning: UnsupportedFileWarning;

// Monaco workers are handled by vite-plugin-monaco-editor

// Initialize the application
async function init() {
    try {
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
        // CONNECT TO DISCORD
        discordRpc.connect().catch(err => console.error('Failed to auto-connect to Discord:', err));

        // Initialize editor manager
        editorManager = new EditorManager(settingsManager, statusBar);
        await editorManager.init();

        // Load custom theme from settings if configured
        const customThemePath = settingsManager.getSettings().theme?.customThemePath;
        if (customThemePath) {
            try {
                const themeExists = await window.electronAPI.fileExists(customThemePath);
                if (themeExists) {
                    await editorManager.loadCustomTheme(customThemePath);
                } else {
                    console.warn('Custom theme file not found, using default theme');
                }
            } catch (themeError) {
                handleError(
                    'Failed to load custom theme, using default',
                    ErrorCategory.MONACO,
                    ErrorSeverity.LOW,
                    themeError instanceof Error ? themeError : new Error(String(themeError))
                );
            }
        }

        // Initialize image preview
        imagePreview = new ImagePreview();
        imagePreview.init();

        // Initialize binary viewer
        binaryViewer = new BinaryViewer();
        binaryViewer.init();

        // Initialize 3D model viewer
        modelViewer = new ModelViewer();
        modelViewer.init();

        // Initialize audio viewer
        audioViewer = new AudioViewer();
        audioViewer.init();

        // Initialize markdown preview
        markdownPreview = new MarkdownPreview();
        markdownPreview.init();

        // Initialize tab manager (needs imagePreview, binaryViewer, modelViewer, audioViewer, markdownPreview)
        tabManager = new TabManager(editorManager, settingsManager, imagePreview, binaryViewer, modelViewer, audioViewer, markdownPreview);
        tabManager.init();

        // Initialize unsupported file warning dialog
        unsupportedFileWarning = new UnsupportedFileWarning();
        unsupportedFileWarning.init();

        // Initialize file explorer (needs tabManager, imagePreview, binaryViewer, modelViewer, statusBar, and unsupportedFileWarning)
        fileExplorer = new FileExplorer(tabManager, imagePreview, binaryViewer, modelViewer, statusBar, unsupportedFileWarning);
        fileExplorer.init();

        // Initialize find/replace
        findReplace = new FindReplace(editorManager);
        findReplace.init();

        // Initialize custom menu bar
        menuBarManager = new MenuBarManager();
        menuBarManager.init();

        // Initialize layout manager
        const layoutManager = new LayoutManager();
        layoutManager.init();

        // Initialize terminal manager
        terminalManager = new TerminalManager();
        terminalManager.init();

        // Initialize system monitor
        systemMonitor = new SystemMonitor();
        systemMonitor.start();

        // Initialize shortcuts system
        await initializeShortcuts();

        // Initialize shortcuts panel
        shortcutsPanel = new ShortcutsPanel();
        shortcutsPanel.init();

        // Initialize shortcuts welcome screen
        shortcutsWelcome = new ShortcutsWelcome();
        shortcutsWelcome.init();

        // Initialize algorithm visualizer (non-blocking)
        try {
            algorithmVisualizer = new AlgorithmVisualizer();
            await algorithmVisualizer.init();
        } catch (error) {
            console.warn('⚠️ Deep View visualizer failed to initialize:', error);
            console.warn('Deep View will be unavailable. This may be due to CSP restrictions.');
            // Continue app initialization - visualizer is optional
        }

        // Setup UI event listeners
        setupUIListeners();

        // Setup IPC listeners
        setupIPCListeners();

        // Load recent files
        await loadRecentFiles();

        // Check if first run and show welcome
        checkFirstRun();

        console.log('✅ QuinCode Editor ready!');
    } catch (error) {
        console.error('❌ Failed to initialize QuinCode Editor:', error);
        handleError(
            'Critical error during application initialization. Please restart the application.',
            ErrorCategory.SYSTEM,
            ErrorSeverity.CRITICAL,
            error instanceof Error ? error : new Error(String(error)),
            { phase: 'initialization' }
        );

        // Show a simple error message if DOM is available
        const appEl = document.getElementById('app');
        if (appEl) {
            appEl.innerHTML = `
                <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; padding: 20px; text-align: center;">
                    <h2 style="color: #f14c4c; margin-bottom: 16px;">⚠️ Initialization Error</h2>
                    <p style="color: #cccccc; margin-bottom: 24px;">QuinCode failed to initialize properly.</p>
                    <p style="color: #9d9d9d; font-size: 12px;">Error: ${error instanceof Error ? error.message : String(error)}</p>
                    <button onclick="location.reload()" style="margin-top: 24px; padding: 8px 16px; background: #007acc; color: white; border: none; border-radius: 4px; cursor: pointer;">
                        Reload Application
                    </button>
                </div>
            `;
        }
    }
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

    // Custom events from menu bar
    window.addEventListener('show-shortcuts-panel', () => shortcutsPanel.show());
    window.addEventListener('toggle-deepview', () => {
        if (algorithmVisualizer) {
            algorithmVisualizer.toggle();
        } else {
            console.warn('Deep View is not available. It may have failed to initialize due to CSP restrictions.');
        }
        // Note: Code loading will happen when user explicitly clicks "Play" in the visualizer
        // This avoids needing to access editor/tab internals
    });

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

    // Background image settings
    const bgEnabledInput = document.getElementById('setting-bg-enabled') as HTMLInputElement;
    const bgPositionInput = document.getElementById('setting-bg-position') as HTMLSelectElement;
    const bgOpacityInput = document.getElementById('setting-bg-opacity') as HTMLInputElement;
    const bgSizeInput = document.getElementById('setting-bg-size') as HTMLInputElement;
    const bgOpacityValue = document.getElementById('bg-opacity-value');
    const bgSizeValue = document.getElementById('bg-size-value');

    // Load current settings into inputs
    const settings = settingsManager.getSettings();
    fontSizeInput.value = settings.editor.fontSize.toString();
    tabSizeInput.value = settings.editor.tabSize.toString();
    wordWrapInput.value = settings.editor.wordWrap;
    minimapInput.checked = settings.editor.minimap;
    autosaveInput.checked = settings.editor.autoSave;
    themeInput.value = settings.theme.current;

    // Load background image settings
    if (settings.editor.backgroundImage) {
        bgEnabledInput.checked = settings.editor.backgroundImage.enabled;
        bgPositionInput.value = settings.editor.backgroundImage.position;
        bgOpacityInput.value = settings.editor.backgroundImage.opacity.toString();
        bgSizeInput.value = settings.editor.backgroundImage.size.toString();
        if (bgOpacityValue) bgOpacityValue.textContent = settings.editor.backgroundImage.opacity.toString();
        if (bgSizeValue) bgSizeValue.textContent = settings.editor.backgroundImage.size.toString();
    }

    // Update slider value displays
    bgOpacityInput?.addEventListener('input', (e) => {
        if (bgOpacityValue) bgOpacityValue.textContent = (e.target as HTMLInputElement).value;
    });
    bgSizeInput?.addEventListener('input', (e) => {
        if (bgSizeValue) bgSizeValue.textContent = (e.target as HTMLInputElement).value;
    });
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

    // Background image settings
    const bgEnabledInput = document.getElementById('setting-bg-enabled') as HTMLInputElement;
    const bgPositionInput = document.getElementById('setting-bg-position') as HTMLSelectElement;
    const bgOpacityInput = document.getElementById('setting-bg-opacity') as HTMLInputElement;
    const bgSizeInput = document.getElementById('setting-bg-size') as HTMLInputElement;

    const newSettings = {
        editor: {
            ...settingsManager.getSettings().editor,
            fontSize: parseInt(fontSizeInput.value) || 14,
            tabSize: parseInt(tabSizeInput.value) || 2,
            wordWrap: wordWrapInput.value,
            minimap: minimapInput.checked,
            autoSave: autosaveInput.checked,
            backgroundImage: {
                enabled: bgEnabledInput.checked,
                imagePath: './editor-backgrounds/editor-bg.png',
                position: bgPositionInput.value,
                opacity: parseInt(bgOpacityInput.value) || 30,
                size: parseInt(bgSizeInput.value) || 40
            }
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

        // Dispatch custom event for terminal manager to set default CWD
        window.dispatchEvent(new CustomEvent('folder-opened', { detail: { path: data.path } }));
    });
}

async function loadRecentFiles() {
    try {
        const recentFiles = await window.electronAPI.loadRecentFiles();
        const listEl = document.getElementById('recent-files-list');
        const containerEl = document.getElementById('recent-files-container');

        if (!listEl || !containerEl) {
            console.warn('Recent files UI elements not found');
            return;
        }

        if (recentFiles.length === 0) {
            containerEl.style.display = 'none';
            return;
        }

        containerEl.style.display = 'block';
        listEl.innerHTML = '';

        recentFiles.slice(0, 5).forEach(entry => {
            // Handle both string and object formats
            const filePath = typeof entry === 'string' ? entry : (entry as any).filePath;
            if (!filePath || typeof filePath !== 'string') return;

            const li = document.createElement('li');
            const fileName = filePath.split(/[/\\]/).pop() || filePath;
            li.innerHTML = `<span class="file-name">${fileName}</span><span class="file-path">${filePath}</span>`;
            li.addEventListener('click', async () => {
                try {
                    // Get parent directory from file path
                    const pathSeparator = filePath.includes('/') ? '/' : '\\';
                    const lastSeparatorIndex = filePath.lastIndexOf(pathSeparator);
                    const folderPath = filePath.substring(0, lastSeparatorIndex);

                    // Load the folder tree structure
                    try {
                        const tree = await window.electronAPI.readFolder(folderPath);
                        fileExplorer.loadTree(folderPath, tree);

                        // Dispatch custom event for terminal manager to set default CWD
                        window.dispatchEvent(new CustomEvent('folder-opened', { detail: { path: folderPath } }));
                    } catch (folderError) {
                        console.warn('Could not load folder tree:', folderError);
                        // Continue to open file even if folder loading fails
                    }

                    // Read and open the file
                    const result = await window.electronAPI.readFile(filePath);
                    if (result.success && result.content !== undefined) {
                        tabManager.openFile(filePath, result.content);
                        hideWelcomeScreen();
                    } else {
                        handleError(
                            `Failed to open file: ${result.error || 'Unknown error'}`,
                            ErrorCategory.FILE_OPERATION,
                            ErrorSeverity.MEDIUM,
                            undefined,
                            { filePath }
                        );
                    }
                } catch (error) {
                    handleError(
                        `Error opening recent file: ${fileName}`,
                        ErrorCategory.FILE_OPERATION,
                        ErrorSeverity.MEDIUM,
                        error instanceof Error ? error : new Error(String(error)),
                        { filePath }
                    );
                }
            });
            listEl.appendChild(li);
        });
    } catch (error) {
        console.error('Failed to load recent files:', error);
        handleError(
            'Failed to load recent files list',
            ErrorCategory.FILE_OPERATION,
            ErrorSeverity.LOW,
            error instanceof Error ? error : new Error(String(error))
        );
    }
}

function hideWelcomeScreen() {
    document.getElementById('welcome-screen')?.classList.add('hidden');
}

/**
 * Initialize the shortcuts system and register action handlers
 */
async function initializeShortcuts(): Promise<void> {
    // Load shortcuts settings with proper typing
    const settings = settingsManager.getSettings() as ExtendedSettings;
    const shortcutSettings = settings.shortcuts;

    if (shortcutSettings) {
        await shortcutsManager.init(shortcutSettings);
    } else {
        await shortcutsManager.init();
    }

    // Register action handlers
    registerShortcutActions();
}

/**
 * Register all shortcut action handlers
 */
function registerShortcutActions(): void {
    // File operations
    shortcutsManager.registerAction('file.new', () => tabManager.createNewTab());
    shortcutsManager.registerAction('file.open', () => window.electronAPI.openFile());
    shortcutsManager.registerAction('file.openFolder', () => window.electronAPI.openFolder());
    shortcutsManager.registerAction('file.save', () => tabManager.saveCurrentTab());
    shortcutsManager.registerAction('file.saveAs', () => tabManager.saveCurrentTabAs());
    shortcutsManager.registerAction('file.closeTab', () => tabManager.closeCurrentTab());

    // Edit operations
    shortcutsManager.registerAction('edit.find', () => findReplace.show('find'));
    shortcutsManager.registerAction('edit.replace', () => findReplace.show('replace'));

    // View operations
    shortcutsManager.registerAction('view.toggleSidebar', () => {
        const sidebar = document.getElementById('sidebar');
        sidebar?.classList.toggle('collapsed');
    });
    shortcutsManager.registerAction('view.toggleTerminal', () => terminalManager.togglePanel());
    shortcutsManager.registerAction('view.settings', () => toggleSettingsPanel());
    shortcutsManager.registerAction('view.shortcuts', () => shortcutsPanel.show());

    // Navigation
    shortcutsManager.registerAction('navigation.nextTab', () => tabManager.nextTab());
    shortcutsManager.registerAction('navigation.prevTab', () => tabManager.prevTab());

    // Tab switching (1-9)
    for (let i = 1; i <= 9; i++) {
        shortcutsManager.registerAction(`navigation.switchTab.${i}`, () => tabManager.switchToTab(i - 1));
    }

    // Editor
    shortcutsManager.registerAction('editor.closePanel', () => {
        findReplace.hide();
        shortcutsPanel.hide();
    });
}

/**
 * Check if this is the first run and show welcome screen
 */
function checkFirstRun(): void {
    const settings = settingsManager.getSettings() as ExtendedSettings;
    const shortcutSettings = settings.shortcuts;

    // Show welcome if shortcuts haven't been set up yet (first run)
    // OR if showWelcome is explicitly true
    if (!shortcutSettings || !shortcutSettings.preset || shortcutSettings.showWelcome === true) {
        console.log('🎉 First launch detected - showing shortcuts welcome screen');
        shortcutsWelcome.show(async (preset: PresetName) => {
            console.log(`✅ User selected preset: ${preset}`);
            // Save the shortcut settings
            await settingsManager.update({
                ...settings,
                shortcuts: {
                    preset,
                    customOverrides: {},
                    showWelcome: false
                }
            });

            // Reload shortcuts with selected preset
            await shortcutsManager.switchPreset(preset);
        });
    } else {
        console.log('⏩ Shortcuts already configured, skipping welcome screen');
    }
}

/**
 * Show the shortcuts panel (for menu bar access)
 */
function showShortcutsPanel(): void {
    shortcutsPanel.show();
}

/**
 * Save shortcuts settings to persistent storage
 */
export async function saveShortcutSettings(): Promise<void> {
    const settings = settingsManager.getSettings();
    await settingsManager.update({
        ...settings,
        shortcuts: shortcutsManager.getSettings()
    });
}

// Start the application
init();

// Export for use in other modules
export {
    settingsManager,
    themeManager,
    tabManager,
    fileExplorer,
    statusBar,
    findReplace,
    editorManager,
    imagePreview,
    systemMonitor,
    hideWelcomeScreen,
    shortcutsPanel,
    shortcutsWelcome,
    showShortcutsPanel
};
