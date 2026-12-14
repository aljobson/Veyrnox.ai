import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { finishGenerationSubmit } = await import('../lib/generationProviderSubmit.js');
const { refusedSubmitEvidence, taskReadEvidence } = await import('../lib/unknownSubmitEvidence.js');
const { providerFor } = await import('../packages/provider-sdk/registry.js');
const { capabilityFor } = await import('../lib/modelCapabilities.js');
const { runtimeDeps } = await import('../lib/autoShortRuntime.js');
const fal = await import('../packages/adapters/fal.js');
const kie = await import('../packages/adapters/kie.js');
const openrouter = await import('../packages/adapters/openrouter.js');

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' };
const HOST = 'https://veyrnox.test';
const ENDPOINTS = { fal: 'fal-ai/flux-2-pro', kie: 'market:google/nano-banana', openrouter: 'bytedance/seedance-2.0-fast' };
// Every place where one of the three suppliers puts its own words.
const REPLY = { code: 422, msg: 'PRIVATE REPLY', detail: 'PRIVATE REPLY', error: { message: 'PRIVATE REPLY' } };

/** One order through the real adapter, with a stubbed supplier and database. */
async function order(t, provider, supplier, inputs = { prompt: 'PRIVATE PROMPT' }) {
  const logs = []; const calls = []; let sent = 0;
  t.mock.method(console, 'error', (...args) => { logs.push(args.map(String).join(' ')); });
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    const url = new URL(target);
    if (url.hostname !== 'db.test') { sent += 1; return supplier(); }
    calls.push(url.pathname.split('/').at(-1));
    return Response.json({ ok: true });
  });
  const record = capabilityFor(ENDPOINTS[provider]) || {};
  const response = await finishGenerationSubmit({ jobId: 'job-1', userId: 'user', credits: 4,
    modelRow: { id: 'fixture', provider, provider_endpoint: ENDPOINTS[provider] }, ownRoute: null, offerRoutes: [], rawKeys: [], rawAssets: [], record,
    modelInputs: inputs, storedInputs: inputs, publicHost: HOST, sources: {},
    provider: providerFor(provider), providerKey: 'PRIVATE KEY', balanceAfter: 100, debit: {} }, cfg);
  const body = await response.json();
  t.mock.restoreAll();
  return { status: response.status, body, calls, logs, sent };
}
/** Our own lines: Node can print a warning through the same function. */
const ours = (logs) => logs.filter((l) => !l.startsWith('(node:'));
const line = (logs) => {
  const found = logs.filter((l) => l.startsWith('[generations] provider submit failed: '));
  assert.equal(found.length, 1);
  return found[0].replace('[generations] provider submit failed: ', '');
};

for (const [provider, bodyCode] of [['fal', null], ['kie', 422], ['openrouter', null]]) {
  test(`${provider}: a refused order logs its job, status and reason, never the reply`, async (t) => {
    const out = await order(t, provider, () => Response.json(REPLY, { status: 422 }));
    assert.equal(out.sent, 1);
    assert.doesNotMatch(out.logs.join('\n'), /private/i);
    const [servedBy, jobId, json] = line(out.logs).split(' ');
    const evidence = JSON.parse(json);
    assert.deepEqual([servedBy, jobId, evidence.http_status, evidence.body_code], [provider, 'job-1', 422, bodyCode]);
    assert.match(evidence.reason_code, /^provider_[a-z_]+$/);
    // The refund and the customer's reply are the same as before.
    assert.deepEqual(out.calls, ['job_submit_rejected', 'ledger_refund']);
    assert.doesNotMatch(JSON.stringify(out.body), /private/i);
  });

  test(`${provider}: a lost connection logs no exception text`, async (t) => {
    const out = await order(t, provider, () => { throw new Error('PRIVATE REPLY'); });
    assert.equal(out.status, 503);
    assert.doesNotMatch(out.logs.join('\n'), /private/i);
    assert.match(out.logs.join('\n'), /provider_unreachable/);
  });
}

