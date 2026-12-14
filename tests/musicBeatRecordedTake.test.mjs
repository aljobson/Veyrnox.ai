import { englishBeatImports } from './helpers/musicBeatI18n.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createBeat } from '../app/veyrnox/_lib/music/beat/beatDocument.mjs';
import { addMidiTrack } from '../app/veyrnox/_lib/music/beat/beatMidiOps.mjs';
import { actionLabel } from '../app/veyrnox/_lib/music/beat/beatActionLabels.mjs';

// Runs the recording hook itself, so every name it uses must really be there when a take is saved.
let slots = [], cursor = 0;
const slot = make => { const i = cursor++; return slots[i] ||= make(); };
globalThis.recordedTakeFixture = {
  useI18n: englishBeatImports['../../../../../components/I18nProvider'].useI18n,
  useRef: value => slot(() => ({ current: value })),
  useState: value => { const box = slot(() => ({ value })); return [box.value, next => { box.value = typeof next === 'function' ? next(box.value) : next; }]; },
  useEffect: effect => { effect(); },
};
const hooks = registerHooks({
  resolve: (name, context, next) => name.endsWith('/components/I18nProvider') ? { url: 'take:i18n', shortCircuit: true } : next(name, context),
  load: (url, context, next) => {
    const names = url === 'take:i18n' ? 'useI18n' : url.endsWith('/react/index.js') ? 'useRef, useState, useEffect' : null;
    return names ? { format: 'module', shortCircuit: true, source: `export const { ${names} } = globalThis.recordedTakeFixture;` } : next(url, context);
  },
});
const { useBeatMidi } = await import('../app/veyrnox/_components/music/beat/useBeatMidi.js');
hooks.deregister();

function studio() {
  slots = [];
  const doc = addMidiTrack(createBeat({ id: crypto.randomUUID(), now: 1 }), { engine: 'voice', id: 'guitar', preset: 'nylon' });
  const track = doc.tracks.find(item => item.kind === 'midi');
  const current = { current: doc }, edits = [], said = [], clock = { now: 0 };
  const instance = { context: { currentTime: 0, getOutputTimestamp: () => ({ contextTime: clock.now, performanceTime: performance.now() }) }, live: {}, now: () => clock.now,
    playMidi: () => ({ release() {} }) };
  const edit = (change, options) => { edits.push(options); current.current = change(current.current); return current.current; };
  // eslint-disable-next-line react-hooks/rules-of-hooks -- run outside React on purpose, with the small stand-ins above
  const render = () => { cursor = 0; return useBeatMidi(current, edit, text => said.push(text), { current: instance }, { current: { recording: true } }, { current: { editTrackId: track.id } },
    () => ({ instance, resumed: Promise.resolve() }), () => {}); };
  return { current, edits, said, clock, render, notes: () => Object.values(current.current.clips).flatMap(clip => clip.notes || []) };
}

for (const count of [1, 3]) test(`a recorded take of ${count} is saved to the track and named in the history`, async () => {
  const beat = studio(); let midi = beat.render();
  const before = beat.notes().length;
  midi.begin({ contextStart: 0, startTick: 0, tempo: 120 }, 0); midi = beat.render();
  for (let i = 0; i < count; i += 1) {
    beat.clock.now = 0.5 * i + 0.1; await midi.noteOn(`key${i}`, 60 + i, 100);
    beat.clock.now += 0.2; midi.noteOff(`key${i}`);
  }
  beat.clock.now = 2; midi.finalizeRecording(); midi = beat.render();
  assert.equal(beat.notes().length, before + count);
  assert.equal(beat.edits.length, 1);
  assert.equal(beat.edits[0].recordingCommit, true);
  assert.match(actionLabel(beat.edits[0].label), new RegExp(`\\b${count}\\b`));
  assert.equal(midi.takeError, ''); assert.equal(midi.recordingRun, false); assert.equal(midi.pending.current, null);
});
