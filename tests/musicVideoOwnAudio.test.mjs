import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getMusicVideoSong, postMusicVideoQuote, postMusicVideoRedoQuote } from '../lib/musicVideoApi.js';
import { ownAudioOpen } from '../lib/musicBackend.js';
import { parseMusicVideoQuote } from '../lib/musicVideoInput.js';
import { videoRequest } from '../app/veyrnox/_lib/music/video/promptRules.mjs';
import { encodeAudioBufferAsWav } from '../app/veyrnox/_lib/performanceStudio.js';
import {
  OWN_AUDIO_MAX_BYTES, cutAudio, ownAudioDurationProblem, ownAudioErrorKey, ownAudioFileProblem, ownAudioPath, ownAudioTitle, ownAudioWavName,
} from '../app/veyrnox/_lib/music/video/ownAudio.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const A = '11111111-1111-4111-8111-111111111111', S = '44444444-4444-4444-8444-444444444444', Q = '22222222-2222-4222-8222-222222222222';
const base = 'https://veyrnox.test/api/v1/music/videos';
const env = (own, runtime = MUSIC_ON) => ({ ...runtime, APP_RUNTIME_FLAGS: JSON.stringify({ musicVideo: true, ...(own ? { musicVideoOwnAudio: true } : {}) }), OPENAI_API_KEY: 'k' });
const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
const MUSIC_ON = Object.fromEntries([...wrangler.matchAll(/^\s*"(MUSIC[A-Z_]*)":\s*("(?:[^"\\]|\\.)*")/gm)].map(([, key, value]) => [key, JSON.parse(value)]));
const quoteBody = { source_id: S, start_ms: 0, length_seconds: 15, aspect: '9:16', look: 'look', shots: ['one', 'two'] };

async function call(fn, { own = true, path, body, answers = {}, sign } = {}) {
  const steps = [];
  const response = await fn(new Request(`${base}${path}`, {
    method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': A }, ...(body ? { body: JSON.stringify(body) } : {}),
  }), {
    env: env(own), dbcfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' },
    r2cfg: { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' },
    call: async (name, args) => {
      steps.push([name, args]);
      return answers[name] ?? { check_generation_rate_limit: { allowed: true }, music_video_owned_source: { ok: true, r2_key: 'music/private', mime_type: 'audio/wav', size_bytes: 9 },
        music_video_quote: { ok: true, quote_id: Q, shots: 2, shot_credits: 5, join_credits: 10, total_credits: 20, lines: [], balance: 50, affordable: true, expires_at: 'x' } }[name] ?? { ok: true, allowed: true };
    },
    measure: async () => ({ ok: true, durationMs: 30000 }), screen: async () => ({ ok: true }),
    sign: sign ?? (async (key, seconds) => { steps.push(['sign', key, seconds]); return { url: 'https://r2.test/signed' }; }),
  });
  return { status: response.status, body: await response.json(), steps, names: steps.map(([name]) => name) };
}

test('uploaded audio is off unless its own switch and the upload route are both on', () => {
  assert.equal(ownAudioOpen(env(true)), true);
  assert.equal(ownAudioOpen(env(false)), false);
  assert.equal(ownAudioOpen(env(true, {})), false);
  // Ships off in both environments (ADR-0397).
  assert.doesNotMatch(wrangler, /musicVideoOwnAudio\\?":\s*true/);
});

test('while the switch is off nothing is read, signed or quoted for an uploaded source', async () => {
  for (const run of [call(getMusicVideoSong, { own: false, path: `/song?source_id=${S}` }), call(getMusicVideoSong, { own: false, path: '/song?source_id=' }),
    call(postMusicVideoQuote, { own: false, path: '/quote', body: quoteBody })]) {
    const { status, body, steps } = await run;
    assert.deepEqual([status, body, steps], [400, { error: 'feature_unavailable' }, []]);
  }
  const redo = await call(postMusicVideoRedoQuote, { own: false, path: '/redo-quote', body: { request_id: Q, ordinals: [1], prompts: {} },
    answers: { music_video_redo_text: { ok: true, own_audio: true, look: 'x', shots: ['a'] } } });
  assert.deepEqual([redo.status, redo.body], [400, { error: 'feature_unavailable' }]);
  assert.equal(redo.names.includes('music_video_redo_quote'), false);
});

test('an app can ask whether uploads are open without a database call', async () => {
  const { status, body, steps } = await call(getMusicVideoSong, { path: '/song?source_id=' });
  assert.deepEqual([status, body, steps], [400, { error: 'source_id_required' }, []]);
});

test('the owner gets the length and a five minute link, never the storage key', async () => {
  const { status, body, steps } = await call(getMusicVideoSong, { path: `/song?source_id=${S}` });
  assert.equal(status, 200);
  assert.deepEqual(body, { duration_ms: 30000, lyrics: null, url: 'https://r2.test/signed' });
  assert.deepEqual(steps.find(([name]) => name === 'music_video_owned_source')[1], { p_auth_id: A, p_source_id: S });
  assert.deepEqual(steps.at(-1), ['sign', 'music/private', 300]);
});

test('a quote names the uploaded source and reads it as the caller', async () => {
  const { status, steps, names } = await call(postMusicVideoQuote, { path: '/quote', body: quoteBody });
  assert.equal(status, 200);
  assert.equal(names.includes('music_video_song_source'), false);
  assert.equal(steps.find(([name]) => name === 'music_video_quote')[1].p_version_id, S);
  const refused = await call(postMusicVideoQuote, { path: '/quote', body: quoteBody, answers: { music_video_owned_source: { ok: false, code: 'SONG_NOT_ELIGIBLE' } } });
  assert.equal(refused.names.includes('music_video_quote'), false);
  assert.equal(refused.body.error, 'song_not_eligible');
});

test('a request names exactly one kind of audio, and the form builds one the route accepts', () => {
  const { source_id: _source, ...rest } = quoteBody;
  assert.equal(parseMusicVideoQuote(rest).ok, false);
  assert.equal(parseMusicVideoQuote({ ...quoteBody, version_id: A }).ok, false);
  const form = { versionId: S, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' }, mvMode: 'story', style: 'neon', shots: ['one', 'two'] };
  assert.deepEqual([parseMusicVideoQuote(videoRequest({ ...form, own: true })).ownAudio, 'version_id' in videoRequest({ ...form, own: true })], [true, false]);
  assert.equal('source_id' in videoRequest(form), false);
});

test('the player signs an uploaded source through the gateway', () => {
  const source = readFileSync(new URL('../app/veyrnox/_lib/useMusicAudioSrc.jsx', import.meta.url), 'utf8');
  const [, body, flags] = source.match(/PRIVATE_ASSET = \/(.+)\/(i);/);
  const pathOf = (url) => new RegExp(body, flags).exec(url)?.[1] ?? null;
  assert.equal(pathOf(ownAudioPath(S)), `/music/videos/song?source_id=${S}`);
  assert.equal(pathOf(`${ownAudioPath(S)}&x=1`), null);
});

test('files are refused by kind, size and length before anything is uploaded', () => {
  for (const name of ['a.mp3', 'a.M4A', 'a.mp4a', 'a.aac', 'a.wav', 'a.flac', 'a.ogg']) assert.equal(ownAudioFileProblem({ name, type: '', size: 9 }), null, name);
  assert.equal(ownAudioFileProblem({ name: 'x', type: 'audio/mp4', size: 9 }), null);
  assert.equal(ownAudioFileProblem({ name: 'a.pdf', type: 'application/pdf', size: 9 }), 'unreadable');
  assert.equal(ownAudioFileProblem({ name: 'a.mp3', size: 0 }), 'unreadable');
  assert.equal(ownAudioFileProblem({ name: 'a.mp3', size: OWN_AUDIO_MAX_BYTES + 1 }), 'tooLarge');
  assert.deepEqual([4.9, 5, 900, 901].map(ownAudioDurationProblem), ['tooShort', null, null, 'tooLarge']);
});

test('only the chosen part is kept, as a WAV of exactly that length under the upload limit', () => {
  const rate = 44100, length = 60 * rate;
  const channels = [0, 1, 2].map((c) => Float32Array.from({ length }, (_, i) => (Math.floor(i / rate) + c) / 100));
  const cut = cutAudio({ numberOfChannels: 3, length, sampleRate: rate, getChannelData: (c) => channels[c] }, 20_000, 30);
  assert.deepEqual([cut.numberOfChannels, cut.length], [2, 30 * rate]);
  assert.equal(cut.getChannelData(0)[0], channels[0][20 * rate]);
  assert.equal(cut.getChannelData(1).at(-1), channels[1][50 * rate - 1]);
  const wav = encodeAudioBufferAsWav(cut);
  assert.equal(wav.byteLength, 44 + 30 * rate * 4);
  assert.ok(wav.byteLength < 20 * 1024 * 1024);
  assert.throws(() => cutAudio({ numberOfChannels: 1, length: rate, sampleRate: rate, getChannelData: () => channels[0] }, 0, 5), RangeError);
});

test('names stay within the upload rule and every message exists in every language', async () => {
  assert.equal(ownAudioTitle('My song.m4a'), 'My song');
  assert.equal(ownAudioTitle('.mp3'), 'audio');
  assert.ok(ownAudioWavName(`${'x'.repeat(400)}.mp3`).length <= 180);
  const keys = ['upload_budget_exceeded', 'source_in_use', 'sources_not_open', 'feature_unavailable', undefined].map(ownAudioErrorKey);
  for (const code of ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const messages = await appMessagesFor(code);
    for (const key of [...keys, 'app.music.video.own.attach', 'app.music.video.own.err.unreadable', 'app.music.video.own.err.tooLarge']) assert.ok(messages[key], `${code} ${key}`);
  }
});
