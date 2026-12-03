import { describe, it, expect } from 'vitest';
import { gzipSync, strToU8, zipSync } from 'fflate';
import {
    ArchiveError,
    buildTree,
    collectFiles,
    crc32,
    detectFormat,
    entryBasename,
    entryDirname,
    flattenTree,
    indexTree,
    isArchiveName,
    normalizeEntryPath,
    openArchive,
    readTar,
    resolveEntryPath,
    safeFileName,
    sortTree,
    type ArchiveEntry,
} from '../src/ui/components/viewers/archive-core';

// ---------------------------------------------------------------- tar writer (test helper)

function octal(n: number, len: number): string {
    return n.toString(8).padStart(len - 1, '0') + '\0';
}

function tarHeader(name: string, size: number, type: string, opts: { prefix?: string; mtime?: number; link?: string } = {}): Uint8Array {
    const h = new Uint8Array(512);
    const put = (s: string, o: number) => h.set(strToU8(s), o);
    put(name, 0);
    put(octal(0o644, 8), 100);
    put(octal(0, 8), 108);
    put(octal(0, 8), 116);
    put(octal(size, 12), 124);
    put(octal(opts.mtime ?? 1700000000, 12), 136);
    put('        ', 148);
    put(type, 156);
    if (opts.link) put(opts.link, 157);
    put('ustar\0', 257);
    put('00', 263);
    if (opts.prefix) put(opts.prefix, 345);
    let sum = 0;
    for (const b of h) sum += b;
    put(octal(sum, 7) + ' ', 148);
    return h;
}

function pad(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(Math.ceil(data.length / 512) * 512);
    out.set(data);
    return out;
}

function paxRecord(key: string, value: string): string {
    const body = ` ${key}=${value}\n`;
    const bytes = strToU8(body).length;
    let len = bytes + 1;
    while (String(len).length + bytes !== len) len = String(len).length + bytes;
    return `${len}${body}`;
}

type TarItem = { name: string; data?: string; type?: string; prefix?: string; pax?: Record<string, string>; gnuLong?: boolean; link?: string };

function makeTar(items: TarItem[]): Uint8Array {
    const parts: Uint8Array[] = [];
    for (const it of items) {
        if (it.pax) {
            const body = strToU8(Object.entries(it.pax).map(([k, v]) => paxRecord(k, v)).join(''));
            parts.push(tarHeader('PaxHeader', body.length, 'x'), pad(body));
        }
        if (it.gnuLong) {
            const body = strToU8(it.name + '\0');
            parts.push(tarHeader('././@LongLink', body.length, 'L'), pad(body));
        }
        const data = strToU8(it.data ?? '');
        const type = it.type ?? '0';
        parts.push(tarHeader(it.gnuLong ? it.name.slice(0, 99) : it.name.slice(0, 100), type === '0' ? data.length : 0, type, { prefix: it.prefix, link: it.link }));
        if (type === '0') parts.push(pad(data));
    }
    parts.push(new Uint8Array(1024));
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
        out.set(p, o);
        o += p.length;
    }
    return out;
}

const text = (u: Uint8Array) => new TextDecoder().decode(u);

// ---------------------------------------------------------------- tests

describe('archive paths', () => {
    it('normalises separators and strips traversal segments', () => {
        expect(normalizeEntryPath('a\\b\\c.txt')).toBe('a/b/c.txt');
        expect(normalizeEntryPath('/abs/./x/')).toBe('abs/x');
        expect(normalizeEntryPath('../../etc/passwd')).toBe('etc/passwd');
        expect(entryBasename('a/b/c.txt')).toBe('c.txt');
        expect(entryDirname('a/b/c.txt')).toBe('a/b');
        expect(entryDirname('c.txt')).toBe('');
    });
    it('resolves relative references inside the archive', () => {
        expect(resolveEntryPath('docs/readme.md', 'img/a.png')).toBe('docs/img/a.png');
        expect(resolveEntryPath('docs/readme.md', '../logo.png?x=1')).toBe('logo.png');
        expect(resolveEntryPath('docs/readme.md', '/root.png')).toBe('root.png');
    });
    it('makes file names safe', () => {
        expect(safeFileName('a:b?.txt')).toBe('a_b_.txt');
        expect(safeFileName('..')).toBe('_');
        expect(safeFileName('CON')).toBe('_CON');
        expect(safeFileName('name. ')).toBe('name');
    });
    it('recognises nested archive names', () => {
        expect(isArchiveName('inner.zip')).toBe(true);
        expect(isArchiveName('pkg.unitypackage')).toBe(true);
        expect(isArchiveName('main.ts')).toBe(false);
    });
});

