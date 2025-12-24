// Shortcuts Manager - Dynamic keyboard shortcuts system
// Handles loading, switching, and customizing keyboard shortcut presets

import defaultPreset from '../shortcuts/presets/shortcuts-default.json';
import vscodePreset from '../shortcuts/presets/shortcuts-vscode.json';
import customPreset from '../shortcuts/presets/shortcuts-custom.json';

// Types
export interface ShortcutKeys {
    ctrl?: boolean;
    shift?: boolean;
    alt?: boolean;
    key: string;
    chord?: string; // For multi-key shortcuts like Ctrl+K, O
}

export interface ShortcutDefinition {
    label: string;
    keys: ShortcutKeys;
    action: string;
    enabled?: boolean;
    id?: string; // Full ID like "file.save"
}

export interface ShortcutCategory {
    label: string;
    icon: string;
    shortcuts: Record<string, ShortcutDefinition>;
}

export interface ShortcutPreset {
    name: string;
    version: string;
    description: string;
    extends?: string;
    categories?: Record<string, ShortcutCategory>;
    overrides?: Record<string, Partial<ShortcutDefinition>>;
}

export type PresetName = 'default' | 'vscode' | 'custom';

export interface ShortcutSettings {
    preset: PresetName;
    customOverrides: Record<string, Partial<ShortcutDefinition>>;
    showWelcome: boolean;
}

// Action handlers registry
type ActionHandler = () => void;

export class ShortcutsManager {
    private currentPreset: PresetName = 'default';
    private activeShortcuts: Map<string, ShortcutDefinition> = new Map();
    private actionHandlers: Map<string, ActionHandler> = new Map();
    private listeners: ((shortcuts: Map<string, ShortcutDefinition>) => void)[] = [];
    private customOverrides: Record<string, Partial<ShortcutDefinition>> = {};
    private chordState: { waiting: boolean; firstKey: ShortcutKeys | null; timeout: number | null } = {
        waiting: false,
        firstKey: null,
        timeout: null
    };

    private presets: Record<PresetName, ShortcutPreset> = {
        default: defaultPreset as ShortcutPreset,
        vscode: vscodePreset as ShortcutPreset,
        custom: customPreset as ShortcutPreset
    };

    constructor() {
        this.loadActiveShortcuts();
    }

    /**
     * Initialize the shortcuts manager with settings
     */
    async init(settings?: ShortcutSettings): Promise<void> {
        if (settings) {
            this.currentPreset = settings.preset;
            this.customOverrides = settings.customOverrides || {};
        }
        this.loadActiveShortcuts();
        this.setupKeyListener();
    }

    /**
     * Load shortcuts from the current preset
     */
    private loadActiveShortcuts(): void {
        this.activeShortcuts.clear();
        const preset = this.presets[this.currentPreset];

        if (preset.categories) {
            // Full preset with categories
            for (const [categoryId, category] of Object.entries(preset.categories)) {
                for (const [shortcutId, shortcut] of Object.entries(category.shortcuts)) {
                    const fullId = `${categoryId}.${shortcutId}`;
                    const merged = this.applyOverrides(fullId, shortcut);
                    this.activeShortcuts.set(fullId, merged);
                }
            }
        } else if (preset.extends && preset.overrides) {
            // Custom preset that extends another
            const basePreset = this.presets[preset.extends as PresetName];
            if (basePreset?.categories) {
                for (const [categoryId, category] of Object.entries(basePreset.categories)) {
                    for (const [shortcutId, shortcut] of Object.entries(category.shortcuts)) {
                        const fullId = `${categoryId}.${shortcutId}`;
                        const overridden = preset.overrides[fullId];
                        const merged = this.applyOverrides(fullId, { ...shortcut, ...overridden });
                        this.activeShortcuts.set(fullId, merged);
                    }
                }
            }
        }

        this.notifyListeners();
    }

    /**
     * Apply custom overrides to a shortcut
     */
    private applyOverrides(id: string, shortcut: ShortcutDefinition): ShortcutDefinition {
        const override = this.customOverrides[id];
        if (override) {
            return { ...shortcut, ...override } as ShortcutDefinition;
        }
        return shortcut;
    }

