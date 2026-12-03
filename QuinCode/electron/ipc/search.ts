/**
 * Workspace search. Uses the Rust index (async napi task, off the main thread — bug A5)
 * and falls back to an async JavaScript implementation when the native module is missing (bug D10).
 */
import { ipcMain } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { native } from '../native';
import { guard } from '../security';

export interface SearchOptions {
    mode?: 'all' | 'files' | 'symbols' | 'content';
    caseSensitive?: boolean;
    wholeWord?: boolean;
    regex?: boolean;
    include?: string[];
    exclude?: string[];
    maxResults?: number;
}

export interface SearchResult {
    resultType: 'file' | 'symbol' | 'content';
    path: string;
    relativePath: string;
    name: string;
    score: number;
    line?: number;
    column?: number;
    preview?: string;
    kind?: string;
    matchStart?: number;
    matchEnd?: number;
}

const SKIP = new Set(['node_modules', '.git', 'target', 'dist', 'build', 'out', '.next', '__pycache__', 'venv', '.venv', 'Library', 'Temp', 'obj']);
const MAX_FILE = 2 * 1024 * 1024;

function globToRegex(glob: string): RegExp {
    let re = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === '*') {
            if (glob[i + 1] === '*') {
                re += '.*';
                i++;
                if (glob[i + 1] === '/') i++;
            } else re += '[^/]*';
        } else if (c === '?') re += '[^/]';
        else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`(^|/)${re}($|/)`, 'i');
}

async function* walk(root: string, dir = root): AsyncGenerator<string> {
    let entries: fs.Dirent[];
    try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const e of entries) {
        if (SKIP.has(e.name) || (e.name.startsWith('.') && e.name !== '.github' && e.name !== '.vscode')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) yield* walk(root, full);
        else if (e.isFile()) yield full;
    }
}

function fuzzyScore(text: string, pattern: string): number {
    const t = text.toLowerCase();
    const p = pattern.toLowerCase();
    let ti = 0;
    let score = 0;
    let streak = 0;
    for (const ch of p) {
        const idx = t.indexOf(ch, ti);
        if (idx < 0) return 0;
        streak = idx === ti ? streak + 1 : 0;
        score += 1 + streak * 2;
        ti = idx + 1;
    }
    return score / Math.max(1, t.length / 8);
}

async function jsSearch(root: string, query: string, opts: SearchOptions): Promise<SearchResult[]> {
    const max = opts.maxResults ?? 500;
    let mode = opts.mode ?? 'all';
    let q = query;
    if (mode === 'all' && q.startsWith('#')) {
        mode = 'content';
        q = q.slice(1);
    } else if (mode === 'all' && q.startsWith('@')) {
        return []; // symbols need the native index
    }
    if (!q.trim()) return [];
    const include = (opts.include ?? []).filter(Boolean).map(globToRegex);
    const exclude = (opts.exclude ?? []).filter(Boolean).map(globToRegex);
    let matcher: RegExp | null = null;
    if (mode === 'content' || mode === 'all') {
        let src = opts.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (opts.wholeWord) src = `\\b${src}\\b`;
        try {
            matcher = new RegExp(src, opts.caseSensitive ? 'g' : 'gi');
        } catch {
            matcher = null;
        }
    }
    const results: SearchResult[] = [];
    const fileResults: SearchResult[] = [];
    let visited = 0;
    for await (const file of walk(root)) {
        if (++visited > 50000 || results.length >= max) break;
        const rel = path.relative(root, file).split(path.sep).join('/');
        if (include.length && !include.some((r) => r.test(rel))) continue;
        if (exclude.some((r) => r.test(rel))) continue;
        if (mode === 'files' || mode === 'all') {
            const s = fuzzyScore(rel, q) + fuzzyScore(path.basename(file), q) * 2;
            if (s > 0) fileResults.push({ resultType: 'file', path: file, relativePath: rel, name: path.basename(file), score: s });
        }
        if (matcher && (mode === 'content' || mode === 'all')) {
            let stat: fs.Stats;
            try {
                stat = await fs.promises.stat(file);
            } catch {
                continue;
            }
            if (stat.size > MAX_FILE) continue;
            const buf = await fs.promises.readFile(file).catch(() => null);
            if (!buf || buf.subarray(0, 8000).includes(0)) continue;
            const lines = buf.toString('utf-8').split(/\r?\n/);
            let perFile = 0;
            for (let i = 0; i < lines.length && perFile < 50; i++) {
                matcher.lastIndex = 0;
                const m = matcher.exec(lines[i]);
                if (!m) continue;
                perFile++;
                const raw = lines[i];
                const lead = raw.length - raw.trimStart().length;
                const preview = raw.trim().slice(0, 240);
                results.push({
                    resultType: 'content',
                    path: file,
                    relativePath: rel,
                    name: path.basename(file),
                    score: 1,
                    line: i + 1,
                    column: m.index + 1,
                    preview,
                    matchStart: Math.max(0, m.index - lead),
                    matchEnd: Math.max(0, m.index - lead + m[0].length),
                });
                if (results.length >= max) break;
            }
        }
    }
    fileResults.sort((a, b) => b.score - a.score);
    return [...fileResults.slice(0, mode === 'files' ? max : 50), ...results].slice(0, max);
}

export function registerSearchIpc(): void {
    // Generation counter per sender so stale responses can be detected by the renderer too.
    ipcMain.handle('search:index', async (_e, workspace: string) => {
        const root = guard(workspace);
        if (native?.indexWorkspace) {
            try {
                const count = await native.indexWorkspace(root);
                return { native: true, files: count };
            } catch (err) {
                console.warn('[search] native index failed:', err);
            }
        }
        return { native: false, files: 0 };
    });

    ipcMain.handle('search:query', async (_e, workspace: string, query: string, options: SearchOptions = {}) => {
        const root = guard(workspace);
        if (typeof query !== 'string' || !query.trim()) return [];
        if (native?.searchWorkspace) {
            try {
                return (await native.searchWorkspace(root, query, options)) as SearchResult[];
            } catch (err) {
                console.warn('[search] native search failed, using JS fallback:', err);
            }
        }
        return jsSearch(root, query, options);
    });

    ipcMain.handle('search:dropIndex', (_e, workspace: string) => {
        try {
            native?.dropIndex?.(guard(workspace));
        } catch {
            /* ignore */
        }
    });
}