describe('crc32', () => {
    it('matches the reference value', () => {
        expect(crc32(strToU8('123456789'))).toBe(0xcbf43926);
    });
});

describe('zip', () => {
    const zip = zipSync({
        'README.md': strToU8('# Hello'),
        'src/player.ts': [strToU8('export const x = 1;\n'.repeat(50)), { level: 9 }],
        'src/deep/a.txt': [strToU8('stored'), { level: 0 }],
        'empty/': new Uint8Array(0),
    });

    it('detects and lists entries without inflating them', async () => {
        expect(detectFormat(zip)).toBe('zip');
        const a = await openArchive(zip, 'x.zip');
        expect(a.format).toBe('zip');
        const paths = a.entries.map((e) => e.path).sort();
        expect(paths).toEqual(['README.md', 'empty', 'src/deep/a.txt', 'src/player.ts']);
        const player = a.entries.find((e) => e.path === 'src/player.ts')!;
        expect(player.method).toBe('Deflate');
        expect(player.csize).toBeLessThan(player.size);
        expect(a.entries.find((e) => e.path === 'empty')!.dir).toBe(true);
    });

    it('reads deflated and stored entries and verifies CRC', async () => {
        const a = await openArchive(zip, 'x.zip');
        const get = (p: string) => a.read(a.entries.find((e) => e.path === p)!);
        expect(text(await get('README.md'))).toBe('# Hello');
        expect(text(await get('src/deep/a.txt'))).toBe('stored');
        expect(text(await get('src/player.ts'))).toContain('export const x = 1;');
    });

    it('handles a prefix before the archive (self-extracting stub)', async () => {
        const sfx = new Uint8Array(100 + zip.length);
        sfx.set(strToU8('MZ fake stub'), 0);
        sfx.set(zip, 100);
        const a = await openArchive(sfx, 'x.exe');
        expect(a.warnings.length).toBeGreaterThan(0);
        expect(text(await a.read(a.entries.find((e) => e.path === 'README.md')!))).toBe('# Hello');
    });

    it('recovers entries from a truncated archive (no central directory)', async () => {
        let cut = 0; // just inside the central directory
        for (let i = 0; i < zip.length - 4; i++) if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 1 && zip[i + 3] === 2) (cut = i + 10), (i = zip.length);
        const a = await openArchive(zip.subarray(0, cut), 'x.zip');
        expect(a.warnings.join(' ')).toMatch(/damaged/);
        expect(a.entries.map((e) => e.path).sort()).toEqual(['README.md', 'empty', 'src/deep/a.txt', 'src/player.ts']);
        expect(text(await a.read(a.entries.find((e) => e.path === 'README.md')!))).toBe('# Hello');
    });

    it('reports an unrecoverable archive with a friendly error', async () => {
        await expect(openArchive(zip.subarray(0, 20), 'x.zip')).rejects.toBeInstanceOf(ArchiveError);
        const junk = new Uint8Array(200);
        junk.set([0x50, 0x4b, 0x03, 0x04]);
        junk.fill(0xff, 4);
        await expect(openArchive(junk, 'x.zip')).rejects.toMatchObject({ title: 'This archive is damaged' });
    });

    it('flags encrypted entries and unsupported methods', async () => {
        const z = zip.slice();
        // Patch the central directory of README.md: set encrypted flag, and LZMA for player.ts.
        const view = new DataView(z.buffer);
        for (let i = z.length - 22; i >= 0; i--) {
            if (view.getUint32(i, true) === 0x02014b50) {
                const nameLen = view.getUint16(i + 28, true);
                const name = text(z.subarray(i + 46, i + 46 + nameLen));
                if (name === 'README.md') view.setUint16(i + 8, view.getUint16(i + 8, true) | 1, true);
                if (name === 'src/player.ts') view.setUint16(i + 10, 14, true);
            }
        }
        const a = await openArchive(z, 'x.zip');
        const readme = a.entries.find((e) => e.path === 'README.md')!;
        const player = a.entries.find((e) => e.path === 'src/player.ts')!;
        expect(readme.encrypted).toBe(true);
        expect(readme.unsupported).toMatch(/password/);
        expect(player.method).toBe('LZMA');
        expect(player.unsupported).toMatch(/LZMA/);
        await expect(a.read(player)).rejects.toBeInstanceOf(ArchiveError);
    });

    it('detects a CRC mismatch', async () => {
        const z = zipSync({ 'a.txt': [strToU8('hello world'), { level: 0 }] });
        const i = z.indexOf(0x68); // first "h" of the stored data
        z[i] = 0x48;
        const a = await openArchive(z, 'x.zip');
        await expect(a.read(a.entries[0])).rejects.toThrow(/CRC/);
    });
});

