import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CRUN_UPSCALE_PRO_CAPABILITY, CRUN_UPSCALE_PRO_MAX_EDGE, buildCrunImageToolRequest } from '../lib/crunImageTools.js';
import { capabilityFor, checkSource } from '../lib/modelCapabilities.js';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';

// Upscale Pro (High), staged inactive by 0630 (ADR-0256 amendment). Contract: docs.crun.ai/ai-tools/image-upscale-pro.md.
const sql = readFileSync('packages/db/schema/supabase/0630_crun_upscale_pro_staged.sql', 'utf8');
const URL1 = 'https://cdn.example.test/photo.jpg';
const src = (width, height, sizeBytes = 100_000) => ({ image_url: { dimensions: { width, height }, sizeBytes } });

test('the request pins High clarity and PNG output, and Ultra cannot be asked for', () => {
  assert.deepEqual(buildCrunImageToolRequest('image-upscale-pro', { image_url: URL1, duration_seconds: 5 }),
    { ok: true, body: { model: 'image-upscale-pro', input: { img_urls: [URL1], clarity: 'high', output_format: 'png' } } });
  assert.match(buildCrunImageToolRequest('image-upscale-pro', { image_url: URL1, clarity: 'ultra' }).error, /^inputs_key_not_allowed:clarity/);
  assert.equal(buildCrunImageToolRequest('image-upscale-pro', {}).error, 'inputs_invalid:image_url');
});

test('the adapter and registry own the endpoint as an image tool', () => {
  assert.deepEqual(parseEndpoint('crun:image-upscale-pro'), { model: 'image-upscale-pro' });
  assert.equal(endpointKind('crun:image-upscale-pro'), 'image');
  assert.equal(buildRequest({ model: 'image-upscale-pro' }, { image_url: URL1 }).ok, true);
  assert.equal(capabilityFor('crun:image-upscale-pro'), CRUN_UPSCALE_PRO_CAPABILITY);
});

test('a source that is not clearly smaller than the proven output is refused before the debit', () => {
  assert.equal(CRUN_UPSCALE_PRO_MAX_EDGE, 1024);
  assert.deepEqual(checkSource(CRUN_UPSCALE_PRO_CAPABILITY, src(768, 1024)), { ok: true });
  assert.equal(checkSource(CRUN_UPSCALE_PRO_CAPABILITY, src(1025, 600)).error, 'source_resolution_out_of_range');
  assert.equal(checkSource(CRUN_UPSCALE_PRO_CAPABILITY, src(500, 500, 20_000_001)).error, 'source_too_large');
});

test('the migration stages one inactive offer at 2 credits, inside the floor, with no route', () => {
  assert.match(sql, /'upscale-pro', 'Upscale Pro', 'crun', 'crun:image-upscale-pro', 'image-to-image', 2, 0\.0292, 'per_generation', NULL, false, false\)/);
  assert.match(sql, /ON CONFLICT \(id\) DO NOTHING/);
  assert.match(sql, /IF n <> 1 THEN/);
  assert.doesNotMatch(sql, /model_routes\s*\(|UPDATE\s+public\./i);
  assert.ok(0.0292 <= 2 * 0.01796);
});

test('a staged offer is in no public fallback or tool list', () => {
  for (const file of ['app/veyrnox/_lib/tokens.js', 'app/veyrnox/_lib/tools.js', 'apps/mobile/src/lib/toolDirectory.ts', 'lib/fallbackModelCapabilities.js']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /upscale-pro/, file);
  }
});
