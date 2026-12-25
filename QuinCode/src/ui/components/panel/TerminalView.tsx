import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { api } from '@/ui/lib/api';
import { startTerminal } from '@/ui/store/terminals';
import { useSettings, getSetting } from '@/ui/store/settings';

function cssVar(name: string) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function themeFromCss() {
    const dark = !document.documentElement.classList.contains('light');
    return {
        background: cssVar('--panel'),
        foreground: cssVar('--foreground'),
        cursor: cssVar('--primary'),
        cursorAccent: cssVar('--panel'),
        selectionBackground: dark ? '#ffffff30' : '#00000025',
        black: dark ? '#1e1e21' : '#2e2e33', red: '#f2555a', green: '#34d399', yellow: '#fbbf24', blue: '#60a5fa', magenta: '#c084fc', cyan: '#22d3ee',
        white: dark ? '#d4d4d8' : '#52525b', brightBlack: '#71717a', brightRed: '#fb7185', brightGreen: '#6ee7b7', brightYellow: '#fde68a',
        brightBlue: '#93c5fd', brightMagenta: '#d8b4fe', brightCyan: '#67e8f9', brightWhite: dark ? '#fafafa' : '#18181b',
    };
}

export function TerminalView({ id, visible }: { id: string; visible: boolean }) {
    const host = useRef<HTMLDivElement>(null);
    const termRef = useRef<Terminal | null>(null);
    const fitRef = useRef<FitAddon | null>(null);

    useEffect(() => {
        const term = new Terminal({
            fontFamily: getSetting<string>('terminal.fontFamily') || getSetting<string>('editor.fontFamily'),
            fontSize: getSetting<number>('terminal.fontSize'),
            cursorStyle: getSetting<'block' | 'bar' | 'underline'>('terminal.cursorStyle'),
            cursorBlink: getSetting<boolean>('terminal.cursorBlink'),
            scrollback: getSetting<number>('terminal.scrollback'),
            theme: themeFromCss(),
            allowProposedApi: true,
            macOptionIsMeta: true,
        });
        const fit = new FitAddon();
        term.loadAddon(fit);
        term.loadAddon(new WebLinksAddon((_e, uri) => void api.shell.openExternal(uri)));
        term.open(host.current!);
        termRef.current = term;
        fitRef.current = fit;

        const offData = api.terminal.onData((e) => e.id === id && term.write(e.data));
        const offExit = api.terminal.onExit((e) => e.id === id && term.write(`\r\n\x1b[2m[process exited${e.code !== undefined ? ` with code ${e.code}` : ''}]\x1b[0m\r\n`));
        const input = term.onData((d) => api.terminal.write(id, d));
        const resize = term.onResize(({ cols, rows }) => api.terminal.resize(id, cols, rows));
        const sel = term.onSelectionChange(() => {
            if (getSetting<boolean>('terminal.copyOnSelect') && term.hasSelection()) void navigator.clipboard.writeText(term.getSelection());
        });
        // Ctrl/Cmd+C copies when there is a selection; Ctrl+Shift+C/V copy/paste (standard on Linux).
        term.attachCustomKeyEventHandler((ev) => {
            if (ev.type !== 'keydown') return true;
            const mod = ev.ctrlKey || ev.metaKey;
            const key = ev.key.toLowerCase();
            if (mod && key === 'c' && (term.hasSelection() || ev.shiftKey)) {
                if (term.hasSelection()) {
                    void navigator.clipboard.writeText(term.getSelection());
                    term.clearSelection();
                }
                return false;
            }
            if (mod && key === 'v') {
                void navigator.clipboard.readText().then((t) => term.paste(t));
                return false;
            }
            return true;
        });

        const ro = new ResizeObserver(() => {
            if (!host.current?.offsetParent) return;
            try { fit.fit(); } catch { /* not visible */ }
        });
        ro.observe(host.current!);
        requestAnimationFrame(() => {
            try { fit.fit(); } catch { /* ignore */ }
            void startTerminal(id, term.cols || 80, term.rows || 24);
        });

        const unsub = useSettings.subscribe((s, p) => {
            if (s.overrides === p.overrides) return;
            term.options.fontFamily = getSetting<string>('terminal.fontFamily') || getSetting<string>('editor.fontFamily');
            term.options.fontSize = getSetting<number>('terminal.fontSize');
            term.options.cursorStyle = getSetting<'block' | 'bar' | 'underline'>('terminal.cursorStyle');
            term.options.cursorBlink = getSetting<boolean>('terminal.cursorBlink');
            term.options.theme = themeFromCss();
            try { fit.fit(); } catch { /* ignore */ }
        });
        const mo = new MutationObserver(() => (term.options.theme = themeFromCss()));
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });

        return () => {
            offData();
            offExit();
            input.dispose();
            resize.dispose();
            sel.dispose();
            ro.disconnect();
            mo.disconnect();
            unsub();
            term.dispose();
        };
    }, [id]);

    useEffect(() => {
        if (!visible) return;
        requestAnimationFrame(() => {
            try { fitRef.current?.fit(); } catch { /* ignore */ }
            termRef.current?.focus();
        });
    }, [visible]);

    return <div ref={host} className="qc-terminal absolute inset-0" style={{ display: visible ? 'block' : 'none' }} />;
}
