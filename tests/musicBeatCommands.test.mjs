import test from 'node:test';
import assert from 'node:assert/strict';
import { rankCommands, buildCommands, PALETTE_MAX } from '../app/veyrnox/_lib/music/beat/beatCommands.mjs';
import { midiDoc } from './musicBeatMidiFixtures.mjs';

const t = (key, values = {}) => key.split('.').pop() + Object.values(values).map((v) => ` ${v}`).join('');
const items = [
  { id: 'a', group: 'x', label: 'Play or stop' }, { id: 'b', group: 'x', label: 'Add drum track' },
  { id: 'c', group: 'x', label: 'Go to track Drums', keywords: ['rhythm'] }, { id: 'd', group: 'x', label: 'Undo' },
];
test('an empty query keeps the order and everything unmatched is dropped', () => {
  assert.deepEqual(rankCommands(items, '').map((i) => i.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(rankCommands(items, 'zzz'), []);
});
test('matches at the start rank above word starts above the middle of a word, then keep list order', () => {
  const list = [{ id: 'mid', label: 'Rundo' }, { id: 'word', label: 'Big undo' }, { id: 'start', label: 'Undo last' }, { id: 'word2', label: 'My undo' }];
  assert.deepEqual(rankCommands(list, 'undo').map((i) => i.id), ['start', 'word', 'word2', 'mid']);
});
test('keywords match and the query is trimmed and case-insensitive', () => {
  assert.deepEqual(rankCommands(items, '  RHYTHM ').map((i) => i.id), ['c']);
});
test('results are capped', () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ id: `i${i}`, label: `Item ${i}` }));
  assert.equal(rankCommands(many, 'item').length, PALETTE_MAX);
  assert.equal(rankCommands(many, 'item', 5).length, 5);
});
test('the command list covers actions, adds, every track and every clip', () => {
  const doc = midiDoc();
  const ids = buildCommands({ doc, t, families: ['bass', 'guitar'] }).map((c) => c.id);
  for (const id of ['play', 'mixer', 'view', 'shortcuts', 'undo', 'redo', 'ripple', 'addDrums', 'addAudio', 'add:bass', 'add:guitar']) assert.ok(ids.includes(id), id);
  for (const track of doc.tracks) assert.ok(ids.includes(`track:${track.id}`));
  for (const region of doc.tracks.flatMap((x) => x.regions)) assert.ok(ids.includes(`clip:${region.id}`));
});
test('at the track limit or when read-only, the add and edit commands are left out', () => {
  const doc = midiDoc();
  const full = buildCommands({ doc, t, families: ['bass'], canAddTrack: false }).map((c) => c.id);
  assert.ok(!full.some((id) => id.startsWith('add')) && full.includes('undo'));
  const readOnly = buildCommands({ doc, t, families: ['bass'], canEdit: false }).map((c) => c.id);
  assert.ok(!readOnly.some((id) => id.startsWith('add') || ['undo', 'redo', 'ripple'].includes(id)));
  assert.ok(readOnly.includes('play') && readOnly.some((id) => id.startsWith('track:')));
});
test('an instrument family without a translated name falls back to its capitalised id', () => {
  const echo = (key, values) => (values ? `${key}:${values.name}` : key);
  const label = buildCommands({ doc: midiDoc(), t: echo, families: ['piano'] }).find((c) => c.id === 'add:piano').label;
  assert.equal(label, 'app.music.beat.palette.addInstrument:Piano');
});
