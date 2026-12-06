import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';

// MAGI-2 text to video, staged inactive by 0668. Contract: docs.crun.ai/models/sandai/magi-2-text-to-video.
const sql = readFileSync('packages/db/schema/supabase/0668_crun_magi2_staged.sql', 'utf8');
const MODEL = 'sandai/magi-2-t2v';

test('the request pins 5 s at 1080p with sound, whatever duration the page sends', () => {
  assert.deepEqual(buildRequest({ model: MODEL }, { prompt: 'a lighthouse in fog', duration_seconds: 10 }), {
    ok: true,
    body: { model: MODEL, input: { prompt: 'a lighthouse in fog', duration: 5, resolution: '1080p', aspect_ratio: '16:9', generate_audio: true } },
  });
});

test('the six documented aspect ratios pass and others are refused', () => {
  for (const aspect of ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']) {
    assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', aspect_ratio: aspect }).body.input.aspect_ratio, aspect);
  }
  assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', aspect_ratio: '2:3' }).error, 'aspect_ratio_unsupported');
});

test('text only: an empty prompt or any source media is refused', () => {
  assert.equal(buildRequest({ model: MODEL }, { prompt: '  ' }).error, 'prompt_required');
  assert.equal(buildRequest({ model: MODEL }, { prompt: 'x', image_url: 'https://cdn.example.test/a.jpg' }).error, 'input_media_unsupported');
});

test('the adapter and registry own the endpoint as a video model', () => {
  assert.deepEqual(parseEndpoint(`crun:${MODEL}`), { model: MODEL });
  assert.equal(endpointKind(`crun:${MODEL}`), 'video');
  const cap = capabilityFor(`crun:${MODEL}`);
  assert.equal(cap.kind, 'video');
  assert.deepEqual(cap.fixed, { model: MODEL, resolution: '1080p', duration: 5 });
});

test('the migration stages one inactive offer at 23 credits, inside the floor, with no route', () => {
  assert.match(sql, /'magi-2', 'MAGI-2', 'crun', 'crun:sandai\/magi-2-t2v', 'text-to-video', 23, 0\.4126, 'per_generation', NULL, false, false\)/);
  assert.match(sql, /ON CONFLICT \(id\) DO NOTHING/);
  assert.match(sql, /AND NOT c\.active\b/);
  assert.doesNotMatch(sql, /model_routes\s*\(|UPDATE\s+public\./i);
  assert.ok(85 / 206 <= 0.4126 + 0.00005);
  assert.ok(0.4126 <= 23 * 0.01796);
});

test('a staged offer is in no public fallback list', () => {
  for (const file of ['app/veyrnox/_lib/tokens.js', 'lib/fallbackModelCapabilities.js']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /magi-2/, file);
  }
});

test('0669 turns MAGI-2 on at 128 credits with one active Crun route carrying the billed probe', () => {
  const live = readFileSync('packages/db/schema/supabase/0669_crun_magi2_activate.sql', 'utf8');
  assert.match(live, /SET credits_5s = 128, active = true, updated_at = now\(\)/);
  assert.doesNotMatch(live, /AND credits_5s = 23/);
  assert.match(live, /GET DIAGNOSTICS affected = ROW_COUNT;\s+IF affected <> 1 THEN/);
  assert.match(live, /'crun', c\.provider_endpoint, c\.provider_cost_per_unit, 'per_generation', NULL, 1, 'active', 'licensed_reseller'/);
  assert.match(live, /1c294b4e-fe2d-4c60-bea8-428954777f0c/);
  assert.doesNotMatch(live, /SET provider_cost_per_unit/);
  // ADR-0386: Crun price = ceil(round(cost x 206, 1) x 1.5); floor cost x 1e6 <= credits x 3245.
  assert.equal(Math.ceil(Math.round(0.4126 * 206 * 10) / 10 * 1.5), 128);
  assert.ok(0.4126 * 1e6 <= 128 * 3245);
});
