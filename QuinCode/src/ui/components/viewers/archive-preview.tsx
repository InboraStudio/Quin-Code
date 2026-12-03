/**
 * Right-hand pane of the archive viewer: previews the selected entry in place (image, audio,
 * video, syntax-highlighted text, Markdown, JSON, nested archive, folder summary or hex dump).
 */
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import * as monaco from 'monaco-editor';
import { Archive as ArchiveIcon, Copy, Download, FileWarning, Folder, Lock, PackageOpen } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { FileIcon } from '@/ui/components/FileIcon';
import { languageFor, viewerKind } from '@/ui/lib/file-types';
import { mimeFor } from '@/ui/lib/use-file-url';
import { cn } from '@/ui/lib/utils';
import { initMonaco } from '@/ui/monaco/setup';
import { getSetting } from '@/ui/store/settings';
import { ArchiveError, isArchiveName, ratioOf, resolveEntryPath, type Archive, type ArchiveEntry, type TreeNode } from './archive-core';
import { errorMessage, formatBytes, Spinner, ToolButton, ViewerMessage } from './shared';

const TEXT_CAP = 2 * 1024 * 1024;
const HEX_CAP = 16 * 1024;
const BROWSER_IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg']);

type PreviewKind = 'image' | 'audio' | 'video' | 'markdown' | 'json' | 'text' | 'archive' | 'hex';

function extOf(name: string): string {
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function previewKind(name: string): PreviewKind {
    if (isArchiveName(name)) return 'archive';
    const ext = extOf(name);
    const kind = viewerKind(name);
    if ((kind === 'image' || kind === 'svg') && BROWSER_IMAGES.has(ext)) return 'image';
    if (kind === 'audio') return 'audio';
    if (kind === 'video') return 'video';
    if (kind === 'markdown') return 'markdown';
    if (['json', 'jsonc', 'json5', 'webmanifest'].includes(ext)) return 'json';
    if (kind === 'text' || kind === 'shader') return 'text';
    return 'hex';
}

export function describeKind(name: string, dir: boolean): string {
    if (dir) return 'Folder';
    const k = previewKind(name);
    const ext = extOf(name).toUpperCase();
    const labels: Record<PreviewKind, string> = {
        image: 'Image', audio: 'Audio', video: 'Video', markdown: 'Markdown', json: 'JSON', text: 'Text', archive: 'Archive', hex: 'Binary',
    };
    return ext && ext !== labels[k].toUpperCase() ? `${labels[k]} · ${ext}` : labels[k];
}

/** Heuristic: NUL bytes or many control characters in the first 8 KB mean binary. */
function looksBinary(b: Uint8Array): boolean {
    const n = Math.min(b.length, 8192);
    let ctrl = 0;
    for (let i = 0; i < n; i++) {
        const c = b[i];
        if (c === 0) return true;
        if (c < 9 || (c > 13 && c < 32)) ctrl++;
    }
    return n > 0 && ctrl / n > 0.1;
}

/** Loads entry bytes; a spinner only appears if loading takes longer than a moment. */
function useEntryBytes(archive: Archive, entry: ArchiveEntry | null) {
    const [state, setState] = useState<{ bytes: Uint8Array | null; error: unknown; slow: boolean }>({ bytes: null, error: null, slow: false });
    useEffect(() => {
        setState({ bytes: null, error: null, slow: false });
        if (!entry || entry.dir) return;
        let alive = true;
        const slow = setTimeout(() => alive && setState((s) => (s.bytes || s.error ? s : { ...s, slow: true })), 150);
        archive
            .read(entry)
            .then((bytes) => alive && setState({ bytes, error: null, slow: false }))
            .catch((error) => alive && setState({ bytes: null, error, slow: false }));
        return () => {
            alive = false;
            clearTimeout(slow);
        };
    }, [archive, entry]);
    return state;
}

function useBlobUrl(bytes: Uint8Array | null, mime: string): string | null {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        if (!bytes) {
            setUrl(null);
            return;
        }
        const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
        setUrl(u);
        return () => URL.revokeObjectURL(u);
    }, [bytes, mime]);
    return url;
}

