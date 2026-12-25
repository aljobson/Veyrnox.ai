import { addSequenceClip, addSequenceMedia, emptySequence, sequenceEnd } from './editorSequence.mjs';
import { checkLocalFile, checkProbe, mediaFromProbe, probeMedia } from './editorMedia.mjs';
import { FPS } from './editorTimeline.mjs';

// Keep the full duration of the original video. A transition occupies the
// beginning of the incoming shot. The last still always holds after the blend.
function checked(result) {
  if (result.error) throw Error('invalid');
  return result;
}

export function assembleTimeline(mode, sources, options) {
  const { seconds, transition, effect, amount, aspect, audio, movement } = options;
  let timeline = { ...emptySequence(), aspect };
  const key = (frame, scale) => ({ frame, scale, x: .5, y: .5, rotation: 0, opacity: 1, easing: 'ease-in-out' });
  for (const source of sources) {
    const image = source.kind === 'image';
    const len = image ? seconds * FPS : source.frames;
    const moving = image && (mode === 'animate' || mode === 'sequence');
    const blend = transition !== 'cut' && timeline.video.length > 0;
    timeline = checked(addSequenceMedia(timeline, source));
    timeline = checked(addSequenceClip(timeline, 'video', source.id, {
      len, volume: audio ? 1 : 0,
      ...(blend ? { transitionType: transition, transition: Math.min(15, Math.floor(len / 2)) } : {}),
      ...(effect !== 'none' && !image ? { effect: { type: effect, intensity: amount / 100 } } : {}),
      ...(moving ? { keyframes: [key(0, movement === 'in' ? 1 : 1.22), key(len - 1, movement === 'in' ? 1.22 : 1)] } : {}),
    }));
  }
  if (!sources.length || sequenceEnd(timeline) > 60 * FPS) throw Error('limit');
  return timeline;
}

export async function finishMovie(mode, slots, options, signal, progress) {
  const blobs = new Map();
  const sources = [];
  for (const { id, file, kind, optional } of slots) {
    if (!file && optional) continue;
    if (checkLocalFile(file).kind !== kind || (kind === 'image' && file.size > 16 * 1024 ** 2)) throw Error('invalid');
    const probe = await probeMedia(file);
    signal.throwIfAborted();
    if (checkProbe(probe) || probe.kind !== kind) throw Error('invalid');
    const source = mediaFromProbe(id, file.name, probe);
    blobs.set(id, file);
    sources.push(source);
  }
  const timeline = assembleTimeline(mode, sources, options);
  const { exportTimeline } = await import('./editorExport.mjs');
  const blob = await exportTimeline(timeline, blobs, {
    signal, height: options.height, quality: options.height >= 2160 ? 'maximum' : 'standard',
    onProgress: ({ done, total }) => progress(Math.floor(100 * done / total)),
  });
  signal.throwIfAborted();
  return { blob, seconds: sequenceEnd(timeline) / FPS, audio: options.audio && sources.some(item => item.hasAudio) };
}
