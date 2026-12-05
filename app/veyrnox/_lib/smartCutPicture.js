// Smart Cut picture check: shot changes and bad stretches (dark, blurry, frozen) found from small grayscale
// thumbnails of a clip. Pure and deterministic; sampling the video happens in smartCutPictureSampler.js, on this device.

export const PICTURE_KINDS = Object.freeze(['dark', 'blur', 'frozen']);

const DARK_LUMA = 22;            // mean brightness (0-255) below which a frame is "dark"
const BLUR_RATIO = 0.3;          // sharpness below this share of the clip's median is "blurry"
const MIN_SHARP = 4;             // a clip whose median sharpness is below this has no detail to compare against
const FROZEN_DIFF = 0.35;        // mean abs difference to the previous frame below which the picture is "frozen"
const CUT_DIFF = 30;             // mean abs difference above which a change is a candidate hard cut
const CUT_RATIO = 4;             // ...and it must also be this many times the clip's typical frame-to-frame change
const MIN_RANGE_S = { dark: 0.5, blur: 0.5, frozen: 1 };
const MAX_ALL_FROZEN = 0.9;      // a clip that is still throughout (a photo) has nothing to cut out

const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Mean brightness of a grayscale thumbnail. */
export function meanLuma(luma) {
  if (!luma?.length) return 0;
  let sum = 0;
  for (let i = 0; i < luma.length; i += 1) sum += luma[i];
  return sum / luma.length;
}

/** Variance of the Laplacian: high for a sharp picture, low for a blurry or flat one. */
export function sharpness(luma, width, height) {
  if (!luma || width < 3 || height < 3 || luma.length < width * height) return 0;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const value = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - width] - luma[i + width];
      sum += value;
      sumSquares += value * value;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSquares / count - mean * mean;
}

/** Mean absolute difference between two same-size thumbnails (0-255). */
export function frameDifference(a, b) {
  const length = Math.min(a?.length || 0, b?.length || 0);
  if (!length) return 0;
  let sum = 0;
  for (let i = 0; i < length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / length;
}

function rangesOf(frames, step, test, minSeconds) {
  const ranges = [];
  let start = null;
  let last = null;
  const close = () => {
    if (start != null && last - start + step >= minSeconds - 1e-9) ranges.push({ start, end: last + step });
    start = null;
  };
  for (const frame of frames) {
    if (test(frame)) {
      if (start == null) start = frame.t;
      last = frame.t;
    } else close();
  }
  close();
  return ranges;
}

/**
 * @param {{t:number, luma:ArrayLike<number>, width:number, height:number}[]} frames evenly spaced, oldest first
 * @param {{step:number, duration?:number}} options spacing between frames in seconds; clip length to clamp ranges to
 * @returns {{shotChanges:{t:number}[], flagged:{kind:string,start:number,end:number}[]}}
 */
export function analysePictureFrames(frames, { step, duration = Infinity } = {}) {
  if (!Array.isArray(frames) || frames.length < 2 || !(step > 0)) return { shotChanges: [], flagged: [] };
  const measured = frames.map((frame, index) => ({
    t: frame.t,
    luma: meanLuma(frame.luma),
    sharp: sharpness(frame.luma, frame.width, frame.height),
    diff: index ? frameDifference(frames[index - 1].luma, frame.luma) : 0,
  }));
  const diffs = measured.slice(1).map((m) => m.diff);
  const typicalDiff = Math.max(median(diffs), 1);
  const shotChanges = measured.slice(1)
    .filter((m) => m.diff >= CUT_DIFF && m.diff >= typicalDiff * CUT_RATIO)
    .map((m) => ({ t: m.t }));

  const flagged = [];
  const clamp = (range) => ({ ...range, end: Math.min(range.end, duration) });
  const frozenShare = diffs.filter((d) => d < FROZEN_DIFF).length / diffs.length;
  const medianSharp = median(measured.map((m) => m.sharp));
  const tests = {
    dark: (m) => m.luma < DARK_LUMA,
    blur: medianSharp >= MIN_SHARP ? (m) => m.sharp < medianSharp * BLUR_RATIO && m.luma >= DARK_LUMA : null,
    frozen: frozenShare <= MAX_ALL_FROZEN ? (m, index) => index > 0 && m.diff < FROZEN_DIFF && m.luma >= DARK_LUMA : null,
  };
  for (const kind of PICTURE_KINDS) {
    const test = tests[kind];
    if (!test) continue;
    const indexed = measured.map((m, index) => ({ ...m, index }));
    for (const range of rangesOf(indexed, step, (m) => test(m, m.index), MIN_RANGE_S[kind])) {
      flagged.push({ kind, ...clamp(range) });
    }
  }
  flagged.sort((a, b) => a.start - b.start || a.end - b.end);
  return { shotChanges, flagged };
}

/** Pull each edge of a flagged range to a shot change within `within` seconds, so a cut lands on a clean edit point. */
export function snapToShotChanges(range, shotChanges, within = 0.3) {
  const nearest = (value) => {
    let best = value;
    let distance = within + 1e-9;
    for (const change of shotChanges || []) {
      const d = Math.abs(change.t - value);
      if (d < distance) { best = change.t; distance = d; }
    }
    return best;
  };
  const start = nearest(range.start);
  const end = nearest(range.end);
  return end > start ? { ...range, start, end } : range;
}

/**
 * Keep-ranges for one clip's [inS, outS] after removing the accepted stretches. Pieces shorter than `minKeep` are dropped
 * so a cut never leaves a flash of footage. Removals may overlap and need not be sorted.
 */
export function keepRanges(inS, outS, removals, { minKeep = 0.3 } = {}) {
  const cuts = (removals || [])
    .map((r) => ({ start: Math.max(inS, Number(r.start)), end: Math.min(outS, Number(r.end)) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const keep = [];
  let cursor = inS;
  for (const cut of cuts) {
    if (cut.start > cursor) keep.push({ start: cursor, end: cut.start });
    cursor = Math.max(cursor, cut.end);
  }
  if (cursor < outS) keep.push({ start: cursor, end: outS });
  return keep.filter((r) => r.end - r.start >= minKeep - 1e-9);
}

/** Split [inS, outS] at the given shot changes, dropping pieces under `minKeep`. */
export function splitAtShotChanges(inS, outS, shotChanges, { minKeep = 0.3 } = {}) {
  const points = [...new Set((shotChanges || []).map((c) => c.t).filter((t) => t > inS && t < outS))].sort((a, b) => a - b);
  const edges = [inS, ...points, outS];
  const pieces = [];
  for (let i = 0; i < edges.length - 1; i += 1) pieces.push({ start: edges[i], end: edges[i + 1] });
  return pieces.filter((r) => r.end - r.start >= minKeep - 1e-9);
}
