import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
    ChevronDown,
    Copy,
    Download,
    Eraser,
    Film,
    FlipHorizontal2,
    FlipVertical2,
    Grid3x3,
    ImageOff,
    Pipette,
    Redo2,
    RotateCcw,
    RotateCw,
    Save,
    ScanText,
    SlidersHorizontal,
    Undo2,
} from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from '@/ui/components/ui/dropdown-menu';
import { Progress } from '@/ui/components/ui/progress';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { basename, extname } from '@/ui/lib/paths';
import { cn } from '@/ui/lib/utils';
import { openFile, type Tab } from '@/ui/store/editor';
import { notify } from '@/ui/store/notifications';
import { setSetting, useSetting } from '@/ui/store/settings';
import { ImageStage, useImageView, type StageHandle } from './ImageStage';
import {
    copyImageToClipboard,
    encodeImage,
    EXPORT_FORMATS,
    exportImageAs,
    removeBackgroundToFile,
    saveImageInPlace,
    toHex,
    useDecodedImage,
    writableFormat,
    type ExportFormat,
} from './image-utils';
import { ImageDoc, type DocState } from './image-doc';
import { stashImageSession, takeImageSession } from './image-session';
import { TOOL_KEYS, useEditorTools, useToolSettings, type ToolId } from './image-editor';
import { BrushCursor, OptionsBar, TextDraftBox, ToolRail } from './image-editor-ui';
import { AdjustPanel, CanvasSizeDialog, drawWordBoxes, OcrPanel, ResizeDialog, SaveConfirmDialog } from './image-panels';
import type { OcrEngine, OcrWord } from './image-ocr';
import { opaqueBounds } from './image-tools';
import { SpriteSheetPanel, useSpriteSheet } from './SpriteSheetPanel';
import { ZoomControls, CheckerToggle, PixelatedToggle } from './ZoomControls';
import { reportPresence } from '@/ui/lib/discord-presence';
import { copyText, errorMessage, formatBytes, Spinner, StatusLine, ToolButton, Toolbar, ToolSep, ToolSpacer, useFileReload, ViewerMessage } from './shared';

interface Pick {
    x: number;
    y: number;
    rgba: [number, number, number, number] | null;
}

