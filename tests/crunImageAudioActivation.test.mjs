import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../packages/db/schema/supabase/0674_activate_crun_image_audio.sql', import.meta.url), 'utf8');
const FLOOR_USD = 0.003245;

test('paid CRUN receipts activate both Nano Pro contracts and Voice Design', () => {
  for (const [task, endpoint] of [
    ['47c0c7bf-82bb-4553-a332-b2e00b58cbb2', 'crun:google/nano-banana-pro'],
    ['4f7ee916-8064-44c3-bd9d-35c3f87f9282', 'crun:google/nano-banana-pro-edit'],
    ['c49c348c-6dea-4095-9d21-88d4c44b3886', 'crun:qwen3-tts/voice-design'],
  ]) {
    assert.match(sql, new RegExp(task));
    assert.match(sql, new RegExp(endpoint.replaceAll('/', '\\/')));
  }
  assert.match(sql, /8 credits, 2048x2048 JPEG 2555837 bytes/);
  assert.match(sql, /requested PNG, provider returned JPEG; product promises image URL not encoding/);
  assert.match(sql, /8 credits, 2048x2048 JPEG 2033077 bytes/);
  assert.match(sql, /8 credits, 113371-byte MP3 24kHz mono 5\.664 s/);
  assert.match(sql, /SET state = 'active', parity_record = r\.parity/);
  assert.match(sql, /public\.model_route_reorder\(/);
  assert.match(sql, /SET credits_5s = 12/);
  assert.equal(Math.ceil((8 / 206) / FLOOR_USD), 12);
  assert.ok(28 >= Math.ceil((8 / 206) / FLOOR_USD));
});

test('CRUN becomes primary while proved and staged secondary paths are preserved', () => {
  assert.match(sql, /Expected three CRUN primary routes/);
  assert.match(sql, /model_id = 'nano-banana-pro-grsai' AND priority = 2 AND state = 'active' AND supplier = 'grsai'/);
  assert.match(sql, /model_id = 'nano-banana-pro-grsai' AND priority = 3 AND state = 'active' AND supplier = 'kie'/);
  assert.match(sql, /model_id = 'nano-banana-pro-edit-grsai' AND priority = 2 AND state = 'active' AND supplier = 'grsai'/);
  assert.match(sql, /model_id = 'qwen-3-tts-voice-design' AND priority = 2 AND state = 'standby'/);
  assert.match(sql, /supplier = 'fal'.*fal-ai\/qwen-3-tts\/voice-design\/1\.7b/s);
  assert.match(sql, /Voice Design did not activate on CRUN/);
});
