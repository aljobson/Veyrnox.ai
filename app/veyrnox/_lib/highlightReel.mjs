import { clipLengths } from './motionFormats.mjs';
import { srtCueBlock } from './subtitleTranscript.js';

const fps = 30;
const maxClips = 6;
const maxSeconds = 180;
const round = n => Math.round(n * 1000) / 1000;

// Use the same frame boundaries for the video, audio and separate subtitle file.
export function planReel(duration, trims, cues = []) {
  if (!Number.isFinite(duration) || duration < 1 || duration > 7200 ||
      !Array.isArray(trims) || !trims.length || trims.length > maxClips) throw Error('range');
  const seen = new Set();
  const captions = [];
  let cursor = 0;
  const clips = trims.map(({from, to}) => {
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > round(duration) ||
        to - from > Math.max(...clipLengths) + .001) throw Error('range');
    const first = Math.round(from * fps);
    const end = Math.round(to * fps);
    const len = end - first;
    const key = first + '-' + end;
    if (len <= 0 || seen.has(key) || cursor + len > maxSeconds * fps) throw Error('range');
    seen.add(key);
    for (const cue of cues) {
      const shift = (cursor - first) / fps;
      const start = round(Math.max(cursor / fps, cue.start + shift));
      const stop = round(Math.min((cursor + len) / fps, cue.end + shift));
      if (stop > start) captions.push({text:cue.text, start, end:stop});
    }
    const clip = {in:first, start:cursor, len};
    cursor += len;
    return clip;
  });
  return {clips, captions, seconds:cursor / fps};
}

// Repeating part of a recording can produce more cues than the import limit.
export function reelSrt({captions}) {
  return captions.map(srtCueBlock).join('\n\n') + '\n';
}

export function canAppendMoment(duration, trims, trim) {
  try { planReel(duration, [...trims, trim]); return true; }
  catch { return false; }
}

export async function exportReel({file, duration}, trims, portrait, signal, progress) {
  signal.throwIfAborted();
  const {clips} = planReel(duration, trims);
  if (clips.length < 2 || file.size > 2 * 1024 ** 3) throw Error('range');
  const [{Input, BlobSource, ALL_FORMATS}, {emptySequence, addSequenceMedia, addSequenceClip}, {exportTimeline}] =
    await Promise.all([import('mediabunny'), import('./editorSequence.mjs'), import('./editorExport.mjs')]);
  signal.throwIfAborted();
  const input = new Input({source:new BlobSource(file), formats:ALL_FORMATS});
  let timeline;
  try {
    const video = await input.getVideoTracks();
    const audio = await input.getAudioTracks();
    if (video.length !== 1 || audio.length > 1 || (audio.length && !await audio[0].canDecode())) throw Error('tracks');
    const offset = Math.round(Math.max(0, await input.getFirstTimestamp()) * fps);
    timeline = addSequenceMedia({...emptySequence(), aspect:portrait ? '9:16' : '16:9'}, {
      id:'event', name:file.name, kind:'video', frames:offset + Math.max(Math.round(duration * fps), ...clips.map(clip => clip.in + clip.len)),
      width:video[0].displayWidth, height:video[0].displayHeight, hasAudio:audio.length === 1,
    });
    for (const clip of clips) {
      if (timeline.error) throw Error('media');
      timeline = addSequenceClip(timeline, 'video', 'event', {...clip, in:offset + clip.in});
    }
    if (timeline.error) throw Error('range');
  } finally {
    input.dispose();
  }
  signal.throwIfAborted();
  return exportTimeline(timeline, new Map([['event',file]]), {
    signal, height:portrait ? 1440 : 720, fitMode:'contain', onProgress:({done,total}) => progress(done / total),
  });
}
