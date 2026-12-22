// UAT 22 Dec I-9: Library and editor video tiles move no bytes until they are pointed at, focused or played.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const TILES = [
  'app/veyrnox/_components/JobThumb.js',
  'app/veyrnox/_components/editor/LibraryGrid.js',
  'app/veyrnox/_components/LibraryPicker.js',
];

test('no Library or editor tile asks for video metadata on load', () => {
  for (const path of [...TILES, 'app/veyrnox/_components/LibraryClip.js']) {
    assert.doesNotMatch(read(path), /preload="metadata"/, path);
  }
});

test('the thumbnail and picker tiles use VideoPeek', () => {
  for (const path of TILES) {
    const source = read(path);
    assert.match(source, /import \{ VideoPeek \} from '\.\.?\/(\.\.\/)?VideoPeek';/, path);
    assert.match(source, /<VideoPeek /, path);
    assert.doesNotMatch(source, /<video /, path);
  }
});

test('VideoPeek shows a cover and loads the first frame only after a hover or focus', () => {
  const source = read('app/veyrnox/_components/VideoPeek.js');
  assert.match(source, /<VideoCover /);
  assert.match(source, /preload=\{peek \? 'metadata' : 'none'\}/);
  assert.match(source, /addEventListener\('pointerenter', wake\)/);
  assert.match(source, /addEventListener\('focusin', wake\)/);
  assert.match(source, /if \(peek && ref\.current\) ref\.current\.load\(\);/);
});

test('a Library clip waits to play before it loads, over the card cover', () => {
  assert.match(read('app/veyrnox/_components/LibraryClip.js'), /preload="none"/);
  assert.match(read('app/veyrnox/_components/LibraryJobCard.js'), /<VideoCover className="absolute inset-0"/);
});
