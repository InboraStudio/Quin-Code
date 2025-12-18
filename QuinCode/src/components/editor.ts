// Monaco Editor Wrapper

import * as monaco from 'monaco-editor';
import { SettingsManager } from '../core/settings';
import { StatusBar } from './status-bar';
import { DiscordRPC } from '../tools/DiscordRPC';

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

    constructor(settingsManager: SettingsManager, statusBar: StatusBar) {
        this.settingsManager = settingsManager;
        this.statusBar = statusBar;
    }

    async init(): Promise<void> {
        const container = document.getElementById('editor-container');
        if (!container) {
            console.error('Editor container not found');
            return;
        }

        const settings = this.settingsManager.getSettings();

        // Create Monaco editor
        this.editor = monaco.editor.create(container, {
            value: '',
            language: 'plaintext',
            theme: settings.theme.current === 'dark' ? 'vs-dark' : 'vs',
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
            padding: { top: 10 }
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

        // Set the model with appropriate language
        const model = monaco.editor.createModel(content, language);
        this.editor.setModel(model);

        // Update status bar
        this.statusBar.setLanguage(language);
        this.statusBar.setFilePath(filePath || 'Untitled');

        // Update Discord activity
        const discordRpc = DiscordRPC.getInstance();
        const fileName = filePath ? filePath.split(/[/\\]/).pop() || 'Untitled' : 'Untitled';
        const workspaceName = filePath ? filePath.split(/[/\\]/)[3] : 'QuinCode'; // Rough guess at workspace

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
            theme: settings.theme.current === 'dark' ? 'vs-dark' : 'vs'
        });

        // Also update Monaco theme
        monaco.editor.setTheme(settings.theme.current === 'dark' ? 'vs-dark' : 'vs');
    }

    private scheduleAutoSave(): void {
        const settings = this.settingsManager.getSettings();
        if (!settings.editor.autoSave || !this.currentFilePath) return;

        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
        }

        this.autoSaveTimer = setTimeout(async () => {
            if (this.isModified && this.currentFilePath) {
                await window.electronAPI.writeFile(this.currentFilePath, this.getContent());
                this.markSaved();
                this.statusBar.showMessage('Auto-saved', 2000);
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

    dispose(): void {
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
        }
        this.editor?.dispose();
        this.editor = null;
    }
}
