/**
 * Command-line, file-association and quincode:// protocol parsing.
 * Pure functions (no Electron imports) so they are unit-testable.
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

export interface LaunchRequest {
    newWindow: boolean;
    folder?: string;
    file?: string;
    line?: number;
    column?: number;
    /** True when it came from a quincode:// URL (needs user confirmation). */
    fromProtocol?: boolean;
}

const PROTOCOL = 'quincode://';

function stripQuotes(v: string): string {
    return v.replace(/^"(.*)"$/, '$1');
}

/** `file.ts:12:4` → { path, line, column } when the plain path doesn't exist. */
function splitLineSuffix(p: string, cwd: string): { p: string; line?: number; column?: number } {
    const m = /^(.*?):(\d+)(?::(\d+))?$/.exec(p);
    if (m && !fs.existsSync(path.resolve(cwd, p)) && fs.existsSync(path.resolve(cwd, m[1]))) {
        return { p: m[1], line: Number(m[2]), column: m[3] ? Number(m[3]) : undefined };
    }
    return { p };
}

function classify(req: LaunchRequest, rawPath: string, cwd: string): void {
    const unquoted = stripQuotes(rawPath);
    let candidate = unquoted;
    if (/^file:\/\//i.test(unquoted)) {
        try {
            candidate = fileURLToPath(unquoted);
        } catch {
            /* leave as-is */
        }
    }
    const { p, line, column } = splitLineSuffix(candidate, cwd);
    const abs = path.resolve(cwd, p);
    let isDir = false;
    try {
        isDir = fs.statSync(abs).isDirectory();
    } catch {
        // Nonexistent path: treat as a new file to create on save (like `code newfile.ts`).
    }
    if (isDir) {
        req.folder = abs;
    } else {
        req.file = abs;
        req.line = line;
        req.column = column;
    }
}

/**
 * @param argv          full process argv (or second-instance commandLine)
 * @param cwd           working directory the command was launched from (bug A13)
 * @param isDefaultApp  true when running as `electron .` (argv[1] is the app path)
 */
export function parseArgv(argv: string[], cwd: string, isDefaultApp: boolean): LaunchRequest {
    const req: LaunchRequest = { newWindow: false };
    const start = isDefaultApp ? 2 : 1;
    for (let i = start; i < argv.length; i++) {
        const arg = argv[i];
        if (!arg) continue;
        if (arg === '--new-window' || arg === '-n') req.newWindow = true;
        else if (arg.startsWith('--folder=')) classify(req, arg.slice('--folder='.length), cwd);
        else if (arg.startsWith('--file=')) classify(req, arg.slice('--file='.length), cwd);
        else if (arg.startsWith('--protocol-url=')) Object.assign(req, parseProtocolUrl(stripQuotes(arg.slice('--protocol-url='.length))), { newWindow: req.newWindow });
        else if (arg.toLowerCase().startsWith(PROTOCOL)) Object.assign(req, parseProtocolUrl(arg), { newWindow: req.newWindow });
        else if (arg.startsWith('-')) continue; // Chromium / Electron switches
        else classify(req, arg, cwd);
    }
    return req;
}

/**
 * quincode://open?path=C:/proj&line=10
 * quincode://file?path=...   quincode://folder?path=...   quincode://open/?path=...
 */
export function parseProtocolUrl(url: string): LaunchRequest {
    const req: LaunchRequest = { newWindow: false, fromProtocol: true };
    try {
        const rest = url.replace(/^quincode:\/\//i, '');
        const parsed = new URL(`http://x/${rest}`);
        const action = parsed.pathname.replace(/^\/+|\/+$/g, '').toLowerCase() || 'open';
        const target = parsed.searchParams.get('path');
        if (!target || !path.isAbsolute(target)) return req;
        const line = Number(parsed.searchParams.get('line')) || undefined;
        const column = Number(parsed.searchParams.get('column')) || undefined;
        if (action === 'folder') {
            req.folder = path.resolve(target);
        } else if (action === 'file' || action === 'open') {
            let isDir = false;
            try {
                isDir = fs.statSync(target).isDirectory();
            } catch {
                /* missing */
            }
            if (isDir) req.folder = path.resolve(target);
            else Object.assign(req, { file: path.resolve(target), line, column });
        }
    } catch {
        /* malformed URL → empty request */
    }
    return req;
}

export function hasTarget(req: LaunchRequest): boolean {
    return !!(req.folder || req.file);
}
