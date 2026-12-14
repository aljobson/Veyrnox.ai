import { FakeContext, FakeNode } from '../musicBeatMixFixtures.mjs';

// A small offline renderer for the nodes a plucked string can use, so a test can measure the sound itself. It follows the
// Web Audio rules that matter here: blocks of 128 samples, at least one block of delay inside a loop, and a low-pass whose
// Q is in decibels and starts at 1, and the output limiter.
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
const decibels = value => 20 * Math.log10(value), level = db => 10 ** (db / 20);
// The limiter as Chromium works it out: it looks 6 ms ahead, sets its speed every 32 samples, and makes up part of the level it takes.
function limit(node, input, out, rate) {
  const [threshold, ratio, attack, release] = ['threshold', 'ratio', 'attack', 'release'].map(key => node[key].value);
  const held = value => value < level(threshold) ? value : level(threshold + (decibels(value) - threshold) / ratio);
  const s = node.state ||= { line: new Float32Array(Math.round(0.006 * rate)), at: 0, heard: 0, gain: 1, most: -1 };
  const makeUp = (1 / held(1)) ** 0.6, [a, b, c, d] = [0.09, 0.16, 0.42, 0.98].map(zone => zone * release * rate);
  const curve = [a, -1.5788320352845888 * a + 2.3305837032074286 * b - 0.9141194204840429 * c + 0.1623677525612032 * d,
    0.5334142869106424 * a - 1.272736789213631 * b + 0.9258856042207512 * c - 0.18656310191776226 * d,
    0.08783463138207234 * a - 0.1694162967925622 * b + 0.08588057951595272 * c - 0.00429891410546283 * d,
    -0.042416883008123074 * a + 0.1115693827987602 * b - 0.09764676325265872 * c + 0.028494263462021576 * d];
  for (let part = 0; part < BLOCK; part += 32) {
    const wanted = Math.asin(s.heard) / (Math.PI / 2), rising = wanted > s.gain;
    const far = wanted ? decibels(s.gain / wanted) : rising ? -1 : 1;
    let speed;
    if (rising) {
      s.most = -1;
      const x = 0.25 * (Math.max(-12, Math.min(0, far)) + 12);
      speed = level(5 / curve.reduce((sum, value, power) => sum + value * x ** power, 0));
    } else {
      s.most = Math.max(s.most, far);
      speed = 1 - (0.25 / Math.max(0.5, s.most)) ** (1 / (Math.max(0.001, attack) * rate));
    }
    for (let i = part; i < part + 32; i += 1) {
      const size = Math.abs(input[i]), keep = size <= 0.0001 ? 1 : held(size) / size;
      const now = s.line[s.at]; s.line[s.at] = input[i]; s.at = (s.at + 1) % s.line.length;
      s.heard = Math.min(1, s.heard + (keep - s.heard) * (keep > s.heard ? level(Math.max(2, -decibels(keep)) / (0.0025 * rate)) - 1 : 1));
      s.gain = speed < 1 ? s.gain + (wanted - s.gain) * speed : Math.min(1, s.gain * speed);
      out[i] = now * makeUp * Math.sin(Math.PI / 2 * s.gain);
    }
  }
}
export class OfflineAudio extends FakeContext {
  constructor(length, rate = 44100) { super(1, length, rate); this.destination = new Node('destination', this); }
  create(type) { const node = new Node(type, this); this.nodes.push(node); return node; }
  render() {
    const rate = this.sampleRate, result = new Float32Array(this.length), gains = new Float32Array(BLOCK);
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
          if (node.type === 'gain') { values(node.gain, first, rate, gains); for (let i = 0; i < BLOCK; i += 1) out[i] = input[i] * gains[i]; }
          else if (node.type === 'shaper') for (let i = 0; i < BLOCK; i += 1) {
            const at = Math.max(0, Math.min(1, (input[i] + 1) / 2)) * (node.curve.length - 1), low = Math.floor(at);
            out[i] = node.curve[low] + ((node.curve[low + 1] ?? node.curve[low]) - node.curve[low]) * (at - low);
          } else if (node.type === 'filter') {
            const turn = 2 * Math.PI * node.frequency.value / rate, alpha = Math.sin(turn) / (2 * 10 ** (node.Q.value / 20)), cos = Math.cos(turn), m = node.memory ||= [0, 0, 0, 0];
            for (let i = 0; i < BLOCK; i += 1) {
              out[i] = ((1 - cos) / 2 * (input[i] + 2 * m[0] + m[1]) + 2 * cos * m[2] - (1 - alpha) * m[3]) / (1 + alpha);
              m[1] = m[0]; m[0] = input[i]; m[3] = m[2]; m[2] = out[i];
            }
          } else if (node.type === 'compressor') limit(node, input, out, rate);
          else out.set(input);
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
