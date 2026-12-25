/**
 * File-system IPC. Every path argument goes through `guard()` (bug A2).
 */
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import chokidar, { FSWatcher } from 'chokidar';
import * as fs from 'fs';
import * as path from 'path';
import { guard, grantRoot, isAllowed, validateName, isInsideRoot } from '../security';
import { addRecent } from '../store';
import { contextFor, onWindowDisposed, WindowContext } from '../windows';
import { native } from '../native';

export interface DirEntry {
    name: string;
    path: string;
    isDirectory: boolean;
    isSymlink: boolean;
}

/** Folders never shown in the explorer or watched. Users can add more via files.exclude. */
export const ALWAYS_HIDDEN = new Set(['.git', '.DS_Store', 'Thumbs.db', 'desktop.ini']);
const WATCH_IGNORED = new Set(['.git', 'node_modules', 'target', 'dist', 'build', 'out', '.next', '__pycache__', '.venv', 'venv', 'Library', 'Temp', 'obj']);

const TEXT_LIMIT = 50 * 1024 * 1024; // hard cap for text reads
const BINARY_LIMIT = 512 * 1024 * 1024; // hard cap for binary reads

function sortEntries(a: DirEntry, b: DirEntry): number {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}

/** Lazily lists one directory level; unreadable entries are skipped, not fatal (bug A19). */
async function readDir(dir: string): Promise<DirEntry[]> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    const out: DirEntry[] = [];
    for (const e of entries) {
        if (ALWAYS_HIDDEN.has(e.name)) continue;
        const full = path.join(dir, e.name);
        let isDirectory = e.isDirectory();
        const isSymlink = e.isSymbolicLink();
        if (isSymlink) {
            try {
                isDirectory = (await fs.promises.stat(full)).isDirectory();
            } catch {
                continue; // broken link
            }
        }
        out.push({ name: e.name, path: full, isDirectory, isSymlink });
    }
    return out.sort(sortEntries);
}

function detectEol(text: string): 'LF' | 'CRLF' {
    const crlf = text.indexOf('\r\n');
    const lf = text.indexOf('\n');
    return crlf !== -1 && crlf <= lf ? 'CRLF' : 'LF';
}

function looksBinary(buf: Buffer): boolean {
    const n = Math.min(buf.length, 8000);
    for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
    return false;
}

/** The first `bytes` bytes of a file, without reading the rest. */
async function readHead(filePath: string, bytes: number): Promise<Buffer> {
    const fh = await fs.promises.open(filePath, 'r');
    try {
        const buf = Buffer.alloc(bytes);
        const { bytesRead } = await fh.read(buf, 0, bytes, 0);
        return buf.subarray(0, bytesRead);
    } finally {
        await fh.close();
    }
}

async function readText(filePath: string, opts?: { force?: boolean; limit?: number }) {
    const stat = await fs.promises.stat(filePath);
    if (stat.isDirectory()) throw new Error('Is a directory');
    const limit = Math.min(opts?.limit ?? TEXT_LIMIT, TEXT_LIMIT);
    if (stat.size > limit && !opts?.force) {
        // A big binary (driver, game pack…) should open in the hex viewer, not ask "open anyway?".
        const head = await readHead(filePath, 8000);
        return { ok: false as const, reason: looksBinary(head) ? ('binary' as const) : ('too-large' as const), size: stat.size };
    }
    let buf = await fs.promises.readFile(filePath);
    if (!opts?.force && looksBinary(buf)) return { ok: false as const, reason: 'binary' as const, size: stat.size };
    let bom = false;
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
        bom = true;
        buf = buf.subarray(3);
    }
    const content = buf.toString('utf-8');
    return { ok: true as const, content, size: stat.size, mtime: stat.mtimeMs, eol: detectEol(content), bom };
}

async function uniqueDestination(dest: string): Promise<string> {
    if (!fs.existsSync(dest)) return dest;
    const dir = path.dirname(dest);
    const ext = path.extname(dest);
    const base = path.basename(dest, ext);
    for (let i = 1; i < 1000; i++) {
        const candidate = path.join(dir, `${base} copy${i > 1 ? ` ${i}` : ''}${ext}`);
        if (!fs.existsSync(candidate)) return candidate;
    }
    throw new Error('Could not find a free name');
}

async function moveAcrossDevices(src: string, dest: string): Promise<void> {
    try {
        await fs.promises.rename(src, dest);
    } catch (err: any) {
        if (err?.code !== 'EXDEV') throw err;
        await fs.promises.cp(src, dest, { recursive: true, errorOnExist: true, force: false });
        await fs.promises.rm(src, { recursive: true, force: true });
    }
}

// ---------------- watcher (chokidar; works on Win/macOS/Linux — bugs A15, A16) ----------------

interface FsChange {
    type: 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir';
    path: string;
}

