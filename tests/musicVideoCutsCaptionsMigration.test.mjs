import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as limits from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';

const sql = readFileSync(new URL('../packages/db/schema/supabase/0666_music_video_cuts_and_captions.sql', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../app/veyrnox/_lib/editorTimeline.mjs', import.meta.url), 'utf8');

test('the SQL bounds equal the shared module and the render document', () => {
  assert.match(sql, new RegExp(`gap NOT BETWEEN ${limits.MIN_SEGMENT_MS} AND ${limits.MAX_SEGMENT_MS}`));
  assert.match(sql, new RegExp(`jsonb_array_length\\(p_captions\\) NOT BETWEEN 1 AND ${limits.MAX_CAPTIONS}`));
  assert.match(sql, new RegExp(`char_length\\(t\\) NOT BETWEEN 1 AND ${limits.CAPTION_TEXT_MAX}`));
  assert.match(sql, new RegExp(`e-s<${limits.MIN_CAPTION_MS}`));
  assert.match(sql, new RegExp(`caption_style IN \\(${limits.CAPTION_STYLES.map((s) => `'${s}'`).join(',')}\\)`));
  assert.match(editor, new RegExp(`maxTexts: ${limits.MAX_CAPTIONS}, maxTextChars: ${limits.CAPTION_TEXT_MAX}`));
  for (const { size } of Object.values(limits.CAPTION_PRESETS)) assert.ok(Number.isInteger(size) && size >= 2 && size <= 20);
});

test('price and money are untouched: the total and the ledger never read the new fields', () => {
  assert.doesNotMatch(sql, /ledger_|credit_balances SET|UPDATE public\.model_catalog|INSERT INTO public\.ledger/);
  assert.match(sql, /shot\*CASE WHEN p_source IS NULL THEN n ELSE cardinality\(p_ordinals\) END\+joining,p_source,p_ordinals,p_cuts_ms/);
});

test('older callers keep working: the eleven-argument writer and the nine-argument quote stay', () => {
  assert.match(sql, /p_shot_prompts,p_source,p_ordinals,NULL::INTEGER\[\],NULL::JSONB,NULL::TEXT\)/);
  assert.doesNotMatch(sql, /DROP FUNCTION/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.music_video_quote\(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB,INTEGER\[\],JSONB,TEXT\) TO service_role/);
  for (const fn of ['music_video_cuts_valid', 'music_video_captions_valid'])
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION private\\.${fn}\\([^)]*\\) FROM PUBLIC,anon,authenticated,service_role`));
});

test('redo, join and deletion carry or clear the fields', () => {
  assert.match(sql, /source\.cuts_ms,source\.captions,CASE WHEN source\.captions IS NULL THEN NULL ELSE source\.caption_style END/);
  assert.match(sql, /'cuts_ms',to_jsonb\(q\.cuts_ms\),'captions',q\.captions,'caption_style',q\.caption_style/);
  assert.match(sql, /NEW\.look='' AND .* THEN NEW\.captions:=NULL/);
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conname='music_video_quotes_cuts_check'\)/);
});
