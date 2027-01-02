import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { hookHarness } from './helpers/editorRoundHarness.mjs';
import { caseTabs } from '../lib/i18n/messages/motion/useCases.mjs';

const PAGE_CHECK_LIMIT = 3000, REST_OF_PAGE_AND_LATER_PICTURES = 700;
const count = (html, pattern) => (html.match(pattern) || []).length;
const f = fixture('en', '/use-cases');
const { UseCaseDirectory } = f.load('app/veyrnox/_components/UseCaseDirectory.js');

for (const [section] of caseTabs) test(`${section}: every card has its name and link at once, and only the first two rows a picture`, () => {
  const html = f.render(React.createElement(UseCaseDirectory, { section }));
  const cards = html.split('<li class="card">').slice(1);
  assert.ok(cards.length > 0);
  for (const card of cards) assert.match(card, /<a [^>]*href="\/[^"]+"[^>]*>\s*<span>[^<]+<\/span>/);
  const firstShelf = count(html.split('<section ')[1], /<li class="card">/g);
  assert.equal(cards.filter(card => /<(?:img|canvas|video)\b/.test(card)).length, Math.min(12, firstShelf));
  assert.ok(count(html, /<[a-z]/g) < PAGE_CHECK_LIMIT - REST_OF_PAGE_AND_LATER_PICTURES, `${count(html, /<[a-z]/g)} elements`);
});

test('a picture is drawn once its card comes near the screen, and then stays', () => {
  const observers = [], before = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(notify, options) { Object.assign(this, { notify, options, connected: true }); observers.push(this); }
    observe() {} disconnect() { this.connected = false; }
  };
  try {
    const h = hookHarness();
    const { useNearViewport } = h.load('app/veyrnox/_lib/useNearViewport.js');
    const ref = { current: {} };
    const near = () => h.render(() => useNearViewport(ref, { margin: '600px 0px' }));
    assert.equal(near(), false);
    assert.deepEqual(observers[0].options, { rootMargin: '600px 0px', scrollMargin: '0px' });
    observers[0].notify([{ isIntersecting: false }]);
    assert.equal(near(), false);
    observers[0].notify([{ isIntersecting: true }]);
    assert.equal(near(), true);
    assert.equal(observers[0].connected, false, 'nothing keeps watching a card that is drawn');
    assert.equal(observers.length, 1);
    h.dispose();
  } finally { if (before) globalThis.IntersectionObserver = before; else delete globalThis.IntersectionObserver; }
});

test('a browser that cannot watch the screen draws every picture', () => {
  const before = globalThis.IntersectionObserver;
  delete globalThis.IntersectionObserver;
  try {
    const h = hookHarness();
    const { useNearViewport } = h.load('app/veyrnox/_lib/useNearViewport.js');
    const ref = { current: {} };
    const near = () => h.render(() => useNearViewport(ref));
    near();
    assert.equal(near(), true);
    h.dispose();
  } finally { if (before) globalThis.IntersectionObserver = before; }
});
