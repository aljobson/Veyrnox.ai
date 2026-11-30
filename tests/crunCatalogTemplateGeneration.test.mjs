import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, parseEndpoint } from '../packages/adapters/crun.js';
import { loadCrunTemplateGeneration } from '../lib/crunTemplateGeneration.js';
import { readCrunTemplateMarkup } from '../lib/crunTemplateMarkup.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { effectiveMaxFiles } from '../lib/multiReference.mjs';

const response = payload => new Response(JSON.stringify(payload), { status: 200 });
const priced = markup => async () => ({ ok: true, markup });
const at = (credit, markup) => loadCrunTemplateGeneration({ model_id: 'catalog-template', catalog_template: { provider: 'kling', catalog_id: 'kling:1:1:run' } },
  { apiKey: 'x', readMarkup: priced(markup), fetchImpl: async () => response({ code: 200, data: { total: 1, templates: [{ key: 'run', name: 'Run', credit }] } }) });

test('server reloads the named catalogue row and derives the exact customer debit', async () => {
  const selected = await loadCrunTemplateGeneration({ model_id: 'catalog-template', catalog_template: { provider: 'seedance', catalog_id: 'seedance:1:1:42', resolution: '720p' } }, {
    apiKey: 'server-key', readMarkup: priced(null), fetchImpl: async () => response({ code: 200, data: { total: 1, templates: [{ TemplateId: '42', Title_en: 'Effect', InputNum: 2, ConsumeItems: [{ Resolution: '720p', Credit: 355.2 }] }] } }),
  });
  assert.equal(selected.modelId, 'crun-catalog-seedance-template');
  assert.equal(selected.credits, 97);
  assert.equal(selected.costMicrousd, 1724272);
  assert.deepEqual([selected.minInputs, selected.maxInputs], [2, 2]);
  assert.equal(selected.billing.template_id, '42');
});

test('billing uses exact decimal micro-units at a catalogue price boundary', async () => {
  const selected = await loadCrunTemplateGeneration({ model_id: 'catalog-template', catalog_template: { provider: 'seedance', catalog_id: 'seedance:1:1:boundary', resolution: '720p' } }, {
    apiKey: 'server-key', readMarkup: priced(null), fetchImpl: async () => response({ code: 200, data: { total: 1, templates: [{
      TemplateId: 'boundary', Title_en: 'Boundary', InputNum: 8,
      ConsumeItems: [{ Resolution: '720p', Credit: 256.47 }],
    }] } }),
  });
  assert.equal(selected.costMicrousd, 1_245_000);
  assert.equal(selected.credits, 70);
  assert.deepEqual([selected.minInputs, selected.maxInputs], [8, 8]);
});

test('catalogue generation refuses a client price or stale row identity', async () => {
  const fetchImpl = async () => response({ code: 200, data: { total: 1, templates: [{ key: 'real', name: 'Real', credit: 10 }] } });
  const missing = await loadCrunTemplateGeneration({ model_id: 'catalog-template', catalog_template: { provider: 'kling', catalog_id: 'kling:1:1:other' } }, { apiKey: 'x', readMarkup: priced(null), fetchImpl });
  assert.deepEqual(missing, { error: 'catalog_template_not_found', status: 404 });
});

test('CRUN adapter emits the three documented template request shapes', () => {
  const images = ['https://example.com/one.png', 'https://example.com/two.png'];
  assert.deepEqual(buildRequest(parseEndpoint('crun:kling/template'), { template_id: 'dance', image_url: images }).body,
    { model: 'kling/template', input: { template_id: 'dance', img_urls: images } });
  assert.deepEqual(buildRequest(parseEndpoint('crun:bytedance/template'), { template_id: '42', image_url: images, resolution: '720p' }).body,
    { model: 'bytedance/template', input: { template_id: '42', img_urls: images, resolution: '720p' } });
  assert.deepEqual(buildRequest(parseEndpoint('crun:vidu/template'), { template_id: 'hug', image_url: images, bgm: false }).body,
    { model: 'vidu/template', input: { template: 'hug', images, bgm: false } });
  assert.deepEqual(buildRequest(parseEndpoint('crun:vidu/template'), { template_id: 'text_only', image_url: [], bgm: false }).body,
    { model: 'vidu/template', input: { template: 'text_only', images: [], bgm: false } });
});

