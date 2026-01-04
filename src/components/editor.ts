// Monaco Editor Wrapper

import * as monaco from 'monaco-editor';
import { SettingsManager } from '../core/settings';
import { StatusBar } from './status-bar';
import { DiscordRPC } from '../tools/DiscordRPC';
import { convertVSCodeThemeToMonaco, loadThemeFromFile } from '../utils/theme-converter';

// Language mapping from file extension
const EXTENSION_TO_LANGUAGE: Record<string, string> = {
    'js': 'javascript',
    'jsx': 'javascript',
    'ts': 'typescript',
    'tsx': 'typescript',
    'py': 'python',
    'html': 'html',
    'htm': 'html',
    'css': 'css',
    'scss': 'scss',
    'sass': 'scss',
    'less': 'less',
    'json': 'json',
    'md': 'markdown',
    'markdown': 'markdown',
    'xml': 'xml',
    'svg': 'xml',
    'yaml': 'yaml',
    'yml': 'yaml',
    'sh': 'shell',
    'bash': 'shell',
    'zsh': 'shell',
    'ps1': 'powershell',
    'bat': 'bat',
    'cmd': 'bat',
    'c': 'c',
    'h': 'c',
    'cpp': 'cpp',
    'cc': 'cpp',
    'cxx': 'cpp',
    'hpp': 'cpp',
    'hxx': 'cpp',
    'cs': 'csharp',
    'java': 'java',
    'go': 'go',
    'rs': 'rust',
    'rb': 'ruby',
    'php': 'php',
    'sql': 'sql',
    'r': 'r',
    'swift': 'swift',
    'kt': 'kotlin',
    'kts': 'kotlin',
    'scala': 'scala',
    'lua': 'lua',
    'pl': 'perl',
    'pm': 'perl',
    'dockerfile': 'dockerfile',
    'toml': 'toml',
    'ini': 'ini',
    'cfg': 'ini',
    'conf': 'ini',
    'vue': 'html',
    'svelte': 'html'
};

export class EditorManager {
    private editor: monaco.editor.IStandaloneCodeEditor | null = null;
    private settingsManager: SettingsManager;
    private statusBar: StatusBar;
    private currentFilePath: string | null = null;
    private isModified: boolean = false;
    private autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
    private onChangeCallbacks: ((content: string, isModified: boolean) => void)[] = [];
    private isSaving: boolean = false; // Race condition protection
    private container: HTMLElement | null = null; // Track container

    constructor(settingsManager: SettingsManager, statusBar: StatusBar) {
        this.settingsManager = settingsManager;
        this.statusBar = statusBar;
    }

