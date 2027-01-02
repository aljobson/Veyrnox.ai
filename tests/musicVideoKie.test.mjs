import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runMusicVideoDispatch } from '../lib/musicVideoDispatch.js';
import { kieCallbackUrl, submitKieShot, sweepMusicVideoKie } from '../lib/musicVideoKie.js';
import { SupabaseError } from '../packages/db/supabase-client.js';

// MUSIC-VIDEO-SHOT-LENGTHS: Hailuo 02 and Wan 2.5 shots run through kie. No test here reaches a supplier.
const JOB = '11111111-1111-4111-8111-111111111111', TOKEN = '22222222-2222-4222-8222-222222222222';
const KIE = 'claim_music_video_kie_dispatch', CRUN = 'claim_music_video_dispatch';
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', KIE_API_KEY: 'test', PUBLIC_HOST: 'https://veyrnox.test' };
const HAILUO = { endpoint: 'market:hailuo/02-text-to-video-standard', payload: { model: 'hailuo/02-text-to-video-standard',
  input: { prompt: 'a moonlit ocean', duration: '6', nsfw_checker: true } } };
const WAN = { endpoint: 'market:wan/2-5-text-to-video', payload: { model: 'wan/2-5-text-to-video',
  input: { prompt: 'a moonlit ocean', duration: '5', aspect_ratio: '9:16', resolution: '720p', nsfw_checker: true } } };
const LITE = { endpoint: 'crun:google/veo3-1-lite-t2v', payload: { model: 'google/veo3-1-lite-t2v',
  input: { prompt: 'a moonlit ocean', duration: 8, resolution: '720p', aspect_ratio: '9:16' } } };
const claimOf = (shot, job_id = JOB) => ({ job_id, attempt_token: TOKEN, attempt_count: 0, ...structuredClone(shot) });

/** Runs one dispatch over a queue per claim. `queues[name]` is a list of claims, or a function that answers the claim. */
async function dispatch(queues, { kie = async () => ({ ok: true, providerJobId: 'task' }), extra = {} } = {}) {
  const sent = [], crun = [], recorded = [], claims = [];
  const run = runMusicVideoDispatch({ ...env, ...extra }, {
    now: () => 0,
    rpc: async (name, args) => {
      if (name === 'record_music_video_dispatch') recorded.push(args);
      if (name !== KIE && name !== CRUN) return { ok: true };
      claims.push(name);
      const queue = queues[name];
      return typeof queue === 'function' ? queue() : queue?.shift() ?? null;
    },
    submit: async () => assert.fail('supplier calls are forbidden'),
    boundary: async (job) => { crun.push(job); return { ok: true, providerJobId: 'crun-task' }; },
    kie: async (job, options) => { sent.push([job, options]); return kie(job, options); },
  });
  return { result: await run, sent, crun, recorded, claims };
}

test('a Hailuo and a Wan shot are each sent once, to kie, with the signed callback address, also while Crun is off', async () => {
  const out = await dispatch({ [KIE]: [claimOf(HAILUO), claimOf(WAN)] });
  assert.deepEqual(out.result, { ok: true, submitted: 2, failed: 0 });
  assert.deepEqual(out.sent.map(([job]) => job), [
    { job_id: JOB, provider_endpoint: HAILUO.endpoint, inputs: { prompt: 'a moonlit ocean' } },
    { job_id: JOB, provider_endpoint: WAN.endpoint, inputs: { prompt: 'a moonlit ocean', aspect_ratio: '9:16' } },
  ]);
  assert.deepEqual(out.sent[0][1], { apiKey: 'test', callbackUrl: 'https://veyrnox.test/api/webhook/kie' });
  assert.deepEqual(out.recorded.map((a) => [a.p_outcome, a.p_provider_job_id]), [['ACCEPTED', 'task'], ['ACCEPTED', 'task']]);
  assert.ok(!out.claims.includes(CRUN));
});

test('what kie receives is the admitted payload, field for field', async (t) => {
  for (const shot of [HAILUO, WAN]) {
    let body;
    t.mock.method(globalThis, 'fetch', async (_url, init) => { body = JSON.parse(init.body); return Response.json({ code: 200, data: { taskId: 't1' } }); });
    const { sent } = await dispatch({ [KIE]: [claimOf(shot)] });
    const answer = await submitKieShot(sent[0][0], sent[0][1]);
    assert.deepEqual([answer.ok, answer.providerJobId], [true, 't1']);
    assert.deepEqual({ model: body.model, input: body.input }, shot.payload);
    assert.equal(body.callBackUrl, 'https://veyrnox.test/api/webhook/kie');
  }
});

