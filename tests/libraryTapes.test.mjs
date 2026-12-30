import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const load = async (path, swaps = {}) => {
  const { code } = transformSync(read(path), { loader: 'jsx', jsx: 'automatic', format: 'esm' });
  const wired = Object.entries({ 'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'), ...swaps })
    .reduce((out, [name, url]) => out.replace(`"${name}"`, `"${url}"`), code);
  return import(`data:text/javascript,${encodeURIComponent(wired)}`);
};
const { SongCover, VideoCover } = await load('app/veyrnox/_components/MediaTape.jsx');
const html = (Component, props = {}) => renderToStaticMarkup(React.createElement(Component, props));

test('a song with cover art shows the art itself', () => {
  assert.match(html(SongCover, { src: '/cover.jpg', alt: 'Cover of Song' }), /^<img src="\/cover\.jpg" alt="Cover of Song"/);
});

test('a song without cover art is a flat neutral tile with one waveform mark, hidden from assistive tech', () => {
  const tile = html(SongCover);
  assert.match(tile, /^<div aria-hidden="true"/);
  assert.match(tile, /bg-vx-panel-raised text-vx-fg-muted/);
  assert.equal((tile.match(/<svg/g) || []).length, 1);
  assert.doesNotMatch(tile, /style=|gradient|#[0-9a-f]{6}/i, 'no per-song colour');
});

test('every song tile looks the same, whatever the song', () => {
  assert.equal(html(SongCover, { className: 'h-14' }), html(SongCover, { className: 'h-14' }));
});

test('no song surface draws a cassette, reel or meter, and nothing spins', () => {
  const surfaces = ['app/veyrnox/_components/MediaTape.jsx', 'app/veyrnox/_components/SongPlayer.js', 'app/veyrnox/veyrnox.css'];
  for (const path of surfaces) assert.doesNotMatch(read(path), /cassette|vx-reel|vx-meter|tapeLook/i, path);
});

test('audio and video never share an icon', () => {
  assert.doesNotMatch(html(VideoCover), /<line/);
  const icons = read('app/veyrnox/_components/ShelfIcon.jsx');
  assert.match(icons, /music: 'songs', sound: 'hooks'/);
  assert.doesNotMatch(icons.match(/  video: .*/)[0], /circle/);
});

const { SongPlayer } = await load('app/veyrnox/_components/SongPlayer.js', {
  './AudioBar': `data:text/javascript,${encodeURIComponent("export const VxAudio = 'audio';")}`,
  './MediaTape': `data:text/javascript,${encodeURIComponent(`export function SongCover() { return null; }`)}`,
});

test('the audio result is the shared audio bar under the song tile, labelled for screen readers', () => {
  const markup = html(SongPlayer, { src: '/a.mp3', label: 'Result' });
  assert.match(markup, /<audio[^>]*aria-label="Result"/);
  assert.doesNotMatch(markup, /<svg/);
  assert.doesNotMatch(read('app/veyrnox/_components/SongPlayer.js'), /<audio\b/);
});

test('the audio result preview uses the song player and grows with it', () => {
  const preview = read('app/veyrnox/_components/JobAssetPreview.js');
  assert.match(preview, /<SongPlayer src=\{asset\.url\}/);
  assert.doesNotMatch(preview, /<audio /);
  const audioBranch = preview.slice(preview.indexOf("startsWith('audio/')"), preview.indexOf('SongPlayer src'));
  assert.doesNotMatch(audioBranch, /absolute inset-0/);
});

test('music shelves: Hooks, Cover Art and the selected shelf each read on their own', () => {
  const icons = read('app/veyrnox/_components/ShelfIcon.jsx');
  const glyph = (key) => icons.match(new RegExp(`^ {2}${key}: '([^']+)'`, 'm'))[1];
  assert.notEqual(glyph('hooks'), glyph('songs'));
  assert.notEqual(glyph('coverArt'), glyph('covers'));
  assert.match(icons, /image: 'covers'/);
  assert.match(icons, /isSelected \? ' ring-2 ring-vx-fg ring-offset-2 ring-offset-vx-panel-raised'/);
  assert.match(icons, /coverArt: '#/);
  const shelves = read('app/veyrnox/_components/music/MusicServerLibrary.jsx');
  assert.match(shelves, /icon: 'coverArt', label: 'Cover Art'/);
  assert.match(shelves, /isSelected=\{collection === item\.value\}/);
});

test('web shelf icons are the Phosphor icons the phone app renders', () => {
  const icons = read('app/veyrnox/_components/ShelfIcon.jsx');
  assert.match(icons, /viewBox="0 0 256 256"/);
  const sources = Object.fromEntries([...icons.matchAll(/^ {2}(\w+): '[^']+', \/\/ ([a-z-]+)$/gm)].map(([, key, file]) => [key, file]));
  assert.deepEqual(Object.keys(sources).sort(), ['all', 'coverArt', 'covers', 'history', 'hooks', 'liked', 'mixes', 'songs', 'trash', 'uploads', 'video']);
  for (const key of ['all', 'songs', 'liked', 'mixes', 'hooks', 'covers', 'coverArt', 'trash', 'video']) {
    assert.ok(existsSync(`apps/mobile/assets/icons/${sources[key]}.png`), `${key}: phone has no ${sources[key]}.png`);
  }
});
