/**
 * Playback engine for one audio tab: a single lazily created AudioContext (closed on dispose),
 * the shared effects chain, and "voices" (AudioBufferSourceNode → clip gain → declick gain).
 *
 * Any live change that affects what a voice plays (edits, fades, envelope, loop region, speed)
 * respawns the voice at the exact same position with a 20 ms crossfade, so updates are heard
 * instantly and never click. Effect parameters are ramped inside the chain instead.
 *
 * Speed / pitch on this Web Audio path: AudioBufferSourceNode.playbackRate resamples (speed and
 * pitch move together, like tape). "Preserve pitch" and semitone shifts use an offline WSOLA
 * time-stretch of the buffer (computed in the DSP worker) combined with playbackRate; see
 * speedPlan() in audio-dsp.ts.
 */
import { clipGainAt, isUnityGain, sampleClipGain, type ClipGain } from './audio-dsp';
import { EffectsChain, effectTail, type EffectsState } from './audio-graph';

export function createAudioContext(): AudioContext {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    return new Ctx({ latencyHint: 'interactive' });
}

export interface PlaySource {
    /** Playback buffer: edited audio, time-stretched by `stretch`. */
    buffer: AudioBuffer;
    /** Buffer seconds per timeline second. */
    stretch: number;
    /** AudioBufferSourceNode.playbackRate. */
    rate: number;
    /** Timeline seconds per real second (= rate / stretch). */
    speed: number;
    /** Edited timeline duration in seconds. */
    duration: number;
}

interface Voice {
    src: AudioBufferSourceNode;
    clip: GainNode;
    declick: GainNode;
    when: number;
    from: number;
    start: number;
    end: number;
    loop: boolean;
    speed: number;
    nextLoopAt: number;
    done: boolean;
}

const XFADE = 0.02;
const LEAD = 0.015;

export class AudioEngine {
    private ctx: AudioContext | null = null;
    private chain: EffectsChain | null = null;
    private monitor: GainNode | null = null;
    private voice: Voice | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private source: PlaySource | null = null;
    private effects: EffectsState;
    private gain: ClipGain;
    private volume = 1;
    private disposed = false;
    /** Region the current playback is confined to. */
    private region: { start: number; end: number; loop: boolean } = { start: 0, end: 0, loop: false };
    onEnded: (() => void) | null = null;

    constructor(effects: EffectsState, gain: ClipGain) {
        this.effects = effects;
        this.gain = gain;
    }

    /** The tab's single AudioContext (created on first use). */
    context(): AudioContext {
        if (this.disposed) throw new Error('Audio engine disposed');
        if (!this.ctx) {
            this.ctx = createAudioContext();
            this.chain = new EffectsChain(this.ctx, this.effects);
            this.monitor = this.ctx.createGain();
            this.monitor.gain.value = this.volume;
            this.chain.output.connect(this.monitor).connect(this.ctx.destination);
        }
        return this.ctx;
    }

    get playing(): boolean {
        return !!this.voice && !this.voice.done;
    }

    get playbackSpeed(): number {
        return this.source?.speed ?? 1;
    }

    setSource(src: PlaySource | null): void {
        this.source = src;
        if (!src) {
            this.stop();
            return;
        }
        if (this.playing) {
            this.region.end = Math.min(this.region.end, src.duration);
            this.region.start = Math.min(this.region.start, Math.max(0, this.region.end - 0.01));
            this.respawn();
        }
    }

    setClipGain(g: ClipGain): void {
        this.gain = g;
        if (this.playing) this.respawn();
    }

    setEffects(e: EffectsState): void {
        this.effects = e;
        this.chain?.update(e);
    }

    setVolume(v: number): void {
        this.volume = v;
        if (this.ctx && this.monitor) {
            this.monitor.gain.cancelScheduledValues(this.ctx.currentTime);
            this.monitor.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
        }
    }

    /** Changes the playback region / loop flag of a running voice (no-op when stopped). */
    setRegion(start: number, end: number, loop: boolean): void {
        const same = Math.abs(start - this.region.start) < 1e-6 && Math.abs(end - this.region.end) < 1e-6 && loop === this.region.loop;
        this.region = { start, end, loop };
        if (this.playing && !same) this.respawn();
    }

