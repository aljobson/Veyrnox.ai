import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewSlots, slotLimit } from '../app/veyrnox/_lib/previewSlots.js';

function wall(limit) {
  let now = limit, most = 0;
  const on = new Set(), slots = createPreviewSlots(() => now);
  const card = name => slots.join(held => { if (held) on.add(name); else on.delete(name); most = Math.max(most, on.size); });
  return { card, on, slots, resize: next => { now = next; slots.refresh(); }, most: () => most, playing: () => [...on].sort().join('') };
}
test('a phone plays two previews and a wide screen six', () => {
  assert.deepEqual([320, 639, 640, 1440].map(slotLimit), [2, 2, 6, 6]);
});
test('the limit holds and a waiting card takes the place that frees', () => {
  const w = wall(2); const [a, b, c] = ['a', 'b', 'c'].map(w.card);
  a.ask(true); b.ask(true); c.ask(true);
  assert.equal(w.playing(), 'ab');
  a.ask(false);
  assert.equal(w.playing(), 'bc');
  w.on.delete('b'); b.leave(); // a card that unmounts stops its own video first
  assert.equal(w.playing(), 'c');
  assert.equal(w.most(), 2);
});
test('a press to play goes ahead of automatic ones without passing the limit', () => {
  const w = wall(2); const [a, b, c] = ['a', 'b', 'c'].map(w.card);
  a.ask(true); b.ask(true); c.ask(true, true);
  assert.ok(w.on.has('c')); assert.equal(w.on.size, 2); assert.equal(w.most(), 2);
  b.ask(true, true); a.ask(true, true);
  assert.equal(w.playing(), 'ab', 'the two newest presses');
});
test('asking again changes nothing, and turning the phone applies the new limit', () => {
  const w = wall(6); const cards = ['a', 'b', 'c', 'd'].map(w.card);
  cards.forEach(card => { card.ask(true); card.ask(true); });
  assert.equal(w.playing(), 'abcd');
  w.resize(2); assert.equal(w.playing(), 'ab');
  w.resize(6); assert.equal(w.playing(), 'abcd');
});
