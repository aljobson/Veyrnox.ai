import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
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

// The component itself, with its imports replaced: who is signed in comes from `session`.
const session = { account: null, subscribed: null };
globalThis.__recentSongsSession = session;
const stub = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const { code } = transformSync(readFileSync('app/veyrnox/_components/music/MusicRecentSongs.jsx', 'utf8'), { loader: 'jsx', jsx: 'automatic', format: 'esm' });
const imports = {
  'react/jsx-runtime': import.meta.resolve('react/jsx-runtime'),
  react: stub('export const useCallback = (f) => f; export const useEffect = () => {}; export const useState = (v) => [v, () => {}]; export const useSyncExternalStore = (subscribe, read) => { globalThis.__recentSongsSession.subscribed = subscribe.name; return read(); };'),
  'next/link': stub('export default function Link() { return null; }'),
  '../../../../components/I18nProvider': stub('export const useI18n = () => ({ t: (id) => id });'),
  '../../_lib/gateway': stub('export const gatewayFetch = async () => ({ songs: [] });'),
  '../../_lib/music/recentSongs.mjs': stub('export const recentSongs = () => [];'),
  '../../_lib/useMusicAudioSrc': stub('export function MusicPrivateAudio() { return null; }'),
  '../MediaTape': stub('export function SongCover() { return null; }'),
  '../../../lib/authClient': stub('export function onSessionChange() {} export const getStoredUserId = () => globalThis.__recentSongsSession.account;'),
};
const wired = Object.entries(imports).reduce((out, [name, url]) => out.replace(`"${name}"`, `"${url}"`), code);
const { MusicRecentSongs } = await import(`data:text/javascript,${encodeURIComponent(wired)}`);

test('signed out, the panel mounts nothing, so it asks for nothing and no sign-in dialog opens', () => {
  session.account = null;
  assert.equal(MusicRecentSongs({ shownJobIds: [] }), null);
});

test('the list belongs to one account: sign-out removes it and another account starts empty', () => {
  session.account = 'account-a';
  const first = MusicRecentSongs({ shownJobIds: [] });
  assert.equal(session.subscribed, 'onSessionChange');
  assert.equal(first.key, 'account-a');
  session.account = 'account-b';
  assert.equal(MusicRecentSongs({ shownJobIds: [] }).key, 'account-b');
  session.account = null;
  assert.equal(MusicRecentSongs({ shownJobIds: [] }), null);
});

test('the create page lists recent songs', () => {
  const panel = readFileSync('app/veyrnox/_components/music/MusicRecentSongs.jsx', 'utf8');
  const studio = readFileSync('app/veyrnox/_components/music/MusicCreateResults.jsx', 'utf8');
  assert.match(panel, /gatewayFetch\('\/music\/songs\?limit=5'\)/);
  assert.match(studio, /<MusicRecentSongs key=\{reconciled\} shownJobIds=\{/);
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
