// Keybindings Manager - Keyboard shortcuts system

import { EditorManager } from '../components/editor';
import { TabManager } from '../components/tabs';
import { FindReplace } from '../components/find-replace';
import { SettingsManager } from './settings';
import { ThemeManager } from './theme';

interface Keybinding {
    key: string;
    ctrl?: boolean;
    shift?: boolean;
    alt?: boolean;
    action: () => void;
    description: string;
}

export class KeybindingsManager {
    private editorManager: EditorManager;
    private tabManager: TabManager;
    private findReplace: FindReplace;
    private settingsManager: SettingsManager;
    private themeManager: ThemeManager;
    private keybindings: Keybinding[] = [];

    constructor(
        editorManager: EditorManager,
        tabManager: TabManager,
        findReplace: FindReplace,
        settingsManager: SettingsManager,
        themeManager: ThemeManager
    ) {
        this.editorManager = editorManager;
        this.tabManager = tabManager;
        this.findReplace = findReplace;
        this.settingsManager = settingsManager;
        this.themeManager = themeManager;
    }

    init(): void {
        this.registerDefaultKeybindings();
        this.setupKeyListener();
    }

    private registerDefaultKeybindings(): void {
        this.keybindings = [
            // File operations
            {
                key: 'n',
                ctrl: true,
                action: () => this.tabManager.createNewTab(),
                description: 'New File'
            },
            {
                key: 'o',
                ctrl: true,
                action: () => window.electronAPI.openFile(),
                description: 'Open File'
            },
            {
                key: 's',
                ctrl: true,
                action: () => this.tabManager.saveCurrentTab(),
                description: 'Save'
            },
            {
                key: 's',
                ctrl: true,
                shift: true,
                action: () => this.tabManager.saveCurrentTabAs(),
                description: 'Save As'
            },
            {
                key: 'w',
                ctrl: true,
                action: () => this.tabManager.closeCurrentTab(),
                description: 'Close Tab'
            },

            // Find/Replace
            {
                key: 'f',
                ctrl: true,
                action: () => this.findReplace.show('find'),
                description: 'Find'
            },
            {
                key: 'h',
                ctrl: true,
                action: () => this.findReplace.show('replace'),
                description: 'Replace'
            },
            {
                key: 'Escape',
                action: () => this.findReplace.hide(),
                description: 'Close Find/Replace'
            },

            // Tab navigation
            {
                key: 'Tab',
                ctrl: true,
                action: () => this.tabManager.nextTab(),
                description: 'Next Tab'
            },
            {
                key: 'Tab',
                ctrl: true,
                shift: true,
                action: () => this.tabManager.prevTab(),
                description: 'Previous Tab'
            },

            // UI
            {
                key: 'b',
                ctrl: true,
                action: () => this.toggleSidebar(),
                description: 'Toggle Sidebar'
            },
            {
                key: ',',
                ctrl: true,
                action: () => this.toggleSettings(),
                description: 'Open Settings'
            }
        ];

        // Add number keys for quick tab switching (Ctrl+1-9)
        for (let i = 1; i <= 9; i++) {
            this.keybindings.push({
                key: i.toString(),
                ctrl: true,
                action: () => this.tabManager.switchToTab(i - 1),
                description: `Switch to tab ${i}`
            });
        }
    }

    private setupKeyListener(): void {
        document.addEventListener('keydown', (e: KeyboardEvent) => {
            // Don't interfere with Monaco's own keybindings in the editor
            const activeElement = document.activeElement;
            const isInEditor = activeElement?.closest('#editor-container');

            // Skip if we're in Monaco for certain keys (let Monaco handle them)
            if (isInEditor) {
                // Only handle our custom shortcuts that Monaco doesn't use
                const editorOverrides = ['n', 'o', 's', 'w', 'b', ',', 'Tab'];
                const shouldHandle = editorOverrides.includes(e.key.toLowerCase()) && (e.ctrlKey || e.metaKey);
                if (!shouldHandle && e.key !== 'Escape') {
                    return;
                }
            }

            for (const binding of this.keybindings) {
                if (this.matchesBinding(e, binding)) {
                    e.preventDefault();
                    e.stopPropagation();
                    binding.action();
                    return;
                }
            }
        });
    }

    private matchesBinding(event: KeyboardEvent, binding: Keybinding): boolean {
        const keyMatch = event.key.toLowerCase() === binding.key.toLowerCase();
        const ctrlMatch = (binding.ctrl ?? false) === (event.ctrlKey || event.metaKey);
        const shiftMatch = (binding.shift ?? false) === event.shiftKey;
        const altMatch = (binding.alt ?? false) === event.altKey;

        return keyMatch && ctrlMatch && shiftMatch && altMatch;
    }

    private toggleSidebar(): void {
        const sidebar = document.getElementById('sidebar');
        sidebar?.classList.toggle('collapsed');
    }

    private toggleSettings(): void {
        const panel = document.getElementById('settings-panel');
        panel?.classList.toggle('hidden');
    }

    getKeybindings(): Keybinding[] {
        return this.keybindings;
    }
}
