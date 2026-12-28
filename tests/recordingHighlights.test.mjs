import assert from 'node:assert/strict';
import test from 'node:test';
import { frameChange, sampleTimes, visualPicks, recordingRange, scanRecording, exportHighlight } from '../app/veyrnox/_lib/recordingHighlights.mjs';

test('whole-recording sample times stay inside the recording and bounded for long replays', () => {
  for (const duration of [1, 7.9, 60, 721, 7200]) {
    const times = sampleTimes(duration);
    assert.ok(times.length >= 8 && times.length <= 480);
    assert.ok(times[0] > 0 && times[0] < duration * .1);
    assert.ok(times.at(-1) < duration && times.at(-1) > duration * .9);
    assert.ok(times.every((n,i) => i === 0 || n > times[i-1]));
  }
  for (const bad of [NaN, Infinity, .999, 7201]) assert.throws(() => sampleTimes(bad));
});

test('visual ranking ignores pixel alpha and low noise and returns separated moments', () => {
  const gray=(level,opacity=255)=>new Uint8ClampedArray([level,level,level,opacity]);
  assert.equal(frameChange(gray(50,0), gray(50)), 0);
  assert.equal(frameChange(gray(255), gray(0)), 255);
  assert.throws(() => frameChange([], []));
  const samples = [{at:1,score:1}, {at:12,score:210}, {at:14,score:240}, {at:39,score:145}, {at:76,score:132}, {at:105,score:14}];
  const choices = visualPicks({duration:120,samples}, 15);
  assert.equal(choices.length, 3);
  assert.ok(choices[0].from < 14 && choices[0].to > 14);
  for (const [i,choice] of choices.entries()) {
    assert.equal(choice.to - choice.from, 15);
    assert.ok(choices.slice(i+1).every(other => choice.from >= other.to || choice.to <= other.from));
  }
  assert.deepEqual(visualPicks({duration:4,samples:[{at:1,score:1}]}, 6), []);
});

test('manual trims clamp at file boundaries even when the preset is longer', () => {
  assert.deepEqual(recordingRange(7.125, 15, 5), {from:0,to:7.125});
  assert.deepEqual(recordingRange(50, 6, 49), {from:44,to:50});
  assert.deepEqual(recordingRange(7200, 60, -2), {from:0,to:60});
  assert.throws(() => recordingRange(60, 45, 3));
  assert.throws(() => recordingRange(60, 6, NaN));
});

test('oversized input, invalid ranges and cancelled exports stop before the codec loads', async () => {
  const ctrl = new AbortController();
  await assert.rejects(scanRecording({size:2*1024**3+1}, ctrl.signal, () => {}), /size/);
  for (const [from,to] of [[-1,5],[0,61],[5,5],[97,101],[0,Infinity]]) {
    await assert.rejects(exportHighlight({duration:100}, {from,to}, false, ctrl.signal), /trim/);
  }
  ctrl.abort();
  await assert.rejects(exportHighlight({duration:100},{from:1,to:7},true,ctrl.signal), {name:'AbortError'});
});
