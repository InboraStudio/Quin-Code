import { describe, expect, it } from 'vitest';
import { encodeWav, parseWav } from '../src/ui/components/viewers/audio-wav';

const str = (b: Uint8Array, o: number) => String.fromCharCode(...b.subarray(o, o + 4));

describe('WAV encoder', () => {
    const L = Float32Array.of(0, 0.5, -0.5, 1, -1, 1.5);
    const R = Float32Array.of(0.25, -0.25, 0, 0, 0, -2);

    it('writes a valid 16-bit PCM header', () => {
        const b = encodeWav([L, R], 44100, 'pcm16');
        const v = new DataView(b.buffer);
        expect(str(b, 0)).toBe('RIFF');
        expect(v.getUint32(4, true)).toBe(b.length - 8);
        expect(str(b, 8)).toBe('WAVE');
        expect(str(b, 12)).toBe('fmt ');
        expect(v.getUint32(16, true)).toBe(16);
        expect(v.getUint16(20, true)).toBe(1);
        expect(v.getUint16(22, true)).toBe(2);
        expect(v.getUint32(24, true)).toBe(44100);
        expect(v.getUint32(28, true)).toBe(44100 * 4);
        expect(v.getUint16(32, true)).toBe(4);
        expect(v.getUint16(34, true)).toBe(16);
        expect(str(b, 36)).toBe('data');
        expect(v.getUint32(40, true)).toBe(6 * 4);
        expect(b.length).toBe(44 + 24);
        // Interleaved, clipped samples.
        expect(v.getInt16(44, true)).toBe(0);
        expect(v.getInt16(46, true)).toBe(Math.round(0.25 * 0x7fff));
        expect(v.getInt16(48, true)).toBe(Math.round(0.5 * 0x7fff));
        expect(v.getInt16(52, true)).toBe(-0x4000);
        expect(v.getInt16(56, true)).toBe(0x7fff);
        expect(v.getInt16(60, true)).toBe(-0x8000);
        expect(v.getInt16(64, true)).toBe(0x7fff); // 1.5 clipped
        expect(v.getInt16(66, true)).toBe(-0x8000); // -2 clipped
    });

    it('round-trips 24-bit PCM within quantisation error', () => {
        const p = parseWav(encodeWav([L, R], 48000, 'pcm24'));
        expect(p.format).toBe(1);
        expect(p.bitsPerSample).toBe(24);
        expect(p.sampleRate).toBe(48000);
        expect(p.data[0].length).toBe(6);
        for (let i = 0; i < 5; i++) expect(Math.abs(p.data[0][i] - L[i])).toBeLessThan(1e-6);
        expect(p.data[1][5]).toBe(-1);
    });

    it('writes 32-bit float with fact chunk and exact samples', () => {
        const b = encodeWav([L], 22050, 'float32');
        const v = new DataView(b.buffer);
        expect(v.getUint16(20, true)).toBe(3);
        expect(v.getUint16(34, true)).toBe(32);
        expect(str(b, 38)).toBe('fact');
        expect(v.getUint32(46, true)).toBe(6);
        const p = parseWav(b);
        expect(p.format).toBe(3);
        expect(Array.from(p.data[0])).toEqual(Array.from(L)); // unclipped
    });

    it('handles mono and empty input', () => {
        const p = parseWav(encodeWav([Float32Array.of(0.1)], 8000, 'pcm16'));
        expect(p.channels).toBe(1);
        const e = encodeWav([new Float32Array(0)], 8000, 'pcm16');
        expect(e.length).toBe(44);
    });
});
