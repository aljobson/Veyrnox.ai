import test from 'node:test';
import assert from 'node:assert/strict';
import { midiDoc } from './musicBeatMidiFixtures.mjs';
import * as midi from '../app/veyrnox/_lib/music/beat/beatMidiOps.mjs';
import { clipToMidi, MIDI_PPQ } from '../app/veyrnox/_lib/music/beat/beatMidiFile.mjs';
import { parseColours, readColours, writeColours, TRACK_COLOURS } from '../app/veyrnox/_lib/music/beat/beatTrackColours.mjs';
import { validateBeat } from '../app/veyrnox/_lib/music/beat/beatDocument.mjs';

test('changing a MIDI track instrument keeps the song valid and leaves the original untouched', () => {
  const base = midiDoc(), id = base.tracks.find((t) => t.kind === 'midi').id;
  const next = midi.setTrackInstrument(base, id, midi.familyInstrument('guitar'));
  assert.equal(next.tracks.find((t) => t.id === id).instrument.id, 'guitar');
  assert.notEqual(base.tracks.find((t) => t.id === id).instrument.id, 'guitar');
  assert.equal(validateBeat(next).ok, true);
});
test('changing the instrument of a drum track is refused', () => {
  const base = midiDoc();
  assert.throws(() => midi.setTrackInstrument(base, base.tracks.find((t) => t.kind === 'drums').id, midi.familyInstrument('bass')), /MIDI track/);
});
test('a MIDI file has the header, one track, the tempo and balanced note on/off events', () => {
  const bytes = clipToMidi({ lengthTicks: 3840, notes: [[0, 480, 60, 100], [960, 480, 64, 90]] }, 120, 'Riff');
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'MThd');
  assert.equal((bytes[12] << 8) | bytes[13], MIDI_PPQ);
  const text = String.fromCharCode(...bytes);
  assert.ok(text.includes('MTrk') && text.includes('Riff'));
  const count = (v) => bytes.filter((b) => b === v).length;
  assert.equal(count(0x90), 2); assert.equal(count(0x80), 2);
  assert.deepEqual([...bytes.slice(-3)], [0xff, 0x2f, 0]);
  const tempo = 60000000 / 120;
  const at = bytes.findIndex((b, i) => b === 0xff && bytes[i + 1] === 0x51);
  assert.equal((bytes[at + 3] << 16) | (bytes[at + 4] << 8) | bytes[at + 5], tempo);
});
test('an empty clip still gives a valid file', () => {
  const bytes = clipToMidi({ lengthTicks: 3840, notes: [] }, 100);
  assert.deepEqual([...bytes.slice(-3)], [0xff, 0x2f, 0]);
});
test('track colours keep only known colours for well-formed track ids and survive a failing store', () => {
  assert.deepEqual(parseColours('{"t1":"rose","t2":"nope","../x":"sky"}'), { t1: 'rose' });
  assert.deepEqual(parseColours('not json'), {});
  assert.ok(TRACK_COLOURS.includes('iris'));
  const memory = new Map(); const store = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  assert.equal(writeColours('p1', { t1: 'sky' }, store), true);
  assert.deepEqual(readColours('p1', store), { t1: 'sky' });
  assert.deepEqual(readColours('p2', store), {});
  assert.equal(writeColours('p1', {}, { setItem() { throw new Error('full'); } }), false);
});