    /**
     * Get the current preset name
     */
    getCurrentPreset(): PresetName {
        return this.currentPreset;
    }

    /**
     * Get all available presets
     */
    getAvailablePresets(): { id: PresetName; name: string; description: string }[] {
        return Object.entries(this.presets).map(([id, preset]) => ({
            id: id as PresetName,
            name: preset.name,
            description: preset.description
        }));
    }

    /**
     * Switch to a different preset
     */
    switchPreset(preset: PresetName): void {
        if (this.presets[preset]) {
            this.currentPreset = preset;
            this.loadActiveShortcuts();
        }
    }

    /**
     * Get all shortcuts organized by category
     */
    getShortcutsByCategory(): Record<string, { label: string; icon: string; shortcuts: ShortcutDefinition[] }> {
        const result: Record<string, { label: string; icon: string; shortcuts: ShortcutDefinition[] }> = {};
        const preset = this.presets[this.currentPreset];

        // Get base categories
        let categories: Record<string, ShortcutCategory> | undefined;
        if (preset.categories) {
            categories = preset.categories;
        } else if (preset.extends) {
            categories = this.presets[preset.extends as PresetName]?.categories;
        }

        if (categories) {
            for (const [categoryId, category] of Object.entries(categories)) {
                result[categoryId] = {
                    label: category.label,
                    icon: category.icon,
                    shortcuts: Object.entries(category.shortcuts).map(([id, shortcut]) => {
                        const fullId = `${categoryId}.${id}`;
                        const activeShortcut = this.activeShortcuts.get(fullId) || shortcut;
                        // Add the ID to the shortcut so the panel can track it
                        return { ...activeShortcut, id: fullId };
                    })
                };
            }
        }

        return result;
    }

    /**
     * Get all active shortcuts as a flat list
     */
    getAllShortcuts(): ShortcutDefinition[] {
        return Array.from(this.activeShortcuts.values());
    }

    /**
     * Get a specific shortcut by its action ID
     */
    getShortcutByAction(action: string): ShortcutDefinition | undefined {
        for (const shortcut of this.activeShortcuts.values()) {
            if (shortcut.action === action) {
                return shortcut;
            }
        }
        return undefined;
    }

    /**
     * Format a shortcut key combination for display
     */
    formatShortcut(keys: ShortcutKeys): string {
        const parts: string[] = [];
        if (keys.ctrl) parts.push('Ctrl');
        if (keys.shift) parts.push('Shift');
        if (keys.alt) parts.push('Alt');
        parts.push(this.formatKey(keys.key));

        if (keys.chord) {
            parts.push(this.formatKey(keys.chord));
        }

        return parts.join('+');
    }

    /**
     * Format a single key for display
     */
    private formatKey(key: string): string {
        const keyMap: Record<string, string> = {
            'ArrowUp': '↑',
            'ArrowDown': '↓',
            'ArrowLeft': '←',
            'ArrowRight': '→',
            'Escape': 'Esc',
            'Tab': 'Tab',
            'Enter': 'Enter',
            'Backspace': '⌫',
            'Delete': 'Del',
            ' ': 'Space',
            '`': '`',
            ',': ',',
            '.': '.',
            '/': '/',
            '[': '[',
            ']': ']',
            '-': '-',
            '=': '=',
            '+': '+'
        };
        return keyMap[key] || key.toUpperCase();
    }

    /**
     * Update a shortcut's key binding
     */
    updateShortcut(shortcutId: string, newKeys: ShortcutKeys): void {
        const existing = this.activeShortcuts.get(shortcutId);
        if (existing) {
            // If editing a non-custom preset, automatically switch to custom
            if (this.currentPreset !== 'custom') {
                // Store the base preset to extend from
                const basePreset = this.currentPreset;
                this.currentPreset = 'custom';

                // Update the custom preset to extend from the previous preset
                this.presets.custom.extends = basePreset;

                // Reload shortcuts with new base
                this.loadActiveShortcuts();
            }

            const updated = { ...existing, keys: newKeys };
            this.activeShortcuts.set(shortcutId, updated);
            this.customOverrides[shortcutId] = { keys: newKeys };
            this.notifyListeners();
        }
    }

