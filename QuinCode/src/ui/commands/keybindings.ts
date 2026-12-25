/**
 * Keybinding presets and the global key dispatcher.
 *
 * Canonical binding syntax: "mod+shift+p", chords "mod+k mod+o". `mod` = Cmd on macOS, Ctrl elsewhere.
 *
 * Dispatch rules (fix bugs D3, D4, D15, D18):
 * - Listener runs in the capture phase on window, so app shortcuts work inside Monaco and the terminal.
 * - Only keys bound to app commands are intercepted; Ctrl+C/V/Z/A/F etc. are left to Monaco/inputs.
 * - Chords are not intercepted inside Monaco (Monaco owns Ctrl+K chords); our chord commands are
 *   registered into each Monaco editor instead (see monaco/MonacoEditor).
 * - Non-global commands are ignored while typing in plain inputs.
 * - The shortcut recorder suspends dispatch.
 */
import { create } from 'zustand';
import { getSetting, useSettings } from '../store/settings';
import { isMac } from '../lib/platform';
import { executeCommand, getCommand, isEnabled } from './registry';

export type Preset = 'default' | 'vscode';

const COMMON: Record<string, string> = {
    'workbench.commandPalette': 'mod+shift+p',
    'workbench.quickOpen': 'mod+p',
    'workbench.openSettings': 'mod+comma',
    'workbench.openKeybindings': 'mod+k mod+s',
    'workbench.toggleSidebar': 'mod+b',
    'workbench.toggleTerminal': 'ctrl+backquote',
    'workbench.togglePanel': 'mod+j',
    'workbench.showExplorer': 'mod+shift+e',
    'workbench.findInFiles': 'mod+shift+f',
    'workbench.zoomIn': 'mod+equal',
    'workbench.zoomOut': 'mod+minus',
    'workbench.zoomReset': 'mod+0',
    'workbench.zenMode': 'mod+k z',
    'file.new': 'mod+n',
    'file.open': 'mod+o',
    'file.openFolder': 'mod+k mod+o',
    'file.save': 'mod+s',
    'file.saveAs': 'mod+shift+s',
    'file.saveAll': 'mod+alt+s',
    'file.revealInExplorer': 'mod+k r',
    'editor.closeTab': 'mod+w',
    'editor.closeAll': 'mod+k mod+w',
    'editor.reopenClosed': 'mod+shift+t',
    'editor.nextTab': 'ctrl+tab',
    'editor.prevTab': 'ctrl+shift+tab',
    'editor.split': 'mod+backslash',
    'editor.goToLine': 'ctrl+g',
    'editor.goToSymbol': 'mod+shift+o',
    'workbench.showAllSymbols': 'mod+t',
    'editor.togglePreview': 'mod+shift+v',
    'editor.tab1': 'mod+1',
    'editor.tab2': 'mod+2',
    'editor.tab3': 'mod+3',
    'editor.tab4': 'mod+4',
    'editor.tab5': 'mod+5',
    'editor.tab6': 'mod+6',
    'editor.tab7': 'mod+7',
    'editor.tab8': 'mod+8',
    'editor.tab9': 'mod+9',
    'terminal.new': 'ctrl+shift+backquote',
    'window.new': 'mod+shift+n',
};

/** Editor commands executed by Monaco. Only listed where the preset differs from Monaco defaults. */
const EDITOR_DEFAULT: Record<string, string> = {
    'editor.action.formatDocument': 'shift+alt+f',
    'editor.action.copyLinesDownAction': 'mod+shift+d',
    'editor.action.deleteLines': 'mod+shift+k',
};
const EDITOR_VSCODE: Record<string, string> = {
    'editor.action.formatDocument': 'shift+alt+f',
    'editor.action.copyLinesDownAction': 'shift+alt+arrowdown',
    'editor.action.deleteLines': 'mod+shift+k',
};

export const PRESETS: Record<Preset, Record<string, string>> = {
    default: { ...COMMON, ...EDITOR_DEFAULT },
    vscode: { ...COMMON, 'editor.goToLine': 'ctrl+g', ...EDITOR_VSCODE },
};

/** Effective bindings = preset + user overrides ("" = unbound). */
export function effectiveBindings(): Record<string, string> {
    const preset = (getSetting<string>('keybindings.preset') as Preset) || 'default';
    const custom = getSetting<Record<string, string>>('keybindings.custom') || {};
    const out = { ...PRESETS[preset] ?? PRESETS.default };
    for (const [id, b] of Object.entries(custom)) {
        if (b) out[id] = b;
        else delete out[id];
    }
    return out;
}

export function bindingFor(commandId: string): string | undefined {
    return effectiveBindings()[commandId];
}

export function useBinding(commandId: string): string | undefined {
    useSettings((s) => s.overrides['keybindings.custom']);
    useSettings((s) => s.overrides['keybindings.preset']);
    return bindingFor(commandId);
}

/** Commands with the same binding (for the conflict warning in the shortcuts editor). */
export function conflictsFor(binding: string, exceptId?: string): string[] {
    return Object.entries(effectiveBindings())
        .filter(([id, b]) => b === binding && id !== exceptId)
        .map(([id]) => id);
}

