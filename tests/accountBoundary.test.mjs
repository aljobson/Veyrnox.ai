import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hookHarness } from './helpers/editorRoundHarness.mjs';

// AccountBoundary remounts the page when the signed-in identity changes. Hydration always
// starts from the server snapshot ('signed-out') and then reads the stored id: that is the
// same person, and remounting for it drew the whole page twice while the new tree loaded
// (page QA: /presets 3,170 DOM nodes on signed-in phones against a 3,000 budget).
function boundary(storedId) {
  const h = hookHarness({ hydrate: true });
  const { AccountBoundary } = h.load('app/veyrnox/_components/AccountBoundary.js', {
    '../../lib/authClient': { getStoredUserId: () => storedId.current, onSessionChange: () => () => {} },
  });
  // React re-renders when an effect sets state; the harness does not, so render twice.
  const key = () => { h.render(AccountBoundary, { children: 'page' }); return h.render(AccountBoundary, { children: 'page' }).key; };
  const hydrate = () => h.render(AccountBoundary, { children: 'page' }).key;
  return { h, key, hydrate };
}

test('hydrating a signed-in page does not remount it', () => {
  const stored = { current: 'alice' };
  const { h, key, hydrate } = boundary(stored);
  const hydrated = hydrate();
  assert.equal(key(), hydrated, 'reading the stored id after hydration keeps the same tree');
  assert.equal(key(), hydrated);
  h.dispose();
});

test('signing out or switching account after the page mounted remounts it', () => {
  const stored = { current: 'alice' };
  const { h, key, hydrate } = boundary(stored);
  hydrate();
  const alice = key();
  stored.current = null;
  const signedOut = hydrate();
  assert.notEqual(signedOut, alice, 'signing out discards the signed-in tree in the same render');
  assert.equal(key(), signedOut, 'the new tree then stays');
  stored.current = 'bob';
  const bob = hydrate();
  assert.notEqual(bob, signedOut, 'another account gets its own tree in the same render');
  assert.equal(key(), bob);
  h.dispose();
});

test('a signed-out visit hydrates without a remount', () => {
  const stored = { current: null };
  const { h, key, hydrate } = boundary(stored);
  const first = hydrate();
  assert.equal(key(), first);
  h.dispose();
});

test('every page sits inside the boundary, which the paywall gate relies on to start afresh for another account', () => {
  const layout = readFileSync(new URL('../app/veyrnox/layout.js', import.meta.url), 'utf8');
  assert.match(layout, /<AccountBoundary>[\s\S]*\{children\}[\s\S]*<\/AccountBoundary>/);
});
