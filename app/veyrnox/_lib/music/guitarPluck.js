import { midiToFrequency } from '../../../../lib/musicInstruments.js';

// The plucked string, worked out sample by sample and then played back as a finished sound. A live loop of audio nodes
// cannot do this: each trip round such a loop waits at least one block of 128 samples, so notes came out too low, and its
// tone filter added a little level on each trip, so notes grew instead of fading.
export const GUITAR_SECONDS = 2.6;
/** How many finished notes one player keeps. The export's memory estimate counts them. */
export const KEPT_NOTES = 64;
const FADE_SECONDS = 0.4, LEVEL = 0.4, DRIVEN = 0.6, SILENT = 0.0001;

/** The loop for one string: whole samples of delay, then a blend of two neighbours (tone loss), then an all-pass that tunes the rest. */
function stringLoop(frequency, preset, sampleRate) {
  const turn = 2 * Math.PI * frequency / sampleRate;
  // A high string makes more trips a second, so each trip keeps more and the note can still be heard.
  const keep = preset.sustain ** Math.min(1, Math.sqrt(110 / frequency));
  // The tone loss may take no more from the note itself than the string does.
  const room = Math.min(0.25, (1 - keep) / (2 * Math.sin(turn / 2) ** 2));
  const blend = Math.min((1 - Math.sqrt(1 - 4 * room)) / 2, 0.5 - (preset.tone - 2600) / 14400);
  const blendDelay = Math.atan2(blend * Math.sin(turn), 1 - blend + blend * Math.cos(turn)) / turn;
  const rest = sampleRate / frequency - blendDelay;
  const whole = Math.max(1, Math.floor(rest - 0.1));
  const part = rest - whole;
  return { whole, blend, keep, tune: Math.sin((1 - part) * turn / 2) / Math.sin((1 + part) * turn / 2) };
}

// One turn of the string at the moment it is let go: pulled up near one end, with some pick noise, and no steady offset.
function pluckShape(length, tone, sampleRate, seed) {
  const shape = new Float32Array(length);
  let state = seed >>> 0 || 1;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const place = i / length;
    shape[i] = (place < 0.2 ? place / 0.1 - 1 : 1 - (place - 0.2) / 0.4) + (state / 2147483648 - 1) * 0.4;
  }
  // Two turns, so the softening has no seam where the string closes on itself.
  const keep = Math.exp(-2 * Math.PI * tone / sampleRate);
  let low = 0;
  for (let i = 0; i < length * 2; i += 1) { low += (shape[i % length] - low) * (1 - keep); if (i >= length) shape[i - length] = low; }
  const middle = shape.reduce((sum, value) => sum + value, 0) / length;
  return shape.map(value => value - middle);
}

/** One full-strength note as mono samples, never above 1. The same note always gives the same samples. */
export function guitarSamples(preset, note, sampleRate) {
  const frequency = midiToFrequency(note);
  const { whole, blend, keep, tune } = stringLoop(frequency, preset, sampleRate);
  const out = new Float32Array(Math.ceil(GUITAR_SECONDS * sampleRate));
  const line = pluckShape(whole, preset.tone, sampleRate, note * 7919);
  let before = 0, tunedIn = 0, tunedOut = 0, peak = 0, turnPeak = 0, heard = out.length;
  for (let i = 0, at = 0; i < out.length; i += 1) {
    const now = line[at], size = now < 0 ? -now : now;
    const soft = (now * (1 - blend) + before * blend) * keep;
    before = now;
    tunedOut = tune * (soft - tunedOut) + tunedIn; tunedIn = soft;
    line[at] = tunedOut; out[i] = now;
    if (size > turnPeak) turnPeak = size;
    if (++at === whole) {
      peak = Math.max(peak, turnPeak);
      if (turnPeak < peak * SILENT) { heard = i + 1; break; }
      at = 0; turnPeak = 0;
    }
  }
  const push = 2 + preset.drive * 10, top = Math.tanh(push), step = Math.exp(-0.8 / sampleRate);
  const rise = sampleRate / 1000, fadeFrom = (GUITAR_SECONDS - FADE_SECONDS) * sampleRate;
  for (let i = 0, level = 1; i < heard; i += 1, level *= step) {
    let value = out[i] / peak;
    if (preset.drive > 0) value = Math.tanh(push * value) / top;
    if (i < rise) value *= i / rise;
    if (i > fadeFrom) value *= 1 - (i - fadeFrom) / (FADE_SECONDS * sampleRate);
    out[i] = value * level;
  }
  return out;
}

const made = new WeakMap();
/** The finished note for this context, made once and then played again and again. */
function guitarBuffer(context, preset, note) {
  if (!made.has(context)) made.set(context, new Map());
  const kept = made.get(context), key = `${preset.id}:${note}`;
  let buffer = kept.get(key);
  if (buffer) kept.delete(key);
  else {
    const samples = guitarSamples(preset, note, context.sampleRate);
    buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.getChannelData(0).set(samples);
    if (kept.size >= KEPT_NOTES) kept.delete(kept.keys().next().value);
  }
  kept.set(key, buffer);
  return buffer;
}

/** `nodes` makes the nodes; `context` owns the sound. They differ only where a caller collects the nodes it must stop. */
export function guitarVoice(nodes, out, preset, note, at, vel, context = nodes) {
  const source = nodes.createBufferSource(), gain = nodes.createGain();
  source.buffer = guitarBuffer(context, preset, note);
  // At full strength six strummed strings stay below full level behind the output limiter. A driven string stays near its
  // top level for longer, so it starts lower to sound as loud as the others.
  gain.gain.value = LEVEL * (preset.drive > 0 ? DRIVEN : 1) * vel;
  source.connect(gain).connect(out);
  source.start(at);
}
