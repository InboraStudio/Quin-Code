/** Terminal sessions (the xterm views live in components/panel/TerminalView). */
import { create } from 'zustand';
import { api, ShellInfo } from '../lib/api';
import { getSetting } from './settings';
import { useWorkspace } from './workspace';
import { notify } from './notifications';

export interface TerminalSession {
    id: string;
    title: string;
    shell?: ShellInfo;
    mode?: 'pty' | 'pipe';
    cwd?: string;
    exited?: number | null;
    status: 'starting' | 'running' | 'exited' | 'error';
}

interface TerminalState {
    sessions: TerminalSession[];
    activeId: string | null;
    shells: ShellInfo[];
    defaultShellId: string | null;
}

export const useTerminals = create<TerminalState>(() => ({ sessions: [], activeId: null, shells: [], defaultShellId: null }));

let seq = 0;

export async function loadShells(): Promise<ShellInfo[]> {
    try {
        const { shells, defaultId } = await api.terminal.shells();
        useTerminals.setState({ shells, defaultShellId: defaultId });
        return shells;
    } catch {
        return [];
    }
}

/** Creates the session record; the view calls `startTerminal` once xterm knows its size. */
export function createTerminal(shellId?: string): string {
    const id = `term-${Date.now().toString(36)}-${++seq}`;
    const st = useTerminals.getState();
    const pref = getSetting<string>('terminal.defaultShell');
    const sid = shellId || (pref && pref !== 'auto' ? pref : undefined) || st.defaultShellId || undefined;
    const shell = st.shells.find((s) => s.id === sid);
    const session: TerminalSession = { id, title: shell?.name ?? 'Terminal', shell, status: 'starting' };
    useTerminals.setState((s) => ({ sessions: [...s.sessions, session], activeId: id }));
    pendingShell.set(id, sid);
    return id;
}

const pendingShell = new Map<string, string | undefined>();

export async function startTerminal(id: string, cols: number, rows: number): Promise<void> {
    if (!pendingShell.has(id)) return;
    const shellId = pendingShell.get(id);
    pendingShell.delete(id);
    const cwd = useWorkspace.getState().root ?? undefined;
    const res = await api.terminal.create({ id, cwd, shellId, cols, rows });
    if (!res.ok) {
        patch(id, { status: 'error' });
        notify.error('Could not start terminal', res.error);
        return;
    }
    patch(id, { status: 'running', shell: res.shell, mode: res.mode, cwd: res.cwd, title: res.shell.name });
}

export function patch(id: string, p: Partial<TerminalSession>) {
    useTerminals.setState((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
}

export async function killTerminal(id: string): Promise<void> {
    pendingShell.delete(id);
    await api.terminal.kill(id).catch(() => undefined);
    useTerminals.setState((s) => {
        const idx = s.sessions.findIndex((x) => x.id === id);
        const sessions = s.sessions.filter((x) => x.id !== id);
        const activeId = s.activeId === id ? sessions[Math.max(0, idx - 1)]?.id ?? null : s.activeId;
        return { sessions, activeId };
    });
}

export function setActiveTerminal(id: string) {
    useTerminals.setState({ activeId: id });
}

let installed = false;
/** Exit events update session state (data events are consumed by each view). */
export function installTerminalListeners() {
    if (installed) return;
    installed = true;
    api.terminal.onExit(({ id, code }) => patch(id, { status: 'exited', exited: code ?? null }));
}
