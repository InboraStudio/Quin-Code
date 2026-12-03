/**
 * Audio viewer / small audio editor for game developers.
 *
 * - Decodes once with the tab's single AudioContext (created lazily, closed on unmount). Huge
 *   files skip decoding and fall back to a plain <audio> player, as do formats Chromium can play
 *   but not decode — the pane is never blank (spinner, skeleton or a message at every stage).
 * - Non-destructive editing: the decoded original is kept; an edit list (trim, delete, insert
 *   silence, reverse, normalize, gain, silence, selection fades) produces the edited buffer.
 *   Clip fades and the volume envelope are gain automation; effects are a Web Audio graph.
 *   Everything is undoable (except effect tweaks) and heard instantly during playback.
 * - Export renders the exact same graph with OfflineAudioContext and writes WAV.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AudioWaveform,
    ChevronDown,
    Download,
    FileAudio,
    Maximize2,
    MousePointer2,
    Pause,
    Play,
    Redo2,
    Repeat,
    Scissors,
    SkipBack,
    Spline,
    Undo2,
    Volume2,
    VolumeX,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { Button } from '@/ui/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/ui/components/ui/dropdown-menu';
import { Slider } from '@/ui/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/ui/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/components/ui/tooltip';
import { api } from '@/ui/lib/api';
import { basename, dirname, extname, join } from '@/ui/lib/paths';
import { useFileUrl } from '@/ui/lib/use-file-url';
import { cn } from '@/ui/lib/utils';
import { ask, prompt } from '@/ui/store/dialogs';
import type { Tab } from '@/ui/store/editor';
import { notify } from '@/ui/store/notifications';
import { useSetting } from '@/ui/store/settings';
import { FadeControl, FallbackPlayer } from './audio-controls';
import { applyEdit, applyEdits, describeEdit, formatClock, peakAbs, sortEnvelope, speedPlan, type ClipGain, type Edit, type EnvPoint, type Fade, type PeakLevel } from './audio-dsp';
import { EffectsRack, QUIET_SLIDER } from './audio-effects-rack';
import { AudioEngine, bufferChannels, renderOffline } from './audio-engine';
import { cloneEffects, DEFAULT_EFFECTS, speedParams, type EffectsState } from './audio-graph';
import { computePeaksAsync, timeStretchAsync } from './audio-jobs';
import { encodeWav, wavInfo, WAV_FORMATS, type WavFormat } from './audio-wav';
import { Waveform, type DragPhase, type EditTool, type TimeRange, type WaveformHandle } from './audio-waveform';
import { errorMessage, formatBytes, Spinner, Toolbar, ToolButton, ToolSep, ToolSpacer, useFileReload, ViewerMessage } from './shared';

// ---------------------------------------------------------------- limits

/** Above these sizes we don't decode (the decoded PCM would need ~1 GB+). */
const MAX_DECODE_BYTES_PCM = 400 * 1024 * 1024;
const MAX_DECODE_BYTES_COMPRESSED = 60 * 1024 * 1024;
const PCM_EXT = new Set(['wav', 'wave', 'aif', 'aiff', 'flac']);

// ---------------------------------------------------------------- document + history

interface AudioDoc {
    edits: Edit[];
    fadeIn: Fade;
    fadeOut: Fade;
    envelope: EnvPoint[];
}

const EMPTY_DOC: AudioDoc = { edits: [], fadeIn: { length: 0, shape: 'scurve' }, fadeOut: { length: 0, shape: 'scurve' }, envelope: [] };

interface History {
    past: AudioDoc[];
    present: AudioDoc;
    future: AudioDoc[];
    /** Snapshot taken when a live drag started (committed as one undo step). */
    pending: AudioDoc | null;
}

function useDocHistory() {
    const [h, setH] = useState<History>({ past: [], present: EMPTY_DOC, future: [], pending: null });
    const push = useCallback((fn: (d: AudioDoc) => AudioDoc) => setH((s) => ({ past: [...s.past, s.pending ?? s.present].slice(-200), present: fn(s.present), future: [], pending: null })), []);
    const preview = useCallback((fn: (d: AudioDoc) => AudioDoc) => setH((s) => ({ ...s, pending: s.pending ?? s.present, present: fn(s.present) })), []);
    const commit = useCallback(
        () =>
            setH((s) => {
                if (!s.pending) return s;
                if (JSON.stringify(s.pending) === JSON.stringify(s.present)) return { ...s, pending: null };
                return { past: [...s.past, s.pending].slice(-200), present: s.present, future: [], pending: null };
            }),
        [],
    );
    const undo = useCallback(() => setH((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], pending: null } : s)), []);
    const redo = useCallback(() => setH((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), pending: null } : s)), []);
    const reset = useCallback(() => setH({ past: [], present: EMPTY_DOC, future: [], pending: null }), []);
    return { doc: h.present, canUndo: h.past.length > 0, canRedo: h.future.length > 0, push, preview, commit, undo, redo, reset, h };
}

