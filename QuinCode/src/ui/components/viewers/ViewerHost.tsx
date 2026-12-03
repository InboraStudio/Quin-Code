/**
 * Entry point used by the editor shell for every non-text tab (and markdown/shader/svg previews).
 * Each viewer is code-split (React.lazy) and isolated by an error boundary so a failing
 * viewer can never take the workbench down.
 */
import { Component, lazy, Suspense, type ComponentType, type ErrorInfo, type JSX, type ReactNode } from 'react';
import { FileQuestion, RotateCw } from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import { TooltipProvider } from '@/ui/components/ui/tooltip';
import { api } from '@/ui/lib/api';
import type { Tab } from '@/ui/store/editor';
import { Spinner, ViewerMessage } from './shared';

export interface ViewerProps {
    tab: Tab;
    visible: boolean;
}

const VIEWERS: Partial<Record<Tab['kind'], React.LazyExoticComponent<ComponentType<ViewerProps>>>> = {
    image: lazy(() => import('./ImageViewer')),
    svg: lazy(() => import('./SvgViewer')),
    pdf: lazy(() => import('./PdfViewer')),
    audio: lazy(() => import('./AudioViewer')),
    video: lazy(() => import('./VideoViewer')),
    model: lazy(() => import('./ModelViewer')),
    binary: lazy(() => import('./BinaryViewer')),
    markdown: lazy(() => import('./MarkdownPreview')),
    shader: lazy(() => import('./ShaderPreview')),
    archive: lazy(() => import('./ArchiveViewer')),
};

// Kinds that read a file from disk (text previews can also work from an untitled document).
const NEEDS_PATH = new Set<Tab['kind']>(['image', 'pdf', 'audio', 'video', 'model', 'binary', 'archive']);

interface BoundaryProps {
    title: string;
    children: ReactNode;
}

interface BoundaryState {
    error: Error | null;
    attempt: number;
}

class ViewerErrorBoundary extends Component<BoundaryProps, BoundaryState> {
    state: BoundaryState = { error: null, attempt: 0 };

    static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
        return { error: error instanceof Error ? error : new Error(String(error)) };
    }

    componentDidCatch(error: unknown, info: ErrorInfo) {
        console.error(`[viewer] ${this.props.title} crashed`, error, info.componentStack);
    }

    render() {
        const { error, attempt } = this.state;
        if (error) {
            return (
                <ViewerMessage tone="error" title={`The ${this.props.title} viewer crashed`} detail={error.message}>
                    <Button size="sm" variant="outline" className="mt-2 h-7 text-[12px]" onClick={() => this.setState({ error: null, attempt: attempt + 1 })}>
                        <RotateCw className="size-3.5" />
                        Retry
                    </Button>
                </ViewerMessage>
            );
        }
        // Changing the key on retry remounts the subtree from scratch.
        return <div key={attempt} className="contents">{this.props.children}</div>;
    }
}

function NoPreview({ tab }: { tab: Tab }) {
    return (
        <ViewerMessage icon={<FileQuestion strokeWidth={1.5} />} title="No preview available" detail={tab.path ?? tab.title}>
            {tab.path && (
                <Button size="sm" variant="outline" className="mt-2 h-7 text-[12px]" onClick={() => void api.shell.openPath(tab.path!)}>
                    Open with system app
                </Button>
            )}
        </ViewerMessage>
    );
}

export function ViewerHost({ tab, groupId, visible }: { tab: Tab; groupId: string; visible: boolean }): JSX.Element {
    const Viewer = VIEWERS[tab.kind];
    const label = tab.kind === 'markdown' ? 'Markdown' : tab.kind === 'svg' ? 'SVG' : tab.kind === 'pdf' ? 'PDF' : tab.kind;
    const missingPath = NEEDS_PATH.has(tab.kind) && !tab.path;

    return (
        <TooltipProvider delayDuration={400}>
            <div className="relative h-full w-full animate-fade-in overflow-hidden bg-editor text-[13px]" data-viewer={tab.kind} data-group={groupId}>
                {!Viewer || missingPath ? (
                    <NoPreview tab={tab} />
                ) : (
                    <ViewerErrorBoundary key={`${tab.kind}:${tab.key}`} title={label}>
                        <Suspense fallback={<Spinner />}>
                            <Viewer tab={tab} visible={visible} />
                        </Suspense>
                    </ViewerErrorBoundary>
                )}
            </div>
        </TooltipProvider>
    );
}
