import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, PEOPLE_ID, asset, four, network, post, get, V4_ID, O1_PRIVATE_ID, catalogRows } from './fixtures/templateSwapRouteHarness.mjs';
import { source as fixtureSource } from './fixtures/templateSwapClips.mjs';
import { sweepCrun } from '../lib/crunSweep.js';
import { TEMPLATE_SWAP_CRUN_V3_MODEL, TEMPLATE_SWAP_CRUN_V3_ENDPOINT } from '../lib/privateModelIds.js';

// Route-level coverage for the keyed swap contract (KLING-V4-DEFAULT-01): the price shown, the price confirmed and the price
// debited are one number from the row that runs the job. Harness shared with the other template-swap route tests.
const ROLE = 'the main character';
const two = [asset(5), asset(6)];
const keyOn = (t, flags = { templateSwapOptions: true }) => {
  process.env.APP_RUNTIME_FLAGS = JSON.stringify(flags);
  t.after(() => { delete process.env.APP_RUNTIME_FLAGS; });
};
const setEnv = (t, name, value) => {
  const before = process.env[name];
  process.env[name] = value;
  t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
};
const v4Post = (over = {}) => post({ references: two, idempotency_key: 'v4-key-test', swap_option: 'v4', confirmed_credits: 255, ...over });
const json = async res => res.clone().json();

test('shown, confirmed and charged price agree: Kling 4.0 is first and default at 255, Kling O1 second at 203', async t => {
  keyOn(t); const net = network(t);
  // D10: the website asks for the options with options=1; the phone's answer carries none.
  const shown = await json(await get(ID, true, '&options=1'));
  assert.deepEqual(shown.options, [
    { key: 'v4', name: 'Kling 4.0', credits: 255, default: true },
    { key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: false },
  ]);
  const res = await v4Post();
  assert.equal(res.status, 200, JSON.stringify(await json(res)));
  assert.equal(net.debits.length, 1); assert.equal(net.debits[0].p_credits, 255); assert.equal(net.debits[0].p_model_id, V4_ID);
  assert.equal(net.submits.length, 1, 'the standby route sends once');
  assert.equal(net.targets.length, 1); assert.ok(net.targets[0].startsWith('api.crun.ai/'), net.targets[0]);
});

test('no key or key o1 stays on Kling O1 at 203, shown and charged', async t => {
  keyOn(t); const net = network(t);
  assert.equal((await json(await get(ID, true, '&options=1'))).options[1].credits, 203);
  const res = await post({ references: two, idempotency_key: 'o1-key-test', swap_option: 'o1', confirmed_credits: 203 });
  assert.equal(res.status, 200, JSON.stringify(await json(res)));
  assert.equal(net.debits[0].p_credits, 203); assert.equal(net.debits[0].p_model_id, O1_PRIVATE_ID);
});

test('255 is never charged to a screen that showed another price or none', async t => {
  keyOn(t); const net = network(t);
  assert.deepEqual(await json(await v4Post({ confirmed_credits: 203 })), { error: 'credit_confirmation_mismatch', confirmed_credits: 203, expected_credits: 255 });
  assert.deepEqual(await json(await v4Post({ confirmed_credits: undefined })), { error: 'confirmed_credits_required' });
  assert.equal(net.debits.length, 0); assert.equal(net.submits.length, 0);
});

test('MAX_CHARGE on and off give the same answer: a client ceiling below 255 is refused before debit, 255 runs at 255', async t => {
  keyOn(t);
  for (const flag of ['true', 'false']) {
    setEnv(t, 'MAX_CHARGE_ENABLED', flag); const net = network(t);
    assert.deepEqual(await json(await v4Post({ max_charge_credits: 200 })), { error: 'price_changed', expected_credits: 255, max_charge_credits: 200 }, `flag ${flag}`);
    assert.equal(net.debits.length, 0, `flag ${flag}`);
    assert.equal((await v4Post({ max_charge_credits: 255, idempotency_key: `v4-ceiling-${flag}` })).status, 200, `flag ${flag}`);
    assert.equal(net.debits[0].p_credits, 255, `flag ${flag}`);
  }
});

