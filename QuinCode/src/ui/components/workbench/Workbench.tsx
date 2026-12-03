import { useEffect, useRef, type RefObject } from 'react';
import type { PanelImperativeHandle, PanelSize } from 'react-resizable-panels';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ui/resizable';
import { useUI } from '@/ui/store/ui';
import { useSetting } from '@/ui/store/settings';
import { TitleBar } from './TitleBar';
import { ActivityBar } from './ActivityBar';
import { StatusBar } from './StatusBar';
import { CommandPalette } from './CommandPalette';
import { DialogHost } from './DialogHost';
import { Sidebar } from '@/ui/components/sidebar/Sidebar';
import { EditorArea } from '@/ui/components/editor/EditorArea';
import { Panel } from '@/ui/components/panel/Panel';
import { ErrorBoundary } from '@/ui/components/ErrorBoundary';
import { cn } from '@/ui/lib/utils';

const SIDEBAR_SIZE = 260;
const PANEL_SIZE = 260;
/** Must match the flex-grow transition in globals.css ([data-qc-animating]). */
const LAYOUT_MS = 320;

/**
 * Panels stay mounted for the life of the window and are collapsed/expanded through the
 * imperative API. Earlier versions re-keyed the layout on every toggle, which remounted the
 * editor (Monaco, terminals) and made toggles jump. Now a toggle animates flex-grow briefly.
 */
function useCollapse(ref: RefObject<PanelImperativeHandle | null>, open: boolean, root: RefObject<HTMLDivElement | null>, fallbackSize: number) {
    const first = useRef(true);
    useEffect(() => {
        const panel = ref.current;
        if (!panel) return;
        if (first.current) {
            first.current = false;
            return; // initial state comes from defaultSize
        }
        if (open === !panel.isCollapsed()) return;
        const el = root.current;
        el?.setAttribute('data-qc-animating', '');
        // Let the transition rule apply before the size changes.
        const raf = requestAnimationFrame(() => {
            if (open) {
                panel.expand();
                // A panel that started collapsed has no "previous size" to return to.
                if (panel.getSize().inPixels < fallbackSize * 0.6) panel.resize(fallbackSize);
            } else {
                panel.collapse();
            }
        });
        const t = window.setTimeout(() => el?.removeAttribute('data-qc-animating'), LAYOUT_MS + 40);
        return () => {
            cancelAnimationFrame(raf);
            window.clearTimeout(t);
            el?.removeAttribute('data-qc-animating');
        };
    }, [open, ref, root, fallbackSize]);
}

/** Keeps the store in sync when the user drags a collapsible panel shut (or open). */
function syncVisibility(key: 'sidebarVisible' | 'panelVisible') {
    return (size: PanelSize) => {
        const visible = size.inPixels > 0;
        if (useUI.getState()[key] !== visible && !document.querySelector('[data-qc-animating]')) useUI.setState({ [key]: visible } as never);
    };
}

export function Workbench() {
    const sidebarVisible = useUI((s) => s.sidebarVisible);
    const panelVisible = useUI((s) => s.panelVisible);
    const panelMax = useUI((s) => s.panelMaximized);
    const zen = useUI((s) => s.zen);
    const showActivity = useSetting<boolean>('workbench.activityBar');
    const showStatus = useSetting<boolean>('workbench.statusBar');
    const right = useSetting<string>('workbench.sidebarPosition') === 'right';

    const rootRef = useRef<HTMLDivElement>(null);
    const sidebarRef = useRef<PanelImperativeHandle>(null);
    const panelRef = useRef<PanelImperativeHandle>(null);
    const editorRef = useRef<PanelImperativeHandle>(null);

    const sidebarOpen = sidebarVisible && !zen;
    const panelOpen = panelVisible && !zen;
    const editorOpen = !(panelOpen && panelMax);

    useCollapse(sidebarRef, sidebarOpen, rootRef, SIDEBAR_SIZE);
    useCollapse(panelRef, panelOpen, rootRef, PANEL_SIZE);
    useCollapse(editorRef, editorOpen, rootRef, 400);

    const sidebar = (
        <ResizablePanel
            id="sidebar"
            key="sidebar"
            panelRef={sidebarRef}
            collapsible
            collapsedSize={0}
            defaultSize={sidebarOpen ? SIDEBAR_SIZE : 0}
            minSize={170}
            maxSize="50%"
            onResize={syncVisibility('sidebarVisible')}
            className="overflow-hidden"
        >
            <div className="h-full min-w-[170px]" inert={!sidebarOpen}>
                <ErrorBoundary label="Sidebar"><Sidebar /></ErrorBoundary>
            </div>
        </ResizablePanel>
    );
    const main = (
        <ResizablePanel id="main" key="main" minSize={300}>
            <ResizablePanelGroup orientation="vertical">
                <ResizablePanel id="editor" panelRef={editorRef} collapsible collapsedSize={0} minSize={120} defaultSize={editorOpen ? undefined : 0} className="overflow-hidden">
                    <ErrorBoundary label="Editor"><EditorArea /></ErrorBoundary>
                </ResizablePanel>
                <ResizableHandle className={cn('bg-transparent', (!panelOpen || panelMax) && 'pointer-events-none opacity-0')} />
                <ResizablePanel
                    id="panel"
                    panelRef={panelRef}
                    collapsible
                    collapsedSize={0}
                    minSize={100}
                    defaultSize={panelOpen ? (panelMax ? '100%' : PANEL_SIZE) : 0}
                    onResize={syncVisibility('panelVisible')}
                    className="overflow-hidden"
                >
                    <div className="h-full" inert={!panelOpen}>
                        <ErrorBoundary label="Panel"><Panel /></ErrorBoundary>
                    </div>
                </ResizablePanel>
            </ResizablePanelGroup>
        </ResizablePanel>
    );
    const handle = <ResizableHandle className={cn('bg-border/60 transition-opacity duration-200', !sidebarOpen && 'pointer-events-none opacity-0')} />;

    return (
        <div ref={rootRef} className="flex h-full flex-col bg-background">
            {!zen && <TitleBar />}
            <div className="flex min-h-0 flex-1">
                {showActivity && !zen && !right && <ActivityBar />}
                {/* Only the sidebar side changes the panel order, so only that remounts. */}
                <ResizablePanelGroup orientation="horizontal" key={right ? 'r' : 'l'}>
                    {right ? main : sidebar}
                    {handle}
                    {right ? sidebar : main}
                </ResizablePanelGroup>
                {showActivity && !zen && right && <ActivityBar />}
            </div>
            {showStatus && !zen && <StatusBar />}
            <ErrorBoundary label="Command palette"><CommandPalette /></ErrorBoundary>
            <DialogHost />
        </div>
    );
}