/** Applies edit lists incrementally when an edit was appended (the common case). */
function useEditedChannels(original: Float32Array[] | null, edits: Edit[]): Float32Array[] | null {
    const cache = useRef<{ original: Float32Array[] | null; edits: Edit[]; result: Float32Array[] } | null>(null);
    return useMemo(() => {
        if (!original) return null;
        const c = cache.current;
        let result: Float32Array[];
        if (c && c.original === original && edits.length === c.edits.length + 1 && c.edits.every((e, i) => e === edits[i])) result = applyEdit(c.result, edits[edits.length - 1]);
        else if (c && c.original === original && edits.length === c.edits.length && c.edits.every((e, i) => e === edits[i])) result = c.result;
        else result = applyEdits(original, edits);
        cache.current = { original, edits, result };
        return result;
    }, [original, edits]);
}

// ---------------------------------------------------------------- component

type Phase = { kind: 'loading' } | { kind: 'decoding' } | { kind: 'ready'; buffer: AudioBuffer } | { kind: 'fallback'; reason: string };

export default function AudioViewer({ tab, visible }: { tab: Tab; visible: boolean }) {
    const path = tab.path!;
    const ext = extname(path).toLowerCase();
    const reload = useFileReload(path);
    const { url, bytes, error } = useFileUrl(path, reload);
    const autoplay = useSetting<boolean>('assets.audio.autoplay');
    const loopDefault = useSetting<boolean>('assets.audio.loop');

    const engineRef = useRef<AudioEngine | null>(null);
    const engine = () => (engineRef.current ??= new AudioEngine(cloneEffects(DEFAULT_EFFECTS), { duration: 0, ...EMPTY_DOC }));
    useEffect(
        () => () => {
            engineRef.current?.dispose();
            engineRef.current = null;
        },
        [],
    );

    const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
    const history = useDocHistory();
    const { doc } = history;

    // ---- decode once per file content
    useEffect(() => {
        if (!bytes) {
            setPhase({ kind: 'loading' });
            return;
        }
        const limit = PCM_EXT.has(ext) ? MAX_DECODE_BYTES_PCM : MAX_DECODE_BYTES_COMPRESSED;
        if (bytes.byteLength > limit) {
            setPhase({ kind: 'fallback', reason: `This file is large (${formatBytes(bytes.byteLength)}), so editing is turned off to keep QuinCode responsive. Basic playback is still available.` });
            return;
        }
        let alive = true;
        setPhase({ kind: 'decoding' });
        history.reset();
        (async () => {
            try {
                const ctx = engine().context();
                const buffer = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
                if (alive) setPhase({ kind: 'ready', buffer });
            } catch (err) {
                if (alive) setPhase({ kind: 'fallback', reason: `The waveform editor could not decode this file (${errorMessage(err) || 'unsupported format'}). Basic playback is still available.` });
            }
        })();
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bytes]);

    const decoded = phase.kind === 'ready' ? phase.buffer : null;
    const original = useMemo(() => (decoded ? bufferChannels(decoded) : null), [decoded]);
    const edited = useEditedChannels(original, doc.edits);
    const sampleRate = decoded?.sampleRate ?? 44100;
    const duration = edited ? (edited[0]?.length ?? 0) / sampleRate : 0;

    const meta = [
        ext.toUpperCase() || 'AUDIO',
        formatBytes(bytes?.byteLength),
        decoded && `${(decoded.sampleRate / 1000).toFixed(1)} kHz`,
        decoded && (decoded.numberOfChannels === 1 ? 'Mono' : decoded.numberOfChannels === 2 ? 'Stereo' : `${decoded.numberOfChannels} ch`),
        decoded && formatClock(duration, 3),
    ]
        .filter(Boolean)
        .join(' · ');

    if (error) return <ViewerMessage tone="error" title="Cannot open audio file" detail={error} />;
    if (phase.kind === 'fallback' && url) return <FallbackPlayer url={url} title={tab.title} meta={meta} notice={phase.reason} autoplay={autoplay} loopDefault={loopDefault} />;
    if (!decoded || !edited || !original) return <EditorSkeleton title={tab.title} meta={meta} label={phase.kind === 'decoding' ? 'Decoding audio…' : 'Loading audio…'} />;

    return (
        <Editor
            key={`${path}:${reload}`}
            tab={tab}
            visible={visible}
            path={path}
            ext={ext}
            bytes={bytes!}
            meta={meta}
            decoded={decoded}
            original={original}
            edited={edited}
            duration={duration}
            sampleRate={sampleRate}
            history={history}
            engine={engine()}
            autoplay={autoplay}
            loopDefault={loopDefault}
        />
    );
}

