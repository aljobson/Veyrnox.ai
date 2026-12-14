import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'svc', KIE_API_KEY: 'k', KIE_WEBHOOK_HMAC_KEY: 'hmac',
  OPENROUTER_API_KEY: 'k', OPENROUTER_WEBHOOK_SECRET: 'orsec', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test', PUBLIC_HOST: 'https://veyrnox.test',
  STORE_BILLING_ENABLED: 'true', MONTAGE_RUNNER_BASE: 'https://runner.test', MONTAGE_SIGNING_SECRET: 'runsec', REVENUECAT_WEBHOOK_SECRET: 'rcsec', R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's', R2_BUCKET: 'b' });
const { errorReason, resultReason } = await import('../lib/logReasons.js');
const { copyUrlToR2 } = await import('../packages/adapters/r2Copy.js');
const r2 = await import('../packages/adapters/r2.js');
const { completeJob } = await import('../lib/providerCompletion.js');
const { createFalWebhookHandler } = await import('../lib/falWebhookHandler.js');
const { handleStepCallback } = await import('../lib/autoShortWebhook.js');
const { refreshPolledJob, resetRefreshThrottle, MIN_AGE_MS } = await import('../lib/refreshPolledJob.js');
const { refundRejectedSubmit } = await import('../lib/submitRejection.js');
const { recordDelivery } = await import('../lib/webhookDelivery.js');
const { sweepUploads, sweepConsumedUploads } = await import('../lib/uploadSweep.js');
const { verifyWebhookSignature, _resetJwksCache } = await import('../packages/adapters/fal.js');
const { SupabaseError } = await import('../packages/db/supabase-client.js');

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'svc' };
const store = { accountId: 'acc', accessKeyId: 'k', secretAccessKey: 's', bucket: 'b' };
// A made-up signed link and prompt. Neither may reach a log line.
const HOSTILE = 'fetch https://v3.fal.media/private/out.mp4?X-Amz-Signature=PRIVATESIGNATURE failed: PRIVATE PROMPT';
const hostileError = () => new TypeError(HOSTILE);
const databaseError = (status = 500) => new SupabaseError(`rpc(job_stored) failed: ${status}`, { status, host: 'db.test', ray: '9a1b2c3d4e5f6071-LHR',
  body: { code: '23505', message: HOSTILE, details: HOSTILE, hint: HOSTILE } });

function capture(t) {
  const lines = [];
  // An Error is printed with its message, its stack and its own fields, as the runtime does.
  const text = (v) => (v instanceof Error ? `${v.stack} ${JSON.stringify({ ...v })}` : typeof v === 'object' ? JSON.stringify(v) : String(v));
  for (const level of ['error', 'warn', 'log']) t.mock.method(console, level, (...args) => { lines.push(args.map(text).join(' ')); });
  return { lines, clean() {
    const all = lines.filter((l) => !l.startsWith('(node:')).join('\n');
    assert.doesNotMatch(all, /private|signature=|https?:/i);
    return all;
  } };
}
const rejects = (make) => async () => { throw make(); };

test('a caught error becomes its name, our own call and numbers', () => {
  assert.equal(errorReason(hostileError()), 'TypeError');
  assert.equal(errorReason(databaseError()), 'SupabaseError rpc(job_stored) failed status=500 code=23505 ray=9a1b2c3d4e5f6071-LHR');
  assert.equal(errorReason(new SupabaseError(`select(jobs) transport error: ${HOSTILE}`, { status: 0, body: null })), 'SupabaseError select(jobs) transport error');
  assert.equal(errorReason(new SupabaseError('rpc(job_failed) timed out after 8000ms', { status: 0, body: null })), 'SupabaseError rpc(job_failed) timed out');
  assert.equal(errorReason(new Error('webhook_events read 503')), 'Error webhook_events read status=503');
  assert.equal(errorReason(new Error('fal JWKS fetch failed: 502')), 'Error fal JWKS fetch failed status=502');
  assert.equal(errorReason(Object.assign(new Error('x'), { name: 'PRIVATE PROMPT', status: '500', ray: 'PRIVATE', body: { code: 'PRIVATE PROMPT' } })), 'Error');
  // Our own wording counts only when nothing follows it, and only from the database client.
  for (const message of [`webhook_events read 503 ${HOSTILE}`, `rpc(x) failed: ${HOSTILE}`]) assert.equal(errorReason(new Error(message)), 'Error');
  for (const value of [null, undefined, HOSTILE, 42, {}]) assert.equal(errorReason(value), 'Error');
});

