// Tempo, beats, downbeats and section changes of a music video part, found in the browser from decoded audio
// (ADR-0381 amendment). No model and no network call. Times are milliseconds from the start of the part.
import { MIN_SEGMENT_MS, SHOT_MS } from './cutsCaptions.mjs';

const RATE = 11025, FFT = 1024, HOP = 128;
const HOP_MS = (HOP / RATE) * 1000;
const MIN_BPM = 70, MAX_BPM = 180;
// The normalised autocorrelation at the beat period must reach this; noise and rubato stay under it.
const MIN_CONFIDENCE = 0.2;
// A bar whose mean energy differs from the previous bar's by this natural-log ratio (about 2x) starts a section.
const SECTION_JUMP = 0.7;
// Spectral flux rises most when an onset reaches the steepest part of the Hann window, three quarters into the frame.
const ONSET_SAMPLE = (3 * FFT) / 4;

/** Mono at 11025 Hz by averaging each output sample's span of the input. */
function downsample(samples, sampleRate) {
  const step = sampleRate / RATE, count = Math.floor(samples.length / step), out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to && j < samples.length; j++) sum += samples[j];
    out[i] = sum / (to - from);
  }
  return out;
}

/** In-place radix-2 FFT of `re`/`im` (length FFT). */
function fft(re, im) {
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const angle = (-2 * Math.PI) / size, wr = Math.cos(angle), wi = Math.sin(angle);
    for (let start = 0; start < FFT; start += size) {
      let cr = 1, ci = 0;
      for (let k = 0; k < size / 2; k++) {
        const a = start + k, b = a + size / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}

/** Spectral flux per hop, with its local mean removed, and the energy per hop. */
function onsets(audio) {
  const frames = Math.max(0, Math.floor((audio.length - FFT) / HOP) + 1);
  const flux = new Float32Array(frames), energy = new Float32Array(frames);
  const window = Float32Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT));
  let previous = new Float32Array(FFT / 2);
  const re = new Float32Array(FFT), im = new Float32Array(FFT);
  for (let f = 0; f < frames; f++) {
    let power = 0;
    for (let i = 0; i < FFT; i++) { const s = audio[f * HOP + i]; re[i] = s * window[i]; im[i] = 0; power += s * s; }
    fft(re, im);
    const magnitude = new Float32Array(FFT / 2);
    let rise = 0;
    for (let k = 1; k < FFT / 2; k++) {
      magnitude[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      rise += Math.max(0, magnitude[k] - previous[k]);
    }
    flux[f] = rise; energy[f] = power / FFT; previous = magnitude;
  }
  const half = Math.round(250 / HOP_MS), out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0, n = 0;
    for (let j = Math.max(0, f - half); j <= Math.min(frames - 1, f + half); j++) { sum += flux[j]; n++; }
    out[f] = Math.max(0, flux[f] - sum / n);
  }
  return { flux: out, energy };
}

/** Beat period in hops by autocorrelation, with a mild preference for 120 BPM against octave errors. */
function tempo(flux) {
  let zero = 0;
  for (const x of flux) zero += x * x;
  if (!zero) return null;
  let best = null;
  for (let lag = Math.floor(60000 / MAX_BPM / HOP_MS); lag <= Math.ceil(60000 / MIN_BPM / HOP_MS); lag++) {
    let sum = 0;
    for (let i = lag; i < flux.length; i++) sum += flux[i] * flux[i - lag];
    const score = (sum / zero) * Math.exp(-0.5 * (Math.log2((lag * HOP_MS) / 500) / 1.2) ** 2);
    if (!best || score > best.score) best = { lag, score, confidence: sum / zero };
  }
  if (!best || best.confidence < MIN_CONFIDENCE) return null;
  // Refine to a fractional period with the neighbouring lags.
  const at = (lag) => { let s = 0; for (let i = lag; i < flux.length; i++) s += flux[i] * flux[i - lag]; return s; };
  const [a, b, c] = [at(best.lag - 1), at(best.lag), at(best.lag + 1)];
  const shift = a - 2 * b + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * b + c);
  return best.lag + Math.max(-0.5, Math.min(0.5, shift));
}

