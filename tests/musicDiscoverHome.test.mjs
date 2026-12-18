import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LICENSED_MUSIC_TRACKS } from '../lib/licensedMusicCatalog.js';
import { MUSIC_DISCOVER_LISTED_BEATS } from '../lib/musicDiscover.js';
import {
  buildMoodBrowseRows,
  buildMoodCollections,
  buildMusicShortcuts,
  buildPersonalRows,
  formatDiscoverDuration,
  isPlayableLicensedTrack,
  isPlayableSampleBeat,
  readDiscoverBrowseState,
  saveDiscoverBrowseState,
} from '../app/veyrnox/_lib/music/discoverModel.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('mood collections and rows withhold unplayable items and omit empty rows', () => {
  const brokenTrack = { id: 'broken', title: 'Broken', file: '', artwork: '', durationSec: 0, category: 'BrokenMood' };
  const brokenBeat = { id: 'bad-beat', title: 'Bad Beat', artwork: '', bpm: 0, mood: 'BrokenMood' };
  assert.equal(isPlayableLicensedTrack(brokenTrack), false);
  assert.equal(isPlayableSampleBeat(brokenBeat), false);

  const collections = buildMoodCollections([...LICENSED_MUSIC_TRACKS, brokenTrack], [...MUSIC_DISCOVER_LISTED_BEATS, brokenBeat]);
  assert.ok(collections.length >= 10);
  assert.equal(collections.some((c) => c.mood === 'BrokenMood'), false);
  for (const collection of collections) {
    assert.ok(collection.artwork.startsWith('/music-'), `collection ${collection.mood} has real artwork`);
    assert.ok(collection.count > 0);
  }

  const rows = buildMoodBrowseRows(LICENSED_MUSIC_TRACKS, MUSIC_DISCOVER_LISTED_BEATS, { mood: 'All', query: '' });
  assert.equal(rows[0].id, 'row:templates');
  assert.equal(rows[0].items.length, MUSIC_DISCOVER_LISTED_BEATS.length);
  assert.ok(rows.every((row) => row.items.length > 0));

  const empty = buildMoodBrowseRows(LICENSED_MUSIC_TRACKS, MUSIC_DISCOVER_LISTED_BEATS, { mood: 'All', query: 'zzz-no-such-track-999' });
  assert.deepEqual(empty, []);
});

test('personal rows stay strictly private and preserve failed personal items for Retry', () => {
  const { recentlyPlayed, yourSongs } = buildPersonalRows(
    [
      { id: 'h-1', title: 'Played Track', audio_url: '/api/v1/music/songs/h-1/audio', duration_seconds: 95 },
      { id: 'h-fail', title: 'Failed History', status: 'failed', audio_url: null },
    ],
    [
      { id: 's-1', title: 'Owned Ready', audio_url: '/api/v1/music/songs/s-1/audio', duration_seconds: 120 },
      { id: 's-fail', title: 'Owned Failed', status: 'failed', audio_url: null },
      { id: 's-unplayable', title: 'Pending No Audio', status: 'completed', audio_url: null },
    ],
  );
  assert.equal(recentlyPlayed.length, 1);
  assert.equal(recentlyPlayed[0].id, 'h-1');
  assert.equal(recentlyPlayed[0].duration, '1:35');
  assert.equal(yourSongs.length, 2);
  assert.equal(yourSongs[0].failed, false);
  assert.equal(yourSongs[1].id, 's-fail');
  assert.equal(yourSongs[1].failed, true);
  assert.equal(yourSongs[1].detailHref, '/app/music/songs/s-fail');
  assert.equal(formatDiscoverDuration(245), '4:05');
});

test('shortcuts gate Songs, Albums, Playlists, and Beats strictly on enabled flags', () => {
  assert.deepEqual(buildMusicShortcuts({}), []);
  const all = buildMusicShortcuts({ library: true, albums: true, playlists: true, beats: true });
  assert.deepEqual(all.map((s) => s.id), ['songs', 'albums', 'playlists', 'beats']);
  assert.deepEqual(all.map((s) => s.href), [
    '/app/music/library',
    '/app/music/albums',
    '/app/music/playlists',
    '/app/music/beats',
  ]);
  const partial = buildMusicShortcuts({ library: true, albums: false, playlists: true, beats: false });
  assert.deepEqual(partial.map((s) => s.id), ['songs', 'playlists']);
});

