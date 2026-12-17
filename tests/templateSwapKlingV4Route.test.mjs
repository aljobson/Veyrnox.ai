import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, TWO, TESTER, OTHER, accountHash, JOB, refs, fourRefs, crunRow, o1Row, publicCredits, network, post, setSwapRoute } from './fixtures/templateSwapRouteHarness.mjs';
import { source } from './fixtures/templateSwapClips.mjs';
const { GET } = await import('../app/api/v1/template-swaps/[id]/offer/route.js');

const V4 = 'kling-v4-swap-crun', O1 = 'kling-o1-swap-crun';
const v4Row = crunRow(V4, 'crun:kling/v4-r2v', 255);
const ON = { route: 'v4', accounts: [accountHash(TESTER)] };
const five = { seconds: 5, videoSeconds: 5 };
const spent = net => net.debits.length + net.crun.length + net.fal.length;
const offer = (id = ID, auth = TESTER) => GET(new Request(`https://veyrnox.test/api/v1/template-swaps/${id}/offer`, { headers: auth ? { 'x-veyrnox-auth-id': auth } : {} }), { params: Promise.resolve({ id }) });

test('the shown price, the debit and the row are all 255 for a named account', async t => {
  setSwapRoute(t, ON);
  const net = network(t, { rows: [o1Row, v4Row], clip: five });
  const shown = await offer(), text = await shown.text();
  assert.equal(shown.status, 200, text);
  assert.match(shown.headers.get('cache-control'), /private, no-store/);
  assert.doesNotMatch(text, /v4|crun/);
  const template = JSON.parse(text).offer;
  assert.deepEqual([template.id, template.model, template.credits, template.durationSeconds], [ID, 'kling-o1-reference', 255, 5]);
  assert.equal(spent(net), 0);
  const res = await post({ max_charge_credits: template.credits }), body = await res.text();
  assert.equal(res.status, 200, body);
  assert.deepEqual(net.debits.map(d => [d.p_model_id, d.p_credits]), [[V4, 255]]);
  assert.deepEqual(net.crun.map(c => [c.model, c.input.duration, c.input.resolution, c.input.audio, c.input.elements.length]), [['kling/v4-r2v', 5, '720p', false, 1]]);
  // The template's own clip and this person's photos, in order, are what Crun receives.
  const path = url => new URL(url).pathname.replace('/test/', '');
  assert.deepEqual([net.crun[0].input.video_urls.map(path), net.crun[0].input.elements[0].image_urls.map(path)], [[source.key], refs.map(ref => `jobs/${ref.asset_id}/output.png`)]);
  assert.ok(['1:1', '16:9', '9:16'].includes(net.crun[0].input.aspect_ratio));
  assert.equal(net.fal.length, 0);
  assert.doesNotMatch(body, /v4|swap-crun/);
});

test('v4 never charges 255 to a screen that showed another price, or none', async t => {
  setSwapRoute(t, ON);
  const net = network(t, { rows: [o1Row, v4Row], clip: five });
  const old = await post({ max_charge_credits: publicCredits });
  assert.equal(old.status, 409);
  assert.deepEqual(await old.json(), { error: 'price_changed', expected_credits: 255, max_charge_credits: publicCredits });
  const none = await post({ idempotency_key: 'no-price-key' });
  assert.equal(none.status, 400);
  assert.deepEqual(await none.json(), { error: 'confirmed_credits_required' });
  assert.equal(spent(net), 0);
});