describe('unsupported formats', () => {
    it('gives a clear message for rar and 7z', async () => {
        const rar = new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00, 0, 0, 0]);
        const sz = new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 0]);
        await expect(openArchive(rar, 'a.rar')).rejects.toThrow(/7-Zip/);
        await expect(openArchive(sz, 'a.7z')).rejects.toMatchObject({ title: expect.stringContaining('7-Zip') });
        await expect(openArchive(strToU8('just some text, definitely not an archive'), 'a.zip')).rejects.toBeInstanceOf(ArchiveError);
    });
});

describe('tar', () => {
    it('reads ustar, prefix, pax and GNU long names', () => {
        const long = 'very/long/' + 'x'.repeat(120) + '.txt';
        const tar = makeTar([
            { name: 'dir/', type: '5' },
            { name: 'dir/a.txt', data: 'alpha' },
            { name: 'file.txt', prefix: 'pre/fixed', data: 'prefixed' },
            { name: 'ignored', pax: { path: 'pax/ünïcode name.txt' }, data: 'pax!' },
            { name: long, gnuLong: true, data: 'long' },
            { name: 'link', type: '2', link: 'dir/a.txt' },
        ]);
        expect(detectFormat(tar)).toBe('tar');
        const recs = readTar(tar);
        expect(recs.map((r) => r.rawPath)).toEqual(['dir/', 'dir/a.txt', 'pre/fixed/file.txt', 'pax/ünïcode name.txt', long, 'link']);
        expect(recs[0].dir).toBe(true);
        expect(recs[1].size).toBe(5);
        expect(recs[1].mtime).toBe(1700000000 * 1000);
        expect(recs[5].link).toBe('dir/a.txt');
    });

    it('opens .tar and .tar.gz and reads entry data', async () => {
        const tar = makeTar([{ name: 'a/b.txt', data: 'hello tar' }, { name: 'c.txt', data: 'second' }]);
        for (const [bytes, name, label] of [
            [tar, 'x.tar', 'TAR'],
            [gzipSync(tar), 'x.tar.gz', 'TAR.GZ'],
        ] as const) {
            const a = await openArchive(bytes, name);
            expect(a.label).toBe(label);
            const e = a.entries.find((x) => x.path === 'a/b.txt')!;
            expect(text(await a.read(e))).toBe('hello tar');
        }
    });

    it('stops gracefully at a corrupt header', () => {
        const tar = makeTar([{ name: 'ok.txt', data: 'ok' }, { name: 'bad.txt', data: 'bad' }]);
        tar[1024 + 10] ^= 0xff; // corrupt second header
        const warnings: string[] = [];
        const recs = readTar(tar, warnings);
        expect(recs.map((r) => r.rawPath)).toEqual(['ok.txt']);
        expect(warnings.length).toBe(1);
    });

    it('maps unity packages to asset paths', async () => {
        const g1 = '0123456789abcdef0123456789abcdef';
        const g2 = 'fedcba9876543210fedcba9876543210';
        const tar = makeTar([
            { name: `${g1}/asset`, data: 'class Player {}' },
            { name: `${g1}/asset.meta`, data: 'guid: x' },
            { name: `${g1}/pathname`, data: 'Assets/Scripts/Player.cs\n00' },
            { name: `${g2}/pathname`, data: 'Assets/Scripts' },
        ]);
        const a = await openArchive(gzipSync(tar), 'pkg.unitypackage');
        expect(a.format).toBe('unitypackage');
        const paths = a.entries.map((e) => e.path).sort();
        expect(paths).toEqual(['Assets/Scripts', 'Assets/Scripts/Player.cs']);
        expect(text(await a.read(a.entries.find((e) => e.path.endsWith('Player.cs'))!))).toBe('class Player {}');
    });

    it('opens a plain .gz as a single entry', async () => {
        const a = await openArchive(gzipSync(strToU8('just text')), 'notes.txt.gz');
        expect(a.format).toBe('gzip');
        expect(a.entries[0].path).toBe('notes.txt');
        expect(text(await a.read(a.entries[0]))).toBe('just text');
    });
});

