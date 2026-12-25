/**
 * Text documents backed by Monaco models — one model per file, shared by every tab/group
 * that shows it (bugs B8, B18). Dirty state is derived from the model's alternative
 * version id, so undoing back to the saved state makes the file clean again (bug B3).
 * Saves are serialised per document (bug B17).
 */
import * as monaco from 'monaco-editor';
import { create } from 'zustand';
import { api } from '../lib/api';
import { basename } from '../lib/paths';
import { languageFor } from '../lib/file-types';
import { isWindows } from '../lib/platform';
import { getSetting } from './settings';
import { notify } from './notifications';

export interface Doc {
    key: string;
    path: string | null;
    model: monaco.editor.ITextModel;
    savedVersionId: number;
    eol: 'LF' | 'CRLF';
    bom: boolean;
    mtime: number;
    refs: number;
    saving: Promise<boolean>;
    autoSaveTimer: ReturnType<typeof setTimeout> | null;
    disposeListener: monaco.IDisposable;
}

interface DocsState {
    dirty: Record<string, boolean>;
    /** Bumped when a doc's path/language changes so subscribers re-render. */
    revision: number;
}

export const useDocs = create<DocsState>(() => ({ dirty: {}, revision: 0 }));

const docs = new Map<string, Doc>();
const loading = new Map<string, Promise<Doc>>();
let untitledCounter = 0;

export function docKey(path: string): string {
    return /^[A-Za-z]:/.test(path) ? path.toLowerCase().replace(/\\/g, '/') : path;
}

export function getDoc(key: string): Doc | undefined {
    return docs.get(key);
}

export function allDocs(): Doc[] {
    return [...docs.values()];
}

function setDirty(key: string, dirty: boolean) {
    const cur = useDocs.getState().dirty;
    if (!!cur[key] === dirty) return;
    const next = { ...cur };
    if (dirty) next[key] = true;
    else delete next[key];
    useDocs.setState({ dirty: next });
}

export function isDirty(key: string): boolean {
    return !!useDocs.getState().dirty[key];
}

function modelUri(path: string | null, key: string): monaco.Uri {
    if (!path) return monaco.Uri.parse(`untitled:${key.replace(/^untitled:/, '')}`);
    return monaco.Uri.file(path);
}

function attach(key: string, path: string | null, content: string, meta: { eol: 'LF' | 'CRLF'; bom: boolean; mtime: number }, language?: string): Doc {
    const uri = modelUri(path, key);
    monaco.editor.getModel(uri)?.dispose();
    const model = monaco.editor.createModel(content, language ?? (path ? languageFor(path) : 'plaintext'), uri);
    model.setEOL(meta.eol === 'CRLF' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF);
    const doc: Doc = {
        key,
        path,
        model,
        savedVersionId: model.getAlternativeVersionId(),
        eol: meta.eol,
        bom: meta.bom,
        mtime: meta.mtime,
        refs: 0,
        saving: Promise.resolve(true),
        autoSaveTimer: null,
        disposeListener: { dispose() {} },
    };
    doc.disposeListener = model.onDidChangeContent(() => {
        const dirty = model.getAlternativeVersionId() !== doc.savedVersionId;
        setDirty(key, dirty);
        if (dirty) scheduleAutoSave(doc);
    });
    docs.set(key, doc);
    return doc;
}

/** Load (or reuse) the document for a file. Increments its ref count. */
export async function acquireDocument(path: string, opts?: { force?: boolean }): Promise<Doc> {
    const key = docKey(path);
    const existing = docs.get(key);
    if (existing) {
        existing.refs++;
        return existing;
    }
    let pending = loading.get(key);
    if (!pending) {
        pending = (async () => {
            const res = await api.fs.readText(path, { force: opts?.force });
            if (!res.ok) {
                const err = new Error(res.reason === 'binary' ? 'This file appears to be binary.' : `This file is large (${(res.size / 1048576).toFixed(1)} MB).`);
                (err as any).reason = res.reason;
                (err as any).size = res.size;
                throw err;
            }
            return attach(key, path, res.content, { eol: res.eol, bom: res.bom, mtime: res.mtime });
        })();
        loading.set(key, pending);
        pending.finally(() => loading.delete(key)).catch(() => undefined);
    }
    const doc = await pending;
    doc.refs++;
    return doc;
}

