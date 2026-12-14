import test from 'node:test';
import assert from 'node:assert/strict';
import { sweepCrunSunoMusic } from '../lib/crunSunoSweep.js';
import { musicRuntimeFlag } from '../lib/musicRuntime.js';
import { copyUrlToR2 } from '../packages/adapters/r2Copy.js';
import { GET } from '../app/api/v1/music/songs/[id]/takes/second/route.js';
import { GET as songGET } from '../app/api/v1/music/songs/[id]/route.js';

const id = '11111111-1111-4111-8111-111111111111';
const cfg = { supabaseUrl: 'https://db.invalid', serviceRoleKey: 'test' };
const r2cfg = { accountId: 'test', accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' };
const mp3 = new Uint8Array(417); mp3.set([255, 251, 144, 0]);
const on = { MUSIC_SECOND_TAKE_ENABLED: 'true' };
const row = { job_id: id, provider_job_id: 'task-2', audio_url: 'https://audiostream.kie.ai/stream/2.mp3' };
const base = { cfg, r2cfg, apiKey: 'test', listJobs: async () => [], select: async () => [], env: on, copySecondTakes: true,
  secondTakeDeadline: Number.MAX_SAFE_INTEGER };
const empty = { checked: 0, applied: 0, pending: 0, errors: 0 };

test('second take is absent by default and supports the runtime and legacy switches', () => {
  assert.equal(musicRuntimeFlag('secondTake', {}), false);
  assert.equal(musicRuntimeFlag('secondTake', on), true);
  assert.equal(musicRuntimeFlag('secondTake', { MUSIC_RUNTIME_FLAGS: '{"secondTake":true}' }), true);
  assert.equal(musicRuntimeFlag('secondTake', { ...on, MUSIC_SECOND_TAKE_ENABLED: 'false' }), false);
});

test('off, check-on-read, no deadline and exhausted sweep budget never claim or copy', async () => {
  for (const args of [{ env: {} }, { onlyJobId: id }, { copySecondTakes: false }, { secondTakeDeadline: 0 }, { secondTakeDeadline: undefined }]) {
    assert.deepEqual(await sweepCrunSunoMusic({ ...base, ...args,
      rpc: async () => assert.fail('unexpected RPC'), copy: async () => assert.fail('unexpected copy') }), empty);
  }
});

test('copy reserves first, records only successful audio, and leaves settlement counters alone', async () => {
  const calls = [];
  const result = await sweepCrunSunoMusic({ ...base,
    rpc: async (name, args) => { calls.push([name, args]);
      if (name !== 'list_pending_music_second_takes') return { ok: true };
      return calls.filter(c => c[0] === name).length === 1 ? [row] : []; },
    copy: async (url, key, config, options) => {
      calls.push(['copy', key]); assert.equal(url, row.audio_url); assert.equal(config, r2cfg);
      assert.equal(options.provider, 'crunAudio'); assert.equal(options.expectAudio, true);
      assert.equal(options.maxBytes, 40 * 1024 * 1024); assert.ok(options.timeoutMs <= 30000);
      assert.equal(options.totalDeadline, true);
      return { ok: true, r2Key: key, mimeType: 'audio/mpeg', size: 12, sha256: 'a'.repeat(64) };
    },
  });
  assert.deepEqual(result, empty);
  assert.deepEqual(calls.map(c => c[0]), ['list_pending_music_second_takes', 'reserve_music_second_take', 'copy', 'record_music_second_take',
    'list_pending_music_second_takes']);
  assert.match(calls[2][1], /^crun\/task-2\/[a-f0-9]{16}-take2\.audio$/);
  assert.equal(calls[1][1].p_r2_key, calls[3][1].p_r2_key);
});

test('RPC/copy failures never change settlement and only log fixed codes and job ids', async () => {
  const original = console.error; const logs = []; console.error = (...v) => logs.push(v.join(' '));
  try {
    for (const failure of ['list', 'reserve', 'host', 'size', 'audio', 'record', 'refused']) {
      let copied = false;
      assert.deepEqual(await sweepCrunSunoMusic({ ...base,
        rpc: async name => {
          if (name === 'list_pending_music_second_takes') { if (failure === 'list') throw Error('SECRET_URL'); return [row]; }
          if (name === 'reserve_music_second_take') return { ok: failure !== 'reserve' };
          assert.equal(copied, true);
          if (failure === 'record') throw Error('SECRET_URL');
          return { ok: failure !== 'refused' };
        },
        copy: async (_, key) => { copied = true; return ['host', 'size', 'audio'].includes(failure)
          ? { ok: false, error: 'SECRET_URL' } : { ok: true, r2Key: key, mimeType: 'audio/mpeg', size: 12, sha256: 'a'.repeat(64) }; },
      }), empty);
      if (['list', 'reserve'].includes(failure)) assert.equal(copied, false);
    }
    assert.doesNotMatch(logs.join(' '), /SECRET_URL/);
  } finally { console.error = original; }
});

test('crunAudio refuses unverified hosts, oversize and non-audio before PUT', async () => {
  const previous = fetch; let puts = 0;
  try {
    for (const [url, body, headers, expected] of [
      ['https://evil.invalid/token', 'ID3abcdef', {}, 'source host not allowed'],
      [row.audio_url, 'ID3abcdef', { 'content-length': '41943041' }, 'source too large'],
      [row.audio_url, '<html>secret</html>', {}, 'source not audio'],
      [row.audio_url, 'ID3abcdef', {}, 'source too large'],
    ]) {
      globalThis.fetch = async (_, init) => { if (init.method === 'PUT') puts++; return new Response(body, { headers }); };
      const result = await copyUrlToR2(url, 'key', r2cfg, { provider: 'crunAudio', expectAudio: true, maxBytes: expected === 'source too large' && !headers['content-length'] ? 2 : 41943040 });
      assert.equal(result.error, expected);
    }
    assert.equal(puts, 0);
  } finally { globalThis.fetch = previous; }
});

test('crunAudio fetch/body/PUT errors cannot log response text, URLs, tokens or exception names', async () => {
  const previous = fetch, log = console.error; const logs = [];
  console.error = (...v) => logs.push(v.join(' '));
  const secret = 'https://secret.invalid/?token=SECRET_PAYLOAD';
  try {
    for (const stage of ['fetch', 'body', 'put', 'put-body']) {
      globalThis.fetch = async (_, init) => {
        const error = Object.assign(new Error(secret), { name: secret });
        if (stage === 'fetch') throw error;
        if (init.method === 'PUT') {
          if (stage === 'put') throw error;
          return new Response(secret, { status: 500 });
        }
        return stage === 'body' ? new Response(new ReadableStream({ start(c) { c.error(error); } })) : new Response(mp3);
      };
      const result = await copyUrlToR2(row.audio_url, 'key', r2cfg, { provider: 'crunAudio', expectAudio: true });
      assert.equal(result.ok, false); assert.doesNotMatch(JSON.stringify(result), /SECRET_PAYLOAD|secret.invalid/);
    }
    assert.doesNotMatch(logs.join(' '), /SECRET_PAYLOAD|secret.invalid/);
  } finally { globalThis.fetch = previous; console.error = log; }
});

test('copy timeout aborts a hanging source body and a hanging PUT', async () => {
  const previous = fetch;
  try {
    for (const stage of ['body', 'put']) {
      let putSignal;
      globalThis.fetch = async (_, init) => {
        if (init.method === 'PUT') { putSignal = init.signal; return new Response(new ReadableStream()); }
        return stage === 'body' ? new Response(new ReadableStream()) : new Response(mp3);
      };
      const start = Date.now();
      const result = await copyUrlToR2(row.audio_url, 'key', r2cfg, { provider: 'crunAudio', expectAudio: true, timeoutMs: 20, totalDeadline: true });
      assert.equal(result.ok, false); assert.ok(Date.now() - start < 1000);
      if (stage === 'put') assert.equal(putSignal.aborted, true);
    }
  } finally { globalThis.fetch = previous; }
});

test('a first-take copy leaves the PUT its own timeout, past the source deadline', async () => {
  const previous = fetch;
  try {
    let putSignal;
    // Source takes most of the 60ms source deadline; the PUT then finishes well after it.
    globalThis.fetch = async (_, init) => {
      await new Promise(resolve => setTimeout(resolve, init.method === 'PUT' ? 80 : 30));
      if (init.method !== 'PUT') return new Response(mp3);
      putSignal = init.signal; init.signal.throwIfAborted();
      return new Response(null);
    };
    const result = await copyUrlToR2(row.audio_url, 'key', r2cfg, { provider: 'crunAudio', expectAudio: true, timeoutMs: 60 });
    assert.equal(result.ok, true); assert.equal(putSignal.aborted, false);
    const bounded = await copyUrlToR2(row.audio_url, 'key', r2cfg, { provider: 'crunAudio', expectAudio: true, timeoutMs: 60, totalDeadline: true });
    assert.equal(bounded.ok, false, 'the same timings fail under the second take\'s total deadline');
  } finally { globalThis.fetch = previous; }
});

test('first-take settlement never asks for the total copy deadline', async () => {
  let options;
  const job = { id, user_id: id, provider_job_id: 'task-1', state: 'SUBMITTED', updated_at: '2026-11-29T00:00:00Z', created_at: '2026-11-29T00:00:00Z' };
  await sweepCrunSunoMusic({ ...base, env: {}, now: new Date('2026-11-30T00:00:00Z'),
    listJobs: async () => [job], select: async () => [{ job_id: id, state: 'ACCEPTED', provider_job_id: 'task-1' }], pace: async () => true,
    read: async () => ({ ok: true, state: 'success', outputUrl: row.audio_url, tracks: [] }),
    rpc: async () => ({ ok: true }),
    copy: async (_, key, __, given) => { options = given; return { ok: true, r2Key: key, mimeType: 'audio/mpeg', size: 12, sha256: 'a'.repeat(64) }; },
  });
  assert.deepEqual(options, { provider: 'crunAudio', expectAudio: true, maxBytes: 40 * 1024 * 1024 });
});

test('second takes are claimed one at a time, only while an attempt still fits', async () => {
  const realNow = Date.now;
  let clock = 1_000_000;
  Date.now = () => clock;
  try {
    // [budget left at the start, time one copy takes, claims made]
    for (const [budget, copyTakes, claims] of [[24_000, 0, 0], [25_000, 0, 0], [30_000, 10_000, 1], [45_000, 1000, 2]]) {
      const calls = []; let copies = 0;
      await sweepCrunSunoMusic({ ...base, secondTakeDeadline: clock + budget,
        rpc: async (name, args) => {
          calls.push([name, args]);
          return name === 'list_pending_music_second_takes' ? [row] : { ok: true };
        },
        copy: async (_, key) => { copies++; clock += copyTakes; return { ok: true, r2Key: key, mimeType: 'audio/mpeg', size: 12, sha256: 'a'.repeat(64) }; },
      });
      const claimed = calls.filter(c => c[0] === 'list_pending_music_second_takes');
      assert.equal(claimed.length, claims, `budget ${budget}`);
      assert.ok(claimed.every(c => c[1].p_limit === 1));
      assert.equal(copies, claims, 'every claimed row is attempted');
    }
  } finally { Date.now = realNow; }
});

const req = (query = '', auth = id) => new Request(`https://veyrnox.ai/api/v1/music/songs/${id}/takes/second${query}`, { headers: auth ? { 'x-veyrnox-auth-id': auth } : {} });
const context = { params: Promise.resolve({ id }) };
test('playback route and detail gate reads; auth, refusals, rate limits, no attachment', async () => {
  const previous = fetch, saved = { ...process.env };
  Object.assign(process.env, { SUPABASE_URL: cfg.supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: 'test', R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'test', MUSIC_SCHEMA_ENABLED: 'true' });
  let calls = [], refusal = null, rate = { ok: true };
  globalThis.fetch = async (url) => {
    const name = String(url).split('/').pop(); calls.push(name);
    if (name === 'consume_asset_link_request') return Response.json(rate);
    if (name === 'music_get_song') return Response.json({ ok: true, song: { id } });
    if (refusal === 'throw') throw Error('unavailable');
    return Response.json(refusal ? { ok: false, code: refusal } : { ok: true, r2_key: 'crun/task/take2.audio', mime_type: 'audio/mpeg', size_bytes: 12, duration_seconds: 10 });
  };
  try {
    process.env.MUSIC_SECOND_TAKE_ENABLED = 'false';
    assert.equal((await GET(req('', null), context)).status, 401);
    assert.equal((await GET(req(), context)).status, 404); assert.deepEqual(calls, []);
    assert.equal((await (await songGET(req(), context)).json()).second_take, undefined);
    assert.ok(!calls.includes('get_music_second_take'));
    process.env.MUSIC_SECOND_TAKE_ENABLED = 'true';
    const detail = await (await songGET(req(), context)).json();
    assert.deepEqual(detail.second_take, { audio_url: `/api/v1/music/songs/${id}/takes/second`, duration_seconds: 10 });
    const good = await GET(req(), context), body = await good.json();
    assert.equal(good.headers.get('Cache-Control'), 'no-store');
    assert.equal(body.expires_in, 900); assert.doesNotMatch(body.url, /disposition|attachment/);
    assert.equal((await GET(req('?download=1'), context)).status, 400);
    process.env.MUSIC_SCHEMA_ENABLED = 'false'; calls = [];
    assert.equal((await GET(req(), context)).status, 404); assert.deepEqual(calls, []);
    process.env.MUSIC_SCHEMA_ENABLED = 'true';
    for (const code of ['NOT_FOUND', 'HELD', 'throw']) {
      refusal = code;
      assert.equal((await GET(req(), context)).status, code === 'throw' ? 502 : 404);
      assert.equal((await (await songGET(req(), context)).json()).second_take, undefined);
    }
    refusal = null; process.env.ASSET_LINK_RATE_LIMIT_ENABLED = 'true';
    for (const [value, status] of [[{ ok: false, code: 'RATE_LIMITED', retry_after_seconds: 8 }, 429], [{ ok: false, code: 'NOT_FOUND' }, 404], [null, 503]]) {
      rate = value; calls = []; const response = await GET(req(), context);
      assert.equal(response.status, status); assert.deepEqual(calls, ['consume_asset_link_request']);
    }
  } finally { globalThis.fetch = previous; for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); }
});

