/**
 * Promise-based modal dialogs rendered by <DialogHost/> with shadcn AlertDialog / Dialog.
 *   const choice = await ask({ title, actions: [...] })
 *   const name = await prompt({ title, value })
 */
import { create } from 'zustand';

export interface DialogAction<T extends string = string> {
    value: T;
    label: string;
    variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost';
}

interface AskRequest {
    kind: 'ask';
    id: number;
    title: string;
    description?: string;
    detail?: string[];
    actions: DialogAction[];
    cancelValue: string;
    resolve(value: string): void;
}

interface PromptRequest {
    kind: 'prompt';
    id: number;
    title: string;
    description?: string;
    value: string;
    placeholder?: string;
    okLabel: string;
    selectBaseName?: boolean;
    validate?: (value: string) => string | null;
    resolve(value: string | null): void;
}

type Request = AskRequest | PromptRequest;

interface DialogState {
    queue: Request[];
}

let seq = 0;
export const useDialogs = create<DialogState>(() => ({ queue: [] }));

function enqueue(req: Request) {
    useDialogs.setState((s) => ({ queue: [...s.queue, req] }));
}

export function resolveTop(value: string | null) {
    const [top, ...rest] = useDialogs.getState().queue;
    if (!top) return;
    useDialogs.setState({ queue: rest });
    if (top.kind === 'ask') top.resolve(value ?? top.cancelValue);
    else top.resolve(value);
}

export function ask<T extends string>(opts: { title: string; description?: string; detail?: string[]; actions: DialogAction<T>[]; cancelValue: T }): Promise<T> {
    return new Promise((resolve) => enqueue({ kind: 'ask', id: ++seq, ...opts, resolve: resolve as (v: string) => void }));
}

export function prompt(opts: { title: string; description?: string; value?: string; placeholder?: string; okLabel?: string; selectBaseName?: boolean; validate?: (v: string) => string | null }): Promise<string | null> {
    return new Promise((resolve) =>
        enqueue({ kind: 'prompt', id: ++seq, title: opts.title, description: opts.description, value: opts.value ?? '', placeholder: opts.placeholder, okLabel: opts.okLabel ?? 'OK', selectBaseName: opts.selectBaseName, validate: opts.validate, resolve }),
    );
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export function askUnsaved(names: string[]): Promise<UnsavedChoice> {
    const many = names.length > 1;
    return ask<UnsavedChoice>({
        title: many ? `Save changes to ${names.length} files?` : `Save changes to ${names[0]}?`,
        description: "Your changes will be lost if you don't save them.",
        detail: many ? names : undefined,
        actions: [
            { value: 'discard', label: "Don't Save", variant: 'ghost' },
            { value: 'cancel', label: 'Cancel', variant: 'outline' },
            { value: 'save', label: many ? 'Save All' : 'Save', variant: 'default' },
        ],
        cancelValue: 'cancel',
    });
}
