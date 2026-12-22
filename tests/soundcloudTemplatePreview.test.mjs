import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SOUNDCLOUD_GENERATION_ENABLED,
  buildSoundcloudTemplatePreview,
  parseSoundcloudPreviewUrl,
} from '../lib/soundcloudTemplatePreview.js';

test('song generation from SoundCloud tracks stays locked until legal review', () => {
  assert.equal(SOUNDCLOUD_GENERATION_ENABLED, false);
});

test('parseSoundcloudPreviewUrl accepts a SoundCloud track URL', () => {
  const result = parseSoundcloudPreviewUrl('https://soundcloud.com/some-artist/some-track');
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'soundcloud');
  assert.equal(result.canonicalUrl, 'https://soundcloud.com/some-artist/some-track');
});

test('parseSoundcloudPreviewUrl rejects other providers and malformed URLs', () => {
  assert.equal(parseSoundcloudPreviewUrl('https://www.youtube.com/watch?v=abcdefghijk').ok, false);
  assert.equal(parseSoundcloudPreviewUrl('https://soundcloud.com/discover').ok, false);
  assert.equal(parseSoundcloudPreviewUrl('not a url').ok, false);
  assert.equal(parseSoundcloudPreviewUrl(42).ok, false);
});

test('buildSoundcloudTemplatePreview returns preview, attribution and link with generation off', () => {
  const view = buildSoundcloudTemplatePreview({
    ok: true,
    provider: 'soundcloud',
    externalId: 'some-artist/some-track',
    canonicalUrl: 'https://soundcloud.com/some-artist/some-track',
    title: 'Some Track',
    creator: 'Some Artist',
    embedUrl: 'https://w.soundcloud.com/player/?url=x',
  });
  assert.equal(view.title, 'Some Track');
  assert.equal(view.linkUrl, 'https://soundcloud.com/some-artist/some-track');
  assert.equal(view.embedUrl, 'https://w.soundcloud.com/player/?url=x');
  assert.equal(view.actions.generate, false);
  assert.equal(view.actions.generateReason, 'legal_review_pending');
});

test('buildSoundcloudTemplatePreview returns null when the track did not resolve', () => {
  assert.equal(buildSoundcloudTemplatePreview({ ok: false, error: 'reference_not_found' }), null);
  assert.equal(buildSoundcloudTemplatePreview(null), null);
});
