import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TAPE_HUES, TAPE_PATTERNS, tapeLook } from '../app/veyrnox/_lib/tapeLook.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { code } = transformSync(read('app/veyrnox/_components/MediaTape.jsx'), { loader: 'jsx', jsx: 'automatic', format: 'esm' });
const { SongTape, VideoCover } = await import(`data:text/javascript,${encodeURIComponent(code
  .replace('"react/jsx-runtime"', `"${import.meta.resolve('react/jsx-runtime')}"`)
  .replace('"../_lib/tapeLook.mjs"', `"${new URL('../app/veyrnox/_lib/tapeLook.mjs', import.meta.url)}"`))}`);

test('an id always gets the same tape, and a shelf uses every colour and layout', () => {
  assert.deepEqual(tapeLook('job-1'), tapeLook('job-1'));
  const looks = Array.from({ length: 300 }, (_, n) => tapeLook(`job-${n}`));
  assert.equal(new Set(looks.map((look) => `${look.name}${look.pattern}`)).size, TAPE_HUES.length * TAPE_PATTERNS);
  assert.ok(tapeLook(undefined).fill && tapeLook(null).fill);
});

test('the phone uses the same colours in the same order', () => {
  const names = read('apps/mobile/src/lib/tapeLook.ts').match(/TAPE_HUES[^=]*= \[([^\]]*)\]/)[1].match(/\w+/g);
  assert.deepEqual(names, TAPE_HUES.map((hue) => hue.name));
  const theme = read('apps/mobile/src/theme.ts');
  for (const { name, fill, glow } of TAPE_HUES) assert.ok(theme.includes(`${name}: { fill: '${fill}', glow: '${glow}' }`), name);
  assert.doesNotMatch(names.join(), /orange|amber/, 'amber is the money colour');
});

test('every tape is decoration, and only a moving song turns', () => {
  for (const Tape of [SongTape, VideoCover]) assert.match(renderToStaticMarkup(React.createElement(Tape, { id: 'a' })), /^<\w+ aria-hidden="true"/);
  assert.match(renderToStaticMarkup(React.createElement(SongTape, { id: 'a' })), /data-playing="false"/);
  assert.match(renderToStaticMarkup(React.createElement(SongTape, { id: 'a', moving: true })), /data-playing="true"/);
});

test('audio and video never share an icon', () => {
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(VideoCover, {})), /vx-reel|vx-cassette/);
  const icons = read('app/veyrnox/_components/ShelfIcon.jsx');
  assert.match(icons, /audio: 'songs'/);
  assert.doesNotMatch(icons.match(/  video: .*/)[0], /circle/);
});
