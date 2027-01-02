import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runMusicVideoLipSync, reapStagedLipSyncAudio } from '../lib/musicVideoLipSync.js';
import { cleanReplies, unclearReplies } from './fixtures/crunRouteRefusals.mjs';

const env = {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', FAL_KEY: 'key',
  PUBLIC_HOST: 'https://veyrnox.test', R2_ACCOUNT_ID: 'r2', R2_ACCESS_KEY_ID: 'access',
  R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'bucket',
};
const job = '11111111-1111-4111-8111-111111111111';
const token = '22222222-2222-4222-8222-222222222222';

test('the hidden Music Video finisher submits the stored assembly and its exact embedded song clock', async () => {
  const calls = [];
  const result = await runMusicVideoLipSync(env, {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'music_video_settle_lip_sync') return { ok: true };
      if (name === 'claim_music_video_lip_sync') return { job_id: job, attempt_token: token, endpoint: 'fal-ai/latentsync', r2_key: 'private/join.mp4' };
      if (name === 'record_music_video_lip_sync') return { ok: true };
      throw new Error(name);
    },
    signGet: async () => ({ url: 'https://signed.test/join.mp4' }),
    submit: async (request) => {
      assert.deepEqual(request, { job_id: job, provider_endpoint: 'fal-ai/latentsync', inputs: {
        video_url: 'https://signed.test/join.mp4', audio_url: 'https://signed.test/join.mp4',
      } });
      return { ok: true, providerJobId: 'fal-request' };
    },
  });
  assert.deepEqual(result, { settled: { ok: true }, started: 1, failed: 0 });
  assert.deepEqual(calls.at(-1), ['record_music_video_lip_sync', {
    p_job_id: job, p_attempt_token: token, p_outcome: 'ACCEPTED',
    p_provider_job_id: 'fal-request', p_failure_code: null,
  }]);
});

test('the hidden finisher never calls fal when signing the owned assembly is unavailable', async () => {
  let submitted = false;
  const records = [];
  const result = await runMusicVideoLipSync(env, {
    rpc: async (name, args) => {
      if (name === 'music_video_settle_lip_sync') return { ok: true };
      if (name === 'claim_music_video_lip_sync') return { job_id: job, attempt_token: token, endpoint: 'fal-ai/latentsync', r2_key: 'private/join.mp4' };
      records.push(args); return { ok: true };
    },
    signGet: async () => { throw new Error('r2'); },
    submit: async () => { submitted = true; },
  });
  assert.equal(submitted, false);
  assert.equal(records[0].p_outcome, 'DEFERRED');
  assert.deepEqual(result, { settled: { ok: true }, started: 0, held: true });
});

// An MP3 with 100 frames of 24 ms, each filled with its own index so the cut can be read back.
const mp3 = (() => {
  const frames = Array.from({ length: 100 }, (_, i) => { const f = new Uint8Array(384); f.set([0xff, 0xfb, 0x94, 0x00]); f.fill(i + 1, 4); return f; });
  const out = new Uint8Array(384 * 100);
  frames.forEach((f, i) => out.set(f, i * 384));
  return out;
})();
const song = { r2_key: 'songs/a.mp3', mime_type: 'audio/mpeg', size_bytes: mp3.length, start_ms: 480, seconds: 0.48 };
const dataUriBytes = uri => Uint8Array.from(Buffer.from(uri.slice('data:audio/mpeg;base64,'.length), 'base64'));
function harness(claimSong, extra = {}, withSongKey = !!claimSong) {
  const log = { records: [], submitted: null, signed: [] };
  const deps = {
    rpc: async (name, args) => {
      if (name === 'music_video_settle_lip_sync') return { ok: true };
      if (name === 'claim_music_video_lip_sync') return { job_id: job, attempt_token: token, endpoint: 'fal-ai/latentsync', r2_key: 'private/join.mp4', ...(withSongKey ? { song: claimSong } : {}) };
      log.records.push(args); return { ok: true };
    },
    signGet: async key => { log.signed.push(key); return { url: 'https://signed.test/join.mp4' }; },
    readSong: async () => mp3,
    submit: async request => { log.submitted = request; return { ok: true, providerJobId: 'fal-request' }; },
    ...extra,
  };
  return { log, run: () => runMusicVideoLipSync(env, deps) };
}

