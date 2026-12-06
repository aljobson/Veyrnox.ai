import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBeats, chooseCuts } from '../app/veyrnox/_lib/music/video/beats.mjs';
import { validCuts } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';

const RATE = 44100;
/** A click track: accented downbeats, and from `sectionAt` ms a 220 Hz pad so a new section starts there. */
function clicks(bpm, seconds, { sectionAt = null, offsetMs = 0 } = {}) {
  const out = new Float32Array(seconds * RATE), beat = 60000 / bpm;
  for (let k = 0; offsetMs + k * beat < seconds * 1000; k++) {
    const start = Math.round(((offsetMs + k * beat) / 1000) * RATE), gain = k % 4 === 0 ? 0.9 : 0.35;
    for (let i = 0; i < RATE * 0.03 && start + i < out.length; i++) out[start + i] += gain * Math.exp(-i / (RATE * 0.006)) * Math.sin((2 * Math.PI * 1000 * i) / RATE);
  }
  if (sectionAt !== null) for (let i = Math.round((sectionAt / 1000) * RATE); i < out.length; i++) out[i] += 0.1 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return { samples: out, beat, offsetMs };
}
const near = (t, list, ms = 30) => list.some((x) => Math.abs(x - t) <= ms);
const truth = ({ beat, offsetMs }, seconds, every = 1) => Array.from({ length: Math.floor((seconds * 1000 - offsetMs) / beat) + 1 }, (_, k) => offsetMs + k * beat).filter((_, k) => k % every === 0);

for (const bpm of [90, 120, 128]) {
  test(`${bpm} BPM: tempo, beats and downbeats are found within 30 ms`, () => {
    const track = clicks(bpm, 24, { offsetMs: 150 }), found = analyzeBeats(track.samples, RATE);
    assert.ok(found, 'a tempo is found');
    assert.ok(Math.abs(found.bpm - bpm) < 1.5, `bpm ${found.bpm}`);
    const real = truth(track, 24), bars = truth(track, 24, 4);
    assert.ok(found.beats.filter((t) => near(t, real)).length >= found.beats.length - 1, 'beats lie on clicks');
    assert.ok(found.downbeats.every((t) => near(t, bars)), 'downbeats lie on the accented clicks');
  });
}

test('a section change is found on the downbeat where the bed starts', () => {
  const track = clicks(120, 24, { sectionAt: 10150, offsetMs: 150 }), found = analyzeBeats(track.samples, RATE);
  assert.ok(found.sections.some((t) => Math.abs(t - 10150) <= 30), `sections ${found.sections}`);
});

test('noise and silence have no tempo', () => {
  let seed = 3;
  const noise = Float32Array.from({ length: RATE * 20 }, () => { seed = (seed * 1103515245 + 12345) % 2147483648; return 0.3 * (seed / 1073741824 - 1); });
  assert.equal(analyzeBeats(noise, RATE), null);
  assert.equal(analyzeBeats(new Float32Array(RATE * 20), RATE), null);
  assert.equal(analyzeBeats(new Float32Array(100), RATE), null);
});

for (const bpm of [90, 120, 128]) {
  test(`${bpm} BPM: cuts land on beats, use a bar line when the slack allows, and every segment stays 2..8 s`, () => {
    for (const seconds of [20, 21, 23, 30]) {
      const track = clicks(bpm, seconds, { sectionAt: 9000, offsetMs: 150 }), found = analyzeBeats(track.samples, RATE);
      const shots = Math.ceil(seconds / 8), cuts = chooseCuts({ ...found, lengthMs: seconds * 1000, shots });
      assert.ok(cuts, `${seconds} s has cuts`);
      assert.equal(validCuts(cuts, seconds), true);
      const real = truth(track, seconds), bars = [...truth(track, seconds, 4), ...found.sections];
      // Each cut lies on a click. With 3 s or more of slack every window is wider than a bar (at most 2.67 s),
      // so the chosen set uses at least one bar line or section change.
      for (const cut of cuts) assert.ok(near(cut, real), `${bpm} BPM ${seconds} s cut ${cut} on a beat`);
      if (shots * 8 - seconds >= 3) assert.ok(cuts.some((cut) => near(cut, bars)), `${bpm} BPM ${seconds} s cuts ${cuts} use a bar line`);
    }
  });
  test(`${bpm} BPM: no slack (16 s, 24 s) gives no cuts`, () => {
    for (const seconds of [16, 24]) {
      const found = analyzeBeats(clicks(bpm, seconds).samples, RATE);
      assert.equal(chooseCuts({ ...found, lengthMs: seconds * 1000, shots: seconds / 8 }), null);
    }
  });
}

test('90 BPM: 15 s and 21 s have cuts on beats', () => {
  for (const seconds of [15, 21]) {
    const track = clicks(90, seconds, { offsetMs: 150 }), found = analyzeBeats(track.samples, RATE);
    const cuts = chooseCuts({ ...found, lengthMs: seconds * 1000, shots: Math.ceil(seconds / 8) });
    assert.ok(cuts && validCuts(cuts, seconds), `${seconds} s`);
    for (const cut of cuts) assert.ok(near(cut, truth(track, seconds)), `cut ${cut}`);
  }
});

test('chooseCuts prefers a section, then a downbeat, then a beat, nearest the even split', () => {
  const base = { lengthMs: 15000, shots: 2 };
  assert.deepEqual(chooseCuts({ ...base, beats: [7400], downbeats: [7900], sections: [7100] }), [7100]);
  assert.deepEqual(chooseCuts({ ...base, beats: [7500], downbeats: [7900, 7050] }), [7900]);
  assert.deepEqual(chooseCuts({ ...base, beats: [7400, 7600] }), [7400]);
  assert.equal(chooseCuts({ ...base, beats: [6000, 9000] }), null);
  assert.equal(chooseCuts({ lengthMs: 7000, shots: 1, beats: [3000] }), null);
});