test('with the charge ceiling on, a confirmed v4 price is still compared; O1 keeps the ceiling rule', async t => {
  process.env.MAX_CHARGE_ENABLED = 'true';
  t.after(() => { process.env.MAX_CHARGE_ENABLED = 'false'; });
  setSwapRoute(t, ON);
  const net = network(t, { rows: [o1Row, v4Row], clip: five });
  const old = await post({ confirmed_credits: 203, max_charge_credits: 255 });
  assert.equal(old.status, 409);
  assert.deepEqual(await old.json(), { error: 'credit_confirmation_mismatch', confirmed_credits: 203, expected_credits: 255 });
  assert.equal(spent(net), 0);
  for (const [n, price] of [{ confirmed_credits: 255, max_charge_credits: 255 }, { max_charge_credits: 255 }].entries()) {
    const res = await post({ ...price, idempotency_key: `ceiling-${n}-key` });
    assert.equal(res.status, 200, await res.text());
    assert.deepEqual([net.debits.at(-1).p_model_id, net.debits.at(-1).p_credits, net.debits.length, net.crun.length], [V4, 255, n + 1, n + 1]);
  }
  const o1 = await post({ confirmed_credits: publicCredits - 1, max_charge_credits: publicCredits, idempotency_key: 'ceiling-o1-key' }, { auth: OTHER });
  assert.equal(o1.status, 200, await o1.text());
  assert.deepEqual([net.debits.at(-1).p_model_id, net.debits.at(-1).p_credits], [O1, publicCredits]);
});

test('a clip over 5.00 s is refused before any debit, and is not offered', async t => {
  setSwapRoute(t, ON);
  for (const clip of [{ seconds: 5.01, videoSeconds: 5 }, { seconds: 5, videoSeconds: 5.04 }]) {
    const net = network(t, { rows: [o1Row, v4Row], clip });
    const res = await post({ max_charge_credits: 255 });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'source_too_long' });
    assert.equal((await offer()).status, 404);
    assert.equal(spent(net), 0);
  }
});

test('every other account keeps O1, the public price and no offer of its own', async t => {
  for (const [value, auth] of [[undefined, TESTER], [ON, OTHER], [{ ...ON, accounts: [] }, TESTER], ['v4', TESTER]]) {
    setSwapRoute(t, value);
    const net = network(t, { rows: [o1Row, v4Row] });
    const before = globalThis.fetch.mock.callCount();
    const shown = await offer(ID, auth);
    assert.deepEqual([shown.status, await shown.json()], [200, { offer: null }]);
    assert.equal(globalThis.fetch.mock.callCount(), before, 'no database or storage read');
    assert.equal((await post({ idempotency_key: `else-${auth.slice(0, 4)}-key` }, { auth })).status, 200);
    assert.deepEqual([net.debits[0].p_model_id, net.debits[0].p_credits, net.crun[0].model], [O1, publicCredits, 'kling/o1-r2v']);
    t.mock.restoreAll();
  }
});

test('the offer route needs a signed-in caller, a live template and a readable row', async t => {
  t.mock.method(console, 'error', () => {});
  setSwapRoute(t, ON);
  network(t, { rows: [o1Row, v4Row], clip: five });
  assert.equal((await offer(ID, null)).status, 401);
  assert.equal((await offer('not-a-template')).status, 404);
  network(t, { rows: [o1Row, { ...v4Row, credits_5s: 254 }], clip: five });
  assert.equal((await offer()).status, 503);
  network(t, { rows: [o1Row, { ...v4Row, active: false }], clip: five });
  assert.equal((await (await offer()).json()).offer.credits, publicCredits, 'an inactive row shows and charges the O1 price');
});

test('a v4 row that does not match refuses; two people are still refused', async t => {
  t.mock.method(console, 'error', () => {});
  setSwapRoute(t, ON);
  let net = network(t, { rows: [o1Row, { ...v4Row, credits_5s: publicCredits }], clip: five });
  assert.equal((await post({ max_charge_credits: 255 })).status, 502);
  assert.equal(spent(net), 0);
  net = network(t, { rows: [o1Row, v4Row], clip: five });
  const two = await post({ template_swap: TWO, references: fourRefs, max_charge_credits: 255 });
  assert.deepEqual([two.status, await two.json()], [400, { error: 'template_swap_people_unsupported' }]);
  assert.equal(spent(net), 0);
});

