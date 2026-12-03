/**
 * Command registry: every action in the app (menus, palette, shortcuts, context menus)
 * goes through here, so behaviour is consistent and every command is searchable.
 */
import { create } from 'zustand';
import { notify } from '../store/notifications';

export interface Command {
    id: string;
    title: string;
    category: string;
    /** Runs anywhere, including inside text inputs (e.g. Save, Command Palette). */
    global?: boolean;
    /** Hidden from the command palette. */
    hidden?: boolean;
    /** Only offered when true (palette + keybinding dispatch). */
    when?: () => boolean;
    run: (...args: any[]) => unknown;
}

const commands = new Map<string, Command>();

/** Bumps whenever commands change so palette lists can re-read. */
export const useCommandsVersion = create<{ v: number }>(() => ({ v: 0 }));

export function registerCommand(cmd: Command): () => void {
    commands.set(cmd.id, cmd);
    useCommandsVersion.setState((s) => ({ v: s.v + 1 }));
    return () => {
        if (commands.get(cmd.id) === cmd) commands.delete(cmd.id);
        useCommandsVersion.setState((s) => ({ v: s.v + 1 }));
    };
}

export function registerCommands(list: Command[]): () => void {
    const disposers = list.map(registerCommand);
    return () => disposers.forEach((d) => d());
}

export function getCommand(id: string): Command | undefined {
    return commands.get(id);
}

export function allCommands(): Command[] {
    return [...commands.values()];
}

export function isEnabled(cmd: Command): boolean {
    try {
        return !cmd.when || cmd.when();
    } catch {
        return false;
    }
}

export async function executeCommand(id: string, ...args: unknown[]): Promise<unknown> {
    const cmd = commands.get(id);
    if (!cmd) {
        console.warn(`[commands] unknown command ${id}`);
        return undefined;
    }
    if (!isEnabled(cmd)) return undefined;
    try {
        return await cmd.run(...args);
    } catch (err: any) {
        notify.error(`Command failed: ${cmd.title}`, err?.message ?? String(err));
        return undefined;
    }
}
