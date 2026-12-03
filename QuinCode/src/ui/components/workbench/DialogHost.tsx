import { useEffect, useRef, useState } from 'react';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/ui/components/ui/alert-dialog';
import { Button } from '@/ui/components/ui/button';
import { Input } from '@/ui/components/ui/input';
import { resolveTop, useDialogs } from '@/ui/store/dialogs';
import { suspendKeybindings } from '@/ui/commands/keybindings';

function PromptBody({ req }: { req: Extract<ReturnType<typeof useDialogs.getState>['queue'][number], { kind: 'prompt' }> }) {
    const [value, setValue] = useState(req.value);
    const ref = useRef<HTMLInputElement>(null);
    const error = req.validate?.(value) ?? null;
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.focus();
        const dot = req.value.lastIndexOf('.');
        el.setSelectionRange(0, req.selectBaseName && dot > 0 ? dot : req.value.length);
    }, [req.id]);
    return (
        <form onSubmit={(e) => { e.preventDefault(); if (!error && value.trim()) resolveTop(value.trim()); }} className="grid gap-4">
            <AlertDialogHeader>
                <AlertDialogTitle>{req.title}</AlertDialogTitle>
                {req.description && <AlertDialogDescription>{req.description}</AlertDialogDescription>}
            </AlertDialogHeader>
            <div className="grid gap-1.5">
                <Input ref={ref} value={value} placeholder={req.placeholder} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} spellCheck={false} />
                {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
            <AlertDialogFooter>
                <Button type="button" variant="outline" onClick={() => resolveTop(null)}>Cancel</Button>
                <Button type="submit" disabled={!!error || !value.trim()}>{req.okLabel}</Button>
            </AlertDialogFooter>
        </form>
    );
}

export function DialogHost() {
    const top = useDialogs((s) => s.queue[0]);
    useEffect(() => {
        suspendKeybindings(!!top);
        return () => suspendKeybindings(false);
    }, [!!top]);
    return (
        <AlertDialog open={!!top} onOpenChange={(o) => !o && resolveTop(null)}>
            <AlertDialogContent className="sm:max-w-md" onEscapeKeyDown={() => resolveTop(null)}>
                {top?.kind === 'prompt' && <PromptBody key={top.id} req={top} />}
                {top?.kind === 'ask' && (
                    <>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{top.title}</AlertDialogTitle>
                            {top.description && <AlertDialogDescription>{top.description}</AlertDialogDescription>}
                        </AlertDialogHeader>
                        {top.detail && (
                            <ul className="max-h-40 overflow-y-auto rounded-md border border-border bg-muted/40 px-3 py-2 text-[13px]">
                                {top.detail.map((d, i) => <li key={i} className="truncate">{d}</li>)}
                            </ul>
                        )}
                        <AlertDialogFooter>
                            {top.actions.map((a, i) => (
                                <Button key={a.value} variant={a.variant ?? 'default'} autoFocus={i === top.actions.length - 1} onClick={() => resolveTop(a.value)} className={a.variant === 'ghost' ? 'sm:mr-auto' : ''}>
                                    {a.label}
                                </Button>
                            ))}
                        </AlertDialogFooter>
                    </>
                )}
            </AlertDialogContent>
        </AlertDialog>
    );
}
