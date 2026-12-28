import { localVideo } from './motionPlayback.mjs';
import { clipLengths } from './motionFormats.mjs';

const MAX_SECONDS = 2 * 60 * 60;
const MAX_BYTES = 2 * 1024 ** 3;
const round = n => Math.round(n * 1000) / 1000;

// Uniform sampling includes the whole recording. The sample count bounds
// seeking and memory even when a file is much longer than the studio timeline.
export function sampleTimes(duration) {
  if (!Number.isFinite(duration) || duration < 1 || duration > MAX_SECONDS) throw Error('duration');
  const count = Math.min(480, Math.max(8, Math.ceil(duration * 3)));
  return Array.from({ length: count }, (_, i) => (i + .5) * duration / count);
}

export function frameChange(a, b) {
  if (!a || !b || a.length !== b.length || !a.length || a.length % 4) throw Error('frame');
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]);
  }
  return sum / (a.length * .75);
}

export function recordingRange(duration, seconds, start) {
  if (!Number.isFinite(duration) || duration < 1 || duration > MAX_SECONDS
      || !Number.isFinite(start) || !clipLengths.includes(seconds)) throw Error('range');
  const from = Math.min(Math.max(0, start), Math.max(0, duration - seconds));
  return { from: round(from), to: round(Math.min(duration, from + seconds)) };
}

// Rate neighbourhoods of visible changes. A low noise threshold keeps still
// footage from receiving arbitrary suggestions. Each result can be fine-tuned.
export function visualPicks({ duration, samples }, seconds) {
  const candidates = samples.filter(({ at, score }) =>
    Number.isFinite(at) && at >= 0 && at < duration && Number.isFinite(score) && score >= 3
  ).map(({ at, score }) => {
    const trim = recordingRange(duration, seconds, at - seconds / 2);
    const inside = samples.filter(s => s.at >= trim.from && s.at < trim.to && s.score >= 3 && Number.isFinite(s.score));
    const mean = inside.reduce((n, s) => n + s.score, 0) / inside.length;
    return { ...trim, score: score + mean };
  });
  const picks = [];
  for (const pick of candidates.sort((a,b) => b.score - a.score)) {
    if (picks.every(p => p.to <= pick.from || p.from >= pick.to)) picks.push(pick);
    if (picks.length === 3) break;
  }
  return picks;
}

function seek(video, at, signal) {
  signal.throwIfAborted();
  if (video.currentTime === at && !video.seeking) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const clear = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
      signal.removeEventListener('abort', fail);
    };
    const done = () => { clear(); resolve(); };
    const fail = () => { clear(); reject(Error('seek')); };
    const timer = setTimeout(fail, 15000);
    video.addEventListener('seeked', done);
    video.addEventListener('error', fail);
    signal.addEventListener('abort', fail);
    try { video.currentTime = at; } catch { fail(); }
  });
}

export async function scanRecording(file, signal, progress) {
  if (file.size > MAX_BYTES) throw Error('size');
  const video = await localVideo(file, signal);
  try {
    const times = sampleTimes(video.duration);
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 27;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const samples = [];
    let last;
    for (const [i, at] of times.entries()) {
      await seek(video, at, signal);
      signal.throwIfAborted();
      ctx.drawImage(video, 0, 0, 48, 27);
      const frame = ctx.getImageData(0, 0, 48, 27).data;
      if (last) samples.push({ at, score: frameChange(last, frame) });
      last = frame;
      progress((i + 1) / times.length);
    }
    return { duration: video.duration, samples, file };
  } finally {
    video.close();
  }
}

export async function exportHighlight(recording, trim, portrait, signal, progress) {
  const { file, duration } = recording;
  const { from, to } = trim;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > round(duration)
      || to <= from || to - from > Math.max(...clipLengths) + .001) throw Error('trim');
  signal.throwIfAborted();
  const { Input, BlobSource, ALL_FORMATS, Conversion, Output, Mp4OutputFormat, BufferTarget } = await import('mediabunny');
  signal.throwIfAborted();
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let conversion;
  const abort = () => { void conversion?.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    const tracks = await input.getVideoTracks();
    if (tracks.length !== 1 || (await input.getAudioTracks()).length > 1) throw Error('tracks');
    const origin = Math.max(0, await input.getFirstTimestamp());
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    signal.throwIfAborted();
    conversion = await Conversion.init({
      input, output, showWarnings: false, tracks: 'primary', tags: {},
      trim: { start: origin + from, end: origin + to },
      video: { codec: 'avc', ...(portrait ? { width: 720, height: 1280, fit: 'contain' } : {}) },
      audio: { codec: 'aac' },
    });
    signal.throwIfAborted();
    if (!conversion.isValid || conversion.discardedTracks.length) throw Error('codec');
    conversion.onProgress = progress;
    await conversion.execute();
    signal.throwIfAborted();
    if (!output.target.buffer?.byteLength) throw Error('empty');
    return new Blob([output.target.buffer], { type: 'video/mp4' });
  } finally {
    signal.removeEventListener('abort', abort);
    input.dispose();
  }
}
