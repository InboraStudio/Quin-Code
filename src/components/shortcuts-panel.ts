// Shortcuts Panel - Beautiful tech-inspired keyboard shortcuts viewer/editor
// Displays all shortcuts organized by category with editing capabilities

import { ShortcutsManager, ShortcutDefinition, ShortcutKeys, PresetName, shortcutsManager } from '../core/shortcuts-manager';

export class ShortcutsPanel {
    private container: HTMLElement | null = null;
    private isVisible: boolean = false;
    private searchTerm: string = '';
    private editingShortcutId: string | null = null;
    private recordingKeys: boolean = false;
    private recordedKeys: ShortcutKeys | null = null;
    private shortcutsManager: ShortcutsManager;
    private keyRecordingHandler: ((e: KeyboardEvent) => void) | null = null;
    private escapeHandler: ((e: KeyboardEvent) => void) | null = null;

    constructor(manager?: ShortcutsManager) {
        this.shortcutsManager = manager || shortcutsManager;
    }

    /**
     * Initialize the panel
     */
    init(): void {
        this.createPanel();
        this.setupEventListeners();

        // Subscribe to shortcut changes
        this.shortcutsManager.onChange(() => {
            if (this.isVisible) {
                // Update preset selector in case it auto-switched to custom
                this.populatePresets();
                this.renderShortcuts();
            }
        });
    }

