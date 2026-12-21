// G-1 (UAT 2026-12-21): a no-cors <video>/<audio> load of an R2 signed URL is cached without CORS headers, so a later
// cors fetch() of the same URL failed. In-page byte reads now go through fetchMediaBytes, which never uses the cache.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fetchMediaBytes, MEDIA_FETCH_CACHE } from '../app/veyrnox/_lib/mediaFetch.js';

test('fetchMediaBytes always asks the network with cache no-store', async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push([url, init]); return new Response('ok'); };
  await fetchMediaBytes('https://r2.example/a.mp4?sig=1', undefined, fetcher);
  await fetchMediaBytes('https://r2.example/b.mp3', { credentials: 'omit', cache: 'force-cache', signal: null }, fetcher);
  assert.equal(MEDIA_FETCH_CACHE, 'no-store');
  assert.deepEqual(calls[0], ['https://r2.example/a.mp4?sig=1', { cache: 'no-store' }]);
  assert.deepEqual(calls[1], ['https://r2.example/b.mp3', { credentials: 'omit', cache: 'no-store', signal: null }]);
});

test('fetchMediaBytes uses the global fetch by default', async () => {
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response('ok'); };
  try { await fetchMediaBytes('https://r2.example/c.webm'); } finally { globalThis.fetch = original; }
  assert.deepEqual(seen, { url: 'https://r2.example/c.webm', init: { cache: 'no-store' } });
});

const MEDIA_READS = [
  ['app/veyrnox/_components/LocalPipExport.js', 'fetchMediaBytes(asset.url)'],
  ['app/veyrnox/_components/music/MusicStudioClipEditor.jsx', 'fetchMediaBytes(sourceUrl'],
  ['app/veyrnox/_components/music/MusicLibraryTabs.jsx', 'fetchMediaBytes(url)'],
  ['app/veyrnox/_components/music/video/VideoBeatPanel.jsx', 'fetchMediaBytes(url)'],
  ['app/veyrnox/_components/music/beat/useBeatLoopLayers.js', 'fetchMediaBytes(signed.url)'],
  ['app/veyrnox/_lib/music/beat/beatAssets.js', 'fetchMediaBytes(signed.url'],
  ['app/veyrnox/_lib/music/beat/beatSongAsset.js', 'fetchAudio: (url, options) => fetchMediaBytes(url'],
  ['app/veyrnox/_lib/music/beat/beatSongAsset.js', 'await fetchMediaBytes(signed.url'],
];

test('every in-page read of signed media bytes goes through fetchMediaBytes', () => {
  for (const [file, call] of MEDIA_READS) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(source.includes(call), `${file} reads media with ${call}`);
    assert.doesNotMatch(source, /\bawait fetch\((asset\.url|signed\.url|sourceUrl|url)\b/, `${file} has no plain fetch of a media URL`);
  }
});

test('crossOrigin is set only where the page reads the media bytes', () => {
  const studio = readFileSync(new URL('../app/veyrnox/_components/music/MusicStudioWorkspace.jsx', import.meta.url), 'utf8');
  // The studio <audio> feeds Web Audio effects and the clip editor, which read its samples.
  assert.match(studio, /<MusicPrivateAudio ref=\{audioRef\} crossOrigin="anonymous"/);
  const crop = readFileSync(new URL('../app/veyrnox/_components/music/MusicCropDialog.jsx', import.meta.url), 'utf8');
  // A plain preview player only plays, so it stays without crossOrigin.
  assert.doesNotMatch(crop, /crossOrigin/);
});