    // Define custom themes directly in code
    private defineCustomThemes(): void {
        // Custom Dark Theme
        monaco.editor.defineTheme('quincode-dark', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                // ===== DEFAULT CATCH-ALL =====
                { token: '', foreground: 'D7DAE0' },  // Default text color

                // ===== COMMENTS ===== (All languages)
                { token: 'comment', foreground: 'd198b9', fontStyle: 'italic' },
                { token: 'comment.line', foreground: 'd198b9', fontStyle: 'italic' },
                { token: 'comment.block', foreground: 'd198b9', fontStyle: 'italic' },
                { token: 'comment.doc', foreground: 'd198b9', fontStyle: 'italic' },

                // ===== KEYWORDS ===== (if, else, for, while, return, etc.)
                { token: 'keyword', foreground: '8aa9e2', fontStyle: 'italic' },
                { token: 'keyword.control', foreground: '8aa9e2', fontStyle: 'italic' },
                { token: 'keyword.operator', foreground: '8aa9e2', fontStyle: 'italic' },

                // ===== TYPES ===== (int, string, void, etc.)
                { token: 'type', foreground: 'A9DDD6' },
                { token: 'type.identifier', foreground: 'A9DDD6' },

                // ===== STRINGS ===== (All string types)
                { token: 'string', foreground: 'BE7689' },
                { token: 'string.escape', foreground: 'A9DDD6' },
                { token: 'string.quote', foreground: 'BE7689' },
                { token: 'string.key', foreground: 'BE7689' },
                { token: 'regexp', foreground: 'A9DDD6' },

                // ===== NUMBERS =====
                { token: 'number', foreground: 'f7fce9', fontStyle: 'italic' },
                { token: 'number.float', foreground: 'f7fce9', fontStyle: 'italic' },
                { token: 'number.hex', foreground: 'f7fce9', fontStyle: 'italic' },
                { token: 'number.octal', foreground: 'f7fce9', fontStyle: 'italic' },
                { token: 'number.binary', foreground: 'f7fce9', fontStyle: 'italic' },

                // ===== IDENTIFIERS ===== (Variables, functions, etc.)
                { token: 'identifier', foreground: 'ffd2e9' },
                { token: 'identifier.function', foreground: 'DAFBAC' },
                { token: 'identifier.class', foreground: 'FAE3C6' },
                { token: 'identifier.variable', foreground: 'ffd2e9' },
                { token: 'identifier.constant', foreground: 'FAE3C6' },
                { token: 'identifier.parameter', foreground: 'c36fff' },

                // ===== OPERATORS & DELIMITERS =====
                { token: 'operator', foreground: 'B392AC' },
                { token: 'delimiter', foreground: 'B392AC' },
                { token: 'delimiter.bracket', foreground: 'B392AC' },
                { token: 'delimiter.parenthesis', foreground: 'B392AC' },
                { token: 'delimiter.square', foreground: 'B392AC' },
                { token: 'delimiter.curly', foreground: 'B392AC' },

                // ===== ANNOTATIONS & DECORATORS =====
                { token: 'annotation', foreground: 'FAE3C6' },
                { token: 'decorator', foreground: 'FAE3C6' },
                { token: 'metatag', foreground: 'FAE3C6' },

                // ===== HTML/XML =====
                { token: 'tag', foreground: 'a88bff' },
                { token: 'metatag.html', foreground: 'a88bff' },
                { token: 'metatag.xml', foreground: 'a88bff' },
                { token: 'attribute.name', foreground: 'FAE3C6', fontStyle: 'italic' },
                { token: 'attribute.value', foreground: 'BE7689' },

                // ===== CSS =====
                { token: 'attribute.name.css', foreground: 'A9DDD6' },
                { token: 'attribute.value.css', foreground: 'FAE3C6' },
                { token: 'attribute.value.number.css', foreground: 'f7fce9' },
                { token: 'attribute.value.unit.css', foreground: 'f7fce9' },
                { token: 'attribute.value.hex.css', foreground: 'f7fce9' },
                { token: 'tag.css', foreground: 'a88bff' },
                { token: 'pseudo.css', foreground: 'FAE3C6' },

                // ===== CONSTANTS & LITERALS =====
                { token: 'constant', foreground: 'FAE3C6' },
                { token: 'constant.language', foreground: 'FAE3C6' },
                { token: 'constant.numeric', foreground: 'f7fce9', fontStyle: 'italic' },
                { token: 'variable.predefined', foreground: 'FAE3C6' },

                // ===== LANGUAGE SPECIFICS =====
                // JavaScript/TypeScript
                { token: 'key', foreground: 'FAE3C6' },
                { token: 'variable', foreground: 'ffd2e9' },
                { token: 'variable.language', foreground: 'FAE3C6' },
                { token: 'type.identifier.ts', foreground: 'A9DDD6' },
                { token: 'type.identifier.js', foreground: 'A9DDD6' },

                // Python
                { token: 'variable.predefined.python', foreground: 'FAE3C6' },
                { token: 'type.identifier.python', foreground: 'A9DDD6' },

                // Java
                { token: 'type.identifier.java', foreground: 'A9DDD6' },
                { token: 'keyword.java', foreground: '8aa9e2', fontStyle: 'italic' },

                // C/C++
                { token: 'type.identifier.c', foreground: 'A9DDD6' },
                { token: 'type.identifier.cpp', foreground: 'A9DDD6' },

                // JSON
                { token: 'key.json', foreground: 'A9DDD6' },
                { token: 'string.value.json', foreground: 'BE7689' },
                { token: 'number.json', foreground: 'f7fce9' },
                { token: 'keyword.json', foreground: 'FAE3C6' },

                // ===== MARKDOWN =====
                { token: 'emphasis', foreground: 'd193e4', fontStyle: 'italic' },
                { token: 'strong', foreground: 'FAE3C6', fontStyle: 'bold' },
                { token: 'header', foreground: 'a88bff' },
                { token: 'meta.separator', foreground: 'B392AC' },

                // ===== WHITESPACE =====
                { token: 'white', foreground: 'B392AC' },
                { token: 'predefined', foreground: 'A9DDD6' },

                // ===== NAMESPACE =====
                { token: 'namespace', foreground: 'FAE3C6' },

                // ===== INVALID/ERRORS =====
                { token: 'invalid', foreground: 'f3518c' },
            ],
            colors: {
                // Editor colors
                'editor.background': '#181818',
                'editor.foreground': '#D7DAE0',
                'editor.lineHighlightBackground': '#ffc2de1f',
                'editor.selectionBackground': '#505663',

                // Cursor
                'editorCursor.foreground': '#8BB5B0',

                // Line numbers
                'editorLineNumber.foreground': '#636D83',
                'editorLineNumber.activeForeground': '#A9DDD6',

                // Whitespace
                'editorWhitespace.foreground': '#3C4049',

                // Indent guides
                'editorIndentGuide.background': '#3C4049',

                // Bracket matching
                'editorBracketMatch.background': '#ffc2de71',
                'editorBracketMatch.border': '#ffc2de',

                // Find/Replace
                'editor.findMatchBackground': '#b43355',
                'editor.findMatchHighlightBackground': '#5f2d3a',

                // Widgets
                'editorWidget.background': '#1f1f1f',
                'editorWidget.border': '#2d2d2d',
                'editorSuggestWidget.background': '#1f1f1f',
                'editorSuggestWidget.border': '#2d2d2d',
                'editorSuggestWidget.selectedBackground': '#2C313A',
                'editorHoverWidget.background': '#1f1f1f',
                'editorHoverWidget.border': '#2d2d2d',

                // Errors and warnings
                'editorError.foreground': '#f3518c',
                'editorWarning.foreground': '#a88bff',
                'editorInfo.foreground': '#d193e4',

                // Scrollbar
                'scrollbarSlider.background': '#4E566680',
                'scrollbarSlider.hoverBackground': '#5A637580',
                'scrollbarSlider.activeBackground': '#747D9180',
            }
        });

        // Custom Light Theme (optional)
        monaco.editor.defineTheme('quincode-light', {
            base: 'vs',
            inherit: true,
            rules: [
                { token: 'comment', foreground: '008000', fontStyle: 'italic' },
                { token: 'keyword', foreground: '0000FF', fontStyle: 'bold' },
                { token: 'string', foreground: 'A31515' },
                { token: 'number', foreground: '098658' },
                { token: 'function', foreground: '795E26' },
                { token: 'entity.name.function', foreground: '795E26' },
                { token: 'entity.name.class', foreground: '267F99' },
            ],
            colors: {
                'editor.background': '#FFFFFF',
                'editor.foreground': '#000000',
                'editor.lineHighlightBackground': '#F0F0F0',
                'editor.selectionBackground': '#ADD6FF',
            }
        });
    }

    async init(containerElement?: HTMLElement): Promise<void> {
        this.container = containerElement || document.getElementById('editor-container');

        if (!this.container) {
            console.error('Editor container not found');
            return;
        }

        // Define custom themes before creating editor
        this.defineCustomThemes();

        const settings = this.settingsManager.getSettings();

        // Create Monaco editor
        this.editor = monaco.editor.create(this.container, {
            value: '',
            language: 'plaintext',
            theme: settings.theme.current === 'dark' ? 'quincode-dark' : 'quincode-light',
            fontSize: settings.editor.fontSize,
            fontFamily: settings.editor.fontFamily,
            tabSize: settings.editor.tabSize,
            wordWrap: settings.editor.wordWrap as 'on' | 'off' | 'wordWrapColumn',
            minimap: { enabled: settings.editor.minimap },
            lineNumbers: settings.editor.lineNumbers as 'on' | 'off' | 'relative',
            renderWhitespace: settings.editor.renderWhitespace as 'none' | 'boundary' | 'selection' | 'all',
            automaticLayout: true,
            scrollBeyondLastLine: false,
            smoothScrolling: true,
            cursorSmoothCaretAnimation: 'on',
            cursorBlinking: 'smooth',
            bracketPairColorization: { enabled: true },
            guides: {
                bracketPairs: true,
                indentation: true
            },
            padding: { top: 10 },
            mouseWheelZoom: true
        });

        // Add Zoom Shortcuts
        this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Equal, () => {
            const currentSize = this.editor?.getOption(monaco.editor.EditorOption.fontSize) || 14;
            const newSize = currentSize + 1;
            this.settingsManager.update({
                editor: { ...this.settingsManager.getSettings().editor, fontSize: newSize }
            }).catch(console.error);
        });

        this.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Minus, () => {
            const currentSize = this.editor?.getOption(monaco.editor.EditorOption.fontSize) || 14;
            const newSize = Math.max(8, currentSize - 1);
            this.settingsManager.update({
                editor: { ...this.settingsManager.getSettings().editor, fontSize: newSize }
            }).catch(console.error);
        });

        // Listen for content changes
        this.editor.onDidChangeModelContent(() => {
            this.isModified = true;
            const content = this.editor?.getValue() || '';
            this.notifyChange(content);
            this.scheduleAutoSave();
        });

        // Listen for cursor position changes
        this.editor.onDidChangeCursorPosition((e) => {
            this.statusBar.setCursor(e.position.lineNumber, e.position.column);

            // Throttle Discord updates if needed, but for now simple update
            const discordRpc = DiscordRPC.getInstance();
            const fileName = this.currentFilePath ? this.currentFilePath.split(/[/\\]/).pop() || 'Untitled' : 'Untitled';
            discordRpc.updateActivity(fileName, `Line ${e.position.lineNumber}, Col ${e.position.column}`);
        });

        // Listen for selection changes
        this.editor.onDidChangeCursorSelection((e) => {
            const selection = e.selection;
            if (!selection.isEmpty()) {
                const model = this.editor?.getModel();
                if (model) {
                    const selectedText = model.getValueInRange(selection);
                    this.statusBar.setSelection(selectedText.length);
                }
            } else {
                this.statusBar.clearSelection();
            }
        });

        // Listen for settings changes
        this.settingsManager.onChange(() => this.applySettings());

        // Initialize background image
        this.initBackgroundImage();
    }

    async loadCustomTheme(themePath: string, themeName?: string): Promise<void> {
        try {
            // Load the VS Code theme
            const vsCodeTheme = await loadThemeFromFile(themePath);
            if (!vsCodeTheme) {
                console.error('Failed to load theme from:', themePath);
                return;
            }

            // Convert to Monaco format
            const monacoTheme = convertVSCodeThemeToMonaco(vsCodeTheme);

            // Use provided name or theme name from file
            const themeId = themeName || vsCodeTheme.name.toLowerCase().replace(/[^a-z0-9]/g, '-');

            // Define the theme in Monaco
            monaco.editor.defineTheme(themeId, monacoTheme);

            // Apply the theme
            monaco.editor.setTheme(themeId);
        } catch (error) {
            console.error('Error loading custom theme:', error);
        }
    }

    setContent(content: string, filePath?: string): void {
        if (!this.editor) return;

        this.currentFilePath = filePath || null;
        this.isModified = false;

        // Determine language from file path
        let language = 'plaintext';
        if (filePath) {
            const ext = filePath.split('.').pop()?.toLowerCase() || '';
            language = EXTENSION_TO_LANGUAGE[ext] || 'plaintext';
        }

        // MEMORY LEAK FIX: Dispose old model before creating new one
        const oldModel = this.editor.getModel();
        const model = monaco.editor.createModel(content, language);
        this.editor.setModel(model);
        // Dispose after setting new model to avoid race conditions
        if (oldModel) {
            oldModel.dispose();
        }

        // Update status bar
        this.statusBar.setLanguage(language);
        this.statusBar.setFilePath(filePath || 'Untitled');

        // Update Discord activity
        const discordRpc = DiscordRPC.getInstance();
        const fileName = filePath ? filePath.split(/[/\\]/).pop() || 'Untitled' : 'Untitled';

        // Better workspace name detection
        let workspaceName = 'No Workspace';
        if (filePath) {
            const parts = filePath.split(/[/\\]/);
            // Try to find the folder before 'src' or 'public', otherwise use parent folder
            const srcIndex = parts.indexOf('src');
            if (srcIndex > 0) {
                workspaceName = parts[srcIndex - 1];
            } else if (parts.length > 1) {
                workspaceName = parts[parts.length - 2];
            }
        }

        discordRpc.updateActivity(fileName, 'Editing', workspaceName);
    }

    getContent(): string {
        return this.editor?.getValue() || '';
    }

    getFilePath(): string | null {
        return this.currentFilePath;
    }

    setFilePath(path: string): void {
        this.currentFilePath = path;
        this.statusBar.setFilePath(path);

        // Update language based on new path
        const ext = path.split('.').pop()?.toLowerCase() || '';
        const language = EXTENSION_TO_LANGUAGE[ext] || 'plaintext';
        const model = this.editor?.getModel();
        if (model) {
            monaco.editor.setModelLanguage(model, language);
        }
        this.statusBar.setLanguage(language);
    }

    isContentModified(): boolean {
        return this.isModified;
    }

    markSaved(): void {
        this.isModified = false;
        this.notifyChange(this.getContent());
    }

    focus(): void {
        this.editor?.focus();
    }

    applySettings(): void {
        if (!this.editor) return;

        const settings = this.settingsManager.getSettings();

        this.editor.updateOptions({
            fontSize: settings.editor.fontSize,
            fontFamily: settings.editor.fontFamily,
            tabSize: settings.editor.tabSize,
            wordWrap: settings.editor.wordWrap as 'on' | 'off' | 'wordWrapColumn',
            minimap: { enabled: settings.editor.minimap },
            lineNumbers: settings.editor.lineNumbers as 'on' | 'off' | 'relative',
            renderWhitespace: settings.editor.renderWhitespace as 'none' | 'boundary' | 'selection' | 'all',
            theme: settings.theme.current === 'dark' ? 'quincode-dark' : 'quincode-light',
            mouseWheelZoom: true
        });

        // Also update Monaco theme
        monaco.editor.setTheme(settings.theme.current === 'dark' ? 'quincode-dark' : 'quincode-light');

        // Update background image
        this.updateBackgroundImage();
    }

    private scheduleAutoSave(): void {
        const settings = this.settingsManager.getSettings();
        if (!settings.editor.autoSave || !this.currentFilePath) return;

        // Clear any existing timer
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
        }

        this.autoSaveTimer = setTimeout(async () => {
            // Race condition protection: check if already saving
            if (this.isSaving) {
                console.warn('Save already in progress, skipping auto-save');
                return;
            }

            if (this.isModified && this.currentFilePath) {
                this.isSaving = true;
                try {
                    const result = await window.electronAPI.writeFile(this.currentFilePath, this.getContent());
                    if (result.success) {
                        this.markSaved();
                        this.statusBar.showMessage('Auto-saved', 2000);
                    } else {
                        console.error('Auto-save failed:', result.error);
                        this.statusBar.showMessage(`Auto-save failed: ${result.error}`, 3000);
                    }
                } catch (error) {
                    console.error('Auto-save error:', error);
                    this.statusBar.showMessage('Auto-save error', 3000);
                } finally {
                    this.isSaving = false;
                }
            }
        }, settings.editor.autoSaveDelay);
    }

    // Find functionality
    find(searchText: string): void {
        if (!this.editor) return;

        const model = this.editor.getModel();
        if (!model) return;

        const matches = model.findMatches(searchText, true, false, false, null, true);
        if (matches.length > 0) {
            this.editor.setSelection(matches[0].range);
            this.editor.revealLineInCenter(matches[0].range.startLineNumber);
        }
    }

    findNext(searchText: string): monaco.editor.FindMatch | null {
        if (!this.editor) return null;

        const model = this.editor.getModel();
        if (!model) return null;

        const position = this.editor.getPosition();
        if (!position) return null;

        const matches = model.findMatches(searchText, true, false, false, null, true);
        if (matches.length === 0) return null;

        // Find the next match after current position
        for (const match of matches) {
            if (match.range.startLineNumber > position.lineNumber ||
                (match.range.startLineNumber === position.lineNumber &&
                    match.range.startColumn > position.column)) {
                this.editor.setSelection(match.range);
                this.editor.revealLineInCenter(match.range.startLineNumber);
                return match;
            }
        }

        // Wrap around to first match
        this.editor.setSelection(matches[0].range);
        this.editor.revealLineInCenter(matches[0].range.startLineNumber);
        return matches[0];
    }

    findPrev(searchText: string): monaco.editor.FindMatch | null {
        if (!this.editor) return null;

        const model = this.editor.getModel();
        if (!model) return null;

        const position = this.editor.getPosition();
        if (!position) return null;

        const matches = model.findMatches(searchText, true, false, false, null, true);
        if (matches.length === 0) return null;

        // Find the previous match before current position
        for (let i = matches.length - 1; i >= 0; i--) {
            const match = matches[i];
            if (match.range.startLineNumber < position.lineNumber ||
                (match.range.startLineNumber === position.lineNumber &&
                    match.range.startColumn < position.column)) {
                this.editor.setSelection(match.range);
                this.editor.revealLineInCenter(match.range.startLineNumber);
                return match;
            }
        }

        // Wrap around to last match
        const lastMatch = matches[matches.length - 1];
        this.editor.setSelection(lastMatch.range);
        this.editor.revealLineInCenter(lastMatch.range.startLineNumber);
        return lastMatch;
    }

    getMatchCount(searchText: string): number {
        if (!this.editor || !searchText) return 0;

        const model = this.editor.getModel();
        if (!model) return 0;

        const matches = model.findMatches(searchText, true, false, false, null, true);
        return matches.length;
    }

    replace(searchText: string, replaceText: string): void {
        if (!this.editor) return;

        const selection = this.editor.getSelection();
        if (!selection) return;

        const model = this.editor.getModel();
        if (!model) return;

        const selectedText = model.getValueInRange(selection);
        if (selectedText === searchText) {
            this.editor.executeEdits('replace', [{
                range: selection,
                text: replaceText
            }]);
            this.findNext(searchText);
        } else {
            this.findNext(searchText);
        }
    }

    replaceAll(searchText: string, replaceText: string): number {
        if (!this.editor || !searchText) return 0;

        const model = this.editor.getModel();
        if (!model) return 0;

        const matches = model.findMatches(searchText, true, false, false, null, true);
        if (matches.length === 0) return 0;

        const edits = matches.map(match => ({
            range: match.range,
            text: replaceText
        }));

        this.editor.executeEdits('replaceAll', edits);
        return matches.length;
    }

    // Change listeners
    onChange(callback: (content: string, isModified: boolean) => void): () => void {
        this.onChangeCallbacks.push(callback);
        return () => {
            const index = this.onChangeCallbacks.indexOf(callback);
            if (index > -1) this.onChangeCallbacks.splice(index, 1);
        };
    }

    private notifyChange(content: string): void {
        this.onChangeCallbacks.forEach(cb => cb(content, this.isModified));
    }

    // Background Image Management
    private initBackgroundImage(): void {
        if (!this.container) return;

        // Create background container if it doesn't exist
        let bgContainer = this.container.querySelector('.editor-background') as HTMLElement;
        if (!bgContainer) {
            bgContainer = document.createElement('div');
            bgContainer.className = 'editor-background';
            this.container.appendChild(bgContainer);
        }

        this.updateBackgroundImage();
    }

    private updateBackgroundImage(): void {
        if (!this.container) return;

        const bgContainer = this.container.querySelector('.editor-background') as HTMLElement;
        if (!bgContainer) return;

        const settings = this.settingsManager.getSettings();
        const bgSettings = settings.editor.backgroundImage;

        // Remove existing image
        bgContainer.innerHTML = '';

        if (!bgSettings || !bgSettings.enabled) {
            return;
        }

        // Create image element
        const img = document.createElement('img');
        img.src = bgSettings.imagePath || './editor-backgrounds/editor-bg.png';
        img.className = `editor-background-image position-${bgSettings.position || 'bottom-right'}`;

        if (settings.editor.minimap) {
            img.classList.add('minimap-active');
        }

        // Apply opacity
        const opacity = (bgSettings.opacity || 30) / 100;
        img.style.opacity = opacity.toString();

        // Apply size (percentage of container height)
        const size = bgSettings.size || 40;
        img.style.height = `${size}%`;

        // Handle image load errors
        img.onerror = () => {
            console.warn('Failed to load background image:', bgSettings.imagePath);
            bgContainer.innerHTML = '';
        };

        bgContainer.appendChild(img);
    }

    private removeBackgroundImage(): void {
        if (!this.container) return;

        const bgContainer = this.container.querySelector('.editor-background') as HTMLElement;
        if (bgContainer) {
            bgContainer.innerHTML = '';
        }
    }

    dispose(): void {
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
        }
        this.editor?.dispose();
        this.editor = null;
    }
}
