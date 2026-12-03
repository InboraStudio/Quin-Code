/**
 * Loads the Rust napi module (search, directory walking, system stats).
 * The file is always copied to `quincode_native.node` by scripts/copy-native.cjs,
 * whatever the platform's library extension (.dll / .dylib / .so).
 * Every caller must handle `native === null` (JS fallbacks exist for all features).
 */
import { app } from 'electron';
import * as path from 'path';

export interface NativeModule {
    getSystemStats?: () => { totalMemory: number | bigint; usedMemory: number | bigint; freeMemory: number | bigint; cpuUsage: number };
    searchWorkspace?: (workspace: string, query: string, options?: unknown) => Promise<unknown[]>;
    indexWorkspace?: (workspace: string) => Promise<number>;
    updateIndexedFile?: (workspace: string, filePath: string) => void;
    removeIndexedFile?: (workspace: string, filePath: string) => void;
    dropIndex?: (workspace: string) => void;
}

function load(): NativeModule | null {
    const candidates = app.isPackaged
        ? [path.join(process.resourcesPath, 'native', 'quincode_native.node')]
        : [
            path.join(__dirname, '..', 'native', 'target', 'release', 'quincode_native.node'),
            path.join(__dirname, '..', 'native', 'target', 'debug', 'quincode_native.node'),
        ];
    for (const candidate of candidates) {
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const mod = require(candidate) as NativeModule;
            console.log(`[native] loaded ${candidate}`);
            return mod;
        } catch {
            /* try next */
        }
    }
    console.warn('[native] Rust module not available, using JavaScript fallbacks');
    return null;
}

export const native: NativeModule | null = load();
