import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { crunCallbackUrl, resolveCrunCallback } from '../lib/crunCallback.js';
import { refreshPolledJob, resetRefreshThrottle } from '../lib/refreshPolledJob.js';
import { submitCrunAtBoundary } from '../lib/crunSubmitBoundary.js';
import { buildRequest, submitTask } from '../packages/adapters/crun.js';

register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
const { POST } = await import('../app/api/webhook/crun/[token]/route.js');

const JOB = '3f2b8c1e-5a47-4d3b-9c11-0e6f7a8b9c0d';
const OTHER = '11111111-1111-4111-8111-111111111111';
const NOW = 1_798_900_000_000;
const env = {
  APP_RUNTIME_FLAGS: '{"crunCallback":true}', PUBLIC_HOST: 'https://veyrnox.test', FAL_KEY: 'k'.repeat(40),
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', CRUN_ENABLED: 'true', CRUN_API_KEY: 'crun',
  R2_ACCOUNT_ID: 'r2', R2_ACCESS_KEY_ID: 'access', R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'bucket',
};
const tokenOf = (url) => url.split('/').pop();
const saved = {};
const realFetch = globalThis.fetch;

beforeEach(() => { for (const [key, value] of Object.entries(env)) { saved[key] = process.env[key]; process.env[key] = value; } resetRefreshThrottle(); });
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of Object.keys(env)) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
});

/** Calls the route with the database and Crun answered from memory; every outgoing address is recorded. */
async function call(token, { body = { data: { status: 'success', task_id: 'forged', user_id: OTHER } }, row = { id: JOB, provider: 'crun', state: 'SUBMITTED', created_at: new Date().toISOString() } } = {}) {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const address = new URL(String(url?.url || url));
    seen.push(`${address.host}${address.pathname}${address.search}`);
    if (address.pathname === '/rest/v1/jobs' && address.searchParams.get('select') === 'id,provider,state,created_at') return Response.json(row ? [row] : []);
    if (address.pathname.startsWith('/rest/v1/rpc/')) return Response.json({ ok: true });
    return Response.json([], { status: 200, headers: init?.headers?.Prefer ? {} : undefined });
  };
  const res = await POST(new Request(`https://veyrnox.test/api/webhook/crun/${token}`, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  }), { params: Promise.resolve({ token }) });
  return { status: res.status, body: await res.json(), seen };
}

