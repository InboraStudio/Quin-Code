/**
 * Typed access to the preload bridge (`window.quin`).
 * When running outside Electron (browser preview, tests) an in-memory mock is used,
 * so the UI is always renderable.
 */

export type Unsubscribe = () => void;
export type Platform = 'win32' | 'darwin' | 'linux';

export interface AppInfo {
    platform: Platform;
    version: string;
    electron: string;
    chrome: string;
    node: string;
    userData: string;
    home: string;
    nativeModule: boolean;
}

export interface LaunchRequest {
    newWindow: boolean;
    folder?: string;
    file?: string;
    line?: number;
    column?: number;
}

export interface DirEntry {
    name: string;
    path: string;
    isDirectory: boolean;
    isSymlink: boolean;
}

export type ReadTextResult =
    | { ok: true; content: string; size: number; mtime: number; eol: 'LF' | 'CRLF'; bom: boolean }
    | { ok: false; reason: 'too-large' | 'binary'; size: number };

export interface FsChange {
    type: 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir';
    path: string;
}

export interface RecentEntry {
    path: string;
    kind: 'folder' | 'file';
    openedAt: number;
}

export interface SearchOptions {
    mode?: 'all' | 'files' | 'symbols' | 'content';
    caseSensitive?: boolean;
    wholeWord?: boolean;
    regex?: boolean;
    include?: string[];
    exclude?: string[];
    maxResults?: number;
}

export interface SearchResult {
    resultType: 'file' | 'symbol' | 'content';
    path: string;
    relativePath: string;
    name: string;
    score: number;
    line?: number;
    column?: number;
    preview?: string;
    kind?: string;
    matchStart?: number;
    matchEnd?: number;
}

export interface ShellInfo {
    id: string;
    name: string;
    path: string;
    args: string[];
}

// Disassembly service (main process, iced-x86). Types are shared with electron/disasm.
import type { DisasmAnalysis, DisasmAnnotations, DisasmFunctionGraph, DisasmInfo, DisasmPseudocode, DisasmStrings, DisasmXref } from '../../../electron/disasm/types';
export type { DisasmAnalysis, DisasmAnnotations, DisasmArch, DisasmBlock, DisasmEdge, DisasmFunction, DisasmFunctionGraph, DisasmInfo, DisasmInstruction, DisasmPseudocode, DisasmSection, DisasmStrings, DisasmXref, EdgeKind, InfoExport, InfoField, InfoGroup, InfoImport, InfoResource, InfoRow, InfoSection, InfoString, InfoType, InstructionKind, PseudoLine } from '../../../electron/disasm/types';

export type DiscordStatus = 'disabled' | 'connecting' | 'connected' | 'unavailable';