test('the finisher sends the exact cut of the song as its audio, never the assembly whose sound was lost', async () => {
  const h = harness(song);
  const result = await h.run();
  assert.deepEqual(result, { settled: { ok: true }, started: 1, failed: 0 });
  assert.equal(h.log.submitted.inputs.video_url, 'https://signed.test/join.mp4');
  const bytes = dataUriBytes(h.log.submitted.inputs.audio_url);
  assert.equal(bytes.length, 20 * 384, '0.48 s is 20 frames');
  assert.equal(bytes[10], 21, 'the cut starts at 480 ms, the 21st frame');
  assert.equal(h.log.records.at(-1).p_outcome, 'ACCEPTED');
});

test('a song read that is temporarily unavailable defers, and fal is never called', async () => {
  const h = harness(song, { readSong: async () => { throw new Error('r2 down'); } });
  assert.deepEqual(await h.run(), { settled: { ok: true }, started: 0, held: true });
  assert.equal(h.log.submitted, null);
  assert.equal(h.log.records[0].p_outcome, 'DEFERRED'); assert.equal(h.log.records[0].p_failure_code, 'song_read_unavailable');
});

test('a song that cannot be cut refunds the finishing line instead of shipping silence', async () => {
  for (const bad of [{ ...song, mime_type: 'audio/wav' }, { ...song, size_bytes: 30 * 1024 * 1024 }, { ...song, seconds: 99 },
    { ...song, start_ms: -1 }, { ...song, r2_key: 5 }]) {
    const h = harness(bad);
    const result = await h.run();
    assert.equal(h.log.submitted, null, JSON.stringify(bad));
    assert.equal(h.log.records[0].p_outcome, 'REJECTED'); assert.equal(h.log.records[0].p_failure_code, 'song_audio_unusable');
    assert.deepEqual(result, { settled: { ok: true }, started: 1, failed: 1 });
  }
});

test('a claim whose song is gone (explicit null) refunds instead of falling back to the silent assembly', async () => {
  const h = harness(null, {}, true);
  const result = await h.run();
  assert.equal(h.log.submitted, null);
  assert.equal(h.log.records[0].p_outcome, 'REJECTED'); assert.equal(h.log.records[0].p_failure_code, 'song_audio_unusable');
  assert.deepEqual(result, { settled: { ok: true }, started: 1, failed: 1 });
});

test('a claim from before 0662 (no song key at all) keeps the previous inputs', async () => {
  const h = harness(null);
  await h.run();
  assert.equal(h.log.submitted.inputs.audio_url, 'https://signed.test/join.mp4');
});

// A 1-second mono 16-bit WAV at 8 kHz whose samples carry their own index.
const wav = (() => {
  const pcm = new Uint8Array(16000);
  for (let i = 0; i < 8000; i++) { pcm[i * 2] = i & 255; pcm[i * 2 + 1] = i >> 8; }
  const head = new Uint8Array(44), v = new DataView(head.buffer);
  head.set([0x52, 0x49, 0x46, 0x46]); v.setUint32(4, 36 + pcm.length, true); head.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8);
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); head.set([0x64, 0x61, 0x74, 0x61], 36); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(head); out.set(pcm, 44); return out;
})();

test('a WAV song, which the purchase flow admits, is cut and sent as a WAV', async () => {
  const h = harness({ ...song, mime_type: 'audio/wav', size_bytes: wav.length, start_ms: 500, seconds: 0.25 }, { readSong: async () => wav });
  assert.deepEqual(await h.run(), { settled: { ok: true }, started: 1, failed: 0 });
  const uri = h.log.submitted.inputs.audio_url;
  assert.ok(uri.startsWith('data:audio/wav;base64,'));
  const bytes = Uint8Array.from(Buffer.from(uri.split(',')[1], 'base64'));
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'RIFF');
  assert.equal(bytes.length, 44 + 2 * 2000, '0.25 s at 8 kHz mono 16-bit');
  assert.equal(bytes[44] | (bytes[45] << 8), 4000 & 0xffff, 'starts at 0.5 s');
});

