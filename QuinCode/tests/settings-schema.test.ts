import { describe, it, expect } from 'vitest';
import { SETTINGS, SETTINGS_BY_KEY, sanitize, normalizeOverrides, migrateV1, defaultOf } from '../src/ui/settings/schema';

describe('settings schema', () => {
    it('has unique keys and valid enum defaults', () => {
        expect(new Set(SETTINGS.map((s) => s.key)).size).toBe(SETTINGS.length);
        for (const s of SETTINGS) {
            if (s.type === 'enum' && s.key !== 'terminal.defaultShell') expect(s.options?.some((o) => o.value === s.default), s.key).toBe(true);
            if (s.type === 'number') {
                if (s.min !== undefined) expect(s.default as number, s.key).toBeGreaterThanOrEqual(s.min);
                if (s.max !== undefined) expect(s.default as number, s.key).toBeLessThanOrEqual(s.max);
            }
        }
    });
    it('sanitize clamps numbers and rejects wrong types', () => {
        const fs = SETTINGS_BY_KEY.get('editor.fontSize')!;
        expect(sanitize(fs, 999)).toBe(fs.max);
        expect(sanitize(fs, '16')).toBe(16);
        expect(sanitize(fs, 'abc')).toBeUndefined();
        expect(sanitize(SETTINGS_BY_KEY.get('editor.minimap')!, 'yes')).toBeUndefined();
        expect(sanitize(SETTINGS_BY_KEY.get('workbench.colorTheme')!, 'purple')).toBeUndefined();
    });
    it('normalizeOverrides drops unknown keys and defaults', () => {
        const out = normalizeOverrides({ 'editor.fontSize': defaultOf('editor.fontSize'), 'editor.minimap': false, 'nope.key': 1 });
        expect(out).toEqual({ 'editor.minimap': false });
    });
    it('migrateV1 converts the nested format', () => {
        const out = migrateV1({ editor: { fontSize: 18 } } as any);
        expect(normalizeOverrides(out)['editor.fontSize']).toBe(18);
        // already flat → untouched
        const flat = { 'editor.fontSize': 12 };
        expect(migrateV1(flat as any)).toEqual(flat);
    });
});
