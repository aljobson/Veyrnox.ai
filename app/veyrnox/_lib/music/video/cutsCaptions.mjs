import { DEFAULT_SHOT_SECONDS } from './model.mjs';

// Beat-synced cuts and lyric captions of a music video (ADR-0381 amendment, migration 0666). The Worker and the
// browser use these rules; private.music_video_cuts_valid and private.music_video_captions_valid use the same numbers.
// Caption bounds equal the schema-v2 render document (editorTimeline.mjs LIMITS), so nothing a quote accepts can be
// refused at the join.
// A segment is at most one shot long: 8 s unless the chosen model's shots are shorter (model.mjs).
export const SHOT_MS = DEFAULT_SHOT_SECONDS * 1000;
export const MIN_SEGMENT_MS = 2000;
export const MAX_SEGMENT_MS = SHOT_MS;
export const MAX_CAPTIONS = 10;
export const CAPTION_TEXT_MAX = 120;
export const MIN_CAPTION_MS = 500;
export const CAPTION_STYLES = Object.freeze(['bottom', 'middle', 'top']);
/** Server-render text placement: `y` is a fraction of the picture height, `size` a percentage of it. */
export const CAPTION_PRESETS = Object.freeze({
  bottom: Object.freeze({ y: 0.86, size: 6 }),
  middle: Object.freeze({ y: 0.5, size: 8 }),
  top: Object.freeze({ y: 0.12, size: 6 }),
});
// Control characters (the renderer's set plus C1), line separators, and any UTF-16 surrogate. Without the `u` flag
// the class tests code units, so a character outside the Basic Multilingual Plane is refused and length equals
// UTF-16 code units equals characters, as in SQL.
const BAD_CAPTION = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff]/;

const int = (n) => Number.isSafeInteger(n);

/** True when `cuts` splits a part of `lengthSeconds` into its shots with every segment from 2 s to one shot length. */
export function validCuts(cuts, lengthSeconds, shotSeconds = DEFAULT_SHOT_SECONDS) {
  const shots = Math.ceil(lengthSeconds / shotSeconds), end = lengthSeconds * 1000;
  if (!Array.isArray(cuts) || shots < 2 || cuts.length !== shots - 1 || !cuts.every(int)) return false;
  const edges = [0, ...cuts, end];
  return edges.every((edge, i) => i === 0 || (edge - edges[i - 1] >= MIN_SEGMENT_MS && edge - edges[i - 1] <= shotSeconds * 1000));
}

export const validCaptionText = (text) => typeof text === 'string' && text.length >= 1 && text.length <= CAPTION_TEXT_MAX
  && /[^ ]/.test(text) && !BAD_CAPTION.test(text);

/** True when `captions` is 1..10 sorted, non-overlapping lines inside a part of `lengthSeconds`. */
export function validCaptions(captions, lengthSeconds) {
  if (!Array.isArray(captions) || captions.length < 1 || captions.length > MAX_CAPTIONS) return false;
  const end = lengthSeconds * 1000;
  return captions.every((c, i) => c !== null && typeof c === 'object' && !Array.isArray(c)
    && Object.keys(c).length === 3 && validCaptionText(c.text) && int(c.start_ms) && int(c.end_ms)
    && c.start_ms >= 0 && c.end_ms <= end && c.end_ms - c.start_ms >= MIN_CAPTION_MS
    && (i === 0 || c.start_ms >= captions[i - 1].end_ms));
}

/** Text the renderer and the quote both accept: control characters and surrogates removed, cut to 120. */
export function cleanCaptionText(text) {
  if (typeof text !== 'string') return '';
  const kept = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/[\ud800-\udfff]/g, '')
    .replace(/\s+/g, ' ').trim();
  return kept.slice(0, CAPTION_TEXT_MAX).trim();
}