test('a song larger than the old 24 MiB cap but within the purchase limit is read', async () => {
  const h = harness({ ...song, size_bytes: 25 * 1024 * 1024 });
  await h.run();
  assert.equal(h.log.records.at(-1).p_outcome, 'ACCEPTED');
});

test('the default song read is bounded by a signal; a missing object refunds, any other failure retries', async () => {
  const seen = [];
  const reader = (answer) => harness(song, { readSong: undefined, getObject: async (key, cfg, options) => { seen.push(options); return answer; } });
  const gone = reader({ ok: false, error: 'R2 GET 404' });
  await gone.run();
  assert.ok(seen[0].signal instanceof AbortSignal, 'the GET itself carries the timeout');
  assert.equal(gone.log.records[0].p_outcome, 'REJECTED'); assert.equal(gone.log.submitted, null);
  for (const error of ['R2 GET 503', 'R2 GET transport: TimeoutError']) {
    const down = reader({ ok: false, error });
    await down.run();
    assert.equal(down.log.records[0].p_outcome, 'DEFERRED', error); assert.equal(down.log.submitted, null);
  }
});

test('the database prepays a private final job and exposes only that finished asset', () => {
  const sql = readFileSync(new URL('../packages/db/schema/supabase/0658_music_video_hidden_lip_sync.sql', import.meta.url), 'utf8');
  assert.match(sql, /joining:=private\.editor_render_credits\([\s\S]+\)\+finish/);
  assert.match(sql, /key\|\|'-finish'[\s\S]+?'latentsync'/);
  assert.match(sql, /ledger_debit_for_admission[\s\S]+?'music-video-finish'[\s\S]+?true\)/);
  assert.match(sql, /'join',jsonb_build_object\('job_id',finished\.id/);
  assert.match(sql, /join_job_id=NEW\.id OR lip_sync_job_id=NEW\.id/);
  assert.match(sql, /WHERE r\.join_job_id=b\.id AND r\.lip_sync_job_id IS NOT NULL/);
  assert.match(sql, /refund:music_video_finish_failed/);
  assert.match(sql, /state='STARTED' AND d\.started_at<statement_timestamp\(\)-interval '2 minutes'/);
  assert.match(sql, /state='UNKNOWN' AND d\.updated_at<statement_timestamp\(\)-interval '30 minutes'/);
  assert.match(sql, /refund:provider_outcome_unknown/);
  assert.match(sql, /'music_video',private\.music_video_job_group\(o\.job_id\) IS NOT NULL/);
  assert.doesNotMatch(sql, /GRANT .*music_video_lip_sync_dispatch.*authenticated/);
});

test('web and mobile Music Video screens contain no lip-sync control or explanation', () => {
  const files = [
    '../app/veyrnox/_components/music/video/VideoNew.jsx',
    '../app/veyrnox/_components/music/video/VideoDetail.jsx',
    '../apps/mobile/src/components/music/video/VideoForm.tsx',
    '../apps/mobile/src/components/music/video/VideoDetailBody.tsx',
    '../apps/mobile/src/components/LibraryItem.tsx',
    '../apps/mobile/src/app/(app)/job/[id].tsx',
    '../app/veyrnox/app/audio/page.js',
  ].map(path => readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const source of files) assert.doesNotMatch(source, /lip[ -]?sync|latentsync/i);
});

