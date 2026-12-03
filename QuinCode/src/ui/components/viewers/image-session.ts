/**
 * Keeps image edit sessions alive across tab switches. Viewer tabs unmount when another tab is
 * activated, so the viewer parks its document here on unmount and picks it up again on mount.
 * A session is discarded once no tab shows its file any more; unsaved edits then get a toast
 * with a last-chance "Save copy…" action instead of vanishing silently.
 */
import { basename, samePath } from '@/ui/lib/paths';
import { useEditor } from '@/ui/store/editor';
import { notify } from '@/ui/store/notifications';
import type { ImageDoc } from './image-doc';
import type { ToolId } from './image-editor';
import { exportImageAs } from './image-utils';

export interface ImageSession {
    doc: ImageDoc;
    editMode: boolean;
    tool: ToolId;
}

const sessions = new Map<string, ImageSession>();
const MAX_CLEAN = 4;
let unsubscribe: (() => void) | null = null;

function openPaths(): string[] {
    return useEditor.getState().groups.flatMap((g) => g.tabs.map((t) => t.path).filter((p): p is string => !!p));
}

function isOpen(path: string): boolean {
    return openPaths().some((p) => samePath(p, path));
}

function discard(path: string, s: ImageSession) {
    const doc = s.doc;
    if (!doc.getState().dirty) {
        doc.dispose();
        return;
    }
    let disposed = false;
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        doc.dispose();
    };
    const timer = setTimeout(dispose, 5 * 60 * 1000);
    notify.warning('Unsaved image edits were closed', `${basename(path)} had changes that were not saved.`, {
        label: 'Save copy…',
        onClick: () => {
            if (disposed) return;
            void exportImageAs(path, doc.base, doc.width, doc.height, 'png')
                .then((saved) => saved && notify.success('Image saved', saved))
                .catch((err) => notify.error('Save failed', err instanceof Error ? err.message : String(err)))
                .finally(() => {
                    clearTimeout(timer);
                    dispose();
                });
        },
    });
}

function sweep() {
    for (const [path, s] of sessions) {
        if (!isOpen(path)) {
            sessions.delete(path);
            discard(path, s);
        }
    }
    if (!sessions.size && unsubscribe) {
        unsubscribe();
        unsubscribe = null;
    }
}

/** Parks a session when its viewer unmounts. */
export function stashImageSession(path: string, s: ImageSession) {
    if (!isOpen(path)) {
        discard(path, s);
        return;
    }
    sessions.delete(path);
    sessions.set(path, s);
    // Bound memory: keep only the most recent clean sessions (dirty ones are always kept).
    const clean = [...sessions].filter(([, x]) => !x.doc.getState().dirty);
    for (const [p, x] of clean.slice(0, Math.max(0, clean.length - MAX_CLEAN))) {
        sessions.delete(p);
        x.doc.dispose();
    }
    unsubscribe ??= useEditor.subscribe(sweep);
}

/** Takes a parked session back (removing it from the cache). */
export function takeImageSession(path: string): ImageSession | undefined {
    for (const [p, s] of sessions) {
        if (samePath(p, path)) {
            sessions.delete(p);
            return s;
        }
    }
    return undefined;
}
