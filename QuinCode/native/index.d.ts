/* tslint:disable */
/* eslint-disable */

/* Type definitions for quincode_native.node (napi-rs). Keep in sync with src/. */

// ---------------------------------------------------------------------------
// Workspace search (src/search/api.rs)
// ---------------------------------------------------------------------------

export interface SearchOptions {
  /** "all" (default) | "files" | "symbols" | "content". In "all", `@foo` = symbols, `#foo` = content. */
  mode?: string
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
  /** Glob patterns relative to the workspace root; `src` / `src/` also match everything below. */
  include?: Array<string>
  exclude?: Array<string>
  /** Default 500. */
  maxResults?: number
}

export interface SearchResult {
  /** "file" | "symbol" | "content" */
  resultType: string
  /** Absolute path, native separators. */
  path: string
  /** Relative to the workspace root, always "/" separators. */
  relativePath: string
  /** File name (file/content results) or symbol name (symbol results). */
  name: string
  /** Higher is better. Content results are 1.0 and ordered by path, then line. */
  score: number
  /** 1-based line. */
  line?: number
  /** 1-based column in UTF-16 code units (Monaco column). */
  column?: number
  /** Content results: trimmed line text, max 240 chars, windowed (with "…") to keep the match visible. */
  preview?: string
  /** Symbol results: lowercase kind (function, method, class, interface, struct, enum, trait, type, constant, variable, module, signal, macro). */
  kind?: string
  /** UTF-16 offsets into `preview`: `preview.slice(matchStart, matchEnd)` is the match. */
  matchStart?: number
  matchEnd?: number
}

/** Build (or load from disk cache + refresh by mtime) the index. Runs off the main thread. Resolves to the file count. */
export function indexWorkspace(workspace: string): Promise<number>
/** Search; builds the index first if needed. Runs off the main thread. Empty query -> []. Rejects on invalid regex/glob. */
export function searchWorkspace(workspace: string, query: string, options?: SearchOptions | undefined | null): Promise<Array<SearchResult>>
/** Re-analyse one file (create/change). No-op if the workspace isn't indexed. */
export function updateIndexedFile(workspace: string, filePath: string): void
/** Remove a file or a directory subtree from the index. */
export function removeIndexedFile(workspace: string, filePath: string): void
/** Drop the in-memory index (disk cache kept). */
export function dropIndex(workspace: string): void

// ---------------------------------------------------------------------------
// System stats (src/system_stats.rs)
// ---------------------------------------------------------------------------

export interface SystemStats {
  /** Global CPU usage percent (0-100), delta since the previous call (first call may be ~0). */
  cpuUsage: number
  /** Bytes (plain JS numbers, not BigInt). */
  totalMemory: number
  usedMemory: number
  freeMemory: number
}
export function getSystemStats(): SystemStats

// ---------------------------------------------------------------------------
// File system helpers (src/file_system.rs)
// ---------------------------------------------------------------------------

export interface FileNode {
  name: string
  path: string
  isDirectory: boolean
  children?: Array<FileNode>
  expanded?: boolean
}

export interface FastSearchOptions {
  maxDepth?: number
  caseSensitive?: boolean
  includeHidden?: boolean
  fileExtensions?: Array<string>
}

/** Directory tree; unreadable subdirectories appear empty instead of failing. */
export function readDirectoryTree(path: string, maxDepth?: number | undefined | null): Array<FileNode>
/** File-name regex search (gitignore aware). */
export function fastSearch(directory: string, pattern: string, options?: FastSearchOptions | undefined | null): Array<string>
/** Count files (unreadable entries skipped). */
export function countFiles(directory: string, maxDepth?: number | undefined | null): number