export function createUntitled(content = '', language = 'plaintext'): Doc {
    untitledCounter++;
    const key = `untitled:Untitled-${untitledCounter}`;
    const eolSetting = getSetting<string>('files.eol');
    const eol: 'LF' | 'CRLF' = eolSetting === 'CRLF' || (eolSetting === 'auto' && isWindows()) ? 'CRLF' : 'LF';
    const doc = attach(key, null, content, { eol, bom: false, mtime: 0 }, language);
    doc.refs++;
    if (content) setDirty(key, true);
    return doc;
}

export function untitledName(key: string): string {
    return key.replace(/^untitled:/, '');
}

/** Decrement ref count; dispose the model when no tab uses it. */
export function releaseDocument(key: string): void {
    const doc = docs.get(key);
    if (!doc) return;
    doc.refs--;
    if (doc.refs > 0) return;
    if (doc.autoSaveTimer) clearTimeout(doc.autoSaveTimer);
    doc.disposeListener.dispose();
    doc.model.dispose();
    docs.delete(key);
    setDirty(key, false);
}

function scheduleAutoSave(doc: Doc) {
    if (!doc.path) return;
    if (getSetting<string>('files.autoSave') !== 'afterDelay') return;
    if (doc.autoSaveTimer) clearTimeout(doc.autoSaveTimer);
    doc.autoSaveTimer = setTimeout(() => {
        doc.autoSaveTimer = null;
        if (docs.get(doc.key) === doc && isDirty(doc.key)) void saveDocument(doc.key, { auto: true });
    }, getSetting<number>('files.autoSaveDelay'));
}

/** Save all dirty docs with a path (used for "onFocusChange" auto save). */
export function autoSaveOnFocusChange(): void {
    if (getSetting<string>('files.autoSave') !== 'onFocusChange') return;
    for (const doc of docs.values()) if (doc.path && isDirty(doc.key)) void saveDocument(doc.key, { auto: true });
}

/** Apply format-on-save / trim / final-newline as real model edits so the editor matches the disk. */
async function applySaveParticipants(doc: Doc): Promise<void> {
    const model = doc.model;
    if (getSetting<boolean>('editor.formatOnSave')) {
        try {
            const editor = monaco.editor.getEditors().find((e) => e.getModel() === model);
            await editor?.getAction('editor.action.formatDocument')?.run();
        } catch {
            /* no formatter for this language */
        }
    }
    const edits: monaco.editor.IIdentifiedSingleEditOperation[] = [];
    if (getSetting<boolean>('files.trimTrailingWhitespace')) {
        for (let line = 1; line <= model.getLineCount(); line++) {
            const text = model.getLineContent(line);
            const m = /[ \t]+$/.exec(text);
            if (m) edits.push({ range: new monaco.Range(line, m.index + 1, line, text.length + 1), text: '' });
        }
    }
    if (getSetting<boolean>('files.insertFinalNewline')) {
        const last = model.getLineCount();
        if (model.getLineContent(last).length > 0) edits.push({ range: new monaco.Range(last, model.getLineMaxColumn(last), last, model.getLineMaxColumn(last)), text: model.getEOL() });
    }
    if (edits.length) model.pushEditOperations([], edits, () => null);
}

/**
 * Save a document. Untitled docs prompt for a path. Returns true on success.
 * Calls are chained per document so manual save and auto-save never overlap (bug B17).
 */
export function saveDocument(key: string, opts?: { auto?: boolean; saveAs?: boolean }): Promise<boolean> {
    const doc = docs.get(key);
    if (!doc) return Promise.resolve(false);
    if (doc.autoSaveTimer) {
        clearTimeout(doc.autoSaveTimer);
        doc.autoSaveTimer = null;
    }
    doc.saving = doc.saving.then(async () => {
        let target = doc.path;
        if (!target || opts?.saveAs) {
            if (opts?.auto) return false;
            const suggested = doc.path ? basename(doc.path) : `${untitledName(doc.key)}.txt`;
            target = await api.dialog.saveAs({ defaultPath: doc.path ?? suggested });
            if (!target) return false;
        }
        try {
            if (!opts?.auto) await applySaveParticipants(doc);
            const versionAtSave = doc.model.getAlternativeVersionId();
            const text = doc.model.getValue(monaco.editor.EndOfLinePreference.LF);
            const res = await api.fs.writeText(target, text, { eol: doc.eol, bom: doc.bom });
            let current = doc;
            if (target !== doc.path) current = rekey(doc, target);
            current.mtime = res.mtime;
            // A re-keyed doc has a fresh model whose content is exactly what was written.
            current.savedVersionId = current === doc ? versionAtSave : current.model.getAlternativeVersionId();
            setDirty(current.key, current.model.getAlternativeVersionId() !== current.savedVersionId);
            return true;
        } catch (err: any) {
            notify.error(`Could not save ${basename(target)}`, err?.message ?? String(err)); // never swallowed (bug B30)
            return false;
        }
    });
    return doc.saving;
}