describe('tree', () => {
    const e = (path: string, size = 10, dir = false): ArchiveEntry => ({
        path,
        rawPath: path,
        dir,
        size,
        csize: Math.round(size / 2),
        mtime: null,
        crc: null,
        method: 'Deflate',
        encrypted: false,
        ref: { kind: 'whole' },
    });

    it('invents missing folders and aggregates sizes', () => {
        const root = buildTree([e('b.txt', 5), e('src/z.ts', 100), e('src/a/x.ts', 20), e('docs', 0, true)]);
        expect(root.children.map((c) => c.name).sort()).toEqual(['b.txt', 'docs', 'src']);
        const idx = indexTree(root);
        const src = idx.get('src')!;
        expect(src.dir).toBe(true);
        expect(src.size).toBe(120);
        expect(src.files).toBe(2);
        expect(idx.get('src/a')!.parent).toBe(src);
        expect(root.size).toBe(125);
        expect(collectFiles(src).map((n) => n.path).sort()).toEqual(['src/a/x.ts', 'src/z.ts']);
    });

    it('keeps duplicate paths as distinct nodes', () => {
        const root = buildTree([e('a.txt'), e('a.txt')]);
        expect(root.children.map((c) => c.key)).toEqual(['a.txt', 'a.txt#2']);
    });

    it('sorts folders first, naturally, and by size', () => {
        const root = buildTree([e('file10.txt', 1), e('file2.txt', 50), e('zdir/x', 1)]);
        sortTree(root, 'name', false);
        expect(root.children.map((c) => c.name)).toEqual(['zdir', 'file2.txt', 'file10.txt']);
        sortTree(root, 'size', true);
        expect(root.children.map((c) => c.name)).toEqual(['zdir', 'file2.txt', 'file10.txt']);
        sortTree(root, 'size', false);
        expect(root.children.map((c) => c.name)).toEqual(['zdir', 'file10.txt', 'file2.txt']);
    });

    it('flattens by expansion state and filters with ancestors', () => {
        const root = buildTree([e('src/a/x.ts'), e('src/b.ts'), e('readme.md')]);
        sortTree(root, 'name', false);
        expect(flattenTree(root, new Set()).map((r) => r.node.path)).toEqual(['src', 'readme.md']);
        const rows = flattenTree(root, new Set(['src']));
        expect(rows.map((r) => [r.node.path, r.depth])).toEqual([
            ['src', 0],
            ['src/a', 1],
            ['src/b.ts', 1],
            ['readme.md', 0],
        ]);
        expect(flattenTree(root, new Set(), 'X.TS').map((r) => r.node.path)).toEqual(['src', 'src/a', 'src/a/x.ts']);
        expect(flattenTree(root, new Set(), 'src/b').map((r) => r.node.path)).toEqual(['src', 'src/b.ts']);
    });

    it('handles 20k entries quickly', () => {
        const many = Array.from({ length: 20000 }, (_, i) => e(`d${i % 50}/sub${i % 7}/file${i}.txt`));
        const t0 = performance.now();
        const root = buildTree(many);
        sortTree(root, 'name', false);
        const rows = flattenTree(root, new Set(indexTree(root).keys()));
        expect(rows.length).toBe(20000 + 50 + 350);
        expect(performance.now() - t0).toBeLessThan(1500);
    });
});
