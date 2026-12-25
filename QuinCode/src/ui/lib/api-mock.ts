/**
 * In-memory implementation of the preload API for browser previews and tests.
 * It simulates a small game project so every view has something to show.
 */
import type { DirEntry, FsChange, QuinAPI, RecentEntry } from './api';

const ROOT = '/demo/space-shooter';

/**
 * Browser preview only: real files under /tmp/claude-0/fixtures/ are served by the Vite dev
 * server (/@fs/...), so viewers can be exercised with genuine binaries, audio, archives, etc.
 */
const FIXTURE_DIR = '/tmp/claude-0/fixtures/';
const isFixture = (p: string) => p.startsWith(FIXTURE_DIR);
async function fetchFixture(p: string): Promise<Uint8Array> {
    const res = await fetch(`/@fs${p}`);
    if (!res.ok) throw new Error(`ENOENT: ${p}`);
    return new Uint8Array(await res.arrayBuffer());
}

/** Browser preview: precomputed disassembly (written next to a fixture as `<file>.disasm.json`). */
interface DisasmFixture {
    analysis: unknown;
    graphs: Record<string, unknown>;
    pseudo?: Record<string, unknown>;
    info?: unknown;
    strings?: unknown;
    xrefs?: Record<string, unknown>;
}
const disasmFixtures = new Map<string, Promise<DisasmFixture | null>>();
/** Annotations made in the browser preview live in memory only. */
const disasmNotes = new Map<string, { names: Record<string, string>; comments: Record<string, string> }>();
function disasmFixture(p: string) {
    if (!isFixture(p)) return Promise.resolve(null);
    if (!disasmFixtures.has(p)) disasmFixtures.set(p, fetch(`/@fs${p}.disasm.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return disasmFixtures.get(p)!;
}
const DISASM_UNAVAILABLE = 'Disassembly runs in the desktop app (not available in the browser preview).';

const SEED: Record<string, string> = {
    'README.md': '# Space Shooter\n\nA tiny demo project used by the **QuinCode** browser preview.\n\n- `src/` game code\n- `assets/` sprites, models, audio\n- `shaders/` GLSL effects\n',
    'package.json': '{\n  "name": "space-shooter",\n  "version": "0.1.0",\n  "scripts": { "dev": "vite" }\n}\n',
    'src/main.ts': "import { Player } from './player';\nimport { World } from './world';\n\nconst world = new World();\nconst player = new Player(world);\n\nlet last = performance.now();\nfunction loop(now: number) {\n    const dt = (now - last) / 1000;\n    last = now;\n    player.update(dt);\n    world.render();\n    requestAnimationFrame(loop);\n}\nrequestAnimationFrame(loop);\n",
    'src/player.ts': "import type { World } from './world';\n\nexport class Player {\n    x = 0;\n    y = 0;\n    speed = 240;\n\n    constructor(private world: World) {}\n\n    update(dt: number) {\n        this.x += this.speed * dt;\n        if (this.x > this.world.width) this.x = 0;\n    }\n}\n",
    'src/world.ts': 'export class World {\n    width = 1280;\n    height = 720;\n\n    render() {\n        // draw entities\n    }\n}\n',
    'shaders/plasma.frag': 'precision mediump float;\nuniform float iTime;\nuniform vec2 iResolution;\n\nvoid main() {\n    vec2 uv = gl_FragCoord.xy / iResolution.xy;\n    float v = sin(uv.x * 10.0 + iTime) + sin(uv.y * 10.0 + iTime * 1.3);\n    vec3 col = 0.5 + 0.5 * cos(iTime + v + vec3(0.0, 2.0, 4.0));\n    gl_FragColor = vec4(col, 1.0);\n}\n',
    'assets/levels/level1.json': '{\n  "name": "Level 1",\n  "enemies": 12\n}\n',
};

function rel(p: string) {
    return p.startsWith(ROOT + '/') ? p.slice(ROOT.length + 1) : p;
}

export function createMockApi(): QuinAPI {
    const files = new Map<string, string>(Object.entries(SEED).map(([k, v]) => [`${ROOT}/${k}`, v]));
    const dirs = new Set<string>([ROOT, `${ROOT}/assets/sprites`]);
    for (const f of files.keys()) {
        let d = f.slice(0, f.lastIndexOf('/'));
        while (d.length >= ROOT.length) {
            dirs.add(d);
            d = d.slice(0, d.lastIndexOf('/'));
        }
    }
    const termData = new Set<(e: { id: string; data: string }) => void>();
    const termLines = new Map<string, string>();
    const termEmit = (id: string, data: string) => termData.forEach((cb) => cb({ id, data }));
    const fsListeners = new Set<(e: { root: string; changes: FsChange[] }) => void>();
    const emit = (changes: FsChange[]) => fsListeners.forEach((cb) => cb({ root: ROOT, changes }));
    const store = typeof localStorage !== 'undefined' ? localStorage : null;
    let settings: Record<string, unknown> = JSON.parse(store?.getItem('quin-mock-settings') || '{}');
    let recents: RecentEntry[] = [{ path: ROOT, kind: 'folder', openedAt: Date.now() }];
    let session: { workspace: string | null; layout?: unknown } = { workspace: null };
    const noop = () => () => undefined;

    const listDir = (dir: string): DirEntry[] => {
        const out = new Map<string, DirEntry>();
        const prefix = dir + '/';
        for (const d of dirs) if (d.startsWith(prefix) && !d.slice(prefix.length).includes('/')) out.set(d, { name: d.slice(prefix.length), path: d, isDirectory: true, isSymlink: false });
        for (const f of files.keys()) if (f.startsWith(prefix) && !f.slice(prefix.length).includes('/')) out.set(f, { name: f.slice(prefix.length), path: f, isDirectory: false, isSymlink: false });
        return [...out.values()].sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name) : a.isDirectory ? -1 : 1));
    };

    return {
        app: {
            info: async () => ({ platform: 'darwin', version: '2.0.0-preview', electron: '-', chrome: navigator.userAgent.match(/Chrome\/(\S+)/)?.[1] ?? '-', node: '-', userData: '/mock', home: '/demo', nativeModule: false }),
            launchRequest: async () => null,
            onLaunch: noop,
            onCommand: noop,
            onCloseRequested: noop,
            confirmClose: () => undefined,
            cancelClose: () => undefined,
            setTheme: async () => undefined,
            systemTheme: async () => (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
            droppedPaths: () => [],
        },
        window: {
            newWindow: async () => undefined,
            close: async () => undefined,
            minimize: async () => undefined,
            toggleMaximize: async () => undefined,
            isMaximized: async () => false,
            onMaximizeChange: noop,
            toggleFullScreen: async () => undefined,
            toggleDevTools: async () => undefined,
            reload: async () => location.reload(),
            setZoom: (f) => {
                document.body.style.zoom = String(f);
            },
            getZoom: () => Number(document.body.style.zoom || 1),
        },
        dialog: {
            openFolder: async () => ROOT,
            openFiles: async () => [],
            saveAs: async (o) => `${ROOT}/${o?.defaultPath?.split('/').pop() || 'untitled.txt'}`,
        },
        workspace: {
            open: async (root) => ({ path: root, name: root.split('/').pop() || root }),
            close: async () => undefined,
        },
        fs: {
            readDir: async (dir) => listDir(dir),
            stat: async (p) => {
                if (isFixture(p)) {
                    const bytes = await fetchFixture(p).catch(() => null);
                    return { exists: !!bytes, isDirectory: false, size: bytes?.byteLength ?? 0, mtime: 0 };
                }
                return { exists: files.has(p) || dirs.has(p), isDirectory: dirs.has(p), size: files.get(p)?.length ?? 0, mtime: 0 };
            },
            readText: async (p) => (files.has(p) ? { ok: true, content: files.get(p)!, size: files.get(p)!.length, mtime: 0, eol: 'LF', bom: false } : Promise.reject(new Error('ENOENT'))),
            readBinary: async (p) => (isFixture(p) ? fetchFixture(p) : new TextEncoder().encode(files.get(p) ?? '')),
            writeText: async (p, c) => {
                const existed = files.has(p);
                files.set(p, c);
                emit([{ type: existed ? 'change' : 'add', path: p }]);
                return { mtime: Date.now(), size: c.length };
            },
            writeBinary: async (_p, d) => ({ size: (d as Uint8Array).byteLength }),
            writeDataUrl: async () => undefined,
            createFile: async (dir, name) => {
                const p = `${dir}/${name}`;
                if (files.has(p)) throw new Error(`"${name}" already exists`);
                files.set(p, '');
                emit([{ type: 'add', path: p }]);
                return p;
            },
            createFolder: async (dir, name) => {
                const p = `${dir}/${name}`;
                dirs.add(p);
                emit([{ type: 'addDir', path: p }]);
                return p;
            },
            rename: async (p, name) => {
                const dest = `${p.slice(0, p.lastIndexOf('/'))}/${name}`;
                if (files.has(p)) {
                    files.set(dest, files.get(p)!);
                    files.delete(p);
                } else if (dirs.has(p)) {
                    for (const k of [...files.keys()]) if (k.startsWith(p + '/')) {
                        files.set(dest + k.slice(p.length), files.get(k)!);
                        files.delete(k);
                    }
                    for (const d of [...dirs]) if (d === p || d.startsWith(p + '/')) {
                        dirs.delete(d);
                        dirs.add(dest + d.slice(p.length));
                    }
                }
                emit([{ type: 'unlink', path: p }, { type: 'add', path: dest }]);
                return dest;
            },
            move: async (p, destDir) => `${destDir}/${p.split('/').pop()}`,
            copy: async (p, destDir) => `${destDir}/${p.split('/').pop()}`,
            delete: async (p) => {
                files.delete(p);
                for (const k of [...files.keys()]) if (k.startsWith(p + '/')) files.delete(k);
                for (const d of [...dirs]) if (d === p || d.startsWith(p + '/')) dirs.delete(d);
                emit([{ type: 'unlink', path: p }]);
            },
            onChanged: (cb) => {
                fsListeners.add(cb);
                return () => fsListeners.delete(cb);
            },
        },
        shell: { reveal: async () => undefined, openPath: async () => undefined, openExternal: async (u) => !!window.open(u, '_blank') },
        settings: {
            load: async () => settings,
            save: async (v) => {
                settings = v;
                store?.setItem('quin-mock-settings', JSON.stringify(v));
            },
            path: async () => '/mock/settings.json',
            onChanged: noop,
        },
        recents: {
            list: async () => recents,
            add: async (p, kind) => (recents = [{ path: p, kind, openedAt: Date.now() }, ...recents.filter((r) => r.path !== p)]),
            remove: async (p) => (recents = recents.filter((r) => r.path !== p)),
            clear: async () => (recents = []),
        },
        session: {
            get: async () => session,
            set: async (s) => {
                session = s;
            },
        },
        search: {
            index: async () => ({ native: false, files: files.size }),
            query: async (_ws, query, options) => {
                const q = query.replace(/^[#@]/, '').toLowerCase();
                if (!q) return [];
                const out = [];
                for (const [p, content] of files) {
                    if (options?.mode !== 'content' && rel(p).toLowerCase().includes(q)) out.push({ resultType: 'file' as const, path: p, relativePath: rel(p), name: p.split('/').pop()!, score: 10 });
                    if (options?.mode === 'files') continue;
                    content.split('\n').forEach((line, i) => {
                        const idx = line.toLowerCase().indexOf(q);
                        if (idx >= 0) {
                            const lead = line.length - line.trimStart().length;
                            out.push({ resultType: 'content' as const, path: p, relativePath: rel(p), name: p.split('/').pop()!, score: 1, line: i + 1, column: idx + 1, preview: line.trim(), matchStart: idx - lead, matchEnd: idx - lead + q.length });
                        }
                    });
                }
                return out;
            },
            dropIndex: async () => undefined,
        },
        system: {
            stats: async () => ({ memTotal: 16e9, memUsed: 7.4e9 + Math.random() * 3e8, memPercent: 47, cpuPercent: 6 + Math.random() * 10 }),
            lineCount: async () => [...files.values()].reduce((n, c) => n + c.split('\n').length, 0),
        },
        terminal: {
            shells: async () => ({ shells: [{ id: 'zsh', name: 'zsh', path: '/bin/zsh', args: [] }, { id: 'bash', name: 'bash', path: '/bin/bash', args: [] }], defaultId: 'zsh' }),
            create: async (opts) => {
                const shell = { id: opts.shellId ?? 'zsh', name: opts.shellId ?? 'zsh', path: '/bin/zsh', args: [] };
                termLines.set(opts.id, '');
                setTimeout(() => termEmit(opts.id, `\x1b[2mQuinCode browser preview — this is a simulated shell.\x1b[0m\r\n\x1b[35m➜\x1b[0m \x1b[36mspace-shooter\x1b[0m `), 50);
                return { ok: true as const, mode: 'pipe' as const, shell, cwd: ROOT };
            },
            write: (id, data) => {
                for (const ch of data) {
                    if (ch === '\r') {
                        const cmd = termLines.get(id)?.trim() ?? '';
                        termLines.set(id, '');
                        const out = cmd === 'ls' ? 'assets  package.json  README.md  shaders  src' : cmd === 'pwd' ? ROOT : cmd ? `${cmd.split(' ')[0]}: not available in the preview` : '';
                        termEmit(id, `\r\n${out ? out + '\r\n' : ''}\x1b[35m➜\x1b[0m \x1b[36mspace-shooter\x1b[0m `);
                    } else if (ch === '\x7f') {
                        const line = termLines.get(id) ?? '';
                        if (line) { termLines.set(id, line.slice(0, -1)); termEmit(id, '\b \b'); }
                    } else if (ch >= ' ') {
                        termLines.set(id, (termLines.get(id) ?? '') + ch);
                        termEmit(id, ch);
                    }
                }
            },
            resize: () => undefined,
            kill: async (id) => { termLines.delete(id); },
            onData: (cb) => { termData.add(cb); return () => termData.delete(cb); },
            onExit: noop,
        },
        disasm: {
            analyze: async (p) => ((await disasmFixture(p))?.analysis as never) ?? { ok: false, format: null, reason: DISASM_UNAVAILABLE },
            function: async (p, address) => ((await disasmFixture(p))?.graphs[address] as never) ?? { ok: false, address, reason: DISASM_UNAVAILABLE },
            pseudocode: async (p, address) => ((await disasmFixture(p))?.pseudo?.[address] as never) ?? { ok: false, address, reason: DISASM_UNAVAILABLE },
            info: async (p) => ((await disasmFixture(p))?.info as never) ?? { ok: false, reason: DISASM_UNAVAILABLE },
            strings: async (p, minLen) => {
                const s = (await disasmFixture(p))?.strings as { strings: { length: number }[]; truncated: boolean } | undefined;
                return (s ? { ...s, strings: s.strings.filter((x) => x.length >= minLen) } : { strings: [], truncated: false }) as never;
            },
            xrefs: async (p, address) => ((await disasmFixture(p))?.xrefs?.[address] as never) ?? [],
            annotations: async (p) => disasmNotes.get(p) ?? { names: {}, comments: {} },
            annotate: async (p, change) => {
                const n = disasmNotes.get(p) ?? { names: {}, comments: {} };
                const k = String(change.address);
                if (change.name !== undefined) change.name ? (n.names[k] = change.name) : delete n.names[k];
                if (change.comment !== undefined) change.comment ? (n.comments[k] = change.comment) : delete n.comments[k];
                disasmNotes.set(p, n);
                return { names: { ...n.names }, comments: { ...n.comments } };
            },
        },
        discord: {
            enable: async () => 'unavailable',
            disable: async () => undefined,
            status: async () => 'disabled',
            setActivity: async () => undefined,
            onStatus: noop,
        },
    };
}

export const MOCK_ROOT = ROOT;
