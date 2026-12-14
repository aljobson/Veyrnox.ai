import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness, find } from './helpers/musicBeatComponentHarness.mjs';
import { make } from './musicBeatFixtures.mjs';
import { addMidiRegion, addMidiTrack, familyInstrument } from '../app/veyrnox/_lib/music/beat/beatMidiOps.mjs';
import { duplicateRegion } from '../app/veyrnox/_lib/music/beat/beatOps.mjs';
const base = new URL('../app/veyrnox/_components/music/beat/', import.meta.url);
async function stubsFor(name) {
  const source = readFileSync(new URL(`${name}.jsx`, base), 'utf8'), stubs = {};
  for (const [, path] of source.matchAll(/from '([^']+)'/g)) {
    if (path.endsWith('.mjs')) stubs[path] = await import(new URL(path, base));
    else if (path.startsWith('./')) stubs[path] = { __esModule: true, default: () => null };
  }
  return stubs;
}
async function editor(t) {
  const h = harness();
  let doc = addMidiTrack(make(), familyInstrument('piano'));
  doc = addMidiRegion(doc, 't2', 0);
  const first = doc.tracks[1].regions[0];
  doc = duplicateRegion(doc, first.id);
  const copy = doc.tracks[1].regions[1];
  const oldWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const project = { doc, current: { current: doc }, persistent: true, registerRecordingState() {}, registerFinalizer() {}, reload() {}, edit() {}, selectPattern() {}, flushLatest: async () => {} };
  const playback = { playhead: -1, overlay: [], finishRecording: async () => doc, isRecording: () => false, audioRecorder: { recovery: [], hasPending: () => false } };
  const Editor = h.load('BeatEditor', { ...await stubsFor('BeatEditor'),
    'next/dynamic': { __esModule: true, default: () => () => null }, 'next/link': { __esModule: true, default: 'a' },
    'next/navigation': { useRouter: () => ({ push() {} }) }, './useRecordingLock': { useRecordingLock() {} },
    './useBeatProject': { useBeatProject: () => project }, './useBeatPlayback': { useBeatPlayback: () => playback },
    './useBeatLoopLayers': { useBeatLoopLayers: () => ({}) }, './useBeatAiRequest': { useBeatAiRequest: () => ({ pending: [] }) },
    './useBeatCloudSync': { useBeatCloudSync: () => ({ state: 'signed_out', media: [] }) },
  }).default;
  t.after(() => { h.close(); globalThis.window = oldWindow; });
  const render = () => h.render(() => Editor({ id: doc.id }));
  render();
  return { first, copy, render,
    arrangement: () => find(h.tree, n => n.props.onSelectRegion).props,
    roll: () => find(h.tree, n => n.props.close && n.props.region)?.props };
}
test('a closed piano roll stays closed when Duplicate selects the copy, and opens again for a chosen part', async t => {
  const e = await editor(t);
  e.arrangement().setEditTrackId('t2'); e.arrangement().onSelectRegion(e.first.id); e.render();
  assert.equal(e.roll().region.id, e.first.id);
  e.roll().close(); e.render();
  assert.equal(e.roll(), undefined);
  e.arrangement().onSelectRegion(e.copy.id, { openRoll: false }); e.render();
  assert.equal(e.roll(), undefined);
  e.arrangement().onSelectRegion(e.copy.id); e.render();
  assert.equal(e.roll().region.id, e.copy.id);
});
test('an open piano roll follows the copy', async t => {
  const e = await editor(t);
  e.arrangement().setEditTrackId('t2'); e.arrangement().onSelectRegion(e.first.id); e.render();
  e.arrangement().onSelectRegion(e.copy.id, { openRoll: false }); e.render();
  assert.equal(e.roll().region.id, e.copy.id);
});
