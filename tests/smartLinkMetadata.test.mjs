import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { translator } from '../lib/i18n/translate.mjs';

// UAT 22 Dec L-3: /s/<slug> doubled the brand in its title, pointed its canonical at
// the home page and kept the generic og:title.
const { smartLinkMetadata } = fixture('en', '/s/x').load('app/veyrnox/_lib/smartLinkMetadata.js');
const t = translator('en', {
  'meta.siteTitle': '{title} — Veyrnox.ai',
  'smartlink.description': 'Links from Veyrnox.ai Publish',
});

test('a SmartLink sets its own title once, canonical, og:url and og:title', () => {
  const meta = smartLinkMetadata({ t, slug: 'night-signal', smartlink: { title: 'Night Signal', bio: 'New single out now' } });
  assert.equal(meta.title, 'Night Signal');
  assert.doesNotMatch(meta.title, /Veyrnox/);
  assert.equal(meta.description, 'New single out now');
  assert.equal(meta.alternates.canonical, '/s/night-signal');
  assert.equal(meta.openGraph.url, '/s/night-signal');
  assert.equal(meta.openGraph.title, 'Night Signal — Veyrnox.ai');
  assert.equal(meta.openGraph.siteName, 'Veyrnox.ai');
});

test('the slug is encoded and a missing link leaves the metadata to the global 404 page', () => {
  assert.equal(smartLinkMetadata({ t, slug: 'a b', smartlink: { title: 'X' } }).alternates.canonical, '/s/a%20b');
  assert.deepEqual(smartLinkMetadata({ t, slug: 'gone', smartlink: null }), {});
});

test('the page uses the helper, not a hand-built branded title', () => {
  const page = readFileSync(new URL('../app/s/[slug]/page.js', import.meta.url), 'utf8');
  assert.match(page, /return smartLinkMetadata\(\{ t, slug, smartlink: result\?\.smartlink \}\);/);
  assert.doesNotMatch(page, /— Veyrnox\.ai`/);
});