    /**
     * Reset a shortcut to its default binding
     */
    resetShortcut(shortcutId: string): void {
        delete this.customOverrides[shortcutId];
        this.loadActiveShortcuts();
    }

    /**
     * Reset all shortcuts to defaults
     */
    resetAllShortcuts(): void {
        this.customOverrides = {};
        this.loadActiveShortcuts();
    }

    /**
     * Check for shortcut conflicts
     */
    findConflicts(keys: ShortcutKeys, excludeId?: string): ShortcutDefinition[] {
        const conflicts: ShortcutDefinition[] = [];
        for (const [id, shortcut] of this.activeShortcuts) {
            if (id !== excludeId && this.keysMatch(shortcut.keys, keys)) {
                conflicts.push(shortcut);
            }
        }
        return conflicts;
    }

    /**
     * Check if two key combinations match
     */
    private keysMatch(a: ShortcutKeys, b: ShortcutKeys): boolean {
        return (
            a.key.toLowerCase() === b.key.toLowerCase() &&
            !!a.ctrl === !!b.ctrl &&
            !!a.shift === !!b.shift &&
            !!a.alt === !!b.alt &&
            (a.chord || '') === (b.chord || '')
        );
    }

    /**
     * Register an action handler
     */
    registerAction(actionId: string, handler: ActionHandler): void {
        this.actionHandlers.set(actionId, handler);
    }

    /**
     * Unregister an action handler
     */
    unregisterAction(actionId: string): void {
        this.actionHandlers.delete(actionId);
    }

    /**
     * Execute an action by its ID
     */
    executeAction(actionId: string): boolean {
        const handler = this.actionHandlers.get(actionId);
        if (handler) {
            handler();
            return true;
        }
        return false;
    }

    /**
     * Setup the keyboard event listener
     */
    private setupKeyListener(): void {
        document.addEventListener('keydown', (e: KeyboardEvent) => {
            // Skip if we're in an input field (except for specific shortcuts)
            const target = e.target as HTMLElement;
            const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
            const isInEditor = target.closest('#editor-container');

            // Handle chord state
            if (this.chordState.waiting && this.chordState.firstKey) {
                // Check for chord completion
                for (const shortcut of this.activeShortcuts.values()) {
                    if (shortcut.keys.chord && this.matchesChord(e, shortcut.keys)) {
                        e.preventDefault();
                        e.stopPropagation();
                        this.clearChordState();
                        this.executeAction(shortcut.action);
                        return;
                    }
                }
                // Invalid chord, clear state
                this.clearChordState();
            }

            // Check for chord starters or direct shortcuts
            for (const shortcut of this.activeShortcuts.values()) {
                if (shortcut.keys.chord) {
                    // This is a chord shortcut - check for first key
                    if (this.matchesFirstKey(e, shortcut.keys)) {
                        e.preventDefault();
                        e.stopPropagation();
                        this.startChord(shortcut.keys);
                        return;
                    }
                } else {
                    // Direct shortcut
                    if (this.matchesShortcut(e, shortcut.keys)) {
                        // Skip editor shortcuts when in Monaco (let Monaco handle them)
                        if (isInEditor && !this.isOverrideShortcut(shortcut.action)) {
                            continue;
                        }
                        // Skip most shortcuts when in input fields
                        if (isInput && !this.isGlobalShortcut(shortcut.action)) {
                            continue;
                        }

                        e.preventDefault();
                        e.stopPropagation();
                        this.executeAction(shortcut.action);
                        return;
                    }
                }
            }
        });
    }

    /**
     * Check if a shortcut should override Monaco's handling
     */
    private isOverrideShortcut(action: string): boolean {
        const overrides = [
            'file.new', 'file.open', 'file.save', 'file.saveAs', 'file.closeTab',
            'view.toggleSidebar', 'view.toggleTerminal', 'view.settings', 'view.shortcuts',
            'navigation.nextTab', 'navigation.prevTab',
            'navigation.switchTab.1', 'navigation.switchTab.2', 'navigation.switchTab.3',
            'navigation.switchTab.4', 'navigation.switchTab.5', 'navigation.switchTab.6',
            'navigation.switchTab.7', 'navigation.switchTab.8', 'navigation.switchTab.9'
        ];
        return overrides.includes(action);
    }

