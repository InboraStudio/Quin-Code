import { describe, it, expect } from 'vitest';
import { basename, dirname, extname, join, isWithin, rebase, relative } from '../src/ui/lib/paths';

describe('ui/lib/paths', () => {
    it('handles posix and windows separators', () => {
        expect(basename('/a/b/c.ts')).toBe('c.ts');
        expect(basename('C:\\proj\\src\\main.ts')).toBe('main.ts');
        expect(dirname('/a/b/c.ts')).toBe('/a/b');
        expect(dirname('C:\\proj\\main.ts')).toBe('C:\\proj');
        expect(dirname('C:\\main.ts')).toBe('C:\\');
        expect(dirname('/file')).toBe('/');
    });
    it('extname is lowercase without dot and ignores dotfiles', () => {
        expect(extname('Model.GLB')).toBe('glb');
        expect(extname('.gitignore')).toBe('');
        expect(extname('archive.tar.gz')).toBe('gz');
    });
    it('join keeps the separator of the base', () => {
        expect(join('/a/', 'b', '/c')).toBe('/a/b/c');
        expect(join('C:\\a', 'b')).toBe('C:\\a\\b');
    });
    it('isWithin does not match sibling prefixes', () => {
        expect(isWithin('/a/b/c', '/a/b')).toBe(true);
        expect(isWithin('/a/b', '/a/b')).toBe(true);
        expect(isWithin('/a/bc', '/a/b')).toBe(false);
        expect(isWithin('c:\\Proj\\x', 'C:\\proj')).toBe(true);
    });
    it('rebase and relative', () => {
        expect(rebase('/a/b/c.ts', '/a/b', '/a/z')).toBe('/a/z/c.ts');
        expect(relative('/a', '/a/b/c.ts')).toBe('b/c.ts');
    });
});