// ---------------- event → canonical string ----------------

const CODE_NAMES: Record<string, string> = {
    Backquote: 'backquote', Minus: 'minus', Equal: 'equal', BracketLeft: 'bracketleft', BracketRight: 'bracketright',
    Backslash: 'backslash', Semicolon: 'semicolon', Quote: 'quote', Comma: 'comma', Period: 'period', Slash: 'slash',
    Space: 'space', Tab: 'tab', Enter: 'enter', Escape: 'escape', Backspace: 'backspace', Delete: 'delete',
    ArrowUp: 'arrowup', ArrowDown: 'arrowdown', ArrowLeft: 'arrowleft', ArrowRight: 'arrowright',
    Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Insert: 'insert', NumpadAdd: 'equal', NumpadSubtract: 'minus',
};

export function eventToKey(e: KeyboardEvent): string | null {
    let key: string;
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase();
    else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
    else if (/^F\d{1,2}$/.test(e.code)) key = e.code.toLowerCase();
    else if (CODE_NAMES[e.code]) key = CODE_NAMES[e.code];
    else return null; // modifier-only or unknown
    const parts: string[] = [];
    const modPressed = isMac() ? e.metaKey : e.ctrlKey;
    if (modPressed) parts.push('mod');
    if (isMac() ? e.ctrlKey : e.metaKey) parts.push(isMac() ? 'ctrl' : 'meta');
    if (e.altKey) parts.push('alt');
    if (e.shiftKey) parts.push('shift');
    parts.push(key);
    return parts.join('+');
}

/** Normalise a binding (modifier order) so comparisons are stable. */
export function normalizeBinding(binding: string): string {
    const order = ['mod', 'ctrl', 'meta', 'alt', 'shift'];
    return binding
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .map((part) => {
            const keys = part.split('+');
            const key = keys.pop()!;
            const mods = keys.map((k) => (k === 'cmd' || k === 'cmdorctrl' ? 'mod' : !isMac() && k === 'ctrl' ? 'mod' : k));
            return [...order.filter((m) => mods.includes(m)), key].join('+');
        })
        .join(' ');
}

// ---------------- dispatcher ----------------

export const useKeybindingState = create<{ chordPrefix: string | null; suspended: boolean }>(() => ({ chordPrefix: null, suspended: false }));

export function suspendKeybindings(suspended: boolean) {
    useKeybindingState.setState({ suspended, chordPrefix: null });
}

function isPlainInput(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.closest('.monaco-editor, .xterm')) return false;
    return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

function inMonaco(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && !!target.closest('.monaco-editor');
}

let chordTimer: ReturnType<typeof setTimeout> | null = null;
/** Last key pressed inside Monaco: Monaco runs its own chords, so the 2nd key must not be stolen. */
let monacoLast: { key: string; at: number } | null = null;
const MONACO_CHORD_PREFIXES = new Set(['mod+k']);

export function installKeybindingDispatcher(): () => void {
    const handler = (e: KeyboardEvent) => {
        const st = useKeybindingState.getState();
        if (st.suspended || e.isComposing) return;
        const key = eventToKey(e);
        if (!key) return;
        const bindings = effectiveBindings();
        const normalized = new Map<string, string>();
        for (const [id, b] of Object.entries(bindings)) normalized.set(normalizeBinding(b), id);

        if (inMonaco(e.target)) {
            const prev = monacoLast;
            monacoLast = { key, at: e.timeStamp };
            const prefixKeys = new Set([...MONACO_CHORD_PREFIXES, ...[...normalized.keys()].filter((b) => b.includes(' ')).map((b) => b.split(' ')[0])]);
            if (prev && e.timeStamp - prev.at < 2500 && prefixKeys.has(prev.key)) {
                monacoLast = null;
                return; // second half of a chord: Monaco (and our registered chord rules) handle it
            }
        }
        const full = st.chordPrefix ? `${st.chordPrefix} ${key}` : key;
        if (st.chordPrefix) {
            useKeybindingState.setState({ chordPrefix: null });
            if (chordTimer) clearTimeout(chordTimer);
        }
        const inTerminal = e.target instanceof HTMLElement && !!e.target.closest('.xterm');
        if (inTerminal && (key === 'mod+shift+c' || key === 'mod+shift+v')) return;
        const id = normalized.get(full);
        if (id && !id.startsWith('editor.action.')) {
            const cmd = getCommand(id);
            if (cmd && isEnabled(cmd) && (cmd.global || !isPlainInput(e.target))) {
                e.preventDefault();
                e.stopPropagation();
                void executeCommand(id);
                return;
            }
        }
        if (st.chordPrefix) return;
        // Chord start? (not inside Monaco — it handles chords itself)
        if (!inMonaco(e.target) && !isPlainInput(e.target) && [...normalized.keys()].some((b) => b.startsWith(key + ' '))) {
            e.preventDefault();
            e.stopPropagation();
            useKeybindingState.setState({ chordPrefix: key });
            chordTimer = setTimeout(() => useKeybindingState.setState({ chordPrefix: null }), 2500);
        }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
}