    /**
     * Check if a shortcut should work even in input fields
     */
    private isGlobalShortcut(action: string): boolean {
        return action === 'editor.closePanel' || action.startsWith('file.');
    }

    /**
     * Check if a keyboard event matches a shortcut
     */
    private matchesShortcut(e: KeyboardEvent, keys: ShortcutKeys): boolean {
        const keyMatch = e.key.toLowerCase() === keys.key.toLowerCase();
        const ctrlMatch = !!keys.ctrl === (e.ctrlKey || e.metaKey);
        const shiftMatch = !!keys.shift === e.shiftKey;
        const altMatch = !!keys.alt === e.altKey;
        return keyMatch && ctrlMatch && shiftMatch && altMatch;
    }

    /**
     * Check if event matches the first key of a chord
     */
    private matchesFirstKey(e: KeyboardEvent, keys: ShortcutKeys): boolean {
        return this.matchesShortcut(e, { ...keys, chord: undefined } as ShortcutKeys);
    }

    /**
     * Check if event matches the chord completion
     */
    private matchesChord(e: KeyboardEvent, keys: ShortcutKeys): boolean {
        if (!this.chordState.firstKey || !keys.chord) return false;

        // Check if first key matches
        const firstMatches = (
            this.chordState.firstKey.key.toLowerCase() === keys.key.toLowerCase() &&
            !!this.chordState.firstKey.ctrl === !!keys.ctrl &&
            !!this.chordState.firstKey.shift === !!keys.shift &&
            !!this.chordState.firstKey.alt === !!keys.alt
        );

        // Check if second key matches
        const secondMatches = e.key.toLowerCase() === keys.chord.toLowerCase();

        return firstMatches && secondMatches;
    }

    /**
     * Start a chord sequence
     */
    private startChord(keys: ShortcutKeys): void {
        this.chordState.waiting = true;
        this.chordState.firstKey = keys;

        // Clear chord state after timeout
        if (this.chordState.timeout) {
            clearTimeout(this.chordState.timeout);
        }
        this.chordState.timeout = window.setTimeout(() => {
            this.clearChordState();
        }, 2000);
    }

    /**
     * Clear the chord state
     */
    private clearChordState(): void {
        this.chordState.waiting = false;
        this.chordState.firstKey = null;
        if (this.chordState.timeout) {
            clearTimeout(this.chordState.timeout);
            this.chordState.timeout = null;
        }
    }

    /**
     * Subscribe to shortcut changes
     */
    onChange(callback: (shortcuts: Map<string, ShortcutDefinition>) => void): () => void {
        this.listeners.push(callback);
        return () => {
            const index = this.listeners.indexOf(callback);
            if (index > -1) this.listeners.splice(index, 1);
        };
    }

    /**
     * Notify all listeners of shortcut changes
     */
    private notifyListeners(): void {
        this.listeners.forEach(cb => cb(this.activeShortcuts));
    }

    /**
     * Get current settings for persistence
     */
    getSettings(): ShortcutSettings {
        return {
            preset: this.currentPreset,
            customOverrides: this.customOverrides,
            showWelcome: false
        };
    }

    /**
     * Export shortcuts to JSON
     */
    exportShortcuts(): string {
        return JSON.stringify({
            preset: this.currentPreset,
            overrides: this.customOverrides
        }, null, 2);
    }

    /**
     * Import shortcuts from JSON
     */
    importShortcuts(json: string): boolean {
        try {
            const data = JSON.parse(json);
            if (data.preset && this.presets[data.preset as PresetName]) {
                this.currentPreset = data.preset;
            }
            if (data.overrides) {
                this.customOverrides = data.overrides;
            }
            this.loadActiveShortcuts();
            return true;
        } catch (e) {
            console.error('Failed to import shortcuts:', e);
            return false;
        }
    }
}

// Export singleton instance
export const shortcutsManager = new ShortcutsManager();