test('a refused v4 job is refunded once, never tried elsewhere; a retry returns the same job', async t => {
  t.mock.method(console, 'error', () => {});
  setSwapRoute(t, ON);
  let net = network(t, { rows: [o1Row, v4Row], clip: five, crun: () => Response.json({ code: 422, message: 'no' }, { status: 422 }) });
  await post({ idempotency_key: 'v4-fails-key', max_charge_credits: 255 });
  assert.deepEqual([net.debits.length, net.crun.length, net.fal.length, net.refunds.length], [1, 1, 0, 1]);
  const stored = new Map();
  net = network(t, { rows: [o1Row, v4Row], clip: five, stored });
  assert.equal((await post({ idempotency_key: 'made-on-v4', max_charge_credits: 255 })).status, 200);
  assert.ok(stored.get('made-on-v4').inputs.aspect_ratio);
  setSwapRoute(t, undefined);
  net = network(t, { rows: [o1Row], clip: five, stored });
  assert.deepEqual(await (await post({ idempotency_key: 'made-on-v4', max_charge_credits: 255 })).json(), { job_id: JOB, idempotent: true });
  assert.equal((await post({ idempotency_key: 'made-on-v4', references: [...refs].reverse() })).status, 409);
  assert.equal(spent(net), 0);
});

test('a client frame shape never reaches the supplier', async t => {
  setSwapRoute(t, ON);
  const net = network(t, { rows: [o1Row, v4Row], clip: { ...five, width: 720, height: 1280 } });
  const res = await post({ idempotency_key: 'shape-key-1', inputs: { aspect_ratio: '16:9' }, max_charge_credits: 255 });
  assert.ok(res.status === 400 || net.crun[0].input.aspect_ratio === '9:16', String(res.status));
});

test('a request that names either private row gets 404 and charges nothing, although both rows are active', async t => {
  const rows = [o1Row, v4Row, crunRow('kling-v3-omni-swap-crun', 'crun:kling/v3-omni-r2v', publicCredits)];
  for (const route of [undefined, 'v4', 'v3-omni']) {
    setSwapRoute(t, route && { ...ON, route });
    for (const model_id of [V4, 'kling-v3-omni-swap-crun']) for (const auth of [TESTER, OTHER]) for (const over of [{}, { template_swap: undefined }, { template_swap: undefined, references: [] }]) {
      const net = network(t, { rows, clip: five });
      const res = await post({ model_id, max_charge_credits: 255, ...over }, { auth });
      assert.deepEqual([res.status, await res.json(), spent(net)], [404, { error: 'model_not_found' }, 0], JSON.stringify({ model_id, over }));
      t.mock.restoreAll();
    }
  }
});

test('a raw account id in the setting is off: that account is charged and sent on O1', async t => {
  for (const accounts of [[TESTER], [accountHash(TESTER), TESTER]]) {
    setSwapRoute(t, { ...ON, accounts });
    const net = network(t, { rows: [o1Row, v4Row] });
    assert.equal((await post({ idempotency_key: `raw-${accounts.length}-key` })).status, 200);
    assert.deepEqual([net.debits[0].p_model_id, net.debits[0].p_credits, net.crun[0].model], [O1, publicCredits, 'kling/o1-r2v']);
    assert.deepEqual(await (await offer()).json(), { offer: null });
    t.mock.restoreAll();
  }
});

test('with supplier routes on, a standby route still sends the job once, to v4', async t => {
  t.mock.method(console, 'warn', () => {});
  process.env.SUPPLIER_ROUTES_ENABLED = 'true';
  t.after(() => { process.env.SUPPLIER_ROUTES_ENABLED = 'false'; });
  setSwapRoute(t, ON);
  const routes = [{ id: 'r-v4', supplier: 'crun', endpoint: 'crun:kling/v4-r2v', priority: 1, state: 'standby', provenance: 'licensed_reseller', parity_record: 'docs', cost_per_unit: 0.8252, cost_unit: 'per_second', billing_seconds: 5 }];
  const net = network(t, { rows: [o1Row, v4Row], clip: five, routes });
  assert.equal((await post({ idempotency_key: 'standby-key', max_charge_credits: 255 })).status, 200);
  assert.deepEqual([net.debits.length, net.debits[0].p_credits, net.crun.map(c => c.model), net.fal.length, net.refunds.length], [1, 255, ['kling/v4-r2v'], 0, 0]);
});