const NO_DOC: DocState = { revision: 0, width: 0, height: 0, canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, dirty: false, busy: false };
const noopSubscribe = () => () => undefined;
function useDocState(doc: ImageDoc | null): DocState {
    return useSyncExternalStore(doc ? doc.subscribe : noopSubscribe, doc ? doc.getState : () => NO_DOC);
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl+';

export default function ImageViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const reload = useFileReload(path);
    const { data, error, loading } = useDecodedImage(path, reload);
    const checker = useSetting<boolean>('assets.image.checkerboard');
    const pixelated = useSetting<boolean>('assets.image.pixelated');
    const pixelGrid = useSetting<boolean>('assets.image.pixelGrid');

    // ---- edit document (created lazily the first time Edit is turned on; lives while mounted)
    // A session parked by a previous mount (viewer tabs unmount on tab switch) is resumed.
    const [resumed] = useState(() => takeImageSession(path));
    const [editMode, setEditMode] = useState(resumed?.editMode ?? false);
    const [doc, setDoc] = useState<ImageDoc | null>(resumed?.doc ?? null);
    const docState = useDocState(doc);
    const docRef = useRef(doc);
    docRef.current = doc;

    const width = doc ? docState.width : (data?.width ?? 0);
    const height = doc ? docState.height : (data?.height ?? 0);
    const imageView = useImageView(width, height, `${path}:${data?.width ?? 0}x${data?.height ?? 0}`);
    const stageRef = useRef<StageHandle | null>(null);
    if (doc) doc.onDisplay = () => stageRef.current?.redraw();

    const [eyedropper, setEyedropper] = useState(false);
    const [spriteMode, setSpriteMode] = useState(false);
    const [hover, setHover] = useState<Pick | null>(null);
    const [busy, setBusy] = useState<{ label: string; fraction: number } | null>(null);
    const [panel, setPanel] = useState<'adjust' | 'ocr' | null>(null);
    const [preview, setPreview] = useState<{ canvas: HTMLCanvasElement; tick: number } | null>(null);
    const [words, setWords] = useState<OcrWord[] | null>(null);
    const [ocrRun, setOcrRun] = useState(0);
    const [dialog, setDialog] = useState<'resize' | 'canvas' | 'save' | null>(null);
    const [spaceDown, setSpaceDown] = useState(false);
    const [tool, setToolState] = useState<ToolId>(resumed?.tool ?? 'brush');
    const editModeRef = useRef(editMode);

    // Discord presence: what the editor is doing right now.
    useEffect(() => {
        if (!visible) return;
        const TOOL: Record<ToolId, string> = {
            move: 'Editing', select: 'Selecting', brush: 'Painting', pencil: 'Drawing', eraser: 'Erasing', fill: 'Filling',
            eyedropper: 'Picking colours', shape: 'Drawing shapes', text: 'Adding text', crop: 'Cropping', redact: 'Redacting',
        };
        const text =
            panel === 'ocr' ? 'Copying text from the image'
            : panel === 'adjust' ? 'Adjusting colours'
            : spriteMode ? 'Slicing a sprite sheet'
            : editMode ? TOOL[tool]
            : width ? `Viewing · ${width}×${height}` : null;
        reportPresence(tab.key, text);
    }, [tab.key, visible, panel, spriteMode, editMode, tool, width, height]);
    useEffect(() => () => reportPresence(tab.key, null), [tab.key]);
    editModeRef.current = editMode;
    const toolRef = useRef(tool);
    toolRef.current = tool;
    // Park the document on unmount so edits survive switching tabs; discarded when the tab closes.
    useEffect(() => {
        takeImageSession(path); // (StrictMode re-mount: make sure we are not also parked)
        return () => {
            const d = docRef.current;
            if (d) stashImageSession(path, { doc: d, editMode: editModeRef.current, tool: toolRef.current });
        };
    }, [path]);
    const [settings, setSettings] = useToolSettings();
    const ownWriteAt = useRef(0);
    const containerRef = useRef<HTMLDivElement | null>(null);

    const source: CanvasImageSource | null = preview?.canvas ?? doc?.view ?? data?.image ?? null;
    const sprite = useSpriteSheet(path, width, height, spriteMode, visible);

    const editor = useEditorTools({ doc, imageView, stageRef, tool, settings, setSettings });

    const enterEdit = useCallback(() => {
        if (!data) return;
        setEyedropper(false);
        setSpriteMode(false);
        setDoc((d) => d ?? new ImageDoc(data.image, data.width, data.height));
        setEditMode(true);
    }, [data]);
    const leaveEdit = useCallback(() => {
        editor.commitPending();
        if (panel === 'adjust') setPanel(null);
        setEditMode(false);
    }, [editor, panel]);

    const setTool = useCallback(
        (t: ToolId) => {
            setToolState(t);
            containerRef.current?.focus({ preventScroll: true });
        },
        [],
    );

    // ---- file changed on disk (our own save, or an external edit)
    const prevData = useRef(data);
    useEffect(() => {
        const prev = prevData.current;
        prevData.current = data;
        if (!data || !prev || prev === data) return;
        const d = docRef.current;
        if (!d) return;
        if (Date.now() - ownWriteAt.current < 5000) return; // reload triggered by our own save
        if (d.getState().dirty) {
            notify.warning('Image changed on disk', 'Your unsaved edits are kept. Save to overwrite, or undo all edits and reopen to load the new version.');
            return;
        }
        d.dispose();
        setDoc(editMode ? new ImageDoc(data.image, data.width, data.height) : null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data]);

    // ---- pixel sampling (view-mode eyedropper / hover readout)
    const pixels = useRef<{ key: HTMLImageElement; data: ImageData } | null>(null);
    const sample = useCallback(
        (x: number, y: number): Pick['rgba'] => {
            if (doc) return doc.sample(x, y);
            if (!data) return null;
            if (!pixels.current || pixels.current.key !== data.image) {
                try {
                    const c = document.createElement('canvas');
                    c.width = data.width;
                    c.height = data.height;
                    const ctx = c.getContext('2d', { willReadFrequently: true })!;
                    ctx.drawImage(data.image, 0, 0);
                    pixels.current = { key: data.image, data: ctx.getImageData(0, 0, data.width, data.height) };
                } catch {
                    return null;
                }
            }
            const px = Math.floor(x);
            const py = Math.floor(y);
            const d = pixels.current.data;
            if (px < 0 || py < 0 || px >= d.width || py >= d.height) return null;
            const i = (py * d.width + px) * 4;
            return [d.data[i], d.data[i + 1], d.data[i + 2], d.data[i + 3]];
        },
        [data, doc],
    );
    useEffect(() => {
        pixels.current = null;
    }, [data]);

    const showColor = (editMode && tool === 'eyedropper') || (!editMode && eyedropper);
    const onHover = useCallback(
        (p: { x: number; y: number } | null) => {
            if (!p) {
                editor.hoverOff();
                return setHover(null);
            }
            setHover({ x: Math.floor(p.x), y: Math.floor(p.y), rgba: showColor ? sample(p.x, p.y) : null });
        },
        [showColor, sample, editor],
    );

    const onPick = useCallback(
        (x: number, y: number) => {
            const c = sample(x, y);
            if (!c) return;
            void copyText(toHex(c[0], c[1], c[2], c[3]), 'Color copied');
        },
        [sample],
    );

    // ---- the current pixels (edited or original) for export / copy / OCR
    const current = useCallback((): { source: CanvasImageSource; width: number; height: number } | null => {
        if (doc) return { source: doc.base, width: doc.width, height: doc.height };
        if (data) return { source: data.image, width: data.width, height: data.height };
        return null;
    }, [doc, data]);

    const doExport = async (format: ExportFormat) => {
        const cur = current();
        if (!cur) return;
        try {
            const saved = await exportImageAs(path, cur.source, cur.width, cur.height, format);
            if (saved) notify.info(doc ? 'Image saved' : 'Image exported', saved, { label: 'Open', onClick: () => void openFile(saved) });
        } catch (err) {
            notify.error('Export failed', errorMessage(err));
        }
    };

    const fmt = writableFormat(path);
    const doSave = async (quality: number) => {
        if (!doc) return;
        try {
            editor.commitPending();
            ownWriteAt.current = Date.now();
            await saveImageInPlace(path, doc.base, doc.width, doc.height, quality);
            ownWriteAt.current = Date.now();
            doc.markSaved();
            notify.success('Image saved', basename(path));
        } catch (err) {
            notify.error('Save failed', errorMessage(err));
        }
    };
    const requestSave = useCallback(() => {
        editor.commitPending();
        if (!docRef.current?.getState().dirty) return;
        if (fmt) setDialog('save');
        else notify.info(`.${extname(path)} files can't be written back`, 'Use Save As to save the edited image as PNG, JPEG or WebP.');
    }, [editor, fmt, path]);

    // Ctrl/Cmd+S and Save As from the app reach the viewer through this event (see saveActive).
    useEffect(() => {
        const onSave = (e: Event) => {
            const detail = (e as CustomEvent<{ path?: string; saveAs?: boolean }>).detail;
            if (!visible || (detail?.path && detail.path !== path)) return;
            if (detail?.saveAs) void doExport('png');
            else requestSave();
        };
        window.addEventListener('qc:image-save', onSave);
        return () => window.removeEventListener('qc:image-save', onSave);
    });

    const doCopyImage = async (selectionOnly = true) => {
        const cur = current();
        if (!cur) return;
        try {
            const sel = selectionOnly && doc ? editor.selection : null;
            if (sel && doc) await copyImageToClipboard(doc.snapshotCanvas(sel), sel.w, sel.h);
            else await copyImageToClipboard(cur.source, cur.width, cur.height);
            notify.success(sel ? 'Selection copied' : 'Image copied', 'PNG on the clipboard');
        } catch (err) {
            notify.error('Copy failed', errorMessage(err));
        }
    };

    const doRemoveBg = async () => {
        if (!data || busy) return;
        setBusy({ label: 'Starting…', fraction: 0 });
        try {
            // Work on the edited pixels when there are edits.
            const bytes = doc && docState.dirty ? new Uint8Array(await (await encodeImage(doc.base, doc.width, doc.height, 'png')).arrayBuffer()) : data.bytes;
            const out = await removeBackgroundToFile(path, bytes, (label, fraction) => setBusy({ label, fraction }));
            notify.success('Background removed', out);
            void openFile(out);
        } catch (err) {
            notify.error('Background removal failed', errorMessage(err));
        } finally {
            setBusy(null);
        }
    };

    // ---- OCR (engine loaded on first use, terminated on unmount)
    const ocr = useRef<Promise<{ engine: OcrEngine; mod: typeof import('./image-ocr') }> | null>(null);
    const getEngine = useCallback(() => {
        ocr.current ??= import('./image-ocr').then((mod) => ({ engine: new mod.OcrEngine(), mod }));
        const p = ocr.current;
        p.catch(() => {
            if (ocr.current === p) ocr.current = null;
        });
        return p;
    }, []);
    useEffect(
        () => () => {
            void ocr.current?.then(({ engine }) => engine.terminate()).catch(() => undefined);
        },
        [],
    );
    const getRegion = useCallback(() => {
        const cur = current();
        if (!cur) return null;
        const sel = doc ? editor.selection : null;
        return { source: cur.source, rect: sel && sel.w > 2 && sel.h > 2 ? sel : { x: 0, y: 0, w: cur.width, h: cur.height } };
    }, [current, doc, editor.selection]);
    const extractText = useCallback(() => {
        setPanel('ocr');
        setOcrRun((n) => n + 1);
    }, []);
    // Word boxes belong to a specific image state.
    useEffect(() => setWords(null), [docState.revision]);

    // ---- image operations
    const run = (fn: (d: ImageDoc) => void) => {
        const d = docRef.current;
        if (!d) return;
        editor.commitPending();
        fn(d);
    };
    const trim = () =>
        run((d) => {
            const img = d.readAll();
            const b = opaqueBounds({ width: img.width, height: img.height, data: img.data });
            if (!b) notify.info('Nothing to trim', 'The image is fully transparent.');
            else if (b.w === d.width && b.h === d.height) notify.info('Nothing to trim', 'There are no transparent edges.');
            else d.crop(b);
        });
    const undo = () => run((d) => void d.undo());
    const redo = () => run((d) => void d.redo());

    const onPreview = useCallback((c: HTMLCanvasElement | null) => setPreview((p) => (c ? { canvas: c, tick: (p?.tick ?? 0) + 1 } : null)), []);

    // ---- keyboard
    const onKeyDown = (e: KeyboardEvent) => {
        const t = e.target as HTMLElement;
        if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t.isContentEditable) return;
        const mod = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        if (editMode && doc) {
            if (mod && k === 'z') return void (e.preventDefault(), e.shiftKey ? redo() : undo());
            if (mod && k === 'y') return void (e.preventDefault(), redo());
            if (mod && k === 'a') return void (e.preventDefault(), setToolState('select'), editor.selectAll());
            if (mod && k === 'd') return void (e.preventDefault(), editor.setSelection(null));
            if (mod && k === 'c') return void (e.preventDefault(), doCopyImage());
            if (mod && k === 's') return void (e.preventDefault(), requestSave());
            if (e.key === ' ') {
                e.preventDefault();
                if (!spaceDown) setSpaceDown(true);
                return;
            }
            if ((e.key === 'Delete' || e.key === 'Backspace') && editor.selection) return void (e.preventDefault(), editor.deleteSelection());
            if (e.key === 'Enter' && tool === 'crop') return void (e.preventDefault(), editor.applyCrop());
            if (e.key === 'Escape') {
                e.preventDefault();
                if (tool === 'crop') editor.resetCrop();
                else if (editor.selection) editor.setSelection(null);
                else if (panel) setPanel(null);
                return;
            }
            if (!mod && !e.altKey && (e.key === '[' || e.key === ']')) {
                e.preventDefault();
                const dir = e.key === ']' ? 1 : -1;
                const step = (v: number) => Math.max(1, Math.round(v + dir * Math.max(1, v * 0.15)));
                if (tool === 'brush') setSettings({ brushSize: Math.min(400, step(settings.brushSize)) });
                else if (tool === 'eraser') setSettings({ eraserSize: Math.min(400, step(settings.eraserSize)) });
                else if (tool === 'pencil') setSettings({ pencilSize: Math.min(64, step(settings.pencilSize)) });
                return;
            }
            if (!mod && !e.altKey && TOOL_KEYS[k]) {
                e.preventDefault();
                setTool(TOOL_KEYS[k]);
                return;
            }
        }
        if (mod) return;
        if (e.key === '+' || e.key === '=') imageView.zoomIn();
        else if (e.key === '-') imageView.zoomOut();
        else if (e.key === '0') imageView.fit();
        else if (e.key === '1') imageView.actual();
        else if (!editMode && k === 'i') setEyedropper((v) => !v);
        else return;
        e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
        if (e.key === ' ') setSpaceDown(false);
    };
    // Listen on window so shortcuts keep working when focus fell back to <body> (e.g. after a
    // button became disabled), but only for the visible viewer and never while typing elsewhere.
    const keys = useRef({ onKeyDown, onKeyUp });
    keys.current = { onKeyDown, onKeyUp };
    useEffect(() => {
        if (!visible) return;
        const ours = (e: KeyboardEvent) => {
            const a = document.activeElement;
            return !e.defaultPrevented && (!a || a === document.body || !!containerRef.current?.contains(a));
        };
        const down = (e: KeyboardEvent) => ours(e) && keys.current.onKeyDown(e);
        const up = (e: KeyboardEvent) => ours(e) && keys.current.onKeyUp(e);
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
        };
    }, [visible]);

    // Paste an image from the clipboard as new pixels (then select it so it can be moved).
    const onPaste = async (e: React.ClipboardEvent) => {
        if (!editMode || !doc) return;
        const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
        if (!file) return;
        e.preventDefault();
        try {
            const bmp = await createImageBitmap(file);
            const c = imageView.toImage(imageView.containerSize.width / 2, imageView.containerSize.height / 2);
            const r = containerRef.current?.getBoundingClientRect();
            const center = r ? imageView.toImage(r.left + r.width / 2, r.top + r.height / 2) : c;
            const x = Math.max(0, Math.min(doc.width - bmp.width, Math.round(center.x - bmp.width / 2)));
            const y = Math.max(0, Math.min(doc.height - bmp.height, Math.round(center.y - bmp.height / 2)));
            editor.commitPending();
            doc.commitRegion('Paste', { x, y, w: bmp.width, h: bmp.height }, (g) => g.drawImage(bmp, x, y));
            bmp.close();
            setToolState('select');
            editor.setSelection({ x: Math.max(0, x), y: Math.max(0, y), w: Math.min(doc.width, bmp.width), h: Math.min(doc.height, bmp.height) });
        } catch (err) {
            notify.error('Paste failed', errorMessage(err));
        }
    };

    const drawOverlay = useMemo(() => {
        const parts = [spriteMode && !editMode ? sprite.drawOverlay : null, doc ? editor.drawOverlay : null];
        const w = words;
        if (!parts.some(Boolean) && !w) return undefined;
        return (ctx: CanvasRenderingContext2D, view: { zoom: number; x: number; y: number }, dpr: number) => {
            if (w) drawWordBoxes(ctx, w, view, dpr);
            for (const p of parts) p?.(ctx, view, dpr);
        };
    }, [spriteMode, editMode, sprite.drawOverlay, doc, editor.drawOverlay, words]);

    if (error) return <ViewerMessage tone="error" icon={<ImageOff strokeWidth={1.5} />} title="Cannot display image" detail={error} />;

    const ext = extname(path).toUpperCase();
    const dirty = docState.dirty;
    const ghostBtn = 'h-6 text-[12px] font-normal text-muted-foreground hover:text-foreground';

    return (
        <div
            ref={containerRef}
            className="flex h-full w-full flex-col outline-none"
            tabIndex={-1}
            onBlur={() => setSpaceDown(false)}
            onPaste={(e) => void onPaste(e)}
            onPointerDownCapture={(e) => {
                const t = e.target as HTMLElement;
                if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) && !t.closest('[role=dialog],[data-radix-popper-content-wrapper]')) containerRef.current?.focus({ preventScroll: true });
            }}
        >
            <Toolbar className="gap-1">
                <ModeSwitch edit={editMode} disabled={!data} onChange={(v) => (v ? enterEdit() : leaveEdit())} />
                <ToolSep />
                {editMode && doc ? (
                    <>
                        <ToolButton label={`Undo${docState.undoLabel ? ` ${docState.undoLabel}` : ''} (${MOD}Z)`} disabled={!docState.canUndo} onClick={undo}>
                            <Undo2 />
                        </ToolButton>
                        <ToolButton label={`Redo${docState.redoLabel ? ` ${docState.redoLabel}` : ''} (${MOD}Shift+Z)`} disabled={!docState.canRedo} onClick={redo}>
                            <Redo2 />
                        </ToolButton>
                        <ToolSep />
                        <ToolButton label="Rotate 90° counter-clockwise" onClick={() => run((d) => d.transform('ccw'))}>
                            <RotateCcw />
                        </ToolButton>
                        <ToolButton label="Rotate 90° clockwise" onClick={() => run((d) => d.transform('cw'))}>
                            <RotateCw />
                        </ToolButton>
                        <ToolButton label="Flip horizontal" onClick={() => run((d) => d.transform('flipH'))}>
                            <FlipHorizontal2 />
                        </ToolButton>
                        <ToolButton label="Flip vertical" onClick={() => run((d) => d.transform('flipV'))}>
                            <FlipVertical2 />
                        </ToolButton>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="xs" className={ghostBtn}>
                                    Image
                                    <ChevronDown className="opacity-60" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="min-w-52">
                                <DropdownMenuItem className="text-[12px]" onSelect={() => setDialog('resize')}>
                                    Resize image…
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" onSelect={() => setDialog('canvas')}>
                                    Canvas size…
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" onSelect={trim}>
                                    Trim transparent edges
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" disabled={!editor.selection} onSelect={editor.cropToSelection}>
                                    Crop to selection
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-[12px]" onSelect={() => run((d) => d.transform('cw'))}>
                                    Rotate 90° clockwise
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" onSelect={() => run((d) => d.transform('ccw'))}>
                                    Rotate 90° counter-clockwise
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" onSelect={() => run((d) => d.transform('flipH'))}>
                                    Flip horizontal
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" onSelect={() => run((d) => d.transform('flipV'))}>
                                    Flip vertical
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-[12px]" onSelect={() => setPanel('adjust')}>
                                    Adjustments…
                                </DropdownMenuItem>
                                <DropdownMenuItem className="text-[12px]" onSelect={() => void doCopyImage(false)}>
                                    Copy image
                                    <DropdownMenuShortcut className="text-[11px]">{MOD}C</DropdownMenuShortcut>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <ToolSep />
                        <ToolButton label="Adjustments" active={panel === 'adjust'} onClick={() => setPanel((p) => (p === 'adjust' ? null : 'adjust'))}>
                            <SlidersHorizontal />
                        </ToolButton>
                    </>
                ) : (
                    <>
                        <CheckerToggle />
                        <PixelatedToggle />
                        <ToolButton label="Pixel grid (zoom ≥ 800%)" active={pixelGrid} onClick={() => setSetting('assets.image.pixelGrid', !pixelGrid)}>
                            <Grid3x3 />
                        </ToolButton>
                        <ToolButton label="Eyedropper (I) — click to copy" active={eyedropper} onClick={() => setEyedropper((v) => !v)}>
                            <Pipette />
                        </ToolButton>
                        <ToolButton label="Sprite sheet" active={spriteMode} onClick={() => setSpriteMode((v) => !v)}>
                            <Film />
                        </ToolButton>
                    </>
                )}
                <ToolButton label="Copy text from image (OCR)" active={panel === 'ocr'} disabled={!data} onClick={() => setPanel((p) => (p === 'ocr' ? null : 'ocr'))}>
                    <ScanText />
                </ToolButton>
                <ToolSpacer />
                {editMode && (
                    <>
                        <CheckerToggle />
                        <PixelatedToggle />
                        <ToolButton label="Pixel grid (zoom ≥ 800%)" active={pixelGrid} onClick={() => setSetting('assets.image.pixelGrid', !pixelGrid)}>
                            <Grid3x3 />
                        </ToolButton>
                        <ToolSep />
                    </>
                )}
                <ZoomControls imageView={imageView} />
                <ToolSep />
                {dirty && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className="flex shrink-0 animate-in items-center gap-1.5 px-1.5 text-[11px] text-muted-foreground duration-200 fade-in-0">
                                <span className="size-1.5 rounded-full bg-primary" />
                                Unsaved
                            </span>
                        </TooltipTrigger>
                        <TooltipContent>Edits are kept while this tab stays open. Save to write them to disk.</TooltipContent>
                    </Tooltip>
                )}
                {busy ? (
                    <div className="flex w-56 items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="truncate">{busy.label}</span>
                        <Progress value={Math.round(busy.fraction * 100)} className="h-1.5 flex-1" />
                    </div>
                ) : (
                    !editMode && (
                        <Button variant="ghost" size="xs" className={ghostBtn} disabled={!data} onClick={() => void doRemoveBg()}>
                            <Eraser />
                            Remove background
                        </Button>
                    )
                )}
                <ToolButton label={`Copy image (${MOD}C)`} disabled={!data} onClick={() => void doCopyImage(editMode)}>
                    <Copy />
                </ToolButton>
                {doc && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button variant="ghost" size="xs" className={cn(ghostBtn, dirty && fmt && 'text-foreground')} disabled={!dirty} onClick={requestSave}>
                                <Save />
                                Save
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>{fmt ? `Overwrite ${basename(path)}` : `.${extname(path)} can't be written — use Save As`}</TooltipContent>
                    </Tooltip>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" className={ghostBtn} disabled={!data}>
                            <Download />
                            {doc ? 'Save as' : 'Export'}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-40">
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground">{doc ? 'Save edited image as' : 'Convert & save as'}</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {EXPORT_FORMATS.map((f) => (
                            <DropdownMenuItem key={f.id} className="text-[12px]" onSelect={() => void doExport(f.id)}>
                                {f.label}
                                <span className="ml-auto text-[11px] text-muted-foreground">.{f.ext}</span>
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            </Toolbar>
            {editMode && doc && (
                <OptionsBar
                    tool={tool}
                    settings={settings}
                    set={setSettings}
                    editor={editor}
                    onExtractText={extractText}
                    onCopySelection={() => void doCopyImage(true)}
                />
            )}
            <div className="flex min-h-0 flex-1">
                {editMode && doc && <ToolRail tool={tool} onTool={setTool} settings={settings} setSettings={setSettings} />}
                <div className="relative min-w-0 flex-1">
                    <ImageStage
                        imageView={imageView}
                        source={source}
                        width={width}
                        height={height}
                        checkerboard={checker}
                        // While editing, show real pixels once zoomed in (like Photoshop/Pixelmator).
                        pixelated={pixelated || (editMode && imageView.view.zoom >= 4)}
                        pixelGrid={pixelGrid}
                        cursor={editMode ? editor.cursor : eyedropper ? 'crosshair' : undefined}
                        onImageClick={!editMode && eyedropper ? onPick : undefined}
                        onImageHover={onHover}
                        drawOverlay={drawOverlay}
                        redrawKey={`${preview?.tick ?? 0}:${docState.revision}:${editor.selection?.x},${editor.selection?.y},${editor.selection?.w},${editor.selection?.h}:${editor.crop?.w}`}
                        stageRef={stageRef}
                        tool={editMode && !preview ? editor.stageTool : null}
                        forcePan={spaceDown}
                        noDoubleClickZoom={editMode && tool !== 'move'}
                    >
                        {loading && !data && <Spinner className="absolute inset-0" />}
                        {editMode && <BrushCursor cursorRef={editor.cursorRef} />}
                        {editMode && editor.textDraft && (
                            <TextDraftBox
                                draft={editor.textDraft}
                                settings={settings}
                                imageView={imageView}
                                onChange={editor.setTextDraft}
                                onCommit={() => {
                                    editor.commitText();
                                    containerRef.current?.focus({ preventScroll: true });
                                }}
                                onCancel={() => {
                                    editor.setTextDraft(null);
                                    containerRef.current?.focus({ preventScroll: true });
                                }}
                            />
                        )}
                        {showColor && hover?.rgba && <ColorChip rgba={hover.rgba} />}
                        {preview && (
                            <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 animate-in rounded-md border border-border/60 bg-popover/90 px-2 py-1 text-[11px] text-muted-foreground shadow-sm duration-200 fade-in-0">
                                Previewing adjustments
                            </div>
                        )}
                    </ImageStage>
                </div>
                {spriteMode && !editMode && data && <SpriteSheetPanel sprite={sprite} source={doc?.base ?? data.image} pixelated={pixelated} />}
                {panel === 'adjust' && editMode && doc && <AdjustPanel doc={doc} onPreview={onPreview} onClose={() => setPanel(null)} />}
                {panel === 'ocr' && data && (
                    <OcrPanel getEngine={getEngine} getRegion={getRegion} hasSelection={!!(doc && editor.selection)} runToken={ocrRun} onWords={setWords} onClose={() => setPanel(null)} />
                )}
            </div>
            <StatusLine>
                <span>{width ? `${width} × ${height}` : '—'}</span>
                <span>{formatBytes(data?.bytes.byteLength)}</span>
                <span>{ext}</span>
                <span>{Math.round(imageView.view.zoom * 1000) / 10}%</span>
                {hover && (
                    <span>
                        {hover.x}, {hover.y}
                    </span>
                )}
                {showColor && hover?.rgba && <span className="text-foreground">{toHex(hover.rgba[0], hover.rgba[1], hover.rgba[2], hover.rgba[3])}</span>}
                <span className="ml-auto opacity-70">
                    {editMode
                        ? docState.undoLabel
                            ? `Last: ${docState.undoLabel} · ${MOD}Z to undo`
                            : 'Space+drag to pan · wheel to zoom'
                        : eyedropper
                          ? 'Click to copy color · Alt+drag to pan'
                          : 'Drag to pan · wheel to zoom · double-click to fit'}
                </span>
            </StatusLine>
            {doc && (
                <>
                    <ResizeDialog open={dialog === 'resize'} onOpenChange={(o) => setDialog(o ? 'resize' : null)} width={doc.width} height={doc.height} pixelArt={pixelated} onApply={(w, h, mode) => run((d) => d.resize(w, h, mode))} />
                    <CanvasSizeDialog open={dialog === 'canvas'} onOpenChange={(o) => setDialog(o ? 'canvas' : null)} width={doc.width} height={doc.height} onApply={(w, h, anchor) => run((d) => d.canvasSize(w, h, anchor))} />
                    {fmt && <SaveConfirmDialog open={dialog === 'save'} onOpenChange={(o) => setDialog(o ? 'save' : null)} fileName={basename(path)} format={fmt} onConfirm={(q) => void doSave(q)} />}
                </>
            )}
        </div>
    );
}

