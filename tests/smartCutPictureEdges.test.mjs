import test from 'node:test';
import assert from 'node:assert/strict';
import { analysePictureFrames, refineFlaggedEdges } from '../app/veyrnox/_lib/smartCutPicture.js';

const W = 16, H = 9, STEP = 0.25, END = 9;
const textured = (base, seed = 0, amp = 40) => Uint8Array.from({ length: W * H }, (_, i) => {
  const x = i % W, y = Math.floor(i / W);
  return Math.max(0, Math.min(255, base + (((x * 7 + y * 13 + seed * 31) % 5) - 2) * (amp / 2)));
});
const flat = (value) => new Uint8Array(W * H).fill(value);
const HELD = textured(128, 2);
// True timeline: moving 0-2, black 2-3.52, frozen 3.52-5.32, blurry 5.32-7.3, moving after.
const pictureAt = (t) => {
  if (t >= 2 && t < 3.52) return flat(5);
  if (t >= 3.52 && t < 5.32) return HELD;
  if (t >= 5.32 && t < 7.3) return flat(128 + (Math.round(t * 100) % 2));
  return textured(128 + (Math.round(t * 20) % 3), Math.floor(t * 4));
};
const frameAt = (t) => ({ t, luma: pictureAt(t), width: W, height: H });
const grid = Array.from({ length: Math.floor(END / STEP) }, (_, i) => frameAt(i * STEP));
const TRUE = { dark: [2, 3.52], frozen: [3.52, 5.32], blur: [5.32, 7.3] };

test('refining brings each edge close to where the picture really changes', async () => {
  const coarse = analysePictureFrames(grid, { step: STEP, duration: END });
  const reads = [];
  const refined = await refineFlaggedEdges(coarse.flagged, { frames: grid, step: STEP, duration: END, readFrame: async (t) => { reads.push(t); return frameAt(t); } });
  const error = (list, kind) => { const r = list.find((x) => x.kind === kind); return [Math.abs(r.start - TRUE[kind][0]), Math.abs(r.end - TRUE[kind][1])]; };
  for (const kind of ['dark', 'frozen', 'blur']) {
    const before = error(coarse.flagged, kind);
    const after = error(refined, kind);
    assert.ok(after[0] <= STEP / 8 + 1e-9 && after[1] <= STEP / 8 + 1e-9, `${kind} edges within one fine step: ${after}`);
    assert.ok(after[0] <= before[0] + 1e-9 && after[1] <= before[1] + 1e-9, `${kind} never gets worse: ${before} -> ${after}`);
  }
  assert.ok(reads.length <= coarse.flagged.length * 14, 'a bounded number of extra reads');
});

test('a refined bad range never reaches into good footage', async () => {
  const coarse = analysePictureFrames(grid, { step: STEP, duration: END });
  const refined = await refineFlaggedEdges(coarse.flagged, { frames: grid, step: STEP, duration: END, readFrame: async (t) => frameAt(t) });
  const dark = refined.find((r) => r.kind === 'dark');
  assert.ok(dark.start >= TRUE.dark[0] - 1e-9 && dark.end <= TRUE.dark[1] + 1e-9);
});

test('nothing to refine, a bad step or no reader leaves the ranges as they were', async () => {
  assert.deepEqual(await refineFlaggedEdges([], { frames: grid, step: STEP, readFrame: async () => null }), []);
  const range = [{ kind: 'dark', start: 2, end: 3.75 }];
  assert.deepEqual(await refineFlaggedEdges(range, { frames: grid, step: 0, readFrame: async () => null }), range);
  assert.deepEqual(await refineFlaggedEdges(range, { frames: grid, step: STEP }), range);
});

test('a range that runs to the end of the clip keeps that end', async () => {
  const tail = [{ kind: 'dark', start: 2.5, end: 3 }];
  const out = await refineFlaggedEdges(tail, { frames: grid, step: STEP, duration: 3, readFrame: async (t) => frameAt(t) });
  assert.equal(out[0].end, 3);
});
