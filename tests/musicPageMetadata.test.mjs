import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './helpers/publicSiteRender.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { readPublicProfile, creatorPageTitle } from '../lib/musicPublicPages.js';

// UAT F-1: the public track and creator pages set their own canonical, og:url
// and title instead of inheriting the home page's.
const { musicPageMetadata } = fixture('en', '/music').load('app/veyrnox/_lib/musicPageMetadata.js');
const t = translator('en', { 'meta.siteTitle': '{title} — Veyrnox.ai' });
const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'k' };
const base = { locale: 'en', t, cfg, enabled: () => true, key: 'x', titleOf: r => r?.title || null, fallback: 'Track' };

test('a found track sets its own title, canonical and og:url', async () => {
  const meta = await musicPageMetadata({ ...base, path: '/music/tracks/a1b2c3d4e5f60718293a4b5c', read: async () => ({ title: 'Night Signal — Ana' }) });
  assert.equal(meta.title, 'Night Signal — Ana');
  assert.equal(meta.alternates.canonical, '/music/tracks/a1b2c3d4e5f60718293a4b5c');
  assert.equal(meta.openGraph.url, '/music/tracks/a1b2c3d4e5f60718293a4b5c');
  assert.equal(meta.openGraph.title, 'Night Signal — Ana — Veyrnox.ai');
  assert.equal(meta.robots, undefined);
});

test('a missing record keeps the generic title, its own canonical, and is not indexed', async () => {
  const meta = await musicPageMetadata({ ...base, path: '/music/creators/ana', read: async () => null, fallback: 'Creator' });
  assert.equal(meta.title, 'Creator');
  assert.equal(meta.alternates.canonical, '/music/creators/ana');
  assert.equal(meta.openGraph.url, '/music/creators/ana');
  assert.deepEqual(meta.robots, { index: false });
});

test('a failed read keeps the generic title without hiding the page', async () => {
  const meta = await musicPageMetadata({ ...base, path: '/music/creators/ana', read: async () => { throw new Error('down'); } });
  assert.equal(meta.title, 'Track');
  assert.equal(meta.robots, undefined);
  assert.equal(meta.alternates.canonical, '/music/creators/ana');
});

test('a translated page reads its locale canonical', async () => {
  const meta = await musicPageMetadata({ ...base, locale: 'de', path: '/music/creators/ana', read: async () => ({ title: 'Ana' }) });
  assert.equal(meta.alternates.canonical, '/de/music/creators/ana');
  assert.equal(meta.openGraph.url, '/de/music/creators/ana');
});

// UAT 2026-12-21 C-8 (security M-1): an emptied creator profile gets the same metadata as an unknown handle:
// the generic title, noindex, and no display name anywhere. Both answer the same page status, since the page
// renders the same not-found view for each.
test('an emptied creator profile has the same metadata as an unknown handle', async () => {
  const call = async (name, args) => (name === 'music_read_public_profile' && args.p_handle === 'ana'
    ? { ok: true, profile: { handle: 'ana', display_name: 'Ana Private' }, tracks: [] } : { ok: false, error: 'not_found' });
  const page = (handle) => musicPageMetadata({ ...base, titleOf: creatorPageTitle, fallback: 'Creator', key: handle, path: '/music/creators/x',
    read: (key, c) => readPublicProfile(key, c, call, { albums: false }) });
  const emptied = await page('ana'), unknown = await page('bob');
  assert.deepEqual(emptied, unknown);
  assert.equal(emptied.title, 'Creator');
  assert.deepEqual(emptied.robots, { index: false });
  assert.doesNotMatch(JSON.stringify(emptied), /Ana Private/);
});
