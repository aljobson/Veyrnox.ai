import test from 'node:test';
import assert from 'node:assert/strict';
import { TESTER, OTHER, accountHash, TWO, JOB, refs, fourRefs, crunRow, o1Row, publicCredits, network, post, setSwapRoute } from './fixtures/templateSwapRouteHarness.mjs';

const V3 = 'kling-v3-omni-swap-crun', O1 = 'kling-o1-swap-crun';
const v3Row = crunRow(V3, 'crun:kling/v3-omni-r2v', publicCredits);
const ON = { route: 'v3-omni', accounts: [accountHash(TESTER)] };
const spent = net => net.debits.length + net.crun.length + net.fal.length;

test('a named account is charged once, at the shown price, on the v3 row, and only v3 is called', async t => {
  setSwapRoute(t, ON);
  const net = network(t, { rows: [o1Row, v3Row] });
  const res = await post();
  const text = await res.text();
  assert.equal(res.status, 200, text);
  assert.deepEqual(net.debits.map(d => [d.p_model_id, d.p_credits]), [[V3, publicCredits]]);
  assert.deepEqual(net.crun.map(call => [call.model, call.input.reference_video_type, call.input.resolution]), [['kling/v3-omni-r2v', 'base_video', '720p']]);
  assert.equal(net.fal.length, 0);
  assert.doesNotMatch(text, /v3-omni|swap-crun/);
});

test('every other account, and every other setting, is charged and sent on O1 exactly as before', async t => {
  const outcome = async (value, auth) => {
    setSwapRoute(t, value);
    const net = network(t, { rows: [o1Row, v3Row] });
    const res = await post({}, { auth });
    const seen = { status: res.status, body: await res.text(), debit: net.debits.map(d => [d.p_model_id, d.p_credits, Object.keys(d).sort()]), model: net.crun.map(c => [c.model, Object.keys(c.input)]) };
    t.mock.restoreAll();
    return seen;
  };
  const before = await outcome(undefined, OTHER);
  assert.equal(before.debit[0][0], O1);
  for (const [value, auth] of [[ON, OTHER], [{ ...ON, accounts: [] }, TESTER], [{ ...ON, route: 'kling/v3-omni-r2v' }, TESTER], ['v3-omni', TESTER]]) {
    assert.deepEqual(await outcome(value, auth), before, JSON.stringify(value));
  }
});

test('no request field can choose the route', async t => {
  setSwapRoute(t, ON);
  for (const over of [{ model_id: V3 }, { model_id: V3, template_swap: undefined }]) {
    for (const auth of [TESTER, OTHER]) {
      const net = network(t, { rows: [o1Row, v3Row] });
      const res = await post(over, { auth });
      assert.equal(res.status, 404);
      assert.deepEqual(await res.json(), { error: 'model_not_found' });
      assert.equal(spent(net), 0);
      t.mock.restoreAll();
    }
  }
  for (const [n, [over, headers]] of [[{ templateSwapRoute: ON, route: 'v3-omni', auth_id: TESTER, accounts: [OTHER] }], [{}, { 'x-template-swap-route': 'v3-omni' }], [{ inputs: { route: 'v3-omni' } }]].entries()) {
    const net = network(t, { rows: [o1Row, v3Row] });
    await (await post({ ...over, idempotency_key: `field-${n}-key` }, { auth: OTHER, headers })).text();
    assert.ok(!net.debits.some(d => d.p_model_id === V3) && !net.crun.some(c => c.model.includes('v3')), JSON.stringify(over));
    t.mock.restoreAll();
  }
});

test('a v3 row that does not match refuses before any debit; an inactive one runs on O1', async t => {
  t.mock.method(console, 'error', () => {});
  setSwapRoute(t, ON);
  for (const over of [{ credits_5s: publicCredits + 1 }, { provider_endpoint: 'crun:kling/v3' }, { gated_flag: true }]) {
    const net = network(t, { rows: [o1Row, { ...v3Row, ...over }] });
    const res = await post();
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'catalog_lookup_failed' });
    assert.equal(spent(net), 0);
  }
  const net = network(t, { rows: [o1Row, { ...v3Row, active: false }] });
  assert.equal((await post()).status, 200);
  assert.deepEqual([net.debits[0].p_model_id, net.crun[0].model], [O1, 'kling/o1-r2v']);
});

test('a two-person swap is still refused before any debit', async t => {
  setSwapRoute(t, ON);
  const net = network(t, { rows: [o1Row, v3Row] });
  const res = await post({ template_swap: TWO, references: fourRefs });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'template_swap_people_unsupported' });
  assert.equal(spent(net), 0);
});

test('a refused v3 job is refunded once and never tried on another model; an unclear one is not refunded', async t => {
  t.mock.method(console, 'error', () => {});
  setSwapRoute(t, ON);
  for (const [status, refunds] of [[422, 1], [500, 0]]) {
    const net = network(t, { rows: [o1Row, v3Row], crun: () => Response.json({ code: status, message: 'no' }, { status }) });
    await post({ idempotency_key: `v3-fails-${status}` });
    assert.deepEqual([net.debits.length, net.crun.length, net.fal.length, net.refunds.length], [1, 1, 0, refunds]);
    assert.equal(net.crun[0].model, 'kling/v3-omni-r2v');
  }
});

test('a retry keeps the model the job was made on when the setting changes either way', async t => {
  const stored = new Map();
  setSwapRoute(t, ON);
  let net = network(t, { rows: [o1Row, v3Row], stored });
  assert.equal((await post({ idempotency_key: 'made-on-v3' })).status, 200);
  setSwapRoute(t, undefined);
  assert.equal((await post({ idempotency_key: 'made-on-o1' })).status, 200);
  assert.deepEqual([...stored.values()].map(job => job.model), [V3, O1]);
  net = network(t, { rows: [o1Row], stored });
  assert.deepEqual(await (await post({ idempotency_key: 'made-on-v3' })).json(), { job_id: JOB, idempotent: true });
  setSwapRoute(t, ON);
  net = network(t, { rows: [o1Row, v3Row], stored });
  assert.deepEqual(await (await post({ idempotency_key: 'made-on-o1' })).json(), { job_id: JOB, idempotent: true });
  assert.equal(spent(net), 0);
  const changed = await post({ idempotency_key: 'made-on-v3', references: [...refs].reverse() });
  assert.equal(changed.status, 409);
  assert.equal(spent(net), 0);
});
