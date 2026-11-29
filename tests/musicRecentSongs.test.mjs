import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { recentSongs } from '../app/veyrnox/_lib/music/recentSongs.mjs';

const song = (n, over = {}) => ({ id: `s${n}`, title: `Song ${n}`, job_id: `j${n}`, audio_url: `/api/v1/jobs/j${n}/asset`, ...over });

test('keeps playable songs, newest first as the server sends them', () => {
  assert.deepEqual(recentSongs({ songs: [song(2), song(1)] }, []).map((s) => s.id), ['s2', 's1']);
});

test('a song already shown under the current creation is not listed twice', () => {
  assert.deepEqual(recentSongs({ songs: [song(2), song(1)] }, ['j2']).map((s) => s.id), ['s1']);
});

test('drops rows that cannot be shown or played, and survives a bad body', () => {
  const rows = [null, song(1, { id: '' }), song(2, { title: 5 }), song(3, { audio_url: 'https://elsewhere.example/a.mp3' }), song(4)];
  assert.deepEqual(recentSongs({ songs: rows }, []).map((s) => s.id), ['s4']);
  for (const body of [null, undefined, {}, { songs: 'no' }]) assert.deepEqual(recentSongs(body, []), []);
});

test('the create page lists recent songs without opening a sign-in dialog', () => {
  const panel = readFileSync('app/veyrnox/_components/music/MusicRecentSongs.jsx', 'utf8');
  const studio = readFileSync('app/veyrnox/_components/music/MusicServerStudio.jsx', 'utf8');
  assert.match(panel, /gatewayFetch\('\/music\/songs\?limit=5', \{ promptOnAuth: false \}\)/);
  assert.match(studio, /<MusicRecentSongs shownJobIds=\{/);
});

test('every string the panel uses exists in every locale', async () => {
  const codes = (Array.isArray(LOCALES) ? LOCALES : Object.keys(LOCALES)).map((l) => (typeof l === 'string' ? l : l.code));
  for (const code of codes) {
    const messages = (await import(`../lib/i18n/messages/app/${code}.mjs`)).default;
    for (const id of ['app.music.beat.shell.library', 'app.music.beat.ui.could.not.load.your.songs', 'app.music.beat.ui.try.again']) {
      assert.equal(typeof messages[id], 'string', `${code} ${id}`);
    }
  }
});
