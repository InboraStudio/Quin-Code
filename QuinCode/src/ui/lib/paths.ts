/** Separator-agnostic path helpers (works for both `C:\a\b` and `/a/b`). */

export function sep(p: string): '/' | '\\' {
    return p.includes('\\') && !p.includes('/') ? '\\' : '/';
}

export function basename(p: string): string {
    const trimmed = p.replace(/[\\/]+$/, '');
    const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    return i >= 0 ? trimmed.slice(i + 1) : trimmed;
}

export function dirname(p: string): string {
    const trimmed = p.replace(/[\\/]+$/, '');
    const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    if (i < 0) return '';
    if (i === 0) return trimmed[0];
    if (/^[A-Za-z]:$/.test(trimmed.slice(0, i))) return trimmed.slice(0, i + 1);
    return trimmed.slice(0, i);
}

export function extname(p: string): string {
    const name = basename(p);
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function join(dir: string, ...parts: string[]): string {
    const s = sep(dir);
    let out = dir.replace(/[\\/]+$/, '');
    for (const part of parts) out += s + part.replace(/^[\\/]+/, '');
    return out;
}

function norm(p: string): string {
    return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** True if `child` equals `parent` or lives inside it. Case-insensitive for Windows drive paths. */
export function isWithin(child: string, parent: string): boolean {
    let c = norm(child);
    let p = norm(parent);
    if (/^[A-Za-z]:/.test(p)) {
        c = c.toLowerCase();
        p = p.toLowerCase();
    }
    return c === p || c.startsWith(p + '/');
}

export function relative(from: string, to: string): string {
    const f = norm(from);
    const t = norm(to);
    if (t === f) return '';
    if (isWithin(t, f)) return t.slice(f.length + 1);
    return t;
}

/** Replace a path prefix (for renames/moves of folders). */
export function rebase(p: string, oldPrefix: string, newPrefix: string): string {
    if (!isWithin(p, oldPrefix)) return p;
    const rest = norm(p).slice(norm(oldPrefix).length);
    const s = sep(newPrefix);
    return newPrefix.replace(/[\\/]+$/, '') + rest.replace(/\//g, s);
}

export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) return false;
    return isWithin(a, b) && isWithin(b, a);
}