    /** Starts playback at timeline position `from`, confined to [start, end]; loops when `loop`. */
    async play(from: number, start: number, end: number, loop: boolean): Promise<void> {
        const ctx = this.context();
        if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
        if (!this.source) return;
        this.region = { start, end: Math.min(end, this.source.duration), loop };
        const wasPlaying = this.playing;
        this.killVoice(ctx.currentTime + LEAD, wasPlaying);
        this.spawn(from, ctx.currentTime + LEAD, wasPlaying);
        this.ensureTimer();
    }

    /** Stops playback; returns the position where it stopped. */
    stop(): number {
        const pos = this.position();
        if (this.ctx) this.killVoice(this.ctx.currentTime);
        this.voice = null;
        this.clearTimer();
        return pos;
    }

    /** Current timeline position of the running voice (or 0 when stopped). */
    position(at?: number): number {
        const v = this.voice;
        if (!v || !this.ctx) return 0;
        const now = at ?? this.ctx.currentTime;
        const elapsed = Math.max(0, now - v.when);
        if (!v.loop) return Math.min(v.end, v.from + elapsed * v.speed);
        const first = (v.end - v.from) / v.speed;
        if (elapsed < first) return v.from + elapsed * v.speed;
        const iter = (v.end - v.start) / v.speed;
        return v.start + (((elapsed - first) % iter) * v.speed);
    }

    /** Jumps a running voice to `pos` (crossfaded). */
    seek(pos: number): void {
        if (!this.playing || !this.ctx) return;
        const when = this.ctx.currentTime + LEAD;
        this.killVoice(when, true);
        this.spawn(pos, when, true);
    }

    dispose(): void {
        this.stop();
        this.disposed = true;
        this.chain?.disconnect();
        const ctx = this.ctx;
        this.ctx = null;
        this.chain = null;
        if (ctx) void ctx.close().catch(() => undefined);
    }

    // ------------------------------------------------------------ internals

    private respawn(): void {
        if (!this.ctx || !this.voice) return;
        const when = this.ctx.currentTime + LEAD;
        const pos = this.position(when);
        this.killVoice(when, true);
        this.spawn(pos, when, true);
    }

    private spawn(from: number, when: number, crossfade: boolean): void {
        const ctx = this.ctx!;
        const s = this.source;
        if (!s || !this.chain) return;
        const D = s.duration;
        let { start, end } = this.region;
        start = Math.max(0, Math.min(start, D));
        end = Math.max(start, Math.min(end, D));
        let loop = this.region.loop && end - start > 0.01;
        if (from < start || from >= end - 0.002) from = start;
        if (end - from < 0.002) {
            if (!loop) return void queueMicrotask(() => this.handleEnded(null));
        }

        const src = ctx.createBufferSource();
        src.buffer = s.buffer;
        src.playbackRate.value = s.rate;
        const clip = ctx.createGain();
        const declick = ctx.createGain();
        src.connect(clip).connect(declick).connect(this.chain.input);

        declick.gain.setValueAtTime(0, when);
        declick.gain.linearRampToValueAtTime(1, when + (crossfade ? XFADE : 0.006));

        if (loop) {
            src.loop = true;
            src.loopStart = start * s.stretch;
            src.loopEnd = end * s.stretch;
        }
        src.start(when, from * s.stretch);
        if (!loop) src.stop(when + (end - from) / s.speed + 0.005);

        const voice: Voice = { src, clip, declick, when, from, start, end, loop, speed: s.speed, nextLoopAt: 0, done: false };
        // Clip gain automation (fades × envelope) for the first pass.
        if (isUnityGain(this.gain)) clip.gain.value = 1;
        else {
            clip.gain.setValueAtTime(clipGainAt(this.gain, from), when);
            this.curve(clip, from, end, when + 1e-4, s.speed);
        }
        voice.nextLoopAt = when + (end - from) / s.speed;
        src.onended = () => this.handleEnded(voice);
        this.voice = voice;
        this.pumpLoop();
    }

