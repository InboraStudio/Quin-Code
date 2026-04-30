// Path Utilities - Centralized path manipulation functions
// Replaces scattered path.split(/[/\\]/).pop() patterns throughout codebase

/**
 * Extract filename from a file path (cross-platform)
 */
export function getFileName(filePath: string): string {
    return filePath.split(/[/\\]/).pop() || filePath;
}

/**
 * Extract file extension from a file path (lowercase, without dot)
 */
export function getFileExtension(filePath: string): string {
    const fileName = getFileName(filePath);
    const lastDot = fileName.lastIndexOf('.');
    return lastDot > 0 ? fileName.slice(lastDot + 1).toLowerCase() : '';
}

/**
 * Extract directory path from a file path
 */
export function getDirectory(filePath: string): string {
    const normalized = filePath.replace(/\\/g, '/');
    const lastSlash = normalized.lastIndexOf('/');
    return lastSlash > 0 ? normalized.slice(0, lastSlash) : '';
}

/**
 * Check if path has a specific extension (case-insensitive)
 */
export function hasExtension(filePath: string, ...extensions: string[]): boolean {
    const ext = getFileExtension(filePath);
    return extensions.some(e => e.toLowerCase() === ext);
}

/**
 * Join path segments (cross-platform)
 */
export function joinPath(...segments: string[]): string {
    return segments
        .filter(Boolean)
        .join('/')
        .replace(/\/+/g, '/');
}

/**
 * Check if one path is a child of another
 */
export function isChildPath(parentPath: string, childPath: string): boolean {
    const normalizedParent = parentPath.replace(/\\/g, '/').toLowerCase();
    const normalizedChild = childPath.replace(/\\/g, '/').toLowerCase();
    return normalizedChild.startsWith(normalizedParent + '/');
}