test('a result text keeps our fixed words and numbers, and nothing that follows them', () => {
  for (const same of ['source url invalid', 'source host not allowed', 'source auth not allowed', 'source too large', 'source not mp4', 'source not zip',
    'source not audio', 'audio_copy_failed', 'R2 not configured', 'source 403', 'stripe 404', 'payment_status unpaid', 'status paused', 'mode mismatch'])
    assert.equal(resultReason(same), same);
  assert.equal(resultReason(`fetch source: ${HOSTILE}`), 'source_fetch_failed');
  assert.equal(resultReason(`read source: ${HOSTILE}`), 'source_read_failed');
  assert.equal(resultReason(`transport: ${HOSTILE}`), 'transport_failed');
  assert.equal(resultReason(`R2 PUT 503: ${HOSTILE}`), 'R2 PUT 503');
  assert.equal(resultReason(`R2 DELETE 403: ${HOSTILE}`), 'R2 DELETE 403');
  assert.equal(resultReason('R2 PUT transport: TimeoutError'), 'R2 PUT transport');
  for (const value of [HOSTILE, `source 403 ${HOSTILE}`, `payment_status ${HOSTILE}`, `source too large ${HOSTILE}`, '', null, undefined, 42, {}])
    assert.equal(resultReason(value), 'unspecified');
});

test('the copy into storage logs a fixed reason and returns the same text as before', async (t) => {
  const log = capture(t);
  t.mock.method(globalThis, 'fetch', rejects(hostileError));
  assert.deepEqual(await copyUrlToR2('https://v3.fal.media/a.mp4', 'k', store), { ok: false, error: `fetch source: ${HOSTILE}` });
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({ pull(c) { c.error(hostileError()); } })));
  assert.deepEqual(await copyUrlToR2('https://v3.fal.media/a.mp4', 'k', store), { ok: false, error: `read source: ${HOSTILE}` });
  const all = log.clean();
  assert.match(all, /R2 copy source fetch failed: source_fetch_failed TypeError/);
  assert.match(all, /R2 copy source body read failed: source_read_failed TypeError/);
});

test('storage errors log their status, never the reply', async (t) => {
  const log = capture(t);
  const replies = [];
  t.mock.method(globalThis, 'fetch', async () => {
    const response = new Response(HOSTILE, { status: 403 });
    replies.push(response);
    return response;
  });
  // Returned as before: callers store these texts or decide on them.
  assert.equal((await r2.putObject('k', new Uint8Array(1), 'video/mp4', store)).error, `R2 PUT 403: ${HOSTILE}`);
  assert.equal((await r2.deleteObject('k', store)).error, `R2 DELETE 403: ${HOSTILE}`);
  assert.equal((await r2.listObjects('uploads/', store)).error, 'R2 LIST 403');
  assert.equal(replies.at(-1).bodyUsed, true, 'the failed LIST body is cancelled so its connection can be reused');
  const all = log.clean();
  for (const verb of ['PUT', 'DELETE', 'LIST']) assert.match(all, new RegExp(`R2 ${verb} non-ok: 403$`, 'm'));
});

test('the upload sweeps log the storage status only', async (t) => {
  const log = capture(t); const remove = async () => ({ ok: false, error: `R2 DELETE 403: ${HOSTILE}` });
  const key = `uploads/${'1'.repeat(8)}-2222-4333-8444-555555555555/66666666-7777-4888-8999-000000000000.png`;
  const abandoned = await sweepUploads(store, { remove, validKey: () => true, list: async () => ({ ok: true, objects: [{ key, lastModified: new Date(0) }], nextToken: null }) });
  const consumed = await sweepConsumedUploads(store, cfg, { remove, find: async () => [{ id: 'job-1', inputs: { source_keys: { a: key } } }] });
  assert.deepEqual([abandoned.failed, consumed.failed], [1, 1]);
  const all = log.clean();
  for (const kind of ['an expired', 'a consumed']) assert.ok(all.includes(`delete failed for ${kind} source: R2 DELETE 403`), all);
});

