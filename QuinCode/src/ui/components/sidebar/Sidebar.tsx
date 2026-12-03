import { lazy, Suspense } from 'react';
import { useUI } from '@/ui/store/ui';
import { Explorer } from './Explorer';
import { SearchView } from './SearchView';
import { OutlineView } from './OutlineView';

const AssetsView = lazy(() => import('./AssetsView').then((m) => ({ default: m.AssetsView })));

export function Sidebar() {
    const view = useUI((s) => s.sidebarView);
    return (
        <aside key={view} className="h-full min-w-0 animate-fade-in overflow-hidden bg-sidebar">
            {view === 'explorer' && <Explorer />}
            {view === 'search' && <SearchView />}
            {view === 'outline' && <OutlineView />}
            {view === 'assets' && (
                <Suspense fallback={<div className="p-4 text-xs text-muted-foreground">Loading…</div>}>
                    <AssetsView />
                </Suspense>
            )}
        </aside>
    );
}
