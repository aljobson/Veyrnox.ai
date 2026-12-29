// A link to #credit-packs stays on the packs while the plans above them load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holdSection, HOLD_MS } from '../app/veyrnox/_lib/holdSection.js';

const LANDING = 80;

/** A page with the packs `top` pixels down the document, and a scroll that lands them clear of the nav. */
function page({ hash = '#credit-packs', top = 900, scrollY = 0, present = true, entry, arrival = 'navigate', activated } = {}) {
  const listeners = new Map();
  const timers = [];
  const state = { top, scrollY, present, jumps: [], observing: false };
  const section = {
    getBoundingClientRect: () => ({ top: state.top - state.scrollY }),
    scrollIntoView: (options) => { state.jumps.push(options); state.scrollY = state.top - LANDING; },
  };
  let resized = () => {};
  class ResizeObserver {
    constructor(callback) { resized = callback; }
    observe() { state.observing = true; }
    disconnect() { state.observing = false; }
  }
  const win = {
    ResizeObserver,
    location: { hash },
    innerHeight: 844,
    ...(entry && { navigation: { currentEntry: { key: entry }, activation: { entry: { key: activated } } } }),
    performance: { getEntriesByType: () => [{ type: arrival }] },
    get scrollY() { return state.scrollY; },
    document: {
      body: {}, documentElement: {},
      getElementById: (id) => (id === 'credit-packs' && state.present ? section : null),
    },
    getComputedStyle: () => ({ scrollPaddingTop: `${LANDING}px` }),
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name),
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
  };
  return {
    win, state, listeners, timers,
    inView: () => state.top - state.scrollY,
    grow(by) { state.top += by; if (state.observing) resized(); },
  };
}

test('an arrival at the top of the page lands on the packs, without a smooth scroll', () => {
  const p = page();
  holdSection(p.win);
  assert.equal(p.inView(), LANDING);
  assert.deepEqual(p.state.jumps, [{ block: 'start', behavior: 'instant' }]);
});

test('the packs stay in view when the plans above them grow, and when they shrink', () => {
  const p = page();
  holdSection(p.win);
  p.grow(757);
  assert.equal(p.inView(), LANDING);
  p.grow(-155);
  assert.equal(p.inView(), LANDING);
});

test('an arrival the router already landed on the packs is held too', () => {
  const p = page({ top: 1974, scrollY: 1894 });
  holdSection(p.win);
  p.grow(757);
  assert.equal(p.inView(), LANDING);
});

test('an arrival the router left a little off the packs is brought to them', () => {
  const p = page({ top: 967, scrollY: 698 });
  assert.equal(p.inView(), 269);
  holdSection(p.win);
  assert.equal(p.inView(), LANDING);
});

test('a resize that moved nothing does not scroll again', () => {
  const p = page();
  holdSection(p.win);
  p.grow(0);
  assert.equal(p.state.jumps.length, 1);
});

test('a Back that put the reader elsewhere on the page is left alone', () => {
  const p = page({ top: 900, scrollY: 2600 });
  holdSection(p.win);
  p.grow(757);
  assert.equal(p.state.scrollY, 2600);
  assert.equal(p.state.observing, false);
});

for (const input of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
  test(`the page is the visitor's from their first ${input}`, () => {
    const p = page();
    holdSection(p.win);
    p.listeners.get(input)();
    p.grow(757);
    assert.equal(p.state.jumps.length, 1);
    assert.equal(p.listeners.size, 0);
  });
}

test('it lets go after a while, and when the page is left', () => {
  const timed = page();
  holdSection(timed.win);
  assert.deepEqual(timed.timers.map((timer) => timer.ms), [HOLD_MS]);
  timed.timers[0].fn();
  timed.grow(757);
  assert.equal(timed.state.jumps.length, 1);

  const left = page();
  holdSection(left.win)();
  left.grow(757);
  assert.equal(left.state.jumps.length, 1);
  assert.equal(left.listeners.size, 0);
});

test('a Back to a visit the visitor had moved on from is left alone, and a new press is not', () => {
  const first = page({ entry: 'visit-1' });
  holdSection(first.win);
  first.listeners.get('wheel')();

  const back = page({ entry: 'visit-1' });
  holdSection(back.win);
  back.grow(757);
  assert.equal(back.state.scrollY, 0);

  const pressed = page({ entry: 'visit-2' });
  holdSection(pressed.win);
  assert.equal(pressed.inView(), LANDING);
});

test('a visit nobody touched is still held when its page mounts again', () => {
  holdSection(page({ entry: 'visit-3' }).win)();
  const again = page({ entry: 'visit-3' });
  holdSection(again.win);
  assert.equal(again.inView(), LANDING);
});

for (const arrival of ['reload', 'back_forward']) {
  test(`a ${arrival} keeps the browser's own position, but a link pressed after it is held`, () => {
    const returned = page({ entry: `${arrival}-1`, arrival, activated: `${arrival}-1` });
    holdSection(returned.win);
    assert.equal(returned.state.scrollY, 0);
    const pressed = page({ entry: `${arrival}-2`, arrival, activated: `${arrival}-1` });
    holdSection(pressed.win);
    assert.equal(pressed.inView(), LANDING);
  });
}

for (const arrival of ['reload', 'back_forward']) {
  test(`a ${arrival} is left alone in a browser without the Navigation API`, () => {
    const p = page({ arrival });
    holdSection(p.win);
    p.grow(757);
    assert.equal(p.state.scrollY, 0);
  });
}

test('no section named, an unknown one or a broken address does nothing', () => {
  for (const p of [page({ hash: '' }), page({ hash: '#%' }), page({ present: false })]) {
    holdSection(p.win)();
    assert.equal(p.state.scrollY, 0);
    assert.equal(p.state.observing, false);
  }
});

test('without a ResizeObserver the arrival still lands', () => {
  const p = page();
  delete p.win.ResizeObserver;
  holdSection(p.win)();
  assert.equal(p.inView(), LANDING);
});

test('both pages that packs links lead to hold their section', () => {
  for (const file of ['app/veyrnox/app/credits/page.js', 'app/veyrnox/pricing/page.js']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /<SectionJump hold \/>/, file);
    assert.match(source, /id="credit-packs"/, file);
  }
});