// Crun first (ADR-0381 amendment): Vidu Lip Sync was judged better on the same shot and costs us less than latentsync.
const crunEnv = { ...env, CRUN_ENABLED: 'true', CRUN_API_KEY: 'crun-key' };
const NO_SONG_KEY = Symbol('no song key');
function crunHarness(extra = {}, claimSong = song) {
  const log = { records: [], fal: null, crun: null, staged: null, signed: [] };
  const deps = {
    rpc: async (name, args) => {
      if (name === 'music_video_settle_lip_sync') return { ok: true };
      if (name === 'claim_music_video_lip_sync') return { job_id: job, attempt_token: token, endpoint: 'fal-ai/latentsync', r2_key: 'private/join.mp4', ...(claimSong === NO_SONG_KEY ? {} : { song: claimSong }) };
      log.records.push(args); return { ok: true };
    },
    signGet: async key => { log.signed.push(key); return { url: `https://signed.test/${key.split('/').pop()}` }; },
    readSong: async () => mp3,
    stageAudio: async (key, bytes, mime) => { log.staged = { key, bytes, mime }; return { ok: true }; },
    submit: async request => { log.fal = request; return { ok: true, providerJobId: 'fal-request' }; },
    submitCrun: async (request, cfg) => { log.crun = { request, cfg }; return { ok: true, providerJobId: 'crun-task' }; },
    ...extra,
  };
  return { log, run: (e = crunEnv) => runMusicVideoLipSync(e, deps) };
}

test('with Crun configured the finisher stages the exact song cut and submits Vidu Lip Sync, not fal', async () => {
  const h = crunHarness();
  assert.deepEqual(await h.run(), { settled: { ok: true }, started: 1, failed: 0 });
  assert.equal(h.log.fal, null);
  assert.equal(h.log.staged.key, `music-video/lip-sync-audio/${job}.mp3`);
  assert.equal(h.log.staged.mime, 'audio/mpeg');
  assert.equal(h.log.staged.bytes.length, 20 * 384, '0.48 s is 20 frames');
  assert.deepEqual(h.log.crun.request, { job_id: job, provider_endpoint: 'crun:vidu/lip-sync', inputs: {
    video_url: 'https://signed.test/join.mp4', audio_url: `https://signed.test/${job}.mp3`,
  } });
  assert.equal(h.log.crun.cfg.apiKey, 'crun-key');
  assert.deepEqual(h.log.records.at(-1), { p_job_id: job, p_attempt_token: token, p_outcome: 'ACCEPTED',
    p_provider_job_id: 'crun-task', p_failure_code: null, p_supplier: 'crun' });
});

test('a definite Crun refusal falls back to fal with the same cut, and records fal', async () => {
  const h = crunHarness({ submitCrun: async () => ({ ok: false, outcome: 'rejected', error: 'crun 422/422' }) });
  assert.deepEqual(await h.run(), { settled: { ok: true }, started: 1, failed: 0 });
  assert.equal(h.log.fal.provider_endpoint, 'fal-ai/latentsync');
  assert.ok(h.log.fal.inputs.audio_url.startsWith('data:audio/mpeg;base64,'));
  assert.equal(Object.hasOwn(h.log.records.at(-1), 'p_supplier'), false);
  assert.equal(h.log.records.at(-1).p_provider_job_id, 'fal-request');
});

test('an unknown Crun outcome is never retried on fal, which could pay twice', async () => {
  const h = crunHarness({ submitCrun: async () => ({ ok: false, outcome: 'unknown', error: 'transport' }) });
  assert.deepEqual(await h.run(), { settled: { ok: true }, started: 1, failed: 1 });
  assert.equal(h.log.fal, null);
  assert.equal(h.log.records.at(-1).p_outcome, 'UNKNOWN');
});

test('a Crun submit that throws is unknown, not a fal retry', async () => {
  const h = crunHarness({ submitCrun: async () => { throw new Error('boom'); } });
  await h.run();
  assert.equal(h.log.fal, null);
  assert.equal(h.log.records.at(-1).p_outcome, 'UNKNOWN');
});

test('if the cut cannot be staged for Crun, fal gets it inline and nothing was spent on Crun', async () => {
  const h = crunHarness({ stageAudio: async () => ({ ok: false }) });
  await h.run();
  assert.equal(h.log.crun, null);
  assert.ok(h.log.fal.inputs.audio_url.startsWith('data:audio/mpeg;base64,'));
});

