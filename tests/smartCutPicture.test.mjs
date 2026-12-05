import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePicture } from '../app/veyrnox/_lib/smartCutPictureSampler.js';
import { analysePictureFrames, frameDifference, keepRanges, meanLuma, sharpness, snapToShotChanges, splitAtShotChanges } from '../app/veyrnox/_lib/smartCutPicture.js';

const W = 16, H = 9, STEP = 0.25;
// A deterministic, detailed picture (checker-like texture) around a base brightness; `seed` changes the scene.
const textured = (base, seed = 0, amp = 40) => Uint8Array.from({ length: W * H }, (_, i) => {
  const x = i % W, y = Math.floor(i / W);
  return Math.max(0, Math.min(255, base + (((x * 7 + y * 13 + seed * 31) % 5) - 2) * (amp / 2)));
});
const flat = (value) => new Uint8Array(W * H).fill(value);
const frames = (list) => list.map((luma, i) => ({ t: i * STEP, luma, width: W, height: H }));
// Slightly different pictures each frame so a clip is not "frozen" by accident.
const moving = (n, base = 128, seed = 0) => Array.from({ length: n }, (_, i) => textured(base + (i % 3), seed));

test('meanLuma, frameDifference and sharpness measure what they say', () => {
  assert.equal(meanLuma(flat(100)), 100);
  assert.equal(frameDifference(flat(10), flat(40)), 30);
  assert.equal(sharpness(flat(120), W, H), 0, 'a flat picture has no detail');
  assert.ok(sharpness(textured(128), W, H) > 100, 'a textured picture is sharp');
});

test('a hard cut is a shot change; gradual movement is not', () => {
  const sceneA = moving(8, 120, 0), sceneB = moving(8, 200, 4);
  const cut = analysePictureFrames(frames([...sceneA, ...sceneB]), { step: STEP });
  assert.deepEqual(cut.shotChanges.map((c) => c.t), [8 * STEP]);
  const none = analysePictureFrames(frames(moving(16)), { step: STEP });
  assert.deepEqual(none.shotChanges, []);
});

test('a dark stretch of half a second or more is flagged; a single dark frame is not', () => {
  const clip = [...moving(6), flat(5), flat(5), flat(5), ...moving(6)];
  const { flagged } = analysePictureFrames(frames(clip), { step: STEP });
  const dark = flagged.filter((f) => f.kind === 'dark');
  assert.equal(dark.length, 1);
  assert.deepEqual([dark[0].start, dark[0].end], [6 * STEP, 9 * STEP]);
  const blink = analysePictureFrames(frames([...moving(6), flat(5), ...moving(6)]), { step: STEP });
  assert.equal(blink.flagged.filter((f) => f.kind === 'dark').length, 0);
});

test('a blurry stretch is flagged against the clip\'s own sharpness, not a fixed number', () => {
  const blur = [flat(128), flat(129), flat(128), flat(127)];
  const clip = [...moving(6), ...blur, ...moving(6)];
  const { flagged } = analysePictureFrames(frames(clip), { step: STEP });
  const blurry = flagged.filter((f) => f.kind === 'blur');
  assert.equal(blurry.length, 1);
  assert.ok(blurry[0].start >= 5 * STEP && blurry[0].end <= 11 * STEP);
});

test('a frozen picture of a second or more is flagged; a clip that is still throughout is not', () => {
  const held = textured(128, 2);
  const clip = [...moving(6), ...Array.from({ length: 6 }, () => held), ...moving(6)];
  const { flagged } = analysePictureFrames(frames(clip), { step: STEP });
  assert.equal(flagged.filter((f) => f.kind === 'frozen').length, 1);
  const photo = analysePictureFrames(frames(Array.from({ length: 16 }, () => held)), { step: STEP });
  assert.deepEqual(photo.flagged, [], 'a still image has nothing to cut out');
});

test('too few frames or a bad step gives nothing', () => {
  assert.deepEqual(analysePictureFrames([], { step: STEP }), { shotChanges: [], flagged: [] });
  assert.deepEqual(analysePictureFrames(frames(moving(5)), { step: 0 }), { shotChanges: [], flagged: [] });
});