/** Our database and the supplier's file host, as one fake network. */
function network(t, { file = async () => { throw hostileError(); }, rpcs = {}, patch } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
    const url = new URL(String(target)); const name = url.pathname.split('/').at(-1);
    if (url.hostname !== 'db.test') return file();
    calls.push(init.method === 'PATCH' ? 'processed' : name);
    if (init.method === 'PATCH' && patch) return patch();
    if (name === 'webhook_events') return Response.json([{ id: 'row' }], { status: 201 });
    if (rpcs[name]) return rpcs[name]();
    return Response.json({ ok: true });
  });
  return calls;
}
const job = { id: 'job-1', user_id: 'user-1', credits: 19, state: 'SUBMITTED' };
const finish = (over = {}) => completeJob({ source: 'kie', job, providerJobId: 't1', outcome: { state: 'success', outputUrl: 'https://tempfile.aiquickdraw.com/a.mp4' }, ext: '.mp4', cfg, ...over });

test('a failed copy names our job and a fixed reason, and the retry decision is unchanged', async (t) => {
  for (const [file, reason, status] of [
    [async () => { throw hostileError(); }, 'source_fetch_failed', 500],
    [async () => new Response('', { status: 503 }), 'source 503', 500],
    [async () => new Response('', { status: 403 }), 'source 403', 200],
  ]) {
    const log = capture(t); const calls = network(t, { file });
    assert.equal((await finish()).status, status);
    assert.ok(log.clean().includes(`[kie-webhook] R2 copy failed for job-1 t1 ${reason}`), reason);
    assert.ok(!calls.includes('ledger_refund') && !calls.includes('job_stored'));
    t.mock.restoreAll();
  }
});

test('a failed "processed" mark names the delivery only', async (t) => {
  const log = capture(t);
  network(t, { file: async () => new Response('vid'), patch: rejects(hostileError) });
  assert.equal((await finish()).status, 200);
  assert.match(log.clean(), /\[kie-webhook\] processed patch failed: t1 TypeError/);
});

/** One signed fal delivery through the real handler. */
async function falDelivery(t, { model = 'm', copy = async () => ({ ok: false, error: `fetch source: ${HOSTILE}` }), rpcCall = async () => ({ ok: true }), verify = async () => true,
  jobs = async () => Response.json([{ ...job, model_id: model }]), payload = { images: [{ url: 'https://fal.media/a.jpeg' }] }, patch } = {}) {
  const handle = createFalWebhookHandler({ verify, rpcCall, copyAsset: copy, config: () => cfg, storageConfig: () => store, expectedTenant: () => 'tenant', speechSecret: () => '',
    fetchCall: async (target, init = {}) => {
      const name = new URL(String(target)).pathname.split('/').at(-1);
      if (name === 'jobs') return jobs();
      if (init.method === 'PATCH') return patch ? patch() : new Response(null, { status: 204 });
      return Response.json([{ id: 'event' }], { status: 201 });
    } });
  const POST = handle.POST || handle;
  return POST(new Request('https://veyrnox.test/api/webhook/fal', { method: 'POST', body: JSON.stringify({ request_id: 'req-1', status: 'OK', payload }),
    headers: { 'x-fal-webhook-request-id': 'req-1', 'x-fal-webhook-user-id': 'tenant', 'x-fal-webhook-timestamp': '1', 'x-fal-webhook-signature': 'a' } }));
}
const pairPayload = { target: { url: 'https://fal.media/a.wav', content_type: 'audio/wav' }, residual: { url: 'https://fal.media/b.wav', content_type: 'audio/wav' } };

