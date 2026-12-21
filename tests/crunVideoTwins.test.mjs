import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';
import { capabilityFor, publicCapabilities } from '../lib/modelCapabilities.js';
import { PROMPT_ROUTES, withRoutePromptLimit } from '../lib/promptRouteLimits.js';
import { FALLBACK_MODEL_ENDPOINTS } from '../lib/fallbackModelCapabilities.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';

// Seedance 2.0 Photo, MiniMax Hailuo 02 and Wan 2.5 on Crun (PR-7, migration 0725). One paid probe each, 2026-12-21.
const SEEDANCE = 'bytedance/seedance2-0-i2v';
const HAILUO = 'minimax/hailuo-02';
const WAN = 'wan/2-5-preview-t2v';
const PICTURE = 'https://cdn.example.test/a.jpg';
const sql = readFileSync('packages/db/schema/supabase/0725_crun_seedance_hailuo_wan_first.sql', 'utf8');
const MODELS_725 = [
  { id: 'seedance-2.0-photo-kie', kie: 'market:bytedance/seedance-2', crun: `crun:${SEEDANCE}`, credits: 317, crunCredits: 143.43, cost: 0.6963, kieCost: 1.0250 },
  { id: 'hailuo-02-kie', kie: 'market:hailuo/02-text-to-video-standard', crun: `crun:${HAILUO}`, credits: 47, crunCredits: 30, cost: 0.1456, kieCost: 0.1500 },
  { id: 'wan-2.5-kie', kie: 'market:wan/2-5-text-to-video', crun: `crun:${WAN}`, credits: 180, crunCredits: 120, cost: 0.5825, kieCost: 0.3000 },
];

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

test('Hailuo 02 sends 6 s at 768P with the optimiser off, and takes no picture or other length', () => {
  assert.deepEqual(buildRequest({ model: HAILUO }, { prompt: 'a red boat', duration_seconds: 5 }), {
    ok: true,
    body: { model: HAILUO, input: { prompt: 'a red boat', duration: 6, resolution: '768P', prompt_optimizer: false } },
  });
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'a red boat', duration_seconds: 10 }).error);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'a red boat', image_url: PICTURE }).error);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'x'.repeat(1501) }).error);
});

test('Wan 2.5 sends 720P single shot with prompt extension off, 5 or 10 s, three ratios', () => {
  assert.deepEqual(buildRequest({ model: WAN }, { prompt: 'a red boat', aspect_ratio: '9:16', duration_seconds: 10 }), {
    ok: true,
    body: { model: WAN, input: { prompt: 'a red boat', duration: 10, resolution: '720P', aspect_ratio: '9:16', prompt_extend: false, shot_type: 'single' } },
  });
  assert.equal(buildRequest({ model: WAN }, { prompt: 'a red boat' }).body.input.aspect_ratio, '16:9');
  assert.ok(buildRequest({ model: WAN }, { prompt: 'a red boat', aspect_ratio: '4:3' }).error);
  assert.ok(buildRequest({ model: WAN }, { prompt: 'a red boat', duration_seconds: 8 }).error);
  assert.ok(buildRequest({ model: WAN }, { prompt: 'a red boat', image_url: PICTURE }).error);
});

test('the three endpoints parse as Crun video models', () => {
  for (const model of [SEEDANCE, HAILUO, WAN]) {
    assert.deepEqual(parseEndpoint(`crun:${model}`), { model });
    assert.equal(endpointKind(`crun:${model}`), 'video');
  }
});

test('the public picker is the same on Crun as on kie, so no page changes', () => {
  for (const { id, kie, crun } of MODELS_725) {
    assert.ok(capabilityFor(crun), crun);
    assert.deepEqual(
      publicCapabilities(withRoutePromptLimit(id, capabilityFor(crun))),
      publicCapabilities(withRoutePromptLimit(id, capabilityFor(kie))),
      id,
    );
    assert.deepEqual(PROMPT_ROUTES[id], [crun, kie], id);
  }
});

test('the fallback list names the Crun endpoints and the new Wan price', () => {
  for (const { id, crun, credits } of MODELS_725) {
    assert.equal(MODELS.find((m) => m.id === id).credits, credits, id);
    assert.equal(FALLBACK_MODEL_ENDPOINTS[id], crun, id);
  }
});

test('prices: Wan is ceil(120 x 1.5) = 180; every price covers both routes at the 3,245 micro-dollar floor', () => {
  assert.equal(Math.ceil(120 * 1.5), 180);
  for (const { id, credits, crunCredits, cost, kieCost } of MODELS_725) {
    assert.equal(Math.round(crunCredits / 206 * 10000) / 10000, cost, id);
    assert.ok(cost * 1e6 <= credits * 3245, `${id} Crun cost over the floor`);
    assert.ok(kieCost * 1e6 <= credits * 3245, `${id} kie cost over the floor`);
  }
  // The old Wan price would sit under Crun's cost.
  assert.ok(0.5825 * 1e6 > 93 * 3245);
});

test('0725 records each probe on its Crun route and puts Crun first through the guarded reorder', () => {
  for (const task of ['546f9009-006b-4c70-8309-4bb840358ebc', '0a8eccfa-e695-42bb-adef-bcc2dc6056ae', 'e10f8672-7535-4dfe-a432-52cae13ef4ad']) {
    assert.match(sql, new RegExp(`parity_record = 'probe 2026-12-21 \\(owner\\): [^']*${task}`));
  }
  for (const { id, crun, cost } of MODELS_725) {
    assert.match(sql, new RegExp(`\\('${id.replace(/\./g, '\\.')}', '${crun}', ${cost.toFixed(4).replace('.', '\\.')}, [56]\\)`), id);
  }
  assert.match(sql, /'standby', 'licensed_reseller'\s+FROM \(VALUES/);
  assert.match(sql, /ON CONFLICT \(model_id, supplier, endpoint\) DO NOTHING/);
  assert.match(sql, /public\.model_route_reorder\(/);
  assert.match(sql, /ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority/);
  assert.match(sql, /IF NOT COALESCE\(\(res->>'ok'\)::boolean, false\)/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test('0725 raises Wan to 180 before the reorder and touches no other price', () => {
  const raise = sql.indexOf('SET credits_5s = 180');
  assert.ok(raise > 0 && raise < sql.indexOf('public.model_route_reorder('));
  assert.match(sql, /WHERE id = 'wan-2\.5-kie' AND active AND credits_5s IN \(93, 180\)/);
  assert.equal(sql.match(/SET credits_5s/g).length, 1);
  assert.equal(sql.match(/UPDATE public\.model_catalog/g).length, 1);
  assert.match(sql, /credits_5s = 317\)/);
  assert.match(sql, /credits_5s = 47\)/);
  assert.match(sql, /credits_5s = 180\)\);/);
  assert.match(sql, /IF affected <> 6 THEN/);
});

test('0725 asserts each statement and runs in one transaction', () => {
  assert.match(sql, /^BEGIN;$/m);
  assert.match(sql, /^COMMIT;$/m);
  assert.equal(sql.match(/GET DIAGNOSTICS affected = ROW_COUNT/g).length, 4);
  assert.match(sql, /IF total <> 3 THEN/);
});
