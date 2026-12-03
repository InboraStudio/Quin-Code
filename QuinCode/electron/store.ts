/**
 * Persistent JSON stores in userData/QuinCode.
 *
 * - Writes are serialised per file and atomic (write tmp → rename), so concurrent
 *   saves can never interleave and corrupt the file (bugs A22, D1).
 * - A corrupt file is backed up instead of silently replaced by defaults.
 * - The renderer owns the settings *schema and defaults* (src/ui/settings/schema.ts);
 *   main stores the user's overrides verbatim and owns only window state (bug A23).
 */
import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

export const USER_DATA = path.join(app.getPath('userData'), 'QuinCode');

class JsonFile<T> {
    private queue: Promise<void> = Promise.resolve();
    private cache: T | null = null;

    constructor(private readonly file: string, private readonly fallback: () => T) {}

    read(): T {
        if (this.cache) return this.cache;
        try {
            const raw = fs.readFileSync(this.file, 'utf-8');
            this.cache = JSON.parse(raw) as T;
        } catch (err: any) {
            if (err?.code !== 'ENOENT') {
                const backup = `${this.file}.corrupt-${Date.now()}`;
                try {
                    fs.copyFileSync(this.file, backup);
                    console.error(`[store] ${path.basename(this.file)} was unreadable; backed up to ${backup}`);
                } catch {
                    /* ignore */
                }
            }
            this.cache = this.fallback();
        }
        return this.cache;
    }

    write(value: T): Promise<void> {
        this.cache = value;
        const data = JSON.stringify(value, null, 2);
        this.queue = this.queue
            .catch(() => undefined)
            .then(async () => {
                await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
                const tmp = `${this.file}.${process.pid}.tmp`;
                await fs.promises.writeFile(tmp, data, 'utf-8');
                await fs.promises.rename(tmp, this.file);
            });
        return this.queue;
    }

    /** Synchronous flush used on quit so the last change is never lost. */
    writeSync(value: T): void {
        this.cache = value;
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8');
        fs.renameSync(tmp, this.file);
    }
}

// ---------- settings (user overrides, renderer-defined schema) ----------

export type UserSettings = Record<string, unknown>;
export const settingsFile = new JsonFile<UserSettings>(path.join(USER_DATA, 'settings.json'), () => ({}));

// ---------- window state (owned by main) ----------

export interface WindowState {
    width: number;
    height: number;
    x?: number;
    y?: number;
    maximized: boolean;
}
export const windowStateFile = new JsonFile<WindowState>(path.join(USER_DATA, 'window-state.json'), () => ({
    width: 1400,
    height: 900,
    maximized: false,
}));

// ---------- recents & session ----------

export interface RecentEntry {
    path: string;
    kind: 'folder' | 'file';
    openedAt: number;
}

export interface SessionState {
    workspace: string | null;
    /** Opaque layout/tabs blob produced by the renderer. */
    layout?: unknown;
}

interface StateFile {
    recents: RecentEntry[];
    session: SessionState;
}

const MAX_RECENTS = 20;
export const stateFile = new JsonFile<StateFile>(path.join(USER_DATA, 'state.json'), () => ({
    recents: [],
    session: { workspace: null },
}));

export function addRecent(p: string, kind: RecentEntry['kind']): RecentEntry[] {
    const state = stateFile.read();
    const recents = [{ path: p, kind, openedAt: Date.now() }, ...state.recents.filter((r) => r.path !== p)].slice(0, MAX_RECENTS);
    void stateFile.write({ ...state, recents });
    return recents;
}

export function removeRecent(p: string): RecentEntry[] {
    const state = stateFile.read();
    const recents = state.recents.filter((r) => r.path !== p);
    void stateFile.write({ ...state, recents });
    return recents;
}

export function clearRecents(): RecentEntry[] {
    const state = stateFile.read();
    void stateFile.write({ ...state, recents: [] });
    return [];
}

export function migrateLegacySettings(): void {
    // v1 stored settings + window in one file and recents in recent-files.json.
    const legacyRecents = path.join(USER_DATA, 'recent-files.json');
    try {
        const settings = settingsFile.read() as any;
        if (settings && typeof settings === 'object' && settings.window) {
            const { window: win, ...rest } = settings;
            if (win && typeof win.width === 'number') {
                void windowStateFile.write({ width: win.width, height: win.height, maximized: !!win.maximized });
            }
            void settingsFile.write(rest);
        }
        if (fs.existsSync(legacyRecents)) {
            const list = JSON.parse(fs.readFileSync(legacyRecents, 'utf-8')) as Array<string | { filePath: string; workspacePath: string | null }>;
            const state = stateFile.read();
            if (state.recents.length === 0 && Array.isArray(list)) {
                const seen = new Set<string>();
                const recents: RecentEntry[] = [];
                for (const item of list) {
                    const filePath = typeof item === 'string' ? item : item.filePath;
                    const ws = typeof item === 'string' ? null : item.workspacePath;
                    for (const [p, kind] of [[ws, 'folder'], [filePath, 'file']] as const) {
                        if (p && !seen.has(p) && fs.existsSync(p)) {
                            seen.add(p);
                            recents.push({ path: p, kind, openedAt: Date.now() });
                        }
                    }
                }
                void stateFile.write({ ...state, recents: recents.slice(0, MAX_RECENTS) });
            }
            fs.renameSync(legacyRecents, `${legacyRecents}.migrated`);
        }
    } catch (err) {
        console.warn('[store] legacy migration skipped:', err);
    }
}
