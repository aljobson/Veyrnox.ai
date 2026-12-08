import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_TOURS, tourForPath, parseSeen, addSeen, isBlocked } from '../lib/featureTours.js';
import { HELP_TARGETS } from '../lib/productHelp.js';

test('every tour has unique id, absolute route and at least one required-or-sole step', () => {
  const ids = new Set();
  for (const tour of FEATURE_TOURS) {
    assert.ok(!ids.has(tour.id), tour.id); ids.add(tour.id);
    assert.match(tour.route, /^\/app/);
    assert.ok(tour.steps.length > 0);
    for (const step of tour.steps) assert.ok(step.selector && step.title && step.message, tour.id);
  }
});

test('data-assistant-target selectors name real helper targets', () => {
  for (const tour of FEATURE_TOURS) for (const step of tour.steps) {
    const m = step.selector.match(/data-assistant-target="([^"]+)"/);
    if (m) assert.ok(HELP_TARGETS[m[1]] || /^(chat|library|publish|enhance|credits|film|oddlings|create)\./.test(m[1]), `${tour.id}: ${m[1]}`);
  }
});

test('routes resolve to the most specific tour', () => {
  assert.equal(tourForPath('/app').id, 'explore');
  assert.equal(tourForPath('/app/create').id, 'create');
  assert.equal(tourForPath('/app/publish').id, 'publish');
  assert.equal(tourForPath('/app/publish/calendar/').id, 'publish-calendar');
  assert.equal(tourForPath('/app/projects/abc').id, 'projects');
});

test('unregistered feature pages get a generic tour; admin and public pages get none', () => {
  assert.equal(tourForPath('/app/publish/inbox').id, 'page:publish/inbox');
  assert.equal(tourForPath('/app/admin/users'), null);
  assert.equal(tourForPath('/pricing'), null);
  assert.equal(tourForPath('/application'), null);
});

test('seen list is tolerant of junk and bounded', () => {
  assert.deepEqual(parseSeen('nope'), []);
  assert.deepEqual(parseSeen('{"a":1}'), []);
  assert.deepEqual(parseSeen('["a",3]'), ['a']);
  assert.deepEqual(addSeen(['a'], 'a'), ['a']);
  assert.equal(addSeen(Array.from({ length: 80 }, (_, i) => `t${i}`), 'new').length, 80);
});

test('isBlocked sees modal dialogs and walkthroughs but not the tour card', () => {
  const doc = (el) => ({ querySelector: () => el });
  assert.equal(isBlocked(doc(null)), false);
  assert.equal(isBlocked(doc({ hasAttribute: () => false })), true);
  assert.equal(isBlocked(doc({ hasAttribute: (n) => n === 'data-feature-tour' })), false);
});

test('the tour waits while a storage or privacy notice shows, so it cannot cover its buttons', () => {
  const notice = { hasAttribute: () => false };
  const doc = { querySelector: (selector) => (selector.split(', ').includes('[data-storage-notice]') ? notice : null) };
  assert.equal(isBlocked(doc), true);
});

test('tour selectors for fixed controls use the attributes the app renders', () => {
  const library = FEATURE_TOURS.find((t) => t.id === 'library');
  assert.ok(library.steps.some((s) => s.selector === '[data-testid="library-download"]'));
});

test('the tour card docks at the top when the bottom band would hide the highlighted control or the Create button', async () => {
  const { tourCardDock } = await import('../lib/featureTours.js');
  // 390x844 phone, card about 190 px tall: the Video agent brief sits mid-screen, its Create button near the bottom.
  const phone = { viewportHeight: 844, cardHeight: 190 };
  const brief = { top: 372, height: 100 };
  const create = { top: 700, height: 52 };
  assert.equal(tourCardDock({ ...phone, target: brief, createButtons: [create] }), 'top');
  assert.equal(tourCardDock({ ...phone, target: brief, createButtons: [] }), 'bottom');
  assert.equal(tourCardDock({ ...phone, target: create, createButtons: [create] }), 'top');
  // Both bands are busy: the highlighted control wins over the Create button.
  assert.equal(tourCardDock({ ...phone, target: { top: 40, height: 60 }, createButtons: [create] }), 'bottom');
  assert.equal(tourCardDock({ ...phone, target: null, createButtons: [] }), 'bottom');
});