function EditorSkeleton({ title, meta, label }: { title: string; meta: string; label: string }) {
    return (
        <div className="flex h-full w-full flex-col bg-editor">
            <Toolbar>
                <FileAudio className="mx-1 size-4 text-muted-foreground" />
                <span className="truncate text-[12px] font-medium">{title}</span>
                <span className="ml-2 truncate text-[11px] text-muted-foreground tabular-nums">{meta}</span>
            </Toolbar>
            <div className="relative flex-1">
                <div className="absolute inset-x-0 top-[22px] bottom-0 flex flex-col">
                    {[0, 1].map((i) => (
                        <div key={i} className="relative flex-1 border-t border-border/40 first:border-t-0">
                            <div className="absolute inset-x-0 top-1/2 h-px bg-border/50" />
                        </div>
                    ))}
                </div>
                <Spinner className="absolute inset-0 animate-fade-in" label={label} />
            </div>
            <div className="h-11 shrink-0 border-t border-border/60 bg-panel" />
        </div>
    );
}

// ---------------------------------------------------------------- editor (decoded)

interface EditorProps {
    tab: Tab;
    visible: boolean;
    path: string;
    ext: string;
    bytes: Uint8Array;
    meta: string;
    decoded: AudioBuffer;
    original: Float32Array[];
    edited: Float32Array[];
    duration: number;
    sampleRate: number;
    history: ReturnType<typeof useDocHistory>;
    engine: AudioEngine;
    autoplay: boolean;
    loopDefault: boolean;
}

