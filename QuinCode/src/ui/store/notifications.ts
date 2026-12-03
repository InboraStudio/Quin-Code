/**
 * Notifications: toasts (sonner) + an in-memory log shown in the Output panel.
 */
import { toast } from 'sonner';
import { create } from 'zustand';

export interface LogEntry {
    id: number;
    time: number;
    level: 'info' | 'success' | 'warning' | 'error';
    title: string;
    detail?: string;
}

interface LogState {
    entries: LogEntry[];
    unread: number;
    markRead(): void;
    clear(): void;
}

let seq = 0;
export const useLog = create<LogState>((set) => ({
    entries: [],
    unread: 0,
    markRead: () => set({ unread: 0 }),
    clear: () => set({ entries: [], unread: 0 }),
}));

function push(level: LogEntry['level'], title: string, detail?: string) {
    useLog.setState((s) => ({
        entries: [...s.entries.slice(-499), { id: ++seq, time: Date.now(), level, title, detail }],
        unread: level === 'error' || level === 'warning' ? s.unread + 1 : s.unread,
    }));
}

export interface NotifyAction {
    label: string;
    onClick: () => void;
}

export const notify = {
    info(title: string, detail?: string, action?: NotifyAction) {
        push('info', title, detail);
        toast(title, { description: detail, action });
    },
    success(title: string, detail?: string) {
        push('success', title, detail);
        toast.success(title, { description: detail });
    },
    warning(title: string, detail?: string, action?: NotifyAction) {
        push('warning', title, detail);
        toast.warning(title, { description: detail, action });
    },
    error(title: string, detail?: string, action?: NotifyAction) {
        push('error', title, detail);
        toast.error(title, { description: detail, action, duration: 8000 });
    },
    /** Log only (no toast). */
    log(title: string, detail?: string) {
        push('info', title, detail);
    },
};
