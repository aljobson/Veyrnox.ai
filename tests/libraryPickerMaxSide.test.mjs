import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overMaxSide } from '../app/veyrnox/_lib/libraryPickerLimits.mjs';
import { CRUN_UPSCALE_MAX_EDGE } from '../lib/crunImageTools.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];

test('L-2: an image over the tool side limit is flagged, others pass', () => {
  assert.equal(CRUN_UPSCALE_MAX_EDGE, 1024);
  assert.equal(overMaxSide(2048, 1024, CRUN_UPSCALE_MAX_EDGE), true);
  assert.equal(overMaxSide(800, 1025, CRUN_UPSCALE_MAX_EDGE), true);
  assert.equal(overMaxSide(1024, 1024, CRUN_UPSCALE_MAX_EDGE), false);
  assert.equal(overMaxSide(2048, 2048, undefined), false, 'no limit, nothing blocked');
  assert.equal(overMaxSide(0, 0, 1024), false, 'unknown size is left to the server');
});

test('L-2: Create passes the slot limit and the picker blocks over-size tiles with the reason shown', () => {
  assert.match(read('app/veyrnox/app/create/CreateNotices.js'), /<LibraryPicker kind=\{generationSlotKind\(libraryFor\)\}[^>]*\n\s*maxSide=\{model\?\.media\?\.\[libraryFor\]\?\.maxSide\}/);
  const picker = read('app/veyrnox/_components/LibraryPicker.js');
  assert.match(picker, /onClick=\{\(\) => \{ if \(!blocked\) onPick\(it\); \}\}/);
  assert.match(picker, /aria-disabled=\{blocked \|\| undefined\}/);
  assert.match(picker, /overMaxSide\(e\.currentTarget\.naturalWidth, e\.currentTarget\.naturalHeight, maxSide\)/);
  assert.match(picker, /\{blocked && <span[^>]*data-testid="library-picker-too-large"[^>]*>\{tooLargeText\}<\/span>\}/);
});

test('L-2: the reason is translated in every language', async () => {
  for (const locale of LOCALES) {
    const text = read(`lib/i18n/messages/${locale}.mjs`).match(/"public\.LibraryPicker\.tooLarge": "([^"]+)"/)?.[1];
    assert.ok(text && text.includes('{max}'), locale);
  }
});
