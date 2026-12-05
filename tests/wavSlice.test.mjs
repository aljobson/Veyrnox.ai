import test from 'node:test';
import assert from 'node:assert/strict';
import { sliceWav } from '../lib/wavSlice.js';

const wav = (seconds = 2, rate = 8000, extra = []) => {
    const n = seconds * rate, pcm = new Uint8Array(n * 2);
    for (let i = 0; i < n; i++) { pcm[i * 2] = i & 255; pcm[i * 2 + 1] = (i >> 8) & 255; }
    const out = new Uint8Array(44 + extra.length + pcm.length), v = new DataView(out.buffer);
    out.set([0x52, 0x49, 0x46, 0x46]); v.setUint32(4, out.length - 8, true); out.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    out.set(extra, 36); // an optional chunk between fmt and data
    const dataAt = 36 + extra.length;
    out.set([0x64, 0x61, 0x74, 0x61], dataAt); v.setUint32(dataAt + 4, pcm.length, true); out.set(pcm, dataAt + 8);
    return out;
};
const sample = (bytes, i) => bytes[44 + i * 2] | (bytes[45 + i * 2] << 8);

test('the cut is a valid WAV of exactly the requested range', () => {
    const out = sliceWav(wav(), 0.5, 0.25);
    assert.equal(String.fromCharCode(...out.subarray(0, 4)), 'RIFF');
    assert.equal(new DataView(out.buffer).getUint32(4, true), out.length - 8, 'the RIFF size is right');
    assert.equal(new DataView(out.buffer).getUint32(40, true), 2000 * 2, 'the data size is right');
    assert.equal(sample(out, 0), 4000);
    assert.equal(sample(out, 1999), 5999);
});

test('a chunk between fmt and data is skipped, not mistaken for audio', () => {
    const list = Uint8Array.of(0x4c, 0x49, 0x53, 0x54, 4, 0, 0, 0, 1, 2, 3, 4);
    const out = sliceWav(wav(2, 8000, list), 0, 0.5);
    assert.equal(sample(out, 0), 0); assert.equal(out.length, 44 + 8000);
});

test('a range the song does not cover, or a file that is not a WAV, gives nothing', () => {
    assert.equal(sliceWav(wav(), 1.9, 0.5), null, 'runs past the end');
    assert.equal(sliceWav(wav(), 5, 1), null);
    assert.equal(sliceWav(wav(), -1, 1), null);
    assert.equal(sliceWav(wav(), 0, 0), null);
    assert.equal(sliceWav(new TextEncoder().encode('ID3 not a wav at all'), 0, 1), null);
    assert.equal(sliceWav(new Uint8Array(0), 0, 1), null);
});