test('a payload that is not exactly the model’s own, or a shot of the other supplier, is never sent', async () => {
  const change = (shot, input) => ({ ...shot, payload: { ...shot.payload, input: { ...shot.payload.input, ...input } } });
  const without = (shot, key) => { const copy = structuredClone(shot); delete copy.payload.input[key]; return copy; };
  const bad = [
    change(HAILUO, { aspect_ratio: '16:9' }), change(HAILUO, { aspect_ratio: undefined }), change(HAILUO, { duration: 6 }), change(HAILUO, { duration: '10' }), without(HAILUO, 'nsfw_checker'),
    without(WAN, 'aspect_ratio'), change(WAN, { aspect_ratio: '1:1' }), change(WAN, { duration: '10' }), change(WAN, { resolution: '1080p' }),
    change(WAN, { nsfw_checker: false }), change(WAN, { image_url: 'https://x.test/a.png' }), change(WAN, { prompt: 'a'.repeat(801) }),
    { ...WAN, endpoint: HAILUO.endpoint }, { ...WAN, payload: { ...WAN.payload, extra: 1 } }, { ...WAN, payload: null }, LITE,
    { endpoint: 'market:kling-3.0/video', payload: WAN.payload },
  ];
  for (const shot of bad) {
    const out = await dispatch({ [KIE]: [claimOf(shot)] });
    assert.deepEqual([out.sent.length, out.recorded.map((a) => a.p_outcome)], [0, ['REJECTED']], JSON.stringify(shot));
  }
  for (const shot of [HAILUO, WAN]) {
    const out = await dispatch({ [CRUN]: [claimOf(shot)] }, { extra: { CRUN_ENABLED: 'true', CRUN_API_KEY: 'test' } });
    assert.deepEqual([out.crun.length, out.sent.length, out.recorded.map((a) => a.p_outcome)], [0, 0, ['REJECTED']]);
  }
});

// The supplier's answer, through the real adapter.
const reply = (status, code) => async () => Response.json({ code, msg: 'no' }, { status });
for (const [label, fetchImpl, outcome, failure] of [
  ['a refused key', reply(401, 401), 'READY', 'provider_auth_failed'],
  ['an empty balance', reply(402, 402), 'READY', 'provider_payment_required'],
  ['an empty balance in the body', reply(200, 402), 'READY', undefined],
  ['too many requests', reply(429, 429), 'DEFERRED', 'provider_rate_limited'],
  ['maintenance', reply(200, 455), 'DEFERRED', 'provider_rate_limited'],
  ['a refused shot', reply(200, 422), 'REJECTED', undefined],
  ['a server error', reply(503, 503), 'UNKNOWN', undefined],
  ['an answer without a task', reply(200, 200), 'UNKNOWN', undefined],
  ['a lost connection', async () => { throw new TypeError('fetch failed'); }, 'UNKNOWN', undefined],
]) test(`${label} from kie is recorded as ${outcome}, after one call`, async (t) => {
  t.mock.method(console, 'error', () => {});
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls += 1; return fetchImpl(); });
  const out = await dispatch({ [KIE]: [claimOf(WAN)] }, { kie: submitKieShot });
  assert.equal(calls, 1);
  assert.deepEqual(out.recorded.map((a) => a.p_outcome), [outcome]);
  if (failure) assert.equal(out.recorded[0].p_failure_code, failure);
  if (outcome === 'READY') assert.equal(out.claims.length, 1, 'a refused account stops this supplier for the minute');
});

const BOTH = { CRUN_ENABLED: 'true', CRUN_API_KEY: 'test' };
test('one supplier never stops the other: not migrated, held or broken', async () => {
  const missing = new SupabaseError('missing', { status: 404, body: { code: 'PGRST202' } });
  for (const answer of [() => { throw missing; }, () => ({ code: 'PGRST202' }), () => ({ held: true })]) {
    const out = await dispatch({ [KIE]: answer, [CRUN]: [claimOf(LITE)] }, { extra: BOTH });
    assert.deepEqual([out.result.ok, out.result.submitted, out.result.failed, out.crun.length, out.sent.length], [true, 1, 0, 1, 0]);
  }
  const held = await dispatch({ [CRUN]: () => ({ held: true }), [KIE]: [claimOf(WAN)] }, { extra: BOTH });
  assert.deepEqual([held.result.submitted, held.sent.length], [1, 1]);
  const sent = [];
  await assert.rejects(dispatch({ [CRUN]: () => { throw new Error('db'); }, [KIE]: [claimOf(WAN)] },
    { extra: BOTH, kie: async () => { sent.push(1); return { ok: true, providerJobId: 'task' }; } }), /db/);
  assert.equal(sent.length, 1, 'the other supplier finishes before the failure is reported');
});

test('without a key or an https address to call back, no kie shot is claimed', async () => {
  for (const extra of [{ KIE_API_KEY: '' }, { PUBLIC_HOST: '' }, { PUBLIC_HOST: 'http://veyrnox.test' }, { PUBLIC_HOST: 'veyrnox' }]) {
    assert.equal(kieCallbackUrl({ ...env, ...extra }), null);
    assert.deepEqual((await dispatch({ [KIE]: [claimOf(WAN)] }, { extra })).claims, []);
  }
});

