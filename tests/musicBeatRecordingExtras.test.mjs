import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLivePeaks } from '../app/veyrnox/_lib/music/beat/beatLivePeaks.mjs';
import { assertPunchClear, audioRecordingRange, recordingLeadTicks, ticksForSamples } from '../app/veyrnox/_lib/music/beat/beatAudioRecordingSession.js';

const doc = { tempo: { bpm: 120 }, cycle: { on: false, start: 0, end: 7680 } };

test('live peaks keep the loudest sample per column, newest on the right', () => {
  const peaks = createLivePeaks({ sampleRate: 100, seconds: 1, columns: 10 });
  peaks.push(new Float32Array(10).fill(0.5));
  peaks.push(Float32Array.from([0, -0.9, 0, 0, 0, 0, 0, 0, 0, 0]));
  const view = peaks.snapshot();
  assert.equal(view.length, 10);
  assert.equal(view[9], Math.fround(0.9));
  assert.equal(view[8], 0.5);
  assert.equal(view[0], 0);
});

test('live peaks show the column still filling and clamp to 1', () => {
  const peaks = createLivePeaks({ sampleRate: 100, seconds: 1, columns: 10 });
  peaks.push(Float32Array.from([3, 0, 0]));
  assert.equal(peaks.snapshot()[9], 1);
  peaks.reset();
  assert.equal(peaks.snapshot().every(v => v === 0), true);
});

test('without punch the range starts at the locator and runs open-ended', () => {
  const range = audioRecordingRange(doc, 3840);
  assert.equal(range.start, 3840); assert.equal(range.punch, undefined); assert.equal(range.cycle, false);
});

test('punch records a fixed range with pre-roll', () => {
  const range = audioRecordingRange(doc, 0, { on: true, start: 3840, end: 3840 * 5, preroll: 2 });
  assert.deepEqual(range, { start: 3840, length: 3840 * 4, cycle: false, punch: true, preroll: 7680 });
  assert.equal(recordingLeadTicks(range, true), 3840 + 7680);
  assert.equal(recordingLeadTicks(range, false), 7680);
});

test('punch refuses a backwards or oversized range', () => {
  assert.throws(() => audioRecordingRange(doc, 0, { on: true, start: 7680, end: 3840, preroll: 0 }), { code: 'punch-range' });
  assert.throws(() => audioRecordingRange(doc, 0, { on: true, start: 0, end: 600 * 3840, preroll: 0 }), { code: 'punch-range' });
});

test('an active cycle takes priority over punch', () => {
  const looping = { ...doc, cycle: { on: true, start: 0, end: 7680 } };
  const range = audioRecordingRange(looping, 100, { on: true, start: 3840, end: 7680, preroll: 0 });
  assert.equal(range.cycle, true); assert.equal(range.punch, undefined);
});

test('punch bar limit follows the 600 second and 512 bar song limits', async () => {
  const { punchMaxBar } = await import('../app/veyrnox/_lib/music/beat/beatAudioRecordingSession.js');
  assert.equal(punchMaxBar(120), 300); assert.equal(punchMaxBar(240), 512); assert.equal(punchMaxBar(40), 100);
  const d = { tempo: { bpm: 120 }, cycle: { on: false, start: 0, end: 7680 } };
  assert.doesNotThrow(() => audioRecordingRange(d, 0, { on: true, start: 0, end: 300 * 3840, preroll: 0 }));
  assert.throws(() => audioRecordingRange(d, 0, { on: true, start: 0, end: 301 * 3840, preroll: 0 }), { code: 'punch-range' });
});

test('a completed four-bar punch keeps its full length despite sample rounding', () => {
  assert.equal(ticksForSamples(336350, 48000, 137), 15360);
  assert.equal(ticksForSamples(336349, 48000, 137), 15360);
  assert.ok(ticksForSamples(334350, 48000, 137) < 15360);
});

test('an enabled cycle beats punch even when the locator is outside the cycle', () => {
  const looping = { ...doc, cycle: { on: true, start: 3840, end: 3840 * 3 } };
  const range = audioRecordingRange(looping, 3840 * 6, { on: true, start: 3840, end: 7680, preroll: 0 });
  assert.equal(range.punch, undefined);
  assert.equal(range.cycle, false);
});

test('a punch may match or avoid a take group but never partly overlap one', () => {
  const track = { takeGroups: [{ start: 3840, length: 3840 * 4 }] };
  const punch = (start, length) => ({ punch: true, start, length });
  assert.doesNotThrow(() => assertPunchClear(track, punch(3840, 3840 * 4)));
  assert.doesNotThrow(() => assertPunchClear(track, punch(0, 3840)));
  assert.doesNotThrow(() => assertPunchClear(track, punch(3840 * 5, 3840)));
  assert.throws(() => assertPunchClear(track, punch(3840 * 2, 3840)), { code: 'punch-overlap' });
  assert.throws(() => assertPunchClear(track, punch(0, 3840 * 2)), { code: 'punch-overlap' });
  assert.doesNotThrow(() => assertPunchClear(track, { start: 3840 * 2, length: 3840 }));
});

test('the punch overlap check runs in prepare, before the recorder state changes', () => {
  const hook = readFileSync(new URL('../app/veyrnox/_components/music/beat/useBeatAudioRecording.js', import.meta.url), 'utf8');
  const prepare = hook.slice(hook.indexOf('async function prepare('), hook.indexOf('function sequence('));
  assert.match(prepare, /assertPunchClear\(/);
  const session = readFileSync(new URL('../app/veyrnox/_lib/music/beat/beatAudioRecordingSession.js', import.meta.url), 'utf8');
  const create = session.slice(session.indexOf('export function createAudioRecording'));
  assert.doesNotMatch(create, /assertPunchClear\(/);
});

test('begin rechecks the live document for a punch overlap before it sets the recording status', () => {
  const hook = readFileSync(new URL('../app/veyrnox/_components/music/beat/useBeatAudioRecording.js', import.meta.url), 'utf8');
  const begin = hook.slice(hook.indexOf('function begin('), hook.indexOf('async function recover('));
  const check = begin.indexOf('assertPunchClear(');
  assert.ok(check > -1 && check < begin.indexOf("status: 'recording'"));
});
