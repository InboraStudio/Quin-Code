/**
 * Security boundary between the renderer and the file system / OS.
 *
 * The renderer can only touch paths inside "granted roots". Roots are granted
 * exclusively by trusted sources in the main process:
 *   - native open dialogs (user picked it)
 *   - CLI / protocol / file-association arguments
 *   - drag & drop (captured in the preload from real DragEvents, not callable by page script)
 *   - previously granted workspaces/files persisted in recents (restored at startup)
 *   - the app's own userData directory
 *
 * This closes the "malicious file name / README → XSS → write anywhere" chain (bugs A1, A2, A35).
 */
import { app, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

const roots = new Set<string>();

function normalize(p: string): string {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function grantRoot(p: string): void {
    if (!p || typeof p !== 'string' || !path.isAbsolute(p)) return;
    roots.add(normalize(p));
}

export function revokeRoot(p: string): void {
    roots.delete(normalize(p));
}

export function grantedRoots(): string[] {
    return [...roots];
}

export function isInsideRoot(target: string, root: string): boolean {
    const rel = path.relative(root, target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function isAllowed(p: unknown): p is string {
    if (typeof p !== 'string' || !p || p.includes('\0') || !path.isAbsolute(p)) return false;
    const target = normalize(p);
    for (const root of roots) {
        if (isInsideRoot(target, root)) return true;
    }
    return false;
}

export class AccessError extends Error {
    constructor(p: unknown) {
        super(`Access denied: ${typeof p === 'string' ? p : '(invalid path)'} is outside the open workspace`);
        this.name = 'AccessError';
    }
}

/** Throws unless `p` is an absolute path inside a granted root. Returns the resolved path. */
export function guard(p: unknown): string {
    if (!isAllowed(p)) throw new AccessError(p);
    return path.resolve(p);
}

/** Validates a single path segment typed by the user (new file/folder name, rename). */
export function validateName(name: unknown): string {
    if (typeof name !== 'string') throw new Error('Name must be a string');
    const trimmed = name.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') throw new Error('Name cannot be empty');
    if (/[\\/]/.test(trimmed) && !/^[^\\/]+([\\/][^\\/]+)*$/.test(trimmed)) throw new Error('Invalid name');
    if (trimmed.split(/[\\/]/).some((seg) => seg === '..' || seg === '.')) throw new Error('Name cannot contain "." or ".." segments');
    if (trimmed.includes('\0')) throw new Error('Name cannot contain null bytes');
    if (process.platform === 'win32' && /[<>:"|?*\x00-\x1f]/.test(trimmed)) throw new Error('Name contains characters not allowed on Windows');
    return trimmed;
}

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Opens only web/mail URLs externally (bug A1). Local files go through openPath after the guard. */
export async function openExternalSafe(url: unknown): Promise<boolean> {
    if (typeof url !== 'string') return false;
    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return false;
    }
    if (!SAFE_PROTOCOLS.has(parsed.protocol)) {
        console.warn(`[security] blocked openExternal for protocol ${parsed.protocol}`);
        return false;
    }
    await shell.openExternal(parsed.toString());
    return true;
}

export function initSecurityRoots(): void {
    const userData = path.join(app.getPath('userData'), 'QuinCode');
    fs.mkdirSync(userData, { recursive: true });
    grantRoot(userData);
}
