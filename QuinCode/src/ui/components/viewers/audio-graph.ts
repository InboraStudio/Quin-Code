/**
 * The effects graph, built identically on a live AudioContext (playback) and an
 * OfflineAudioContext (export), so what you hear is what you export.
 *
 *   voice (clip gain: fades × envelope, per AudioBufferSourceNode)
 *     → high-pass → low-pass → low shelf → peaking → high shelf
 *     → compressor (parallel dry/wet crossfade = click-free bypass) → makeup
 *     → [dry, echo (delay + feedback), reverb (convolver)] → stereo pan → output gain
 *
 * Every node always exists; disabled effects are driven to neutral values (filters to
 * pass-through, gains to 0 dB, wet sends to 0) with short setTargetAtTime ramps, so toggling
 * and tweaking never click. Speed / pitch is handled by the engine (playbackRate + WSOLA).
 */
import { dbToGain, generateImpulse } from './audio-dsp';

export interface EffectsState {
    eq: { on: boolean; low: number; mid: number; midFreq: number; high: number };
    filter: { on: boolean; highpass: number; lowpass: number };
    comp: { on: boolean; threshold: number; ratio: number; attack: number; release: number; makeup: number };
    reverb: { on: boolean; mix: number; size: number; damping: number };
    echo: { on: boolean; time: number; feedback: number; mix: number };
    speed: { on: boolean; speed: number; semitones: number; preservePitch: boolean };
    stereo: { on: boolean; pan: number; output: number };
}

export type EffectKey = keyof EffectsState;

export const DEFAULT_EFFECTS: EffectsState = {
    eq: { on: false, low: 0, mid: 0, midFreq: 1000, high: 0 },
    filter: { on: false, highpass: 80, lowpass: 12000 },
    comp: { on: false, threshold: -18, ratio: 4, attack: 0.01, release: 0.2, makeup: 0 },
    reverb: { on: false, mix: 0.25, size: 1.8, damping: 0.5 },
    echo: { on: false, time: 0.3, feedback: 0.35, mix: 0.25 },
    speed: { on: false, speed: 1, semitones: 0, preservePitch: true },
    stereo: { on: false, pan: 0, output: 0 },
};

export function cloneEffects(e: EffectsState): EffectsState {
    return JSON.parse(JSON.stringify(e)) as EffectsState;
}

export function anyEffectOn(e: EffectsState): boolean {
    return (Object.keys(e) as EffectKey[]).some((k) => e[k].on);
}

/** Effective speed parameters (neutral when the Speed effect is off). */
export function speedParams(e: EffectsState): { speed: number; semitones: number; preservePitch: boolean } {
    return e.speed.on ? e.speed : { speed: 1, semitones: 0, preservePitch: true };
}

/** Seconds of tail to append on export so reverb / echo ring out. */
export function effectTail(e: EffectsState): number {
    let t = 0;
    if (e.reverb.on && e.reverb.mix > 0) t = Math.max(t, e.reverb.size);
    if (e.echo.on && e.echo.mix > 0) {
        const fb = Math.min(0.95, e.echo.feedback);
        // Repeats until −60 dB.
        const repeats = fb > 0.001 ? Math.ceil(-3 / Math.log10(fb)) : 1;
        t = Math.max(t, Math.min(10, e.echo.time * (repeats + 1)));
    }
    return Math.min(10, t);
}

export const PRESETS: { name: string; description: string; apply(base: EffectsState): EffectsState }[] = [
    {
        name: 'Radio',
        description: 'Band-limited, compressed, mid-forward',
        apply: (b) => ({
            ...cloneEffects(b),
            filter: { on: true, highpass: 450, lowpass: 5000 },
            eq: { on: true, low: -4, mid: 5, midFreq: 1800, high: -2 },
            comp: { on: true, threshold: -24, ratio: 6, attack: 0.005, release: 0.15, makeup: 6 },
            reverb: { ...b.reverb, on: false },
            echo: { ...b.echo, on: false },
        }),
    },
    {
        name: 'Telephone',
        description: 'Narrow 300–3400 Hz band',
        apply: (b) => ({
            ...cloneEffects(b),
            filter: { on: true, highpass: 300, lowpass: 3400 },
            eq: { on: true, low: -6, mid: 7, midFreq: 1400, high: -6 },
            comp: { on: true, threshold: -30, ratio: 10, attack: 0.003, release: 0.1, makeup: 8 },
            reverb: { ...b.reverb, on: false },
            echo: { ...b.echo, on: false },
        }),
    },
    {
        name: 'Underwater',
        description: 'Muffled, dark and washy',
        apply: (b) => ({
            ...cloneEffects(b),
            filter: { on: true, highpass: 20, lowpass: 550 },
            eq: { on: true, low: 4, mid: -3, midFreq: 800, high: -10 },
            comp: { ...b.comp, on: false },
            reverb: { on: true, mix: 0.35, size: 1.2, damping: 0.8 },
            echo: { ...b.echo, on: false },
        }),
    },
    {
        name: 'Cave',
        description: 'Long reverb with slap-back echo',
        apply: (b) => ({
            ...cloneEffects(b),
            filter: { on: true, highpass: 60, lowpass: 7000 },
            eq: { ...b.eq, on: false },
            comp: { ...b.comp, on: false },
            reverb: { on: true, mix: 0.45, size: 4, damping: 0.6 },
            echo: { on: true, time: 0.32, feedback: 0.3, mix: 0.18 },
        }),
    },
];

const TAU = 0.015; // smoothing time constant for live parameter changes (s)