// The minute check behind the callback.
const now = new Date('2026-12-19T12:00:00Z');
const row = (extra) => ({ id: JOB, user_id: JOB, credits: 93, state: 'SUBMITTED', provider_job_id: 'task', model_id: 'wan-2.5-kie',
  created_at: '2026-12-19T11:50:00Z', music_video_shots: { job_id: JOB }, ...extra });
const r2cfg = { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' };
async function sweep(jobs, read, complete = async () => ({ status: 200, body: {} })) {
  const asked = [], reads = [], settled = [];
  const out = await sweepMusicVideoKie({ cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' }, r2cfg, apiKey: 'test', now,
    rows: async (query) => { asked.push(query); if (jobs instanceof Error) throw jobs; return jobs; },
    read: async (...args) => { reads.push(args); return read(...args); },
    complete: async (args) => { settled.push(args); return complete(args); } });
  return { out, asked, reads, settled };
}

test('the check reads only music video shots at kie that are older than the callback', async () => {
  const { asked, out } = await sweep([], () => assert.fail('nothing to read'));
  assert.deepEqual(out, { checked: 0, applied: 0, pending: 0, errors: 0 });
  assert.match(asked[0].columns, /music_video_shots!inner\(job_id\)/);
  for (const part of ['provider=eq.kie', 'provider_job_id=not.is.null', 'model_id=in.(hailuo-02-kie,wan-2.5-kie)', `created_at=lt.${encodeURIComponent('2026-12-19T11:56:00.000Z')}`]) {
    assert.ok(asked[0].filter.split('&').includes(part), part);
  }
});

test('a finished shot is kept, a failed one refunded, one still running waits, and one past 45 minutes is refunded', async () => {
  const done = { ok: true, state: 'success', resultUrls: ['https://x.test/a.mp4'] };
  const kept = await sweep([row()], async () => done);
  assert.deepEqual(kept.out, { checked: 1, applied: 1, pending: 0, errors: 0 });
  assert.deepEqual(kept.reads[0], ['market:wan/2-5-text-to-video', 'task', { apiKey: 'test' }]);
  const { source, job, providerJobId, outcome, ext, copyOptions } = kept.settled[0];
  assert.deepEqual([source, providerJobId, outcome, ext, copyOptions.expectMp4, 'music_video_shots' in job], ['kie', 'task', done, '.mp4', true, false]);
  const failed = await sweep([row({ model_id: 'hailuo-02-kie' })], async () => ({ ok: true, state: 'fail', errorCode: 'provider_moderation' }));
  assert.deepEqual([failed.reads[0][0], failed.settled[0].outcome.state], ['market:hailuo/02-text-to-video-standard', 'fail']);
  const running = await sweep([row()], async () => ({ ok: true, state: 'pending' }));
  assert.deepEqual([running.out.pending, running.settled.length], [1, 0]);
  const late = await sweep([row({ created_at: '2026-12-19T11:14:00Z' })], async () => ({ ok: true, state: 'pending' }));
  assert.deepEqual(late.settled[0].outcome, { state: 'fail', errorCode: 'provider_timeout' });
  const refund = await sweep([row({ state: 'FAILED' })], () => assert.fail('a failed shot is not read again'));
  assert.equal(refund.settled[0].outcome.state, 'fail');
});

test('an unclear status settles nothing, and one broken shot does not stop the next', async (t) => {
  t.mock.method(console, 'error', () => {});
  const unclear = await sweep([row(), row()], async () => { throw new Error('PRIVATE'); });
  assert.deepEqual([unclear.out.errors, unclear.settled.length], [2, 0]);
  let turn = 0;
  const mixed = await sweep([row(), row(), row()], async () => ({ ok: true, state: 'success', resultUrls: [] }),
    async () => { turn += 1; if (turn === 1) throw new Error('PRIVATE'); return { status: 200, body: turn === 2 ? { warn: 'copy' } : {} }; });
  assert.deepEqual(mixed.out, { checked: 3, applied: 1, pending: 0, errors: 2 });
});

test('before the migration or without its settings the check does nothing; another failure is not hidden', async () => {
  for (const code of ['PGRST200', 'PGRST205', '42P01']) {
    assert.deepEqual((await sweep(new SupabaseError('x', { status: 404, body: { code } }))).out, { skipped: 'migration_missing' });
  }
  await assert.rejects(sweep(new SupabaseError('x', { status: 500, body: {} })));
  const rows = () => assert.fail('not configured');
  assert.deepEqual(await sweepMusicVideoKie({ cfg: {}, r2cfg, apiKey: 'test', rows }), { skipped: 'not_configured' });
  assert.deepEqual(await sweepMusicVideoKie({ cfg: { supabaseUrl: 'x', serviceRoleKey: 'x' }, r2cfg, rows }), { skipped: 'not_configured' });
});

test('the worker runs the check every minute, whether or not Crun is on', () => {
  const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  const call = worker.indexOf('            sweepMusicVideoKie({');
  assert.ok(call > worker.indexOf('runMusicVideoSteps(env, {') && call < worker.indexOf("env.CRUN_ENABLED === 'true' ? [sweepCrun("));
});
