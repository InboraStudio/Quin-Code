import { describe, it, expect, vi } from 'vitest';
import * as path from 'path';
import * as os from 'os';

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, shell: { openExternal: vi.fn() } }));

const sec = await import('../electron/security');

describe('security guard', () => {
    const root = path.join(os.tmpdir(), 'qc-root');
    sec.grantRoot(root);
    it('allows paths inside granted roots only', () => {
        expect(sec.isAllowed(path.join(root, 'a', 'b.txt'))).toBe(true);
        expect(sec.isAllowed(root)).toBe(true);
        expect(sec.isAllowed(root + '-evil/x')).toBe(false);
        expect(sec.isAllowed(path.join(root, '..', 'other'))).toBe(false);
        expect(sec.isAllowed('relative/path')).toBe(false);
        expect(sec.isAllowed(path.join(root, 'x\0y'))).toBe(false);
        expect(() => sec.guard('/etc/passwd')).toThrow(/Access denied/);
    });
    it('validates names', () => {
        expect(sec.validateName(' file.ts ')).toBe('file.ts');
        expect(sec.validateName('src/utils/a.ts')).toBe('src/utils/a.ts');
        expect(() => sec.validateName('..')).toThrow();
        expect(() => sec.validateName('a/../../b')).toThrow();
        expect(() => sec.validateName('bad\0name')).toThrow();
        expect(() => sec.validateName('')).toThrow();
    });
    it('only opens web and mail URLs', async () => {
        expect(await sec.openExternalSafe('file:///etc/passwd')).toBe(false);
        expect(await sec.openExternalSafe('javascript:alert(1)')).toBe(false);
        expect(await sec.openExternalSafe('https://example.com')).toBe(true);
    });
});
