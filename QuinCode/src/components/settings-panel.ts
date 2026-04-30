// Settings Panel - Premium dynamic settings UI
import { SettingsManager, AppSettings } from '../core/settings';
import { ThemeManager } from '../core/theme';
import { EditorManager } from './editor';

interface SettingOption {
    label: string;
    value: string | number | boolean;
}

interface SettingSchema {
    id: string;
    label: string;
    type: 'text' | 'number' | 'select' | 'checkbox' | 'range';
    key: string;
    options?: SettingOption[];
    min?: number;
    max?: number;
    step?: number;
    description?: string;
    formatValue?: (val: any) => string;
}

interface SettingSection {
    id: string;
    title: string;
    settings: SettingSchema[];
}

export class SettingsPanel {
    private container: HTMLElement | null = null;
    private settingsManager: SettingsManager;
    private themeManager: ThemeManager;
    private editorManager: EditorManager;
    private isVisible: boolean = false;
    private boundKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

    private schema: SettingSection[] = [
        {
            id: 'editor',
            title: 'Editor',
            settings: [
                { id: 'font-size', label: 'Font Size', type: 'number', key: 'editor.fontSize', min: 8, max: 32 },
                { id: 'font-family', label: 'Font Family', type: 'text', key: 'editor.fontFamily', description: 'CSS font family string' },
                { id: 'tab-size', label: 'Tab Size', type: 'number', key: 'editor.tabSize', min: 1, max: 8 },
                {
                    id: 'word-wrap',
                    label: 'Word Wrap',
                    type: 'select',
                    key: 'editor.wordWrap',
                    options: [
                        { label: 'Off', value: 'off' },
                        { label: 'On', value: 'on' },
                        { label: 'Column', value: 'wordWrapColumn' }
                    ]
                },
                { id: 'minimap', label: 'Show Minimap', type: 'checkbox', key: 'editor.minimap' },
                { id: 'line-numbers', label: 'Line Numbers', type: 'select', key: 'editor.lineNumbers', options: [{ label: 'On', value: 'on' }, { label: 'Off', value: 'off' }, { label: 'Relative', value: 'relative' }] },
                { id: 'auto-indent', label: 'Smart Enter Key', type: 'checkbox', key: 'editor.autoIndent', description: 'Maintain indentation when pressing Enter (disable for basic text editor behavior)' },
                { id: 'autosave', label: 'Auto Save', type: 'checkbox', key: 'editor.autoSave' },
                { id: 'autosave-delay', label: 'Auto Save Delay (ms)', type: 'number', key: 'editor.autoSaveDelay', min: 100, max: 10000, step: 100 }
            ]
        },
        {
            id: 'features',
            title: 'Features & Status Bar',
            settings: [
                { id: 'show-workspace-lines', label: 'Show Workspace Lines', type: 'checkbox', key: 'features.showWorkspaceLines', description: 'Count lines of code in workspace' },
                { id: 'show-memory-usage', label: 'Show Memory Usage', type: 'checkbox', key: 'features.showMemoryUsage' },
                { id: 'show-cpu-usage', label: 'Show CPU Usage', type: 'checkbox', key: 'features.showCPUUsage' },
                { id: 'show-discord', label: 'Discord Rich Presence', type: 'checkbox', key: 'features.showDiscord' }
            ]
        },
        {
            id: 'theme',
            title: 'Appearance',
            settings: [
                {
                    id: 'theme-select',
                    label: 'Color Theme',
                    type: 'select',
                    key: 'theme.current',
                    options: [
                        { label: 'Dark', value: 'dark' },
                        { label: 'Light', value: 'light' }
                    ]
                },
                {
                    id: 'code-highlight-theme',
                    label: 'Code Highlighting Theme',
                    type: 'select',
                    key: 'theme.codeHighlightTheme',
                    description: 'Changes the syntax highlighting colors only',
                    options: [
                        { label: 'QuinCode (Pink)', value: 'quincode' },
                        { label: 'Tokyo Night', value: 'tokyo-night' },
                        { label: 'Atom (One Dark)', value: 'atom' },
                        { label: 'Dracula', value: 'dracula' }
                    ]
                },
                { id: 'sidebar-opacity', label: 'Sidebar Transparency', type: 'range', key: 'theme.sidebarOpacity', min: 0, max: 100, formatValue: v => `${v}%`, description: 'Control the transparency of the side panel' },
                { id: 'bg-enabled', label: 'Enable Background Image', type: 'checkbox', key: 'editor.backgroundImage.enabled' },
                {
                    id: 'bg-image-select',
                    label: 'Background Character',
                    type: 'select',
                    key: 'editor.backgroundImage.imageId',
                    description: 'Choose your favorite anime girl',
                    options: [
                        { label: '🎨 Original (Editor BG)', value: 'editor-bg' },
                        { label: '💖 Beauty Hunt', value: 'beauty-hunt' },
                        { label: '🌸 Cover Up Ah', value: 'cover-up-ah' },
                        { label: '🦅 Emuu Ney', value: 'emuu-ney' },
                        { label: '⚔️ Gensin Imapct', value: 'gensin-imapct' },
                        { label: '😇 Good Pai', value: 'good-pai' },
                        { label: '👑 Mommy Eh', value: 'mommy-eh' },
                        { label: '🌹 Rose Babe', value: 'rose-babe' },
                        { label: '🙈 Shy Bi', value: 'shy-bi' },
                        { label: '☁️ Soft Ceu', value: 'soft-ceu' },
                        { label: '😴 Tired Qun', value: 'tired-qun' },
                        { label: '✨ UwU', value: 'uwu' },
                        { label: '🤍 Whi Na', value: 'whi-na' }
                    ]
                },
                { id: 'bg-opacity', label: 'Background Opacity', type: 'range', key: 'editor.backgroundImage.opacity', min: 0, max: 100, formatValue: v => `${v}%` },
                { id: 'bg-size', label: 'Background Size', type: 'range', key: 'editor.backgroundImage.size', min: 10, max: 100, formatValue: v => `${v}%` },
                {
                    id: 'bg-position',
                    label: 'Background Position',
                    type: 'select',
                    key: 'editor.backgroundImage.position',
                    options: [
                        { label: 'Bottom Right', value: 'bottom-right' },
                        { label: 'Bottom Left', value: 'bottom-left' },
                        { label: 'Top Right', value: 'top-right' },
                        { label: 'Top Left', value: 'top-left' },
                        { label: 'Center', value: 'center' },
                        { label: 'Custom (X/Y)', value: 'custom' }
                    ]
                },
                { id: 'bg-rotation', label: 'Background Rotation', type: 'range', key: 'editor.backgroundImage.rotation', min: -180, max: 180, formatValue: v => `${v}°`, description: 'Rotate the character' },
                { id: 'bg-flip-h', label: 'Flip Horizontally', type: 'checkbox', key: 'editor.backgroundImage.flipHorizontal', description: 'Mirror the character' },
                { id: 'bg-x', label: 'X Position (%)', type: 'range', key: 'editor.backgroundImage.customX', min: 0, max: 100, formatValue: v => `${v}%`, description: 'Horizontal position (when Custom is selected)' },
                { id: 'bg-y', label: 'Y Position (%)', type: 'range', key: 'editor.backgroundImage.customY', min: 0, max: 100, formatValue: v => `${v}%`, description: 'Vertical position (when Custom is selected)' }
            ]
        },
        {
            id: 'image-tools',
            title: 'Image Tools',
            settings: [
                { id: 'bg-removal-auto', label: 'Auto Preview Removal', type: 'checkbox', key: 'imageTools.backgroundRemoval.autoPreview' },
                {
                    id: 'bg-removal-quality',
                    label: 'Removal Quality',
                    type: 'select',
                    key: 'imageTools.backgroundRemoval.quality',
                    options: [
                        { label: 'Low (Fast)', value: 'low' },
                        { label: 'Medium', value: 'medium' },
                        { label: 'High (Slow)', value: 'high' }
                    ]
                }
            ]
        }
    ];