function startWatcher(ctx: WindowContext, root: string): FSWatcher {
    const pending: FsChange[] = [];
    let timer: NodeJS.Timeout | null = null;
    const flush = () => {
        timer = null;
        if (ctx.win.isDestroyed() || pending.length === 0) return;
        const changes = pending.splice(0);
        ctx.win.webContents.send('fs:changed', { root, changes });
    };
    const watcher = chokidar.watch(root, {
        ignoreInitial: true,
        persistent: true,
        followSymlinks: false,
        ignored: (p: string) => {
            const rel = path.relative(root, p);
            if (!rel) return false;
            return rel.split(/[\\/]/).some((seg) => WATCH_IGNORED.has(seg));
        },
    });
    watcher.on('all', (type, p) => {
        if (!['add', 'addDir', 'change', 'unlink', 'unlinkDir'].includes(type)) return;
        pending.push({ type: type as FsChange['type'], path: p });
        try {
            if (type === 'add' || type === 'change') native?.updateIndexedFile?.(root, p);
            else if (type === 'unlink' || type === 'unlinkDir') native?.removeIndexedFile?.(root, p);
        } catch {
            /* index is best-effort */
        }
        if (!timer) timer = setTimeout(flush, 120);
    });
    watcher.on('error', (err) => console.warn('[watcher]', err));
    return watcher;
}

// ---------------- handlers ----------------

