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

export function Workbench() {
    const sidebarVisible = useUI((s) => s.sidebarVisible);
    const panelVisible = useUI((s) => s.panelVisible);
    const panelMax = useUI((s) => s.panelMaximized);
    const zen = useUI((s) => s.zen);
    const showActivity = useSetting<boolean>('workbench.activityBar');
    const showStatus = useSetting<boolean>('workbench.statusBar');
    const right = useSetting<string>('workbench.sidebarPosition') === 'right';

    const sidebar = sidebarVisible && !zen && (
        <ResizablePanel id="sidebar" key="sidebar" defaultSize={260} minSize={170} maxSize="50%">
            <ErrorBoundary label="Sidebar"><Sidebar /></ErrorBoundary>
        </ResizablePanel>
    );
    const main = (
        <ResizablePanel id="main" key="main" minSize={300}>
            <ResizablePanelGroup orientation="vertical" key={panelVisible ? 'with-panel' : 'no-panel'}>
                {!(panelVisible && panelMax) && (
                    <ResizablePanel id="editor" minSize={120}>
                        <ErrorBoundary label="Editor"><EditorArea /></ErrorBoundary>
                    </ResizablePanel>
                )}
                {panelVisible && !zen && (
                    <>
                        {!panelMax && <ResizableHandle className="bg-transparent" />}
                        <ResizablePanel id="panel" defaultSize={panelMax ? '100%' : 260} minSize={100}>
                            <ErrorBoundary label="Panel"><Panel /></ErrorBoundary>
                        </ResizablePanel>
                    </>
                )}
            </ResizablePanelGroup>
        </ResizablePanel>
    );
    const layoutKey = `${sidebarVisible && !zen ? 's' : ''}${right ? 'r' : 'l'}`;

    return (
        <div className="flex h-full flex-col bg-background">
            {!zen && <TitleBar />}
            <div className="flex min-h-0 flex-1">
                {showActivity && !zen && !right && <ActivityBar />}
                <ResizablePanelGroup orientation="horizontal" key={layoutKey}>
                    {right ? main : sidebar}
                    {sidebarVisible && !zen && <ResizableHandle className="bg-border/60" />}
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
