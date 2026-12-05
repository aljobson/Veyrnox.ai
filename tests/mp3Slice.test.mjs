import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sliceMp3 } from '../lib/mp3Slice.js';

// MPEG-1 Layer III, 128 kbps, 48 kHz: 384-byte frames of 1152 samples (24 ms).
const FRAME_BYTES = 384, FRAME_SECONDS = 1152 / 48000;
const frame = (marker, header = [0xff, 0xfb, 0x94, 0x00]) => {
    const f = new Uint8Array(FRAME_BYTES);
    f.set(header); f.fill(marker, 4);
    return f;
};
const concat = parts => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
};
const stream = (count, { id3 = 0, xing = false, trailer = 0 } = {}) => concat([
    id3 ? concat([Uint8Array.of(0x49, 0x44, 0x33, 3, 0, 0, 0, 0, Math.floor(id3 / 128), id3 % 128), new Uint8Array(id3).fill(7)]) : new Uint8Array(0),
    xing ? (() => { const f = frame(0); f.set(new TextEncoder().encode('Xing'), 36); return f; })() : new Uint8Array(0),
    ...Array.from({ length: count }, (_, i) => frame(i % 250 + 1)),
    new Uint8Array(trailer).fill(0x54),
]);
const markers = bytes => Array.from({ length: bytes.length / FRAME_BYTES }, (_, i) => bytes[i * FRAME_BYTES + 10]);

test('the slice is whole frames starting at the requested time', () => {
    const out = sliceMp3(stream(200), 1.0, 0.5);
    const first = Math.floor(1.0 / FRAME_SECONDS), count = Math.ceil(0.5 / FRAME_SECONDS);
    assert.equal(out.length, count * FRAME_BYTES);
    assert.deepEqual(markers(out), Array.from({ length: count }, (_, i) => (first + i) % 250 + 1));
});

test('a tag at the start, a Xing frame and a trailing tag never reach the slice', () => {
    const out = sliceMp3(stream(200, { id3: 300, xing: true, trailer: 128 }), 0, 0.5);
    assert.equal(out.length % FRAME_BYTES, 0);
    assert.equal(markers(out)[0], 1, 'the Xing frame is not audio');
    assert.ok(!markers(out).includes(0x54));
});

test('a request past the end, an empty stream and a non-MP3 give nothing instead of a short clip', () => {
    assert.equal(sliceMp3(stream(100), 100, 5), null, 'starts past the end');
    assert.equal(sliceMp3(stream(100), 0, 20), null, 'the song is shorter than the video');
    assert.equal(sliceMp3(new Uint8Array(0), 0, 1), null);
    assert.equal(sliceMp3(new TextEncoder().encode('RIFF....WAVEfmt '), 0, 1), null);
    assert.equal(sliceMp3(stream(100), -1, 1), null);
    assert.equal(sliceMp3(stream(100), 0, 0), null);
});

test('damage partway through the range never becomes a short clip', () => {
    const damaged = concat([stream(100), Uint8Array.of(0, 0, 0, 0), stream(100)]);
    assert.equal(sliceMp3(damaged, 0, 4.0), null, 'the break is at 2.4 s, inside the 4 s request');
    assert.ok(sliceMp3(damaged, 0, 2.3), 'a range that ends before the break is fine');
});

test('a broken frame header stops the slice rather than guessing', () => {
    const broken = concat([stream(50), Uint8Array.of(0, 0, 0, 0), stream(50)]);
    assert.equal(sliceMp3(broken, 2.0, 0.5), null, 'the break is before the requested time');
});

let ffmpegPresent = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpegPresent = false; }
test('real ffmpeg: a cut of a real MP3 decodes, is audible and has the requested length', { skip: !ffmpegPresent && 'ffmpeg is not installed' }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mp3-'));
    try {
        const ff = (...args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { encoding: 'utf8' });
        // Stereo, 48 kHz, variable bitrate with a tone in the second half only, like a real song.
        ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
            '-filter_complex', '[0]atrim=0:6[a];[1]atrim=0:6[b];[a][b]concat=n=2:v=0:a=1', '-c:a', 'libmp3lame', '-q:a', '2', join(dir, 'song.mp3'));
        const song = new Uint8Array(await readFile(join(dir, 'song.mp3')));
        const cut = sliceMp3(song, 7, 3);
        assert.ok(cut && cut.length > 1000);
        await writeFile(join(dir, 'cut.mp3'), cut);
        const out = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(dir, 'cut.mp3'), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
        assert.equal(out.status, 0, out.stderr.slice(-300));
        const mean = Number(/mean_volume: (-?[\d.]+) dB/.exec(out.stderr)?.[1] ?? NaN);
        assert.ok(mean > -40, `audible, got ${mean}`);
        const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, 'cut.mp3')], { encoding: 'utf8' }));
        assert.ok(Math.abs(seconds - 3) < 0.1, `length ${seconds}`);
        const early = sliceMp3(song, 1, 3); // inside the silent half
        await writeFile(join(dir, 'early.mp3'), early);
        const quiet = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', join(dir, 'early.mp3'), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
        assert.ok(Number(/mean_volume: (-?[\d.]+) dB/.exec(quiet.stderr)?.[1]) < -60, 'the start offset really moves the segment');
    } finally { await rm(dir, { recursive: true, force: true }); }
});