test('enabled second-take failure leaves a successful first-take settlement intact', async () => {
  const calls = [], prior = console.error; console.error = () => {};
  const job = { id, user_id: id, provider_job_id: 'task-1', state: 'SUBMITTED', updated_at: '2026-11-29T00:00:00Z', created_at: '2026-11-29T00:00:00Z' };
  try {
    const result = await sweepCrunSunoMusic({ ...base, now: new Date('2026-11-30T00:00:00Z'),
      listJobs: async () => [job], select: async () => [{ job_id: id, state: 'ACCEPTED', provider_job_id: 'task-1' }], pace: async () => true,
      read: async () => ({ ok: true, state: 'success', outputUrl: row.audio_url, tracks: [{}, {}] }),
      rpc: async name => { calls.push(name); if (name === 'list_pending_music_second_takes') throw Error('private supplier URL'); return { ok: true }; },
      copy: async (_, key) => ({ ok: true, r2Key: key, mimeType: 'audio/mpeg', size: mp3.length, sha256: 'a'.repeat(64) }),
    });
    assert.deepEqual(result, { checked: 1, applied: 1, pending: 0, errors: 0 });
    assert.deepEqual(calls, ['record_crun_task_status', 'job_succeeded', 'record_music_supplier_tracks', 'job_stored', 'list_pending_music_second_takes']);
  } finally { console.error = prior; }
});

test('non-audio providers keep their returned fetch and PUT failure text, and log a fixed reason', async () => {
  const previous = fetch, original = console.error, logs = []; console.error = (...v) => logs.push(v.join(' '));
  try {
    globalThis.fetch = async () => { throw Error('fal diagnostic detail'); };
    assert.match((await copyUrlToR2('https://fal.media/file', 'key', r2cfg)).error, /fal diagnostic detail/);
    globalThis.fetch = async (_, init) => init.method === 'PUT' ? new Response('storage diagnostic detail', { status: 500 }) : new Response(mp3);
    assert.match((await copyUrlToR2('https://fal.media/file', 'key', r2cfg)).error, /storage diagnostic detail/);
    // The returned text is unchanged; the log line holds only a fixed reason and the status.
    assert.doesNotMatch(logs.join(' '), /diagnostic detail/);
    assert.match(logs.join(' '), /source_fetch_failed Error/); assert.match(logs.join(' '), /R2 PUT non-ok: 500/);
  } finally { globalThis.fetch = previous; console.error = original; }
});
