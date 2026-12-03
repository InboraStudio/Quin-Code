import { ChevronRight } from 'lucide-react';
import { FileIcon } from '@/ui/components/FileIcon';
import { Tab } from '@/ui/store/editor';
import { relativeToRoot, revealInExplorer, useWorkspace } from '@/ui/store/workspace';
import { useUI } from '@/ui/store/ui';
import { sep } from '@/ui/lib/paths';

export function Breadcrumbs({ tab }: { tab: Tab }) {
    const root = useWorkspace((s) => s.root);
    const name = useWorkspace((s) => s.name);
    if (!tab.path) return null;
    const rel = root ? relativeToRoot(tab.path) : tab.path;
    const inside = root && rel !== tab.path;
    const parts = rel.split(/[\\/]/).filter(Boolean);
    const reveal = (i: number) => {
        if (!root || !inside) return;
        const target = [root, ...parts.slice(0, i + 1)].join(sep(root));
        useUI.setState({ sidebarView: 'explorer', sidebarVisible: true });
        void revealInExplorer(target);
    };
    return (
        <div className="flex h-6 shrink-0 items-center gap-0.5 overflow-hidden bg-tab-active px-3 text-[12px] text-muted-foreground">
            {inside && (
                <>
                    <button className="shrink-0 rounded px-1 hover:bg-accent hover:text-foreground" onClick={() => reveal(-1)}>{name}</button>
                    <ChevronRight className="size-3 shrink-0 opacity-60" />
                </>
            )}
            {parts.map((p, i) => {
                const last = i === parts.length - 1;
                return (
                    <span key={i} className="flex min-w-0 items-center gap-0.5">
                        <button className={`flex min-w-0 items-center gap-1 rounded px-1 hover:bg-accent hover:text-foreground ${last ? 'text-foreground' : ''}`} onClick={() => reveal(i)}>
                            {last && <FileIcon path={tab.path!} className="size-3.5" />}
                            <span className="truncate">{p}</span>
                        </button>
                        {!last && <ChevronRight className="size-3 shrink-0 opacity-60" />}
                    </span>
                );
            })}
        </div>
    );
}
