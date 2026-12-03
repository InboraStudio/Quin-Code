/**
 * One Monaco editor per editor group. Tabs swap models (one model per file, shared across
 * groups), and each tab keeps its own view state (scroll, cursor, folding) — bugs B1, B8.
 */
import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import { getDoc } from '@/ui/store/documents';
import { promotePreviewForKey, setActiveGroup, useEditor } from '@/ui/store/editor';
import { useUI } from '@/ui/store/ui';
import { getSetting, useSettings } from '@/ui/store/settings';
import { initMonaco, registerEditor } from '@/ui/monaco/setup';
import { BackgroundOverlay } from './BackgroundOverlay';

const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>();

export function forgetViewState(tabId: string) {
    viewStates.delete(tabId);
}

/** Map settings to Monaco options. */
function optionsFrom(): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions {
    const get = (k: string) => getSetting<any>(k);
    const rulers = (get('editor.rulers') as unknown[] | undefined) ?? [];
    const guides = get('editor.guides') as boolean;
    return {
        fontFamily: get('editor.fontFamily'),
        fontSize: get('editor.fontSize'),
        lineHeight: get('editor.lineHeight'),
        fontLigatures: get('editor.fontLigatures'),
        fontWeight: String(get('editor.fontWeight')),
        tabSize: get('editor.tabSize'),
        insertSpaces: get('editor.insertSpaces'),
        detectIndentation: get('editor.detectIndentation'),
        autoIndent: get('editor.autoIndent'),
        wordWrap: get('editor.wordWrap'),
        wordWrapColumn: get('editor.wordWrapColumn'),
        lineNumbers: get('editor.lineNumbers'),
        minimap: { enabled: get('editor.minimap'), renderCharacters: false, maxColumn: 100, scale: 1 },
        rulers: rulers.map(Number).filter((n) => Number.isFinite(n) && n > 0),
        renderWhitespace: get('editor.renderWhitespace'),
        renderLineHighlight: get('editor.renderLineHighlight'),
        stickyScroll: { enabled: get('editor.stickyScroll') },
        bracketPairColorization: { enabled: get('editor.bracketPairColorization') },
        guides: { bracketPairs: guides ? 'active' : false, indentation: guides, highlightActiveIndentation: guides },
        folding: get('editor.folding'),
        cursorStyle: get('editor.cursorStyle'),
        cursorBlinking: get('editor.cursorBlinking'),
        cursorSmoothCaretAnimation: get('editor.smoothCaret') ? 'on' : 'off',
        smoothScrolling: get('editor.smoothScrolling'),
        mouseWheelZoom: get('editor.mouseWheelZoom'),
        autoClosingBrackets: get('editor.autoClosingBrackets'),
        formatOnPaste: get('editor.formatOnPaste'),
        quickSuggestions: get('editor.quickSuggestions'),
        parameterHints: { enabled: get('editor.parameterHints') },
        linkedEditing: get('editor.linkedEditing'),
    };
}

export function MonacoEditor({ groupId, tabId, docKey, visible }: { groupId: string; tabId: string | null; docKey: string | null; visible: boolean }) {
    const host = useRef<HTMLDivElement>(null);
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const currentTab = useRef<string | null>(null);
    const currentKey = useRef<string | null>(null);

    // Create once.
    useEffect(() => {
        initMonaco();
        const ed = monaco.editor.create(host.current!, {
            ...optionsFrom(),
            model: null,
            automaticLayout: true,
            scrollBeyondLastLine: false,
            padding: { top: 8 },
            fixedOverflowWidgets: true,
            contextmenu: true,
            'semanticHighlighting.enabled': true,
        });
        editorRef.current = ed;
        const unregister = registerEditor(groupId, ed);

        const subs: monaco.IDisposable[] = [
            ed.onDidFocusEditorText(() => setActiveGroup(groupId)),
            ed.onDidChangeCursorSelection(() => {
                const sel = ed.getSelection();
                const all = ed.getSelections() ?? [];
                const model = ed.getModel();
                if (!sel || !model) return;
                const selected = all.reduce((n, s) => n + model.getValueLengthInRange(s), 0);
                if (useEditor.getState().activeGroupId === groupId) {
                    useUI.setState({ cursor: { line: sel.positionLineNumber, column: sel.positionColumn, selected, selections: all.length } });
                }
            }),
            ed.onDidChangeModelContent(() => {
                if (currentKey.current) promotePreviewForKey(currentKey.current);
            }),
        ];

        const unsubSettings = useSettings.subscribe((s, prev) => {
            if (s.overrides !== prev.overrides) ed.updateOptions(optionsFrom());
        });

        return () => {
            if (currentTab.current) viewStates.set(currentTab.current, ed.saveViewState());
            subs.forEach((d) => d.dispose());
            unsubSettings();
            unregister();
            ed.setModel(null);
            ed.dispose();
            editorRef.current = null;
        };
    }, [groupId]);

    // Swap model when the active text tab changes.
    useEffect(() => {
        const ed = editorRef.current;
        if (!ed) return;
        if (currentTab.current && currentTab.current !== tabId) viewStates.set(currentTab.current, ed.saveViewState());
        const doc = docKey ? getDoc(docKey) : undefined;
        if (!doc || !tabId) {
            ed.setModel(null);
            currentTab.current = null;
            currentKey.current = null;
            return;
        }
        currentKey.current = doc.key;
        if (ed.getModel() !== doc.model) ed.setModel(doc.model);
        const vs = viewStates.get(tabId);
        if (vs && currentTab.current !== tabId) ed.restoreViewState(vs);
        currentTab.current = tabId;
        if (visible) requestAnimationFrame(() => ed.focus());
    }, [tabId, docKey, visible]);

    // Reveal requests (search results, go to line, problems).
    const reveal = useEditor((s) => s.reveal);
    useEffect(() => {
        const ed = editorRef.current;
        if (!ed || !reveal || reveal.tabId !== tabId) return;
        const model = ed.getModel();
        if (!model) return;
        const line = Math.min(Math.max(1, reveal.line), model.getLineCount());
        const col = reveal.column ?? 1;
        const range = new monaco.Range(line, col, line, reveal.endColumn ?? col);
        ed.setSelection(range);
        ed.revealRangeInCenterIfOutsideViewport(range, monaco.editor.ScrollType.Smooth);
        ed.focus();
    }, [reveal?.nonce, tabId]);

    useEffect(() => {
        if (visible) editorRef.current?.layout();
    }, [visible]);

    return (
        <div className="absolute inset-0" style={{ display: visible ? 'block' : 'none' }}>
            <div ref={host} className="absolute inset-0" />
            <BackgroundOverlay />
        </div>
    );
}

