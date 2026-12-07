// Lyric captions of a music video part: the song's stored lyric lines, timed by the words the local Whisper model
// heard in the part (ADR-0381 amendment). Sung words are recognised loosely, so a line is kept when most of its words
// are found in order; a line that cannot be placed is dropped, never given an invented time.
import { CAPTION_TEXT_MAX, MAX_CAPTIONS, MIN_CAPTION_MS, cleanCaptionText } from './cutsCaptions.mjs';

const FPS = 30;
// The same key as editorLyrics.mjs: letters and digits only, case and width folded.
const key = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const LOOKAHEAD = 12, MIN_SHARE = 0.6;

function close(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// A lyric line sung across the end of the part makes Whisper time its last word past the audio, and recognition
// refuses such a result whole (measured 2026-12-06: 15.64 s in a 15 s part). Silence after the part ends the word
// inside the audio; alignCaptions then keeps every caption inside the part.
export const RECOGNITION_TAIL_SECONDS = 2;

/**
 * The part as recognition takes it: clamped to full scale (resampling a loud song overshoots, 1.03 measured, and
 * recognition refuses any sample above 1), followed by RECOGNITION_TAIL_SECONDS of silence.
 * @param {Float32Array} samples
 * @param {number} sampleRate
 * @returns {Float32Array}
 */
export function recognitionSamples(samples, sampleRate) {
  const out = new Float32Array(samples.length + RECOGNITION_TAIL_SECONDS * sampleRate);
  for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i]));
  return out;
}

/** Words of local recognition cues (frames, as editorSpeechRecognition returns them) as milliseconds. */
export function cueWords(cues) {
  return (Array.isArray(cues) ? cues : []).flatMap((cue) => (cue.words || []).map((w) => ({
    text: w.text, startMs: Math.round(((cue.start + w.start) * 1000) / FPS), endMs: Math.round(((cue.start + w.start + w.len) * 1000) / FPS),
  })));
}

/**
 * @param {string[]} lines lyric lines, in order
 * @param {{text: string, startMs: number, endMs: number}[]} words recognised words of the part, in order
 * @param {number} lengthMs length of the part
 * @returns {{captions: {text: string, start_ms: number, end_ms: number}[], placed: number, lines: number} | null}
 */
export function alignCaptions(lines, words, lengthMs) {
  const heard = words.map((w) => ({ ...w, key: key(w.text) })).filter((w) => w.key);
  const placed = [];
  let cursor = 0;
  for (const line of lines) {
    const text = cleanCaptionText(line);
    const tokens = text.split(' ').map(key).filter(Boolean);
    if (!text || !tokens.length || text.length > CAPTION_TEXT_MAX) continue;
    const hits = [];
    let at = cursor;
    for (const token of tokens) {
      const limit = Math.min(heard.length, (hits.length ? hits.at(-1) + 1 : cursor) + LOOKAHEAD);
      let found = -1;
      for (let i = at; i < limit; i++) if (close(token, heard[i].key)) { found = i; break; }
      if (found >= 0) { hits.push(found); at = found + 1; }
    }
    if (hits.length && hits.length / tokens.length >= MIN_SHARE) {
      placed.push({ text, start_ms: heard[hits[0]].startMs, end_ms: heard[hits.at(-1)].endMs });
      cursor = hits.at(-1) + 1;
    }
  }
  const captions = [];
  for (const [i, c] of placed.entries()) {
    const start = Math.max(0, Math.round(c.start_ms), captions.at(-1)?.end_ms ?? 0);
    const next = placed[i + 1] ? Math.round(placed[i + 1].start_ms) : lengthMs;
    // A line stays up at least half a second, into the gap before the next line when it must.
    const end = Math.min(lengthMs, Math.max(Math.round(c.end_ms), Math.min(next, start + MIN_CAPTION_MS)));
    if (end - start >= MIN_CAPTION_MS) captions.push({ text: c.text, start_ms: start, end_ms: end });
    if (captions.length === MAX_CAPTIONS) break;
  }
  return captions.length ? { captions, placed: captions.length, lines: lines.length } : null;
}
