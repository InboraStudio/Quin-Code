// Syntax themes for Monaco (ported from the v1 editor; colors unchanged).
import * as monaco from 'monaco-editor';

let defined = false;

export function defineBuiltinThemes(): void {
    if (defined) return;
    defined = true;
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

export const CODE_THEMES = [
    { id: 'quincode', label: 'QuinCode' },
    { id: 'tokyo-night', label: 'Tokyo Night' },
    { id: 'atom', label: 'Atom' },
    { id: 'dracula', label: 'Dracula' },
] as const;

export function monacoThemeId(codeTheme: string, mode: 'dark' | 'light'): string {
    const known = ['quincode', 'tokyo-night', 'atom', 'dracula'];
    const base = known.includes(codeTheme) ? codeTheme : 'quincode';
    return `${base}-${mode}`;
}
