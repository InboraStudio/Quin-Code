/** Aggregates Monaco markers (diagnostics) for the status bar and the Problems panel. */
import * as monaco from 'monaco-editor';
import { create } from 'zustand';
import { useUI } from './ui';

export interface Problem {
    path: string;
    uri: string;
    message: string;
    severity: 'error' | 'warning' | 'info';
    line: number;
    column: number;
    endColumn: number;
    source?: string;
    code?: string;
}

export const useProblems = create<{ items: Problem[] }>(() => ({ items: [] }));

function sev(s: monaco.MarkerSeverity): Problem['severity'] {
    return s === monaco.MarkerSeverity.Error ? 'error' : s === monaco.MarkerSeverity.Warning ? 'warning' : 'info';
}

let timer: ReturnType<typeof setTimeout> | null = null;
function recompute() {
    timer = null;
    const items: Problem[] = monaco.editor
        .getModelMarkers({})
        .filter((m) => m.severity >= monaco.MarkerSeverity.Info && m.resource.scheme === 'file')
        .map((m) => ({
            path: m.resource.fsPath,
            uri: m.resource.toString(),
            message: m.message,
            severity: sev(m.severity),
            line: m.startLineNumber,
            column: m.startColumn,
            endColumn: m.endLineNumber === m.startLineNumber ? m.endColumn : m.startColumn,
            source: m.source,
            code: typeof m.code === 'string' ? m.code : m.code?.value,
        }));
    useProblems.setState({ items });
    useUI.setState({ problems: { errors: items.filter((i) => i.severity === 'error').length, warnings: items.filter((i) => i.severity === 'warning').length } });
}

let installed = false;
export function installProblemsListener() {
    if (installed) return;
    installed = true;
    monaco.editor.onDidChangeMarkers(() => {
        if (!timer) timer = setTimeout(recompute, 150);
    });
    // Models that go away take their markers with them.
    monaco.editor.onWillDisposeModel(() => {
        if (!timer) timer = setTimeout(recompute, 150);
    });
}