export interface QuinAPI {
    app: {
        info(): Promise<AppInfo>;
        launchRequest(): Promise<LaunchRequest | null>;
        onLaunch(cb: (req: LaunchRequest) => void): Unsubscribe;
        onCommand(cb: (command: string) => void): Unsubscribe;
        onCloseRequested(cb: () => void): Unsubscribe;
        confirmClose(): void;
        cancelClose(): void;
        setTheme(theme: 'dark' | 'light'): Promise<void>;
        systemTheme(): Promise<'dark' | 'light'>;
        droppedPaths(): string[];
    };
    window: {
        newWindow(): Promise<void>;
        close(): Promise<void>;
        minimize(): Promise<void>;
        toggleMaximize(): Promise<void>;
        isMaximized(): Promise<boolean>;
        onMaximizeChange(cb: (maximized: boolean) => void): Unsubscribe;
        toggleFullScreen(): Promise<void>;
        toggleDevTools(): Promise<void>;
        reload(): Promise<void>;
        setZoom(factor: number): void;
        getZoom(): number;
    };
    dialog: {
        openFolder(): Promise<string | null>;
        openFiles(opts?: { filters?: { name: string; extensions: string[] }[]; title?: string; multi?: boolean }): Promise<string[]>;
        saveAs(opts?: { defaultPath?: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null>;
    };
    workspace: {
        open(root: string): Promise<{ path: string; name: string }>;
        close(): Promise<void>;
    };
    fs: {
        readDir(dir: string): Promise<DirEntry[]>;
        stat(p: string): Promise<{ exists: boolean; isDirectory: boolean; size: number; mtime: number }>;
        readText(p: string, opts?: { force?: boolean; limit?: number }): Promise<ReadTextResult>;
        readBinary(p: string, opts?: { limit?: number; head?: boolean }): Promise<Uint8Array>;
        writeText(p: string, content: string, opts?: { eol?: 'LF' | 'CRLF'; bom?: boolean }): Promise<{ mtime: number; size: number }>;
        writeBinary(p: string, data: Uint8Array | ArrayBuffer): Promise<{ size: number }>;
        writeDataUrl(p: string, dataUrl: string): Promise<void>;
        createFile(dir: string, name: string): Promise<string>;
        createFolder(dir: string, name: string): Promise<string>;
        rename(p: string, newName: string): Promise<string>;
        move(p: string, destDir: string): Promise<string>;
        copy(p: string, destDir: string): Promise<string>;
        delete(p: string, opts?: { permanent?: boolean }): Promise<void>;
        onChanged(cb: (e: { root: string; changes: FsChange[] }) => void): Unsubscribe;
    };
    shell: {
        reveal(p: string): Promise<void>;
        openPath(p: string): Promise<void>;
        openExternal(url: string): Promise<boolean>;
    };
    settings: {
        load(): Promise<Record<string, unknown>>;
        save(value: Record<string, unknown>): Promise<void>;
        path(): Promise<string>;
        onChanged(cb: (value: Record<string, unknown>) => void): Unsubscribe;
    };
    recents: {
        list(): Promise<RecentEntry[]>;
        add(p: string, kind: 'file' | 'folder'): Promise<RecentEntry[]>;
        remove(p: string): Promise<RecentEntry[]>;
        clear(): Promise<RecentEntry[]>;
    };
    session: {
        get(): Promise<{ workspace: string | null; layout?: unknown }>;
        set(session: { workspace: string | null; layout?: unknown }): Promise<void>;
    };
    search: {
        index(workspace: string): Promise<{ native: boolean; files: number }>;
        query(workspace: string, query: string, options?: SearchOptions): Promise<SearchResult[]>;
        dropIndex(workspace: string): Promise<void>;
    };
    system: {
        stats(): Promise<{ memTotal: number; memUsed: number; memPercent: number; cpuPercent: number }>;
        lineCount(workspace: string): Promise<number>;
    };
    terminal: {
        shells(): Promise<{ shells: ShellInfo[]; defaultId: string }>;
        create(opts: { id: string; cwd?: string; shellId?: string; cols?: number; rows?: number }): Promise<{ ok: true; mode: 'pty' | 'pipe'; shell: ShellInfo; cwd: string } | { ok: false; error: string }>;
        write(id: string, data: string): void;
        resize(id: string, cols: number, rows: number): void;
        kill(id: string): Promise<void>;
        onData(cb: (e: { id: string; data: string }) => void): Unsubscribe;
        onExit(cb: (e: { id: string; code?: number }) => void): Unsubscribe;
    };
    disasm: {
        analyze(p: string): Promise<DisasmAnalysis>;
        function(p: string, address: number): Promise<DisasmFunctionGraph>;
        pseudocode(p: string, address: number): Promise<DisasmPseudocode>;
        info(p: string): Promise<DisasmInfo>;
        strings(p: string, minLen: number): Promise<DisasmStrings>;
        xrefs(p: string, address: number): Promise<DisasmXref[]>;
        annotations(p: string): Promise<DisasmAnnotations>;
        annotate(p: string, change: { address: number; name?: string | null; comment?: string | null }): Promise<DisasmAnnotations>;
    };
    discord: {
        enable(): Promise<DiscordStatus>;
        disable(): Promise<void>;
        status(): Promise<DiscordStatus>;
        setActivity(activity: Record<string, string | undefined> | null): Promise<void>;
        onStatus(cb: (status: DiscordStatus) => void): Unsubscribe;
    };
}

declare global {
    interface Window {
        quin?: QuinAPI;
    }
}

import { createMockApi } from './api-mock';

export const isElectron = typeof window !== 'undefined' && !!window.quin;
export const api: QuinAPI = (typeof window !== 'undefined' && window.quin) || createMockApi();
