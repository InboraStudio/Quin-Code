/**
 * Small building blocks shared by every asset viewer: toolbar, icon buttons, status line,
 * centred messages, formatting helpers and a couple of hooks (file reload, live document text).
 */
import { useEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type * as monaco from 'monaco-editor';
import { Button } from '@/ui/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { api } from '@/ui/lib/api';
import { samePath } from '@/ui/lib/paths';
import { cn } from '@/ui/lib/utils';
import { getDoc, useDocs } from '@/ui/store/documents';
import { notify } from '@/ui/store/notifications';
import type { Tab } from '@/ui/store/editor';

// ---------------------------------------------------------------- layout

export function Toolbar({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <div className={cn('flex h-9 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border/60 bg-panel px-2 text-[12px] [scrollbar-width:none]', className)}>
            {children}
        </div>
    );
}

export function ToolSep() {
    return <div className="mx-1 h-4 w-px shrink-0 bg-border" />;
}

export function ToolSpacer() {
    return <div className="flex-1" />;
}

export function ToolButton({
    label,
    active,
    className,
    children,
    side = 'bottom',
    ...props
}: ComponentProps<'button'> & { label: string; active?: boolean; side?: 'top' | 'bottom' | 'left' | 'right' }) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label={label}
                    aria-pressed={active}
                    className={cn('size-7 shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-4', active && 'bg-accent text-foreground', className)}
                    {...props}
                >
                    {children}
                </Button>
            </TooltipTrigger>
            <TooltipContent side={side}>{label}</TooltipContent>
        </Tooltip>
    );
}

export function StatusLine({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <div className={cn('flex h-6 shrink-0 items-center gap-3 overflow-hidden border-t border-border/60 bg-panel px-3 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums', className)}>
            {children}
        </div>
    );
}

export function Spinner({ className, label }: { className?: string; label?: string }) {
    return (
        <div className={cn('flex h-full w-full items-center justify-center gap-2 text-[12px] text-muted-foreground', className)}>
            <Loader2 className="size-4 animate-spin" />
            {label && <span>{label}</span>}
        </div>
    );
}

export function ViewerMessage({
    icon,
    title,
    detail,
    tone = 'muted',
    children,
}: {
    icon?: ReactNode;
    title: string;
    detail?: ReactNode;
    tone?: 'muted' | 'error';
    children?: ReactNode;
}) {
    return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center">
            <div className={cn('text-muted-foreground [&_svg]:size-8', tone === 'error' && 'text-destructive')}>
                {icon ?? (tone === 'error' ? <AlertTriangle strokeWidth={1.5} /> : null)}
            </div>
            <div className="text-[13px] font-medium">{title}</div>
            {detail && <div className="max-w-md text-[12px] break-words text-muted-foreground">{detail}</div>}
            {children}
        </div>
    );
}

// ---------------------------------------------------------------- formatting

export function formatBytes(n: number | null | undefined): string {
    if (n == null || !Number.isFinite(n)) return '—';
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i++;
    }
    return `${v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function formatTime(sec: number, withMs = false): string {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    const h = Math.floor(m / 60);
    const ss = withMs ? s.toFixed(1).padStart(4, '0') : Math.floor(s).toString().padStart(2, '0');
    return h > 0 ? `${h}:${(m % 60).toString().padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function errorMessage(err: unknown): string {
    if (err instanceof Error) return err.message;
    return String(err);
}

export function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

// ---------------------------------------------------------------- hooks

/** Returns a counter that increments whenever `path` changes on disk (via the workspace watcher). */
export function useFileReload(path: string | null | undefined): number {
    const [token, setToken] = useState(0);
    useEffect(() => {
        if (!path) return;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const off = api.fs.onChanged(({ changes }) => {
            if (!changes.some((c) => (c.type === 'change' || c.type === 'add') && samePath(c.path, path))) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => setToken((t) => t + 1), 200);
        });
        return () => {
            off();
            if (timer) clearTimeout(timer);
        };
    }, [path]);
    return token;
}

/**
 * Live text of a text tab: follows the shared Monaco model when one exists (debounced),
 * otherwise falls back to reading the file once.
 */
export function useDocText(tab: Tab, debounceMs = 150): { text: string | null; model: monaco.editor.ITextModel | null; error: string | null } {
    const revision = useDocs((s) => s.revision);
    const [state, setState] = useState<{ text: string | null; model: monaco.editor.ITextModel | null; error: string | null }>({ text: null, model: null, error: null });
    const reload = useFileReload(getDoc(tab.key) ? null : tab.path);

    useEffect(() => {
        const doc = getDoc(tab.key);
        if (doc) {
            const model = doc.model;
            setState({ text: model.getValue(), model, error: null });
            let timer: ReturnType<typeof setTimeout> | null = null;
            const sub = model.onDidChangeContent(() => {
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => {
                    if (!model.isDisposed()) setState({ text: model.getValue(), model, error: null });
                }, debounceMs);
            });
            const disp = model.onWillDispose(() => setState((s) => ({ ...s, model: null })));
            return () => {
                if (timer) clearTimeout(timer);
                sub.dispose();
                disp.dispose();
            };
        }
        if (!tab.path) {
            setState({ text: '', model: null, error: null });
            return;
        }
        let alive = true;
        api.fs
            .readText(tab.path, { force: true })
            .then((r) => {
                if (!alive) return;
                if (r.ok) setState({ text: r.content, model: null, error: null });
                else setState({ text: null, model: null, error: r.reason === 'too-large' ? 'File is too large to preview.' : 'File is not text.' });
            })
            .catch((err) => alive && setState({ text: null, model: null, error: errorMessage(err) }));
        return () => {
            alive = false;
        };
    }, [tab.key, tab.path, revision, reload, debounceMs]);

    return state;
}

/** Tracks an element's content-box size. */
export function useElementSize<T extends HTMLElement>(): [RefObject<T | null>, { width: number; height: number }] {
    const ref = useRef<T | null>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const ro = new ResizeObserver(([entry]) => {
            const r = entry.contentRect;
            setSize((s) => (s.width === r.width && s.height === r.height ? s : { width: r.width, height: r.height }));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    return [ref, size];
}

/** Copies text and reports through a toast. */
export async function copyText(text: string, what = 'Copied'): Promise<void> {
    try {
        await navigator.clipboard.writeText(text);
        notify.success(what, text);
    } catch {
        /* clipboard may be unavailable */
    }
}
