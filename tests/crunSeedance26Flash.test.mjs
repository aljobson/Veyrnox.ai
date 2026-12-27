import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint, submitTask } from '../packages/adapters/crun.js';
import { capabilityFor, checkInputs, lengthsFor, publicCapabilities } from '../lib/modelCapabilities.js';
import { tiersFor } from '../lib/resolutionTiers.js';
import { chooseProbe } from '../scripts/probe-crun.mjs';

// Seedance 2.6 Flash (ByteDance, via Crun). Contracts: docs.crun.ai/models/seedance/2-6-flash/{text,image}-to-video.json, read 2026-12-24.
const TEXT = 'crun:bytedance/seedance2-6-flash-t2v';
const PHOTO = 'crun:bytedance/seedance2-6-flash-i2v';
const PICTURE = 'https://cdn.example.test/a.jpg';
const LENGTHS = [5, 10, 15, 20, 25, 30];
const build = (endpoint, inputs) => buildRequest(parseEndpoint(endpoint), inputs);

test('text to video sends 5 s at 720p with sound unless the caller chooses a longer clip', () => {
  assert.deepEqual(build(TEXT, { prompt: ' a fox ' }), {
    ok: true,
    body: { model: 'bytedance/seedance2-6-flash-t2v', input: { prompt: 'a fox', duration: 5, resolution: '720p', aspect_ratio: '16:9', audio: true } },
  });
  const long = build(TEXT, { prompt: 'a fox', duration_seconds: 30, aspect_ratio: '9:16' });
  assert.deepEqual(long.body.input, { prompt: 'a fox', duration: 30, resolution: '720p', aspect_ratio: '9:16', audio: true });
});

test('photo to video sends one start frame and lets the photo set the shape', () => {
  assert.deepEqual(build(PHOTO, { prompt: 'she waves', image_url: PICTURE, duration_seconds: 10 }), {
    ok: true,
    body: { model: 'bytedance/seedance2-6-flash-i2v', input: { prompt: 'she waves', img_urls: [PICTURE], duration: 10, resolution: '720p', aspect_ratio: 'auto', audio: true } },
  });
  assert.deepEqual(build(PHOTO, { prompt: 'x', image_url: [PICTURE] }).body.input.img_urls, [PICTURE]);
});

test('anything Crun or our price does not cover is refused, not changed', () => {
  const refused = (endpoint, inputs, error) => assert.deepEqual(build(endpoint, inputs), { ok: false, error });
  refused(TEXT, { prompt: ' ' }, 'inputs_invalid:prompt');
  refused(TEXT, { prompt: 'x'.repeat(30001) }, 'inputs_invalid:prompt');
  refused(TEXT, { prompt: 'x', duration_seconds: 7 }, 'duration_not_supported');
  refused(TEXT, { prompt: 'x', duration_seconds: 45 }, 'duration_not_supported');
  // Crun returns 1080p as 10-bit HEVC, which some browsers cannot play: 720p is the only size sold.
  for (const resolution of ['1080p', '4k']) refused(TEXT, { prompt: 'x', resolution }, 'resolution_not_supported');
  refused(TEXT, { prompt: 'x', aspect_ratio: '2:3' }, 'inputs_invalid:aspect_ratio');
  refused(TEXT, { prompt: 'x', image_url: PICTURE }, 'inputs_key_not_allowed:image_url');
  refused(TEXT, { prompt: 'x', video_url: PICTURE }, 'inputs_key_not_allowed:video_url');
  refused(PHOTO, { prompt: 'x' }, 'inputs_invalid:image_url');
  refused(PHOTO, { prompt: 'x', image_url: 'http://cdn.example.test/a.jpg' }, 'inputs_invalid:image_url');
  refused(PHOTO, { prompt: 'x', image_url: [PICTURE, PICTURE] }, 'source_count_exceeded');
  refused(PHOTO, { prompt: 'x', image_url: PICTURE, aspect_ratio: '16:9' }, 'inputs_key_not_allowed:aspect_ratio');
});

