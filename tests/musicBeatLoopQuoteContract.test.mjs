import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 0591 limited tempo/key/meter on a quote to 'ace-step-1.5', which made every beat-editor AI
// part (model 'ace-step-loop', always with a tempo and time signature) answer invalid_inputs.
const dir = new URL('../packages/db/schema/supabase/', import.meta.url);
const fix = readFileSync(new URL('0653_music_beat_loop_tempo_quote.sql', dir), 'utf8');

test('0653 lets the loop model carry tempo, key and meter, and keeps every other guard', () => {
  assert.match(fix, /p_model_id IS DISTINCT FROM 'ace-step-1\.5' AND p_model_id IS DISTINCT FROM 'ace-step-loop'/);
  assert.match(fix, /private\.music_active_provider_contract\(p_model_id\)='crun-suno-v1'/);
  assert.match(fix, /p_bpm NOT BETWEEN 40 AND 220/);
  assert.match(fix, /p_time_signature NOT IN \('2','3','4','6'\)/);
  assert.match(fix, /REVOKE ALL ON FUNCTION public\.music_create_quote\(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER,TEXT,INTEGER,INTEGER,TEXT,TEXT\) FROM PUBLIC,anon,authenticated/);
  assert.match(fix, /GRANT EXECUTE ON FUNCTION public\.music_create_quote\(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER,TEXT,INTEGER,INTEGER,TEXT,TEXT\) TO service_role/);
  assert.doesNotMatch(fix, /ledger_entries|credit_balances|model_catalog\s+SET/i);
});

test('the beat editor request is one the guard now allows', async () => {
  const { generateBody } = await import('../app/veyrnox/_lib/music/beat/beatAi.mjs');
  const body = generateBody({ title: 'Beat', tempo: { bpm: 92 }, cycle: { start: 0, end: 15360 } }, 'warm pad');
  assert.equal(body.model_id, 'ace-step-loop');
  assert.ok(body.bpm !== null && body.time_signature !== null);
});
