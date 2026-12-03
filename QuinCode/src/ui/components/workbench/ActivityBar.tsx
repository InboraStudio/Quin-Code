import { Files, Search, Boxes, ListTree, Settings, SquareTerminal, Keyboard } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/ui/dropdown-menu';
import { showSidebarView, useUI, SidebarView } from '@/ui/store/ui';
import { executeCommand } from '@/ui/commands/registry';
import { useBinding } from '@/ui/commands/keybindings';
import { formatKeybinding } from '@/ui/lib/platform';
import { cn } from '@/ui/lib/utils';

const VIEWS: { id: SidebarView; label: string; icon: typeof Files; command?: string }[] = [
    { id: 'explorer', label: 'Explorer', icon: Files, command: 'workbench.showExplorer' },
    { id: 'search', label: 'Search', icon: Search, command: 'workbench.findInFiles' },
    { id: 'assets', label: 'Assets', icon: Boxes },
    { id: 'outline', label: 'Outline', icon: ListTree },
];

function ViewButton({ id, label, icon: Icon, command }: (typeof VIEWS)[number]) {
    const active = useUI((s) => s.sidebarVisible && s.sidebarView === id);
    const binding = useBinding(command ?? '');
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    aria-label={label}
                    aria-pressed={active}
                    onClick={() => showSidebarView(id)}
                    className={cn(
                        'relative grid size-10 place-items-center rounded-lg text-muted-foreground transition-colors hover:text-foreground',
                        active && 'bg-accent text-foreground before:absolute before:-left-1.5 before:h-5 before:w-[3px] before:rounded-full before:bg-primary',
                    )}
                >
                    <Icon className="size-5" strokeWidth={1.7} />
                </button>
            </TooltipTrigger>
            <TooltipContent side="right">
                {label}
                {binding && <span className="ml-2 opacity-70">{formatKeybinding(binding).join(' ')}</span>}
            </TooltipContent>
        </Tooltip>
    );
}

export function ActivityBar() {
    return (
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-border/60 bg-activitybar py-2">
            {VIEWS.map((v) => (
                <ViewButton key={v.id} {...v} />
            ))}
            <div className="mt-auto flex flex-col items-center gap-1">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button aria-label="Terminal" onClick={() => void executeCommand('workbench.toggleTerminal')} className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:text-foreground">
                            <SquareTerminal className="size-5" strokeWidth={1.7} />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">Terminal</TooltipContent>
                </Tooltip>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button aria-label="Manage" className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground">
                            <Settings className="size-5" strokeWidth={1.7} />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="right" align="end" className="w-56">
                        <DropdownMenuItem onSelect={() => void executeCommand('workbench.commandPalette')}>Command Palette…</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => void executeCommand('workbench.openSettings')}><Settings className="size-4" />Settings</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void executeCommand('workbench.openKeybindings')}><Keyboard className="size-4" />Keyboard Shortcuts</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void executeCommand('workbench.toggleTheme')}>Toggle Light / Dark</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => void executeCommand('help.about')}>About QuinCode</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </nav>
    );
}
