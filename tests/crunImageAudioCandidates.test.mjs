import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../packages/db/schema/supabase/0673_crun_image_audio_candidates.sql', import.meta.url), 'utf8');
const FLOOR_USD = 0.003245;

test('the proved FLUX 1K alias moves to CRUN first and keeps kie second', () => {
  assert.match(sql, /'flux-2-pro-1k-kie', 'crun', 'crun:flux-2-pro-no-seed', 0\.0243/);
  assert.match(sql, /proof inherited from 0581/);
  assert.match(sql, /public\.model_route_reorder\(/);
  assert.match(sql, /priority = 1 AND supplier = 'crun' AND endpoint = 'crun:flux-2-pro-no-seed'/);
  assert.match(sql, /priority = 2 AND supplier = 'kie' AND endpoint = 'market:flux-2\/pro-text-to-image'/);
  assert.ok(0.0243 <= 8 * FLOOR_USD);
});

test('unproved Nano Pro and Voice Design routes stay dark until paid parity', () => {
  for (const [id, endpoint, cost] of [
    ['nano-banana-pro-grsai', 'crun:google/nano-banana-pro', '0.0388'],
    ['nano-banana-pro-edit-grsai', 'crun:google/nano-banana-pro-edit', '0.0388'],
    ['qwen-3-tts-voice-design', 'crun:qwen3-tts/voice-design', '0.0388'],
  ]) {
    assert.match(sql, new RegExp(`'${id}'.*'${endpoint.replaceAll('/', '\\/')}'.*${cost.replace('.', '\\.')}`));
  }
  assert.match(sql, /'standby', 'licensed_reseller'/);
  assert.match(sql, /parity_record IS NULL/);
  assert.match(sql, /Nano Banana Pro cannot move to CRUN before paid parity evidence/);
  assert.match(sql, /Qwen Voice Design must remain inactive pending paid output verification/);
  assert.equal(Math.ceil((8 / 206) / FLOOR_USD), 12);
  assert.ok(28 >= Math.ceil((8 / 206) / FLOOR_USD));
});
