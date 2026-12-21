import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';
import { capabilityFor, publicCapabilities } from '../lib/modelCapabilities.js';
import { PROMPT_ROUTES, withRoutePromptLimit } from '../lib/promptRouteLimits.js';
import { FALLBACK_MODEL_ENDPOINTS } from '../lib/fallbackModelCapabilities.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';

// Seedance 2.0 Photo on Crun (migration 0725). One paid probe, 2026-12-21. Hailuo 02 and Wan 2.5 follow in a later PR.
const SEEDANCE = 'bytedance/seedance2-0-i2v';
const ID = 'seedance-2.0-photo-kie';
const CRUN = `crun:${SEEDANCE}`;
const KIE = 'market:bytedance/seedance-2';
const PICTURE = 'https://cdn.example.test/a.jpg';
const sql = readFileSync('packages/db/schema/supabase/0725_crun_seedance_photo_first.sql', 'utf8');

test('Seedance Photo sends one picture at 720p with sound, 5 or 10 s, in the six ratios', () => {
  assert.deepEqual(buildRequest({ model: SEEDANCE }, { prompt: ' an ant on a leaf ', image_url: PICTURE }), {
    ok: true,
    body: { model: SEEDANCE, input: { prompt: 'an ant on a leaf', img_urls: [PICTURE], duration: 5, resolution: '720p', aspect_ratio: '16:9', audio: true } },
  });
  const ten = buildRequest({ model: SEEDANCE }, { prompt: 'abc', image_url: PICTURE, duration_seconds: 10, aspect_ratio: '9:16' });
  assert.equal(ten.body.input.duration, 10);
  assert.equal(ten.body.input.aspect_ratio, '9:16');
  for (const aspect of ['1:1', '4:3', '3:4', '16:9', '9:16', '21:9']) {
    assert.equal(buildRequest({ model: SEEDANCE }, { prompt: 'abc', image_url: PICTURE, aspect_ratio: aspect }).ok, true, aspect);
  }
});

test('Seedance Photo refuses a missing picture, two pictures, plain http, short prompts, other lengths and ratios', () => {
  const refused = (inputs) => buildRequest({ model: SEEDANCE }, inputs).error;
  assert.ok(refused({ prompt: 'abc' }));
  assert.ok(refused({ prompt: 'abc', image_url: [PICTURE, PICTURE] }));
  assert.ok(refused({ prompt: 'abc', image_url: 'http://cdn.example.test/a.jpg' }));
  assert.ok(refused({ prompt: 'ab', image_url: PICTURE }));
  assert.ok(refused({ prompt: 'abc', image_url: PICTURE, duration_seconds: 8 }));
  assert.ok(refused({ prompt: 'abc', image_url: PICTURE, aspect_ratio: '2:3' }));
  assert.ok(refused({ prompt: 'abc', image_url: PICTURE, video_url: PICTURE }));
});

test('the Seedance endpoint parses as a Crun video model; Hailuo and Wan on Crun are not in this change', () => {
  assert.deepEqual(parseEndpoint(CRUN), { model: SEEDANCE });
  assert.equal(endpointKind(CRUN), 'video');
  assert.equal(parseEndpoint('crun:minimax/hailuo-02'), null);
  assert.equal(parseEndpoint('crun:wan/2-5-preview-t2v'), null);
});

test('the public picker is the same on Crun as on kie, so no page changes', () => {
  const capability = capabilityFor(CRUN);
  assert.ok(capability);
  for (const prompt of [undefined, 123, {}, []]) {
    assert.deepEqual(capability.validate({ prompt }), { ok: false, error: 'inputs_invalid:prompt' });
  }
  assert.deepEqual(
    publicCapabilities(withRoutePromptLimit(ID, capability)),
    publicCapabilities(withRoutePromptLimit(ID, capabilityFor(KIE))),
  );
  assert.deepEqual(PROMPT_ROUTES[ID], [CRUN, KIE]);
});

test('the fallback list names the Crun endpoint and the price stays 317', () => {
  assert.equal(FALLBACK_MODEL_ENDPOINTS[ID], CRUN);
  assert.equal(MODELS.find((m) => m.id === ID).credits, 317);
});

test('317 credits cover both routes at the 3,245 micro-dollar floor', () => {
  assert.equal(Math.round(143.43 / 206 * 10000) / 10000, 0.6963);
  assert.ok(0.6963 * 1e6 <= 317 * 3245);
  assert.ok(1.0250 * 1e6 <= 317 * 3245);
});

test('0725 records the probe on the Crun route and puts Crun first through the guarded reorder', () => {
  assert.ok(sql.includes('546f9009-006b-4c70-8309-4bb840358ebc'));
  assert.ok(sql.includes("SET parity_record = 'probe 2026-12-21 (owner): bytedance/seedance2-0-i2v, task 546f9009-006b-4c70-8309-4bb840358ebc"));
  assert.ok(sql.includes(`SELECT '${ID}', 'crun', '${CRUN}', 0.6963, 'per_second', 5,`));
  assert.ok(sql.includes("'standby', 'licensed_reseller'"));
  assert.match(sql, /ON CONFLICT \(model_id, supplier, endpoint\) DO NOTHING/);
  assert.match(sql, /public\.model_route_reorder\(/);
  assert.match(sql, /ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority/);
  assert.match(sql, /IF NOT COALESCE\(\(res->>'ok'\)::boolean, false\)/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test('0725 changes no price and touches only Seedance Photo', () => {
  assert.doesNotMatch(sql, /UPDATE public\.model_catalog/);
  assert.doesNotMatch(sql, /SET credits_5s/);
  assert.ok(sql.includes('credits_5s = 317'));
  const code = sql.split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /hailuo|wan-2\.5|wan\//i);
});

test('0725 asserts each step and runs in one transaction', () => {
  assert.match(sql, /^BEGIN;$/m);
  assert.match(sql, /^COMMIT;$/m);
  assert.match(sql, /GET DIAGNOSTICS affected = ROW_COUNT/);
  assert.match(sql, /IF affected <> 2 THEN/);
  assert.ok(sql.includes("priority = 2 AND supplier = 'kie' AND endpoint = 'market:bytedance/seedance-2' AND cost_per_unit = 1.0250"));
});