test('browse state saves and restores query, mood, row, scroll, tile, and playback position', () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  saveDiscoverBrowseState(storage, {
    query: 'skyward',
    mood: 'Ambient & atmospheric',
    seeAllRow: 'row:mood:ambient-atmospheric',
    scrollRowId: 'row:mood:ambient-atmospheric',
    scrollLeft: 320,
    tileId: 'licensed:scott-buckley-skyward',
    playbackId: 'licensed:scott-buckley-skyward',
    playbackTime: 42.5,
  });
  const restored = readDiscoverBrowseState(storage);
  assert.deepEqual(restored, {
    query: 'skyward',
    mood: 'Ambient & atmospheric',
    seeAllRow: 'row:mood:ambient-atmospheric',
    scrollRowId: 'row:mood:ambient-atmospheric',
    scrollLeft: 320,
    tileId: 'licensed:scott-buckley-skyward',
    playbackId: 'licensed:scott-buckley-skyward',
    playbackTime: 42.5,
  });
});

test('MusicDiscoverHome meets Designer conditions: Create not Make, single player, 48px controls, no fake badges', () => {
  const src = read('app/veyrnox/_components/music/MusicDiscoverHome.jsx');
  const css = read('app/veyrnox/veyrnox.css');
  const library = read('app/veyrnox/_components/music/MusicServerLibrary.jsx');

  // Slim header with centred search and one mint Create button (never "Make")
  assert.match(src, /data-testid="music-discover-create-cta"/);
  assert.match(src, /bg-vx-accent.*text-vx-accent-ink/);
  assert.match(src, /musicDiscover\.home\.createCta/);
  assert.doesNotMatch(src, />\s*Make\b/);

  // Single-player audio focus coordination, no autoplay
  assert.match(src, /claimAudioFocus\(AUDIO_FOCUS_ID/);
  assert.match(src, /releaseAudioFocus\(AUDIO_FOCUS_ID\)/);
  assert.doesNotMatch(src, /autoPlay/);

  // Round previous/next buttons rendered conditionally at row edges
  assert.match(src, /edges\.prev \?/);
  assert.match(src, /edges\.next \?/);
  assert.match(src, /h-12 w-12/);

  // See all & Back restoration
  assert.match(src, /musicDiscover\.home\.seeAll/);
  assert.match(src, /musicDiscover\.home\.back/);

  // 1200px 264px side column + 184-216px square covers + reduced motion in CSS
  assert.match(css, /@media \(min-width: 1200px\)/);
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) 264px/);
  assert.match(css, /prefers-reduced-motion: reduce/);

  // Music Library empty "Create a song" and zero-match "Clear filters"
  assert.match(library, />Create a song<\/Link>/);
  assert.match(library, />Clear filters<\/button>/);
  assert.match(library, /Recent covers/);
});

test('MusicDiscoverHome guards private rows, playback races, and focus restore against account switch and selector injection', () => {
  const src = read('app/veyrnox/_components/music/MusicDiscoverHome.jsx');

  // Monotonic request guard + account render gate on loadPersonal
  assert.match(src, /personalRequestIdRef = useRef\(0\)/);
  assert.match(src, /const requestId = \+\+personalRequestIdRef\.current/);
  assert.match(src, /if \(personalRequestIdRef\.current !== requestId\) return/);
  assert.match(src, /personalRequestIdRef\.current \+= 1/);
  assert.match(src, /account && personalState\.accountId === account/);

  // stopPlayback() called on account change and increments playTokenRef
  assert.match(src, /useEffect\(\(\) => \(\) => stopPlayback\(\), \[account, stopPlayback\]\)/);
  assert.match(src, /playTokenRef = useRef\(0\)/);
  assert.match(src, /playTokenRef\.current \+= 1/);

  // Monotonic play-token guard across await gatewayFetch and post-await cancellation check
  assert.match(src, /const playToken = \+\+playTokenRef\.current/);
  assert.match(src, /await gatewayFetch\(src\.replace\(\/\^\\\/api\\\/v1\/, ''\)\);\s*if \(playTokenRef\.current !== playToken\) return;/);

  // Safe dataset match instead of interpolated document.querySelector
  assert.doesNotMatch(src, /document\.querySelector\(`?\[data-discover-tile=/);
  assert.match(src, /tile\.dataset\?\.discoverTile === targetTile/);
});