/**
 * Change a doc's path (Save As on untitled, rename/move in the explorer).
 * Monaco model URIs are immutable, so a new model is created; tabs are re-pointed via listeners.
 */
function rekey(doc: Doc, newPath: string): Doc {
    const oldKey = doc.key;
    const newKey = docKey(newPath);
    const wasDirty = isDirty(oldKey);
    const content = doc.model.getValue();
    if (doc.autoSaveTimer) clearTimeout(doc.autoSaveTimer);
    doc.disposeListener.dispose();
    docs.delete(oldKey);
    setDirty(oldKey, false);
    const oldModel = doc.model;
    const fresh = attach(newKey, newPath, content, { eol: doc.eol, bom: doc.bom, mtime: doc.mtime }, languageFor(newPath));
    fresh.refs = doc.refs;
    if (wasDirty) {
        fresh.savedVersionId = -1;
        setDirty(newKey, true);
    }
    renameListeners.forEach((cb) => cb(oldKey, newKey, newPath));
    oldModel.dispose();
    useDocs.setState((s) => ({ revision: s.revision + 1 }));
    return fresh;
}

type RenameListener = (oldKey: string, newKey: string, newPath: string) => void;
const renameListeners = new Set<RenameListener>();
export function onDocumentRekeyed(cb: RenameListener): () => void {
    renameListeners.add(cb);
    return () => renameListeners.delete(cb);
}

/** File renamed/moved on disk (explorer): move docs under it to the new path (bug B20). */
export function documentPathChanged(oldPath: string, newPath: string, isFolder: boolean): void {
    for (const doc of [...docs.values()]) {
        if (!doc.path) continue;
        const k = docKey(doc.path);
        const o = docKey(oldPath);
        if (k === o || (isFolder && k.startsWith(o + '/'))) {
            const suffix = doc.path.slice(oldPath.length);
            const wasDirty = isDirty(doc.key);
            const fresh = rekey(doc, newPath + suffix);
            if (!wasDirty) {
                fresh.savedVersionId = fresh.model.getAlternativeVersionId();
                setDirty(fresh.key, false);
            }
        }
    }
}

/** External change on disk: reload clean docs silently; keep dirty docs and warn. */
export async function documentChangedOnDisk(path: string): Promise<void> {
    const doc = docs.get(docKey(path));
    if (!doc) return;
    let res;
    try {
        res = await api.fs.readText(path);
    } catch {
        return;
    }
    if (!res.ok || res.mtime === doc.mtime) return;
    const current = doc.model.getValue(monaco.editor.EndOfLinePreference.LF);
    const incoming = res.content.replace(/\r\n/g, '\n');
    if (current === incoming) {
        doc.mtime = res.mtime;
        return;
    }
    if (isDirty(doc.key)) {
        notify.warning(`${basename(path)} changed on disk`, 'You have unsaved changes. Saving will overwrite the file on disk.');
        return;
    }
    doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: res.content }], () => null);
    doc.mtime = res.mtime;
    doc.savedVersionId = doc.model.getAlternativeVersionId();
    setDirty(doc.key, false);
}

export function documentDeletedOnDisk(path: string): void {
    const doc = docs.get(docKey(path));
    if (doc && !isDirty(doc.key)) setDirty(doc.key, false);
}

export async function revertDocument(key: string): Promise<void> {
    const doc = docs.get(key);
    if (!doc?.path) return;
    const res = await api.fs.readText(doc.path, { force: true });
    if (!res.ok) return;
    doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: res.content }], () => null);
    doc.savedVersionId = doc.model.getAlternativeVersionId();
    doc.mtime = res.mtime;
    setDirty(key, false);
}

export function setDocumentEol(key: string, eol: 'LF' | 'CRLF') {
    const doc = docs.get(key);
    if (!doc || doc.eol === eol) return;
    doc.eol = eol;
    doc.model.setEOL(eol === 'CRLF' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF);
    doc.savedVersionId = -1; // line endings changed → needs save
    setDirty(key, true);
    useDocs.setState((s) => ({ revision: s.revision + 1 }));
}

export function setDocumentLanguage(key: string, language: string) {
    const doc = docs.get(key);
    if (!doc) return;
    monaco.editor.setModelLanguage(doc.model, language);
    useDocs.setState((s) => ({ revision: s.revision + 1 }));
}

export function dirtyKeys(): string[] {
    return Object.keys(useDocs.getState().dirty);
}
