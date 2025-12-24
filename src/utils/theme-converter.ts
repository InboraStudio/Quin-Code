// Convert VS Code theme to Monaco theme format
import * as monaco from 'monaco-editor';

export interface VSCodeTheme {
    name: string;
    type: 'dark' | 'light';
    colors: Record<string, string>;
    tokenColors: Array<{
        name?: string;
        scope: string | string[];
        settings: {
            foreground?: string;
            background?: string;
            fontStyle?: string;
        };
    }>;
    semanticTokenColors?: Record<string, any>;
}

/**
 * Normalize a hex color to 6-digit format (RRGGBB) without the # prefix
 * Handles both 3-digit (#RGB) and 6-digit (#RRGGBB) formats
 * Also handles 8-digit formats with alpha (#RRGGBBAA) by stripping alpha
 */
function normalizeHexColor(color: string): string {
    if (!color) return '';

    // Remove # prefix
    let hex = color.replace('#', '');

    // Handle 8-digit colors (with alpha) - strip alpha channel
    if (hex.length === 8) {
        hex = hex.substring(0, 6);
    }

    // Handle 3-digit shorthand (#RGB -> #RRGGBB)
    if (hex.length === 3) {
        hex = hex.split('').map(char => char + char).join('');
    }

    // Validate it's a proper 6-digit hex
    if (!/^[0-9A-Fa-f]{6}$/.test(hex)) {
        console.warn(`Invalid hex color: ${color}, returning as-is`);
        return hex;
    }

    return hex.toUpperCase();
}

export function convertVSCodeThemeToMonaco(vsCodeTheme: VSCodeTheme): monaco.editor.IStandaloneThemeData {
    const monacoTheme: monaco.editor.IStandaloneThemeData = {
        base: vsCodeTheme.type === 'dark' ? 'vs-dark' : 'vs',
        inherit: true,
        rules: [],
        colors: {}
    };

    // Convert token colors to Monaco rules
    vsCodeTheme.tokenColors.forEach(tokenColor => {
        const scopes = Array.isArray(tokenColor.scope) ? tokenColor.scope : [tokenColor.scope];

        scopes.forEach(scope => {
            if (!scope || !tokenColor.settings.foreground) return;

            const rule: monaco.editor.ITokenThemeRule = {
                token: scope,
                foreground: normalizeHexColor(tokenColor.settings.foreground),
            };

            if (tokenColor.settings.background) {
                rule.background = normalizeHexColor(tokenColor.settings.background);
            }

            if (tokenColor.settings.fontStyle) {
                rule.fontStyle = tokenColor.settings.fontStyle;
            }

            monacoTheme.rules.push(rule);
        });
    });

    // Map VS Code colors to Monaco colors
    const colorMapping: Record<string, string> = {
        'editor.background': 'editor.background',
        'editor.foreground': 'editor.foreground',
        'editor.lineHighlightBackground': 'editor.lineHighlightBackground',
        'editor.selectionBackground': 'editor.selectionBackground',
        'editorCursor.foreground': 'editorCursor.foreground',
        'editorLineNumber.foreground': 'editorLineNumber.foreground',
        'editorLineNumber.activeForeground': 'editorLineNumber.activeForeground',
        'editorIndentGuide.background': 'editorIndentGuide.background',
        'editorWhitespace.foreground': 'editorWhitespace.foreground',
        'editor.findMatchBackground': 'editor.findMatchBackground',
        'editor.findMatchHighlightBackground': 'editor.findMatchHighlightBackground',
        'editorBracketMatch.background': 'editorBracketMatch.background',
        'editorBracketMatch.border': 'editorBracketMatch.border',
        'editorWidget.background': 'editorWidget.background',
        'editorWidget.border': 'editorWidget.border',
        'editorSuggestWidget.background': 'editorSuggestWidget.background',
        'editorSuggestWidget.border': 'editorSuggestWidget.border',
        'editorSuggestWidget.selectedBackground': 'editorSuggestWidget.selectedBackground',
        'editorHoverWidget.background': 'editorHoverWidget.background',
        'editorHoverWidget.border': 'editorHoverWidget.border',
        'editorError.foreground': 'editorError.foreground',
        'editorWarning.foreground': 'editorWarning.foreground',
        'editorInfo.foreground': 'editorInfo.foreground',
        'scrollbarSlider.background': 'scrollbarSlider.background',
        'scrollbarSlider.hoverBackground': 'scrollbarSlider.hoverBackground',
        'scrollbarSlider.activeBackground': 'scrollbarSlider.activeBackground',
    };

    // Apply color mappings (keep # prefix for colors object)
    Object.entries(colorMapping).forEach(([vsCodeKey, monacoKey]) => {
        if (vsCodeTheme.colors[vsCodeKey]) {
            monacoTheme.colors[monacoKey] = vsCodeTheme.colors[vsCodeKey];
        }
    });

    return monacoTheme;
}

export async function loadThemeFromFile(themePath: string): Promise<VSCodeTheme | null> {
    try {
        const result = await window.electronAPI.readFile(themePath);
        if (!result.success || !result.content) {
            console.error('Failed to read theme file:', result.error);
            return null;
        }

        // Strip BOM if present
        let content = result.content;
        if (content.charCodeAt(0) === 0xFEFF) {
            content = content.slice(1);
        }

        // Remove any trailing commas before closing braces/brackets (common JSON error)
        content = content.replace(/,(\s*[}\]])/g, '$1');

        try {
            return JSON.parse(content) as VSCodeTheme;
        } catch (parseError: any) {
            console.error('JSON Parse Error:', parseError.message);
            console.error('Error at position:', parseError.message.match(/position (\d+)/)?.[1]);

            // Try to show context around error
            const match = parseError.message.match(/position (\d+)/);
            if (match) {
                const pos = parseInt(match[1]);
                const start = Math.max(0, pos - 50);
                const end = Math.min(content.length, pos + 50);
                console.error('Context:', content.substring(start, end));
            }
            return null;
        }
    } catch (error) {
        console.error('Failed to load theme:', error);
        return null;
    }
}
