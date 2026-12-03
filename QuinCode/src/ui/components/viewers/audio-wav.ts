/**
 * Minimal RIFF/WAVE encoder (PCM 16/24-bit, IEEE float 32-bit) plus a small parser used by tests.
 */

export type WavFormat = 'pcm16' | 'pcm24' | 'float32';

export const WAV_FORMATS: { value: WavFormat; label: string }[] = [
    { value: 'pcm16', label: '16-bit PCM' },
    { value: 'pcm24', label: '24-bit PCM' },
    { value: 'float32', label: '32-bit float' },
];

function bytesPerSample(fmt: WavFormat): number {
    return fmt === 'pcm16' ? 2 : fmt === 'pcm24' ? 3 : 4;
}

/** Encodes planar channel data into a WAV file. PCM samples are clipped to [-1, 1] and rounded. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number, format: WavFormat = 'pcm16'): Uint8Array {
    const nch = Math.max(1, channels.length);
    const frames = channels[0]?.length ?? 0;
    const bps = bytesPerSample(format);
    const blockAlign = nch * bps;
    const dataSize = frames * blockAlign;
    const isFloat = format === 'float32';
    // Float WAV needs a 'fact' chunk to be strictly valid.
    const factSize = isFloat ? 12 : 0;
    const fmtSize = isFloat ? 18 : 16;
    const headerSize = 12 + (8 + fmtSize) + factSize + 8;
    const buf = new ArrayBuffer(headerSize + dataSize + (dataSize & 1));
    const v = new DataView(buf);
    const u8 = new Uint8Array(buf);
    let p = 0;
    const str = (s: string) => {
        for (let i = 0; i < s.length; i++) u8[p++] = s.charCodeAt(i);
    };
    const u32 = (x: number) => {
        v.setUint32(p, x, true);
        p += 4;
    };
    const u16 = (x: number) => {
        v.setUint16(p, x, true);
        p += 2;
    };
    str('RIFF');
    u32(buf.byteLength - 8);
    str('WAVE');
    str('fmt ');
    u32(fmtSize);
    u16(isFloat ? 3 : 1);
    u16(nch);
    u32(sampleRate);
    u32(sampleRate * blockAlign);
    u16(blockAlign);
    u16(bps * 8);
    if (isFloat) {
        u16(0); // cbSize
        str('fact');
        u32(4);
        u32(frames);
    }
    str('data');
    u32(dataSize);

    for (let i = 0; i < frames; i++) {
        for (let c = 0; c < nch; c++) {
            const s = channels[c] ? channels[c][i] : 0;
            if (format === 'float32') {
                v.setFloat32(p, s, true);
                p += 4;
                continue;
            }
            const x = s > 1 ? 1 : s < -1 ? -1 : s || 0;
            if (format === 'pcm16') {
                v.setInt16(p, Math.round(x < 0 ? x * 0x8000 : x * 0x7fff), true);
                p += 2;
            } else {
                const q = Math.round(x < 0 ? x * 0x800000 : x * 0x7fffff);
                u8[p] = q & 0xff;
                u8[p + 1] = (q >> 8) & 0xff;
                u8[p + 2] = (q >> 16) & 0xff;
                p += 3;
            }
        }
    }
    return u8;
}

export interface ParsedWav {
    format: number; // 1 = PCM, 3 = float
    channels: number;
    sampleRate: number;
    bitsPerSample: number;
    data: Float32Array[];
}

/** Parses a PCM/float WAV (used by tests and sanity checks; not a general decoder). */
export function parseWav(bytes: Uint8Array): ParsedWav {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
    let p = 12;
    let fmt = 0;
    let nch = 0;
    let sr = 0;
    let bits = 0;
    while (p + 8 <= bytes.length) {
        const id = tag(p);
        const size = v.getUint32(p + 4, true);
        const body = p + 8;
        if (id === 'fmt ') {
            fmt = v.getUint16(body, true);
            nch = v.getUint16(body + 2, true);
            sr = v.getUint32(body + 4, true);
            bits = v.getUint16(body + 14, true);
        } else if (id === 'data') {
            const bps = bits / 8;
            const frames = Math.floor(size / (bps * nch));
            const data = Array.from({ length: nch }, () => new Float32Array(frames));
            let q = body;
            for (let i = 0; i < frames; i++) {
                for (let c = 0; c < nch; c++) {
                    let s: number;
                    if (fmt === 3) s = v.getFloat32(q, true);
                    else if (bits === 16) s = v.getInt16(q, true) / 0x8000;
                    else if (bits === 24) {
                        let x = bytes[q] | (bytes[q + 1] << 8) | (bytes[q + 2] << 16);
                        if (x & 0x800000) x -= 0x1000000;
                        s = x / 0x800000;
                    } else throw new Error(`Unsupported bit depth ${bits}`);
                    data[c][i] = s;
                    q += bps;
                }
            }
            return { format: fmt, channels: nch, sampleRate: sr, bitsPerSample: bits, data };
        }
        p = body + size + (size & 1);
    }
    throw new Error('No data chunk');
}

/** Reads just the format of a WAV header (null when not a WAV). */
export function wavInfo(bytes: Uint8Array): { format: WavFormat | null; channels: number; sampleRate: number; bits: number } | null {
    if (bytes.length < 44) return null;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
    let p = 12;
    while (p + 8 <= bytes.length) {
        const size = v.getUint32(p + 4, true);
        if (tag(p) === 'fmt ') {
            let fmt = v.getUint16(p + 8, true);
            const bits = v.getUint16(p + 22, true);
            if (fmt === 0xfffe && size >= 40) fmt = v.getUint16(p + 32, true); // WAVE_FORMAT_EXTENSIBLE sub-format
            const format: WavFormat | null = fmt === 3 && bits === 32 ? 'float32' : fmt === 1 && bits === 16 ? 'pcm16' : fmt === 1 && bits === 24 ? 'pcm24' : null;
            return { format, channels: v.getUint16(p + 10, true), sampleRate: v.getUint32(p + 12, true), bits };
        }
        p += 8 + size + (size & 1);
    }
    return null;
}