    private curve(node: GainNode, t0: number, t1: number, when: number, speed: number): void {
        const dur = (t1 - t0) / speed - 2e-4;
        if (dur <= 0.001) return;
        try {
            node.gain.setValueCurveAtTime(sampleClipGain(this.gain, t0, t1), when, dur);
        } catch {
            /* overlapping automation after a very fast respawn: the next respawn fixes it */
        }
    }

    /** Schedules clip-gain curves for upcoming loop iterations (lookahead). */
    private pumpLoop(): void {
        const v = this.voice;
        const ctx = this.ctx;
        if (!v || !ctx || !v.loop || v.done || isUnityGain(this.gain)) return;
        const iter = (v.end - v.start) / v.speed;
        while (v.nextLoopAt < ctx.currentTime + 1.5) {
            this.curve(v.clip, v.start, v.end, v.nextLoopAt, v.speed);
            v.nextLoopAt += iter;
        }
    }

    private killVoice(at: number, crossfade = false): void {
        const v = this.voice;
        if (!v) return;
        v.done = true;
        const ctx = this.ctx!;
        const t = Math.max(at, ctx.currentTime);
        try {
            v.declick.gain.cancelScheduledValues(t);
            v.declick.gain.setValueAtTime(v.declick.gain.value, t);
            v.declick.gain.linearRampToValueAtTime(0, t + (crossfade ? XFADE : 0.012));
            v.src.stop(t + XFADE + 0.01);
        } catch {
            /* already stopped */
        }
        const old = v;
        old.src.onended = () => {
            try {
                old.src.disconnect();
                old.clip.disconnect();
                old.declick.disconnect();
            } catch {
                /* ignore */
            }
        };
        this.voice = null;
    }

    private handleEnded(v: Voice | null): void {
        if (v && (v !== this.voice || v.done)) return;
        if (v) {
            v.done = true;
            try {
                v.src.disconnect();
                v.clip.disconnect();
                v.declick.disconnect();
            } catch {
                /* ignore */
            }
        }
        this.voice = null;
        this.clearTimer();
        this.onEnded?.();
    }

    private ensureTimer(): void {
        if (this.timer) return;
        this.timer = setInterval(() => this.pumpLoop(), 250);
    }

    private clearTimer(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }
}

// ---------------------------------------------------------------- offline render

export interface RenderInput {
    /** Playback buffer channel data (edited, time-stretched by `stretch`). */
    channels: readonly Float32Array[];
    sampleRate: number;
    stretch: number;
    rate: number;
    speed: number;
    gain: ClipGain;
    effects: EffectsState;
    /** Append the reverb / echo tail (default true). */
    includeTail?: boolean;
}

/** Renders the clip through the exact same graph used for playback. */
export async function renderOffline(input: RenderInput): Promise<AudioBuffer> {
    const { channels, sampleRate, rate, speed, gain, effects } = input;
    const D = gain.duration;
    const tail = input.includeTail === false ? 0 : effectTail(effects);
    const frames = Math.max(1, Math.ceil((D / speed + tail) * sampleRate));
    const stereoFx = (effects.stereo.on && effects.stereo.pan !== 0) || effects.reverb.on;
    const nch = channels.length === 1 && !stereoFx ? 1 : Math.max(2, channels.length);
    const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
    const ctx = new Offline(nch, frames, sampleRate);
    const buf = ctx.createBuffer(channels.length, Math.max(1, channels[0]?.length ?? 1), sampleRate);
    channels.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    const chain = new EffectsChain(ctx, effects);
    chain.output.connect(ctx.destination);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const clip = ctx.createGain();
    src.connect(clip).connect(chain.input);
    if (!isUnityGain(gain)) {
        clip.gain.setValueAtTime(clipGainAt(gain, 0), 0);
        clip.gain.setValueCurveAtTime(sampleClipGain(gain, 0, D), 1e-4, Math.max(0.002, D / speed - 2e-4));
    }
    src.start(0);
    src.stop(D / speed);
    return ctx.startRendering();
}

export function bufferChannels(b: AudioBuffer): Float32Array[] {
    return Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
}