function ModeSwitch({ edit, disabled, onChange }: { edit: boolean; disabled?: boolean; onChange: (edit: boolean) => void }) {
    return (
        <div className="relative flex h-6 shrink-0 items-center rounded-md bg-muted/50 p-0.5 text-[11px]">
            <span
                className="absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-[5px] bg-accent shadow-sm transition-transform duration-300 ease-smooth"
                style={{ transform: edit ? 'translateX(100%)' : 'translateX(0)' }}
            />
            {(['View', 'Edit'] as const).map((label) => {
                const on = (label === 'Edit') === edit;
                return (
                    <button
                        key={label}
                        disabled={disabled}
                        aria-pressed={on}
                        onClick={() => onChange(label === 'Edit')}
                        className={cn('relative z-10 w-11 rounded-[5px] py-0.5 transition-colors duration-200', on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
                    >
                        {label}
                    </button>
                );
            })}
        </div>
    );
}

function ColorChip({ rgba }: { rgba: [number, number, number, number] }) {
    const [r, g, b, a] = rgba;
    return (
        <div className={cn('pointer-events-none absolute top-2 right-2 flex items-center gap-2 rounded-md border border-border bg-popover/95 px-2 py-1.5 text-[11px] shadow-md tabular-nums')}>
            <div className="qc-checker size-6 overflow-hidden rounded border border-border">
                <div className="size-full" style={{ background: `rgba(${r},${g},${b},${a / 255})` }} />
            </div>
            <div className="flex flex-col leading-tight">
                <span className="font-medium">{toHex(r, g, b, a)}</span>
                <span className="text-muted-foreground">
                    rgba({r}, {g}, {b}, {(a / 255).toFixed(2)})
                </span>
            </div>
        </div>
    );
}
