/**
 * Integrated terminal backend.
 * - Cross-platform shell detection (bug A26): pwsh/powershell/cmd/Git Bash/WSL on Windows,
 *   /etc/shells + $SHELL on macOS/Linux.
 * - node-pty when available (full TTY); otherwise a line-buffered child_process fallback.
 * - Terminals belong to the window that created them and are killed when it closes (bug A24).
 * - Never sends to a destroyed webContents.
 */
import { ipcMain, WebContents } from 'electron';
import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { contextFor, onWindowDisposed } from '../windows';
import { isAllowed } from '../security';

export interface ShellInfo {
    id: string;
    name: string;
    path: string;
    args: string[];
}

interface Backend {
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(): void;
}

let pty: any | undefined;
function loadPty(): any | null {
    if (pty !== undefined) return pty;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        pty = require('node-pty');
    } catch (err: any) {
        console.warn('[terminal] node-pty unavailable, using fallback mode:', err?.message);
        pty = null;
    }
    return pty;
}

function exists(p: string | undefined): p is string {
    return !!p && fs.existsSync(p);
}

let shellCache: ShellInfo[] | null = null;
export function detectShells(): ShellInfo[] {
    if (shellCache) return shellCache;
    const shells: ShellInfo[] = [];
    const seen = new Set<string>();
    const add = (name: string, p: string | undefined, args: string[] = []) => {
        if (!exists(p) || !name) return;
        let canonical = p;
        if (process.platform === 'win32') {
            canonical = p.toLowerCase();
        } else {
            try {
                canonical = fs.realpathSync(p);
            } catch {
                canonical = p;
            }
        }
        if (!seen.has(canonical)) {
            seen.add(canonical);
            shells.push({ id: name.toLowerCase().replace(/\W+/g, '-'), name, path: p, args });
        }
    };
    if (process.platform === 'win32') {
        const sys = process.env.SystemRoot || 'C:\\Windows';
        const pf = process.env.ProgramFiles || 'C:\\Program Files';
        add('PowerShell 7', path.join(pf, 'PowerShell', '7', 'pwsh.exe'), ['-NoLogo']);
        add('Windows PowerShell', path.join(sys, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo']);
        add('Command Prompt', process.env.ComSpec || path.join(sys, 'System32', 'cmd.exe'));
        add('Git Bash', path.join(pf, 'Git', 'bin', 'bash.exe'), ['--login', '-i']);
        add('WSL', path.join(sys, 'System32', 'wsl.exe'));
    } else {
        const login = process.platform === 'darwin' ? ['-l'] : [];
        add(path.basename(process.env.SHELL || ''), process.env.SHELL, login);
        let listed: string[] = [];
        try {
            listed = fs.readFileSync('/etc/shells', 'utf-8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('/'));
        } catch {
            listed = ['/bin/zsh', '/bin/bash', '/bin/sh'];
        }
        for (const p of listed) add(path.basename(p), p, login);
    }
    shellCache = shells;
    return shells;
}

function defaultShell(): ShellInfo {
    const shells = detectShells();
    return shells[0] ?? { id: 'sh', name: 'sh', path: process.platform === 'win32' ? 'cmd.exe' : '/bin/sh', args: [] };
}

function createPtyBackend(sender: WebContents, id: string, shell: ShellInfo, cwd: string, cols: number, rows: number, onExit: () => void): Backend {
    const proc = pty.spawn(shell.path, shell.args, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd,
        env: { ...process.env, TERM_PROGRAM: 'QuinCode', COLORTERM: 'truecolor' },
        useConpty: process.platform === 'win32' ? true : undefined,
    });
    proc.onData((data: string) => {
        if (!sender.isDestroyed()) sender.send('terminal:data', { id, data });
    });
    proc.onExit(({ exitCode }: { exitCode: number }) => {
        if (!sender.isDestroyed()) sender.send('terminal:exit', { id, code: exitCode });
        onExit();
    });
    return {
        write: (d) => proc.write(d),
        resize: (c, r) => {
            try {
                proc.resize(Math.max(c, 2), Math.max(r, 1));
            } catch {
                /* process exited */
            }
        },
        kill: () => {
            try {
                proc.kill();
            } catch {
                /* already dead */
            }
        },
    };
}

/** Minimal line discipline for environments without node-pty. */
function createPipeBackend(sender: WebContents, id: string, shell: ShellInfo, cwd: string, onExit: () => void): Backend {
    const isWin = process.platform === 'win32';
    const isPwsh = /pwsh|powershell/i.test(shell.path);
    const args = isPwsh ? ['-NoLogo', '-NoExit', '-Command', '-'] : shell.args.filter((a) => a !== '-i' && a !== '-l' && a !== '--login');
    const child: ChildProcessWithoutNullStreams = spawn(shell.path, args, {
        cwd,
        env: { ...process.env, TERM: 'dumb' },
        windowsHide: true,
    });
    const send = (data: string) => {
        if (!sender.isDestroyed()) sender.send('terminal:data', { id, data });
    };
    const prompt = () => send(isWin ? `\x1b[90m${cwd}>\x1b[0m ` : `\x1b[90m$\x1b[0m `);
    const clean = (s: string) => s.replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r?\n/g, '\r\n');
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => send(clean(d)));
    child.stderr.on('data', (d: string) => send(`\x1b[31m${clean(d)}\x1b[0m`));
    for (const s of [child.stdin, child.stdout, child.stderr]) s.on('error', () => undefined);
    child.on('exit', (code) => {
        send(`\r\n\x1b[90m[process exited with code ${code ?? 0}]\x1b[0m\r\n`);
        if (!sender.isDestroyed()) sender.send('terminal:exit', { id, code: code ?? 0 });
        onExit();
    });
    child.on('error', (err) => send(`\r\n\x1b[31m${err.message}\x1b[0m\r\n`));
    send('\x1b[33mLimited terminal mode (node-pty not available). Interactive programs are not supported.\x1b[0m\r\n');
    prompt();

    let line = '';
    return {
        write(data) {
            for (const ch of data) {
                if (ch === '\r' || ch === '\n') {
                    send('\r\n');
                    const cmd = line;
                    line = '';
                    if (cmd.trim() && child.stdin.writable) child.stdin.write(cmd + (isWin ? '\r\n' : '\n'));
                    setTimeout(prompt, 60);
                } else if (ch === '\x7f' || ch === '\b') {
                    if (line.length) {
                        line = line.slice(0, -1);
                        send('\b \b');
                    }
                } else if (ch === '\x03') {
                    line = '';
                    send('^C\r\n');
                    if (!isWin) child.kill('SIGINT');
                    prompt();
                } else if (ch >= ' ') {
                    line += ch;
                    send(ch);
                }
            }
        },
        resize() {
            /* not supported without a pty */
        },
        kill() {
            try {
                child.kill();
            } catch {
                /* ignore */
            }
        },
    };
}

