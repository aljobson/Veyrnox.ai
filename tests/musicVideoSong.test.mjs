import test from 'node:test';
import assert from 'node:assert/strict';
import { measureMusicVideoSong, MUSIC_VIDEO_MP3_MAX_BYTES } from '../lib/musicVideoSong.js';

// MPEG-1 Layer III, 128 kbps, 44100 Hz: 417 bytes and 1152 samples a frame.
const mp3 = (frames) => { const b = new Uint8Array(417 * frames); for (let i = 0; i < frames; i++) b.set([0xff, 0xfb, 0x90, 0x00], 417 * i); return b; };
const wav = (dataBytes) => {
    const b = new Uint8Array(44 + dataBytes), v = new DataView(b.buffer);
    const s = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
    s(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, dataBytes, true);
    return b;
};
const sized = (n) => ({ ok: true, response: new Response(null, { headers: { 'content-length': String(n) } }) });
async function measure(bytes, mime, over = {}) {
    const calls = [], size = over.size ?? bytes.length;
    const result = await measureMusicVideoSong({ r2_key: 'music/a', mime_type: mime, size_bytes: size }, {}, {
        sign: async () => { calls.push('sign'); if (over.sign) throw over.sign; return { url: 'https://r2.test/a' }; },
        head: async () => { calls.push('head'); return over.head ?? sized(size); },
        fetcher: async (_url, init, _timeout, max) => {
            calls.push(['get', init.headers?.Range]); if (over.get instanceof Error) throw over.get;
            return over.get || new Response(bytes.slice(0, max), { status: 206 });
        },
        stream: async (_url, _init, _timeout, max, onChunk) => {
            calls.push(['stream', max]); if (over.stream instanceof Error) throw over.stream;
            let delivered = 0;
            for (let i = 0; i < bytes.length; i += 1000) {
                const piece = bytes.subarray(i, i + 1000); delivered += piece.length;
                if (delivered > max) throw Object.assign(new Error('body_too_large'), { status: 413 });
                if (onChunk(piece) === false) break;
            }
            return { status: over.status ?? 200, bytes: delivered };
        },
    });
    return { result, calls };
}
const UNAVAILABLE = { ok: false, status: 503, error: 'song_read_unavailable' };
const UNREADABLE = { ok: false, status: 422, error: 'song_unreadable' };
const GONE = { ok: false, status: 404, error: 'song_not_eligible' };

test('an MP3 is streamed, counted frame by frame and floored to a millisecond', async () => {
    const { result, calls } = await measure(mp3(400), 'audio/mpeg');
    assert.deepEqual(result, { ok: true, durationMs: Math.floor(400 * 1152 / 44100 * 1000) });
    assert.deepEqual(calls, ['sign', ['stream', 417 * 400]]);
});
test('a WAV reads its head and uses the verified object length, not the whole file', async () => {
    const { result, calls } = await measure(wav(16000 * 20 + 8), 'audio/wav');
    assert.deepEqual(result, { ok: true, durationMs: 20000 });
    assert.deepEqual(calls, ['sign', 'head', ['get', 'bytes=0-65535']]);
});
test('a short WAV may answer 200 for the whole object', async () => {
    const bytes = wav(16000);
    assert.deepEqual((await measure(bytes, 'audio/wav', { get: new Response(bytes) })).result, { ok: true, durationMs: 1000 });
});
for (const mime of ['audio/flac', 'audio/ogg', 'audio/x-wav', 'application/octet-stream', undefined]) test(`type ${mime} is refused unread`, async () => {
    const { result, calls } = await measure(mp3(4), mime); assert.deepEqual(result, UNREADABLE); assert.deepEqual(calls, []);
});
test('a missing size, or an MP3 over the cap, is refused unread', async () => {
    for (const size of [null, 0, -1, 1.5, '1000', MUSIC_VIDEO_MP3_MAX_BYTES + 1]) {
        const result = await measureMusicVideoSong({ r2_key: 'a', mime_type: 'audio/mpeg', size_bytes: size }, {}, {
            sign: () => assert.fail(), head: () => assert.fail(), stream: () => assert.fail(), fetcher: () => assert.fail() });
        assert.deepEqual(result, UNREADABLE);
    }
});
for (const [name, bytes, mime, over, expected] of [
    ['MP3 gone', mp3(4), 'audio/mpeg', { status: 404 }, GONE],
    ['MP3 refused', mp3(4), 'audio/mpeg', { status: 403 }, UNAVAILABLE],
    ['MP3 partial answer', mp3(4), 'audio/mpeg', { status: 206 }, UNAVAILABLE],
    ['MP3 transport', mp3(4), 'audio/mpeg', { stream: new Error('x') }, UNAVAILABLE],
    ['MP3 truncated transfer, object intact', mp3(4), 'audio/mpeg', { size: 5000 }, UNAVAILABLE],
    ['MP3 object really shorter', mp3(4), 'audio/mpeg', { size: 5000, head: sized(1668) }, UNREADABLE],
    ['MP3 object really longer', mp3(4), 'audio/mpeg', { size: 1000, head: sized(1668) }, UNREADABLE],
    ['MP3 longer transfer, object intact', mp3(4), 'audio/mpeg', { size: 1000 }, UNAVAILABLE],
    ['MP3 mismatch then gone', mp3(4), 'audio/mpeg', { size: 5000, head: { ok: false, status: 404 } }, GONE],
    ['MP3 mismatch then head fails', mp3(4), 'audio/mpeg', { size: 5000, head: { ok: false, status: 500 } }, UNAVAILABLE],
    ['MP3 garbage', new Uint8Array(5000), 'audio/mpeg', {}, UNREADABLE],
    ['MP3 layer II', new Uint8Array(5000).fill(0xff).map((_, i) => [0xff, 0xfd, 0x90, 0][i % 4]), 'audio/mpeg', {}, UNREADABLE],
    ['signing failed', mp3(4), 'audio/mpeg', { sign: new Error('x') }, UNAVAILABLE],
    ['WAV gone at head', wav(16000), 'audio/wav', { head: { ok: false, status: 404 } }, GONE],
    ['WAV head refused', wav(16000), 'audio/wav', { head: { ok: false, status: 403 } }, UNAVAILABLE],
    ['WAV head without a length', wav(16000), 'audio/wav', { head: { ok: true, response: new Response(null) } }, UNAVAILABLE],
    ['WAV size differs', wav(16000), 'audio/wav', { head: sized(99) }, UNREADABLE],
    ['WAV gone at read', wav(16000), 'audio/wav', { get: new Response('', { status: 404 }) }, GONE],
    ['WAV read refused', wav(16000), 'audio/wav', { get: new Response('', { status: 500 }) }, UNAVAILABLE],
    ['WAV short read', wav(16000), 'audio/wav', { get: new Response(wav(0), { status: 206 }) }, UNAVAILABLE],
    ['WAV read failed', wav(16000), 'audio/wav', { get: new Error('x') }, UNAVAILABLE],
    ['WAV garbage', new Uint8Array(5000), 'audio/wav', {}, UNREADABLE],
]) test(name, async () => assert.deepEqual((await measure(bytes, mime, over)).result, expected));
