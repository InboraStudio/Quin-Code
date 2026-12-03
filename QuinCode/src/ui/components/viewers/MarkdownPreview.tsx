/**
 * Live Markdown preview: marked → DOMPurify, parsed into an inert <template> so relative
 * images never hit the network before being rewritten to blob URLs. Link clicks never
 * navigate the window: external links open in the OS browser, relative ones open in the editor.
 */
import { useEffect, useRef } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import * as monaco from 'monaco-editor';
import { api } from '@/ui/lib/api';
import { mimeFor } from '@/ui/lib/use-file-url';
import { dirname, join } from '@/ui/lib/paths';
import { openFile, type Tab } from '@/ui/store/editor';
import { useWorkspace } from '@/ui/store/workspace';
import { Spinner, useDocText, ViewerMessage } from './shared';

const EXTERNAL = /^(https?:|mailto:)/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function slugify(text: string): string {
    return text
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s+/g, '-');
}

function safeDecode(s: string): string {
    try {
        return decodeURI(s);
    } catch {
        return s;
    }
}

export default function MarkdownPreview({ tab }: { tab: Tab; visible: boolean }) {
    const { text, error } = useDocText(tab, 150);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const root = useWorkspace((s) => s.root);
    // Blob URL cache for relative images: absolute path → url (revoked on unmount / file change).
    const imageCache = useRef(new Map<string, Promise<string | null>>());
    const baseDir = tab.path ? dirname(tab.path) : root;

    useEffect(() => {
        const cache = imageCache.current;
        return () => {
            for (const p of cache.values()) void p.then((u) => u && URL.revokeObjectURL(u));
            cache.clear();
        };
    }, [tab.path]);

    const resolvePath = (href: string): string | null => {
        const clean = safeDecode(href.split(/[?#]/)[0]);
        if (!clean) return null;
        if (/^([A-Za-z]:[\\/])/.test(clean)) return clean;
        if (clean.startsWith('/')) return root ? join(root, clean) : clean;
        return baseDir ? join(baseDir, clean.replace(/^\.\//, '')) : null;
    };

    const imageUrl = (abs: string): Promise<string | null> => {
        let p = imageCache.current.get(abs);
        if (!p) {
            p = api.fs
                .readBinary(abs)
                .then((bytes) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeFor(abs) })))
                .catch(() => null);
            imageCache.current.set(abs, p);
        }
        return p;
    };

    useEffect(() => {
        const el = containerRef.current;
        if (!el || text == null) return;
        let alive = true;
        const html = marked.parse(text, { async: false, gfm: true, breaks: false }) as string;
        const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form'], FORBID_ATTR: ['style'] });
        const tpl = document.createElement('template');
        tpl.innerHTML = clean;
        const frag = tpl.content;

        // Heading anchors (GitHub-style slugs, de-duplicated).
        const seen = new Map<string, number>();
        frag.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
            const base = slugify(h.textContent ?? '') || 'section';
            const n = seen.get(base) ?? 0;
            seen.set(base, n + 1);
            h.id = n ? `${base}-${n}` : base;
        });

        // Relative images → blob URLs (inert template: nothing has been requested yet).
        const pending: { img: HTMLImageElement; abs: string }[] = [];
        frag.querySelectorAll('img').forEach((img) => {
            const src = img.getAttribute('src') ?? '';
            if (!src || /^(data|blob|https?):/i.test(src)) return;
            const abs = resolvePath(src);
            img.removeAttribute('src');
            if (abs) pending.push({ img, abs });
        });
        frag.querySelectorAll('a[href]').forEach((a) => a.setAttribute('title', a.getAttribute('href') ?? ''));

        const scroll = el.parentElement?.scrollTop ?? 0;
        el.replaceChildren(frag);
        if (el.parentElement) el.parentElement.scrollTop = scroll;

        for (const { img, abs } of pending) {
            void imageUrl(abs).then((u) => {
                if (alive && u) img.src = u;
                else if (alive) img.alt = img.alt || `Missing image: ${abs}`;
            });
        }

        // Syntax-highlight fenced code blocks with Monaco's colorizer (output is escaped HTML).
        el.querySelectorAll<HTMLElement>('pre > code[class*="language-"]').forEach((code) => {
            const lang = /language-([\w+#-]+)/.exec(code.className)?.[1]?.toLowerCase();
            if (!lang) return;
            const known = monaco.languages.getLanguages().find((l) => l.id === lang || l.aliases?.some((a) => a.toLowerCase() === lang) || l.extensions?.includes(`.${lang}`));
            if (!known) return;
            const source = code.textContent ?? '';
            monaco.editor
                .colorize(source, known.id, { tabSize: 4 })
                .then((colored) => {
                    if (alive && code.isConnected) code.innerHTML = colored;
                })
                .catch(() => undefined);
        });

        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [text, baseDir, root]);

    const onClick = (e: React.MouseEvent) => {
        const a = (e.target as HTMLElement).closest('a');
        if (!a || !containerRef.current?.contains(a)) return;
        const href = a.getAttribute('href');
        e.preventDefault();
        if (!href) return;
        if (href.startsWith('#')) {
            const id = decodeURIComponent(href.slice(1));
            const target = containerRef.current.querySelector(`[id="${CSS.escape(id)}"]`) ?? containerRef.current.querySelector(`[id="${CSS.escape(slugify(id))}"]`);
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }
        if (EXTERNAL.test(href)) {
            void api.shell.openExternal(href);
            return;
        }
        if (HAS_SCHEME.test(href) && !/^[A-Za-z]:[\\/]/.test(href)) return; // javascript:, file:, … are ignored
        const abs = resolvePath(href);
        if (abs) void openFile(abs, { preview: !(e.ctrlKey || e.metaKey) });
    };

    if (error) return <ViewerMessage tone="error" title="Cannot preview Markdown" detail={error} />;
    if (text == null) return <Spinner />;

    return (
        <div className="h-full w-full overflow-auto bg-editor">
            <div ref={containerRef} className="qc-prose mx-auto max-w-[860px] px-8 py-6" onClick={onClick} onAuxClick={(e) => e.preventDefault()} />
        </div>
    );
}
