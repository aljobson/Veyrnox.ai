import test from 'node:test';
import assert from 'node:assert/strict';
import { audioDoc, takeAsset } from './musicBeatAudioFixtures.mjs';
import { addAudioRegion } from '../app/veyrnox/_lib/music/beat/beatOps.mjs';
import { createBeat } from '../app/veyrnox/_lib/music/beat/beatDocument.mjs';
import { addMidiTrack } from '../app/veyrnox/_lib/music/beat/beatMidiOps.mjs';
import { planExport } from '../app/veyrnox/_lib/music/beat/beatExport.mjs';
import { estimateExport, pcmBytes, usedAssets } from '../app/veyrnox/_lib/music/beat/beatAudioRules.mjs';
import * as rules from '../app/veyrnox/_lib/music/beat/beatAudioRules.mjs';

// A song with three long originals still in it, and one short sound.
function song() {
  let doc = audioDoc(takeAsset(3));
  for (let i = 0; i < 3; i += 1) doc = addAudioRegion(doc, { source: 'song', ref: { songId: crypto.randomUUID(), versionId: crypto.randomUUID(), jobId: crypto.randomUUID() },
    name: `Original ${i}`, durationSec: 290, sourceChannels: 2, encodedBytes: 10000000, bpm: null }, null, 0, 0);
  return { doc, heard: doc.tracks[1], originals: doc.tracks.slice(2) };
}
test('a track that is heard still counts towards the export limit', () => {
  const { doc } = song();
  assert.equal(usedAssets(doc).length, 4);
  assert.throws(() => estimateExport(doc, 48000), /too much audio to export/);
  assert.throws(() => planExport(doc), /too much audio to export/);
});
for (const [name, quiet] of Object.entries({
  'a muted track': ({ originals }) => originals.forEach(track => { track.mute = true; }),
  'a track that another solo silences': ({ heard }) => { heard.solo = true; },
  'a track at zero volume': ({ originals }) => originals.forEach(track => { track.gain = 0; }),
})) test(`${name} does not count towards the export limit`, () => {
  const made = song(), only = audioDoc(takeAsset(3)); quiet(made);
  assert.deepEqual(usedAssets(made.doc), usedAssets(only));
  assert.equal(estimateExport(made.doc, 48000), estimateExport(only, 48000));
  assert.ok(planExport(made.doc).frames > 0);
});
test('a backwards copy counts only where it is heard', () => {
  const doc = audioDoc(takeAsset(3)), track = doc.tracks[1], base = estimateExport(doc, 0);
  doc.tracks.push({ ...track, id: 'backwards', mute: true, regions: [{ ...track.regions[0], id: 'back', reverse: true }] });
  assert.equal(estimateExport(doc, 0), base);
  doc.tracks.at(-1).mute = false;
  assert.equal(estimateExport(doc, 0), base + pcmBytes(takeAsset(3)));
});
test('the guitar notes a render keeps are part of its memory', () => {
  const one = Math.ceil(2.6 * 48000) * 4;
  const guitar = (notes, change = () => {}) => {
    const doc = addMidiTrack(createBeat({ id: crypto.randomUUID(), now: 1 }), { engine: 'voice', id: 'guitar', preset: 'nylon' });
    const track = doc.tracks.find(item => item.kind === 'midi');
    doc.clips = { c1: { name: 'Clip', lengthTicks: 3840, notes } };
    track.regions = [{ id: 'r9', start: 0, length: 3840, clipId: 'c1', phaseTicks: 0 }]; change(track); return doc;
  };
  const kept = doc => estimateExport(doc, 0) - 44;
  assert.equal(kept(guitar([[0, 240, 60, 100], [240, 240, 60, 90], [480, 240, 64, 100]])), one * 2, 'the same note is kept once');
  assert.equal(kept(guitar(Array.from({ length: 88 }, (_, i) => [i * 30, 30, 21 + i, 100]))), one * 64, 'no more than one player keeps');
  assert.equal(kept(guitar([[0, 240, 60, 100]], track => { track.mute = true; })), 0);
  assert.equal(kept(guitar([[0, 240, 60, 100]], track => { track.instrument = { engine: 'voice', id: 'piano', preset: 'grand' }; })), 0);
  assert.equal(rules.keptNoteBytes(guitar([[0, 240, 60, 100]])), one);
});
