import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';

// HappyWan text to video (Alibaba, via Crun). Contract: docs.crun.ai/models/happywan/text-to-video.json, read 2026-12-20.
// Adapter only: the catalog row and its price are not set here, so no route is live.
const MODEL = 'happywan-t2v';

test('the request pins 5 s at 720P with audio, whatever duration the page sends', () => {
  assert.deepEqual(buildRequest({ model: MODEL }, { prompt: 'a coastal town at sunset', duration_seconds: 10 }), {
    ok: true,
    body: { model: MODEL, input: { prompt: 'a coastal town at sunset', duration: 5, resolution: '720P', aspect_ratio: '16:9', audio: true } },
  });
});

test('the six fixed aspect ratios pass; auto and unlisted ratios are refused', () => {
  for (const aspect of ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']) {
    assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', aspect_ratio: aspect }).body.input.aspect_ratio, aspect);
  }
  assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', aspect_ratio: 'auto' }).error, 'aspect_ratio_unsupported');
  assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', aspect_ratio: '2:3' }).error, 'aspect_ratio_unsupported');
});

test('text only: an empty prompt or any source media is refused', () => {
  assert.equal(buildRequest({ model: MODEL }, { prompt: '  ' }).error, 'prompt_required');
  assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', image_url: 'https://cdn.example.test/a.jpg' }).error, 'input_media_unsupported');
});

test('the endpoint parses as a Crun video model', () => {
  assert.deepEqual(parseEndpoint(`crun:${MODEL}`), { model: MODEL });
  assert.equal(endpointKind(`crun:${MODEL}`), 'video');
});

test('0717 stages one inactive offer at 105 credits, inside the 50% floor, with no route', () => {
  const sql = readFileSync('packages/db/schema/supabase/0717_crun_happywan_staged.sql', 'utf8');
  assert.match(sql, /'happywan', 'HappyWan', 'crun', 'crun:happywan-t2v', 'text-to-video', 105, 0\.3398, 'per_generation', NULL, false, false\)/);
  assert.match(sql, /ON CONFLICT \(id\) DO NOTHING/);
  assert.doesNotMatch(sql, /model_routes\s*\(|UPDATE\s+public\./i);
  assert.ok(0.3398 / 105 <= 0.003245);
  assert.equal(Math.ceil(Math.round(0.3398 * 206 * 10) / 10 * 1.5), 105);
});

test('0718 turns HappyWan on at 105 credits with one active Crun route', () => {
  const sql = readFileSync('packages/db/schema/supabase/0718_crun_happywan_live.sql', 'utf8');
  assert.match(sql, /SET active = true/);
  assert.match(sql, /credits_5s = 105 AND provider_cost_per_unit = 0\.3398/);
  assert.match(sql, /'crun:happywan-t2v'/);
  assert.match(sql, /GET DIAGNOSTICS affected = ROW_COUNT/);
  assert.match(sql, /state, provenance, parity_record/);
  assert.match(sql, /54306b7b-3ab1-4933-b16e-8b05a9a69bea/);
});
