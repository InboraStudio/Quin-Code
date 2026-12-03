import { describe, it, expect } from 'vitest';
import { fuzzy } from '../src/ui/lib/fuzzy';
import { matchesAny, globToRegExp } from '../src/ui/lib/glob';

describe('fuzzy', () => {
    it('matches subsequences and ranks word starts higher', () => {
        expect(fuzzy('xyz', 'player.ts')).toBeNull();
        const a = fuzzy('pl', 'player.ts')!;
        const b = fuzzy('pl', 'sample.ts')!;
        expect(a.score).toBeGreaterThan(b.score);
        expect(fuzzy('gs', 'GameState.ts')!.indices).toEqual([0, 4]);
    });
});

describe('glob', () => {
    it('supports ** * ? and braces', () => {
        expect(globToRegExp('**/*.min.js').test('a/b/c.min.js')).toBe(true);
        expect(globToRegExp('**/*.min.js').test('c.min.js')).toBe(true);
        expect(globToRegExp('src/*.ts').test('src/a/b.ts')).toBe(false);
        expect(globToRegExp('*.{png,jpg}').test('x.jpg')).toBe(true);
        expect(matchesAny('assets/.DS_Store', ['**/.DS_Store'])).toBe(true);
        expect(matchesAny('src\\main.ts', ['**/*.map'])).toBe(false);
    });
});
