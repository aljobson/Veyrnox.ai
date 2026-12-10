import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { visibleStudios } from '../app/veyrnox/_lib/audioStudios.mjs';

const studios = [
  { id: 'studio', always: true },
  { id: 'music', modelIds: ['ace-step', 'ace-step-1.5'], liveOnly: true },
  { id: 'sounds', modelIds: ['suno-sounds'] },
];
const models = [{ id: 'ace-step' }, { id: 'suno-sounds' }];
const ids = (list) => list.map((s) => s.id);

test('a live catalog that lists a song model shows the Music card', () => {
  assert.deepEqual(ids(visibleStudios(studios, models, true)), ['studio', 'music', 'sounds']);
});

test('the static fallback never shows the Music card', () => {
  // useCatalog keeps tokens.js, which still lists both ACE offers, when /api/catalog fails or is empty.
  assert.deepEqual(ids(visibleStudios(studios, models, false)), ['studio', 'sounds']);
});

test('a live catalog without a song model hides the Music card', () => {
  assert.deepEqual(ids(visibleStudios(studios, [{ id: 'suno-sounds' }], true)), ['studio', 'sounds']);
});

test('the hub marks Music live-only and passes the live flag', () => {
  const page = readFileSync('app/veyrnox/app/audio/page.js', 'utf8');
  assert.match(page, /id: 'music',[^}]*liveOnly: true/);
  assert.match(page, /visibleHubStudios\(AUDIO_STUDIOS, models, live, nav\)/);
});
