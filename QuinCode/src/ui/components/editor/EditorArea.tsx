import { Fragment } from 'react';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/ui/components/ui/resizable';
import { useEditor } from '@/ui/store/editor';
import { EditorGroupView } from './EditorGroupView';

export function EditorArea() {
    const groups = useEditor((s) => s.groups);
    if (groups.length === 1) return <EditorGroupView group={groups[0]} />;
    return (
        <ResizablePanelGroup key={groups.map((g) => g.id).join('|')} orientation="horizontal">
            {groups.map((g, i) => (
                <Fragment key={g.id}>
                    {i > 0 && <ResizableHandle className="bg-border/70" />}
                    <ResizablePanel id={g.id} minSize={180} defaultSize={`${100 / groups.length}%`}>
                        <EditorGroupView group={g} />
                    </ResizablePanel>
                </Fragment>
            ))}
        </ResizablePanelGroup>
    );
}