test('Seedance template requests accept eight ordered images and refuse a ninth', () => {
  const images = Array.from({ length: 9 }, (_, index) => `https://example.com/${index + 1}.png`);
  const accepted = buildRequest(parseEndpoint('crun:bytedance/template'), {
    template_id: 'eight', image_url: images.slice(0, 8), resolution: '720p',
  });
  assert.equal(accepted.ok, true);
  assert.deepEqual(accepted.body.input.img_urls, images.slice(0, 8));
  assert.deepEqual(buildRequest(parseEndpoint('crun:bytedance/template'), {
    template_id: 'nine', image_url: images, resolution: '720p',
  }), { ok: false, error: 'source_count_exceeded' });
});

test('server-managed catalogue templates admit two owned images without the public multi-reference flag', () => {
  const capability = capabilityFor('crun:kling/template');
  assert.equal(effectiveMaxFiles(capability.media.image, { MULTI_REFERENCE_ENABLED: 'false' }), 5);
});

test('catalogue capabilities expose the documented family-specific image limits', () => {
  assert.equal(effectiveMaxFiles(capabilityFor('crun:kling/template').media.image, { MULTI_REFERENCE_ENABLED: 'false' }), 5);
  assert.equal(effectiveMaxFiles(capabilityFor('crun:bytedance/template').media.image, { MULTI_REFERENCE_ENABLED: 'false' }), 8);
  assert.equal(effectiveMaxFiles(capabilityFor('crun:vidu/template').media.image, { MULTI_REFERENCE_ENABLED: 'false' }), 5);
});

test('with the catalog markup the price is CRUN credits x 1.5 rounded up, billed as version 2', async () => {
  for (const [crun, credits] of [[37.63, 57], [135, 203], [625.3, 938], [376.32, 565], [276, 414], [2, 3], [0.1, 1]]) {
    const selected = await at(crun, 1.5);
    assert.equal(selected.credits, credits, `${crun} CRUN credits`);
    assert.deepEqual([selected.billing.version, selected.billing.credits], [2, credits]);
  }
});

test('without a markup the earlier price and billing version 1 are unchanged', async () => {
  const selected = await at(37.63, null);
  assert.deepEqual([selected.credits, selected.billing.version], [11, 1]);
});

test('an unreadable price refuses the run instead of guessing', async () => {
  const out = await loadCrunTemplateGeneration({ model_id: 'catalog-template', catalog_template: { provider: 'kling', catalog_id: 'kling:1:1:run' } },
    { apiKey: 'x', readMarkup: async () => ({ ok: false }) });
  assert.deepEqual(out, { error: 'catalog_template_price_unavailable', status: 503 });
});

test('the markup reader treats a missing column as the earlier price and fails closed on anything else', async () => {
  const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'k' };
  const read = rows => async () => rows;
  const fail = (status, body) => async () => { throw Object.assign(new Error('x'), { status, body }); };
  const row = markup => [{ id: 'crun-catalog-kling-template', template_credit_markup: markup }];
  assert.deepEqual(await readCrunTemplateMarkup('kling', cfg, { read: read(row(1.5)) }), { ok: true, markup: 1.5 });
  assert.deepEqual(await readCrunTemplateMarkup('kling', cfg, { read: read(row(null)) }), { ok: true, markup: null });
  assert.deepEqual(await readCrunTemplateMarkup('kling', cfg, { read: fail(400, '{"code":"42703"}') }), { ok: true, markup: null });
  for (const read_ of [fail(500, ''), fail(0, null), read([]), read(row(0.5)), read(row('abc'))]) {
    assert.deepEqual(await readCrunTemplateMarkup('kling', cfg, { read: read_ }), { ok: false });
  }
  assert.deepEqual(await readCrunTemplateMarkup('kling', {}, { read: read(row(1.5)) }), { ok: false });
});
