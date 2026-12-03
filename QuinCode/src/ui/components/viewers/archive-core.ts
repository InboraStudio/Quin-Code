/**
 * Archive reading for the archive viewer: ZIP (incl. zip64, self-extracting prefixes), TAR
 * (ustar / pax / GNU long names), GZIP (single files and .tar.gz) and Unity packages.
 *
 * Only the directory is parsed when an archive is opened; entry data is decompressed on demand
 * through `Archive.read()`. This module is UI-free (and has no `@/` imports) so it can be unit-tested.
 */
import { gunzip, gunzipSync, inflate, inflateSync } from 'fflate';
import { viewerKind } from '../../lib/file-types';

// ---------------------------------------------------------------- types

export type ArchiveFormat = 'zip' | 'tar' | 'gzip' | 'unitypackage';

export type EntryRef =
    | { kind: 'zip'; methodId: number; localOffset: number; flags: number }
    | { kind: 'slice'; offset: number; length: number }
    | { kind: 'whole' };

export interface ArchiveEntry {
    /** Normalised, `/`-separated path without leading/trailing slashes. */
    path: string;
    /** Path exactly as stored in the archive. */
    rawPath: string;
    dir: boolean;
    /** Uncompressed size in bytes. */
    size: number;
    /** Stored (compressed) size in bytes. */
    csize: number;
    /** Modification time, ms since epoch. */
    mtime: number | null;
    crc: number | null;
    /** Human-readable compression method ("Deflate", "Stored", …). */
    method: string;
    encrypted: boolean;
    /** When set, the entry cannot be read and this explains why. */
    unsupported?: string;
    /** Symlink target (tar / unix zip). */
    link?: string;
    ref: EntryRef;
}

export interface Archive {
    format: ArchiveFormat;
    /** Display label: "ZIP", "TAR.GZ", "Unity package", … */
    label: string;
    entries: ArchiveEntry[];
    comment?: string;
    zip64?: boolean;
    /** Non-fatal problems found while reading the directory. */
    warnings: string[];
    /** Size of the archive file itself. */
    byteLength: number;
    read(entry: ArchiveEntry): Promise<Uint8Array>;
}

/** An error with a short, friendly title and an explanatory detail. */
export class ArchiveError extends Error {
    constructor(
        public title: string,
        detail: string,
    ) {
        super(detail);
        this.name = 'ArchiveError';
    }
}

// ---------------------------------------------------------------- small helpers

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 0x100000000;

const utf8 = new TextDecoder('utf-8');
const utf8Strict = new TextDecoder('utf-8', { fatal: true });

// IBM code page 437 (the legacy ZIP filename encoding), upper half.
const CP437_HIGH =
    'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

function decodeName(bytes: Uint8Array, isUtf8: boolean): string {
    if (isUtf8) return utf8.decode(bytes);
    let ascii = true;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 0x80) ascii = false;
    if (ascii) return String.fromCharCode(...bytes);
    // Many tools write UTF-8 without setting the flag; prefer it when it decodes cleanly.
    try {
        return utf8Strict.decode(bytes);
    } catch {
        let s = '';
        for (let i = 0; i < bytes.length; i++) s += bytes[i] < 0x80 ? String.fromCharCode(bytes[i]) : CP437_HIGH[bytes[i] - 0x80];
        return s;
    }
}

