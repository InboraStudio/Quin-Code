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
    if (name.startsWith('?') || name.startsWith('.?A')) return demangleMsvc(name) ?? name;
    if (name.startsWith('__imp_?')) return '__imp_' + (demangleMsvc(name.slice(6)) ?? name.slice(6));
    const prefix = name.startsWith('__Z') ? 2 : name.startsWith('_Z') ? 1 : 0;
    if (!prefix) return name;
    const special = /^_+ZT([VIS])/.exec(name);
    if (special) {
        const inner = demangle(name.replace(/^(_+Z)T[VIS]/, '$1'));
        const what = special[1] === 'V' ? 'vtable for ' : special[1] === 'I' ? 'typeinfo for ' : 'typeinfo name for ';
        return inner.startsWith('_Z') ? name : what + inner;
    }
    let i = prefix + 1;
    const s = name;
    const parts: string[] = [];
    const nested = s[i] === 'N';
    if (nested) {
        i++;
        while (s[i] === 'K' || s[i] === 'V' || s[i] === 'r') i++; // cv-qualifiers on methods
    }
    if (s.startsWith('St', i)) {
        parts.push('std');
        i += 2;
    }
    for (let guard = 0; guard < 64 && i < s.length; guard++) {
        if (nested && parts.length && /^(C[123]|D[012])/.test(s.slice(i, i + 2))) {
            const cls = parts[parts.length - 1];
            parts.push(s[i] === 'C' ? cls : '~' + cls);
            break;
        }
        if (s[i] === 'I' && parts.length) {
            // template arguments: skipped (identifiers are length-prefixed, so count I/N against E)
            let depth = 1;
            i++;
            for (let g = 0; g < 4096 && i < s.length && depth > 0; g++) {
                const d = /^(\d+)/.exec(s.slice(i));
                if (d) {
                    i += d[1].length + Number(d[1]);
                    continue;
                }
                if (s[i] === 'I' || s[i] === 'N') depth++;
                else if (s[i] === 'E') depth--;
                i++;
            }
            parts[parts.length - 1] += '<…>';
            if (!nested || s[i] === 'E') break;
            continue;
        }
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

const MSVC_SPECIAL: Record<string, string> = {
    '0': '<ctor>', '1': '<dtor>', '2': 'operator new', '3': 'operator delete', '4': 'operator=', '5': 'operator>>', '6': 'operator<<', '7': 'operator!', '8': 'operator==', '9': 'operator!=',
    A: 'operator[]', B: 'operator <cast>', C: 'operator->', D: 'operator*', E: 'operator++', F: 'operator--', G: 'operator-', H: 'operator+', I: 'operator&', J: 'operator->*', K: 'operator/', L: 'operator%', M: 'operator<', N: 'operator<=', O: 'operator>', P: 'operator>=', Q: 'operator,', R: 'operator()', S: 'operator~', T: 'operator^', U: 'operator|', V: 'operator&&', W: 'operator||', X: 'operator*=', Y: 'operator+=', Z: 'operator-=',
    _7: "`vftable'", _8: "`vbtable'", _R0: "`RTTI Type Descriptor'", _R4: "`RTTI Complete Object Locator'", _R1: "`RTTI Base Class Descriptor'", _R2: "`RTTI Base Class Array'", _R3: "`RTTI Class Hierarchy Descriptor'", _E: "`vector deleting dtor'", _G: "`scalar deleting dtor'",
};

/** Skips one encoded MSVC type (template arguments are summarised, not printed). */
function msvcSkipType(s: string, j: number, depth = 0): number {
    if (depth > 20 || j >= s.length) return s.length;
    const c = s[j];
    if (c === 'V' || c === 'U' || c === 'T') return msvcScopes(s, j + 1, depth + 1).end;
    if (c === 'W') return msvcScopes(s, j + 2, depth + 1).end;
    if ('PQRSAB'.includes(c)) {
        let k = j + 1;
        while (s[k] === 'E' || s[k] === 'I' || s[k] === 'F') k++;
        if (/[A-D]/.test(s[k] ?? '')) k++;
        return msvcSkipType(s, k, depth + 1);
    }
    if (c === '_' || c === '?') return j + 2;
    if (c === '$') {
        if (s[j + 1] === '0') return /[0-9]/.test(s[j + 2] ?? '') ? j + 3 : s.indexOf('@', j + 2) + 1 || s.length;
        if (s[j + 1] === '$') return msvcSkipType(s, j + 3, depth + 1);
        return s.indexOf('@', j) + 1 || s.length;
    }
    return j + 1;
}

/** Reads `name@` scope segments up to and including the terminating `@`; returns them outermost first. */
function msvcScopes(s: string, i: number, depth = 0): { parts: string[]; end: number } {
    const parts: string[] = [];
    const backrefs: string[] = [];
    for (let guard = 0; guard < 32 && i < s.length && s[i] !== '@'; guard++) {
        if (/[0-9]/.test(s[i])) {
            parts.push(backrefs[Number(s[i])] ?? '?');
            i++;
            continue;
        }
        if (s.startsWith('?$', i)) {
            const at = s.indexOf('@', i + 2);
            if (at < 0) break;
            const base = s.slice(i + 2, at);
            let j = at + 1;
            for (let g = 0; g < 64 && j < s.length && s[j] !== '@'; g++) j = msvcSkipType(s, j, depth + 1);
            parts.push(`${base}<…>`);
            backrefs.push(`${base}<…>`);
            i = j + 1;
            continue;
        }
        if (s.startsWith('?A0x', i)) {
            const at = s.indexOf('@', i);
            parts.push("`anonymous namespace'");
            i = at < 0 ? s.length : at + 1;
            continue;
        }
        const at = s.indexOf('@', i);
        if (at < 0) {
            parts.push(s.slice(i));
            i = s.length;
            break;
        }
        const seg = s.slice(i, at);
        parts.push(seg);
        backrefs.push(seg);
        i = at + 1;
    }
    return { parts: parts.reverse(), end: i + 1 };
}

/**
 * MSVC names: `.?AVPlayer@@` -> `class Player`, `?update@Player@@QEAAXXZ` -> `Player::update`,
 * `??0Player@@QEAA@XZ` -> `Player::Player`. Parameters and return types are not decoded.
 */
export function demangleMsvc(name: string): string | null {
    if (name.startsWith('.?A')) {
        const kind = name[3] === 'V' ? 'class' : name[3] === 'U' ? 'struct' : name[3] === 'T' ? 'union' : name[3] === 'W' ? 'enum' : 'type';
        const { parts } = msvcScopes(name, name[3] === 'W' ? 5 : 4);
        return parts.length ? `${kind} ${parts.join('::')}` : null;
    }
    if (!name.startsWith('?')) return null;
    if (name.startsWith('??')) {
        let code = name[2];
        let i = 3;
        if (code === '_') {
            const m = /^_(R\d|\w)/.exec(name.slice(2));
            code = m ? m[0] : '_';
            i = 2 + code.length;
        }
        const special = MSVC_SPECIAL[code];
        if (special == null) return null;
        const { parts } = msvcScopes(name, i);
        if (!parts.length) return special;
        const cls = parts[parts.length - 1].replace(/<…>$/, '');
        const fn = special === '<ctor>' ? cls : special === '<dtor>' ? '~' + cls : special;
        return [...parts, fn].join('::');
    }
    const { parts } = msvcScopes(name, 1);
    return parts.length ? parts.join('::') : null;
}
