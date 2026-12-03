import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// A paid entry (Seedance edit/extend) keeps its request and idempotency key in component state.
test('closing the Library card menu hides its entries and never unmounts them', () => {
  const menu = readFileSync(new URL('../app/veyrnox/_components/LibraryCardMenu.jsx', import.meta.url), 'utf8');
  assert.match(menu, /\{mounted \? \(\s*<div hidden=\{!open\}/);
  assert.doesNotMatch(menu, /\{open \? \(/);
  assert.doesNotMatch(menu, /setMounted\(false\)/);
});
