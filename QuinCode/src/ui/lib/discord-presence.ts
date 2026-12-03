/**
 * Builds the Discord Rich Presence activity for the active tab.
 *
 * Images: Discord can only show art uploaded to the QuinCode Discord app (a short list) or a
 * public https URL. Uploaded keys win; every other language gets its icon from the public
 * vscode-icons set (MIT), served as PNG through jsDelivr + images.weserv.nl because Discord
 * cannot draw SVG. Only icon names go into those URLs, never file names or paths.
 */
import { create } from 'zustand';
import { basename, extname } from './paths';
import type { Tab } from '../store/editor';

/** What a viewer is doing right now ("Pseudocode · DriverEntry", "Drawing"…), per tab key. */
export const usePresence = create<{ byTab: Record<string, string> }>(() => ({ byTab: {} }));

export function reportPresence(tabKey: string, text: string | null): void {
    const cur = usePresence.getState().byTab;
    if ((cur[tabKey] ?? null) === text) return;
    const next = { ...cur };
    if (text) next[tabKey] = text;
    else delete next[tabKey];
    usePresence.setState({ byTab: next });
}

export type PresenceActivity = {
    details?: string;
    state?: string;
    largeImageKey: string;
    largeImageText: string;
    smallImageKey: string;
    smallImageText: string;
};

/** Art uploaded to the QuinCode Discord application. */
const UPLOADED: Record<string, string> = {
    asm: 'assembly', s: 'assembly', nasm: 'assembly',
    c: 'c',
    cpp: 'cpp', cc: 'cpp', cxx: 'cpp', 'c++': 'cpp',
    cu: 'cuda', cuh: 'cuda',
    go: 'go',
    java: 'java',
    js: 'javascript', mjs: 'javascript', cjs: 'javascript',
    ipynb: 'jupyter_notebook',
    py: 'python', pyw: 'python',
    glsl: 'shader', frag: 'shader', vert: 'shader', fs: 'shader', vs: 'shader', fsh: 'shader', vsh: 'shader', comp: 'shader', geom: 'shader',
    hlsl: 'shader', shader: 'shader', cginc: 'shader', compute: 'shader', gdshader: 'shader', wgsl: 'shader',
    unity: 'unity3d', prefab: 'unity3d', asset: 'unity3d', meta: 'unity3d', unitypackage: 'unity3d',
};

/** Extension → vscode-icons "file_type_<name>" icon (names checked against the icon set). */
const VSICON: Record<string, string> = {
    ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'reactts', jsx: 'reactjs',
    rb: 'ruby', rs: 'rust', cs: 'csharp', h: 'cheader', hpp: 'cppheader', hh: 'cppheader', hxx: 'cppheader', inl: 'cppheader',
    m: 'objectivec', mm: 'objectivecpp',
    html: 'html', htm: 'html', css: 'css', scss: 'scss', sass: 'sass', less: 'less',
    json: 'json', jsonc: 'json', json5: 'json', md: 'markdown', mdx: 'markdown', markdown: 'markdown',
    xml: 'xml', xaml: 'xml', csproj: 'xml', plist: 'xml', yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini',
    sql: 'sql', php: 'php', dart: 'dartlang', lua: 'lua', vue: 'vue', svelte: 'svelte',
    sh: 'shell', bash: 'shell', zsh: 'shell', fish: 'shell', ps1: 'powershell', psm1: 'powershell', bat: 'bat', cmd: 'bat',
    fsx: 'fsharp', kt: 'kotlin', kts: 'kotlin', swift: 'swift', r: 'r', pl: 'perl', pm: 'perl',
    ex: 'elixir', exs: 'elixir', elm: 'elm', erl: 'erlang', hs: 'haskell', clj: 'clojure', scala: 'scala',
    jl: 'julia', nim: 'nim', zig: 'zig', sol: 'solidity', prisma: 'prisma', graphql: 'graphql', gql: 'graphql',
    tex: 'tex', vb: 'vb', diff: 'diff', patch: 'diff', log: 'log', txt: 'text', lisp: 'lisp', ml: 'ocaml', cr: 'crystal',
    gd: 'gdscript', tscn: 'godot', tres: 'godot', godot: 'godot', cmake: 'cmake', svg: 'svg', pdf: 'pdf2',
    fbx: 'fbx', blend: 'blender',
};

const BY_NAME: Record<string, { key: string; label: string }> = {
    'package.json': { key: 'node_js', label: 'Node.js' },
    '.babelrc': { key: 'babel', label: 'Babel' },
    'babel.config.js': { key: 'babel', label: 'Babel' },
    'tsconfig.json': { key: vsIcon('tsconfig'), label: 'TSConfig' },
    'vite.config.ts': { key: vsIcon('vite'), label: 'Vite' },
    'vite.config.js': { key: vsIcon('vite'), label: 'Vite' },
    'dockerfile': { key: vsIcon('docker'), label: 'Dockerfile' },
    '.gitignore': { key: vsIcon('git'), label: 'Git' },
    'cmakelists.txt': { key: vsIcon('cmake'), label: 'CMake' },
};