// ---------------------------------------------------------------- pane

export interface PreviewProps {
    archive: Archive;
    node: TreeNode | null;
    /** Looks up an entry by its archive path (for Markdown images). */
    lookup: (path: string) => ArchiveEntry | undefined;
    onEnter: (node: TreeNode) => void;
    onExtract: (node: TreeNode) => void;
    onCopyPath: (node: TreeNode) => void;
}

export const ArchivePreview = memo(function ArchivePreview(props: PreviewProps) {
    const { node } = props;
    if (!node) return <ViewerMessage icon={<PackageOpen strokeWidth={1.25} />} title="Nothing selected" detail="Select a file to preview it here." />;
    return (
        <div key={node.key} className="flex h-full min-h-0 flex-col animate-fade-in">
            <PreviewHeader {...props} node={node} />
            <div className="relative min-h-0 flex-1">{node.dir ? <FolderSummary {...props} node={node} /> : <EntryBody {...props} node={node} />}</div>
        </div>
    );
});

function PreviewHeader({ archive, node, onExtract, onCopyPath }: PreviewProps & { node: TreeNode }) {
    const zip = archive.format === 'zip';
    const e = node.entry;
    const ratio = ratioOf(node.size, node.csize);
    const facts: [string, ReactNode][] = [
        ['Type', describeKind(node.name, node.dir)],
        ['Size', node.dir ? `${formatBytes(node.size)} · ${node.files.toLocaleString()} ${node.files === 1 ? 'file' : 'files'}` : formatBytes(node.size)],
    ];
    if (zip) facts.push(['Packed', `${formatBytes(node.csize)}${node.size > 0 && ratio > 0.005 ? ` (${Math.round(ratio * 100)}% smaller)` : ''}`]);
    if (e && !node.dir && (zip || archive.format === 'unitypackage')) facts.push([zip ? 'Method' : 'GUID', e.method]);
    if (e?.crc != null && !node.dir) facts.push(['CRC-32', e.crc.toString(16).toUpperCase().padStart(8, '0')]);
    if (node.mtime) facts.push(['Modified', new Date(node.mtime).toLocaleString()]);
    if (e?.link) facts.push(['Link to', e.link]);

    return (
        <div className="shrink-0 border-b border-border/60 bg-panel/40 px-4 pt-3 pb-2.5">
            <div className="flex items-center gap-2">
                {node.dir ? <Folder className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} /> : <FileIcon path={node.name} />}
                <div className="min-w-0 flex-1 truncate text-[13px] font-medium" title={node.path}>
                    {node.name}
                </div>
                {e?.encrypted && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Encrypted" />}
                <ToolButton label="Copy path inside archive" onClick={() => onCopyPath(node)}>
                    <Copy />
                </ToolButton>
                <ToolButton label={node.dir ? 'Extract folder…' : 'Extract…'} onClick={() => onExtract(node)} disabled={!!e?.unsupported && !node.dir}>
                    <Download />
                </ToolButton>
            </div>
            <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                {facts.map(([k, v]) => (
                    <div key={k} className="flex min-w-0 gap-1.5">
                        <dt className="text-muted-foreground/70">{k}</dt>
                        <dd className="truncate text-foreground/80">{v}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

function FolderSummary({ node, onExtract }: PreviewProps & { node: TreeNode }) {
    const dirs = node.children.filter((c) => c.dir).length;
    const files = node.children.length - dirs;
    const parts = [dirs && `${dirs} ${dirs === 1 ? 'folder' : 'folders'}`, files && `${files} ${files === 1 ? 'file' : 'files'}`].filter(Boolean).join(', ');
    return (
        <ViewerMessage icon={<Folder strokeWidth={1.25} />} title={node.name} detail={parts ? `Contains ${parts} · ${formatBytes(node.size)} in total` : 'Empty folder'}>
            {node.files > 0 && (
                <Button variant="outline" size="sm" className="mt-2 h-7 text-[12px]" onClick={() => onExtract(node)}>
                    <Download className="size-3.5" /> Extract folder…
                </Button>
            )}
        </ViewerMessage>
    );
}

function EntryBody(props: PreviewProps & { node: TreeNode }) {
    const { archive, node, onEnter, onExtract } = props;
    const entry = node.entry!;
    const kind = previewKind(node.name);

    if (entry.unsupported) {
        return (
            <ViewerMessage
                icon={entry.encrypted ? <Lock strokeWidth={1.25} /> : <FileWarning strokeWidth={1.25} />}
                title={entry.encrypted ? 'Password-protected' : entry.link ? 'Link' : 'Can’t preview this entry'}
                detail={entry.unsupported}
            />
        );
    }
    if (kind === 'archive') {
        return (
            <ViewerMessage icon={<ArchiveIcon strokeWidth={1.25} />} title={node.name} detail={`Nested archive · ${formatBytes(entry.size)}`}>
                <div className="mt-2 flex gap-2">
                    <Button variant="secondary" size="sm" className="h-7 text-[12px]" onClick={() => onEnter(node)}>
                        Open archive
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 text-[12px]" onClick={() => onExtract(node)}>
                        Extract…
                    </Button>
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground/70">or press Enter</div>
            </ViewerMessage>
        );
    }
    return <LoadedBody {...props} kind={kind} archive={archive} entry={entry} />;
}

function LoadedBody({ archive, entry, node, kind, lookup }: PreviewProps & { node: TreeNode; kind: PreviewKind; entry: ArchiveEntry }) {
    const { bytes, error, slow } = useEntryBytes(archive, entry);
    if (error) {
        const title = error instanceof ArchiveError ? error.title : 'Couldn’t read this entry';
        return <ViewerMessage tone="error" title={title} detail={errorMessage(error)} />;
    }
    if (!bytes) return slow ? <Spinner label="Decompressing…" /> : null;
    const effective = kind === 'text' && looksBinary(bytes) ? 'hex' : kind;
    return (
        <div className="absolute inset-0 animate-fade-in">
            {effective === 'image' && <ImagePreview bytes={bytes} name={node.name} />}
            {(effective === 'audio' || effective === 'video') && <MediaPreview bytes={bytes} name={node.name} video={effective === 'video'} />}
            {effective === 'markdown' && <MarkdownBody bytes={bytes} archive={archive} path={entry.path} lookup={lookup} />}
            {(effective === 'text' || effective === 'json') && <TextBody bytes={bytes} name={node.name} json={effective === 'json'} />}
            {effective === 'hex' && <HexDump bytes={bytes} />}
        </div>
    );
}

// ---------------------------------------------------------------- image / media

function ImagePreview({ bytes, name }: { bytes: Uint8Array; name: string }) {
    const url = useBlobUrl(bytes, mimeFor(name));
    const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
    const [failed, setFailed] = useState(false);
    if (failed) return <ViewerMessage tone="error" title="Couldn’t decode this image" detail="The data may be corrupt or in a format the browser can’t display." />;
    const tiny = dims && dims.w <= 64 && dims.h <= 64;
    return (
        <div className="flex h-full w-full flex-col">
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
                {url && (
                    <img
                        src={url}
                        alt={name}
                        draggable={false}
                        onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                        onError={() => setFailed(true)}
                        className={cn('max-h-full max-w-full object-contain transition-opacity duration-200 ease-soft', dims ? 'opacity-100' : 'opacity-0')}
                        style={tiny ? { width: dims.w * 4, imageRendering: 'pixelated' } : undefined}
                    />
                )}
            </div>
            {dims && (
                <div className="shrink-0 pb-3 text-center text-[11px] text-muted-foreground tabular-nums">
                    {dims.w} × {dims.h}
                    {tiny ? ' · shown at 400%' : ''}
                </div>
            )}
        </div>
    );
}

function MediaPreview({ bytes, name, video }: { bytes: Uint8Array; name: string; video: boolean }) {
    const url = useBlobUrl(bytes, mimeFor(name));
    const [failed, setFailed] = useState(false);
    if (failed) return <ViewerMessage tone="error" title="Can’t play this file" detail="The codec isn’t supported by the built-in player." />;
    if (!url) return null;
    return (
        <div className="flex h-full w-full items-center justify-center p-6">
            {video ? (
                <video src={url} controls className="max-h-full max-w-full rounded-md bg-black" onError={() => setFailed(true)} />
            ) : (
                <div className="flex w-full max-w-md flex-col items-center gap-3">
                    <FileIcon path={name} className="size-8 opacity-80" />
                    <audio src={url} controls className="w-full" onError={() => setFailed(true)} />
                </div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------- text

function decodeText(bytes: Uint8Array): { text: string; truncated: boolean } {
    const truncated = bytes.length > TEXT_CAP;
    let view = truncated ? bytes.subarray(0, TEXT_CAP) : bytes;
    // Strip a UTF-8 BOM; decode UTF-16 when it has one.
    if (view[0] === 0xff && view[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(view.subarray(2)), truncated };
    if (view[0] === 0xfe && view[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(view.subarray(2)), truncated };
    if (view[0] === 0xef && view[1] === 0xbb && view[2] === 0xbf) view = view.subarray(3);
    return { text: new TextDecoder('utf-8').decode(view), truncated };
}

function TextBody({ bytes, name, json }: { bytes: Uint8Array; name: string; json: boolean }) {
    const { text, truncated, note } = useMemo(() => {
        const d = decodeText(bytes);
        if (json && !d.truncated) {
            try {
                return { text: JSON.stringify(JSON.parse(d.text), null, 2), truncated: false, note: null };
            } catch {
                return { ...d, note: 'Not valid JSON: showing the raw text.' };
            }
        }
        return { ...d, note: null };
    }, [bytes, json]);
    return (
        <div className="flex h-full flex-col">
            {(truncated || note) && (
                <div className="shrink-0 border-b border-border/60 px-4 py-1 text-[11px] text-muted-foreground">
                    {truncated ? `Showing the first ${formatBytes(TEXT_CAP)} of ${formatBytes(bytes.length)}.` : note}
                </div>
            )}
            <CodeView text={text} language={json ? 'json' : languageFor(name)} />
        </div>
    );
}

/** Read-only Monaco editor; the model and editor are disposed on change/unmount. */
export function CodeView({ text, language }: { text: string; language: string }) {
    const host = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const el = host.current;
        if (!el) return;
        initMonaco();
        const model = monaco.editor.createModel(text, language);
        const fontSize = Number(getSetting('editor.fontSize')) || 13;
        const editor = monaco.editor.create(el, {
            model,
            readOnly: true,
            domReadOnly: true,
            automaticLayout: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            renderValidationDecorations: 'off',
            renderLineHighlight: 'none',
            occurrencesHighlight: 'off',
            contextmenu: false,
            folding: true,
            lineNumbersMinChars: 3,
            padding: { top: 8, bottom: 8 },
            fontFamily: (getSetting('editor.fontFamily') as string) || undefined,
            fontSize: Math.max(11, fontSize - 1),
            fontLigatures: !!getSetting('editor.fontLigatures'),
            smoothScrolling: true,
            stickyScroll: { enabled: false },
            scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
            overviewRulerLanes: 0,
            hideCursorInOverviewRuler: true,
            guides: { indentation: false },
            wordWrap: 'off',
        });
        return () => {
            editor.dispose();
            model.dispose();
        };
    }, [text, language]);
    return <div ref={host} className="min-h-0 flex-1" />;
}

// ---------------------------------------------------------------- markdown

function MarkdownBody({ bytes, archive, path, lookup }: { bytes: Uint8Array; archive: Archive; path: string; lookup: PreviewProps['lookup'] }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [source, setSource] = useState(false);
    const text = useMemo(() => decodeText(bytes).text, [bytes]);

    useEffect(() => {
        const el = ref.current;
        if (!el || source) return;
        let alive = true;
        const urls: string[] = [];
        const html = marked.parse(text, { async: false, gfm: true }) as string;
        const tpl = document.createElement('template');
        tpl.innerHTML = DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form'], FORBID_ATTR: ['style'] });
        const pending: { img: HTMLImageElement; entry: ArchiveEntry }[] = [];
        tpl.content.querySelectorAll('img').forEach((img) => {
            const src = img.getAttribute('src') ?? '';
            if (/^(data|blob):/i.test(src)) return;
            img.removeAttribute('src'); // never hit the network from inside an archive
            const entry = /^[a-z][a-z0-9+.-]*:/i.test(src) ? undefined : lookup(resolveEntryPath(path, decodeURI(src)));
            if (entry) pending.push({ img, entry });
            else img.alt = img.alt || src;
        });
        tpl.content.querySelectorAll('a[href]').forEach((a) => a.setAttribute('title', a.getAttribute('href') ?? ''));
        el.replaceChildren(tpl.content);
        for (const { img, entry } of pending) {
            archive
                .read(entry)
                .then((b) => {
                    if (!alive) return;
                    const u = URL.createObjectURL(new Blob([b as BlobPart], { type: mimeFor(entry.path) }));
                    urls.push(u);
                    img.src = u;
                })
                .catch(() => undefined);
        }
        el.querySelectorAll<HTMLElement>('pre > code[class*="language-"]').forEach((code) => {
            const lang = /language-([\w+#-]+)/.exec(code.className)?.[1]?.toLowerCase();
            const known = lang && monaco.languages.getLanguages().find((l) => l.id === lang || l.aliases?.some((a) => a.toLowerCase() === lang));
            if (!known) return;
            void monaco.editor
                .colorize(code.textContent ?? '', known.id, { tabSize: 4 })
                .then((html) => {
                    if (alive && code.isConnected) code.innerHTML = html;
                })
                .catch(() => undefined);
        });
        return () => {
            alive = false;
            urls.forEach((u) => URL.revokeObjectURL(u));
        };
    }, [text, source, archive, path, lookup]);

    return (
        <div className="flex h-full flex-col">
            <div className="flex shrink-0 justify-end gap-0.5 border-b border-border/60 px-3 py-1">
                {(['Preview', 'Source'] as const).map((m) => (
                    <button
                        key={m}
                        type="button"
                        onClick={() => setSource(m === 'Source')}
                        className={cn(
                            'rounded px-2 py-0.5 text-[11px] text-muted-foreground transition-colors duration-150 ease-soft hover:text-foreground',
                            (m === 'Source') === source && 'bg-accent text-foreground',
                        )}
                    >
                        {m}
                    </button>
                ))}
            </div>
            {source ? (
                <CodeView text={text} language="markdown" />
            ) : (
                <div className="min-h-0 flex-1 overflow-auto">
                    <div ref={ref} className="qc-prose px-8 py-6" onClick={(e) => e.preventDefault()} />
                </div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------- hex

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'));

function HexDump({ bytes }: { bytes: Uint8Array }) {
    const shown = Math.min(bytes.length, HEX_CAP);
    const lines = useMemo(() => {
        const out: string[] = [];
        for (let off = 0; off < shown; off += 16) {
            let hex = '';
            let ascii = '';
            for (let i = 0; i < 16; i++) {
                const p = off + i;
                if (p < shown) {
                    const c = bytes[p];
                    hex += HEX[c] + (i === 7 ? '  ' : ' ');
                    ascii += c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : '·';
                } else {
                    hex += i === 7 ? '    ' : '   ';
                }
            }
            out.push(`${off.toString(16).toUpperCase().padStart(8, '0')}  ${hex} ${ascii}`);
        }
        return out.join('\n');
    }, [bytes, shown]);
    return (
        <div className="flex h-full flex-col">
            <div className="shrink-0 border-b border-border/60 px-4 py-1 text-[11px] text-muted-foreground">
                {bytes.length === 0 ? 'Empty file' : shown < bytes.length ? `Binary data · first ${formatBytes(shown)} of ${formatBytes(bytes.length)}` : `Binary data · ${formatBytes(bytes.length)}`}
            </div>
            <pre className="min-h-0 flex-1 overflow-auto px-4 py-2 font-mono text-[11.5px] leading-[18px] text-foreground/85 select-text">{lines}</pre>
        </div>
    );
}