function Editor({ tab, visible, path, ext, bytes, meta, decoded, original, edited, duration, sampleRate, history, engine, autoplay, loopDefault }: EditorProps) {
    const { doc } = history;
    const waveRef = useRef<WaveformHandle | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const timeRef = useRef<HTMLSpanElement | null>(null);

    const [tool, setTool] = useState<EditTool>('select');
    const [merged, setMerged] = useState(false);
    const [selection, setSelectionState] = useState<TimeRange | null>(null);
    const selRef = useRef<TimeRange | null>(null);
    const selAnchor = useRef<number | null>(null);
    const [cursor, setCursor] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [loop, setLoop] = useState(loopDefault);
    const [volume, setVolume] = useState(1);
    const [muted, setMuted] = useState(false);
    const [effects, setEffects] = useState<EffectsState>(() => cloneEffects(DEFAULT_EFFECTS));
    // Start with the rack collapsed on short panes so the waveform keeps most of the space.
    const [rackOpen, setRackOpen] = useState(() => window.innerHeight >= 820);
    const [atFit, setAtFit] = useState(true);
    const zoomTextRef = useRef<HTMLSpanElement | null>(null);
    const [exporting, setExporting] = useState(false);
    const playStart = useRef(0);

    const setSelection = useCallback((r: TimeRange | null) => {
        selRef.current = r;
        setSelectionState(r);
    }, []);

    // Keep the selection inside the (possibly shorter) edited clip.
    useEffect(() => {
        const s = selRef.current;
        if (s && s.start >= duration) setSelection(null);
        else if (s && s.end > duration) setSelection({ start: s.start, end: duration });
        setCursor((c) => Math.min(c, duration));
    }, [duration, setSelection]);

    // ---- peaks (worker)
    const [peaks, setPeaks] = useState<{ of: Float32Array[]; levels: PeakLevel[][] } | null>(null);
    useEffect(() => {
        let alive = true;
        computePeaksAsync(edited)
            .then((levels) => alive && setPeaks({ of: edited, levels }))
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, [edited]);
    const peakLevels = peaks?.of === edited ? peaks.levels : null;

    // ---- playback buffer (edited, time-stretched when pitch is preserved / shifted)
    const sp = speedParams(effects);
    const plan = speedPlan(sp.speed, sp.semitones, sp.preservePitch);
    const [stretched, setStretched] = useState<{ of: Float32Array[]; factor: number; channels: Float32Array[] } | null>(null);
    const [stretching, setStretching] = useState(false);
    useEffect(() => {
        if (plan.stretch === 1) {
            setStretching(false);
            return;
        }
        if (stretched?.of === edited && Math.abs(stretched.factor - plan.stretch) < 1e-6) return;
        let alive = true;
        setStretching(true);
        const timer = setTimeout(() => {
            timeStretchAsync(edited, sampleRate, plan.stretch)
                .then((channels) => alive && setStretched({ of: edited, factor: plan.stretch, channels }))
                .catch((err) => notify.error('Time-stretch failed', errorMessage(err)))
                .finally(() => alive && setStretching(false));
        }, 220);
        return () => {
            alive = false;
            clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [edited, plan.stretch, sampleRate]);

    const playSource = useMemo(() => {
        const ready = plan.stretch !== 1 && stretched?.of === edited && Math.abs(stretched.factor - plan.stretch) < 1e-6;
        // While stretching is pending, approximate with varispeed (pitch follows speed).
        const channels = ready ? stretched!.channels : edited;
        const stretch = ready ? plan.stretch : 1;
        const rate = ready ? plan.rate : plan.rate / plan.stretch;
        let buffer: AudioBuffer;
        if (channels === original && channels.length === decoded.numberOfChannels) buffer = decoded;
        else {
            buffer = engine.context().createBuffer(channels.length, Math.max(1, channels[0].length), sampleRate);
            channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
        }
        return { buffer, channels, stretch, rate, speed: rate / stretch, duration };
    }, [edited, original, decoded, stretched, plan.stretch, plan.rate, sampleRate, duration, engine]);

    useEffect(() => {
        engine.setSource(playSource);
    }, [engine, playSource]);

    // ---- clip gain (fades × envelope), throttled while dragging
    const clipGain = useMemo<ClipGain>(() => ({ duration, fadeIn: doc.fadeIn, fadeOut: doc.fadeOut, envelope: sortEnvelope(doc.envelope) }), [duration, doc.fadeIn, doc.fadeOut, doc.envelope]);
    const gainTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastGainPush = useRef(0);
    useEffect(() => {
        const pushGain = () => {
            lastGainPush.current = performance.now();
            engine.setClipGain(clipGain);
        };
        if (gainTimer.current) clearTimeout(gainTimer.current);
        const since = performance.now() - lastGainPush.current;
        if (since > 60) pushGain();
        else gainTimer.current = setTimeout(pushGain, 60 - since);
    }, [engine, clipGain]);

    useEffect(() => engine.setEffects(effects), [engine, effects]);
    useEffect(() => engine.setVolume(muted ? 0 : volume), [engine, volume, muted]);

    // ---- transport
    const region = useCallback((): TimeRange => {
        const s = selRef.current;
        return s && s.end - s.start > 0.005 ? s : { start: 0, end: duration };
    }, [duration]);

    useEffect(() => {
        engine.onEnded = () => {
            setPlaying(false);
            setCursor(playStart.current);
            waveRef.current?.setPlayhead(playStart.current, false);
            if (timeRef.current) timeRef.current.textContent = formatClock(playStart.current);
        };
        return () => {
            engine.onEnded = null;
        };
    }, [engine]);

    const play = useCallback(
        (from?: number) => {
            const r = region();
            let start = from ?? cursor;
            if (start < r.start || start >= r.end - 0.005) start = r.start;
            playStart.current = start;
            void engine.play(start, r.start, r.end, loop).then(() => setPlaying(engine.playing));
            setPlaying(true);
        },
        [engine, region, cursor, loop],
    );

    const pause = useCallback(() => {
        const pos = engine.stop();
        setPlaying(false);
        setCursor(pos);
    }, [engine]);

    const toggle = useCallback(() => (engine.playing ? pause() : play()), [engine, pause, play]);

    const seek = useCallback(
        (t: number) => {
            setCursor(t);
            if (engine.playing) {
                const r = region();
                playStart.current = t;
                void engine.play(t < r.start || t >= r.end ? r.start : t, r.start, r.end, loop);
            } else waveRef.current?.setPlayhead(t, false);
            if (timeRef.current && !engine.playing) timeRef.current.textContent = formatClock(t);
        },
        [engine, region, loop],
    );

    // Region / loop changes while playing.
    useEffect(() => {
        if (!engine.playing) return;
        const r = region();
        engine.setRegion(r.start, r.end, loop);
    }, [engine, selection, loop, region]);

    // Autoplay once.
    const autoplayed = useRef(false);
    useEffect(() => {
        if (autoplay && !autoplayed.current) {
            autoplayed.current = true;
            play(0);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Playhead animation: rAF only while playing and visible.
    useEffect(() => {
        if (!playing || !visible) return;
        let raf = 0;
        let lastText = '';
        const tick = () => {
            const pos = engine.position();
            waveRef.current?.setPlayhead(pos, true);
            const text = formatClock(pos);
            if (text !== lastText && timeRef.current) timeRef.current.textContent = lastText = text;
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, visible, engine]);

    // Stop playback when the tab is hidden for good? No — keep playing (music in the background) but
    // never animate while hidden. Pause when the editor unmounts (engine disposed by parent).
    useEffect(() => () => void engine.stop(), [engine]);

    // ---- doc updates from the waveform
    const onFade = useCallback(
        (which: 'in' | 'out', length: number, phase: DragPhase) => {
            if (phase === 'end') return history.commit();
            history.preview((d) => (which === 'in' ? { ...d, fadeIn: { ...d.fadeIn, length } } : { ...d, fadeOut: { ...d.fadeOut, length } }));
        },
        [history],
    );
    const onEnvelope = useCallback(
        (points: EnvPoint[], phase: DragPhase) => {
            history.preview((d) => ({ ...d, envelope: points }));
            if (phase === 'end') history.commit();
        },
        [history],
    );

    // ---- edit operations
    const frames = (t: number) => Math.round(t * sampleRate);
    const target = (): TimeRange => region();
    const hasSel = !!selection && selection.end - selection.start > 0.005;
    const pushEdit = (e: Edit, after?: () => void) => {
        if (engine.playing) pause();
        history.push((d) => ({ ...d, edits: [...d.edits, e] }));
        after?.();
    };
    const ops = {
        trim: () => hasSel && pushEdit({ kind: 'trim', start: frames(selection!.start), end: frames(selection!.end) }, () => (setSelection(null), setCursor(0))),
        del: () => hasSel && pushEdit({ kind: 'delete', start: frames(selection!.start), end: frames(selection!.end) }, () => (setCursor(selection!.start), setSelection(null))),
        silence: () => hasSel && pushEdit({ kind: 'silence', start: frames(selection!.start), end: frames(selection!.end) }),
        insertSilence: async () => {
            const v = await prompt({
                title: 'Insert silence',
                description: `Seconds of silence to insert at ${formatClock(hasSel ? selection!.start : cursor)}.`,
                value: '1.0',
                okLabel: 'Insert',
                validate: (s) => (Number.isFinite(Number(s)) && Number(s) > 0 && Number(s) <= 600 ? null : 'Enter a number of seconds (0–600).'),
            });
            if (v) pushEdit({ kind: 'insertSilence', at: frames(hasSel ? selection!.start : cursor), length: frames(Number(v)) });
        },
        reverse: () => pushEdit({ kind: 'reverse', start: frames(target().start), end: frames(target().end) }),
        normalize: () => pushEdit({ kind: 'normalize', start: frames(target().start), end: frames(target().end), targetDb: -1 }),
        gain: (db: number) => pushEdit({ kind: 'gain', start: frames(target().start), end: frames(target().end), db }),
        fadeSel: (dir: 'in' | 'out') => hasSel && pushEdit({ kind: 'fade', start: frames(selection!.start), end: frames(selection!.end), dir, shape: dir === 'in' ? doc.fadeIn.shape : doc.fadeOut.shape }),
    };
    const lastEdit = doc.edits[doc.edits.length - 1];

    // ---- export
    const renderWav = async (format: WavFormat): Promise<Uint8Array> => {
        const p = speedPlan(sp.speed, sp.semitones, sp.preservePitch);
        const channels = p.stretch === 1 ? edited : playSource.stretch === p.stretch ? playSource.channels : await timeStretchAsync(edited, sampleRate, p.stretch);
        const rendered = await renderOffline({ channels, sampleRate, stretch: p.stretch, rate: p.rate, speed: p.rate / p.stretch, gain: clipGain, effects });
        const out = bufferChannels(rendered);
        const peak = out.reduce((m, c) => Math.max(m, peakAbs(c)), 0);
        if (format !== 'float32' && peak > 1.0001) notify.warning('Output clipped', `Peak is +${(20 * Math.log10(peak)).toFixed(1)} dBFS. Lower the Output gain or normalize before effects to avoid distortion.`);
        return encodeWav(out, sampleRate, format);
    };

    const exportWav = async (format: WavFormat) => {
        const base = basename(path).replace(/\.[^.]+$/, '');
        const dest = await api.dialog.saveAs({ defaultPath: join(dirname(path), `${base}-edited.wav`), filters: [{ name: 'WAV audio', extensions: ['wav'] }] });
        if (!dest) return;
        setExporting(true);
        try {
            const data = await renderWav(format);
            await api.fs.writeBinary(dest, data);
            notify.success('Exported WAV', `${basename(dest)} · ${formatBytes(data.byteLength)}`);
        } catch (err) {
            notify.error('Export failed', errorMessage(err));
        } finally {
            setExporting(false);
        }
    };

    const isWav = ext === 'wav' || ext === 'wave';
    const saveOver = async () => {
        if (!isWav) return;
        const choice = await ask({
            title: `Overwrite ${basename(path)}?`,
            description: 'The original file is replaced with the edited audio (edits, fades, volume envelope and effects rendered in). This cannot be undone.',
            actions: [
                { value: 'cancel', label: 'Cancel', variant: 'outline' },
                { value: 'overwrite', label: 'Overwrite', variant: 'destructive' },
            ],
            cancelValue: 'cancel',
        });
        if (choice !== 'overwrite') return;
        setExporting(true);
        try {
            const fmt = wavInfo(bytes)?.format ?? 'pcm16';
            const data = await renderWav(fmt);
            if (engine.playing) pause();
            await api.fs.writeBinary(path, data);
            notify.success('Saved', basename(path));
        } catch (err) {
            notify.error('Save failed', errorMessage(err));
        } finally {
            setExporting(false);
        }
    };

    // ---- keyboard
    const onKeyDown = (e: React.KeyboardEvent) => {
        const t = e.target as HTMLElement;
        if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t.closest('[role="slider"],[role="menu"],[role="dialog"]')) return;
        const mod = e.ctrlKey || e.metaKey;
        const key = e.key;
        const step = e.altKey ? 0.01 : mod ? 1 : 0.1;
        const moveCursor = (to: number) => {
            to = Math.max(0, Math.min(duration, to));
            seek(to);
            waveRef.current?.reveal(to);
        };
        const extend = (to: number) => {
            const s = selRef.current;
            const anchor = s ? (selAnchor.current != null && (selAnchor.current === s.start || selAnchor.current === s.end) ? selAnchor.current : s.start) : cursor;
            const moving = Math.max(0, Math.min(duration, to));
            selAnchor.current = anchor;
            setSelection({ start: Math.min(anchor, moving), end: Math.max(anchor, moving) });
            waveRef.current?.reveal(moving);
        };
        const movingEdge = () => {
            const s = selRef.current;
            if (!s) return cursor;
            return selAnchor.current === s.start ? s.end : selAnchor.current === s.end ? s.start : s.end;
        };
        if (key === ' ') toggle();
        else if (mod && key.toLowerCase() === 'z' && !e.shiftKey) history.undo();
        else if (mod && (key.toLowerCase() === 'y' || (key.toLowerCase() === 'z' && e.shiftKey))) history.redo();
        else if (mod && key.toLowerCase() === 'a') setSelection({ start: 0, end: duration });
        else if (key === 'Home') e.shiftKey ? extend(0) : moveCursor(0);
        else if (key === 'End') e.shiftKey ? extend(duration) : moveCursor(duration);
        else if (key === 'ArrowLeft') e.shiftKey ? extend(movingEdge() - step) : moveCursor((engine.playing ? engine.position() : cursor) - step);
        else if (key === 'ArrowRight') e.shiftKey ? extend(movingEdge() + step) : moveCursor((engine.playing ? engine.position() : cursor) + step);
        else if (key === 'Escape') setSelection(null);
        else if ((key === 'Delete' || key === 'Backspace') && hasSel) ops.del();
        else if (!mod && key.toLowerCase() === 'l') setLoop((v) => !v);
        else if (!mod && key.toLowerCase() === 'e') setTool('envelope');
        else if (!mod && (key.toLowerCase() === 'v' || key.toLowerCase() === 's')) setTool('select');
        else if (!mod && (key === '=' || key === '+')) waveRef.current?.zoomBy(1.6);
        else if (!mod && key === '-') waveRef.current?.zoomBy(1 / 1.6);
        else if (!mod && key === '0') waveRef.current?.fit();
        else return;
        e.preventDefault();
        e.stopPropagation();
    };

    const nch = edited.length;
    const selLen = selection ? selection.end - selection.start : 0;

    return (
        <div
            ref={rootRef}
            className="@container flex h-full w-full flex-col bg-editor outline-none animate-fade-in"
            tabIndex={0}
            onKeyDown={onKeyDown}
            onPointerDown={(e) => {
                if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'CANVAS') rootRef.current?.focus({ preventScroll: true });
            }}
        >
            {/* ---------------------------------------------------- toolbar */}
            <Toolbar className="gap-1">
                <AudioWaveform className="mx-1 size-4 shrink-0 text-muted-foreground" />
                <span className="max-w-[16rem] shrink-0 truncate text-[12px] font-medium">{tab.title}</span>
                <span className="ml-1.5 hidden truncate text-[11px] text-muted-foreground tabular-nums @[880px]:inline">{meta}</span>
                <ToolSpacer />
                <ToggleGroup type="single" size="sm" value={tool} onValueChange={(v) => v && setTool(v as EditTool)} className="gap-0.5">
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <ToggleGroupItem value="select" aria-label="Select tool" className="h-7 min-w-7 text-muted-foreground data-[state=on]:text-foreground">
                                <MousePointer2 className="size-3.5" />
                            </ToggleGroupItem>
                        </TooltipTrigger>
                        <TooltipContent>Select (V) — drag to select, click to place the cursor</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <ToggleGroupItem value="envelope" aria-label="Volume envelope tool" className="h-7 min-w-7 text-muted-foreground data-[state=on]:text-foreground">
                                <Spline className="size-3.5" />
                            </ToggleGroupItem>
                        </TooltipTrigger>
                        <TooltipContent>Volume envelope (E) — click to add, drag to move, double-click to delete</TooltipContent>
                    </Tooltip>
                </ToggleGroup>
                <ToolSep />
                <ToolButton label={lastEdit || history.canUndo ? 'Undo (Ctrl+Z)' : 'Nothing to undo'} disabled={!history.canUndo} onClick={history.undo}>
                    <Undo2 />
                </ToolButton>
                <ToolButton label="Redo (Ctrl+Shift+Z)" disabled={!history.canRedo} onClick={history.redo}>
                    <Redo2 />
                </ToolButton>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" aria-label="Edit operations" className="h-7 gap-1 text-[12px] font-normal text-muted-foreground hover:text-foreground">
                            <Scissors className="size-3.5" />
                            <span className="hidden @[700px]:inline">Edit</span>
                            <ChevronDown className="size-3 opacity-60" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-60 text-[12px]">
                        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">{hasSel ? `Selection · ${formatClock(selLen)}` : 'Whole clip (no selection)'}</DropdownMenuLabel>
                        <DropdownMenuItem disabled={!hasSel} onSelect={ops.trim}>
                            Trim to selection
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!hasSel} onSelect={ops.del}>
                            Delete selection <DropdownMenuShortcut>Del</DropdownMenuShortcut>
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!hasSel} onSelect={ops.silence}>
                            Silence selection
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void ops.insertSilence()}>Insert silence…</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={ops.reverse}>Reverse</DropdownMenuItem>
                        <DropdownMenuItem onSelect={ops.normalize}>Normalize to −1 dBFS</DropdownMenuItem>
                        <DropdownMenuSub>
                            <DropdownMenuSubTrigger>Gain</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="text-[12px]">
                                {[6, 3, 1, -1, -3, -6].map((db) => (
                                    <DropdownMenuItem key={db} onSelect={() => ops.gain(db)}>
                                        {db > 0 ? '+' : '−'}
                                        {Math.abs(db)} dB
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled={!hasSel} onSelect={() => ops.fadeSel('in')}>
                            Fade in selection
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!hasSel} onSelect={() => ops.fadeSel('out')}>
                            Fade out selection
                        </DropdownMenuItem>
                        {doc.edits.length > 0 && (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                                    {doc.edits.length} edit{doc.edits.length > 1 ? 's' : ''} · last: {describeEdit(lastEdit!)}
                                </DropdownMenuLabel>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
                <ToolSep />
                <ToolButton label="Zoom out (−)" onClick={() => waveRef.current?.zoomBy(1 / 1.6)} disabled={atFit}>
                    <ZoomOut />
                </ToolButton>
                <span ref={zoomTextRef} className="hidden w-11 text-center text-[11px] text-muted-foreground tabular-nums @[640px]:inline">
                    100%
                </span>
                <ToolButton label="Zoom in (+)" onClick={() => waveRef.current?.zoomBy(1.6)}>
                    <ZoomIn />
                </ToolButton>
                <ToolButton label={hasSel ? 'Zoom to selection' : 'Fit (0)'} onClick={() => (hasSel ? waveRef.current?.zoomToRange(selection!) : waveRef.current?.fit())}>
                    <Maximize2 />
                </ToolButton>
                {nch > 1 && (
                    <Button variant="ghost" size="xs" className="h-7 w-14 text-[11px] font-normal text-muted-foreground hover:text-foreground" onClick={() => setMerged((m) => !m)}>
                        {merged ? 'Merged' : 'L / R'}
                    </Button>
                )}
                <ToolSep />
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" aria-label="Export audio" className="h-7 gap-1 text-[12px] font-normal text-muted-foreground hover:text-foreground" disabled={exporting}>
                            {exporting ? <span className="size-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" /> : <Download className="size-3.5" />}
                            <span className="hidden @[700px]:inline">Export</span>
                            <ChevronDown className="size-3 opacity-60" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64 text-[12px]">
                        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Export WAV · {(sampleRate / 1000).toFixed(1)} kHz</DropdownMenuLabel>
                        {WAV_FORMATS.map((f) => (
                            <DropdownMenuItem key={f.value} onSelect={() => void exportWav(f.value)}>
                                Export WAV, {f.label}…
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem disabled={!isWav} onSelect={() => void saveOver()}>
                            Save over original
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <div className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">Edits, fades, envelope and effects are rendered in. MP3 / OGG encoding isn't supported yet — export WAV and convert if needed.</div>
                    </DropdownMenuContent>
                </DropdownMenu>
            </Toolbar>

            {/* ---------------------------------------------------- waveform */}
            <div className="relative flex min-h-[140px] flex-1 flex-col">
                <Waveform
                    ref={waveRef}
                    duration={duration}
                    sampleRate={sampleRate}
                    channels={edited}
                    peaks={peakLevels}
                    merged={merged}
                    tool={tool}
                    selection={selection}
                    loopRegion={loop ? region() : null}
                    cursor={cursor}
                    fadeIn={doc.fadeIn}
                    fadeOut={doc.fadeOut}
                    envelope={doc.envelope}
                    onSelect={(r) => {
                        setSelection(r);
                        selAnchor.current = null;
                    }}
                    onSeek={seek}
                    onFade={onFade}
                    onEnvelope={onEnvelope}
                    onZoom={(pps, fit) => {
                        // Written straight to the DOM: zoom animates every frame and must not re-render the editor.
                        if (zoomTextRef.current) zoomTextRef.current.textContent = `${Math.round((pps / Math.max(1e-9, fit)) * 100)}%`;
                        setAtFit(pps <= fit * 1.001);
                    }}
                />
                {nch > 1 && !merged && (
                    <div className="pointer-events-none absolute inset-x-0 top-[22px] bottom-2.5 flex flex-col">
                        {edited.map((_, i) => (
                            <div key={i} className="flex-1 px-2 pt-4 text-[10px] font-medium text-muted-foreground/60">
                                {nch === 2 ? (i === 0 ? 'L' : 'R') : i + 1}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* ---------------------------------------------------- transport */}
            <div className="flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-t border-border/60 bg-panel px-2.5 [scrollbar-width:none]">
                <ToolButton label="Back to start (Home)" side="top" onClick={() => seek(selection ? selection.start : 0)}>
                    <SkipBack />
                </ToolButton>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button variant="secondary" size="icon-sm" className="size-8 shrink-0 rounded-full transition-transform duration-150 ease-soft active:scale-95" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
                            {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">{playing ? 'Pause' : hasSel ? 'Play selection' : 'Play'} (Space)</TooltipContent>
                </Tooltip>
                <ToolButton label={loop ? (hasSel ? 'Loop selection: on (L)' : 'Loop: on (L)') : 'Loop: off (L)'} side="top" active={loop} onClick={() => setLoop((v) => !v)} className={cn(loop && 'text-primary hover:text-primary')}>
                    <Repeat />
                </ToolButton>
                <span ref={timeRef} className="ml-1 w-[4.75rem] shrink-0 text-[13px] text-foreground tabular-nums">
                    {formatClock(cursor)}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">/ {formatClock(duration)}</span>
                <div className="mx-2 h-4 w-px shrink-0 bg-border" />
                <div className={cn('flex shrink-0 items-center gap-3 text-[11px] text-muted-foreground tabular-nums transition-opacity duration-200 ease-soft', !hasSel && 'opacity-50')}>
                    <span>
                        <span className="text-muted-foreground/70">Start </span>
                        <span className="text-foreground/85">{hasSel ? formatClock(selection!.start) : '—'}</span>
                    </span>
                    <span className="hidden @[820px]:inline">
                        <span className="text-muted-foreground/70">End </span>
                        <span className="text-foreground/85">{hasSel ? formatClock(selection!.end) : '—'}</span>
                    </span>
                    <span>
                        <span className="text-muted-foreground/70">Length </span>
                        <span className="text-foreground/85">{hasSel ? formatClock(selLen) : '—'}</span>
                    </span>
                </div>
                <div className="min-w-2 flex-1" />
                <FadeControl
                    which="in"
                    fade={doc.fadeIn}
                    max={Math.max(0, Math.min(30, duration - doc.fadeOut.length))}
                    onChange={(f) => history.preview((d) => ({ ...d, fadeIn: f }))}
                    onCommit={history.commit}
                />
                <FadeControl
                    which="out"
                    fade={doc.fadeOut}
                    max={Math.max(0, Math.min(30, duration - doc.fadeIn.length))}
                    onChange={(f) => history.preview((d) => ({ ...d, fadeOut: f }))}
                    onCommit={history.commit}
                />
                <div className="mx-1 h-4 w-px shrink-0 bg-border" />
                <ToolButton label={muted ? 'Unmute' : 'Mute'} side="top" onClick={() => setMuted((m) => !m)}>
                    {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
                </ToolButton>
                <Slider
                    className={cn('w-20 shrink-0 @[900px]:w-28', QUIET_SLIDER)}
                    min={0}
                    max={1}
                    step={0.01}
                    value={[muted ? 0 : volume]}
                    onValueChange={([v]) => {
                        setVolume(v);
                        if (v > 0) setMuted(false);
                    }}
                    aria-label="Monitor volume"
                />
            </div>

            {/* ---------------------------------------------------- effects */}
            <EffectsRack effects={effects} onChange={setEffects} open={rackOpen} onOpenChange={setRackOpen} stretching={stretching} />
        </div>
    );
}