test('flagged ranges never run past the clip', () => {
  const clip = [...moving(6), flat(5), flat(5), flat(5)];
  const { flagged } = analysePictureFrames(frames(clip), { step: STEP, duration: 2.1 });
  assert.ok(flagged.every((f) => f.end <= 2.1));
});

test('keepRanges removes accepted stretches, merges overlaps and drops slivers', () => {
  assert.deepEqual(keepRanges(0, 10, []), [{ start: 0, end: 10 }]);
  assert.deepEqual(keepRanges(0, 10, [{ start: 2, end: 4 }, { start: 3, end: 5 }]), [{ start: 0, end: 2 }, { start: 5, end: 10 }]);
  assert.deepEqual(keepRanges(0, 10, [{ start: 0, end: 4 }]), [{ start: 4, end: 10 }]);
  assert.deepEqual(keepRanges(0, 10, [{ start: 0.1, end: 9.9 }]), [], 'only slivers left');
  assert.deepEqual(keepRanges(2, 6, [{ start: 0, end: 3 }, { start: 5, end: 9 }]), [{ start: 3, end: 5 }], 'clamped to the trimmed clip');
});

test('snapToShotChanges pulls an edge to a nearby cut and leaves a far one alone', () => {
  const range = { kind: 'dark', start: 2.1, end: 4.9 };
  assert.deepEqual(snapToShotChanges(range, [{ t: 2 }, { t: 5 }]), { kind: 'dark', start: 2, end: 5 });
  assert.deepEqual(snapToShotChanges(range, [{ t: 3 }]), range);
});

test('splitAtShotChanges cuts a clip at each change and drops slivers', () => {
  assert.deepEqual(splitAtShotChanges(0, 10, [{ t: 4 }, { t: 7 }]), [{ start: 0, end: 4 }, { start: 4, end: 7 }, { start: 7, end: 10 }]);
  assert.deepEqual(splitAtShotChanges(0, 10, [{ t: 0.1 }, { t: 12 }]), [{ start: 0.1, end: 10 }]);
});

