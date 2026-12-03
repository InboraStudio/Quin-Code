/** Symbols of the active document (TS/JS via the TS worker, markdown headings, regex fallback). */
import { useEffect, useMemo, useState } from 'react';
import * as monaco from 'monaco-editor';
import { Box, Braces, ChevronRight, Hash, FunctionSquare, Variable, Type, Search } from 'lucide-react';
import { useActiveTab, revealIn } from '@/ui/store/editor';
import { getDoc } from '@/ui/store/documents';
import { isTextKind, ViewerKind } from '@/ui/lib/file-types';
import { cn } from '@/ui/lib/utils';

export interface OutlineSymbol {
    name: string;
    kind: string;
    line: number;
    column: number;
    children: OutlineSymbol[];
}

const ICON: Record<string, typeof Box> = {
    class: Box, interface: Type, type: Type, enum: Type, function: FunctionSquare, method: FunctionSquare, constructor: FunctionSquare,
    property: Variable, var: Variable, let: Variable, const: Variable, heading: Hash, module: Braces, struct: Box,
};
const COLOR: Record<string, string> = {
    class: 'text-amber-400', interface: 'text-sky-400', type: 'text-sky-400', enum: 'text-sky-400', function: 'text-violet-400', method: 'text-violet-400',
    constructor: 'text-violet-400', property: 'text-cyan-400', var: 'text-cyan-400', let: 'text-cyan-400', const: 'text-cyan-400', heading: 'text-muted-foreground',
    struct: 'text-amber-400',
};

async function tsSymbols(model: monaco.editor.ITextModel): Promise<OutlineSymbol[]> {
    const lang = model.getLanguageId();
    const getWorker = lang === 'typescript' ? monaco.languages.typescript.getTypeScriptWorker : monaco.languages.typescript.getJavaScriptWorker;
    const worker = await (await getWorker())(model.uri);
    const tree: any = await worker.getNavigationTree(model.uri.toString());
    const conv = (n: any): OutlineSymbol | null => {
        if (!n?.spans?.length) return null;
        const pos = model.getPositionAt(n.spans[0].start);
        return { name: n.text, kind: n.kind, line: pos.lineNumber, column: pos.column, children: (n.childItems ?? []).map(conv).filter(Boolean) as OutlineSymbol[] };
    };
    return ((tree?.childItems ?? []).map(conv).filter(Boolean) as OutlineSymbol[]).filter((s) => s.kind !== 'alias');
}

function markdownSymbols(text: string): OutlineSymbol[] {
    const root: OutlineSymbol[] = [];
    const stack: { level: number; sym: OutlineSymbol }[] = [];
    let inFence = false;
    text.split('\n').forEach((line, i) => {
        if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
        if (inFence) return;
        const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if (!m) return;
        const level = m[1].length;
        const sym: OutlineSymbol = { name: m[2], kind: 'heading', line: i + 1, column: 1, children: [] };
        while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
        (stack.length ? stack[stack.length - 1].sym.children : root).push(sym);
        stack.push({ level, sym });
    });
    return root;
}

