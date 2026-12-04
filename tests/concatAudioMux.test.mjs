import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { validAudioMux, ffmpegMuxArgs, muxSongAudio } from '../services/concat-render/audioMux.mjs';
import { runnerHandler } from '../services/concat-render/runner.mjs';
import { signEditorRenderBody, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../lib/editorServerRenderSigning.js';

const ids = ['j-a', 'j-song'];
const mux = { source_id: 'j-song', in_seconds: 1.233, len_seconds: 15 };

test('only a well-formed mux naming a real source is accepted', () => {
    assert.equal(validAudioMux(undefined, ids), true, 'absent means an ordinary render');
    assert.equal(validAudioMux(mux, ids), true);
    for (const bad of [null, 'x', [], { ...mux, source_id: 'j-missing' }, { ...mux, source_id: 7 }, { ...mux, in_seconds: -1 },
        { ...mux, in_seconds: Infinity }, { ...mux, in_seconds: 4000 }, { ...mux, len_seconds: 0 }, { ...mux, len_seconds: 601 },
        { ...mux, len_seconds: '15' }, { ...mux, extra: 1 }]) assert.equal(validAudioMux(bad, ids), false, JSON.stringify(bad));
});

test('the command copies the video, drops the render audio and takes only the song segment', () => {
    const args = ffmpegMuxArgs({ video: '/w/output.mp4', audio: '/w/source-1', output: '/w/muxed.mp4', inSeconds: 1.233, lenSeconds: 15 });
    const at = flag => args.indexOf(flag);
    assert.deepEqual(args.slice(at('-map'), at('-map') + 4), ['-map', '0:v:0', '-map', '1:a:0']);
    assert.ok(!args.includes('0:a:0') && !args.includes('0:a'), 'the silent render audio must not be kept');
    assert.equal(args[at('-c:v') + 1], 'copy');
    assert.equal(args[at('-c:a') + 1], 'aac');
    assert.equal(args.at(-1), '/w/muxed.mp4');
    const audioInput = args.indexOf('/w/source-1');
    assert.equal(args[audioInput - 1], '-i');
    assert.deepEqual(args.slice(audioInput - 5, audioInput - 1), ['-ss', '1.233', '-t', '15.000'], 'seek and length are input options of the song');
    assert.ok(args.every(a => typeof a === 'string'), 'an argument array, never a shell string');
});

const fakeSpawn = (code, error) => () => {
    const child = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => { if (error) child.emit('error', new Error('spawn failed')); else child.emit('close', code); });
    return child;
};
test('a failed or missing ffmpeg fails the render, so it refunds instead of shipping silence', async () => {
    const options = { video: 'v', audio: 'a', output: 'o', inSeconds: 0, lenSeconds: 5, signal: new AbortController().signal };
    await muxSongAudio({ ...options, spawnImpl: fakeSpawn(0) });
    await assert.rejects(muxSongAudio({ ...options, spawnImpl: fakeSpawn(1) }), /audio_mux_failed/);
    await assert.rejects(muxSongAudio({ ...options, spawnImpl: fakeSpawn(0, true) }), /audio_mux_failed/);
});

let ffmpegPresent = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ffmpegPresent = false; }
test('real ffmpeg: a silent render gets the song segment, the video is untouched', { skip: !ffmpegPresent && 'ffmpeg is not installed' }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mux-'));
    try {
        const run = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' });
        // What Concat wrote for the join: a picture and a silent audio stream.
        run('-f', 'lavfi', '-i', 'color=c=blue:s=160x284:r=30:d=4', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '4',
            '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(dir, 'output.mp4'));
        // A song that is audible: a 440 Hz tone, longer than the segment.
        run('-f', 'lavfi', '-i', 'sine=frequency=440:duration=10', '-c:a', 'libmp3lame', '-f', 'mp3', join(dir, 'source-1'));
        const volume = async file => {
            const { spawnSync } = await import('node:child_process');
            const out = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
            return Number(/mean_volume: (-?[\d.]+) dB/.exec(out.stderr)?.[1] ?? NaN);
        };
        assert.ok((await volume(join(dir, 'output.mp4'))) < -80, 'the stand-in render is silent, as the live join was');
        await muxSongAudio({ video: join(dir, 'output.mp4'), audio: join(dir, 'source-1'), output: join(dir, 'muxed.mp4'),
            inSeconds: 1, lenSeconds: 3, signal: new AbortController().signal });
        assert.ok((await volume(join(dir, 'muxed.mp4'))) > -40, 'the song is now audible');
        const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'csv=p=0', join(dir, 'muxed.mp4')], { encoding: 'utf8' });
        assert.match(probe, /h264,video/); assert.match(probe, /aac,audio/);
        assert.equal(probe.match(/audio/g).length, 1, 'exactly one audio stream');
        const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, 'muxed.mp4')], { encoding: 'utf8' }));
        assert.ok(duration > 2.8 && duration < 3.3, `duration ${duration}`);
    } finally { await rm(dir, { recursive: true, force: true }); }
});

const secret = 'runner-secret', callback = 'https://app.test/callback';
const jobId = '11111111-1111-4111-8111-111111111111';
async function send(extra) {
    const raw = JSON.stringify({ job_id: jobId, callback_url: callback, calls: [], sources: [{ id: 'j-song', url: 'https://x.test/a', size_bytes: 1 }], ...extra });
    const t = Math.floor(Date.now() / 1000);
    const headers = new Headers({ [TIMESTAMP_HEADER]: String(t), [SIGNATURE_HEADER]: await signEditorRenderBody(secret, '/run', raw, t) });
    let seen;
    const handle = runnerHandler({ env: { EDITOR_RENDER_SIGNING_SECRET: secret, EDITOR_RENDER_CALLBACK_URL: callback },
        execute: async body => { seen = body; } });
    const answer = await handle('/run', new TextEncoder().encode(raw), headers);
    await new Promise(r => setTimeout(r, 10));
    return { answer, seen };
}
test('the runner refuses a malformed mux before any work, and hands a good one to the render', async () => {
    const bad = await send({ audio_mux: { ...mux, source_id: 'j-missing' } });
    assert.equal(bad.answer.status, 400); assert.equal(bad.answer.body.error, 'invalid_render'); assert.equal(bad.seen, undefined);
    const good = await send({ audio_mux: mux });
    assert.equal(good.answer.status, 202); assert.deepEqual(good.seen.audio_mux, mux);
    const plain = await send({});
    assert.equal(plain.answer.status, 202); assert.equal(plain.seen.audio_mux, undefined, 'an ordinary render is unchanged');
});
