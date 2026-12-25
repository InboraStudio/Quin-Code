import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { parseArgv, parseProtocolUrl, hasTarget } from '../electron/cli';

let dir: string;
let file: string;

beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-cli-'));
    file = path.join(dir, 'main.ts');
    fs.writeFileSync(file, '');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('parseArgv', () => {
    it('skips the app path when running as default app and ignores switches', () => {
        const r = parseArgv(['electron', '.', '--inspect', dir], '/', true);
        expect(r.folder).toBe(dir);
        expect(r.file).toBeUndefined();
    });
    it('resolves relative paths against cwd and parses :line:col', () => {
        const r = parseArgv(['QuinCode.exe', 'main.ts:12:4'], dir, false);
        expect(r).toMatchObject({ file: file, line: 12, column: 4 });
    });
    it('supports --new-window', () => {
        expect(parseArgv(['QuinCode', '-n'], dir, false)).toEqual({ newWindow: true });
        expect(hasTarget(parseArgv(['QuinCode', '-n'], dir, false))).toBe(false);
    });
    it('decodes file:// URIs passed by Linux desktop environments', () => {
        const uri = `file://${file}`;
        expect(parseArgv(['quincode', uri], dir, false)).toMatchObject({ file });
    });
});

describe('parseProtocolUrl', () => {
    it('opens absolute files with line numbers', () => {
        const r = parseProtocolUrl(`quincode://open?path=${encodeURIComponent(file)}&line=5`);
        expect(r).toMatchObject({ file, line: 5, fromProtocol: true });
    });
    it('rejects relative paths and garbage', () => {
        expect(hasTarget(parseProtocolUrl('quincode://open?path=../etc/passwd'))).toBe(false);
        expect(hasTarget(parseProtocolUrl('quincode://%%%'))).toBe(false);
    });
});
