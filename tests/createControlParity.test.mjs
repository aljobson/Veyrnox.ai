import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The website half of the shared list. When this fails, the website's Create controls changed: update
// apps/mobile/__tests__/fixtures/createControls.json, and the app's half then says what the app still lacks.
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LIST = 'apps/mobile/__tests__/fixtures/createControls.json';
const controls = JSON.parse(read(LIST));
const { default: songEnglish } = await import('../lib/i18n/messages/app/en/music-suno.mjs');

test('the Song switch on the website matches the shared list', () => {
  const icons = Object.fromEntries([...read('app/veyrnox/_components/music/MusicCreateIcon.jsx').matchAll(/(\w+): '(\w+)'/g)].map(([, name, icon]) => [name, icon]));
  // The labels are translated (UAT L-5): compare their English text.
  const sides = [...read('app/veyrnox/_components/music/MusicCreationModeTabs.jsx').matchAll(/\{ value: '(\w+)', label: t\('([^']+)'\), icon: '(\w+)' \}/g)]
    .map(([, value, key, icon]) => ({ value, label: songEnglish[key], web: icons[icon] ?? icon }));
  assert.deepEqual(sides, controls.song.modeSwitch.map(({ value, label, web }) => ({ value, label, web })), `update ${LIST}`);
});

test('the Song page on the website has the title in the shared list', () => {
  for (const file of ['MusicServerStudio.jsx', 'MusicCreateStudio.jsx'])
  {
    const [, text] = read(`app/veyrnox/_components/music/${file}`).match(/<h1[^>]*>([^<]*)<\/h1>/) ?? [];
    const key = text?.match(/^\{t\('([^']+)'\)\}$/)?.[1];
    assert.equal(key ? songEnglish[key] : text, controls.song.title, `update ${LIST}`);
  }
});

test('the website box still has the corners in the shared list', () => {
  const [, rem] = read('app/globals.css').match(/--radius-2xl:\s*([\d.]+)rem/) ?? [];
  assert.equal(Number(rem) * 16, controls.boxRadius, `update ${LIST}`);
  assert.match(read('app/veyrnox/_components/create/PromptBox.js'), /rounded-2xl/);
});

test('the Image and Video form on the website matches the shared list', () => {
  const chips = read('app/veyrnox/app/create/CreateChips.js');
  const NAMES = { models: 'model' };
  const found = [...chips.matchAll(/<(?:ChipSelect|CreateControlMenu) assistantTarget="create\.(\w+)"[\s\S]*?icon="(\w+)"/g)].map(([, id, web]) => ({ id: NAMES[id] ?? id, web }));
  assert.deepEqual(found, controls.form.chips.map(({ id, web }) => ({ id, web })), `update ${LIST}`);
  const hint = chips.indexOf('<SmartCutShapeHint actor');
  assert.ok(hint > chips.indexOf(`create.${controls.form.shapeHintAfter}"`) && hint < chips.indexOf('create.aspect"'), `update ${LIST}`);
  const steps = [...read('app/veyrnox/_lib/createJourney.js').matchAll(/\{ id: '(\w+)' \}/g)].map(([, id]) => id);
  assert.deepEqual(steps, controls.form.steps, `update ${LIST}`);
});

test('the app has an icon for every Song chip on the website', () => {
  assert.equal(controls.song.lyricsChips.length, 4);
  for (const row of controls.song.lyricsChips) {
    assert.equal(row.pending, undefined, row.label);
    assert.match(read('apps/mobile/src/app/(app)/music/create.tsx'), new RegExp(`'${row.app}'|"${row.app}"`), row.label);
  }
});