const strength = (flux, at) => {
  const i = Math.round(at);
  return Math.max(flux[i - 1] || 0, flux[i] || 0, flux[i + 1] || 0);
};

/**
 * @param {Float32Array} samples mono samples of the part
 * @param {number} sampleRate
 * @returns {{bpm: number, beats: number[], downbeats: number[], sections: number[]} | null} null when no steady tempo
 */
export function analyzeBeats(samples, sampleRate) {
  if (!(samples instanceof Float32Array) || !Number.isFinite(sampleRate) || sampleRate < RATE || samples.length < sampleRate * 4) return null;
  const { flux, energy } = onsets(downsample(samples, sampleRate));
  const period = tempo(flux);
  if (!period) return null;
  let phase = 0, top = -1;
  for (let p = 0; p < period; p += 0.5) {
    let sum = 0;
    for (let at = p; at < flux.length; at += period) sum += strength(flux, at);
    if (sum > top) { top = sum; phase = p; }
  }
  // Each beat moves to the strongest hop within two hops of the grid, so a small tempo error does not accumulate.
  const beatHops = [];
  for (let at = phase; at < flux.length; at += period) {
    let best = Math.round(at);
    for (let j = Math.round(at) - 2; j <= Math.round(at) + 2; j++) if ((flux[j] || 0) > (flux[best] || 0)) best = j;
    beatHops.push(best);
  }
  // 4/4: the offset whose beats are strongest is the downbeat.
  let bar = 0, loudest = -1;
  for (let offset = 0; offset < 4; offset++) {
    const sum = beatHops.filter((_, i) => i % 4 === offset).reduce((s, at) => s + strength(flux, at), 0);
    if (sum > loudest) { loudest = sum; bar = offset; }
  }
  const downHops = beatHops.filter((_, i) => i % 4 === bar);
  const sections = [];
  const level = (from, to) => {
    let sum = 0, n = 0;
    for (let i = Math.round(from); i < Math.min(energy.length, Math.round(to)); i++) { sum += energy[i]; n++; }
    return Math.log(1e-9 + (n ? sum / n : 0));
  };
  for (let i = 1; i + 1 < downHops.length; i++) {
    const before = level(downHops[i - 1], downHops[i]), after = level(downHops[i], downHops[i + 1]);
    if (Math.abs(after - before) > SECTION_JUMP) sections.push(downHops[i]);
  }
  const ms = (hops) => hops.map((at) => Math.round(((at * HOP + ONSET_SAMPLE) / RATE) * 1000));
  return { bpm: 60000 / (period * HOP_MS), beats: ms(beatHops), downbeats: ms(downHops), sections: ms(sections) };
}

/**
 * One cut per shot boundary, each inside the window that keeps every segment from 2 s to one shot. The whole set is chosen
 * together: fewest beats that are not bar lines, then fewest bar lines that are not section changes, then nearest
 * to the even split. null when the part has no slack (its length is a multiple of the shot length), one shot, or no set of
 * musical events fits.
 */
export function chooseCuts({ beats = [], downbeats = [], sections = [], lengthMs, shots, shotMs = SHOT_MS }) {
  if (!Number.isInteger(shots) || shots < 2 || !Number.isInteger(lengthMs) || shots * shotMs - lengthMs <= 0) return null;
  const events = [...sections.map((t) => [Math.round(t), 0]), ...downbeats.map((t) => [Math.round(t), 1]), ...beats.map((t) => [Math.round(t), 2])];
  let best = null;
  const walk = (i, previous, cuts, cost) => {
    if (best && cost >= best.cost) return;
    if (i === shots) { best = { cost, cuts }; return; }
    const left = shots - i;
    const low = Math.max(previous + MIN_SEGMENT_MS, lengthMs - left * shotMs);
    const high = Math.min(previous + shotMs, lengthMs - left * MIN_SEGMENT_MS);
    const even = (i * lengthMs) / shots;
    for (const [t, rank] of events) {
      if (t >= low && t <= high) walk(i + 1, t, [...cuts, t], cost + rank * 1e6 + Math.abs(t - even));
    }
  };
  walk(1, 0, [], 0);
  return best ? best.cuts : null;
}
