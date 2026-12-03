/** Minimal glob → RegExp (supports **, *, ?, {a,b}). Paths are matched with forward slashes. */
const cache = new Map<string, RegExp>();

export function globToRegExp(glob: string): RegExp {
    let re = cache.get(glob);
    if (re) return re;
    let out = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === '*') {
            if (glob[i + 1] === '*') {
                const slash = glob[i + 2] === '/';
                out += slash ? '(?:.*/)?' : '.*';
                i += slash ? 2 : 1;
            } else out += '[^/]*';
        } else if (c === '?') out += '[^/]';
        else if (c === '{') {
            const end = glob.indexOf('}', i);
            if (end < 0) { out += '\\{'; continue; }
            out += '(?:' + glob.slice(i + 1, end).split(',').map((p) => p.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')).join('|') + ')';
            i = end;
        } else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
    }
    re = new RegExp(`^${out}$`, 'i');
    cache.set(glob, re);
    return re;
}

/** True if a workspace-relative path (or any of its parents) matches one of the globs. */
export function matchesAny(relPath: string, globs: string[]): boolean {
    const p = relPath.replace(/\\/g, '/');
    return globs.some((g) => {
        const re = globToRegExp(g.replace(/\\/g, '/'));
        return re.test(p) || re.test(p.split('/').pop() ?? p);
    });
}
