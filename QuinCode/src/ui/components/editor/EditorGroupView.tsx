import { lazy, Suspense } from 'react';
import { Code2, Columns2, Eye } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/ui/toggle-group';
import { EditorGroup, openFile, moveTab, setActiveGroup, setTabMode, Tab, useEditor } from '@/ui/store/editor';
import { isTextKind, ViewerKind } from '@/ui/lib/file-types';
import { useSetting } from '@/ui/store/settings';
import { TabStrip, TAB_MIME, PATHS_MIME } from './TabStrip';
import { Breadcrumbs } from './Breadcrumbs';
import { MonacoEditor } from './MonacoEditor';
import { EditorWatermark } from './EditorWatermark';
import { ViewerHost } from '@/ui/components/viewers/ViewerHost';
import { cn } from '@/ui/lib/utils';
import { ErrorBoundary } from '@/ui/components/ErrorBoundary';

const SettingsEditor = lazy(() => import('@/ui/components/settings/SettingsEditor').then((m) => ({ default: m.SettingsEditor })));
const KeybindingsEditor = lazy(() => import('@/ui/components/settings/KeybindingsEditor').then((m) => ({ default: m.KeybindingsEditor })));
const Welcome = lazy(() => import('@/ui/components/settings/Welcome').then((m) => ({ default: m.Welcome })));

const PREVIEWABLE = new Set(['markdown', 'svg', 'shader']);

function ModeSwitch({ group, tab }: { group: EditorGroup; tab: Tab }) {
    return (
        <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={tab.mode ?? 'source'}
            onValueChange={(v) => v && setTabMode(group.id, tab.id, v as Tab['mode'])}
            className="h-5 shrink-0 rounded-md"
        >
            <ToggleGroupItem value="source" aria-label="Source" title="Source" className="h-5 min-w-0 px-1.5"><Code2 className="size-3" /></ToggleGroupItem>
            <ToggleGroupItem value="split" aria-label="Split" title="Source + Preview" className="h-5 min-w-0 px-1.5"><Columns2 className="size-3" /></ToggleGroupItem>
            <ToggleGroupItem value="preview" aria-label="Preview" title="Preview" className="h-5 min-w-0 px-1.5"><Eye className="size-3" /></ToggleGroupItem>
        </ToggleGroup>
    );
}

function Spinner() {
    return <div className="grid h-full place-items-center text-xs text-muted-foreground">Loading…</div>;
}

export function EditorGroupView({ group }: { group: EditorGroup }) {
    const focused = useEditor((s) => s.activeGroupId === group.id);
    const multi = useEditor((s) => s.groups.length > 1);
    const breadcrumbs = useSetting<boolean>('workbench.breadcrumbs');
    const tab = group.tabs.find((t) => t.id === group.activeTabId) ?? null;

    const textKind = !!tab && isTextKind(tab.kind as ViewerKind);
    const previewable = !!tab && PREVIEWABLE.has(tab.kind);
    const mode = previewable ? tab!.mode ?? 'source' : 'source';
    const showMonaco = textKind && mode !== 'preview';
    const showViewer = !!tab && !['settings', 'keybindings', 'welcome'].includes(tab.kind) && (!textKind || (previewable && mode !== 'source'));

    const onDrop = async (e: React.DragEvent) => {
        const tabData = e.dataTransfer.getData(TAB_MIME);
        const paths = e.dataTransfer.getData(PATHS_MIME);
        if (!tabData && !paths) return;
        e.preventDefault();
        e.stopPropagation();
        if (tabData) {
            const { groupId, tabId } = JSON.parse(tabData);
            moveTab(groupId, tabId, group.id);
        } else {
            for (const p of JSON.parse(paths) as string[]) await openFile(p, { groupId: group.id });
        }
    };

    return (
        <section
            className={cn('flex h-full min-w-0 flex-col bg-tabbar', multi && !focused && '[&_.qc-content]:opacity-[0.97]')}
            onMouseDownCapture={() => setActiveGroup(group.id)}
            onFocusCapture={() => setActiveGroup(group.id)}
        >
            <TabStrip group={group} focused={focused || !multi} />
            {tab && ((breadcrumbs && tab.path) || previewable) && (
                <div className="flex h-6 shrink-0 items-center bg-tab-active pr-2">
                    <div className="min-w-0 flex-1">{breadcrumbs && tab.path && <Breadcrumbs tab={tab} />}</div>
                    {previewable && <ModeSwitch group={group} tab={tab} />}
                </div>
            )}
            <div
                className="qc-content relative min-h-0 flex-1 bg-editor"
                onDragOver={(e) => {
                    if (e.dataTransfer.types.includes(TAB_MIME) || e.dataTransfer.types.includes(PATHS_MIME)) e.preventDefault();
                }}
                onDrop={onDrop}
            >
                {/* Monaco stays mounted for the whole life of the group (fast tab switches). */}
                <div className={cn('absolute inset-y-0 left-0', mode === 'split' && showMonaco ? 'right-1/2 border-r border-border' : 'right-0')} style={{ visibility: showMonaco ? 'visible' : 'hidden' }}>
                    <MonacoEditor groupId={group.id} tabId={textKind ? tab!.id : null} docKey={textKind ? tab!.key : null} visible={showMonaco} />
                </div>
                {showViewer && tab && (
                    <div className={cn('absolute inset-y-0 right-0', mode === 'split' && showMonaco ? 'left-1/2' : 'left-0')}>
                        <ErrorBoundary label="Viewer" resetKey={tab.id}><ViewerHost key={tab.id} tab={tab} groupId={group.id} visible /></ErrorBoundary>
                    </div>
                )}
                {tab?.kind === 'settings' && (
                    <div className="absolute inset-0 animate-fade-in bg-editor"><ErrorBoundary label="Settings"><Suspense fallback={<Spinner />}><SettingsEditor /></Suspense></ErrorBoundary></div>
                )}
                {tab?.kind === 'keybindings' && (
                    <div className="absolute inset-0 animate-fade-in bg-editor"><ErrorBoundary label="Keyboard Shortcuts"><Suspense fallback={<Spinner />}><KeybindingsEditor /></Suspense></ErrorBoundary></div>
                )}
                {tab?.kind === 'welcome' && (
                    <div className="absolute inset-0 animate-fade-in bg-editor"><ErrorBoundary label="Welcome"><Suspense fallback={<Spinner />}><Welcome /></Suspense></ErrorBoundary></div>
                )}
                {!tab && <EditorWatermark />}
            </div>
        </section>
    );
}
