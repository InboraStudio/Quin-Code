/**
 * Settings store. Values = schema defaults overlaid with user overrides.
 * - UI updates are instant; disk writes are debounced (bug D1 write storms).
 * - Only overrides are persisted, so defaults can evolve.
 */
import { create } from 'zustand';
import { api } from '../lib/api';
import { defaultOf, migrateV1, normalizeOverrides, sanitize, SETTINGS, SETTINGS_BY_KEY } from '../settings/schema';

interface SettingsState {
    loaded: boolean;
    overrides: Record<string, unknown>;
    load(): Promise<void>;
    set(key: string, value: unknown): void;
    reset(key: string): void;
    resetCategory(keys: string[]): void;
    resetAll(): void;
    replaceAll(raw: Record<string, unknown>): void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function persist(overrides: Record<string, unknown>) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        api.settings.save(overrides).catch((err) => console.error('[settings] save failed', err));
    }, 350);
}

/** Flush pending writes (called before the window closes). */
export function flushSettings(): Promise<void> | void {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    return api.settings.save(useSettings.getState().overrides);
}

export const useSettings = create<SettingsState>((set, get) => ({
    loaded: false,
    overrides: {},
    async load() {
        let raw: Record<string, unknown> = {};
        try {
            raw = (await api.settings.load()) ?? {};
        } catch (err) {
            console.error('[settings] load failed', err);
        }
        const migrated = migrateV1(raw as Record<string, any>);
        const overrides = normalizeOverrides(migrated);
        set({ overrides, loaded: true });
        if (migrated !== raw) persist(overrides);
        api.settings.onChanged((value) => set({ overrides: normalizeOverrides(value) }));
    },
    set(key, value) {
        const def = SETTINGS_BY_KEY.get(key);
        if (!def) return;
        const clean = sanitize(def, value);
        if (clean === undefined) return;
        const overrides = { ...get().overrides };
        if (JSON.stringify(clean) === JSON.stringify(def.default)) delete overrides[key];
        else overrides[key] = clean;
        set({ overrides });
        persist(overrides);
    },
    reset(key) {
        const overrides = { ...get().overrides };
        delete overrides[key];
        set({ overrides });
        persist(overrides);
    },
    resetCategory(keys) {
        const overrides = { ...get().overrides };
        for (const k of keys) delete overrides[k];
        set({ overrides });
        persist(overrides);
    },
    resetAll() {
        // Keep onboarding + keybindings: "Reset settings" should not re-run first-run or wipe shortcuts (bug D21).
        const keep: Record<string, unknown> = {};
        for (const k of ['onboarding.completed', 'keybindings.preset', 'keybindings.custom']) {
            if (k in get().overrides) keep[k] = get().overrides[k];
        }
        set({ overrides: keep });
        persist(keep);
    },
    replaceAll(raw) {
        const overrides = normalizeOverrides(migrateV1(raw as Record<string, any>));
        set({ overrides });
        persist(overrides);
    },
}));

export function getSetting<T = unknown>(key: string): T {
    const o = useSettings.getState().overrides;
    return (key in o ? o[key] : defaultOf(key)) as T;
}

export function useSetting<T = unknown>(key: string): T {
    return useSettings((s) => (key in s.overrides ? s.overrides[key] : defaultOf(key))) as T;
}

export function setSetting(key: string, value: unknown) {
    useSettings.getState().set(key, value);
}

/** Full effective settings object (for the JSON view / export). */
export function effectiveSettings(): Record<string, unknown> {
    const o = useSettings.getState().overrides;
    const out: Record<string, unknown> = {};
    for (const s of SETTINGS) if (!s.hidden) out[s.key] = s.key in o ? o[s.key] : s.default;
    return out;
}