export class EffectsChain {
    readonly input: GainNode;
    readonly output: GainNode;
    private readonly ctx: BaseAudioContext;
    private readonly hp: BiquadFilterNode;
    private readonly lp: BiquadFilterNode;
    private readonly low: BiquadFilterNode;
    private readonly mid: BiquadFilterNode;
    private readonly high: BiquadFilterNode;
    private readonly compDry: GainNode;
    private readonly comp: DynamicsCompressorNode;
    private readonly compWet: GainNode;
    private readonly post: GainNode;
    private readonly dry: GainNode;
    private readonly echoSend: GainNode;
    private readonly delay: DelayNode;
    private readonly feedback: GainNode;
    private readonly echoWet: GainNode;
    private readonly convolver: ConvolverNode;
    private readonly reverbWet: GainNode;
    private readonly pan: StereoPannerNode;
    private irKey = '';

    constructor(ctx: BaseAudioContext, initial: EffectsState) {
        this.ctx = ctx;
        const g = (v = 1) => {
            const n = ctx.createGain();
            n.gain.value = v;
            return n;
        };
        const bq = (type: BiquadFilterType, f: number) => {
            const n = ctx.createBiquadFilter();
            n.type = type;
            n.frequency.value = f;
            return n;
        };
        this.input = g();
        this.hp = bq('highpass', 0);
        this.lp = bq('lowpass', ctx.sampleRate / 2);
        this.low = bq('lowshelf', 200);
        this.mid = bq('peaking', 1000);
        this.mid.Q.value = 0.9;
        this.high = bq('highshelf', 4500);
        this.compDry = g(1);
        this.comp = ctx.createDynamicsCompressor();
        this.compWet = g(0);
        this.post = g();
        this.dry = g(1);
        this.echoSend = g(0);
        this.delay = ctx.createDelay(2.5);
        this.feedback = g(0);
        this.echoWet = g(0);
        this.convolver = ctx.createConvolver();
        this.reverbWet = g(0);
        this.pan = ctx.createStereoPanner();
        this.output = g();

        this.input.connect(this.hp).connect(this.lp).connect(this.low).connect(this.mid).connect(this.high);
        this.high.connect(this.compDry).connect(this.post);
        this.high.connect(this.comp).connect(this.compWet).connect(this.post);
        this.post.connect(this.dry).connect(this.pan);
        this.post.connect(this.echoSend).connect(this.delay);
        this.delay.connect(this.feedback).connect(this.delay);
        this.delay.connect(this.echoWet).connect(this.pan);
        this.post.connect(this.convolver).connect(this.reverbWet).connect(this.pan);
        this.pan.connect(this.output);
        this.update(initial, true);
    }

    /** Applies a full effects state. `immediate` sets values without ramps (initial / offline). */
    update(e: EffectsState, immediate = false): void {
        const t = this.ctx.currentTime;
        const set = (p: AudioParam, v: number) => {
            if (immediate) {
                p.cancelScheduledValues(0);
                p.value = v;
            } else {
                p.cancelScheduledValues(t);
                p.setTargetAtTime(v, t, TAU);
            }
        };
        const nyq = this.ctx.sampleRate / 2;
        set(this.hp.frequency, e.filter.on ? Math.min(nyq, e.filter.highpass) : 0);
        set(this.lp.frequency, e.filter.on ? Math.min(nyq, e.filter.lowpass) : nyq);
        set(this.low.gain, e.eq.on ? e.eq.low : 0);
        set(this.mid.gain, e.eq.on ? e.eq.mid : 0);
        set(this.mid.frequency, Math.min(nyq, e.eq.midFreq));
        set(this.high.gain, e.eq.on ? e.eq.high : 0);

        set(this.comp.threshold, e.comp.threshold);
        set(this.comp.ratio, e.comp.ratio);
        set(this.comp.attack, e.comp.attack);
        set(this.comp.release, e.comp.release);
        this.comp.knee.value = 6;
        set(this.compDry.gain, e.comp.on ? 0 : 1);
        set(this.compWet.gain, e.comp.on ? dbToGain(e.comp.makeup) : 0);

        set(this.echoSend.gain, e.echo.on ? 1 : 0);
        set(this.delay.delayTime, Math.max(0.01, Math.min(2.5, e.echo.time)));
        set(this.feedback.gain, e.echo.on ? Math.min(0.95, e.echo.feedback) : 0);
        set(this.echoWet.gain, e.echo.on ? e.echo.mix : 0);

        const rm = e.reverb.on ? e.reverb.mix : 0;
        // Equal-power dry/wet for the reverb; echo adds on top of the dry signal.
        set(this.dry.gain, Math.cos((rm * Math.PI) / 2));
        set(this.reverbWet.gain, Math.sin((rm * Math.PI) / 2));
        const key = `${e.reverb.size.toFixed(2)}:${e.reverb.damping.toFixed(2)}`;
        if (e.reverb.on && key !== this.irKey) {
            this.irKey = key;
            const [l, r] = generateImpulse(this.ctx.sampleRate, e.reverb.size, e.reverb.damping);
            const ir = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate);
            ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
            ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
            this.convolver.buffer = ir;
        }

        set(this.pan.pan, e.stereo.on ? e.stereo.pan : 0);
        set(this.output.gain, e.stereo.on ? dbToGain(e.stereo.output) : 1);
    }

    disconnect(): void {
        for (const n of [this.input, this.hp, this.lp, this.low, this.mid, this.high, this.compDry, this.comp, this.compWet, this.post, this.dry, this.echoSend, this.delay, this.feedback, this.echoWet, this.convolver, this.reverbWet, this.pan, this.output]) {
            try {
                n.disconnect();
            } catch {
                /* already disconnected */
            }
        }
    }
}
