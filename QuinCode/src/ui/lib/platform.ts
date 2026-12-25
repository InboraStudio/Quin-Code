import type { Platform } from './api';

let platform: Platform = /Mac|iPhone|iPad/.test(typeof navigator !== 'undefined' ? navigator.platform : '')
    ? 'darwin'
    : /Win/.test(typeof navigator !== 'undefined' ? navigator.platform : '')
      ? 'win32'
      : 'linux';

export function setPlatform(p: Platform) {
    platform = p;
}

export function getPlatform(): Platform {
    return platform;
}

export const isMac = () => platform === 'darwin';
export const isLinux = () => platform === 'linux';
export const isWindows = () => platform === 'win32';

/**
 * Keybinding strings use a canonical form: "mod+shift+p", "mod+k mod+o" (chord), "ctrl+tab".
 * `mod` = Cmd on macOS, Ctrl elsewhere.
 */
export function formatKeybinding(binding: string): string[] {
    return binding.split(' ').map((part) =>
        part
            .split('+')
            .map((k) => {
                const key = k.toLowerCase();
                if (isMac()) {
                    return ({ mod: '⌘', cmd: '⌘', meta: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧' } as Record<string, string>)[key] ?? prettyKey(key);
                }
                const metaLabel = isLinux() ? 'Super' : 'Win';
                return ({ mod: 'Ctrl', cmd: metaLabel, meta: metaLabel, ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' } as Record<string, string>)[key] ?? prettyKey(key);
            })
            .join(isMac() ? '' : '+'),
    );
}

function prettyKey(k: string): string {
    const map: Record<string, string> = {
        escape: 'Esc', enter: '↵', backspace: '⌫', delete: 'Del', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→',
        space: 'Space', tab: 'Tab', backquote: '`', comma: ',', period: '.', slash: '/', backslash: '\\', equal: '=', minus: '-',
        bracketleft: '[', bracketright: ']', semicolon: ';', quote: "'", pageup: 'PgUp', pagedown: 'PgDn', home: 'Home', end: 'End',
    };
    return map[k] ?? (k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1));
}