// A stand-in for the browser's video element: it never reports its length, as with a file that never answers.
const silentVideo = () => {
  const listeners = new Map();
  return { muted: false, playsInline: false, preload: '', crossOrigin: '', src: '', load() {}, removeAttribute() {},
    addEventListener(type, fn) { listeners.set(type, fn); }, removeEventListener(type) { listeners.delete(type); } };
};
test('Stop ends the wait for a clip that never loads, and an already stopped check never starts one', async () => {
  const original = globalThis.document;
  globalThis.document = { createElement: (tag) => (tag === 'video' ? silentVideo() : { getContext: () => ({}) }) };
  try {
    const controller = new AbortController();
    const waiting = samplePicture({ url: 'https://r2.test/never', start: 0, end: 6, signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(waiting, { name: 'AbortError' });
    const stopped = new AbortController(); stopped.abort();
    await assert.rejects(samplePicture({ url: 'https://r2.test/never', start: 0, end: 6, signal: stopped.signal }), { name: 'AbortError' });
  } finally { globalThis.document = original; }
});

// A video and a page that behave enough like the browser's: seeks answer, and the page can be hidden or shown.
const livePage = (visibility) => {
  const docListeners = new Map();
  const fire = () => [...docListeners.values()].flat().forEach((fn) => fn());
  let reads = 0;
  let held = null;
  const video = {
    muted: false, playsInline: false, preload: '', crossOrigin: '', src: '', duration: 2, _time: 0, _l: new Map(),
    load() {}, removeAttribute() {},
    addEventListener(type, fn) { this._l.set(type, fn); }, removeEventListener(type) { this._l.delete(type); },
    set currentTime(value) { this._time = value; const answer = () => this._l.get('seeked')?.(); if (held && !held.used) { held.used = true; held.release = answer; held.started(); } else queueMicrotask(answer); },
    get currentTime() { return this._time; },
  };
  queueMicrotask(function announce() { if (video._l.get('loadedmetadata')) video._l.get('loadedmetadata')(); else queueMicrotask(announce); });
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() { reads += 1; }, getImageData: () => ({ data: new Uint8ClampedArray(48 * 27 * 4).fill(100) }) }) };
  const doc = {
    visibilityState: visibility,
    createElement: (tag) => (tag === 'video' ? video : canvas),
    addEventListener(type, fn) { docListeners.set(type, [...(docListeners.get(type) || []), fn]); },
    removeEventListener(type, fn) { const rest = (docListeners.get(type) || []).filter((f) => f !== fn); if (rest.length) docListeners.set(type, rest); else docListeners.delete(type); },
    show() { doc.visibilityState = 'visible'; fire(); },
    hide() { doc.visibilityState = 'hidden'; fire(); },
  };
  return { doc, reads: () => reads, listeners: () => [...docListeners.values()].flat().length, hold: () => new Promise((resolve) => { held = { used: false, started: resolve }; }).then(() => held) };
};
test('a tab in the background reads no frames, says it is paused, and carries on when it is shown again', async () => {
  const original = globalThis.document;
  const page = livePage('hidden');
  globalThis.document = page.doc;
  try {
    const paused = [];
    const run = samplePicture({ url: 'https://r2.test/a', start: 0, end: 1, onPaused: (value) => paused.push(value) });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(page.reads(), 0, 'no frame is read while the tab is hidden');
    assert.deepEqual(paused, [true]);
    page.doc.show();
    const { frames } = await run;
    assert.equal(frames.length, 4);
    assert.equal(page.reads(), 4);
    assert.deepEqual(paused, [true, false]);
    assert.equal(page.listeners(), 0, 'no listener is left behind');
  } finally { globalThis.document = original; }
});
test('the caller can read more frames while the clip is still open, and gets what it returns', async () => {
  const original = globalThis.document;
  const page = livePage('visible');
  globalThis.document = page.doc;
  try {
    let extra;
    const { frames, analysis } = await samplePicture({
      url: 'https://r2.test/a', start: 0, end: 1,
      analyse: async ({ frames: sampled, step, readFrame }) => { extra = await readFrame(0.4); return { count: sampled.length, step }; },
    });
    assert.equal(frames.length, 4);
    assert.deepEqual(analysis, { count: 4, step: 0.25 });
    assert.equal(extra.t, 0.4);
    assert.equal(extra.luma.length, 48 * 27);
    assert.equal(page.reads(), 5);
    assert.equal(page.listeners(), 0);
  } finally { globalThis.document = original; }
});
test('Stop during the extra reads stops them and no result comes back', async () => {
  const original = globalThis.document;
  const page = livePage('visible');
  globalThis.document = page.doc;
  try {
    const controller = new AbortController();
    let extraReads = 0;
    const run = samplePicture({
      url: 'https://r2.test/a', start: 0, end: 1, signal: controller.signal,
      analyse: async ({ readFrame }) => { for (let i = 0; i < 20; i += 1) { if (i === 2) controller.abort(); await readFrame(0.1 * i); extraReads += 1; } return 'finished'; },
    });
    await assert.rejects(run, { name: 'AbortError' });
    assert.equal(extraReads, 2, 'no frame is read after Stop');
    assert.equal(page.listeners(), 0);
  } finally { globalThis.document = original; }
});
test('Stop while the tab is hidden ends the wait and leaves nothing listening', async () => {
  const original = globalThis.document;
  const page = livePage('hidden');
  globalThis.document = page.doc;
  try {
    const controller = new AbortController();
    const run = samplePicture({ url: 'https://r2.test/a', start: 0, end: 1, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await assert.rejects(run, { name: 'AbortError' });
    assert.equal(page.reads(), 0);
    assert.equal(page.listeners(), 0);
  } finally { globalThis.document = original; }
});
test('a frame is read again when the tab went hidden and visible again during its seek', async () => {
  const original = globalThis.document;
  const page = livePage('visible');
  globalThis.document = page.doc;
  try {
    const seekStarted = page.hold();
    const run = samplePicture({ url: 'https://r2.test/a', start: 0, end: 0.5 });
    const held = await seekStarted;
    page.doc.hide();
    page.doc.show();
    held.release();
    const { frames } = await run;
    assert.equal(frames.length, 2);
    assert.equal(page.reads(), 3, 'the tainted frame was read a second time, the others once');
    assert.equal(page.listeners(), 0, 'no listener is left behind');
  } finally { globalThis.document = original; }
});
