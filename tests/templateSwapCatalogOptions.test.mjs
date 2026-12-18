import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, PEOPLE_ID, network, get, list } from './fixtures/templateSwapRouteHarness.mjs';
import { source as fixtureSource } from './fixtures/templateSwapClips.mjs';
// Loaded after the harness: a static import of these modules would load the clip pin before the harness's loader hook is registered.
const { loadTemplateSwapRow } = await import('../lib/templateSwapClipGate.js');
const { TEMPLATE_SWAP_CRUN_V4_MODEL } = await import('../lib/privateModelIds.js');
const { parseTemplateSwapPrices } = await import('../app/veyrnox/_lib/templateSwapOffer.js');
const { swapRequest } = await import('../app/veyrnox/_lib/templateSwapClient.mjs');

// KLING-V4-DEFAULT-01 (D5, D6): the public list answer, the app's parser, and the number of catalog reads per list.
const O1 = 'kling-o1-reference';
const OPTIONS = [
  { key: 'v4', name: 'Kling 4.0', credits: 255, default: true },
  { key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: false },
];
const json = async res => res.clone().json();
const keyOn = (t, flags) => {
  process.env.APP_RUNTIME_FLAGS = JSON.stringify(flags);
  t.after(() => { delete process.env.APP_RUNTIME_FLAGS; });
};
const serve = (t, flags) => { keyOn(t, flags); return network(t); };

test('D5: the list without options is the base answer (credits 203, model, no options), even with the options switch on', async t => {
  serve(t, { templateSwapOptions: true });
  assert.deepEqual(await json(await list('template_swaps=1')), { items: [{ id: ID, credits: 203, model: O1 }] });
});

test('D5: options=1 adds the option list for the website and keeps credits at the O1 price the app is charged', async t => {
  serve(t, { templateSwapOptions: true });
  assert.deepEqual(await json(await list('template_swaps=1&options=1')), { items: [{ id: ID, credits: 203, model: O1, options: OPTIONS }] });
});

test('D5: options=1 with the options switch off is the base answer', async t => {
  serve(t, {});
  assert.deepEqual(await json(await list('template_swaps=1&options=1')), { items: [{ id: ID, credits: 203, model: O1 }] });
});

test('D5: the app parser reads a base item as before; the website parser reads the selected option', () => {
  const base = { items: [{ id: ID, credits: 203, model: O1 }] };
  assert.deepEqual([...parseTemplateSwapPrices(base)], [[ID, { credits: 203, model: O1 }]]);
  const listed = { items: [{ id: ID, credits: 203, model: O1, options: OPTIONS }] };
  assert.deepEqual(parseTemplateSwapPrices(listed).get(ID), { credits: 255, model: O1, name: 'Kling 4.0' });
});

// D6: every clip's option list is built from the manifest and catalog already read. The only extra read is the v4 row.
const hash = i => i.toString(16).padStart(64, '0');
const clips = n => {
  const ids = Array.from({ length: n }, (_, i) => `swap-clip-${i}`);
  const manifest = Object.fromEntries(ids.map((id, i) => [id, { role: 'the main character', key: `template-swap-clips/${id}/${hash(i + 1)}.mp4`, version: 'v1', sha256: hash(i + 1),
    seconds: 5, videoSeconds: 5, width: 720, height: 1280, contentType: 'video/mp4', sizeBytes: 1000, frameRate: 24 }]));
  return { ids, manifest };
};
const publicRow = { id: O1, provider: 'fal', provider_endpoint: 'fal-ai/kling-video/o1/video-to-video/reference', modality: 'video-to-video', credits_5s: 203, active: true, gated_flag: false };
const v4Row = { id: TEMPLATE_SWAP_CRUN_V4_MODEL, provider: 'crun', provider_endpoint: 'crun:kling/v4-r2v', modality: 'video-to-video', credits_5s: 255, active: true, gated_flag: false };
const reader = () => {
  const calls = [];
  const read = async (table, { filter }) => { calls.push(`${table}:${filter}`); return filter.includes(TEMPLATE_SWAP_CRUN_V4_MODEL) ? [v4Row] : [publicRow]; };
  return { calls, read };
};
const env = flags => ({ MULTI_REFERENCE_ENABLED: 'true', TEMPLATE_SWAP_CLIP_ENABLED: 'true', ...(flags ? { APP_RUNTIME_FLAGS: JSON.stringify(flags) } : {}) });

