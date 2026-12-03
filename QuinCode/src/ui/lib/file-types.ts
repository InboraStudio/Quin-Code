/**
 * File classification: which viewer opens a file, its Monaco language, and its icon.
 */
import { basename, extname } from './paths';

export type ViewerKind = 'text' | 'markdown' | 'image' | 'svg' | 'pdf' | 'audio' | 'video' | 'model' | 'binary' | 'shader' | 'archive';

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'tga']);
const AUDIO = new Set(['mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'weba']);
const VIDEO = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
const MODEL = new Set(['obj', 'fbx', 'gltf', 'glb', 'stl', 'dae', 'ply']);
const SHADER = new Set(['frag', 'fs', 'glsl', 'fsh']);
const BINARY = new Set(['exe', 'dll', 'so', 'dylib', 'bin', 'dat', 'pak', 'wasm', 'class', 'o', 'a', 'lib', 'pdb', 'node', 'iobj', 'ipdb', 'ilk', 'sys', 'efi', 'elf', 'scr', 'ocx', 'cpl', 'drv', 'dex', 'ko']);
/** Archives the in-app browser can open (ZIP family; .unitypackage is a gzipped tar). */
const ZIP_LIKE = new Set(['zip', 'jar', 'apk', 'aar', 'nupkg', 'vsix', 'xpi', 'pk3', 'pk4', 'ipa', 'epub', 'docx', 'xlsx', 'pptx', 'unitypackage', 'tar', 'tgz', 'gz']);
const ARCHIVE = new Set(['rar', '7z', 'bz2', 'xz']);

export function viewerKind(path: string): ViewerKind {
    const ext = extname(path);
    if (ext === 'md' || ext === 'markdown' || ext === 'mdx') return 'markdown';
    if (ext === 'svg') return 'svg';
    if (IMAGE.has(ext)) return 'image';
    if (ext === 'pdf') return 'pdf';
    if (AUDIO.has(ext)) return 'audio';
    if (VIDEO.has(ext)) return 'video';
    if (MODEL.has(ext)) return 'model';
    if (SHADER.has(ext)) return 'shader';
    if (ZIP_LIKE.has(ext)) return 'archive';
    if (BINARY.has(ext) || ARCHIVE.has(ext)) return 'binary';
    return 'text';
}

/** Kinds that hold editable text in a Monaco model (and therefore can be dirty/saved). */
export function isTextKind(kind: ViewerKind): boolean {
    return kind === 'text' || kind === 'markdown' || kind === 'shader' || kind === 'svg';
}

const LANG_BY_EXT: Record<string, string> = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
    ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
    json: 'json', jsonc: 'json', json5: 'json', webmanifest: 'json',
    html: 'html', htm: 'html', vue: 'html', svelte: 'html',
    css: 'css', scss: 'scss', sass: 'scss', less: 'less',
    md: 'markdown', markdown: 'markdown', mdx: 'markdown',
    py: 'python', pyw: 'python', rb: 'ruby', php: 'php', java: 'java', kt: 'kotlin', kts: 'kotlin', scala: 'scala',
    c: 'c', h: 'cpp', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', inl: 'cpp',
    cs: 'csharp', go: 'go', rs: 'rust', swift: 'swift', dart: 'dart', lua: 'lua', r: 'r', pl: 'perl',
    sh: 'shell', bash: 'shell', zsh: 'shell', fish: 'shell', ps1: 'powershell', psm1: 'powershell', bat: 'bat', cmd: 'bat',
    sql: 'sql', xml: 'xml', xaml: 'xml', csproj: 'xml', plist: 'xml', svg: 'xml', tscn: 'ini', tres: 'ini',
    yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', properties: 'ini',
    dockerfile: 'dockerfile', graphql: 'graphql', gql: 'graphql',
    glsl: 'cpp', frag: 'cpp', vert: 'cpp', fs: 'cpp', vs: 'cpp', fsh: 'cpp', vsh: 'cpp', comp: 'cpp', geom: 'cpp',
    hlsl: 'cpp', shader: 'cpp', cginc: 'cpp', compute: 'cpp', wgsl: 'rust', gdshader: 'cpp',
    gd: 'python', txt: 'plaintext', log: 'plaintext',
};

const LANG_BY_NAME: Record<string, string> = {
    dockerfile: 'dockerfile', makefile: 'shell', '.gitignore': 'ini', '.env': 'ini', '.editorconfig': 'ini', cmakelists: 'plaintext',
};

export function languageFor(path: string): string {
    const name = basename(path).toLowerCase();
    if (LANG_BY_NAME[name]) return LANG_BY_NAME[name];
    return LANG_BY_EXT[extname(path)] ?? 'plaintext';
}

export const LANGUAGE_LABELS: Record<string, string> = {
    plaintext: 'Plain Text', javascript: 'JavaScript', typescript: 'TypeScript', json: 'JSON', html: 'HTML', css: 'CSS',
    scss: 'SCSS', less: 'Less', markdown: 'Markdown', python: 'Python', ruby: 'Ruby', php: 'PHP', java: 'Java', kotlin: 'Kotlin',
    scala: 'Scala', c: 'C', cpp: 'C++', csharp: 'C#', go: 'Go', rust: 'Rust', swift: 'Swift', dart: 'Dart', lua: 'Lua', r: 'R',
    perl: 'Perl', shell: 'Shell', powershell: 'PowerShell', bat: 'Batch', sql: 'SQL', xml: 'XML', yaml: 'YAML', ini: 'INI / TOML',
    dockerfile: 'Dockerfile', graphql: 'GraphQL',
};

/** Icon token used by <FileIcon/>: a lucide icon name and a color. */
export interface IconSpec {
    icon: 'code' | 'braces' | 'text' | 'image' | 'model' | 'audio' | 'video' | 'archive' | 'terminal' | 'settings' | 'shader' | 'binary' | 'markdown' | 'lock' | 'git' | 'package' | 'file';
    color: string;
}

const C = {
    ts: '#3b82f6', js: '#eab308', json: '#f59e0b', css: '#38bdf8', html: '#f97316', md: '#a3a3a3', py: '#facc15', rs: '#f97316',
    go: '#22d3ee', cs: '#a855f7', cpp: '#60a5fa', c: '#60a5fa', java: '#ef4444', lua: '#6366f1', shader: '#e879f9', img: '#34d399',
    model: '#fb7185', audio: '#f472b6', video: '#f43f5e', gd: '#60a5fa', yaml: '#f87171', sh: '#4ade80', muted: '#8b8b95',
};

export function iconFor(path: string): IconSpec {
    const name = basename(path).toLowerCase();
    const ext = extname(path);
    if (name === 'package.json') return { icon: 'package', color: '#4ade80' };
    if (name.endsWith('.lock') || name === 'package-lock.json' || name === 'cargo.lock') return { icon: 'lock', color: C.muted };
    if (name.startsWith('.git')) return { icon: 'git', color: '#f97316' };
    if (name === 'dockerfile' || name.startsWith('.env') || ['toml', 'ini', 'cfg', 'conf', 'editorconfig'].includes(ext)) return { icon: 'settings', color: C.muted };
    switch (viewerKind(path)) {
        case 'image':
        case 'svg':
            return { icon: 'image', color: C.img };
        case 'model':
            return { icon: 'model', color: C.model };
        case 'audio':
            return { icon: 'audio', color: C.audio };
        case 'video':
            return { icon: 'video', color: C.video };
        case 'pdf':
            return { icon: 'text', color: '#ef4444' };
        case 'archive':
            return { icon: 'archive', color: '#f59e0b' };
        case 'binary':
            return { icon: ['rar', '7z', 'bz2', 'xz'].includes(ext) ? 'archive' : 'binary', color: C.muted };
        case 'markdown':
            return { icon: 'markdown', color: '#60a5fa' };
        case 'shader':
            return { icon: 'shader', color: C.shader };
        default:
            break;
    }
    if (['json', 'jsonc', 'json5'].includes(ext)) return { icon: 'braces', color: C.json };
    if (['ts', 'tsx', 'mts', 'cts'].includes(ext)) return { icon: 'code', color: C.ts };
    if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return { icon: 'code', color: C.js };
    if (['css', 'scss', 'sass', 'less'].includes(ext)) return { icon: 'code', color: C.css };
    if (['html', 'htm', 'vue', 'svelte'].includes(ext)) return { icon: 'code', color: C.html };
    if (['vert', 'glsl', 'hlsl', 'shader', 'cginc', 'compute', 'wgsl', 'gdshader', 'vs', 'vsh', 'comp', 'geom'].includes(ext)) return { icon: 'shader', color: C.shader };
    if (['sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd'].includes(ext)) return { icon: 'terminal', color: C.sh };
    if (['yaml', 'yml'].includes(ext)) return { icon: 'settings', color: C.yaml };
    const codeColors: Record<string, string> = { py: C.py, rs: C.rs, go: C.go, cs: C.cs, cpp: C.cpp, cc: C.cpp, hpp: C.cpp, h: C.cpp, c: C.c, java: C.java, kt: '#a78bfa', lua: C.lua, gd: C.gd, rb: '#ef4444', php: '#818cf8', swift: '#fb923c', dart: '#22d3ee', sql: '#fbbf24' };
    if (codeColors[ext]) return { icon: 'code', color: codeColors[ext] };
    if (['txt', 'log', 'csv'].includes(ext)) return { icon: 'text', color: C.muted };
    return { icon: 'file', color: C.muted };
}
