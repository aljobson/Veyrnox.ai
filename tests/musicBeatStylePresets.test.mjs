import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePresets, addPreset, removePreset, composePrompt, readPresets, writePresets, STYLE_COUNT_MAX, STYLE_TEXT_MAX, PROMPT_MAX } from '../app/veyrnox/_lib/music/beat/beatStylePresets.mjs';

const memory = (initial) => { const m = new Map(initial ? [['veyrnox.beat.stylePresets.v1', initial]] : []); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('parsePresets drops anything malformed, duplicated or over the cap', () => {
  assert.deepEqual(parsePresets('not json'), []);
  assert.deepEqual(parsePresets('{"a":1}'), []);
  assert.deepEqual(parsePresets(null), []);
  const raw = JSON.stringify([
    { id: 'a', name: ' Lo-fi ', text: 'dusty   lo-fi' }, { id: 'a', name: 'Dup', text: 'x' },
    { id: '', name: 'No id', text: 'x' }, { id: 'b', name: '', text: 'x' }, { id: 'c', name: 'No text', text: '  ' }, 5, null,
    { id: 'd', name: 'N'.repeat(99), text: 'T'.repeat(999) },
  ]);
  const out = parsePresets(raw);
  assert.deepEqual(out.map(p => p.id), ['a', 'd']);
  assert.equal(out[0].name, 'Lo-fi');
  assert.equal(out[0].text, 'dusty lo-fi');
  assert.equal(out[1].text.length, STYLE_TEXT_MAX);
});

test('parsePresets keeps at most the preset limit', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `n${i}`, text: 't' }));
  assert.equal(parsePresets(JSON.stringify(many)).length, STYLE_COUNT_MAX);
});

test('addPreset validates, never mutates and refuses past the limit', () => {
  const base = Object.freeze([]);
  assert.deepEqual(addPreset(base, { id: 'a', name: '', text: 'x' }), { ok: false, error: 'empty' });
  assert.deepEqual(addPreset(base, { id: 'a', name: 'n', text: '   ' }), { ok: false, error: 'empty' });
  assert.deepEqual(addPreset(base, { id: '', name: 'n', text: 'x' }), { ok: false, error: 'id' });
  const one = addPreset(base, { id: 'a', name: ' Lo-fi ', text: ' vinyl   crackle ' });
  assert.equal(one.ok, true);
  assert.deepEqual(one.list, [{ id: 'a', name: 'Lo-fi', text: 'vinyl crackle' }]);
  assert.deepEqual(base, []);
  assert.deepEqual(addPreset(one.list, { id: 'a', name: 'x', text: 'y' }), { ok: false, error: 'id' });
  const full = Array.from({ length: STYLE_COUNT_MAX }, (_, i) => ({ id: `p${i}`, name: 'n', text: 't' }));
  assert.deepEqual(addPreset(full, { id: 'new', name: 'n', text: 't' }), { ok: false, error: 'full' });
});

test('removePreset returns a new list without the preset', () => {
  const list = [{ id: 'a', name: 'A', text: 'a' }, { id: 'b', name: 'B', text: 'b' }];
  assert.deepEqual(removePreset(list, 'a'), [list[1]]);
  assert.equal(list.length, 2);
  assert.deepEqual(removePreset(list, 'zzz'), list);
});

test('composePrompt appends the style and always fits the prompt limit', () => {
  assert.equal(composePrompt('warm pad', ''), 'warm pad');
  assert.equal(composePrompt('  warm   pad ', 'dusty lo-fi'), 'warm pad, dusty lo-fi');
  const long = composePrompt('x'.repeat(PROMPT_MAX), 'S'.repeat(STYLE_TEXT_MAX));
  assert.ok(long.length <= PROMPT_MAX);
  assert.ok(long.endsWith('S'.repeat(STYLE_TEXT_MAX)), 'the style is kept whole');
  assert.ok(long.startsWith('x'));
});

test('presets round-trip through storage and a broken store yields none', () => {
  const store = memory();
  assert.deepEqual(readPresets(store), []);
  assert.equal(writePresets([{ id: 'a', name: 'A', text: 'a' }], store), true);
  assert.deepEqual(readPresets(store), [{ id: 'a', name: 'A', text: 'a' }]);
  assert.deepEqual(readPresets(memory('garbage')), []);
  assert.equal(writePresets([], { setItem() { throw new Error('quota'); } }), false);
  assert.deepEqual(readPresets({ getItem() { throw new Error('denied'); } }), []);
  assert.deepEqual(readPresets(null), []);
});
