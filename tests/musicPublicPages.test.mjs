import test from 'node:test';
import assert from 'node:assert/strict';
import { isUnpublishedTrackPage, readPublishedTrack, readPublicProfile, trackPageTitle, creatorPageTitle } from '../lib/musicPublicPages.js';

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'k' };
const SLUG = 'a1b2c3d4e5f60718293a4b5c';
const tracks = published => async (name, args, options) => {
  assert.equal(name, 'music_resolve_publication');
  assert.equal(options.timeoutMs, 2000);
  return published.includes(args.p_slug) ? { ok: true, track: { title: 'Night Signal', display_name: 'Ana', handle: 'ana' } } : { ok: false, error: 'not_found' };
};

test('an unpublished or malformed track address answers a real 404 (UAT G-3)', async () => {
  const read = tracks([SLUG]);
  assert.equal(await isUnpublishedTrackPage(`/music/tracks/${'f'.repeat(24)}`, cfg, read), true);
  assert.equal(await isUnpublishedTrackPage(`/veyrnox/music/tracks/${'f'.repeat(24)}/`, cfg, read), true);
  assert.equal(await isUnpublishedTrackPage(`/music/tracks/${SLUG}`, cfg, read), false);
  const never = async () => { throw new Error('no read expected'); };
  assert.equal(await isUnpublishedTrackPage('/music/tracks/night-signal', cfg, never), true);
  assert.equal(await isUnpublishedTrackPage('/music/tracks/%E0%A4%A', cfg, never), true);
});

test('other paths, no config and a failed read let the page decide', async () => {
  const never = async () => { throw new Error('no read expected'); };
  for (const p of ['/music', '/music/tracks', `/music/tracks/${SLUG}/x`, '/music/creators/ana', undefined]) assert.equal(await isUnpublishedTrackPage(p, cfg, never), false, String(p));
  assert.equal(await isUnpublishedTrackPage(`/music/tracks/${SLUG}`, {}, never), false);
  assert.equal(await isUnpublishedTrackPage(`/music/tracks/${SLUG}`, cfg, never), false);
});

test('track and creator reads validate first and return null when missing', async () => {
  const never = async () => { throw new Error('no read expected'); };
  assert.equal(await readPublishedTrack('nope', cfg, never), null);
  assert.equal(await readPublicProfile('A!', cfg, never), null);
  assert.equal((await readPublishedTrack(SLUG, cfg, tracks([SLUG]))).title, 'Night Signal');
  const profile = async (name, args) => (name === 'music_read_public_profile' && args.p_handle === 'ana' ? { ok: true, profile: { handle: 'ana', display_name: 'Ana' }, tracks: [{ slug: SLUG }] } : { ok: false });
  assert.deepEqual(await readPublicProfile('ana', cfg, profile), { handle: 'ana', display_name: 'Ana' });
  assert.equal(await readPublicProfile('bob', cfg, profile), null);
});

test('page titles name the track and creator', () => {
  assert.equal(trackPageTitle({ title: 'Night Signal', display_name: 'Ana', handle: 'ana' }), 'Night Signal — Ana');
  assert.equal(trackPageTitle({ title: 'Night Signal', handle: 'ana' }), 'Night Signal — @ana');
  assert.equal(trackPageTitle({ title: ' ' }), null);
  assert.equal(trackPageTitle(null), null);
  assert.equal(creatorPageTitle({ display_name: 'Ana', handle: 'ana' }), 'Ana');
  assert.equal(creatorPageTitle({ handle: 'ana' }), '@ana');
  assert.equal(creatorPageTitle(null), null);
});

// UAT 2026-12-21 C-8 (security M-1): the page metadata read follows the API rule, so an emptied profile is
// missing exactly like an unknown handle and its display name never reaches the title or og data.
const ALBUM = { id: '33333333-3333-4333-8333-333333333333', slug: 'b'.repeat(24), album_type: 'ep', handle: 'ana',
  creator_id: '22222222-2222-4222-8222-222222222222', title: 'Harbour', description: '', published_at: '2026-12-01T00:00:00Z', tracks: [] };
const creator = ({ tracks = [], albums } = {}) => {
  const calls = [];
  const call = async (name, args) => {
    calls.push(name);
    if (name === 'music_read_public_profile') return args.p_handle === 'ana' ? { ok: true, profile: { handle: 'ana', display_name: 'Ana' }, tracks } : { ok: false, error: 'not_found' };
    if (name === 'music_list_profile_albums') { if (albums instanceof Error) throw albums; return albums; }
    throw new Error(`unexpected ${name}`);
  };
  return { calls, call };
};

test('an emptied creator profile reads as missing, exactly like an unknown handle', async () => {
  for (const albumsOn of [false, true]) {
    const { call } = creator({ albums: { ok: true, albums: [] } });
    assert.equal(await readPublicProfile('ana', cfg, call, { albums: albumsOn }), null, `albums ${albumsOn}`);
    assert.equal(await readPublicProfile('bob', cfg, call, { albums: albumsOn }), null);
  }
  // Albums off: no album read, and a profile with no songs is missing.
  const off = creator({ albums: new Error('no album read expected') });
  assert.equal(await readPublicProfile('ana', cfg, off.call), null);
  assert.deepEqual(off.calls, ['music_read_public_profile']);
  // An album that does not pass the public filter is not content.
  assert.equal(await readPublicProfile('ana', cfg, creator({ albums: { ok: true, albums: [{ ...ALBUM, id: 'bad' }] } }).call, { albums: true }), null);
});

test('a creator with a song, or with albums on a published album, is found; a failed album read is unknown', async () => {
  assert.deepEqual(await readPublicProfile('ana', cfg, creator({ tracks: [{ slug: SLUG }] }).call), { handle: 'ana', display_name: 'Ana' });
  assert.deepEqual(await readPublicProfile('ana', cfg, creator({ albums: { ok: true, albums: [ALBUM] } }).call, { albums: true }), { handle: 'ana', display_name: 'Ana' });
  await assert.rejects(readPublicProfile('ana', cfg, creator({ albums: { ok: false } }).call, { albums: true }));
  await assert.rejects(readPublicProfile('ana', cfg, creator({ albums: new Error('down') }).call, { albums: true }));
});