test('Crun off, or without a key, keeps fal exactly as before', async () => {
  for (const e of [env, { ...env, CRUN_ENABLED: 'false', CRUN_API_KEY: 'k' }, { ...env, CRUN_ENABLED: 'true' }]) {
    const h = crunHarness();
    await h.run(e);
    assert.equal(h.log.crun, null);
    assert.equal(h.log.staged, null);
    assert.equal(h.log.fal.provider_endpoint, 'fal-ai/latentsync');
  }
});

test('an older claim with no song has no cut to stage, so it stays on fal', async () => {
  const h = crunHarness({}, NO_SONG_KEY);
  await h.run();
  assert.equal(h.log.crun, null);
  assert.equal(h.log.fal.inputs.audio_url, 'https://signed.test/join.mp4');
});

test('a WAV cut is staged as a WAV for Crun', async () => {
  const h = crunHarness({ readSong: async () => wav }, { ...song, mime_type: 'audio/wav', size_bytes: wav.length, start_ms: 500, seconds: 0.25 });
  await h.run();
  assert.equal(h.log.staged.key, `music-video/lip-sync-audio/${job}.wav`);
  assert.equal(h.log.staged.mime, 'audio/wav');
  assert.equal(String.fromCharCode(...h.log.staged.bytes.subarray(0, 4)), 'RIFF');
});

test('a staging or signing error means nothing was submitted, so fal still finishes the video', async () => {
  for (const extra of [{ stageAudio: async () => { throw new Error('r2'); } }, { signGet: async key => { if (key.includes('lip-sync-audio')) throw new Error('sign'); return { url: 'https://signed.test/join.mp4' }; } }]) {
    const h = crunHarness(extra);
    await h.run();
    assert.equal(h.log.crun, null);
    assert.equal(h.log.fal.provider_endpoint, 'fal-ai/latentsync');
    assert.equal(h.log.records.at(-1).p_outcome, 'ACCEPTED');
  }
});

test('when Crun refuses and fal takes over, the staged cut is deleted; when Crun accepts it is kept for Crun to fetch', async () => {
  const deleted = [];
  const refused = crunHarness({ submitCrun: async () => ({ ok: false, outcome: 'rejected' }), deleteStaged: async key => { deleted.push(key); } });
  await refused.run();
  assert.deepEqual(deleted, [`music-video/lip-sync-audio/${job}.mp3`]);
  const kept = crunHarness({ deleteStaged: async key => { deleted.push(key); } });
  await kept.run();
  assert.equal(deleted.length, 1);
});

// The real adapter answers here: only the network is replaced, so the class it gives a reply is part of the test.
async function realCrunRun(t, status, body) {
  const deleted = [];
  let crunCalls = 0, falCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.match(String(url), /\/api\/v1\/client\/job\/CreateTask$/);
    crunCalls += 1;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  });
  const h = crunHarness({ submitCrun: undefined, deleteStaged: async key => { deleted.push(key); },
    submit: async () => { falCalls += 1; return { ok: true, providerJobId: 'fal-request' }; } });
  const result = await h.run();
  return { result, records: h.log.records, deleted: deleted.length, crunCalls, falCalls };
}

test('a Crun 505 refunds the finishing line once and never moves to fal', async (t) => {
  for (const [status, body] of [505, 200].flatMap(status => cleanReplies(505).map(body => [status, body]))) {
    const out = await realCrunRun(t, status, body);
    assert.deepEqual([out.crunCalls, out.falCalls, out.deleted], [1, 0, 1], JSON.stringify([status, body]));
    assert.deepEqual(out.records, [{ p_job_id: job, p_attempt_token: token, p_outcome: 'REJECTED',
      p_provider_job_id: null, p_failure_code: 'provider_route_unavailable', p_supplier: 'crun' }]);
    assert.deepEqual(out.result, { settled: { ok: true }, started: 1, failed: 1 });
  }
});

