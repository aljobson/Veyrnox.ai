import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCK_FAMILIES, DOCK_PROMPT_MAX, composeWithFamily } from '../app/veyrnox/_lib/music/beat/beatDockFamilies.mjs';

test('no family leaves the prompt as typed, trimmed to the limit', () => {
  assert.equal(composeWithFamily('  warm pad  ', ''), 'warm pad');
  assert.equal(composeWithFamily('x'.repeat(500), '').length, DOCK_PROMPT_MAX);
});
test('a family is added at the end', () => {
  assert.equal(composeWithFamily('dusty lo-fi', 'guitar'), 'dusty lo-fi, guitar part');
});
test('the family stays whole and the typed words give way when too long', () => {
  const out = composeWithFamily('y'.repeat(500), 'woodwinds');
  assert.equal(out.length, DOCK_PROMPT_MAX);
  assert.ok(out.endsWith(', woodwinds part'));
});
test('every family has prompt text and there is no vocal family', () => {
  for (const f of DOCK_FAMILIES) assert.ok(composeWithFamily('a', f).length > 3, f);
  assert.equal(composeWithFamily('a', 'drums'), 'a, drum pattern');
  assert.equal(composeWithFamily('a', 'bass'), 'a, bass line');
  assert.ok(!DOCK_FAMILIES.includes('vocals'));
});
