/**
 * Disassembly IPC (x86/x64 via iced-x86, which only runs in Node). Every path goes through
 * `guard()` like the file-system handlers.
 */
import { ipcMain } from 'electron';
import { analyzeFile, functionGraph } from '../disasm';
import { guard } from '../security';

export function registerDisasmIpc() {
    ipcMain.handle('disasm:analyze', (_e, p: string) => analyzeFile(guard(p)));
    ipcMain.handle('disasm:function', (_e, p: string, address: number) => functionGraph(guard(p), Number(address)));
}