test('a clip over 5.00 s is refused for v4 before debit, and O1 still runs on it', async t => {
  keyOn(t); const net = network(t, { manifest: { [ID]: { ...fixtureSource, seconds: 5.01, videoSeconds: 5.01 } } });
  const refused = await v4Post();
  assert.equal(refused.status, 400);
  assert.deepEqual(await json(refused), { error: 'model_key_unavailable' });
  assert.equal(net.debits.length, 0); assert.equal(net.submits.length, 0);
  assert.equal((await post({ references: two, idempotency_key: 'long-o1-clip', swap_option: 'o1', confirmed_credits: 203 })).status, 200);
});

test('a two-person clip is refused for v4 before debit', async t => {
  keyOn(t, { templateSwapOptions: true, templateSwapPeople: true }); const net = network(t, { manifest: { [PEOPLE_ID]: { ...fixtureSource, key: `template-swap-clips/${PEOPLE_ID}/${'a'.repeat(64)}.mp4` } } });
  const refused = await v4Post({ template_swap: PEOPLE_ID, references: four });
  assert.equal(refused.status, 400);
  assert.deepEqual(await json(refused), { error: 'model_key_unavailable' });
  assert.equal(net.debits.length, 0); assert.equal(net.submits.length, 0);
});

test('an unmatched or inactive v4 row is refused before debit', async t => {
  keyOn(t);
  const inactive = network(t, { inactive: [V4_ID] });
  assert.equal((await v4Post()).status, 400); assert.deepEqual(await json(await v4Post({ idempotency_key: 'unmatched-again' })), { error: 'model_key_unavailable' });
  assert.equal(inactive.debits.length, 0);
  const missing = network(t, { catalog: catalogRows({}).filter(r => r.id !== V4_ID) });
  assert.deepEqual(await json(await v4Post({ idempotency_key: 'missing-v4-row' })), { error: 'model_key_unavailable' });
  assert.equal(missing.debits.length, 0);
});

test('a refused v4 job is refunded once and is never sent to another model', async t => {
  keyOn(t); const net = network(t, { providerFailure: true });
  await v4Post();
  assert.equal(net.refunds.length, 1);
  assert.equal(net.submits.length, 1);
  assert.ok(net.targets.every(target => target.startsWith('api.crun.ai/')), net.targets.join(', '));
});

test('an unclear v4 job (no answer from the provider) is not refunded', async t => {
  keyOn(t); const net = network(t, { providerUnclear: true });
  await v4Post();
  assert.equal(net.refunds.length, 0);
  assert.equal(net.debits.length, 1);
});

test('a retry returns the same v4 job and is neither charged nor sent again', async t => {
  keyOn(t); const net = network(t);
  assert.equal((await v4Post()).status, 200);
  const again = await v4Post();
  assert.equal(again.status, 200); assert.equal((await json(again)).idempotent, true);
  assert.equal(net.charges(), 1); assert.equal(net.submits.length, 1);
});

test('a request naming a private model row gets 404', async t => {
  keyOn(t); const net = network(t);
  assert.equal((await post({ model_id: V4_ID, template_swap: undefined, idempotency_key: 'private-v4' })).status, 404);
  assert.equal((await post({ model_id: O1_PRIVATE_ID, template_swap: undefined, idempotency_key: 'private-o1' })).status, 404);
  assert.equal(net.debits.length, 0);
});

test('switch off: the answers are the base answers and the v4 key is refused before any debit', async t => {
  const net = network(t);
  assert.deepEqual(await json(await get(ID)), { id: ID, model: 'kling-o1-reference', credits: 203, durationSeconds: 5, role: ROLE, images: 2 });
  assert.deepEqual(await json(await v4Post({ confirmed_credits: undefined })), { error: 'model_key_unavailable' });
  assert.equal(net.debits.length, 0); assert.equal(net.submits.length, 0);
});