export function registerTerminalIpc(): void {
    const terminals = new Map<string, { backend: Backend; owner: number }>();

    const killOne = (key: string) => {
        const t = terminals.get(key);
        if (!t) return;
        terminals.delete(key);
        t.backend.kill();
    };

    ipcMain.handle('terminal:shells', () => ({ shells: detectShells(), defaultId: defaultShell().id }));

    ipcMain.handle('terminal:create', (event, opts: { id: string; cwd?: string; shellId?: string; cols?: number; rows?: number }) => {
        const sender = event.sender;
        const ctx = contextFor(sender);
        const key = `${sender.id}:${opts.id}`;
        killOne(key); // duplicate id never orphans a process (bug A24)

        const shell = detectShells().find((s) => s.id === opts.shellId) ?? defaultShell();
        const cwdCandidate = opts.cwd && isAllowed(opts.cwd) && fs.existsSync(opts.cwd) ? opts.cwd : ctx?.workspace ?? os.homedir();
        const onExit = () => terminals.delete(key);
        const ptyMod = loadPty();
        let backend: Backend;
        let mode: 'pty' | 'pipe';
        try {
            if (ptyMod) {
                backend = createPtyBackend(sender, opts.id, shell, cwdCandidate, opts.cols ?? 80, opts.rows ?? 24, onExit);
                mode = 'pty';
            } else {
                backend = createPipeBackend(sender, opts.id, shell, cwdCandidate, onExit);
                mode = 'pipe';
            }
        } catch (err: any) {
            return { ok: false, error: err?.message ?? String(err) };
        }
        terminals.set(key, { backend, owner: sender.id });
        if (ctx) onWindowDisposed(ctx, () => killOne(key));
        return { ok: true, mode, shell, cwd: cwdCandidate };
    });

    ipcMain.on('terminal:write', (event, id: string, data: string) => {
        terminals.get(`${event.sender.id}:${id}`)?.backend.write(String(data));
    });
    ipcMain.on('terminal:resize', (event, id: string, cols: number, rows: number) => {
        terminals.get(`${event.sender.id}:${id}`)?.backend.resize(cols | 0, rows | 0);
    });
    ipcMain.handle('terminal:kill', (event, id: string) => killOne(`${event.sender.id}:${id}`));
}