test('an unclear 455 or 505 is held: one Crun call, no refund, no fal', async (t) => {
  const unclear = [455, 505].flatMap(code => [code, 200].flatMap(status => unclearReplies(code).map(body => [status, body])));
  for (const [status, body] of [...unclear, [505, '<html>505</html>'], [505, { code: 200 }], [455, '<html>455</html>'], [455, { code: 200 }],
    [422, { code: 505, data: [{ id: 'task-a' }] }]]) {
    const out = await realCrunRun(t, status, body);
    assert.deepEqual([out.crunCalls, out.falCalls, out.deleted], [1, 0, 0], JSON.stringify([status, body]));
    assert.deepEqual(out.records.map(r => r.p_outcome), ['UNKNOWN']);
  }
});

test('a Crun 455 (maintenance) or 422 (input) still falls back to fal', async (t) => {
  for (const [status, body] of [[422, { code: 422, message: 'vendor text' }], ...cleanReplies(455).flatMap(body => [[455, body], [200, body]])]) {
    const out = await realCrunRun(t, status, body);
    assert.deepEqual([out.crunCalls, out.falCalls, out.deleted], [1, 1, 1], JSON.stringify([status, body]));
    assert.deepEqual(out.records.map(r => [r.p_outcome, r.p_provider_job_id]), [['ACCEPTED', 'fal-request']]);
  }
});

const NOW = Date.UTC(2026, 11, 5, 12, 2);
const HOUR = 3600 * 1000;
const staged = (id, ageMs, ext = 'mp3') => ({ key: `music-video/lip-sync-audio/${id}.${ext}`, lastModified: new Date(NOW - ageMs), size: 150000 });
const OLD = '33333333-3333-4333-8333-333333333333';
const YOUNG = '44444444-4444-4444-8444-444444444444';

test('the reaper deletes staged cuts older than a day, never a younger one or a foreign key', async () => {
  const removed = [];
  const out = await reapStagedLipSyncAudio(env, {
    now: () => NOW,
    list: async () => ({ ok: true, nextToken: null, objects: [
      staged(OLD, 25 * HOUR), staged(YOUNG, 23 * HOUR), staged(OLD.replace('3', '5'), 48 * HOUR, 'wav'),
      { key: 'music-video/lip-sync-audio/notes.txt', lastModified: new Date(0), size: 1 },
      { key: 'music-video/lip-sync-audio/../uploads/x.mp3', lastModified: new Date(0), size: 1 },
    ] }),
    remove: async key => { removed.push(key); return { ok: true }; },
  });
  assert.deepEqual(out, { deleted: 2, failed: 0 });
  assert.deepEqual(removed.sort(), [`music-video/lip-sync-audio/${OLD}.mp3`, `music-video/lip-sync-audio/${OLD.replace('3', '5')}.wav`].sort());
});

test('the reaper follows pages, counts a failed delete, and is a no-op when run again', async () => {
  const pages = [{ ok: true, nextToken: 't2', objects: [staged(OLD, 30 * HOUR)] }, { ok: true, nextToken: null, objects: [staged(YOUNG, 30 * HOUR)] }];
  const seen = [];
  const out = await reapStagedLipSyncAudio(env, {
    now: () => NOW,
    list: async token => { seen.push(token); return pages[seen.length - 1]; },
    remove: async key => key.includes(YOUNG) ? { ok: false } : { ok: true },
  });
  assert.deepEqual(seen, [undefined, 't2']);
  assert.deepEqual(out, { deleted: 1, failed: 1 });
  assert.deepEqual(await reapStagedLipSyncAudio(env, { now: () => NOW, list: async () => ({ ok: true, nextToken: null, objects: [] }), remove: async () => { throw new Error('none'); } }), { deleted: 0, failed: 0 });
});

test('the reaper lists only in the first five minutes of the hour and only when R2 is configured', async () => {
  const never = async () => { throw new Error('should not list'); };
  assert.deepEqual(await reapStagedLipSyncAudio(env, { now: () => NOW + 10 * 60000, list: never }), { skipped: 'not_due' });
  assert.deepEqual(await reapStagedLipSyncAudio({}, { now: () => NOW, list: never }), { skipped: 'not_configured' });
  assert.deepEqual(await reapStagedLipSyncAudio(env, { now: () => NOW, list: async () => ({ ok: false }) }), { deleted: 0, failed: 0, error: 'list_failed' });
});