const LABEL: Record<string, string> = {
    ts: 'TypeScript', mts: 'TypeScript', tsx: 'TypeScript React', js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript React',
    py: 'Python', rb: 'Ruby', rs: 'Rust', cs: 'C#', go: 'Go', java: 'Java', c: 'C', cpp: 'C++', cc: 'C++', cxx: 'C++',
    h: 'C/C++ Header', hpp: 'C++ Header', hh: 'C++ Header', hxx: 'C++ Header', inl: 'C++ Inline', m: 'Objective-C', mm: 'Objective-C++',
    html: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'Sass', less: 'Less', json: 'JSON', md: 'Markdown', xml: 'XML', yaml: 'YAML', yml: 'YAML',
    toml: 'TOML', ini: 'INI', sql: 'SQL', php: 'PHP', dart: 'Dart', lua: 'Lua', vue: 'Vue', svelte: 'Svelte',
    sh: 'Shell Script', bash: 'Shell Script', zsh: 'Shell Script', ps1: 'PowerShell', bat: 'Batch', cmd: 'Batch',
    kt: 'Kotlin', swift: 'Swift', r: 'R', pl: 'Perl', ex: 'Elixir', hs: 'Haskell', scala: 'Scala', zig: 'Zig', nim: 'Nim', jl: 'Julia',
    asm: 'Assembly', s: 'Assembly', cu: 'CUDA', ipynb: 'Jupyter Notebook', gd: 'GDScript', tscn: 'Godot Scene', tres: 'Godot Resource',
    glsl: 'GLSL', frag: 'GLSL', vert: 'GLSL', hlsl: 'HLSL', shader: 'ShaderLab', cginc: 'ShaderLab', wgsl: 'WGSL', gdshader: 'Godot Shader',
    unity: 'Unity Scene', prefab: 'Unity Prefab', asset: 'Unity Asset', meta: 'Unity Meta', txt: 'Plain Text', log: 'Log', svg: 'SVG', pdf: 'PDF',
};

function vsIcon(name: string): string {
    const svg = `cdn.jsdelivr.net/gh/vscode-icons/vscode-icons@master/icons/file_type_${name}.svg`;
    return `https://images.weserv.nl/?url=${encodeURIComponent(svg)}&output=png&w=256&h=256&fit=contain`;
}

/** Icon and hover label for a file by its kind, name and extension. */
export function presenceArt(kind: Tab['kind'], title: string): { key: string; label: string } {
    const name = title.toLowerCase();
    if (BY_NAME[name]) return BY_NAME[name];
    const ext = extname(name);
    const label = LABEL[ext] ?? (ext ? ext.toUpperCase() : 'File');
    if (UPLOADED[ext]) return { key: UPLOADED[ext], label };
    switch (kind) {
        case 'image': return { key: vsIcon('image'), label: 'Image' };
        case 'audio': return { key: vsIcon('audio'), label: 'Audio' };
        case 'video': return { key: vsIcon('video'), label: 'Video' };
        case 'binary': return { key: vsIcon('binary'), label: ext ? `${ext.toUpperCase()} binary` : 'Binary' };
        case 'archive': return { key: vsIcon('zip'), label: 'Archive' };
        case 'model': return { key: VSICON[ext] ? vsIcon(VSICON[ext]) : vsIcon('blender'), label: '3D model' };
        case 'settings':
        case 'keybindings':
        case 'welcome': return { key: 'quin_code', label: 'QuinCode' };
    }
    return { key: vsIcon(VSICON[ext] ?? 'text'), label };
}

/** First line in Discord ("Editing player.cs", "Reverse engineering driver.sys"). */
function details(tab: Tab, showFile: boolean): string {
    const file = showFile ? tab.title : null;
    switch (tab.kind) {
        case 'settings': return 'Changing settings';
        case 'keybindings': return 'Editing keyboard shortcuts';
        case 'welcome': return 'On the welcome screen';
        case 'image': return file ? `Editing image ${file}` : 'Editing an image';
        case 'audio': return file ? `Editing audio ${file}` : 'Editing audio';
        case 'video': return file ? `Watching ${file}` : 'Watching a video';
        case 'model': return file ? `Viewing 3D model ${file}` : 'Viewing a 3D model';
        case 'binary': return file ? `Reverse engineering ${file}` : 'Reverse engineering a binary';
        case 'archive': return file ? `Browsing archive ${file}` : 'Browsing an archive';
        case 'pdf': return file ? `Reading ${file}` : 'Reading a PDF';
        case 'shader': return file ? `Writing shader ${file}` : 'Writing a shader';
    }
    if (file) return `Editing ${file}`;
    const label = presenceArt(tab.kind, tab.title).label;
    return `Editing a ${label} file`;
}

export function buildPresence(
    tab: Tab | null,
    opts: { showFile: boolean; workspace: string | null; activity: string | null },
): PresenceActivity {
    const art = tab ? presenceArt(tab.kind, tab.title || basename(tab.path ?? '')) : { key: 'quin_code', label: 'QuinCode' };
    const where = opts.workspace ? `In ${opts.workspace}` : undefined;
    return {
        details: tab ? details(tab, opts.showFile) : 'Idle',
        state: opts.activity ?? where,
        largeImageKey: art.key,
        largeImageText: art.label,
        smallImageKey: 'quin_code',
        smallImageText: opts.activity && where ? `QuinCode · ${where}` : 'QuinCode',
    };
}