test('the fal webhook logs a fixed reason with our job for every caught failure', async (t) => {
  for (const [name, options, status, expected] of [
    ['copy', {}, 500, 'R2 copy failed for job-1 req-1 source_fetch_failed'],
    ['final copy', { copy: async () => ({ ok: false, error: 'source too large' }) }, 200, 'R2 copy failed for job-1 req-1 source too large'],
    ['paired copy', { model: 'sam-audio-target-stem', payload: pairPayload }, 500, 'paired R2 copy failed for job-1 req-1 source_fetch_failed'],
    ['database', { rpcCall: rejects(databaseError) }, 500, 'state RPC failed: job-1 req-1 SupabaseError rpc(job_stored) failed status=500 code=23505'],
    ['lookup', { jobs: rejects(hostileError) }, 500, 'job lookup failed: req-1 TypeError'],
    ['signature', { verify: rejects(hostileError) }, 500, 'verify threw: TypeError'],
    ['processed', { copy: async () => ({ ok: true, r2Key: 'k', mimeType: 'image/jpeg', size: 1, sha256: 'x' }), patch: rejects(hostileError) }, 200, 'processed patch failed: req-1 TypeError'],
  ]) {
    const log = capture(t);
    assert.equal((await falDelivery(t, options)).status, status, name);
    assert.ok(log.clean().includes(`[fal-webhook] ${expected}`), `${name}: ${log.lines.join(' | ')}`);
    t.mock.restoreAll();
  }
});

test('a step whose file could not be stored names our job and a fixed reason', async (t) => {
  const log = capture(t); network(t);
  const step = { job_id: 'job-1', step: 'voice', ordinal: 0, state: 'SUBMITTED', attempts: 1, provider: 'fal', provider_endpoint: 'e' };
  const deps = { copy: async () => ({ ok: false, error: `fetch source: ${HOSTILE}` }), job: async () => ({ ...job, inputs: {} }), steps: async () => [step], rpc: async () => ({ ok: true }) };
  const out = await handleStepCallback({ source: 'fal', providerJobId: 'p1', step, outcome: { state: 'success', outputUrl: 'https://fal.media/a.mp3', timestamps: [] }, deps, cfg });
  assert.deepEqual([out.status, out.body], [500, { error: 'step_not_applied' }]);
  assert.match(log.clean(), /\[auto-short\] voice callback not applied: job-1 asset_store_failed source_fetch_failed/);
});

test('a poll check, a refund, a delivery record and the key check log a fixed reason', async (t) => {
  const log = capture(t); resetRefreshThrottle();
  const now = 1_000_000;
  assert.equal(await refreshPolledJob({ cfg, r2cfg: {}, now, random: () => 0, env: { BYTEPLUS_API_KEY: 'k' }, sweeps: { byteplus: [rejects(hostileError), 'BYTEPLUS_API_KEY', null] },
    job: { id: '11111111-2222-3333-4444-555555555555', provider: 'byteplus', state: 'SUBMITTED', created_at: new Date(now - 2 * MIN_AGE_MS).toISOString() } }), false);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: '42501', message: HOSTILE }, { status: 403 }));
  await refundRejectedSubmit({ jobId: 'job-1', userId: 'u', credits: 1 }, cfg);
  await recordDelivery({ source: 'fal', outcome: 'failed', status: 500, error: null }, cfg, rejects(hostileError));
  _resetJwksCache(); t.mock.method(globalThis, 'fetch', rejects(hostileError));
  assert.equal(await verifyWebhookSignature(new Uint8Array(1), { signature: 'a'.repeat(128), timestamp: String(Math.floor(Date.now() / 1000)), requestId: 'r', userId: 'tenant' }, { expectedUserId: 'tenant' }), false);
  const all = log.clean();
  assert.match(all, /\[refresh-polled-job\] check failed 11111111-2222-3333-4444-555555555555 byteplus TypeError/);
  assert.match(all, /job_submit_rejected failed: job-1 SupabaseError rpc\(job_submit_rejected\) failed status=403 code=42501/);
  assert.match(all, /refund-on-submit-fail failed: job-1 SupabaseError rpc\(ledger_refund\) failed status=403 code=42501/);
  assert.match(all, /\[webhook-delivery\] record failed fal TypeError/);
  assert.match(all, /fal JWKS load failed: TypeError/);
});

