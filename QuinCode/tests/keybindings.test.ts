import { describe, it, expect, beforeAll } from 'vitest';
import { setPlatform } from '../src/ui/lib/platform';
import { normalizeBinding, eventToKey, PRESETS } from '../src/ui/commands/keybindings';

const ev = (code: string, mods: Partial<KeyboardEvent> = {}) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

describe('keybindings', () => {
    beforeAll(() => setPlatform('win32'));
    it('normalizes modifier order and aliases', () => {
        expect(normalizeBinding('Shift+Mod+P')).toBe('mod+shift+p');
        expect(normalizeBinding('CmdOrCtrl+K  ctrl+s')).toBe('mod+k mod+s');
    });
    it('maps keyboard events to canonical keys', () => {
        expect(eventToKey(ev('KeyP', { ctrlKey: true, shiftKey: true }))).toBe('mod+shift+p');
        expect(eventToKey(ev('Backquote', { ctrlKey: true }))).toBe('mod+backquote');
        expect(eventToKey(ev('ShiftLeft', { shiftKey: true }))).toBeNull();
        expect(eventToKey(ev('F2'))).toBe('f2');
    });
    it('uses Cmd as mod on macOS', () => {
        setPlatform('darwin');
        expect(eventToKey(ev('KeyS', { metaKey: true }))).toBe('mod+s');
        expect(eventToKey(ev('Tab', { ctrlKey: true }))).toBe('ctrl+tab');
        setPlatform('win32');
    });
    it('presets have no duplicate bindings', () => {
        for (const [name, preset] of Object.entries(PRESETS)) {
            const seen = new Map<string, string>();
            for (const [id, b] of Object.entries(preset)) {
                const n = normalizeBinding(b);
                expect(seen.get(n), `${name}: ${id} vs ${seen.get(n)}`).toBeUndefined();
                seen.set(n, id);
            }
        }
    });
});
