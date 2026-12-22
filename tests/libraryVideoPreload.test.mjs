// UAT 22 Dec I-9 and review L-7: a video tile with a real poster image moves no bytes until it is pointed at,
// focused or played; a tile without one loads its first frame at once, so it is never a bare clapperboard
// (Ready celebration, Wins and Publish use JobThumb; touch screens never hover).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasPoster, videoPreload } from '../app/veyrnox/_lib/videoPreload.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const TILES = [
  'app/veyrnox/_components/JobThumb.js',
  'app/veyrnox/_components/editor/LibraryGrid.js',
  'app/veyrnox/_components/LibraryPicker.js',
];
const VIDEOS = ['app/veyrnox/_components/VideoPeek.js', 'app/veyrnox/_components/LibraryClip.js'];

test('with a poster a tile loads nothing until woken; without one it loads the first frame at once', () => {
  assert.equal(videoPreload({ poster: 'https://cdn.example/p.jpg' }), 'none');
  assert.equal(videoPreload({ poster: 'https://cdn.example/p.jpg', woken: true }), 'metadata');
  for (const poster of [undefined, null, '', '   ', 42]) {
    assert.equal(hasPoster(poster), false, String(poster));
    assert.equal(videoPreload({ poster }), 'metadata', String(poster));
    assert.equal(videoPreload({ poster, woken: true }), 'metadata', String(poster));
  }
  assert.equal(videoPreload(), 'metadata');
});

test('VideoPeek and LibraryClip take their preload from the poster rule, never a fixed "none"', () => {
  for (const path of VIDEOS) {
    const source = read(path);
    assert.match(source, /import \{ hasPoster, videoPreload \} from '\.\.\/_lib\/videoPreload\.mjs';/, path);
    assert.match(source, /preload=\{videoPreload\(\{ poster/, path);
    assert.match(source, /poster=\{/, path);
    assert.doesNotMatch(source, /preload="none"/, path);
  }
  const peek = read('app/veyrnox/_components/VideoPeek.js');
  assert.match(peek, /<VideoCover /, 'the cover shows while the first frame loads');
  assert.match(peek, /if \(!host \|\| !posterUrl\) return undefined;/, 'hover and focus wake only a poster tile');
  assert.match(peek, /addEventListener\('pointerenter', wake\)/);
  assert.match(peek, /addEventListener\('focusin', wake\)/);
  assert.match(peek, /if \(peek && posterUrl && ref\.current\) ref\.current\.load\(\);/);
});

test('no tile hard-codes a preload, and every video tile goes through VideoPeek', () => {
  for (const path of TILES) {
    const source = read(path);
    assert.match(source, /import \{ VideoPeek \} from '\.\.?\/(\.\.\/)?VideoPeek';/, path);
    assert.match(source, /<VideoPeek /, path);
    assert.doesNotMatch(source, /<video /, path);
    assert.doesNotMatch(source, /preload=/, path);
  }
  assert.match(read('app/veyrnox/_components/LibraryJobCard.js'), /<VideoCover className="absolute inset-0"/);
});

// Rendered markup (react-dom/server; CI has the packages): the attribute the browser sees in both cases.
test('rendered tiles: no poster loads metadata, a poster loads nothing and shows the poster', async (t) => {
  let React;
  let fixture;
  let appMessagesFor;
  try {
    React = await import('react');
    ({ fixture } = await import('./helpers/publicSiteRender.mjs'));
    ({ appMessagesFor } = await import('../lib/i18n/appMessages.mjs'));
  } catch {
    t.skip('react is not installed here; CI runs this');
    return;
  }
  const f = fixture('en', '/app/library', { messages: await appMessagesFor('en') });
  const { VideoPeek } = f.load('app/veyrnox/_components/VideoPeek.js');
  const { LibraryClip } = f.load('app/veyrnox/_components/LibraryClip.js');
  const src = 'https://media.example/clip.mp4';
  const poster = 'https://media.example/clip.jpg';
  const bare = f.render(React.createElement(VideoPeek, { src, label: 'Clip' }));
  assert.match(bare, /preload="metadata"/);
  assert.doesNotMatch(bare, /poster=/);
  const posted = f.render(React.createElement(VideoPeek, { src, poster, label: 'Clip' }));
  assert.match(posted, /preload="none"/);
  assert.match(posted, /poster="https:\/\/media\.example\/clip\.jpg"/);
  const cardRef = { current: null };
  assert.match(f.render(React.createElement(LibraryClip, { cardRef, src })), /preload="metadata"/);
  assert.match(f.render(React.createElement(LibraryClip, { cardRef, src, poster })), /preload="none"/);
});