test('the gateway record offers exactly what the builder accepts', () => {
  for (const endpoint of [TEXT, PHOTO]) {
    const record = capabilityFor(endpoint), base = endpoint === PHOTO ? { prompt: 'x', image_url: PICTURE } : { prompt: 'x' };
    assert.equal(endpointKind(endpoint), 'video');
    assert.deepEqual(lengthsFor(record), LENGTHS);
    assert.deepEqual(tiersFor(record), []);
    assert.equal(checkInputs(record, { ...base, resolution: '1080p' }).ok, false);
    assert.deepEqual([checkInputs(record, { ...base, resolution: '720p' }).ok, build(endpoint, { ...base, resolution: '720p' }).ok], [true, true]);
    for (const duration_seconds of LENGTHS) {
      const inputs = { ...base, duration_seconds };
      assert.deepEqual(checkInputs(record, inputs), { ok: true });
      assert.equal(build(endpoint, inputs).body.input.duration, duration_seconds);
    }
    assert.equal(checkInputs(record, { ...base, duration_seconds: 26 }).error, 'duration_not_supported');
    assert.equal(publicCapabilities(record).presentation.audioIncluded, true);
  }
  for (const aspect_ratio of capabilityFor(TEXT).inputs.aspect_ratio.values) assert.equal(build(TEXT, { prompt: 'x', aspect_ratio }).ok, true);
});

test('0740 sells both at the billed charge x 1.5: 99 credits per 5 s, one proved Crun route each', () => {
  assert.equal(Math.ceil(65.73 * 1.5), 99);
  assert.equal(Number((65.73 / 206).toFixed(4)), 0.3191);
  assert.ok(0.3191 * 1e6 <= 99 * 3245);
  const sql = readFileSync('packages/db/schema/supabase/0740_crun_seedance_26_flash_live.sql', 'utf8').replace(/^\s*--.*$/gm, '');
  assert.match(sql, /SET active = true, credits_5s = 99, provider_cost_per_unit = 0\.3191/);
  assert.match(sql, /IF affected <> 2 THEN/);
  for (const task of ['e5f715f8-d3ad-4299-8a8b-b1cf165e50ea', '92c18957-dda5-48ad-93e3-0b45a01bf729']) assert.ok(sql.includes(task));
  assert.doesNotMatch(sql, /ledger|credit_balances/);
});

test('a refused photo job keeps only the code, never Crun\'s text, which can carry the signed photo link', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return new Response(JSON.stringify({ code: 422, message: `bad picture ${PICTURE}?X-Amz-Signature=abc` }), { status: 422 }); };
  try {
    const result = await submitTask({ job_id: 'job_1', provider_endpoint: PHOTO, inputs: { prompt: 'x', image_url: PICTURE } }, { apiKey: 'k' });
    assert.equal(calls, 1);
    assert.equal(result.error, 'crun 422/422');
    assert.doesNotMatch(JSON.stringify(result), /Signature|cdn\.example/);
  } finally { globalThis.fetch = realFetch; }
});

test('0739 stages both offers switched off with no route', () => {
  const sql = readFileSync('packages/db/schema/supabase/0739_crun_seedance_26_flash_staged.sql', 'utf8').replace(/^\s*--.*$/gm, '');
  assert.match(sql, /'seedance-2\.6-flash', 'Seedance 2\.6 Flash', 'crun', 'crun:bytedance\/seedance2-6-flash-t2v', 'text-to-video', 98, 0\.3155, 'per_generation', NULL, false, false\)/);
  assert.match(sql, /'seedance-2\.6-flash-photo', 'Seedance 2\.6 Flash · Photo', 'crun', 'crun:bytedance\/seedance2-6-flash-i2v', 'image-to-video', 98, 0\.3155, 'per_generation', NULL, false, false\)/);
  assert.doesNotMatch(sql, /INTO public\.model_routes|active = true/);
});

test('the paid probes cover the cheap clip and the longest one', () => {
  assert.deepEqual(chooseProbe(['seedance-2-6-flash']).probe, { endpoint: TEXT, usd: 0.32, inputs: { duration_seconds: 5 } });
  assert.equal(chooseProbe(['seedance-2-6-flash-photo']).ok, false);
  assert.equal(chooseProbe(['seedance-2-6-flash-photo', '--image', PICTURE]).probe.inputs.image_url, PICTURE);
  assert.equal(chooseProbe(['seedance-2-6-flash-long']).ok, false);
  assert.deepEqual(chooseProbe(['seedance-2-6-flash-long', '--yes']).probe.inputs, { duration_seconds: 30 });
});