const hmac = (secret, text, as = 'hex') => createHmac('sha256', secret).update(text).digest(as);
const post = (name, body, headers) => new Request(`https://veyrnox.test/api/webhook/${name}`, { method: 'POST', body, headers });

test('every webhook route names the delivery and a fixed reason when the database fails', async (t) => {
  const now = String(Math.floor(Date.now() / 1000)); const stamp = (secret, body, join = '.') => `t=${now},v1=${hmac(secret, `${now}${join}${body}`)}`;
  const store1 = JSON.stringify({ api_version: '1.0', event: { type: 'NON_RENEWING_PURCHASE', id: 'evt-aaaaaaaa-1', app_user_id: '3f2b8a52-6c0e-4d7a-9b1f-0a1b2c3d4e5f',
    product_id: 'ai.veyrnox.credits.100', transaction_id: 'GPA.1234-5678-9012-34567', store: 'PLAY_STORE', environment: 'PRODUCTION', price: 1, currency: 'USD' } });
  const pay = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated', livemode: false, created: Number(now), data: { object: { id: 'sub_1', object: 'subscription' } } });
  const video = JSON.stringify({ id: 'vid-1' }); const runId = 'mr_11111111-2222-3333-4444-555555555555'; const run = JSON.stringify({ event: 'started', run_id: runId });
  for (const [name, request, tag] of [
    ['kie', post('kie', JSON.stringify({ data: { taskId: 'task-1' } }), { 'x-webhook-timestamp': now, 'x-webhook-signature': hmac('hmac', `task-1.${now}`, 'base64') }), '[kie-webhook] completion failed: task-1'],
    ['openrouter', post('openrouter', video, { 'x-openrouter-signature': stamp('orsec', video, ',') }), '[openrouter-webhook] completion failed: vid-1'],
    ['montage', post('montage', run, { 'x-runner-timestamp': now, 'x-runner-signature': hmac('runsec', `${now}.${run}`) }), `[video-agent-webhook] failed: ${runId}`],
    ['revenuecat', post('revenuecat', store1, { 'x-revenuecat-webhook-signature': stamp('rcsec', store1) }), '[revenuecat-webhook] processing failed: evt-aaaaaaaa-1'],
    ['stripe', post('stripe', pay, { 'stripe-signature': stamp('whsec_test', pay) }), '[stripe-webhook] processing failed: evt_1'],
  ]) {
    const { POST } = await import(`../app/api/webhook/${name}/route.js`);
    const log = capture(t); t.mock.method(globalThis, 'fetch', rejects(hostileError));
    assert.equal((await POST(request)).status, 500, name);
    assert.ok(log.clean().includes(tag), `${name}: ${log.lines.join(' | ')}`);
    t.mock.restoreAll();
  }
});

test('a payment re-read that fails logs a fixed reason and still asks for another delivery', async (t) => {
  const { POST } = await import('../app/api/webhook/stripe/route.js');
  const now = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: 'evt_2', type: 'customer.subscription.updated', livemode: false, created: now, data: { object: { id: 'sub_1', object: 'subscription' } } });
  const log = capture(t);
  t.mock.method(globalThis, 'fetch', async (target) => {
    const url = new URL(String(target));
    if (url.hostname === 'api.stripe.com') throw hostileError();
    return url.pathname.endsWith('/webhook_events') ? Response.json([{ id: 'row' }], { status: 201 }) : Response.json(null);
  });
  const res = await POST(post('stripe', body, { 'stripe-signature': `t=${now},v1=${hmac('whsec_test', `${now}.${body}`)}` }));
  assert.deepEqual([res.status, await res.json()], [503, { error: 'subscription_fetch_failed' }]);
  assert.match(log.clean(), /subscription re-fetch failed: sub_1 transport_failed/);
});
