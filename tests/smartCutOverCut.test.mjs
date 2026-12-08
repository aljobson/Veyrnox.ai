import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as cut from '../app/veyrnox/_lib/smartCutAnalysis.js';

const analysis = (id, duration, chunks) => ({ version: 1, assetId: id, duration, provider: 'fal-scribe-v2', language: 'en', transcript: chunks.map(c => c.text).join(' '), chunks });
const warning = plan => plan.warningDetails.find(w => w.code === 'kept_little');
const group = (takeId, start, end) => ({ takeId, start, end, entries: [{ start, end, text: 'Speech.' }] });

test('synthetic street musician retains the QA symptom but requires explicit confirmation', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/smart-cut/street-musician-scribe.json', import.meta.url)));
  const normalized = cut.normaliseScribeResult({ assetId: 'street', duration: 7.9, result: fixture });
  const plan = cut.buildSpeechAwareCutPlan({ clips: [{ job_id: 'street', duration: 7.9 }], analyses: { street: normalized.analysis } });
  assert.equal(plan.totalDuration, 1.24, 'QA symptom: the transcript only describes one spoken second');
  assert.deepEqual(plan.segments.map(s => [s.start, s.end]), [[3.29, 4.53]]);
  assert.deepEqual(warning(plan), { code: 'kept_little', parameters: { keptSeconds: 1.2, sourceSeconds: 7.9 } });
  assert.equal(plan.needsKeptLittleConfirm, true);
});

test('talking head still removes two one-second pauses without confirmation', () => {
  const chunks = [[1, 3, 'Welcome to today.'], [4, 6, 'Here is our example.'], [7, 9, 'Thanks for watching.']].map(([start, end, text]) => ({ start, end, text }));
  const plan = cut.buildSpeechAwareCutPlan({ clips: [{ job_id: 'a', duration: 10 }], analyses: { a: analysis('a', 10, chunks) } });
  assert.equal(plan.segments.length, 3);
  assert.ok(plan.totalDuration < 8);
  assert.equal(plan.needsKeptLittleConfirm, false);
});

test('losing take is excluded, repeated speech is subtracted within the retained take', () => {
  const chunks = [{ start: 1, end: 2, text: 'Same complete line.' }];
  const plan = cut.buildSpeechAwareCutPlan({ clips: [{ job_id: 'a', duration: 60 }, { job_id: 'b', duration: 8 }], analyses: { a: analysis('a', 60, chunks), b: analysis('b', 8, chunks) } });
  assert.equal(warning(plan).parameters.sourceSeconds, 8); // Only b has a kept segment: 8, not 60 + 8.
  const repeated = cut.buildSpeechAwareCutPlan({ clips: [{ job_id: 'a', duration: 8 }], analyses: { a: analysis('a', 8, [...chunks, { ...chunks[0], start: 5, end: 6 }]) } });
  assert.equal(warning(repeated).parameters.sourceSeconds, 7); // 8 - omitted [1,2] = 7.
});

test('eligible source unions omissions per take before applying the output cap', () => {
  const plan = { takes: ['a', 'b'].map(id => ({ id, rangeStart: 0, rangeEnd: 60 })), segments: ['a', 'b'].map(takeId => ({ takeId, start: 30, end: 36 })), totalDuration: 12, warnings: [], warningDetails: [] };
  const omitted = ['a', 'b'].flatMap(id => [group(id, 0, 20), group(id, 15, 25)]);
  // (60 - union([0,20],[15,25])) * 2 = 70; min(70,60) = 60, not 10.
  assert.deepEqual(warning(cut.updateKeptLittleWarning(plan, omitted)).parameters, { keptSeconds: 12, sourceSeconds: 60 });
});

test('broken segment boundaries fail the speech-retention invariant', () => {
  assert.throws(() => cut.assertSpeechRetention([group('a', 1, 3)], [{ takeId: 'a', start: 1, end: 2 }]), error => error instanceof cut.SmartCutPlanError && error.code === 'speech_dropped');
  assert.doesNotThrow(() => cut.assertSpeechRetention([group('a', 1, 3)], [], [group('a', 1, 3)]));
});

test('swap to a shorter take adds confirmation, swap back removes it', () => {
  const clips = [{ job_id: 'a', duration: 8 }, { job_id: 'b', duration: 8 }];
  const chunks = (start, end) => [{ start, end, text: 'Same complete line.' }];
  const plan = cut.buildSpeechAwareCutPlan({ clips, analyses: { a: analysis('a', 8, chunks(1, 2)), b: analysis('b', 8, chunks(1, 5)) } });
  assert.equal(plan.needsKeptLittleConfirm, false);
  const swapped = cut.swapSpeechAwareCutTake(plan, plan.segments[0].id, 'a');
  assert.equal(swapped.needsKeptLittleConfirm, true);
  assert.deepEqual(warning(swapped).parameters, { keptSeconds: 1.2, sourceSeconds: 8 });
  const back = cut.swapSpeechAwareCutTake(swapped, swapped.segments[0].id, 'b');
  assert.equal(back.needsKeptLittleConfirm, false);
  assert.equal(warning(back), undefined);
});

test('two sixty-second sources subtract unmatched speech before the sixty-second cap', () => {
  const chunks = (text) => [{ start: 0, end: 25, text: 'Unrelated discarded material.' }, { start: 30, end: 36, text }];
  const plan = cut.buildSpeechAwareCutPlan({
    clips: ['a', 'b'].map(job_id => ({ job_id, duration: 60 })),
    analyses: { a: analysis('a', 60, chunks('Apples taste sweet.')), b: analysis('b', 60, chunks('Rockets travel far.')) },
    script: 'Apples taste sweet.\nRockets travel far.', edgePaddingSeconds: 0,
  });
  // Each retained take contributes 60 - 25 = 35; the sum 70 is capped to 60.
  assert.deepEqual(warning(plan).parameters, { keptSeconds: 12, sourceSeconds: 60 });
});

test('warning parameters update on another short swap and rebuild starts with a fresh plan', () => {
  const clips = ['a', 'b'].map(job_id => ({ job_id, duration: 12 }));
  const input = { clips, analyses: { a: analysis('a', 12, [{ start: 1, end: 2, text: 'Same complete line.' }]), b: analysis('b', 12, [{ start: 1, end: 3, text: 'Same complete line.' }]) } };
  const plan = cut.buildSpeechAwareCutPlan(input);
  const swapped = cut.swapSpeechAwareCutTake(plan, plan.segments[0].id, 'a');
  assert.deepEqual(warning(plan).parameters, { keptSeconds: 2.2, sourceSeconds: 12 });
  assert.deepEqual(warning(swapped).parameters, { keptSeconds: 1.2, sourceSeconds: 12 });
  assert.equal(swapped.warningDetails.filter(w => w.code === 'kept_little').length, 1);
  assert.notEqual(cut.buildSpeechAwareCutPlan(input), plan);
});