test('the address carries the job it belongs to and opens for two hours', async () => {
  const url = await crunCallbackUrl(JOB, env, NOW);
  assert.match(url, /^https:\/\/veyrnox\.test\/api\/webhook\/crun\/[^/?#]+$/);
  assert.equal(await resolveCrunCallback(tokenOf(url), env, NOW), JOB);
  assert.equal(await resolveCrunCallback(tokenOf(url), env, NOW + 119 * 60_000), JOB);
  assert.equal(await resolveCrunCallback(tokenOf(url), env, NOW + 121 * 60_000), null);
});

test('no address is given when the switch is off, the host is not https, or the key is missing', async () => {
  for (const changed of [{ APP_RUNTIME_FLAGS: '{}' }, { APP_RUNTIME_FLAGS: '{"crunCallback":"true"}' }, { PUBLIC_HOST: 'http://veyrnox.test' },
    { PUBLIC_HOST: '' }, { FAL_KEY: '' }, { FAL_KEY: 'short' }]) {
    assert.equal(await crunCallbackUrl(JOB, { ...env, ...changed }, NOW), null, JSON.stringify(changed));
  }
  assert.equal(await crunCallbackUrl('not-a-job', env, NOW), null);
});

test('a token for another job, another key, a later expiry or any other shape is refused', async () => {
  const token = tokenOf(await crunCallbackUrl(JOB, env, NOW));
  const [, expires, signature] = token.split('.');
  for (const bad of [`${OTHER}.${expires}.${signature}`, `${JOB}.${Number(expires) + 3600}.${signature}`, `${JOB}.${expires}.${'A'.repeat(43)}`,
    `${JOB}.${expires}`, `${token}x`, '', null, `${JOB}.${expires}.${signature}.`]) {
    assert.equal(await resolveCrunCallback(bad, env, NOW), null, String(bad));
  }
  assert.equal(await resolveCrunCallback(token, { ...env, FAL_KEY: 'z'.repeat(40) }, NOW), null);
});

test('the route refuses a bad token before it reads anything', async () => {
  const token = tokenOf(await crunCallbackUrl(JOB, env));
  for (const bad of ['x', `${OTHER}${token.slice(36)}`, tokenOf(await crunCallbackUrl(JOB, env, Date.now() - 3 * 3600_000))]) {
    const out = await call(bad);
    assert.deepEqual([out.status, out.body.error, out.seen], [401, 'invalid_signature', []]);
  }
});

test('a genuine alert asks Crun about our own job and ignores every id in the body', async () => {
  const out = await call(tokenOf(await crunCallbackUrl(JOB, env)));
  assert.deepEqual([out.status, out.body], [200, { ok: true }]);
  assert.ok(out.seen[0].includes(`id=eq.${JOB}`));
  assert.ok(out.seen.some((url) => url.includes('/rest/v1/model_routes')), 'the sweep ran');
  assert.ok(!out.seen.some((url) => url.includes('forged') || url.includes(OTHER)));
});

test('"still running" costs nothing, and an unreadable body still makes us look', async () => {
  const token = tokenOf(await crunCallbackUrl(JOB, env));
  const running = await call(token, { body: { data: { status: 'running' } } });
  assert.deepEqual([running.status, running.body, running.seen], [200, { ok: true, pending: true }, []]);
  const odd = await call(token, { body: 'not json' });
  assert.ok(odd.status === 200 && odd.seen.length > 1);
});

test('a repeated alert for a settled, moved or unknown job changes nothing', async () => {
  const token = tokenOf(await crunCallbackUrl(JOB, env));
  for (const row of [null, { id: JOB, provider: 'crun', state: 'STORED' }, { id: JOB, provider: 'crun', state: 'REFUNDED' }, { id: JOB, provider: 'fal', state: 'SUBMITTED' }]) {
    const out = await call(token, { row });
    assert.deepEqual([out.status, out.body, out.seen.length], [200, { ok: true, duplicate: true }, 1]);
  }
});

test('with the switch off the route does nothing, not even a delivery log row', async () => {
  const token = tokenOf(await crunCallbackUrl(JOB, env));
  process.env.APP_RUNTIME_FLAGS = '{}';
  process.env.WEBHOOK_DELIVERY_LOG_ENABLED = 'true';
  try {
    const out = await call(token);
    assert.deepEqual([out.status, out.body.error, out.seen], [404, 'not_found', []]);
  } finally { delete process.env.WEBHOOK_DELIVERY_LOG_ENABLED; }
});

test('the alert skips our polling waits, but a repeat within seconds does not ask Crun again', async () => {
  const checks = [];
  const claimed = new Set([JOB]);
  const shared = { claim: async (key) => { const free = !claimed.has(key); claimed.add(key); return free; } };
  const sweep = async ({ onlyJobId }) => { checks.push(onlyJobId); return { applied: 1 }; };
  const args = { cfg: {}, env: { CRUN_API_KEY: 'k', CRUN_ENABLED: 'true' }, r2cfg: {}, sweeps: { crun: [sweep, 'CRUN_API_KEY', 'CRUN_ENABLED'] }, shared };
  const job = { id: JOB, provider: 'crun', state: 'SUBMITTED', created_at: new Date().toISOString() };
  assert.equal(await refreshPolledJob({ job, ...args }), false);
  assert.equal(await refreshPolledJob({ job, ...args, told: true }), true);
  assert.equal(await refreshPolledJob({ job, ...args, told: true }), false);
  assert.deepEqual(checks, [JOB]);
});

test('one job is never checked twice at once, no more than five jobs are, and a check that was cut off frees its place', async () => {
  const started = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const slow = async ({ onlyJobId }) => { started.push(onlyJobId); await gate; return { applied: 1 }; };
  const args = { cfg: {}, env: { CRUN_API_KEY: 'k' }, r2cfg: {}, sweeps: { crun: [slow, 'CRUN_API_KEY'] }, shared: { claim: async () => true }, told: true };
  const job = (n) => ({ id: `${n}${JOB.slice(1)}`, provider: 'crun', state: 'SUBMITTED', created_at: new Date(NOW).toISOString() });
  const held = [1, 1, 2, 3, 4, 5, 6].map((n) => refreshPolledJob({ job: job(n), ...args, now: NOW }));
  const late = refreshPolledJob({ job: job(1), ...args, now: NOW + 121_000 });
  release();
  assert.deepEqual(await Promise.all(held), [true, false, true, true, true, true, false]);
  assert.equal(await late, true);
  assert.equal(started.filter((id) => id === job(1).id).length, 2);
});

test('the address is sent beside the request, never inside the stored inputs, and only when there is one', async () => {
  const job = { job_id: JOB, provider_endpoint: 'crun:google/veo3-1-lite-t2v', inputs: { prompt: 'a fox', duration: 8, resolution: '720p', aspect_ratio: '16:9' } };
  const bodies = [];
  globalThis.fetch = async (_url, init) => { bodies.push(JSON.parse(init.body)); return Response.json({ code: 200, data: { task_id: 'task-1' } }); };
  const send = (callbackUrl) => submitCrunAtBoundary(job, { apiKey: 'crun', cfg: {}, reservationKey: 'r', purpose: 'generic.create', callbackUrl, rpc: async () => ({ ok: true }), submit: submitTask });
  await send('https://veyrnox.test/api/webhook/crun/t');
  await send(null);
  const { callback_url, ...rest } = bodies[0];
  assert.equal(callback_url, 'https://veyrnox.test/api/webhook/crun/t');
  assert.deepEqual(rest, bodies[1]);
  assert.equal('callback_url' in buildRequest({ model: 'google/veo3-1-lite-t2v' }, { ...job.inputs, callback_url: 'https://evil.test' }), false);
});