export function registerFsIpc(): void {
    const watchers = new Map<number, FSWatcher>();

    const openWorkspace = (sender: Electron.WebContents, root: string) => {
        const ctx = contextFor(sender);
        if (!ctx) throw new Error('No window');
        const resolved = guard(root);
        if (!fs.statSync(resolved).isDirectory()) throw new Error('Not a folder');
        void watchers.get(sender.id)?.close();
        ctx.workspace = resolved;
        const watcher = startWatcher(ctx, resolved);
        watchers.set(sender.id, watcher);
        if (!ctx.disposers.includes(closeWatcherFor(sender.id))) onWindowDisposed(ctx, closeWatcherFor(sender.id));
        addRecent(resolved, 'folder');
        ctx.win.setRepresentedFilename?.(resolved);
        ctx.win.setTitle(`${path.basename(resolved)} — QuinCode`);
        return { path: resolved, name: path.basename(resolved) };
    };

    const closers = new Map<number, () => void>();
    function closeWatcherFor(id: number) {
        let fn = closers.get(id);
        if (!fn) {
            fn = () => {
                void watchers.get(id)?.close();
                watchers.delete(id);
                closers.delete(id);
            };
            closers.set(id, fn);
        }
        return fn;
    }

    // --- dialogs (trusted grant sources) ---
    ipcMain.handle('dialog:openFolder', async (event) => {
        const win = BrowserWindow.fromWebContents(event.sender)!;
        const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
        if (r.canceled || !r.filePaths[0]) return null;
        grantRoot(r.filePaths[0]);
        return r.filePaths[0];
    });

    ipcMain.handle('dialog:openFiles', async (event, opts?: { filters?: Electron.FileFilter[]; title?: string; multi?: boolean }) => {
        const win = BrowserWindow.fromWebContents(event.sender)!;
        const r = await dialog.showOpenDialog(win, {
            title: opts?.title,
            filters: opts?.filters,
            properties: opts?.multi === false ? ['openFile'] : ['openFile', 'multiSelections'],
        });
        if (r.canceled) return [];
        for (const p of r.filePaths) {
            grantRoot(p);
            if (opts?.multi !== false) addRecent(p, 'file');
        }
        return r.filePaths;
    });

    ipcMain.handle('dialog:saveAs', async (event, opts: { defaultPath?: string; filters?: Electron.FileFilter[] }) => {
        const win = BrowserWindow.fromWebContents(event.sender)!;
        const ctx = contextFor(event.sender);
        const defaultPath = opts?.defaultPath && path.isAbsolute(opts.defaultPath)
            ? opts.defaultPath
            : path.join(ctx?.workspace ?? require('os').homedir(), opts?.defaultPath || 'untitled.txt');
        const r = await dialog.showSaveDialog(win, { defaultPath, filters: opts?.filters });
        if (r.canceled || !r.filePath) return null;
        grantRoot(r.filePath);
        return r.filePath;
    });

    // --- workspace ---
    ipcMain.handle('workspace:open', (event, root: string) => openWorkspace(event.sender, root));
    ipcMain.handle('workspace:close', (event) => {
        const ctx = contextFor(event.sender);
        closeWatcherFor(event.sender.id)();
        if (ctx) {
            ctx.workspace = null;
            ctx.win.setTitle('QuinCode');
        }
    });

    // --- reading ---
    ipcMain.handle('fs:readDir', (_e, dir: string) => readDir(guard(dir)));
    ipcMain.handle('fs:stat', async (_e, p: string) => {
        try {
            const s = await fs.promises.stat(guard(p));
            return { exists: true, isDirectory: s.isDirectory(), size: s.size, mtime: s.mtimeMs };
        } catch (err: any) {
            if (err?.name === 'AccessError') throw err;
            return { exists: false, isDirectory: false, size: 0, mtime: 0 };
        }
    });
    ipcMain.handle('fs:readText', (_e, p: string, opts?: { force?: boolean; limit?: number }) => readText(guard(p), opts));
    ipcMain.handle('fs:readBinary', async (_e, p: string, opts?: { limit?: number; head?: boolean }) => {
        const file = guard(p);
        const stat = await fs.promises.stat(file);
        const limit = Math.min(opts?.limit ?? BINARY_LIMIT, BINARY_LIMIT);
        // head: return the first `limit` bytes of a bigger file instead of refusing it.
        if (stat.size > limit && !opts?.head) throw new Error(`File is too large (${Math.round(stat.size / 1048576)} MB)`);
        const buf = stat.size > limit ? await readHead(file, limit) : await fs.promises.readFile(file);
        // Structured clone transfers typed arrays efficiently (bug C16).
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    });

    // --- writing ---
    ipcMain.handle('fs:writeText', async (_e, p: string, content: string, opts?: { eol?: 'LF' | 'CRLF'; bom?: boolean }) => {
        const file = guard(p);
        let data = typeof content === 'string' ? content : String(content ?? '');
        if (opts?.eol === 'CRLF') data = data.replace(/\r?\n/g, '\r\n');
        const buf = Buffer.from(data, 'utf-8');
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await fs.promises.writeFile(file, opts?.bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), buf]) : buf);
        const s = await fs.promises.stat(file);
        return { mtime: s.mtimeMs, size: s.size };
    });
    ipcMain.handle('fs:writeBinary', async (_e, p: string, data: Uint8Array | ArrayBuffer) => {
        const file = guard(p);
        const buf = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
        await fs.promises.writeFile(file, buf);
        return { size: buf.length };
    });
    ipcMain.handle('fs:writeDataUrl', async (_e, p: string, dataUrl: string) => {
        const file = guard(p);
        const comma = typeof dataUrl === 'string' ? dataUrl.indexOf(',') : -1; // bug A31 (svg+xml etc.)
        if (comma < 0) throw new Error('Invalid data URL');
        const isBase64 = /;base64$/i.test(dataUrl.slice(0, comma));
        const payload = dataUrl.slice(comma + 1);
        await fs.promises.writeFile(file, isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf-8'));
    });

    // --- create / rename / move / copy / delete ---
    ipcMain.handle('fs:createFile', async (_e, dir: string, name: string) => {
        const target = guard(path.join(guard(dir), validateName(name)));
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await fs.promises.writeFile(target, '', { flag: 'wx' }); // never truncates (bug A3)
        return target;
    });
    ipcMain.handle('fs:createFolder', async (_e, dir: string, name: string) => {
        const target = guard(path.join(guard(dir), validateName(name)));
        if (fs.existsSync(target)) throw new Error(`"${path.basename(target)}" already exists`);
        await fs.promises.mkdir(target, { recursive: true });
        return target;
    });
    ipcMain.handle('fs:rename', async (_e, oldPath: string, newName: string) => {
        const src = guard(oldPath);
        const dest = guard(path.join(path.dirname(src), validateName(newName)));
        if (src === dest) return dest;
        if (fs.existsSync(dest)) {
            let sameFile = false;
            try {
                const s = await fs.promises.stat(src);
                const d = await fs.promises.stat(dest);
                sameFile = s.dev === d.dev && s.ino === d.ino;
            } catch {
                /* treat as distinct */
            }
            if (!sameFile) throw new Error(`"${path.basename(dest)}" already exists`); // bug A21
        }
        await fs.promises.rename(src, dest);
        return dest;
    });
    ipcMain.handle('fs:move', async (_e, src: string, destDir: string) => {
        const from = guard(src);
        const dir = guard(destDir);
        if (isInsideRoot(dir, from)) throw new Error('Cannot move a folder into itself'); // bug A20
        const dest = guard(path.join(dir, path.basename(from)));
        if (dest === from) return dest;
        if (fs.existsSync(dest)) throw new Error(`"${path.basename(dest)}" already exists in the destination`);
        await moveAcrossDevices(from, dest);
        return dest;
    });
    ipcMain.handle('fs:copy', async (_e, src: string, destDir: string) => {
        const from = guard(src);
        const dir = guard(destDir);
        if (isInsideRoot(dir, from)) throw new Error('Cannot copy a folder into itself'); // bug A20
        const dest = guard(await uniqueDestination(path.join(dir, path.basename(from))));
        await fs.promises.cp(from, dest, { recursive: true, errorOnExist: true, force: false });
        return dest;
    });
    ipcMain.handle('fs:delete', async (_e, p: string, opts?: { permanent?: boolean }) => {
        const target = guard(p);
        if (opts?.permanent) await fs.promises.rm(target, { recursive: true, force: true });
        else await shell.trashItem(target);
    });

    // --- shell ---
    ipcMain.handle('shell:reveal', (_e, p: string) => shell.showItemInFolder(guard(p)));
    ipcMain.handle('shell:openPath', async (_e, p: string) => {
        const err = await shell.openPath(guard(p));
        if (err) throw new Error(err);
    });

    // --- recents ---
    ipcMain.handle('recents:add', (_e, p: string, kind: 'file' | 'folder') => (isAllowed(p) ? addRecent(path.resolve(p), kind) : []));
}
