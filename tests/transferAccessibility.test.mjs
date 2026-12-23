import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const create = read('app/veyrnox/_components/SourcePickers.js');
const prompts = read('app/veyrnox/_components/PromptAssetPicker.jsx');
const music = read('app/veyrnox/_components/music/MusicSourceUploadPanel.jsx');
const publish = read('app/veyrnox/app/publish/DeviceUploads.js');

test('transfer ledgers use readable status text and wrap on narrow screens', () => {
  for (const source of [create, prompts, music, publish]) {
    assert.match(source, /text-vx-fg-body/);
    assert.match(source, /break-(?:all|words)/);
  }
  assert.match(music, /sm:basis-auto sm:text-right/);
  assert.match(publish, /sm:basis-auto sm:text-right/);
  assert.doesNotMatch(publish, /return `PRIVATE UPLOAD · \$\{transfer\.progress\}%`/);
});

test('transfer controls retain visible focus, touch targets and busy semantics', () => {
  assert.match(create, /min-h-12/);
  assert.match(create, /h-12 w-12/);
  assert.match(prompts, /h-11 w-11/);
  assert.match(music, /aria-busy=\{busy === 'uploading' \|\| busy === 'library'\}/);
  assert.match(publish, /aria-busy=\{busy\}/);
  assert.match(publish, /focusReadyId/);
  assert.match(publish, /restoreUploadFocus/);
  assert.match(publish, /aria-disabled=\{busy\}/);
  assert.match(prompts, /tabIndex=\{-1\}/);
  assert.match(prompts, /aria-hidden="true"/);
  assert.match(publish, /aria-hidden="true"/);
  assert.match(create, /aria-describedby=\{helpId\}/);
  assert.match(music, /aria-describedby="music-source-file-help"/);
  assert.match(music, /aria-atomic="true"/);
  assert.match(publish, /aria-atomic="true"/);
});

test('Music private uploads can be canceled and return focus for retry', () => {
  assert.match(music, /new AbortController\(\)/);
  // The words are translated (UAT L-5): the panel reads them from the catalogue.
  assert.match(music, /t\('app\.music\.suno\.upload\.cancel'\)/);
  assert.match(music, /setNotice\(t\('app\.music\.suno\.upload\.canceled'\)\)/);
  assert.match(music, /restoreUploadFocus/);
  assert.match(music, /uploadActionRef\.current\?\.focus\(\)/);
  assert.match(music, /readySourceRef\.current\?\.focus\(\)/);
  assert.match(music, /setFocusReadyId\(source\.id\)/);
  assert.match(music, /request = gatewayFetch/);
  assert.match(music, /put = putSourceFile/);
});
