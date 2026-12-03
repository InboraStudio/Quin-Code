import { useBinding } from '@/ui/commands/keybindings';
import { getCommand, executeCommand } from '@/ui/commands/registry';
import { KeyCombo } from '@/ui/components/Shortcut';

const HINTS = ['workbench.commandPalette', 'workbench.quickOpen', 'file.new', 'file.openFolder', 'workbench.findInFiles', 'workbench.toggleTerminal', 'workbench.openSettings'];

function Hint({ id }: { id: string }) {
    const b = useBinding(id);
    const cmd = getCommand(id);
    if (!cmd) return null;
    return (
        <button className="contents" onClick={() => void executeCommand(id)}>
            <span className="text-right text-muted-foreground transition-colors hover:text-foreground">{cmd.title}</span>
            <KeyCombo binding={b} />
        </button>
    );
}

export function EditorWatermark() {
    return (
        <div className="absolute inset-0 grid select-none place-items-center">
            <div className="flex flex-col items-center gap-8">
                <img src="./icon.png" alt="" className="size-20 opacity-20 grayscale" draggable={false} onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
                <div className="grid grid-cols-[auto_auto] items-center gap-x-4 gap-y-2.5 text-[13px]">
                    {HINTS.map((id) => (
                        <Hint key={id} id={id} />
                    ))}
                </div>
            </div>
        </div>
    );
}