    constructor(settingsManager: SettingsManager, themeManager: ThemeManager, editorManager: EditorManager) {
        this.settingsManager = settingsManager;
        this.themeManager = themeManager;
        this.editorManager = editorManager;
    }

    init(): void {
        this.createContainer();
    }

    private createContainer(): void {
        if (this.container) return;

        this.container = document.createElement('div');
        this.container.id = 'settings-panel';
        this.container.className = 'settings-panel hidden';
        this.container.innerHTML = `
            <div class="sp-overlay"></div>
            <div class="sp-panel">
                <div class="sp-header">
                    <div class="sp-header-title">
                        <span class="material-icons sp-header-icon">settings</span>
                        <span class="sp-title">Settings</span>
                    </div>
                    <button class="sp-close-btn" title="Close (Esc)">
                        <span class="material-icons">close</span>
                    </button>
                </div>
                
                <div class="sp-body">
                    <!-- Settings injected here -->
                </div>
                
                <div class="sp-footer">
                    <button class="sp-btn sp-btn-secondary" id="sp-reset-btn">Reset to Defaults</button>
                    <button class="sp-btn sp-btn-primary" id="sp-save-btn">Save</button>
                </div>
            </div>
        `;

        document.body.appendChild(this.container);
        this.setupListeners();
    }

