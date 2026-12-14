import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, midiToFrequency } from '../lib/musicInstruments.js';
import { playEvent, makeNoise } from '../app/veyrnox/_lib/music/instrumentEngine.js';
import { startVoice } from '../app/veyrnox/_lib/music/beat/beatVoices.js';
import { buildMaster } from '../app/veyrnox/_lib/music/beat/beatMixGraph.js';
import { OfflineAudio, centsOff, highest, loudness } from './helpers/offlineAudio.mjs';

const ways = {
  'the Instruments page': (context, noise, preset, note, at) => playEvent(context, context.destination, noise, 'guitar', preset, { value: note, vel: 1, dur: 0.5 }, at),
  'a Beats track': (context, noise, preset, note, at) => startVoice(context, context.destination, noise, { engine: 'voice', id: 'guitar', preset }, note, 127, at),
};
const render = (way, preset, notes, rate = 44100, seconds = 2.8) => {
  const context = new OfflineAudio(Math.ceil(seconds * rate), rate), noise = makeNoise(context);
  for (const note of notes) way(context, noise, preset, note, 0);
  return context.render();
};
// Every fifth key from the lowest to the highest a track can hold, and the open strings.
const NOTES = [...new Set([...Array.from({ length: 18 }, (_, i) => 21 + i * 5), 108, 40, 45, 50, 55, 59, 64, 60, 72])].sort((a, b) => a - b);

for (const [name, way] of Object.entries(ways)) for (const { id } of PRESETS.guitar) {
  test(`${name}, ${id}: every note has the right pitch, fades and stays below full level`, () => {
    for (const note of NOTES) {
      const sound = render(way, id, [note]), where = `note ${note}`;
      assert.ok(highest(sound) <= 0.6, `${where}: highest level ${highest(sound)}`);
      assert.ok(loudness(sound, 44100, 0.005, 0.04) > 0.05, `${where}: can be heard`);
      const off = centsOff(sound, 44100, midiToFrequency(note));
      assert.ok(off !== null && Math.abs(off) < 3, `${where}: off by ${off}`);
      const steps = [0.05, 0.5, 1, 1.5, 2, 2.5].map(at => loudness(sound, 44100, at, at + 0.1));
      steps.forEach((level, i) => assert.ok(!i || level <= steps[i - 1], `${where}: louder at step ${i}: ${steps}`));
      assert.ok(steps[2] < steps[0] * 0.6, `${where}: fades within a second: ${steps}`);
      assert.ok(highest(sound.subarray(Math.round(2.61 * 44100))) < 1e-6, `${where}: silent at the end`);
    }
  });
}

test('every single key keeps its pitch, at both usual sample rates', () => {
  for (const rate of [44100, 48000]) for (const { id } of PRESETS.guitar) for (let note = 21; note <= 108; note += 1) {
    const off = centsOff(render(ways['a Beats track'], id, [note], rate, 0.4), rate, midiToFrequency(note));
    assert.ok(off !== null && Math.abs(off) < 3, `${id} ${note} at ${rate}: off by ${off}`);
  }
});

test('the same note sounds the same each time, and is worked out once for one player', () => {
  const context = new OfflineAudio(44100), made = []; const create = context.createBuffer;
  context.createBuffer = function (...args) { made.push(args); return create.apply(this, args); };
  for (const at of [0, 0.2, 0.4]) ways['a Beats track'](context, null, 'nylon', 60, at);
  assert.equal(made.length, 1);
  assert.deepEqual(render(ways['a Beats track'], 'steel', [52]), render(ways['a Beats track'], 'steel', [52]));
});

// Measured in Chromium with the page's own output (0.8 and its limiter): six full-strength strings at once, at the levels
// allowed here, come out below full level.
test('a full strum of six strings stays inside what the output limiter takes', () => {
  for (const { id } of PRESETS.guitar) {
    const level = highest(render(ways['the Instruments page'], id, [40, 47, 52, 56, 59, 64]));
    assert.ok(level < 2.8, `${id}: ${level}`);
  }
});

// The measuring limiter was checked against Chromium: at the old guitar level it gives the same 1.01 to 1.11 for this strum.
test('a strummed chord at full strength stays below full level behind a saved song\'s limiter', () => {
  for (const { id } of PRESETS.guitar) {
    const context = new OfflineAudio(48000, 48000), noise = makeNoise(context);
    const master = buildMaster(context, { tracks: [], master: { gain: 0.8, limiter: true } });
    [40, 47, 52, 56, 59, 64].forEach((note, i) => startVoice(context, master.input, noise, { engine: 'voice', id: 'guitar', preset: id }, note, 127, i * 0.015));
    const level = highest(context.render());
    assert.ok(level < 1 && level > 0.7, `${id}: ${level}`);
  }
});