test('D6: the number of catalog reads does not grow with the number of clips (2 clips and 40 clips read the same)', async () => {
  const counts = [];
  for (const n of [2, 40]) {
    const { ids, manifest } = clips(n); const r = reader();
    const items = await loadTemplateSwapRow(ids, {}, { env: env({ templateSwapOptions: true }), registry: ids, readManifest: async () => manifest, r2cfg: {}, read: r.read, options: true });
    assert.equal(items.length, n);
    assert.ok(items.every(item => item.options?.[0]?.key === 'v4' && item.options[0].credits === 255 && item.options[1].credits === 203), `clips ${n}`);
    counts.push(r.calls.length);
  }
  assert.deepEqual(counts, [2, 2], 'one public catalog read and one v4 row read, whatever the clip count');
});

test('D6: without options the list reads the public catalog once, whatever the clip count', async () => {
  const counts = [];
  for (const n of [2, 40]) {
    const { ids, manifest } = clips(n); const r = reader();
    const items = await loadTemplateSwapRow(ids, {}, { env: env({ templateSwapOptions: true }), registry: ids, readManifest: async () => manifest, r2cfg: {}, read: r.read });
    assert.equal(items.length, n); assert.ok(items.every(item => item.options === undefined));
    counts.push(r.calls.length);
  }
  assert.deepEqual(counts, [1, 1]);
});

// KLING-V4-DEFAULT-01 (D9): a two-person clip is offered O1 only, in the single answer and in the list, and the route refuses v4 for it.
const O1_ONLY = [{ key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: true }];
const peopleManifest = () => ({ [ID]: fixtureSource, [PEOPLE_ID]: { ...fixtureSource, key: `template-swap-clips/${PEOPLE_ID}/${'a'.repeat(64)}.mp4` } });
const servePeople = (t, flags) => { keyOn(t, flags); return network(t, { manifest: peopleManifest() }); };

test('D9: a two-person clip lists O1 only in the single answer, with the people and options switches on', async t => {
  servePeople(t, { templateSwapOptions: true, templateSwapPeople: true });
  const single = await json(await get(PEOPLE_ID, true, '&options=1'));
  assert.equal(single.people, 2);
  assert.equal(single.credits, 203);
  assert.deepEqual(single.options, O1_ONLY);
});

test('D9: a two-person clip lists O1 only in the list, and a one-person clip keeps Kling 4.0 as the default beside it', async t => {
  servePeople(t, { templateSwapOptions: true, templateSwapPeople: true });
  const { items } = await json(await list('template_swaps=1&options=1'));
  assert.deepEqual(items.find(item => item.id === PEOPLE_ID).options, O1_ONLY);
  assert.deepEqual(items.find(item => item.id === ID).options, OPTIONS);
});

// KLING-V4-DEFAULT-01 (D10): options are added only on request. The phone (an app built before PR B) submits from the answer as it is.
test('D10: without options=1 the single answer with the switch on is the base answer, the same as with the switch off', async t => {
  serve(t, { templateSwapOptions: true });
  const on = await json(await get(ID));
  process.env.APP_RUNTIME_FLAGS = '{}';
  const off = await json(await get(ID));
  assert.deepEqual(on, off);
  assert.equal(on.options, undefined);
  assert.equal(on.credits, 203);
  assert.equal(on.model, O1);
});

test('D10: the phone path (that answer into swapRequest) gives the same request as on the base', async t => {
  serve(t, { templateSwapOptions: true });
  const on = await json(await get(ID));
  process.env.APP_RUNTIME_FLAGS = '{}';
  const off = await json(await get(ID));
  const refs = [{ slot: 'image', origin: 'upload', key: 'phone/one.jpg' }, { slot: 'image', origin: 'upload', key: 'phone/two.jpg' }];
  const request = swapRequest(on, 'phone-key-0001', refs);
  assert.deepEqual(request, swapRequest(off, 'phone-key-0001', refs));
  assert.equal(request.swap_option, undefined);
  assert.equal(request.max_charge_credits, 203);
});