test('switch off: invalid swap_option keys are refused before any debit, while absent and o1 still run at 203 (SEC-KV4-1)', async t => {
  const net = network(t);
  for (const [index, bad] of ['V4', 'v3', '', null, 5].entries()) {
    const res = await post({ references: two, idempotency_key: `off-bad-key-${index}`, swap_option: bad });
    assert.equal(res.status, 400, `bad key ${JSON.stringify(bad)}`);
    assert.deepEqual(await json(res), { error: 'model_key_invalid' }, `bad key ${JSON.stringify(bad)}`);
  }
  assert.equal(net.debits.length, 0); assert.equal(net.submits.length, 0);
  const absent = await post({ references: two, idempotency_key: 'off-absent-key' });
  assert.equal(absent.status, 200, JSON.stringify(await json(absent)));
  const o1 = await post({ references: two, idempotency_key: 'off-o1-key', swap_option: 'o1' });
  assert.equal(o1.status, 200, JSON.stringify(await json(o1)));
  assert.deepEqual(net.debits.map(d => [d.p_credits, d.p_model_id]), [[203, O1_PRIVATE_ID], [203, O1_PRIVATE_ID]]);
  assert.equal(net.submits.length, 2);
});

test('switch off after a charged v4 job: its retry still answers the same job, and a new v4 request is refused before any debit (D8)', async t => {
  keyOn(t); const net = network(t);
  assert.equal((await v4Post()).status, 200);
  process.env.APP_RUNTIME_FLAGS = JSON.stringify({});
  const again = await v4Post();
  assert.equal(again.status, 200, JSON.stringify(await json(again)));
  assert.equal((await json(again)).idempotent, true);
  assert.equal(net.charges(), 1); assert.equal(net.submits.length, 1);
  assert.deepEqual(await json(await v4Post({ idempotency_key: 'v4-after-switch-off' })), { error: 'model_key_unavailable' });
  assert.equal(net.charges(), 1); assert.equal(net.debits.length, 1); assert.equal(net.submits.length, 1);
});

// Existing v3 swap jobs (the Crun row served before the model key) are settled by the shared Crun sweep, unchanged by this PR.
const withSweepRows = async (rows, route, run) => {
  const real = globalThis.fetch;
  globalThis.fetch = async url => Response.json(new URL(url).pathname.endsWith('/model_routes') ? [route] : rows);
  try { await run(); } finally { globalThis.fetch = real; }
};
test('existing v3 swap jobs still poll, finish and refund through the shared Crun sweep', async () => {
  const route = { model_id: TEMPLATE_SWAP_CRUN_V3_MODEL, endpoint: TEMPLATE_SWAP_CRUN_V3_ENDPOINT };
  const now = new Date('2026-12-17T12:00:00Z');
  const job = id => ({ id, user_id: 'owner', model_id: TEMPLATE_SWAP_CRUN_V3_MODEL, credits: 203, state: 'SUBMITTED', provider_job_id: `task-${id}`, created_at: new Date(+now - 60000).toISOString() });
  const seen = [];
  await withSweepRows([job('done'), job('refused')], route, async () => {
    const out = await sweepCrun({ cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test-service' }, r2cfg: { accountId: 'acc', accessKeyId: 'key', secretAccessKey: 'secret', bucket: 'bucket' },
      apiKey: 'test-key', now, pace: async () => true,
      read: async id => (id === 'task-refused' ? { ok: true, state: 'fail', errorCode: 'provider_input_rejected' } : { ok: true, state: 'success', outputUrl: 'https://tempfile.mediaoss.bar/done.mp4' }),
      complete: async x => { seen.push([x.job.id, x.job.credits, x.outcome.state]); return { status: 200, body: { ok: true } }; } });
    assert.deepEqual(out, { checked: 2, applied: 2, pending: 0, errors: 0 });
  });
  assert.deepEqual(seen, [['done', 203, 'success'], ['refused', 203, 'fail']]);
});
