import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { homeRows } from '../app/veyrnox/_lib/studioShelves.js';

const PAGE_CHECK_LIMIT = 3000, REST_OF_HOME_AND_PICTURES = 1300;
const count = (html, pattern) => (html.match(pattern) || []).length;
const f = fixture('en', '/app');
const { default: StudioGallery } = f.load('app/veyrnox/_components/StudioGalleryContent.js');

test("Home's gallery names and links every card at once, and draws no picture before its card is near", () => {
  const html = f.render(React.createElement(StudioGallery, { home: true, videoTrends: true }));
  const cards = html.split(/(?=<(?:a|button)\b[^>]*class="poster")/).slice(1);
  assert.equal(cards.length, homeRows.flatMap(([, items]) => items).length);
  for (const card of cards) {
    assert.match(card, /^<(?:a\b[^>]*href="\/[^"]+"|button\b[^>]*aria-haspopup="dialog")/);
    assert.match(card, /<span class="caption">[^<]+</);
  }
  assert.equal(count(html, /<(?:img|video)\b/g), 0);
  assert.ok(count(html, /<[a-z]/g) < PAGE_CHECK_LIMIT - REST_OF_HOME_AND_PICTURES, `${count(html, /<[a-z]/g)} elements`);
});
