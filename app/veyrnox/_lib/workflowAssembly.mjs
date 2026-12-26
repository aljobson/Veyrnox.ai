import { addSequenceClip, addSequenceMedia, emptySequence, sequenceEnd } from './editorSequence.mjs';
import { checkLocalFile, checkProbe, mediaFromProbe, probeMedia } from './editorMedia.mjs';
import { motionPass, processSingleClip, processingLimit } from './filmTools.mjs';
import { timelineSize } from './editorRender.mjs';
import { FPS } from './editorTimeline.mjs';

// Keep both source durations except for an explicit overlap at a join.
function checked(result) {
  if (result.error) throw Error('invalid');
  return result;
}

// Keep the two smoothstep ramps disjoint, even on very short clips.
const smooth = t => t * t * (3 - 2 * t);
export function endpointOpacity(index, frameCount, fadeFrames) {
  const n = Math.floor(Number(frameCount));
  const i = Math.round(Number(index));
  if (!Number.isFinite(n) || !Number.isFinite(i) || n < 1 || i < 0 || i >= n) return [0, 0];
  if (n === 1) return [1, 0];
  const requested = Math.floor(Number(fadeFrames));
  const fade = Math.min(Math.max(Number.isFinite(requested) ? requested : 1, 1), Math.floor(n / 2));
  const first = i < fade ? 1 - smooth(i / fade) : 0;
  const j = i - (n - 1 - fade);
  return [first, j > 0 ? smooth(j / fade) : 0];
}

function paintEndpoints([first, last], { fadeFrames, fitEndpoints }) {
  return (ctx, width, height, index, count) => {
    const [head, tail] = endpointOpacity(index, count, fadeFrames);
    if (!head && !tail) return;
    const photo = head ? first : last;
    const scale = (fitEndpoints ? Math.min : Math.max)(width / photo.width, height / photo.height);
    const w = photo.width * scale, h = photo.height * scale;
    ctx.save();
    // Fade the surrounding matte with the photo when preserving its full frame.
    ctx.globalAlpha = head || tail;
    if (fitEndpoints || head === 1 || tail === 1) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h);
    ctx.restore();
  };
}

export function assembleTimeline(mode, sources, options) {
  const { seconds, transition, effect, amount, aspect, audio, movement } = options;
  const locked = mode === 'frames' && options.lockEndpoints;
  const palette = mode === 'restyle' && options.transferLook;
  if (palette && !['original','look'].every(id => sources.some(s => s.id === id && s.kind === 'video'))) throw Error('invalid');
  const replaceAudio = mode === 'restyle' && !palette && audio && options.replaceAudio;
  const soundtrack = sources.find(source => source.id === 'soundtrack');
  if (replaceAudio && !soundtrack?.hasAudio) throw Error('noSoundtrack');
  if (locked && (!sources.some(source => source.id === 'middle' && source.kind === 'video' && source.frames >= 2) ||
    !['first','last'].every(id => sources.some(source => source.id === id && source.kind === 'image')))) throw Error('invalid');
  // The editor reads through the outgoing cut while blending the incoming
  // clip. Reserve a moving tail for both picture and sound instead of
  // dissolving over the last frozen frame after the source has ended.
  const overlap = mode === 'extend' && sources.length === 2 && transition !== 'cut' &&
      Number.isInteger(options.overlapFrames)
    ? Math.max(0, Math.min(options.overlapFrames, FPS, ...sources.map(s => Math.floor(s.frames / 2))))
    : 0;
  let timeline = { ...emptySequence(), aspect };
  const key = (frame, scale) => ({ frame, scale, x: .5, y: .5, rotation: 0, opacity: 1, easing: 'ease-in-out' });
  for (const source of sources) {
    if (mode === 'restyle' && (source === soundtrack || source.id === 'look')) continue;
    timeline = checked(addSequenceMedia(timeline, source));
    // Include both bitmaps in the export memory budget without creating extra clips.
    if (locked && source.id !== 'middle') continue;
    const image = source.kind === 'image';
    const len = image ? Math.max(1,Math.round(seconds * FPS)) : source.frames - (source === sources[0] ? overlap : 0);
    const moving = image && (mode === 'animate' || mode === 'sequence');
    const blend = transition !== 'cut' && timeline.video.length > 0;
    timeline = checked(addSequenceClip(timeline, 'video', source.id, {
      len, volume: audio && !replaceAudio ? 1 : 0,
      ...(blend ? { transitionType: transition, transition: overlap || Math.min(15, Math.floor(len / 2)) } : {}),
      ...(!palette && effect !== 'none' && !image ? { effect: { type: effect, intensity: amount / 100 } } : {}),
      ...(moving ? { keyframes: [key(0, movement === 'in' ? 1 : 1.22), key(len - 1, movement === 'in' ? 1.22 : 1)] } : {}),
    }));
  }
  if (mode==='extend' && sources.length===1) {
    const [source]=sources;
    const hold=options.continuation==='hold';
    if (!hold && options.continuation!=='loop') throw Error('invalid');
    const last=source.frames-1;
    timeline=checked(addSequenceClip(timeline,'video',source.id,hold
      ? {in:last,freezeFrame:last,len:seconds*FPS,volume:0}
      : {len:source.frames,volume:audio ? 1 : 0}));
  }
  if (!timeline.video.length || sequenceEnd(timeline) > 60 * FPS) throw Error('limit');
  if (replaceAudio) {
    timeline = checked(addSequenceMedia(timeline, soundtrack));
    timeline = checked(addSequenceClip(timeline, 'audio', soundtrack.id, {
      start: 0, len: Math.min(sequenceEnd(timeline), soundtrack.frames),
    }));
  }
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
  if (mode==='video' && Object.hasOwn(motionPass,options.tool)) {
    if (sources[0].frames > FPS*processingLimit(options.tool)) throw Error('toolLimit');
    return processSingleClip(slots[0].file, options, signal, progress);
  }
  const timeline = assembleTimeline(mode, sources, options);
  let finishFrame = mode==='video' && (options.picture || options.repair)
    ? (await import('./filmPass.mjs')).filmPass(options) : null;
  const { exportTimeline } = await import('./editorExport.mjs');
  const endpoints = [];
  let swatches;
  try {
    if (mode === 'frames' && options.lockEndpoints) {
      for (const id of ['first', 'last']) {
        signal.throwIfAborted();
        endpoints.push(await createImageBitmap(blobs.get(id)));
      }
      finishFrame = paintEndpoints(endpoints, options);
    }
    if (mode === 'restyle' && options.transferLook) {
      const { sampleLook } = await import('./motionPlayback.mjs');
      const { createLookPass } = await import('./filmPicture.mjs');
      const grade = createLookPass(await sampleLook(blobs.get('look'), signal), options.lookStrength);
      finishFrame = grade.paint;
      swatches = grade.swatches;
    }
    signal.throwIfAborted();
    const blob = await exportTimeline(timeline, blobs, {
      signal, finishFrame, height: options.height, quality: options.height >= 2160 ? 'maximum' : 'standard',
      onProgress: ({ done, total }) => progress(Math.floor(100 * done / total)),
    });
    signal.throwIfAborted();
    const audio = [...timeline.video, ...timeline.audio].some(clip => clip.volume > 0 && timeline.media[clip.mediaId].hasAudio);
    return { blob, ...timelineSize(timeline,options.height), frameRate:FPS, seconds: sequenceEnd(timeline) / FPS, audio, swatches };
  } finally {
    for (const bitmap of endpoints) bitmap.close();
  }
}
