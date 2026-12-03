import { formatKeybinding } from '@/ui/lib/platform';
import { useBinding } from '@/ui/commands/keybindings';
import { Kbd } from '@/ui/components/ui/kbd';
import { cn } from '@/ui/lib/utils';

export function KeyCombo({ binding, className }: { binding?: string; className?: string }) {
    if (!binding) return null;
    return (
        <span className={cn('inline-flex items-center gap-1', className)}>
            {formatKeybinding(binding).map((p, i) => (
                <Kbd key={i}>{p}</Kbd>
            ))}
        </span>
    );
}

/** Shows the effective shortcut of a command (updates when the user rebinds it). */
export function CommandShortcut({ id, className }: { id: string; className?: string }) {
    const b = useBinding(id);
    return <KeyCombo binding={b} className={className} />;
}

export function shortcutText(binding?: string) {
    return binding ? formatKeybinding(binding).join(' ') : '';
}
