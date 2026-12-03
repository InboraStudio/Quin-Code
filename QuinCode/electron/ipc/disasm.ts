/**
 * Disassembly IPC (x86/x64 via iced-x86, which only runs in Node). Every path goes through
 * `guard()` like the file-system handlers. Annotations live in the app's data folder.
 */
import { app, ipcMain } from 'electron';
import * as path from 'path';
import { analyzeFile, annotate, fileInfo, fileStrings, fileXrefs, functionGraph, getAnnotations, pseudocode, setAnnotationsDir } from '../disasm';
import { guard } from '../security';

export function registerDisasmIpc() {
    setAnnotationsDir(path.join(app.getPath('userData'), 'disasm-annotations'));
    ipcMain.handle('disasm:analyze', (_e, p: string) => analyzeFile(guard(p)));
    ipcMain.handle('disasm:function', (_e, p: string, address: number) => functionGraph(guard(p), Number(address)));
    ipcMain.handle('disasm:pseudocode', (_e, p: string, address: number) => pseudocode(guard(p), Number(address)));
    ipcMain.handle('disasm:info', (_e, p: string) => fileInfo(guard(p)));
    ipcMain.handle('disasm:strings', (_e, p: string, minLen: number) => fileStrings(guard(p), Number(minLen)));
    ipcMain.handle('disasm:xrefs', (_e, p: string, address: number) => fileXrefs(guard(p), Number(address)));
    ipcMain.handle('disasm:annotations', (_e, p: string) => getAnnotations(guard(p)));
    ipcMain.handle('disasm:annotate', (_e, p: string, change: { address: number; name?: string | null; comment?: string | null }) => {
        const c = change && typeof change === 'object' ? change : { address: NaN };
        return annotate(guard(p), {
            address: Number(c.address),
            name: typeof c.name === 'string' || c.name === null ? c.name : undefined,
            comment: typeof c.comment === 'string' || c.comment === null ? c.comment : undefined,
        });
    });
}
