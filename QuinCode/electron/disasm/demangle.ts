/**
 * Tiny best-effort demangler for display: Itanium `_Z` names (function name + nested
 * qualifiers, parameters dropped) and Rust legacy `_ZN...17h<hash>E` names.
 * Anything it does not understand is returned unchanged.
 */

const RUST_ESC: Record<string, string> = {
    SP: '@', BP: '*', RF: '&', LT: '<', GT: '>', LP: '(', RP: ')', C: ',',
};

function rustUnescape(s: string): string {
    return s
        .replace(/\$([A-Z]{1,2})\$/g, (m, k) => RUST_ESC[k] ?? m)
        .replace(/\$u([0-9a-f]{2,6})\$/g, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/\.\./g, '::');
}

export function demangle(name: string): string {
    const prefix = name.startsWith('__Z') ? 2 : name.startsWith('_Z') ? 1 : 0;
    if (!prefix) return name;
    let i = prefix + 1;
    const s = name;
    const parts: string[] = [];
    const nested = s[i] === 'N';
    if (nested) {
        i++;
        while (s[i] === 'K' || s[i] === 'V' || s[i] === 'r') i++; // cv-qualifiers on methods
    }
    for (let guard = 0; guard < 64 && i < s.length; guard++) {
        const m = /^(\d+)/.exec(s.slice(i));
        if (!m) break;
        const len = Number(m[1]);
        i += m[1].length;
        if (len <= 0 || i + len > s.length) return name;
        parts.push(s.slice(i, i + len));
        i += len;
        if (!nested) break;
        if (s[i] === 'E') break;
    }
    if (!parts.length) return name;
    const last = parts[parts.length - 1];
    if (parts.length > 1 && /^h[0-9a-f]{16}$/.test(last)) parts.pop();
    const out = parts.map(rustUnescape).join('::').replace(/^_\$/, '$');
    return out || name;
}
