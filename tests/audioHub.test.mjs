import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const page = readFileSync('app/veyrnox/app/audio/page.js', 'utf8');
const studios = [...page.matchAll(/\{ id: '(\w+)', href: '([^']+)', (?:always|modelIds):/g)].map((m) => ({ id: m[1], href: m[2] }));

test('the Audio hub lists Music Studio plus creation studios backed by a live catalog model', () => {
  assert.deepEqual(studios.map((s) => s.id), ['studio', 'music', 'sounds', 'speech']);
  assert.match(page, /id: 'studio', href: '\/app\/music\/beats', always: true/);
  assert.doesNotMatch(page, /href: '\/app\/lip-sync'/);
  assert.doesNotMatch(page, /id: 'dialogue'/);
  // Songs sell on `ace-step` (relisted by 0621); the card hides again if the catalog drops it.
  assert.match(page, /id: 'music', href: '\/app\/music\/create', modelIds: \['ace-step', 'ace-step-1\.5'\]/);
  assert.match(page, /visibleHubStudios\(AUDIO_STUDIOS, models, live, nav\)/);
  for (const { href } of studios) {
    const dir = `app/veyrnox${href}`;
    assert.ok(existsSync(`${dir}/page.js`), `${href} has a page`);
  }
});

test('every hub string exists in every locale', async () => {
  const ids = ['title', 'intro', ...studios.flatMap((s) => [`${s.id}.title`, `${s.id}.blurb`])];
  const codes = (Array.isArray(LOCALES) ? LOCALES : Object.keys(LOCALES)).map((l) => (typeof l === 'string' ? l : l.code));
  assert.ok(codes.length >= 11, 'all locales are covered');
  for (const code of codes) {
    const messages = (await import(`../lib/i18n/messages/app/${code}.mjs`)).default;
    for (const id of ids) assert.equal(typeof messages[`app.audio.${id}`], 'string', `${code} app.audio.${id}`);
  }
});
