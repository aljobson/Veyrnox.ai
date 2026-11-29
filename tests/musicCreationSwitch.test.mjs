import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { VOICE_TYPES, visibleStudios } from '../app/veyrnox/_lib/audioStudios.mjs';

const nav = readFileSync('app/veyrnox/_components/music/MusicCreationTypeNav.jsx', 'utf8');

test('the Music switch reaches speech and dubbing without leaving through the Audio hub', () => {
  assert.deepEqual(VOICE_TYPES.map((type) => type.href), ['/app/text-to-speech', '/app/lip-sync']);
  for (const { href } of VOICE_TYPES) assert.ok(existsSync(`app/veyrnox${href}/page.js`), `${href} has a page`);
});

test('a voice option shows only while the catalog lists a model for it', () => {
  const ids = (models) => visibleStudios(VOICE_TYPES, models, true).map((type) => type.key);
  assert.deepEqual(ids([{ id: 'qwen3-tts' }, { id: 'latentsync' }]), ['speech', 'dub']);
  assert.deepEqual(ids([{ id: 'latentsync' }]), ['dub']);
  assert.deepEqual(ids([]), []);
});

test('the switch renders the voice options from the live catalog with translated names', () => {
  assert.match(nav, /^'use client';/);
  assert.match(nav, /visibleStudios\(VOICE_TYPES, models, live\)/);
  assert.match(nav, /t\(`app\.audio\.\$\{type\.key\}\.title`\)/);
});

test('the static fallback never shows a voice option', () => {
  // useCatalog keeps tokens.js while loading and when /api/catalog fails; it still lists a dubbing model.
  assert.deepEqual(visibleStudios(VOICE_TYPES, [{ id: 'qwen3-tts' }, { id: 'kling-avatar-v2' }], false), []);
});