    /**
     * Create the panel HTML
     */
    private createPanel(): void {
        this.container = document.createElement('div');
        this.container.id = 'shortcuts-panel';
        this.container.className = 'shortcuts-panel hidden';

        this.container.innerHTML = `
            <div class="shortcuts-panel-backdrop"></div>
            <div class="shortcuts-panel-content">
                <div class="shortcuts-header">
                    <div class="shortcuts-header-left">
                        <span class="material-icons shortcuts-icon">keyboard</span>
                        <h2>Keyboard Shortcuts</h2>
                    </div>
                    <button class="shortcuts-close-btn" title="Close">
                        <span class="material-icons">close</span>
                    </button>
                </div>
                
                <div class="shortcuts-toolbar">
                    <div class="shortcuts-search-wrapper">
                        <span class="material-icons search-icon">search</span>
                        <input type="text" class="shortcuts-search" placeholder="Search shortcuts..." />
                        <button class="shortcuts-search-clear hidden">
                            <span class="material-icons">close</span>
                        </button>
                    </div>
                    
                    <div class="shortcuts-preset-wrapper">
                        <label for="preset-selector">Preset:</label>
                        <select id="preset-selector" class="shortcuts-preset-selector">
                            <!-- Presets will be populated dynamically -->
                        </select>
                    </div>
                </div>
                
                <div class="shortcuts-body">
                    <div class="shortcuts-categories">
                        <!-- Categories will be populated dynamically -->
                    </div>
                </div>
                
                <div class="shortcuts-footer">
                    <div class="shortcuts-footer-left">
                        <button class="shortcuts-btn shortcuts-export-btn">
                            <span class="material-icons">file_download</span>
                            Export
                        </button>
                        <button class="shortcuts-btn shortcuts-import-btn">
                            <span class="material-icons">file_upload</span>
                            Import
                        </button>
                    </div>
                    <div class="shortcuts-footer-right">
                        <button class="shortcuts-btn shortcuts-reset-btn">
                            <span class="material-icons">restart_alt</span>
                            Reset All
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.populatePresets();
    }

    /**
     * Populate the preset selector dropdown
     */
    private populatePresets(): void {
        const selector = this.container?.querySelector('.shortcuts-preset-selector') as HTMLSelectElement;
        if (!selector) return;

        const presets = this.shortcutsManager.getAvailablePresets();
        const currentPreset = this.shortcutsManager.getCurrentPreset();

        selector.innerHTML = presets.map(preset =>
            `<option value="${preset.id}" ${preset.id === currentPreset ? 'selected' : ''}>
                ${preset.name}
            </option>`
        ).join('');
    }

    /**
     * Render all shortcuts organized by category
     */
    private renderShortcuts(): void {
        const container = this.container?.querySelector('.shortcuts-categories');
        if (!container) return;

        const categories = this.shortcutsManager.getShortcutsByCategory();
        const searchLower = this.searchTerm.toLowerCase();

        let html = '';

        for (const [categoryId, category] of Object.entries(categories)) {
            const filteredShortcuts = category.shortcuts.filter(shortcut =>
                this.searchTerm === '' ||
                shortcut.label.toLowerCase().includes(searchLower) ||
                this.shortcutsManager.formatShortcut(shortcut.keys).toLowerCase().includes(searchLower)
            );

            if (filteredShortcuts.length === 0) continue;

            html += `
                <div class="shortcuts-category" data-category="${categoryId}">
                    <div class="shortcuts-category-header">
                        <span class="material-icons category-icon">${this.getCategoryIcon(category.icon)}</span>
                        <span class="category-label">${category.label}</span>
                        <span class="category-count">${filteredShortcuts.length}</span>
                        <span class="material-icons expand-icon">expand_more</span>
                    </div>
                    <div class="shortcuts-category-content">
                        ${filteredShortcuts.map(shortcut => this.renderShortcutItem(categoryId, shortcut)).join('')}
                    </div>
                </div>
            `;
        }

        if (html === '') {
            html = `
                <div class="shortcuts-empty">
                    <span class="material-icons">search_off</span>
                    <p>No shortcuts found matching "${this.searchTerm}"</p>
                </div>
            `;
        }

        container.innerHTML = html;
        this.attachCategoryListeners();
    }

    /**
     * Render a single shortcut item
     */
    private renderShortcutItem(categoryId: string, shortcut: ShortcutDefinition): string {
        // Use the ID from the shortcut object (set by shortcuts-manager)
        const shortcutId = shortcut.id || `${categoryId}.${shortcut.action.split('.').pop()}`;
        const isEditing = this.editingShortcutId === shortcutId;
        const keys = this.shortcutsManager.formatShortcut(shortcut.keys);

        return `
            <div class="shortcut-item ${isEditing ? 'editing' : ''}" data-shortcut-id="${shortcutId}" data-action="${shortcut.action}">
                <div class="shortcut-info">
                    <span class="shortcut-label">${shortcut.label}</span>
                </div>
                <div class="shortcut-keys-wrapper">
                    ${isEditing ? this.renderKeyRecorder(shortcut) : this.renderKeyBadges(shortcut.keys)}
                    <button class="shortcut-edit-btn" title="${isEditing ? 'Cancel' : 'Edit shortcut'}">
                        <span class="material-icons">${isEditing ? 'close' : 'edit'}</span>
                    </button>
                </div>
            </div>
        `;
    }

    /**
     * Render keyboard key badges
     */
    private renderKeyBadges(keys: ShortcutKeys): string {
        const badges: string[] = [];

        if (keys.ctrl) badges.push('<span class="key-badge modifier">Ctrl</span>');
        if (keys.shift) badges.push('<span class="key-badge modifier">Shift</span>');
        if (keys.alt) badges.push('<span class="key-badge modifier">Alt</span>');
        badges.push(`<span class="key-badge key">${this.formatKeyDisplay(keys.key)}</span>`);

        if (keys.chord) {
            badges.push('<span class="key-separator">+</span>');
            badges.push(`<span class="key-badge key">${this.formatKeyDisplay(keys.chord)}</span>`);
        }

        return `<div class="shortcut-keys">${badges.join('')}</div>`;
    }

    /**
     * Format a key for display
     */
    private formatKeyDisplay(key: string): string {
        const keyMap: Record<string, string> = {
            'ArrowUp': '↑',
            'ArrowDown': '↓',
            'ArrowLeft': '←',
            'ArrowRight': '→',
            'Escape': 'Esc',
            'Tab': 'Tab',
            'Enter': '↵',
            'Backspace': '⌫',
            'Delete': 'Del',
            ' ': 'Space',
            '`': '`'
        };
        return keyMap[key] || key.toUpperCase();
    }

    /**
     * Render the key recorder for editing
     */
    private renderKeyRecorder(shortcut: ShortcutDefinition): string {
        const currentKeys = this.recordedKeys || shortcut.keys;
        return `
            <div class="key-recorder ${this.recordingKeys ? 'recording' : ''}">
                ${this.renderKeyBadges(currentKeys)}
                <span class="recorder-hint">${this.recordingKeys ? 'Press new keys...' : 'Click to record'}</span>
            </div>
        `;
    }

    /**
     * Get the Material Icons name for a category
     */
    private getCategoryIcon(icon: string): string {
        const iconMap: Record<string, string> = {
            'folder': 'folder',
            'edit': 'edit',
            'visibility': 'visibility',
            'explore': 'explore',
            'code': 'code'
        };
        return iconMap[icon] || 'keyboard';
    }

    /**
     * Attach event listeners to category headers
     */
    private attachCategoryListeners(): void {
        const headers = this.container?.querySelectorAll('.shortcuts-category-header');
        headers?.forEach(header => {
            header.addEventListener('click', () => {
                const category = header.closest('.shortcuts-category');
                category?.classList.toggle('collapsed');
            });
        });

        // Attach edit button listeners
        const editBtns = this.container?.querySelectorAll('.shortcut-edit-btn');
        editBtns?.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const item = (btn as HTMLElement).closest('.shortcut-item') as HTMLElement;
                const shortcutId = item?.dataset.shortcutId;
                if (shortcutId) {
                    if (this.editingShortcutId === shortcutId) {
                        this.cancelEditing();
                    } else {
                        this.startEditing(shortcutId);
                    }
                }
            });
        });

        // Attach key recorder listeners
        const recorders = this.container?.querySelectorAll('.key-recorder');
        recorders?.forEach(recorder => {
            recorder.addEventListener('click', () => {
                this.recordingKeys = true;
                this.renderShortcuts();
            });
        });
    }

    /**
     * Start editing a shortcut
     */
    private startEditing(shortcutId: string): void {
        this.editingShortcutId = shortcutId;
        this.recordedKeys = null;
        this.recordingKeys = false;
        this.renderShortcuts();
    }

    /**
     * Cancel editing
     */
    private cancelEditing(): void {
        this.editingShortcutId = null;
        this.recordedKeys = null;
        this.recordingKeys = false;
        this.renderShortcuts();
    }

    /**
     * Save the edited shortcut
     */
    private async saveEditing(): Promise<void> {
        if (this.editingShortcutId && this.recordedKeys) {
            this.shortcutsManager.updateShortcut(this.editingShortcutId, this.recordedKeys);

            // Save to persistent storage
            const { saveShortcutSettings } = await import('../main');
            await saveShortcutSettings();
        }
        this.cancelEditing();
    }

    /**
     * Setup event listeners
     */
    private setupEventListeners(): void {
        if (!this.container) return;

        // Close button
        const closeBtn = this.container.querySelector('.shortcuts-close-btn');
        closeBtn?.addEventListener('click', () => this.hide());

        // Backdrop click
        const backdrop = this.container.querySelector('.shortcuts-panel-backdrop');
        backdrop?.addEventListener('click', () => this.hide());

        // Search input
        const searchInput = this.container.querySelector('.shortcuts-search') as HTMLInputElement;
        const searchClear = this.container.querySelector('.shortcuts-search-clear');

        searchInput?.addEventListener('input', () => {
            this.searchTerm = searchInput.value;
            searchClear?.classList.toggle('hidden', this.searchTerm === '');
            this.renderShortcuts();
        });

        searchClear?.addEventListener('click', () => {
            this.searchTerm = '';
            searchInput.value = '';
            searchClear.classList.add('hidden');
            this.renderShortcuts();
        });

        // Preset selector
        const presetSelector = this.container.querySelector('.shortcuts-preset-selector') as HTMLSelectElement;
        presetSelector?.addEventListener('change', async () => {
            this.shortcutsManager.switchPreset(presetSelector.value as PresetName);
            this.renderShortcuts();

            // Save to persistent storage
            const { saveShortcutSettings } = await import('../main');
            await saveShortcutSettings();
        });

        // Export button
        const exportBtn = this.container.querySelector('.shortcuts-export-btn');
        exportBtn?.addEventListener('click', () => this.exportShortcuts());

        // Import button
        const importBtn = this.container.querySelector('.shortcuts-import-btn');
        importBtn?.addEventListener('click', () => this.importShortcuts());

        // Reset button
        const resetBtn = this.container.querySelector('.shortcuts-reset-btn');
        resetBtn?.addEventListener('click', async () => {
            if (confirm('Reset all shortcuts to defaults?')) {
                this.shortcutsManager.resetAllShortcuts();
                this.renderShortcuts();

                // Save to persistent storage
                const { saveShortcutSettings } = await import('../main');
                await saveShortcutSettings();
            }
        });

        // Key recording - using bound handler for proper cleanup
        this.keyRecordingHandler = (e: KeyboardEvent) => {
            if (this.recordingKeys && this.editingShortcutId) {
                e.preventDefault();
                e.stopPropagation();

                // Ignore modifier-only presses
                if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
                    return;
                }

                this.recordedKeys = {
                    ctrl: e.ctrlKey || e.metaKey,
                    shift: e.shiftKey,
                    alt: e.altKey,
                    key: e.key
                };

                // Check for conflicts
                const conflicts = this.shortcutsManager.findConflicts(this.recordedKeys, this.editingShortcutId);
                if (conflicts.length > 0) {
                    const conflictLabels = conflicts.map(c => c.label).join(', ');
                    if (!confirm(`This shortcut conflicts with: ${conflictLabels}. Use it anyway?`)) {
                        this.recordedKeys = null;
                        this.recordingKeys = false;
                        this.renderShortcuts();
                        return;
                    }
                }

                this.recordingKeys = false;
                this.saveEditing();
            }
        };
        document.addEventListener('keydown', this.keyRecordingHandler);

        // Escape to close - using bound handler for proper cleanup
        this.escapeHandler = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && this.isVisible && !this.recordingKeys) {
                if (this.editingShortcutId) {
                    this.cancelEditing();
                } else {
                    this.hide();
                }
            }
        };
        document.addEventListener('keydown', this.escapeHandler);
    }

    /**
     * Export shortcuts to a JSON file
     */
    private exportShortcuts(): void {
        const data = this.shortcutsManager.exportShortcuts();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'quincode-shortcuts.json';
        a.click();
        URL.revokeObjectURL(url);
    }

    /**
     * Import shortcuts from a JSON file
     */
    private importShortcuts(): void {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';
        input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (file) {
                const text = await file.text();
                if (this.shortcutsManager.importShortcuts(text)) {
                    this.populatePresets();
                    this.renderShortcuts();
                } else {
                    alert('Failed to import shortcuts. Please check the file format.');
                }
            }
        };
        input.click();
    }

    /**
     * Show the panel
     */
    show(): void {
        if (!this.container) return;
        this.isVisible = true;
        this.container.classList.remove('hidden');
        this.renderShortcuts();

        // Focus search input
        const searchInput = this.container.querySelector('.shortcuts-search') as HTMLInputElement;
        setTimeout(() => searchInput?.focus(), 100);
    }

    /**
     * Hide the panel
     */
    hide(): void {
        if (!this.container) return;
        this.isVisible = false;
        this.container.classList.add('hidden');
        this.cancelEditing();
        this.searchTerm = '';

        const searchInput = this.container.querySelector('.shortcuts-search') as HTMLInputElement;
        if (searchInput) searchInput.value = '';
    }

    /**
     * Toggle panel visibility
     */
    toggle(): void {
        if (this.isVisible) {
            this.hide();
        } else {
            this.show();
        }
    }

    /**
     * Check if panel is visible
     */
    getIsVisible(): boolean {
        return this.isVisible;
    }

    /**
     * Dispose and cleanup resources
     */
    dispose(): void {
        // Remove document event listeners
        if (this.keyRecordingHandler) {
            document.removeEventListener('keydown', this.keyRecordingHandler);
            this.keyRecordingHandler = null;
        }
        if (this.escapeHandler) {
            document.removeEventListener('keydown', this.escapeHandler);
            this.escapeHandler = null;
        }

        // Remove container from DOM
        if (this.container) {
            this.container.remove();
            this.container = null;
        }

        // Reset state
        this.isVisible = false;
        this.searchTerm = '';
        this.editingShortcutId = null;
        this.recordingKeys = false;
        this.recordedKeys = null;
    }
}
