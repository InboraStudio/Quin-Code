/**
 * Small fuzzy matcher: subsequence match with bonuses for word starts, consecutive runs and
 * matches in the last path segment. Returns null when `query` is not a subsequence.
 */
export interface FuzzyResult {
    score: number;
    indices: number[];
}

export function fuzzy(query: string, target: string): FuzzyResult | null {
    if (!query) return { score: 0, indices: [] };
    const q = query.toLowerCase();
    const t = target.toLowerCase();
    const indices: number[] = [];
    let score = 0;
    let ti = 0;
    let prev = -2;
    const lastSep = Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\'));
    for (let qi = 0; qi < q.length; qi++) {
        const c = q[qi];
        if (c === ' ') continue;
        let found = -1;
        // Prefer a word-start match ahead, else the next occurrence.
        for (let j = ti; j < t.length; j++) {
            if (t[j] !== c) continue;
            const ws = j === 0 || /[\s_\-./\\:]/.test(target[j - 1]) || (target[j] !== target[j].toLowerCase() && target[j - 1] === target[j - 1].toLowerCase());
            if (ws) { found = j; break; }
            if (found < 0) found = j;
        }
        if (found < 0) return null;
        const wordStart = found === 0 || /[\s_\-./\\:]/.test(target[found - 1]) || (target[found] !== target[found].toLowerCase() && target[found - 1] === target[found - 1].toLowerCase());
        score += 1;
        if (found === prev + 1) score += 5;
        if (wordStart) score += 8;
        if (found > lastSep) score += 2;
        if (target[found] === query[qi]) score += 0.5;
        indices.push(found);
        prev = found;
        ti = found + 1;
    }
    score -= target.length * 0.02;
    if (t.includes(q)) score += 10;
    if (t.startsWith(q)) score += 6;
    return { score, indices };
}

/** Render helper: split text into [text, highlighted] runs from match indices. */
export function highlightRuns(text: string, indices: number[]): { text: string; hit: boolean }[] {
    if (!indices.length) return [{ text, hit: false }];
    const set = new Set(indices);
    const out: { text: string; hit: boolean }[] = [];
    for (let i = 0; i < text.length; i++) {
        const hit = set.has(i);
        const last = out[out.length - 1];
        if (last && last.hit === hit) last.text += text[i];
        else out.push({ text: text[i], hit });
    }
    return out;
}