const PATTERNS: [RegExp, string][] = [
    [/^\s*(?:export\s+)?(?:public\s+|private\s+|protected\s+|internal\s+|static\s+|abstract\s+|sealed\s+|partial\s+)*class\s+([A-Za-z_]\w*)/, 'class'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/, 'struct'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/, 'enum'],
    [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, 'function'],
    [/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/, 'function'],
    [/^\s*(?:local\s+)?function\s+([A-Za-z_][\w.:]*)/, 'function'],
    [/^\s*(?:public|private|protected|internal|static|virtual|override|async|\s)*[\w<>[\],\s]+?\s+([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:const\s*)?\{?\s*$/, 'method'],
    [/^\s*(?:uniform|in|out|varying|attribute)\s+\w+\s+([A-Za-z_]\w*)/, 'var'],
];

function regexSymbols(text: string): OutlineSymbol[] {
    const out: OutlineSymbol[] = [];
    const lines = text.split('\n');
    for (let i = 0; i < lines.length && out.length < 2000; i++) {
        const line = lines[i];
        if (/^\s*(\/\/|#|--|\*)/.test(line) || /^\s*(if|for|while|switch|return|else|catch)\b/.test(line)) continue;
        for (const [re, kind] of PATTERNS) {
            const m = re.exec(line);
            if (m) {
                out.push({ name: m[1], kind, line: i + 1, column: line.indexOf(m[1]) + 1, children: [] });
                break;
            }
        }
    }
    return out;
}

function SymbolNode({ sym, depth, tabId, filter }: { sym: OutlineSymbol; depth: number; tabId: string; filter: string }) {
    const [open, setOpen] = useState(true);
    const Icon = ICON[sym.kind] ?? Braces;
    const matches = !filter || sym.name.toLowerCase().includes(filter);
    const childNodes = sym.children.map((c, i) => <SymbolNode key={i} sym={c} depth={depth + 1} tabId={tabId} filter={filter} />);
    if (!matches && !sym.children.some(function has(c): boolean { return c.name.toLowerCase().includes(filter) || c.children.some(has); })) return null;
    return (
        <>
            <div
                className="flex h-[var(--row-h)] cursor-default items-center gap-1.5 pr-2 text-[13px] hover:bg-accent/60"
                style={{ paddingLeft: 6 + depth * 12 }}
                onClick={() => revealIn(tabId, sym.line, sym.column)}
            >
                {sym.children.length ? (
                    <ChevronRight className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }} />
                ) : (
                    <span className="w-4 shrink-0" />
                )}
                <Icon className={cn('size-3.5 shrink-0', COLOR[sym.kind] ?? 'text-muted-foreground')} />
                <span className={cn('truncate', !matches && 'opacity-50')}>{sym.name}</span>
                <span className="ml-auto text-[10.5px] text-muted-foreground opacity-60">{sym.line}</span>
            </div>
            {open && childNodes}
        </>
    );
}

export function OutlineView() {
    const tab = useActiveTab();
    const [symbols, setSymbols] = useState<OutlineSymbol[]>([]);
    const [filter, setFilter] = useState('');
    const doc = tab && isTextKind(tab.kind as ViewerKind) ? getDoc(tab.key) : undefined;

    useEffect(() => {
        if (!doc) {
            setSymbols([]);
            return;
        }
        let alive = true;
        const compute = async () => {
            const lang = doc.model.getLanguageId();
            try {
                const res = lang === 'typescript' || lang === 'javascript' ? await tsSymbols(doc.model) : lang === 'markdown' ? markdownSymbols(doc.model.getValue()) : regexSymbols(doc.model.getValue());
                if (alive) setSymbols(res);
            } catch {
                if (alive) setSymbols(regexSymbols(doc.model.getValue()));
            }
        };
        void compute();
        let t: ReturnType<typeof setTimeout>;
        const sub = doc.model.onDidChangeContent(() => {
            clearTimeout(t);
            t = setTimeout(compute, 400);
        });
        return () => {
            alive = false;
            clearTimeout(t);
            sub.dispose();
        };
    }, [doc?.key, doc?.model]);

    const f = useMemo(() => filter.trim().toLowerCase(), [filter]);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-9 shrink-0 items-center px-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Outline</div>
            {doc && (
                <div className="relative px-2 pb-2">
                    <Search className="absolute left-4 top-1.5 size-3.5 text-muted-foreground" />
                    <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter symbols" className="h-7 w-full rounded-md border border-input bg-transparent pl-7 pr-2 text-[12.5px] outline-none focus:border-ring" />
                </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto pb-6">
                {!doc && <p className="px-4 text-[13px] text-muted-foreground">Open a text file to see its symbols.</p>}
                {doc && symbols.length === 0 && <p className="px-4 text-[13px] text-muted-foreground">No symbols found.</p>}
                {tab && symbols.map((s, i) => <SymbolNode key={i} sym={s} depth={0} tabId={tab.id} filter={f} />)}
            </div>
        </div>
    );
}

export { markdownSymbols, regexSymbols };