    private setupListeners(): void {
        if (!this.container) return;

        const overlay = this.container.querySelector('.sp-overlay');
        const closeBtn = this.container.querySelector('.sp-close-btn');
        const resetBtn = this.container.querySelector('#sp-reset-btn');
        const saveBtn = this.container.querySelector('#sp-save-btn');

        overlay?.addEventListener('click', () => this.hide());
        closeBtn?.addEventListener('click', () => this.hide());

        resetBtn?.addEventListener('click', () => this.resetSettings());
        saveBtn?.addEventListener('click', () => this.hide());

        this.boundKeydownHandler = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && this.isVisible) {
                this.hide();
            }
        };
        document.addEventListener('keydown', this.boundKeydownHandler);
    }

    show(): void {
        if (!this.container) this.createContainer();
        if (!this.container) return;

        this.isVisible = true;
        this.container.classList.remove('hidden');
        // Trigger reflow for transition
        setTimeout(() => {
            this.container?.classList.add('active');
        }, 10);

        this.render();
    }

    hide(): void {
        if (!this.container) return;

        this.container.classList.remove('active');
        this.isVisible = false;

        setTimeout(() => {
            if (!this.isVisible) { // Check if it wasn't reopened
                this.container?.classList.add('hidden');
            }
        }, 300); // Match transition time
    }

    toggle(): void {
        if (this.isVisible) this.hide();
        else this.show();
    }

    private render(): void {
        const body = this.container?.querySelector('.sp-body');
        if (!body) return;

        body.innerHTML = '';
        const currentSettings = this.settingsManager.getSettings();

        this.schema.forEach(section => {
            const sectionEl = document.createElement('div');
            sectionEl.className = 'sp-section';

            const titleEl = document.createElement('div');
            titleEl.className = 'sp-section-title';
            titleEl.textContent = section.title;
            sectionEl.appendChild(titleEl);

            const groupEl = document.createElement('div');
            groupEl.className = 'sp-control-group';

            section.settings.forEach(setting => {
                const itemEl = this.createSettingItem(setting, currentSettings);
                groupEl.appendChild(itemEl);
            });

            sectionEl.appendChild(groupEl);
            body.appendChild(sectionEl);
        });
    }

    private createSettingItem(setting: SettingSchema, appSettings: AppSettings): HTMLElement {
        const value = this.getValueByKey(appSettings, setting.key);

        if (setting.type === 'checkbox') {
            const container = document.createElement('label');
            container.className = 'sp-toggle-item';

            const labelContainer = document.createElement('div');
            labelContainer.className = 'sp-label-container';

            const label = document.createElement('div');
            label.className = 'sp-label';
            label.textContent = setting.label;

            labelContainer.appendChild(label);

            if (setting.description) {
                const desc = document.createElement('div');
                desc.className = 'sp-description';
                desc.textContent = setting.description;
                labelContainer.appendChild(desc);
            }

            container.appendChild(labelContainer);

            const input = document.createElement('input');
            input.type = 'checkbox';
            input.className = 'sp-toggle-input';
            input.checked = Boolean(value);

            input.addEventListener('change', () => {
                this.updateSetting(setting.key, input.checked);
            });

            const toggle = document.createElement('div');
            toggle.className = 'sp-toggle-switch';

            container.appendChild(input);
            container.appendChild(toggle);

            return container;

        } else if (setting.type === 'range') {
            const container = document.createElement('div');
            container.className = 'sp-slider-container';

            const header = document.createElement('div');
            header.className = 'sp-slider-header';

            const label = document.createElement('span');
            label.className = 'sp-input-label';
            label.textContent = setting.label;

            const valueDisplay = document.createElement('span');
            valueDisplay.className = 'sp-slider-value';
            valueDisplay.textContent = setting.formatValue ? setting.formatValue(value) : String(value);

            header.appendChild(label);
            header.appendChild(valueDisplay);
            container.appendChild(header);

            const input = document.createElement('input');
            input.type = 'range';
            input.className = 'sp-slider';
            input.min = String(setting.min || 0);
            input.max = String(setting.max || 100);
            input.step = String(setting.step || 1);
            input.value = String(value);

            input.addEventListener('input', () => {
                const val = Number(input.value);
                valueDisplay.textContent = setting.formatValue ? setting.formatValue(val) : String(val);
                // Real-time update for sliders
                this.updateSetting(setting.key, val);
            });

            container.appendChild(input);
            return container;

        } else {
            // Text, Number, Select
            const container = document.createElement('div');
            container.className = 'sp-input-item';

            const header = document.createElement('div');
            header.className = 'sp-input-header';

            const label = document.createElement('label');
            label.className = 'sp-input-label';
            label.textContent = setting.label;
            header.appendChild(label);
            container.appendChild(header);

            let input: HTMLElement;

            if (setting.type === 'select' && setting.options) {
                const select = document.createElement('select');
                select.className = 'sp-select';

                setting.options.forEach(opt => {
                    const option = document.createElement('option');
                    option.value = String(opt.value);
                    option.textContent = opt.label;
                    if (opt.value === value) option.selected = true;
                    select.appendChild(option);
                });

                select.addEventListener('change', () => {
                    console.log('🔧 Select changed:', setting.key, '=', select.value);
                    this.updateSetting(setting.key, select.value);
                });
                input = select;
            } else {
                const textInput = document.createElement('input');
                textInput.type = setting.type;
                textInput.className = 'sp-text-input';
                textInput.value = String(value);

                if (setting.min !== undefined) textInput.min = String(setting.min);
                if (setting.max !== undefined) textInput.max = String(setting.max);
                if (setting.step !== undefined) textInput.step = String(setting.step);

                textInput.addEventListener('change', () => {
                    const val = setting.type === 'number' ? Number(textInput.value) : textInput.value;
                    this.updateSetting(setting.key, val);
                });
                input = textInput;
            }

            container.appendChild(input);

            if (setting.description) {
                const desc = document.createElement('div');
                desc.className = 'sp-description';
                desc.textContent = setting.description;
                container.appendChild(desc);
            }

            return container;
        }
    }

    private getValueByKey(settings: any, key: string): any {
        return key.split('.').reduce((obj, k) => obj && obj[k], settings);
    }

    private setValueInSubTree(obj: any, key: string, value: any): void {
        const keys = key.split('.');
        const lastKey = keys.pop()!;
        const target = keys.reduce((o, k) => o[k] = o[k] || {}, obj);
        target[lastKey] = value;
    }

    private async updateSetting(key: string, value: any): Promise<void> {
        console.log('⚙️ updateSetting called:', key, '=', value);

        const currentSettings = this.settingsManager.getSettings();
        const section = key.split('.')[0];

        const sectionData = JSON.parse(JSON.stringify(currentSettings[section as keyof AppSettings] || {}));
        const subKey = key.substring(section.length + 1);
        this.setValueInSubTree(sectionData, subKey, value);

        // Special handling for imageId - also update imagePath
        if (key === 'editor.backgroundImage.imageId') {
            const imageMap: Record<string, string> = {
                'editor-bg': './editor-backgrounds/editor-bg.png',
                'beauty-hunt': './UwU Hehe/Beauty Hunt.png',
                'cover-up-ah': './UwU Hehe/Cover Up Ah.png',
                'emuu-ney': './UwU Hehe/Emuu Ney.png',
                'gensin-imapct': './UwU Hehe/Gensin Imapct.png',
                'good-pai': './UwU Hehe/Good Pai.png',
                'mommy-eh': './UwU Hehe/Mommy Eh.png',
                'rose-babe': './UwU Hehe/Rose Babe.png',
                'shy-bi': './UwU Hehe/Shy Bi.png',
                'soft-ceu': './UwU Hehe/Soft Ceu.png',
                'tired-qun': './UwU Hehe/Tired Qun.png',
                'uwu': './UwU Hehe/UwU.png',
                'whi-na': './UwU Hehe/Whi Na.png'
            };

            if (imageMap[value]) {
                sectionData.backgroundImage.imagePath = imageMap[value];
                console.log('✅ Auto-updated imagePath to:', imageMap[value]);
            }
        }

        const updatePayload: any = {};
        updatePayload[section] = sectionData;

        console.log('📝 Update payload:', updatePayload);
        await this.settingsManager.update(updatePayload);

        if (key.startsWith('theme.')) {
            if (key === 'theme.current') {
                this.themeManager.setTheme(value);
            } else if (key === 'theme.sidebarOpacity') {
                this.themeManager.setSidebarOpacity(value);
            }
            // Always reapply editor settings for any theme change
            this.editorManager.applySettings();
        } else if (key.startsWith('editor.')) {
            console.log('🎨 Calling editorManager.applySettings()');
            this.editorManager.applySettings();
        }
    }

    private async resetSettings(): Promise<void> {
        if (confirm('Are you sure you want to reset all settings to default?')) {
            await this.settingsManager.reset();
            this.editorManager.applySettings();
            this.themeManager.init();
            this.render();
        }
    }

    /**
     * Dispose and cleanup resources
     */
    dispose(): void {
        // Remove document event listener
        if (this.boundKeydownHandler) {
            document.removeEventListener('keydown', this.boundKeydownHandler);
            this.boundKeydownHandler = null;
        }

        // Remove container from DOM
        if (this.container) {
            this.container.remove();
            this.container = null;
        }

        // Reset state
        this.isVisible = false;
    }
}
