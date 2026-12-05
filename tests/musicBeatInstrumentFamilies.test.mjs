import test from 'node:test';
import assert from 'node:assert/strict';
import { createBeat, validateBeat } from '../app/veyrnox/_lib/music/beat/beatDocument.mjs';
import { INSTRUMENT_FAMILIES, familyInstrument, addMidiTrack } from '../app/veyrnox/_lib/music/beat/beatMidiOps.mjs';
import { validInstrument } from '../app/veyrnox/_lib/music/beat/beatMidiRules.mjs';

test('the Tracks picker offers every pitched family and leaves drums to their own button', () => {
  assert.deepEqual([...INSTRUMENT_FAMILIES], ['piano', 'guitar', 'bass', 'synth']);
});

test('each family starts on a valid first preset and adds a MIDI track that keeps the song valid', () => {
  for (const family of INSTRUMENT_FAMILIES) {
    const instrument = familyInstrument(family);
    assert.equal(validInstrument(instrument), true, family);
    const doc = addMidiTrack(createBeat({ id: '11111111-1111-4111-8111-111111111111', title: 'Test' }), instrument);
    assert.equal(doc.tracks.at(-1).kind, 'midi', family);
    assert.equal(validateBeat(doc).ok, true, family);
  }
});
