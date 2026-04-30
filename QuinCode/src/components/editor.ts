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
    'svelte': 'html',
    'asm': 'asm',
    's': 'asm',
    'nasm': 'asm',
    'masm': 'asm'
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

        // Tokyo Night Flame - Dark (Code highlighting only)
        monaco.editor.defineTheme('tokyo-night-dark', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                // Comments
                { token: 'comment', foreground: '444b6a', fontStyle: 'italic' },
                { token: 'comment.line', foreground: '444b6a', fontStyle: 'italic' },
                { token: 'comment.block', foreground: '444b6a', fontStyle: 'italic' },
                { token: 'comment.doc', foreground: '5a638c', fontStyle: 'italic' },

                // Keywords
                { token: 'keyword', foreground: 'bb9af7', fontStyle: 'italic' },
                { token: 'keyword.control', foreground: 'bb9af7', fontStyle: 'italic' },
                { token: 'keyword.operator', foreground: 'bb9af7', fontStyle: 'italic' },
                { token: 'keyword.control.import', foreground: '7dcfff' },
                { token: 'keyword.control.export', foreground: '7dcfff' },
                { token: 'keyword.control.from', foreground: '7dcfff' },
                { token: 'keyword.control.default', foreground: '7dcfff' },

                // Storage types
                { token: 'storage.type', foreground: 'bb9af7', fontStyle: 'italic' },
                { token: 'storage.modifier', foreground: '9d7cd8', fontStyle: 'italic' },

                // Strings
                { token: 'string', foreground: '9ece6a' },
                { token: 'string.escape', foreground: '7dcfff' },
                { token: 'string.quote', foreground: '9ece6a' },
                { token: 'string.key', foreground: '9ece6a' },
                { token: 'regexp', foreground: 'b4f9f8' },

                // Numbers and constants
                { token: 'number', foreground: 'ff9e64', fontStyle: 'italic' },
                { token: 'number.float', foreground: 'ff9e64', fontStyle: 'italic' },
                { token: 'number.hex', foreground: 'ff9e64', fontStyle: 'italic' },
                { token: 'constant', foreground: 'ff9e64' },
                { token: 'constant.language', foreground: 'ff9e64' },
                { token: 'constant.numeric', foreground: 'ff9e64', fontStyle: 'italic' },
                { token: 'constant.other', foreground: 'e0af68' },

                // Variables and identifiers
                { token: 'identifier', foreground: 'c0caf5' },
                { token: 'variable', foreground: 'c0caf5' },
                { token: 'variable.other', foreground: 'c0caf5' },
                { token: 'variable.language', foreground: 'f7768e' },
                { token: 'variable.parameter', foreground: 'e0af68' },
                { token: 'variable.other.property', foreground: '7dcfff' },
                { token: 'variable.other.object.property', foreground: 'c0caf5' },

                // Functions and methods
                { token: 'entity.name.function', foreground: '7aa2f7' },
                { token: 'identifier.function', foreground: '7aa2f7' },
                { token: 'meta.function-call', foreground: '7aa2f7' },
                { token: 'support.function', foreground: '0db9d7' },

                // Classes and types
                { token: 'entity.name.class', foreground: 'c0caf5' },
                { token: 'entity.name.type', foreground: '0db9d7' },
                { token: 'type', foreground: '0db9d7' },
                { token: 'type.identifier', foreground: '0db9d7' },
                { token: 'support.class', foreground: '0db9d7' },
                { token: 'support.type', foreground: '0db9d7' },

                // Operators and punctuation
                { token: 'operator', foreground: '89ddff' },
                { token: 'delimiter', foreground: '89ddff' },
                { token: 'delimiter.bracket', foreground: '89ddff' },
                { token: 'delimiter.parenthesis', foreground: '89ddff' },
                { token: 'punctuation', foreground: '89ddff' },
                { token: 'keyword.operator.spread', foreground: 'f7768e', fontStyle: 'bold' },

                // Tags (HTML/XML)
                { token: 'tag', foreground: 'f7768e' },
                { token: 'entity.name.tag', foreground: 'f7768e' },
                { token: 'metatag.html', foreground: 'f7768e' },
                { token: 'metatag.xml', foreground: 'f7768e' },
                { token: 'punctuation.definition.tag', foreground: 'ba3c97' },
                { token: 'attribute.name', foreground: 'bb9af7', fontStyle: 'italic' },
                { token: 'attribute.value', foreground: '9ece6a' },

                // CSS specific
                { token: 'support.type.property-name', foreground: '7aa2f7' },
                { token: 'entity.other.attribute-name.class', foreground: '9ece6a' },
                { token: 'entity.other.attribute-name.id', foreground: 'fc7b7b' },

                // JSON
                { token: 'key.json', foreground: '73daca' },
                { token: 'string.value.json', foreground: '9ece6a' },
                { token: 'number.json', foreground: 'ff9e64' },

                // Markdown
                { token: 'emphasis', foreground: 'bb9af7', fontStyle: 'italic' },
                { token: 'strong', foreground: 'e0af68', fontStyle: 'bold' },
                { token: 'header', foreground: '7aa2f7' },

                // Invalid
                { token: 'invalid', foreground: 'ff5370' },
                { token: 'invalid.deprecated', foreground: 'bb9af7' },
            ],
            colors: {
                // Keep QuinCode's editor UI colors (only change syntax highlighting)
                'editor.background': '#181818',
                'editor.foreground': '#a9b1d6',
                'editor.lineHighlightBackground': '#1e202e',
                'editor.selectionBackground': '#515c7e40',

                'editorCursor.foreground': '#c0caf5',
                'editorLineNumber.foreground': '#363b54',
                'editorLineNumber.activeForeground': '#737aa2',
                'editorWhitespace.foreground': '#3C4049',
                'editorIndentGuide.background': '#1e202e',
                'editorBracketMatch.background': '#16161e',
                'editorBracketMatch.border': '#42465d',

                'editorWidget.background': '#1f1f1f',
                'editorWidget.border': '#2d2d2d',
                'editorSuggestWidget.background': '#16161e',
                'editorSuggestWidget.border': '#101014',
                'editorSuggestWidget.selectedBackground': '#20222c',
                'editorHoverWidget.background': '#16161e',
                'editorHoverWidget.border': '#101014',

                'editorError.foreground': '#db4b4b',
                'editorWarning.foreground': '#e0af68',
                'editorInfo.foreground': '#0da0ba',

                'scrollbarSlider.background': '#4E566680',
                'scrollbarSlider.hoverBackground': '#5A637580',
                'scrollbarSlider.activeBackground': '#747D9180',
            }
        });

        // Tokyo Night Flame - Light (Code highlighting only)
        monaco.editor.defineTheme('tokyo-night-light', {
            base: 'vs',
            inherit: true,
            rules: [
                // Lighter versions of Tokyo Night colors for light theme
                { token: 'comment', foreground: '9699a3', fontStyle: 'italic' },
                { token: 'keyword', foreground: '7847bd', fontStyle: 'bold' },
                { token: 'string', foreground: '485e30' },
                { token: 'number', foreground: 'b15c00' },
                { token: 'entity.name.function', foreground: '34548a' },
                { token: 'entity.name.class', foreground: '2e7de9' },
                { token: 'variable', foreground: '3760bf' },
                { token: 'tag', foreground: 'a52727' },
            ],
            colors: {
                'editor.background': '#FFFFFF',
                'editor.foreground': '#000000',
                'editor.lineHighlightBackground': '#F0F0F0',
                'editor.selectionBackground': '#ADD6FF',
            }
        });

        // Atom (One Dark) - Dark (Code highlighting only)
        monaco.editor.defineTheme('atom-dark', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                // One Dark color scheme
                { token: 'comment', foreground: '5C6370', fontStyle: 'italic' },
                { token: 'keyword', foreground: 'C678DD', fontStyle: 'bold' },
                { token: 'keyword.control', foreground: 'C678DD' },
                { token: 'string', foreground: '98C379' },
                { token: 'number', foreground: 'D19A66' },
                { token: 'constant', foreground: '56B6C2' },
                { token: 'entity.name.function', foreground: '61AFEF' },
                { token: 'entity.name.class', foreground: 'E5C07B' },
                { token: 'entity.name.type', foreground: 'E5C07B' },
                { token: 'variable', foreground: 'E06C75' },
                { token: 'variable.parameter', foreground: 'D19A66' },
                { token: 'tag', foreground: 'E06C75' },
                { token: 'attribute.name', foreground: 'D19A66' },
            ],
            colors: {
                // Keep QuinCode's editor UI colors
                'editor.background': '#181818',
                'editor.foreground': '#ABB2BF',
                'editor.lineHighlightBackground': '#2C313A',
                'editor.selectionBackground': '#3E4451',
            }
        });

        // Atom (One Dark) - Light (Code highlighting only)
        monaco.editor.defineTheme('atom-light', {
            base: 'vs',
            inherit: true,
            rules: [
                // Lighter One Dark colors
                { token: 'comment', foreground: '8e908c', fontStyle: 'italic' },
                { token: 'keyword', foreground: 'a626a4', fontStyle: 'bold' },
                { token: 'string', foreground: '50a14f' },
                { token: 'number', foreground: 'c18401' },
                { token: 'constant', foreground: '0184bc' },
                { token: 'entity.name.function', foreground: '4078f2' },
                { token: 'entity.name.class', foreground: 'c18401' },
                { token: 'variable', foreground: 'e45649' },
                { token: 'tag', foreground: 'e45649' },
            ],
            colors: {
                'editor.background': '#FFFFFF',
                'editor.foreground': '#383a42',
                'editor.lineHighlightBackground': '#F0F0F0',
                'editor.selectionBackground': '#cceae7',
            }
        });

        // Dracula - Dark (Code highlighting only)
        monaco.editor.defineTheme('dracula-dark', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                // Dracula color scheme
                { token: 'comment', foreground: '6272A4', fontStyle: 'italic' },
                { token: 'keyword', foreground: 'FF79C6', fontStyle: 'bold' },
                { token: 'keyword.control', foreground: 'FF79C6' },
                { token: 'string', foreground: 'F1FA8C' },
                { token: 'number', foreground: 'BD93F9' },
                { token: 'constant', foreground: 'BD93F9' },
                { token: 'constant.character.escape', foreground: 'FF79C6' },
                { token: 'entity.name.function', foreground: '50FA7B' },
                { token: 'entity.name.class', foreground: '8BE9FD', fontStyle: 'italic' },
                { token: 'entity.name.type', foreground: '8BE9FD' },
                { token: 'entity.name.tag', foreground: 'FF79C6' },
                { token: 'variable', foreground: 'F8F8F2' },
                { token: 'variable.language', foreground: 'BD93F9', fontStyle: 'italic' },
                { token: 'variable.parameter', foreground: 'FFB86C', fontStyle: 'italic' },
                { token: 'support.function', foreground: '8BE9FD', fontStyle: 'italic' },
                { token: 'support.type', foreground: '8BE9FD', fontStyle: 'italic' },
                { token: 'tag', foreground: 'FF79C6' },
                { token: 'attribute.name', foreground: '50FA7B', fontStyle: 'italic' },
            ],
            colors: {
                // Keep QuinCode's editor UI colors
                'editor.background': '#181818',
                'editor.foreground': '#F8F8F2',
                'editor.lineHighlightBackground': '#44475A',
                'editor.selectionBackground': '#44475A',
            }
        });

        // Dracula - Light (Code highlighting only)
        monaco.editor.defineTheme('dracula-light', {
            base: 'vs',
            inherit: true,
            rules: [
                // Lighter Dracula colors
                { token: 'comment', foreground: '7c8696', fontStyle: 'italic' },
                { token: 'keyword', foreground: 'd6008a', fontStyle: 'bold' },
                { token: 'string', foreground: 'b8a500' },
                { token: 'number', foreground: '7b5fc0' },
                { token: 'constant', foreground: '7b5fc0' },
                { token: 'entity.name.function', foreground: '00a854' },
                { token: 'entity.name.class', foreground: '009cad' },
                { token: 'variable', foreground: '333333' },
                { token: 'tag', foreground: 'd6008a' },
            ],
            colors: {
                'editor.background': '#FFFFFF',
                'editor.foreground': '#333333',
                'editor.lineHighlightBackground': '#F5F5F5',
                'editor.selectionBackground': '#D6D6D6',
            }
        });
    }

    // Get the Monaco theme name based on settings
    private getMonacoTheme(): string {
        const settings = this.settingsManager.getSettings();
        const editorTheme = settings.theme.current || 'dark';
        const codeTheme = settings.theme.codeHighlightTheme || 'quincode';

        // Determine which highlighting theme to use
        switch (codeTheme) {
            case 'tokyo-night':
                return editorTheme === 'dark' ? 'tokyo-night-dark' : 'tokyo-night-light';
            case 'atom':
                return editorTheme === 'dark' ? 'atom-dark' : 'atom-light';
            case 'dracula':
                return editorTheme === 'dark' ? 'dracula-dark' : 'dracula-light';
            case 'quincode':
            default:
                // Default to quincode theme
                return editorTheme === 'dark' ? 'quincode-dark' : 'quincode-light';
        }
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
            theme: this.getMonacoTheme(),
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
            mouseWheelZoom: true,
            autoIndent: settings.editor.autoIndent !== false ? 'advanced' : 'none'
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
        this.statusBar.toggleGoLive(language === 'html' || filePath?.toLowerCase().endsWith('.html') === true, filePath);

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

    toggleGoLive(show: boolean): void {
        this.statusBar.toggleGoLive(show);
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
        this.statusBar.toggleGoLive(language === 'html' || ext === 'html', path);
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
            theme: this.getMonacoTheme(),
            mouseWheelZoom: true,
            autoIndent: settings.editor.autoIndent !== false ? 'advanced' : 'none'
        });

        // Also update Monaco theme
        monaco.editor.setTheme(this.getMonacoTheme());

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

        // Debug logging
        console.log('🎨 updateBackgroundImage called');
        console.log('Current imageId:', bgSettings?.imageId);
        console.log('Background settings:', bgSettings);

        // Remove existing image
        bgContainer.innerHTML = '';

        if (!bgSettings || !bgSettings.enabled) {
            return;
        }

        // Map imageId to actual file path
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

        // Determine image path: use imageId if available, fallback to imagePath for backwards compatibility
        let imageSrc: string;
        if (bgSettings.imageId && imageMap[bgSettings.imageId]) {
            imageSrc = imageMap[bgSettings.imageId];
        } else if (bgSettings.imagePath) {
            imageSrc = bgSettings.imagePath;
        } else {
            // Ultimate fallback
            imageSrc = './editor-backgrounds/editor-bg.png';
        }

        console.log('🖼️ Loading image:', imageSrc);

        // Create image element
        const img = document.createElement('img');
        img.draggable = false; // Prevent default browser drag

        // Hide initially to prevent flash of unstyled content
        img.style.visibility = 'hidden';
        img.style.opacity = '0';

        // Pre-apply all base styles BEFORE setting src
        img.className = `editor-background-image position-${bgSettings.position || 'bottom-right'}`;

        if (settings.editor.minimap) {
            img.classList.add('minimap-active');
        }

        // Apply size (percentage of container height)
        const size = bgSettings.size || 40;
        img.style.height = `${size}%`;

        // Apply rotation
        const rotation = bgSettings.rotation || 0;
        let transform = `rotate(${rotation}deg)`;

        // Apply horizontal flip
        if (bgSettings.flipHorizontal) {
            transform += ' scaleX(-1)';
        }

        // Handle custom positioning
        if (bgSettings.position === 'custom') {
            img.classList.add('position-custom');
            const customX = bgSettings.customX !== undefined ? bgSettings.customX : 80;
            const customY = bgSettings.customY !== undefined ? bgSettings.customY : 80;
            img.style.left = `${customX}%`;
            img.style.top = `${customY}%`;
            transform += ' translate(-50%, -50%)';
        }

        img.style.transform = transform;

        // Handle image load - show only when fully loaded and styled
        img.onload = () => {
            // Apply final opacity
            const finalOpacity = (bgSettings.opacity || 30) / 100;
            img.style.visibility = 'visible';
            img.style.opacity = '0';

            // Trigger smooth fade-in
            requestAnimationFrame(() => {
                img.style.transition = 'opacity 0.3s ease';
                img.style.opacity = finalOpacity.toString();
            });
        };

        // Handle image load errors
        img.onerror = () => {
            console.warn('Failed to load background image:', imageSrc);
            bgContainer.innerHTML = '';
        };

        // Add drag-and-drop functionality
        this.makeDraggable(img, bgSettings);

        // Append to container FIRST, then set src to trigger load
        bgContainer.appendChild(img);
        img.src = imageSrc; // Set src last to ensure all styles are applied
    }

    private makeDraggable(img: HTMLImageElement, bgSettings: any): void {
        let isDragging = false;
        let startX = 0;
        let startY = 0;
        let initialLeft = 0;
        let initialTop = 0;

        // Only enable dragging for custom position
        if (bgSettings.position !== 'custom') {
            img.style.cursor = 'default';
            return;
        }

        img.style.cursor = 'move';
        img.style.pointerEvents = 'auto';

        const onMouseDown = (e: MouseEvent) => {
            e.preventDefault();
            isDragging = true;

            startX = e.clientX;
            startY = e.clientY;

            // Get current position
            const rect = img.getBoundingClientRect();
            const containerRect = this.container!.getBoundingClientRect();
            initialLeft = ((rect.left + rect.width / 2 - containerRect.left) / containerRect.width) * 100;
            initialTop = ((rect.top + rect.height / 2 - containerRect.top) / containerRect.height) * 100;

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        };

        const onMouseMove = (e: MouseEvent) => {
            if (!isDragging || !this.container) return;

            const containerRect = this.container.getBoundingClientRect();
            const deltaX = e.clientX - startX;
            const deltaY = e.clientY - startY;

            const deltaXPercent = (deltaX / containerRect.width) * 100;
            const deltaYPercent = (deltaY / containerRect.height) * 100;

            let newLeft = Math.max(0, Math.min(100, initialLeft + deltaXPercent));
            let newTop = Math.max(0, Math.min(100, initialTop + deltaYPercent));

            img.style.left = `${newLeft}%`;
            img.style.top = `${newTop}%`;
        };

        const onMouseUp = async () => {
            if (!isDragging) return;
            isDragging = false;

            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);

            // Save the new position
            const currentLeft = parseFloat(img.style.left);
            const currentTop = parseFloat(img.style.top);

            const currentSettings = this.settingsManager.getSettings();
            await this.settingsManager.update({
                editor: {
                    ...currentSettings.editor,
                    backgroundImage: {
                        ...currentSettings.editor.backgroundImage!,
                        customX: Math.round(currentLeft),
                        customY: Math.round(currentTop)
                    }
                }
            });
        };

        img.addEventListener('mousedown', onMouseDown);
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
        const model = this.editor?.getModel();
        if (model) {
            model.dispose();
        }
        this.editor?.dispose();
        this.editor = null;
    }
}
