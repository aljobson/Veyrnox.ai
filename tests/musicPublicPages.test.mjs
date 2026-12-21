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
  const profile = async (name, args) => (name === 'music_read_public_profile' && args.p_handle === 'ana' ? { ok: true, profile: { handle: 'ana', display_name: 'Ana' } } : { ok: false });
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
