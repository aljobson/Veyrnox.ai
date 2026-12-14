import { FakeContext, FakeNode } from '../musicBeatMixFixtures.mjs';

// A small offline renderer for the nodes a plucked string can use, so a test can measure the sound itself. It follows the
// Web Audio rules that matter here: blocks of 128 samples, at least one block of delay inside a loop, and a low-pass whose
// Q is in decibels and starts at 1.
const BLOCK = 128;
class Node extends FakeNode {
  constructor(type, context) { super(type, context); this.inputs = []; this.output = new Float32Array(BLOCK); this.frequency.value = 350; }
  connect(node) { node.inputs.push(this); return super.connect(node); }
}
const values = (param, first, rate, out) => {
  if (!param.events.length) return out.fill(param.value);
  for (let i = 0; i < BLOCK; i += 1) out[i] = param.at((first + i) / rate);
  return out;
};
export class OfflineAudio extends FakeContext {
  constructor(length, rate = 44100) { super(1, length, rate); this.destination = new Node('destination', this); }
  create(type) { const node = new Node(type, this); this.nodes.push(node); return node; }
  render() {
    const rate = this.sampleRate, result = new Float32Array(this.length), level = new Float32Array(BLOCK);
    for (let first = 0, round = 1; first < this.length; first += BLOCK, round += 1) {
      const sum = node => {
        const input = new Float32Array(BLOCK);
        for (const from of node.inputs) { const part = run(from); for (let i = 0; i < BLOCK; i += 1) input[i] += part[i]; }
        return input;
      };
      const run = node => {
        if (node.round === round) return node.output;
        node.round = round;
        const out = node.output;
        if (node.type === 'source') {
          const data = node.buffer?.getChannelData(0), from = Math.round((node.started?.[0] ?? Infinity) * rate), to = (node.stopped?.[0] ?? Infinity) * rate;
          for (let i = 0; i < BLOCK; i += 1) out[i] = first + i >= from && first + i < to ? data?.[first + i - from] ?? 0 : 0;
        } else if (node.type === 'oscillator') out.fill(0);
        else if (node.type === 'delay') {
          node.line ||= new Float32Array(rate);
          const wait = Math.max(BLOCK, node.delayTime.value * rate), whole = Math.floor(wait), part = wait - whole;
          const past = at => at < 0 ? 0 : node.line[at % node.line.length];
          for (let i = 0; i < BLOCK; i += 1) out[i] = past(first + i - whole) * (1 - part) + past(first + i - whole - 1) * part;
          const input = sum(node);
          for (let i = 0; i < BLOCK; i += 1) node.line[(first + i) % node.line.length] = input[i];
        } else {
          const input = sum(node);
          if (node.type === 'gain') { values(node.gain, first, rate, level); for (let i = 0; i < BLOCK; i += 1) out[i] = input[i] * level[i]; }
          else if (node.type === 'shaper') for (let i = 0; i < BLOCK; i += 1) {
            const at = Math.max(0, Math.min(1, (input[i] + 1) / 2)) * (node.curve.length - 1), low = Math.floor(at);
            out[i] = node.curve[low] + ((node.curve[low + 1] ?? node.curve[low]) - node.curve[low]) * (at - low);
          } else if (node.type === 'filter') {
            const turn = 2 * Math.PI * node.frequency.value / rate, alpha = Math.sin(turn) / (2 * 10 ** (node.Q.value / 20)), cos = Math.cos(turn), m = node.memory ||= [0, 0, 0, 0];
            for (let i = 0; i < BLOCK; i += 1) {
              out[i] = ((1 - cos) / 2 * (input[i] + 2 * m[0] + m[1]) + 2 * cos * m[2] - (1 - alpha) * m[3]) / (1 + alpha);
              m[1] = m[0]; m[0] = input[i]; m[3] = m[2]; m[2] = out[i];
            }
          } else out.set(input);
        }
        return out;
      };
      const out = run(this.destination);
      for (let i = 0; i < BLOCK && first + i < this.length; i += 1) result[first + i] = out[i];
    }
    return result;
  }
}

/** Loudness from one moment to another, in seconds. */
export function loudness(samples, rate, from, to) {
  let total = 0; const first = Math.round(from * rate), last = Math.round(to * rate);
  for (let i = first; i < last; i += 1) total += samples[i] ** 2;
  return Math.sqrt(total / (last - first));
}
export const highest = samples => samples.reduce((top, value) => Math.max(top, Math.abs(value)), 0);

/** How far the note is from `frequency`, in hundredths of a semitone. `null` when the sound does not repeat at that note. */
export function centsOff(samples, rate, frequency, from = 0.02) {
  const period = rate / frequency, turns = Math.max(1, Math.round(0.1 * frequency)), first = Math.round(from * rate), last = first + Math.round(0.08 * rate);
  const same = lag => { let t = 0, a = 0, b = 0; for (let i = first; i < last; i += 1) { t += samples[i] * samples[i + lag]; a += samples[i] ** 2; b += samples[i + lag] ** 2; } return t / Math.sqrt(a * b || 1); };
  if (same(Math.round(period)) < 0.8) return null;
  let best = -1, at = 0;
  for (let lag = Math.ceil(period * (turns - 0.45)); lag <= period * (turns + 0.45); lag += 1) { const value = same(lag); if (value > best) { best = value; at = lag; } }
  const left = same(at - 1), right = same(at + 1), shift = (left - right) / (2 * (left - 2 * best + right)) || 0;
  return 1200 * Math.log2(turns * rate / (at + shift) / frequency);
}
