import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../packages/db/schema/supabase/0661_music_video_output_quality.sql', import.meta.url), 'utf8');

test('Music Video stores a quote-bound 720p or 1080p final render choice', () => {
  assert.match(sql, /ADD COLUMN IF NOT EXISTS resolution TEXT NOT NULL DEFAULT '720p'/);
  assert.match(sql, /CHECK\(resolution IN \('720p','1080p'\)\)/);
  assert.match(sql, /p_resolution TEXT/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.music_video_quote/);
  assert.match(sql, /p_aspect,'720p',p_look,p_shot_prompts,p_source,p_ordinals/);
  assert.match(sql, /p_aspect,'720p',p_look/);
  assert.match(sql, /'resolution',q\.resolution/);
  assert.match(sql, /'resolution',source->>'resolution'/);
});

test('the API and join worker carry the selected render quality', () => {
  const input = readFileSync(new URL('../lib/musicVideoInput.js', import.meta.url), 'utf8');
  const api = readFileSync(new URL('../lib/musicVideoApi.js', import.meta.url), 'utf8');
  const join = readFileSync(new URL('../lib/musicVideoJoin.js', import.meta.url), 'utf8');
  assert.match(input, /\['720p', '1080p'\]\.includes\(value\.resolution\)/);
  assert.match(api, /p_resolution: input\.resolution/);
  assert.match(join, /\['720p', '1080p'\]\.includes\(join\.resolution\)/);
  assert.match(join, /translateEditorRender\(built\.document\.timeline, \{ resolution, frameRate: 30 \}\)/);
});