let CRC_TABLE: Uint32Array | null = null;
export function crc32(data: Uint8Array): number {
    if (!CRC_TABLE) {
        CRC_TABLE = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            CRC_TABLE[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(time: number, date: number): number | null {
    if (!date) return null;
    const d = new Date(((date >> 9) & 0x7f) + 1980, ((date >> 5) & 0x0f) - 1, date & 0x1f, (time >> 11) & 0x1f, (time >> 5) & 0x3f, (time & 0x1f) * 2);
    const t = d.getTime();
    return Number.isFinite(t) ? t : null;
}

/** Normalises a stored path: `\` → `/`, drops empty, `.` and `..` segments (zip-slip safe). */
export function normalizeEntryPath(raw: string): string {
    return raw
        .replace(/\\/g, '/')
        .split('/')
        .filter((s) => s !== '' && s !== '.' && s !== '..')
        .join('/');
}

/** Last path segment of an archive path. */
export function entryBasename(p: string): string {
    const i = p.lastIndexOf('/');
    return i < 0 ? p : p.slice(i + 1);
}

/** Parent of an archive path ('' for top level). */
export function entryDirname(p: string): string {
    const i = p.lastIndexOf('/');
    return i < 0 ? '' : p.slice(0, i);
}

/** Resolves a relative reference (e.g. a Markdown image) against an archive path. */
export function resolveEntryPath(fromFile: string, href: string): string {
    const clean = href.split(/[?#]/)[0];
    const base = clean.startsWith('/') ? [] : entryDirname(fromFile).split('/').filter(Boolean);
    for (const seg of clean.replace(/\\/g, '/').split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') base.pop();
        else base.push(seg);
    }
    return base.join('/');
}

/** Makes a single path segment safe to create on any OS. */
export function safeFileName(name: string): string {
    // eslint-disable-next-line no-control-regex
    const s = name.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim();
    if (!s || s === '.' || s === '..') return '_';
    return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s) ? `_${s}` : s;
}

/** True when the file name looks like an archive the viewer can enter. */
export function isArchiveName(name: string): boolean {
    return viewerKind(name) === 'archive';
}

// ---------------------------------------------------------------- format detection

export type DetectedFormat = 'zip' | 'gzip' | 'tar' | 'rar' | '7z' | 'bzip2' | 'xz' | 'zstd' | 'lzh' | 'cab' | null;

function startsWith(b: Uint8Array, sig: number[], at = 0): boolean {
    if (b.length < at + sig.length) return false;
    for (let i = 0; i < sig.length; i++) if (b[at + i] !== sig[i]) return false;
    return true;
}

function looksLikeTar(b: Uint8Array): boolean {
    if (b.length < 512) return false;
    if (startsWith(b, [0x75, 0x73, 0x74, 0x61, 0x72], 257)) return true; // "ustar"
    return tarChecksumOk(b.subarray(0, 512));
}

export function detectFormat(b: Uint8Array): DetectedFormat {
    if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]) || startsWith(b, [0x50, 0x4b, 0x07, 0x08])) return 'zip';
    if (startsWith(b, [0x1f, 0x8b])) return 'gzip';
    if (startsWith(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return 'rar';
    if (startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7z';
    if (startsWith(b, [0x42, 0x5a, 0x68])) return 'bzip2';
    if (startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return 'xz';
    if (startsWith(b, [0x28, 0xb5, 0x2f, 0xfd])) return 'zstd';
    if (startsWith(b, [0x4d, 0x53, 0x43, 0x46])) return 'cab';
    if (startsWith(b, [0x2d, 0x6c, 0x68], 2)) return 'lzh';
    if (looksLikeTar(b)) return 'tar';
    // Self-extracting archives / APK signing blocks: the ZIP directory sits at the end.
    if (findEocd(b) >= 0) return 'zip';
    return null;
}

const UNSUPPORTED_FORMATS: Record<string, string> = {
    rar: 'RAR',
    '7z': '7-Zip',
    bzip2: 'bzip2',
    xz: 'XZ',
    zstd: 'Zstandard',
    lzh: 'LHA',
    cab: 'Cabinet',
};

// ---------------------------------------------------------------- decompression

/** Inflates raw deflate data, off the main thread for large inputs (falls back to sync). */
async function inflateRaw(data: Uint8Array, size: number): Promise<Uint8Array> {
    const sizeOk = size > 0 && size < 0x7fffffff;
    if (data.length > 256 * 1024) {
        try {
            return await new Promise<Uint8Array>((resolve, reject) => {
                inflate(data, sizeOk ? { size } : {}, (err, out) => (err ? reject(err) : resolve(out)));
            });
        } catch {
            /* workers unavailable: fall through */
        }
    }
    return inflateSync(data, sizeOk ? { out: new Uint8Array(size) } : undefined);
}

async function gunzipAll(data: Uint8Array): Promise<Uint8Array> {
    if (data.length > 256 * 1024) {
        try {
            return await new Promise<Uint8Array>((resolve, reject) => gunzip(data, (err, out) => (err ? reject(err) : resolve(out))));
        } catch {
            /* workers unavailable or bad data: the sync path reports real errors */
        }
    }
    return gunzipSync(data);
}

// ---------------------------------------------------------------- ZIP

const ZIP_METHODS: Record<number, string> = {
    0: 'Stored', 1: 'Shrunk', 2: 'Reduced', 3: 'Reduced', 4: 'Reduced', 5: 'Reduced', 6: 'Imploded', 8: 'Deflate', 9: 'Deflate64',
    10: 'PKWARE Imploding', 12: 'BZIP2', 14: 'LZMA', 18: 'IBM TERSE', 19: 'LZ77', 20: 'Zstandard', 93: 'Zstandard', 94: 'MP3',
    95: 'XZ', 96: 'JPEG', 97: 'WavPack', 98: 'PPMd', 99: 'AES',
};

/** Largest single entry we will decompress in memory. */
const MAX_ENTRY = 1536 * 1024 * 1024;

function findEocd(b: Uint8Array): number {
    const min = Math.max(0, b.length - 22 - 0xffff);
    for (let i = b.length - 22; i >= min; i--) {
        if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) {
            // Comment length must reach exactly to the end (guards against false matches in data).
            if (i + 22 + u16(b, i + 20) <= b.length) return i;
        }
    }
    return -1;
}

const corrupt = (detail: string) => new ArchiveError('This archive is damaged', detail);

export function parseZip(b: Uint8Array): Archive {
    const eocd = findEocd(b);
    if (eocd < 0 && startsWith(b, [0x50, 0x4b, 0x03, 0x04])) {
        const recovered = recoverZip(b);
        if (recovered) return recovered;
    }
    if (eocd < 0) {
        throw corrupt(
            startsWith(b, [0x50, 0x4b, 0x03, 0x04])
                ? 'The central directory at the end of the file is missing. The download was probably interrupted or the file is truncated.'
                : 'No ZIP central directory was found.',
        );
    }
    const warnings: string[] = [];
    const disk = u16(b, eocd + 4);
    const cdDisk = u16(b, eocd + 6);
    let total = u16(b, eocd + 10);
    let cdSize = u32(b, eocd + 12);
    let cdOffset = u32(b, eocd + 16);
    const commentLen = u16(b, eocd + 20);
    const comment = commentLen ? decodeName(b.subarray(eocd + 22, eocd + 22 + commentLen), false) : undefined;
    let dirEnd = eocd;
    let zip64 = false;

    if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff || disk === 0xffff) {
        const loc = eocd - 20;
        if (loc >= 0 && u32(b, loc) === 0x07064b50) {
            const z = u64(b, loc + 8);
            // The zip64 EOCD may also be shifted by a prefix; search just before the locator if needed.
            let at = z;
            if (u32(b, at) !== 0x06064b50) {
                at = -1;
                for (let i = loc - 56; i >= Math.max(0, loc - 56 - 4096); i--) {
                    if (u32(b, i) === 0x06064b50) {
                        at = i;
                        break;
                    }
                }
            }
            if (at < 0) throw corrupt('The zip64 end-of-directory record is missing.');
            zip64 = true;
            total = u64(b, at + 32);
            cdSize = u64(b, at + 40);
            cdOffset = u64(b, at + 48);
            dirEnd = at;
        }
    }
    if ((disk !== 0 && disk !== 0xffff) || (cdDisk !== 0 && cdDisk !== 0xffff)) {
        throw new ArchiveError('Split archives are not supported', 'This file is one part of a multi-volume (spanned) ZIP archive. Join the parts into a single file first.');
    }

    // Data prepended before the archive (SFX stubs) shifts every offset.
    const delta = dirEnd - (cdOffset + cdSize);
    if (delta < 0) throw corrupt('The central directory points outside the file. The archive is truncated or corrupt.');
    if (delta > 0) warnings.push(`${delta} bytes of data precede the archive (self-extracting stub or signature block).`);

    const entries: ArchiveEntry[] = [];
    let p = cdOffset + delta;
    const end = p + cdSize;
    for (let i = 0; i < total; i++) {
        if (p + 46 > b.length || u32(b, p) !== 0x02014b50) {
            warnings.push(`The directory ended early: read ${i} of ${total} entries.`);
            break;
        }
        const madeBy = u16(b, p + 4);
        const flags = u16(b, p + 8);
        let methodId = u16(b, p + 10);
        const time = u16(b, p + 12);
        const date = u16(b, p + 14);
        const crc = u32(b, p + 16);
        let csize = u32(b, p + 20);
        let size = u32(b, p + 24);
        const nameLen = u16(b, p + 28);
        const extraLen = u16(b, p + 30);
        const cmtLen = u16(b, p + 32);
        const extAttr = u32(b, p + 38);
        let localOffset = u32(b, p + 42);
        const nameBytes = b.subarray(p + 46, p + 46 + nameLen);
        let rawPath = decodeName(nameBytes, (flags & 0x800) !== 0);
        let mtime = dosDateTime(time, date);
        let aes = false;

        // Extra fields.
        let x = p + 46 + nameLen;
        const xEnd = x + extraLen;
        while (x + 4 <= xEnd) {
            const id = u16(b, x);
            const len = u16(b, x + 2);
            const d = x + 4;
            if (d + len > xEnd) break;
            if (id === 0x0001) {
                let q = d;
                if (size === 0xffffffff && q + 8 <= d + len) (size = u64(b, q)), (q += 8);
                if (csize === 0xffffffff && q + 8 <= d + len) (csize = u64(b, q)), (q += 8);
                if (localOffset === 0xffffffff && q + 8 <= d + len) (localOffset = u64(b, q)), (q += 8);
                zip64 = true;
            } else if (id === 0x7075 && len > 5) {
                // Info-ZIP Unicode path: only valid if the CRC matches the legacy name.
                if (u32(b, d + 1) === crc32(nameBytes)) rawPath = utf8.decode(b.subarray(d + 5, d + len));
            } else if (id === 0x5455 && len >= 5 && b[d] & 1) {
                mtime = u32(b, d + 1) * 1000;
            } else if (id === 0x9901 && len >= 7) {
                aes = true;
                methodId = u16(b, d + 5);
            }
            x = d + len;
        }

        const isUnix = madeBy >> 8 === 3;
        const unixMode = isUnix ? extAttr >>> 16 : 0;
        const dir = rawPath.endsWith('/') || rawPath.endsWith('\\') || ((extAttr & 0x10) !== 0 && size === 0) || (unixMode & 0xf000) === 0x4000;
        const encrypted = (flags & 1) !== 0 || aes;
        const method = aes ? `AES · ${ZIP_METHODS[methodId] ?? `method ${methodId}`}` : (ZIP_METHODS[methodId] ?? `Method ${methodId}`);
        let unsupported: string | undefined;
        if (encrypted) unsupported = 'This entry is password-protected. Encrypted ZIP entries can’t be previewed or extracted here.';
        else if (methodId !== 0 && methodId !== 8 && !dir)
            unsupported = `This entry uses ${ZIP_METHODS[methodId] ?? `compression method ${methodId}`} compression, which isn’t supported. Extract it with 7-Zip or another full-featured archiver.`;
        else if (size > MAX_ENTRY) unsupported = 'This entry is too large to decompress in memory.';

        entries.push({
            path: normalizeEntryPath(rawPath),
            rawPath,
            dir,
            size,
            csize,
            mtime,
            crc,
            method: dir ? '—' : method,
            encrypted,
            unsupported,
            ref: { kind: 'zip', methodId, localOffset: localOffset + delta, flags },
        });
        p += 46 + nameLen + extraLen + cmtLen;
        if (p > end + 4 && i < total - 1) {
            warnings.push('The directory is larger than declared.');
        }
    }

    const archive = parseZipEntries(b, entries, zip64);
    archive.comment = comment;
    archive.warnings.push(...warnings);
    return archive;
}

function parseZipEntries(b: Uint8Array, entries: ArchiveEntry[], zip64: boolean): Archive {
    const read = async (e: ArchiveEntry): Promise<Uint8Array> => {
        if (e.dir) return new Uint8Array(0);
        if (e.unsupported) throw new ArchiveError(e.encrypted ? 'Encrypted entry' : 'Can’t read this entry', e.unsupported);
        if (e.ref.kind !== 'zip') throw corrupt('Invalid entry reference.');
        const lo = e.ref.localOffset;
        if (lo + 30 > b.length || u32(b, lo) !== 0x04034b50) throw corrupt(`The local header of “${e.path}” is missing or damaged.`);
        const start = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
        if (start + e.csize > b.length) throw corrupt(`“${e.path}” extends past the end of the file. The archive is truncated.`);
        const data = b.subarray(start, start + e.csize);
        let out: Uint8Array;
        try {
            out = e.ref.methodId === 0 ? data.slice() : await inflateRaw(data, e.size);
        } catch (err) {
            throw corrupt(`“${e.path}” could not be decompressed (${err instanceof Error ? err.message : String(err)}).`);
        }
        if (e.crc != null && out.length === e.size && crc32(out) !== e.crc) {
            throw corrupt(`“${e.path}” failed its CRC check. The data is corrupt.`);
        }
        return out;
    };

    return { format: 'zip', label: zip64 ? 'ZIP64' : 'ZIP', entries, zip64, warnings: [], byteLength: b.length, read };
}

/**
 * Salvages a ZIP whose central directory is missing (truncated download) by walking the local
 * file headers from the start. Returns null when nothing usable is found.
 */
function recoverZip(b: Uint8Array): Archive | null {
    const entries: ArchiveEntry[] = [];
    let p = 0;
    let stopped = false;
    while (p + 30 <= b.length && u32(b, p) === 0x04034b50) {
        const flags = u16(b, p + 6);
        const methodId = u16(b, p + 8);
        const crc = u32(b, p + 14);
        let csize = u32(b, p + 18);
        let size = u32(b, p + 22);
        const nameLen = u16(b, p + 26);
        const extraLen = u16(b, p + 28);
        const rawPath = decodeName(b.subarray(p + 30, p + 30 + nameLen), (flags & 0x800) !== 0);
        let x = p + 30 + nameLen;
        const xEnd = x + extraLen;
        while (x + 4 <= xEnd) {
            const id = u16(b, x);
            const len = u16(b, x + 2);
            if (id === 0x0001 && len >= 16) {
                size = u64(b, x + 4);
                csize = u64(b, x + 12);
            }
            x += 4 + len;
        }
        const dataStart = p + 30 + nameLen + extraLen;
        // Sizes deferred to a data descriptor can't be known without the directory.
        if ((flags & 8) !== 0 && csize === 0 && !rawPath.endsWith('/')) {
            stopped = true;
            break;
        }
        if (dataStart + csize > b.length) {
            stopped = true;
            break;
        }
        const dir = rawPath.endsWith('/') || rawPath.endsWith('\\');
        const encrypted = (flags & 1) !== 0;
        let unsupported: string | undefined;
        if (encrypted) unsupported = 'This entry is password-protected. Encrypted ZIP entries can’t be previewed or extracted here.';
        else if (methodId !== 0 && methodId !== 8 && !dir) unsupported = `This entry uses ${ZIP_METHODS[methodId] ?? `compression method ${methodId}`} compression, which isn’t supported.`;
        entries.push({
            path: normalizeEntryPath(rawPath),
            rawPath,
            dir,
            size,
            csize,
            mtime: dosDateTime(u16(b, p + 10), u16(b, p + 12)),
            crc,
            method: dir ? '—' : (ZIP_METHODS[methodId] ?? `Method ${methodId}`),
            encrypted,
            unsupported,
            ref: { kind: 'zip', methodId, localOffset: p, flags },
        });
        p = dataStart + csize;
        if (flags & 8) p += u32(b, p) === 0x08074b50 ? 16 : 12;
    }
    if (!entries.length) return null;
    const archive = parseZipEntries(b, entries, false);
    archive.warnings.push(
        `The archive is damaged (no central directory). Recovered ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}${stopped ? '; the rest is unreadable' : ''}.`,
    );
    return archive;
}

// ---------------------------------------------------------------- TAR

function tarChecksumOk(h: Uint8Array): boolean {
    let stored = 0;
    let seen = false;
    for (let i = 148; i < 156; i++) {
        const c = h[i];
        if (c >= 0x30 && c <= 0x37) {
            stored = stored * 8 + (c - 0x30);
            seen = true;
        } else if (seen && (c === 0 || c === 0x20)) break;
    }
    if (!seen) return false;
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i];
    return sum === stored;
}

function cstr(h: Uint8Array, o: number, n: number): string {
    let e = o;
    while (e < o + n && h[e] !== 0) e++;
    return utf8.decode(h.subarray(o, e));
}

function tarNumber(h: Uint8Array, o: number, n: number): number {
    if (h[o] & 0x80) {
        // GNU base-256 (big endian, top bit is the marker).
        let v = h[o] & 0x7f;
        for (let i = 1; i < n; i++) v = v * 256 + h[o + i];
        return v;
    }
    let v = 0;
    for (let i = o; i < o + n; i++) {
        const c = h[i];
        if (c === 0) break;
        if (c === 0x20) {
            if (v) break;
            continue;
        }
        if (c < 0x30 || c > 0x37) break;
        v = v * 8 + (c - 0x30);
    }
    return v;
}

function parsePax(data: Uint8Array): Record<string, string> {
    const out: Record<string, string> = {};
    let p = 0;
    while (p < data.length) {
        let sp = p;
        while (sp < data.length && data[sp] !== 0x20) sp++;
        const len = parseInt(utf8.decode(data.subarray(p, sp)), 10);
        if (!Number.isFinite(len) || len <= 0) break;
        const rec = utf8.decode(data.subarray(sp + 1, p + len - 1));
        const eq = rec.indexOf('=');
        if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
        p += len;
    }
    return out;
}

export interface TarRecord {
    rawPath: string;
    dir: boolean;
    size: number;
    mtime: number | null;
    link?: string;
    offset: number;
    type: string;
}

/** Reads every header of an (uncompressed) tar stream. Pure and synchronous. */
export function readTar(b: Uint8Array, warnings: string[] = []): TarRecord[] {
    const out: TarRecord[] = [];
    let off = 0;
    let pax: Record<string, string> = {};
    let global: Record<string, string> = {};
    let longName: string | null = null;
    let longLink: string | null = null;
    while (off + 512 <= b.length) {
        const h = b.subarray(off, off + 512);
        let zero = true;
        for (let i = 0; i < 512; i++) {
            if (h[i] !== 0) {
                zero = false;
                break;
            }
        }
        if (zero) break;
        if (!tarChecksumOk(h)) {
            if (off === 0) throw new ArchiveError('Not a tar archive', 'The file does not start with a valid tar header.');
            warnings.push(`Stopped at a damaged header (offset ${off}); later entries are not shown.`);
            break;
        }
        const type = String.fromCharCode(h[156] || 0x30);
        const size = tarNumber(h, 124, 12);
        const dataOff = off + 512;
        const next = dataOff + Math.ceil(size / 512) * 512;
        if (dataOff + size > b.length) warnings.push(`“${cstr(h, 0, 100)}” is truncated.`);
        const data = b.subarray(dataOff, Math.min(b.length, dataOff + size));

        if (type === 'x') pax = { ...pax, ...parsePax(data) };
        else if (type === 'g') global = { ...global, ...parsePax(data) };
        else if (type === 'L') longName = cstr(data, 0, data.length);
        else if (type === 'K') longLink = cstr(data, 0, data.length);
        else {
            const magic = cstr(h, 257, 6);
            const isUstar = magic === 'ustar' && h[262] === 0; // POSIX; GNU writes "ustar  " and has no prefix field
            const prefix = isUstar ? cstr(h, 345, 155) : '';
            let name = cstr(h, 0, 100);
            if (prefix) name = `${prefix}/${name}`;
            const meta = { ...global, ...pax };
            if (longName != null) name = longName;
            if (meta.path) name = meta.path;
            const realSize = meta.size ? Number(meta.size) : size;
            const mtimeSec = meta.mtime ? Number(meta.mtime) : tarNumber(h, 136, 12);
            const link = meta.linkpath ?? longLink ?? (cstr(h, 157, 100) || undefined);
            const isDir = type === '5' || type === 'D' || (type === '0' && name.endsWith('/') && realSize === 0);
            const isFile = type === '0' || type === '\0' || type === '7' || type === '1' || type === '2';
            if (isDir || isFile) {
                out.push({
                    rawPath: name,
                    dir: isDir,
                    size: type === '1' || type === '2' ? 0 : realSize,
                    mtime: Number.isFinite(mtimeSec) && mtimeSec > 0 ? Math.round(mtimeSec * 1000) : null,
                    link: type === '1' || type === '2' ? link : undefined,
                    offset: dataOff,
                    type,
                });
            }
            pax = {};
            longName = null;
            longLink = null;
            if (meta.size && Number(meta.size) !== size) {
                off = dataOff + Math.ceil(Number(meta.size) / 512) * 512;
                continue;
            }
        }
        off = next;
    }
    return out;
}

const UNITY_GUID = /^[0-9a-f]{32}$/i;

function makeSliceRead(b: Uint8Array) {
    return async (e: ArchiveEntry): Promise<Uint8Array> => {
        if (e.dir) return new Uint8Array(0);
        if (e.unsupported) throw new ArchiveError('Can’t read this entry', e.unsupported);
        if (e.ref.kind !== 'slice') throw corrupt('Invalid entry reference.');
        return b.slice(e.ref.offset, Math.min(b.length, e.ref.offset + e.ref.length));
    };
}

/** True when tar records follow the Unity package layout (`<guid>/pathname`). */
export function isUnityLayout(records: TarRecord[]): boolean {
    let guidFiles = 0;
    for (const r of records) {
        const p = normalizeEntryPath(r.rawPath).split('/');
        if (p.length === 2 && UNITY_GUID.test(p[0]) && p[1] === 'pathname') guidFiles++;
        else if (p.length > 2 || (p.length === 2 && !UNITY_GUID.test(p[0]))) return false;
    }
    return guidFiles > 0;
}

/** Maps Unity's `<guid>/{asset,pathname,asset.meta}` layout to the real asset paths. */
export function unityEntries(b: Uint8Array, records: TarRecord[]): ArchiveEntry[] {
    const groups = new Map<string, Record<string, TarRecord>>();
    for (const r of records) {
        const [guid, file] = normalizeEntryPath(r.rawPath).split('/');
        if (!file) continue;
        let g = groups.get(guid);
        if (!g) groups.set(guid, (g = {}));
        g[file] = r;
    }
    const out: ArchiveEntry[] = [];
    for (const [guid, g] of groups) {
        const pn = g.pathname;
        if (!pn) continue;
        const pathname = utf8.decode(b.subarray(pn.offset, pn.offset + pn.size)).split('\n')[0].trim();
        const path = normalizeEntryPath(pathname) || guid;
        const asset = g.asset;
        out.push({
            path,
            rawPath: `${guid}/asset`,
            dir: !asset,
            size: asset?.size ?? 0,
            csize: asset?.size ?? 0,
            mtime: asset?.mtime ?? pn.mtime,
            crc: null,
            method: guid,
            encrypted: false,
            ref: asset ? { kind: 'slice', offset: asset.offset, length: asset.size } : { kind: 'whole' },
        });
    }
    return out;
}

export function parseTar(b: Uint8Array, opts: { compressedSize?: number; label?: string } = {}): Archive {
    const warnings: string[] = [];
    const records = readTar(b, warnings);
    const unity = isUnityLayout(records);
    let entries: ArchiveEntry[];
    if (unity) {
        entries = unityEntries(b, records);
    } else {
        entries = records.map((r) => ({
            path: normalizeEntryPath(r.rawPath),
            rawPath: r.rawPath,
            dir: r.dir,
            size: r.size,
            csize: r.size,
            mtime: r.mtime,
            crc: null,
            method: r.type === '2' ? 'Symlink' : r.type === '1' ? 'Hard link' : opts.compressedSize ? 'gzip' : 'Stored',
            encrypted: false,
            link: r.link,
            unsupported: r.type === '1' || r.type === '2' ? `This is a link to “${r.link ?? '?'}”; it has no content of its own.` : undefined,
            ref: { kind: 'slice', offset: r.offset, length: r.size },
        }));
    }
    return {
        format: unity ? 'unitypackage' : 'tar',
        label: unity ? 'Unity package' : (opts.label ?? 'TAR'),
        entries,
        warnings,
        byteLength: opts.compressedSize ?? b.length,
        read: makeSliceRead(b),
    };
}

// ---------------------------------------------------------------- GZIP

function gzipInfo(b: Uint8Array): { name: string | null; mtime: number | null } {
    const flags = b[3];
    const mtime = u32(b, 4);
    let p = 10;
    if (flags & 4) p += 2 + u16(b, 10);
    let name: string | null = null;
    if (flags & 8) {
        let e = p;
        while (e < b.length && b[e] !== 0) e++;
        name = decodeName(b.subarray(p, e), false);
    }
    return { name, mtime: mtime ? mtime * 1000 : null };
}

function stripGz(fileName: string): string {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.tgz')) return fileName.slice(0, -4) + '.tar';
    if (lower.endsWith('.gz')) return fileName.slice(0, -3);
    return fileName + '.out';
}

// ---------------------------------------------------------------- entry point

/** Opens an archive from its bytes. Throws `ArchiveError` with a friendly message on failure. */
export async function openArchive(bytes: Uint8Array, fileName: string): Promise<Archive> {
    const fmt = detectFormat(bytes);
    if (fmt && UNSUPPORTED_FORMATS[fmt]) {
        const label = UNSUPPORTED_FORMATS[fmt];
        throw new ArchiveError(
            `${label} archives aren’t supported`,
            `QuinCode can browse ZIP, TAR, GZIP and Unity packages. Extract this ${label} file with 7-Zip, The Unarchiver or a similar tool.`,
        );
    }
    if (fmt === 'zip') return parseZip(bytes);
    if (fmt === 'tar') return parseTar(bytes);
    if (fmt === 'gzip') {
        let raw: Uint8Array;
        try {
            raw = await gunzipAll(bytes);
        } catch (err) {
            throw corrupt(`The gzip stream could not be decompressed (${err instanceof Error ? err.message : String(err)}).`);
        }
        if (looksLikeTar(raw)) return parseTar(raw, { compressedSize: bytes.length, label: 'TAR.GZ' });
        const info = gzipInfo(bytes);
        const name = normalizeEntryPath(info.name ?? stripGz(fileName)) || 'data';
        const entry: ArchiveEntry = {
            path: name,
            rawPath: name,
            dir: false,
            size: raw.length,
            csize: bytes.length,
            mtime: info.mtime,
            crc: bytes.length >= 8 ? u32(bytes, bytes.length - 8) : null,
            method: 'Deflate',
            encrypted: false,
            ref: { kind: 'whole' },
        };
        return { format: 'gzip', label: 'GZIP', entries: [entry], warnings: [], byteLength: bytes.length, read: async () => raw.slice() };
    }
    if (bytes.length === 0) throw new ArchiveError('This archive is empty', 'The file has no content.');
    throw new ArchiveError('Not a recognised archive', 'The file content doesn’t match any supported archive format (ZIP, TAR, GZIP, Unity package). It may be corrupt or mislabelled.');
}

// ---------------------------------------------------------------- tree

export interface TreeNode {
    /** Unique key (normally the path). */
    key: string;
    path: string;
    name: string;
    dir: boolean;
    entry: ArchiveEntry | null;
    parent: TreeNode | null;
    children: TreeNode[];
    depth: number;
    /** Totals: own size for files, sum of descendants for folders. */
    size: number;
    csize: number;
    files: number;
    mtime: number | null;
}

/** Builds a folder tree from flat entries, inventing missing parent folders. */
export function buildTree(entries: ArchiveEntry[]): TreeNode {
    const root: TreeNode = { key: '', path: '', name: '', dir: true, entry: null, parent: null, children: [], depth: -1, size: 0, csize: 0, files: 0, mtime: null };
    const dirs = new Map<string, TreeNode>([['', root]]);
    const used = new Set<string>(['']);

    const uniqueKey = (k: string) => {
        if (!used.has(k)) {
            used.add(k);
            return k;
        }
        let n = 2;
        while (used.has(`${k}#${n}`)) n++;
        const key = `${k}#${n}`;
        used.add(key);
        return key;
    };

    const ensureDir = (path: string): TreeNode => {
        const existing = dirs.get(path);
        if (existing) return existing;
        const parent = ensureDir(entryDirname(path));
        const node: TreeNode = {
            key: uniqueKey(path),
            path,
            name: entryBasename(path),
            dir: true,
            entry: null,
            parent,
            children: [],
            depth: parent.depth + 1,
            size: 0,
            csize: 0,
            files: 0,
            mtime: null,
        };
        parent.children.push(node);
        dirs.set(path, node);
        return node;
    };

    for (const e of entries) {
        if (!e.path) continue;
        if (e.dir) {
            const d = ensureDir(e.path);
            d.entry = e;
            d.mtime = e.mtime;
            continue;
        }
        const parent = ensureDir(entryDirname(e.path));
        parent.children.push({
            key: uniqueKey(e.path),
            path: e.path,
            name: entryBasename(e.path),
            dir: false,
            entry: e,
            parent,
            children: [],
            depth: parent.depth + 1,
            size: e.size,
            csize: e.csize,
            files: 1,
            mtime: e.mtime,
        });
    }

    const total = (n: TreeNode) => {
        if (!n.dir) return;
        let size = 0;
        let csize = 0;
        let files = 0;
        let mtime = n.mtime;
        for (const c of n.children) {
            total(c);
            size += c.size;
            csize += c.csize;
            files += c.files;
            if (c.mtime != null && (mtime == null || c.mtime > mtime)) mtime = c.mtime;
        }
        n.size = size;
        n.csize = csize;
        n.files = files;
        n.mtime = mtime;
    };
    total(root);
    return root;
}

export type SortKey = 'name' | 'size' | 'csize' | 'ratio' | 'mtime' | 'type';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function ratioOf(size: number, csize: number): number {
    return size > 0 ? 1 - csize / size : 0;
}

function extOf(name: string): string {
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function compareNodes(a: TreeNode, b: TreeNode, key: SortKey, desc: boolean): number {
    if (a.dir !== b.dir) return a.dir ? -1 : 1; // folders first, regardless of direction
    let r = 0;
    switch (key) {
        case 'size':
            r = a.size - b.size;
            break;
        case 'csize':
            r = a.csize - b.csize;
            break;
        case 'ratio':
            r = ratioOf(a.size, a.csize) - ratioOf(b.size, b.csize);
            break;
        case 'mtime':
            r = (a.mtime ?? 0) - (b.mtime ?? 0);
            break;
        case 'type':
            r = collator.compare(extOf(a.name), extOf(b.name));
            break;
        default:
            break;
    }
    if (r === 0) r = collator.compare(a.name, b.name);
    return desc ? -r : r;
}

/** Sorts every folder's children in place. */
export function sortTree(root: TreeNode, key: SortKey, desc: boolean): void {
    const walk = (n: TreeNode) => {
        if (!n.dir) return;
        n.children.sort((a, b) => compareNodes(a, b, key, desc));
        n.children.forEach(walk);
    };
    walk(root);
}

export interface Row {
    node: TreeNode;
    depth: number;
}

/**
 * Flattens the visible part of the tree. With a filter, only matching files (and the folders
 * leading to them) are shown, fully expanded. A filter containing `/` matches the full path.
 */
export function flattenTree(root: TreeNode, expanded: ReadonlySet<string>, filter = ''): Row[] {
    const rows: Row[] = [];
    const q = filter.trim().toLowerCase();
    if (!q) {
        const walk = (n: TreeNode, depth: number) => {
            for (const c of n.children) {
                rows.push({ node: c, depth });
                if (c.dir && expanded.has(c.key)) walk(c, depth + 1);
            }
        };
        walk(root, 0);
        return rows;
    }
    const byPath = q.includes('/');
    const matches = (n: TreeNode) => (byPath ? n.path.toLowerCase() : n.name.toLowerCase()).includes(q);
    const keep = new Set<TreeNode>();
    const mark = (n: TreeNode): boolean => {
        let any = false;
        if (n.dir) for (const c of n.children) if (mark(c)) any = true;
        if (n !== root && matches(n)) any = true;
        if (any) keep.add(n);
        return any;
    };
    mark(root);
    const walk = (n: TreeNode, depth: number) => {
        for (const c of n.children) {
            if (!keep.has(c)) continue;
            rows.push({ node: c, depth });
            if (c.dir) walk(c, depth + 1);
        }
    };
    walk(root, 0);
    return rows;
}

/** Every file below (and including) a node. */
export function collectFiles(n: TreeNode, out: TreeNode[] = []): TreeNode[] {
    if (!n.dir) out.push(n);
    else for (const c of n.children) collectFiles(c, out);
    return out;
}

/** Key → node index for the whole tree. */
export function indexTree(root: TreeNode): Map<string, TreeNode> {
    const map = new Map<string, TreeNode>();
    const walk = (n: TreeNode) => {
        map.set(n.key, n);
        for (const c of n.children) walk(c);
    };
    walk(root);
    return map;
}