test('fal adapter lines name the job, endpoint, status and a fixed reason; the returned error is unchanged', async (t) => {
  const logs = [];
  const job = { job_id: 'job-1', provider_endpoint: ENDPOINTS.fal, inputs: { prompt: 'PRIVATE PROMPT' } };
  const settings = { falKey: 'PRIVATE KEY', webhookBaseUrl: `${HOST}/api/webhook/fal` };
  t.mock.method(console, 'error', (...args) => { logs.push(args.map(String).join(' ')); });
  const refused = await fal.submitJob(job, settings, async () => new Response('PRIVATE REPLY', { status: 422 }));
  const lost = await fal.submitJob(job, settings, async () => { throw new Error('PRIVATE REPLY'); });
  await fal.submitJob(job, { ...settings, timeoutMs: 5 }, (_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  await fal.submitJob(job, settings, async () => new Response('PRIVATE REPLY'));
  await fal.submitJob(job, settings, async () => Response.json({ detail: 'PRIVATE REPLY' }));
  assert.deepEqual(ours(logs), [
    `fal submit non-ok: job-1 ${ENDPOINTS.fal} 422 upstream_error`,
    `fal submit transport error: job-1 ${ENDPOINTS.fal} provider_unreachable`,
    `fal submit transport error: job-1 ${ENDPOINTS.fal} provider_timeout`,
    `fal submit returned non-JSON: job-1 ${ENDPOINTS.fal}`,
    `fal submit missing request_id: job-1 ${ENDPOINTS.fal}`,
  ]);
  // The refusal classifier and the supplier failover read these strings.
  assert.deepEqual([refused.error, lost.error], ['fal 422: PRIVATE REPLY', 'transport: PRIVATE REPLY']);
});

test('a refusal keeps enough to find the fault', () => {
  for (const [result, errorCode, reason, status, code] of [
    [{ error: 'fal 401: PRIVATE REPLY' }, null, 'provider_refused', 401, null],
    [{ error: 'fal 422: PRIVATE REPLY' }, 'provider_moderation', 'provider_moderation', 422, null],
    [{ error: 'kie 200/402: PRIVATE REPLY' }, 'provider_payment_required', 'provider_payment_required', 200, 402],
    [{ error: 'openrouter 404: PRIVATE REPLY' }, 'provider_model_unavailable', 'provider_model_unavailable', 404, null],
    [{ error: 'inputs_invalid:aspect_ratio' }, 'provider_request_invalid', 'inputs_invalid:aspect_ratio', null, null],
    [{ error: 'duration_not_supported' }, null, 'duration_not_supported', null, null],
    [{ error: 'provider_not_configured' }, 'submit_config_invalid', 'provider_not_configured', null, null],
    [{ error: 'callbackUrl must be https' }, null, 'submit_config_invalid', null, null],
    // The customer chose this name, so it stays out.
    [{ error: 'inputs_key_not_allowed:private_name' }, null, 'inputs_key_not_allowed', null, null],
    [{ error: 'inputs_invalid:PRIVATE REPLY' }, null, 'inputs_invalid', null, null],
    [{ error: 'PRIVATE REPLY' }, 'PRIVATE REPLY', 'provider_unspecified', null, null],
    [undefined, undefined, 'provider_unspecified', null, null],
  ]) {
    assert.deepEqual(refusedSubmitEvidence(result, errorCode), { reason_code: reason, http_status: status, body_code: code }, JSON.stringify(result));
  }
});

test('a task that cannot be read back logs its status and reason only', async (t) => {
  const read = async (call, supplier) => {
    t.mock.method(globalThis, 'fetch', async () => supplier());
    const { error } = await call();
    t.mock.restoreAll();
    return taskReadEvidence(error);
  };
  const viaKie = () => kie.fetchTask(ENDPOINTS.kie, 'task-1', { apiKey: 'k' });
  const viaOpenrouter = () => openrouter.fetchVideo('task-1', { apiKey: 'k' });
  assert.deepEqual(await read(viaKie, () => Response.json({ code: 500, msg: 'PRIVATE REPLY' }, { status: 502 })),
    { reason_code: 'provider_unreachable', http_status: 502, body_code: 500 });
  assert.deepEqual(await read(viaKie, () => Response.json({ code: 'PRIVATE REPLY' })),
    { reason_code: 'provider_unspecified', http_status: 200, body_code: null });
  assert.deepEqual(await read(viaOpenrouter, () => new Response('PRIVATE REPLY', { status: 503 })),
    { reason_code: 'provider_unreachable', http_status: 503, body_code: null });
  for (const call of [viaKie, viaOpenrouter]) {
    assert.deepEqual(await read(call, () => { throw new Error('PRIVATE REPLY'); }),
      { reason_code: 'provider_unreachable', http_status: null, body_code: null });
  }
});

test('an unreadable script reply logs the kind of fault, not a piece of the reply', async (t) => {
  const logs = [];
  t.mock.method(console, 'error', (...args) => { logs.push(args.map(String).join(' ')); });
  t.mock.method(globalThis, 'fetch', async () => new Response('PRIVATE REPLY'));
  const { chat } = runtimeDeps({ openrouterKey: 'PRIVATE KEY' });
  assert.deepEqual(await chat({ messages: [] }), { ok: false, error: 'transport' });
  assert.deepEqual(ours(logs), ['[auto-short] script request failed: SyntaxError']);
});
