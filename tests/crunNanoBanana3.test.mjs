import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint, submitTask } from '../packages/adapters/crun.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { chooseProbe } from '../scripts/probe-crun.mjs';
import { modelBadges, modelSummary } from '../app/veyrnox/_lib/modelSummaries.js';

// Nano Banana 3 (Google, via Crun). Contract: docs.crun.ai/models/google/nano-banana-3.json, read 2026-12-24.
const TEXT = parseEndpoint('crun:google/nano-banana-3');
const EDIT = parseEndpoint('crun:google/nano-banana-3-edit');
const PHOTO = 'https://owned.test/source.png';

test('text to image asks Crun for one 2K image and lets the model choose the shape by default', () => {
  assert.deepEqual(buildRequest(TEXT, { prompt: ' a fox ' }), {
    ok: true, body: { model: 'google/nano-banana-3', input: { prompt: 'a fox', aspect_ratio: 'auto', resolution: '2K' } },
  });
  assert.equal(buildRequest(TEXT, { prompt: 'a fox', aspect_ratio: '16:9' }).body.input.aspect_ratio, '16:9');
  assert.equal(endpointKind('crun:google/nano-banana-3'), 'image');
});

test('text to image refuses photos, a caller-chosen resolution and an unlisted shape', () => {
  assert.equal(buildRequest(TEXT, { prompt: 'x', image_url: [PHOTO] }).ok, false);
  assert.equal(buildRequest(TEXT, { prompt: 'x', resolution: '8K' }).ok, false);
  assert.equal(buildRequest(TEXT, { prompt: 'x', aspect_ratio: '2:1' }).error, 'aspect_ratio_unsupported');
  assert.equal(buildRequest(TEXT, { prompt: ' ' }).error, 'prompt_required');
  assert.equal(buildRequest(TEXT, { prompt: 'x'.repeat(20_001) }).error, 'inputs_invalid:prompt');
});

test('photo edit sends the same Crun model with one to eight photos', () => {
  assert.deepEqual(buildRequest(EDIT, { prompt: 'make it blue', image_url: [PHOTO] }), {
    ok: true, body: { model: 'google/nano-banana-3', input: { prompt: 'make it blue', img_urls: [PHOTO], aspect_ratio: 'auto', resolution: '2K' } },
  });
  assert.equal(buildRequest(EDIT, { prompt: 'x', image_url: Array(8).fill(PHOTO) }).ok, true);
  assert.equal(buildRequest(EDIT, { prompt: 'x', image_url: Array(9).fill(PHOTO) }).error, 'source_count_exceeded');
  assert.equal(buildRequest(EDIT, { prompt: 'x' }).error, 'source_count_exceeded');
  assert.equal(buildRequest(EDIT, { prompt: 'x', image_url: ['http://owned.test/a.png'] }).error, 'inputs_invalid:image_url');
});

test('a refused photo edit never keeps the text Crun sent back', async () => {
  const real = globalThis.fetch;
  const submit = (provider_endpoint, inputs) => submitTask({ job_id: 'j1', provider_endpoint, inputs }, { apiKey: 'test' });
  let sent = 0;
  globalThis.fetch = async () => (sent += 1, new Response(JSON.stringify({ code: 422, message: `cannot read ${PHOTO}?X-Amz-Signature=secret` }), { status: 422 }));
  try {
    const result = await submit('crun:google/nano-banana-3-edit', { prompt: 'x', image_url: [PHOTO] });
    assert.equal(sent, 1);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'crun 422/422');
    assert.doesNotMatch(JSON.stringify(result), /secret|owned\.test|X-Amz-Signature|cannot read/);
  } finally { globalThis.fetch = real; }
});

test('the offered inputs match what the adapter sends', () => {
  const text = capabilityFor('crun:google/nano-banana-3'), edit = capabilityFor('crun:google/nano-banana-3-edit');
  for (const record of [text, edit]) {
    assert.equal(record.inputs.prompt.max, 20_000);
    assert.deepEqual(record.fixed, { model: 'google/nano-banana-3', resolution: '2K' });
  }
  assert.deepEqual(text.media, {});
  assert.equal(edit.media.image.required, true);
  assert.equal(edit.media.image.max, 8);
});

test('0736 stages both offers at 5 credits, switched off, with no route to buy them through', () => {
  const sql = readFileSync('packages/db/schema/supabase/0736_crun_nano_banana_3_staged.sql', 'utf8');
  assert.match(sql, /'nano-banana-3', 'Nano Banana 3', 'crun', 'crun:google\/nano-banana-3', 'text-to-image', 5, 0\.0136, 'per_generation', NULL, false, false\)/);
  assert.match(sql, /'nano-banana-3-edit', 'Nano Banana 3 Edit', 'crun', 'crun:google\/nano-banana-3-edit', 'image-to-image', 5, 0\.0136, 'per_generation', NULL, false, false\)/);
  assert.match(sql, /ON CONFLICT \(id\) DO NOTHING/);
  assert.doesNotMatch(sql, /INSERT INTO public\.model_routes|UPDATE\s+public\./i);
  assert.equal(Math.ceil(2.8 * 1.5), 5);
  assert.equal(Number((2.8 / 206).toFixed(4)), 0.0136);
  assert.ok(0.0136 / 5 <= 0.003245);
});

test('the paid probe covers both, and the edit probe needs a photo', () => {
  assert.equal(chooseProbe(['nano-banana-3']).probe.endpoint, 'crun:google/nano-banana-3');
  assert.equal(chooseProbe(['nano-banana-3-edit']).ok, false);
  const edit = chooseProbe(['nano-banana-3-edit', '--image', PHOTO]).probe;
  assert.equal(edit.image, true);
  assert.equal(buildRequest(parseEndpoint(edit.endpoint), { prompt: 'x', ...edit.inputs }).ok, true);
});

test('0738 puts both offers on sale at the staged price, each with its own paid proof', () => {
  const sql = readFileSync('packages/db/schema/supabase/0738_crun_nano_banana_3_live.sql', 'utf8');
  assert.match(sql, /SET active = true, updated_at = now\(\)\s+WHERE/); // the price is checked, never changed
  assert.match(sql, /GET DIAGNOSTICS affected = ROW_COUNT/);
  assert.match(sql, /credits_5s = 5 AND provider_cost_per_unit = 0\.0136/);
  assert.match(sql, /'nano-banana-3', '[^']*f2738334-58b1-49ed-8292-cb7180d5d74c[^']*2\.8 Crun credits/);
  assert.match(sql, /'nano-banana-3-edit', '[^']*b5e2edf8-470d-47c1-bce4-6ea7b8b7b9a4[^']*2\.8 Crun credits/);
});

test('the photo edit is described as an edit, not as text to image', () => {
  const edit = { id: 'nano-banana-3-edit', kind: 'image' };
  assert.match(modelSummary(edit), /edit/i);
  assert.deepEqual(modelBadges(edit), ['Image ref', 'Edit']);
  assert.notEqual(modelSummary({ id: 'nano-banana-3', kind: 'image' }), modelSummary({ id: 'unknown', kind: 'image' }));
});
