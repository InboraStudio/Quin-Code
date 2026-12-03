/**
 * Global Monaco setup: themes, language defaults, theme switching and the editor registry.
 */
import * as monaco from 'monaco-editor';
import { defineBuiltinThemes, monacoThemeId } from './themes';
import { convertVSCodeThemeToMonaco } from '../../utils/theme-converter';
import { api } from '../lib/api';
import { notify } from '../store/notifications';
import { isMac } from '../lib/platform';

let initialized = false;

export function initMonaco(): void {
    if (initialized) return;
    initialized = true;
    defineBuiltinThemes();

    // TS/JS: a project-like setup so cross-file imports between open models resolve.
    const ts = monaco.languages.typescript;
    for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
        defaults.setCompilerOptions({
            target: ts.ScriptTarget.ES2020,
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.NodeJs,
            allowJs: true,
            checkJs: false,
            jsx: ts.JsxEmit.ReactJSX,
            allowNonTsExtensions: true,
            esModuleInterop: true,
            strict: true,
            skipLibCheck: true,
            noEmit: true,
        });
        defaults.setEagerModelSync(true);
        // Unresolvable module imports are expected outside a real TS server; hide just those.
        defaults.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, diagnosticCodesToIgnore: [2307, 2792, 7016] });
    }
    monaco.languages.json.jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: true, trailingCommas: 'ignore' });
}

// ---------------- themes ----------------

let customThemeLoadedFrom: string | null = null;

export async function applyEditorTheme(codeTheme: string, mode: 'dark' | 'light', customPath?: string): Promise<void> {
    initMonaco();
    if (codeTheme === 'custom' && customPath) {
        try {
            if (customThemeLoadedFrom !== customPath) {
                const res = await api.fs.readText(customPath);
                if (!res.ok) throw new Error('Theme file is not readable text');
                const json = JSON.parse(res.content.replace(/^\s*\/\/.*$/gm, ''));
                monaco.editor.defineTheme('quincode-custom', convertVSCodeThemeToMonaco(json) as monaco.editor.IStandaloneThemeData);
                customThemeLoadedFrom = customPath;
            }
            monaco.editor.setTheme('quincode-custom');
            return;
        } catch (err: any) {
            notify.error('Could not load custom theme', err?.message);
        }
    }
    monaco.editor.setTheme(monacoThemeId(codeTheme, mode));
}

// ---------------- editor registry (one editor per group) ----------------

const editors = new Map<string, monaco.editor.IStandaloneCodeEditor>();

export function registerEditor(groupId: string, editor: monaco.editor.IStandaloneCodeEditor): () => void {
    editors.set(groupId, editor);
    return () => {
        if (editors.get(groupId) === editor) editors.delete(groupId);
    };
}

export function editorForGroup(groupId: string): monaco.editor.IStandaloneCodeEditor | undefined {
    return editors.get(groupId);
}

/** Run a Monaco action on the given group's editor (menus/palette for editor commands, bug D19). */
export function runEditorAction(groupId: string, actionId: string): boolean {
    const ed = editors.get(groupId);
    if (!ed || !ed.getModel()) return false;
    ed.focus();
    const action = ed.getAction(actionId);
    if (action) {
        void action.run();
        return true;
    }
    ed.trigger('quincode', actionId, null);
    return true;
}

// ---------------- binding conversion ----------------

const KEY_MAP: Record<string, monaco.KeyCode> = {
    backquote: monaco.KeyCode.Backquote, minus: monaco.KeyCode.Minus, equal: monaco.KeyCode.Equal,
    bracketleft: monaco.KeyCode.BracketLeft, bracketright: monaco.KeyCode.BracketRight, backslash: monaco.KeyCode.Backslash,
    semicolon: monaco.KeyCode.Semicolon, quote: monaco.KeyCode.Quote, comma: monaco.KeyCode.Comma, period: monaco.KeyCode.Period,
    slash: monaco.KeyCode.Slash, space: monaco.KeyCode.Space, tab: monaco.KeyCode.Tab, enter: monaco.KeyCode.Enter,
    escape: monaco.KeyCode.Escape, backspace: monaco.KeyCode.Backspace, delete: monaco.KeyCode.Delete,
    arrowup: monaco.KeyCode.UpArrow, arrowdown: monaco.KeyCode.DownArrow, arrowleft: monaco.KeyCode.LeftArrow, arrowright: monaco.KeyCode.RightArrow,
    home: monaco.KeyCode.Home, end: monaco.KeyCode.End, pageup: monaco.KeyCode.PageUp, pagedown: monaco.KeyCode.PageDown,
};

function partToMonaco(part: string): number | null {
    const keys = part.split('+');
    const key = keys.pop()!;
    let code: number | undefined;
    if (/^[a-z]$/.test(key)) code = (monaco.KeyCode as any)[`Key${key.toUpperCase()}`];
    else if (/^\d$/.test(key)) code = (monaco.KeyCode as any)[`Digit${key}`];
    else if (/^f\d{1,2}$/.test(key)) code = (monaco.KeyCode as any)[key.toUpperCase()];
    else code = KEY_MAP[key];
    if (code === undefined) return null;
    let mods = 0;
    for (const m of keys) {
        if (m === 'mod') mods |= monaco.KeyMod.CtrlCmd;
        else if (m === 'shift') mods |= monaco.KeyMod.Shift;
        else if (m === 'alt') mods |= monaco.KeyMod.Alt;
        else if (m === 'ctrl') mods |= isMac() ? monaco.KeyMod.WinCtrl : monaco.KeyMod.CtrlCmd;
        else if (m === 'meta') mods |= monaco.KeyMod.WinCtrl;
    }
    return mods | code;
}

export function bindingToMonaco(binding: string): number | null {
    const parts = binding.split(' ');
    const first = partToMonaco(parts[0]);
    if (first === null) return null;
    if (parts.length === 1) return first;
    const second = partToMonaco(parts[1]);
    return second === null ? null : monaco.KeyMod.chord(first, second);
}
