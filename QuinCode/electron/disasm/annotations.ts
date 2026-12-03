/**
 * User annotations (renames and comments) for a binary, stored as a sidecar JSON file in the
 * app's data folder, keyed by the SHA-1 of the file contents (never written next to the binary).
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { DisasmAnnotations } from './types';

let baseDir: string | null = null;

export function setAnnotationsDir(dir: string) {
    baseDir = dir;
}

export function fileHash(bytes: Uint8Array): string {
    return crypto.createHash('sha1').update(bytes).digest('hex');
}

function fileFor(hash: string): string | null {
    if (!baseDir || !/^[0-9a-f]{40}$/.test(hash)) return null;
    return path.join(baseDir, `${hash}.json`);
}

export async function loadAnnotations(hash: string): Promise<DisasmAnnotations> {
    const f = fileFor(hash);
    const empty: DisasmAnnotations = { names: {}, comments: {} };
    if (!f) return empty;
    try {
        const j = JSON.parse(await fs.promises.readFile(f, 'utf8'));
        return { names: clean(j?.names), comments: clean(j?.comments) };
    } catch {
        return empty;
    }
}

function clean(o: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    if (!o || typeof o !== 'object') return out;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (/^\d+$/.test(k) && typeof v === 'string' && v.length <= 2000) out[k] = v;
    return out;
}

export async function saveAnnotations(hash: string, a: DisasmAnnotations, fileName?: string): Promise<boolean> {
    const f = fileFor(hash);
    if (!f) return false;
    await fs.promises.mkdir(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify({ file: fileName, updated: new Date().toISOString(), names: a.names, comments: a.comments }, null, 1));
    await fs.promises.rename(tmp, f);
    return true;
}

/** Identifier check for renames: C-like names, `::` and a few punctuation marks used by demangled names. */
export function validName(n: string): boolean {
    return n.length > 0 && n.length <= 256 && /^[A-Za-z_$?@.][\w$?@.:<>~,* -]*$/.test(n);
}
