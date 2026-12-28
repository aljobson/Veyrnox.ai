import { motionMedia } from './motionMedia.mjs';

import { amplitudeBars, presenterTime } from './motionVoice.mjs';

const localSources = new WeakMap();
const filmSteps = new WeakMap();
export const sceneSource = video => localSources.get(video);

// A single template reel spans the full timeline. Imported clips have their
// own clock, so inserting or moving a scene cannot shift another clip's in point.
function ready(video, event, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 20000);
    function clear() {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
      signal?.removeEventListener('abort', fail);
    }
    function done() { clear(); resolve(); }
    function fail() { clear(); reject(new Error('media')); }
    video.addEventListener(event, done);
    video.addEventListener('error', fail);
    signal?.addEventListener('abort', fail);
    if (signal?.aborted) fail();
  });
}

// The catalogue is the sole source of remote paths. Imported files never
// participate in a path lookup, including when reopening a presenter clip.
export async function templateVideo(id, signal, steps) {
  const preview = motionMedia(id);
  if (!preview) throw Error('media');
  const video = createPlayer();
  if (steps?.length) filmSteps.set(video, steps);
  video.src = preview + '.mp4';
  return loadPlayer(video, signal);
}

export async function localVideo(file, signal) {
  if (!(file instanceof Blob) || !file.size) throw Error('media');
  signal?.throwIfAborted();
  // Use the supported container header, not the supplied filename or MIME label.
  const header = new DataView(await file.slice(0,12).arrayBuffer());
  signal?.throwIfAborted();
  if (header.byteLength < 12) throw Error('media');
  const webm = header.getUint32(0) === 0x1a45dfa3;
  const atom = header.getUint32(4);
  // ISO BMFF / QuickTime may start with ftyp, moov, mdat, wide or free.
  if (!webm && ![0x66747970,0x6d6f6f76,0x6d646174,0x77696465,0x66726565].includes(atom)) throw Error('media');
  const type = webm ? 'video/webm' : file.type === 'video/quicktime' ? 'video/quicktime' : 'video/mp4';
  const video = createPlayer();
  const objectUrl = URL.createObjectURL(file.slice(0,file.size,type));
  video.src = objectUrl;
  localSources.set(video,file);
  return loadPlayer(video, signal, objectUrl);
}

function createPlayer() {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  return video;
}

async function loadPlayer(video, signal, objectUrl) {
  video.close = () => {
    localSources.delete(video);
    video.pause();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    video.removeAttribute('src');
    video.load();
  };
  try {
    await ready(video, 'loadeddata', signal);
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) throw Error('duration');
    return video;
  } catch (error) {
    video.close();
    throw error;
  }
}

export function pauseMotion(images, reel) {
  reel?.pause();
  images.voice?.video?.pause();
  images.forEach(image => image?.pause?.());
}

// An editor can omit the opening or middle shot. Each retained shot still
// starts at its original in-point in the reviewed reel.
export function filmTime(project, index, steps, time) {
  const original = steps?.indexOf(project.scenes[index].step) ?? -1;
  if (original < 0) return time;
  return Math.max(0, time + (original - index) * project.seconds);
}

export function motionFrame(project, images, reel, time, play, onError) {
  const index = Math.min(project.scenes.length - 1, Math.floor(time / project.seconds));
  const image = images[index] || reel;
  images.forEach(item => { if (item !== image) item?.pause?.(); });
  if (image !== reel) reel?.pause();
  if (image?.videoWidth) {
    const steps = image === reel && filmSteps.get(reel);
    const span = image === reel ? project.seconds * (steps?.length || project.scenes.length) : project.seconds;
    const at = steps ? filmTime(project, index, steps, time) : time;
    const rate = image === reel ? Math.max(0.25, Math.min(4, image.duration / span)) : 1;
    const target = Math.min(image.duration - 0.001, ((at % span) * rate) % image.duration);
    if (!play) image.pause();
    if (Math.abs(image.currentTime - target) > (play && !image.paused ? 0.22 : 0.01)) image.currentTime = target;
    if (play && image.paused) {
      image.playbackRate = rate;
      image.play().catch(error => { if (error.name !== 'AbortError') onError(error); });
    }
  }
  const pictures = images.slice();
  pictures[index] = image;
  const voice = images.voice;
  if(voice?.visual) pictures.wave={style:voice.visual,bars:amplitudeBars(voice,time)};
  const target = presenterTime(voice, time);
  const video = voice?.video;
  if (video && target !== null && target < video.duration && voice.layout !== 'off') {
    if (!play) video.pause();
    if (Math.abs(video.currentTime - target) > (play && !video.paused ? 0.09 : 0.01)) video.currentTime = target;
    if (play && video.paused) video.play().catch(error => { if (error.name !== 'AbortError') onError(error); });
    pictures.voice = voice;
  } else video?.pause();
  return pictures;
}

export async function seekMotion(project, images, reel, time, signal) {
  const pictures = motionFrame(project, images, reel, time, false);
  const image = pictures[Math.floor(time / project.seconds)];
  await Promise.all([image, pictures.voice?.video].filter(video => video?.seeking).map(video => ready(video, 'seeked', signal)));
  return pictures;
}

// Sample in sequence so each JPEG belongs to its own completed seek.
// Only these stills are handed to Create. The local clip stays on this device.
async function seekFrame(video, time, signal) {
  signal.throwIfAborted();
  if (time !== video.currentTime) {
    const seek = ready(video, 'seeked', signal);
    video.currentTime = time;
    await seek;
  }
}

// Sample the middle of each fifth to avoid opening and closing fades.
// The strip captures colour frequencies only, so any source aspect is fine.
export async function sampleLook(file, signal) {
  const video = await localVideo(file, signal);
  const canvas = document.createElement('canvas');
  try {
    canvas.width = 160;
    canvas.height = 90 * 5;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 5; i++) {
      await seekFrame(video, video.duration * (i + 0.5) / 5, signal);
      ctx.drawImage(video, 0, i * 90, 160, 90);
    }
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } finally {
    video.close();
    canvas.width = canvas.height = 0;
  }
}

export async function sampleClip(file, positions, signal, tailSeconds, minSide = 0) {
  const { frames } = await sampleClipWithDuration(file, positions, signal, tailSeconds, minSide);
  return frames;
}

export async function sampleClipWithDuration(file, positions, signal, tailSeconds, minSide = 0) {
  const video = await localVideo(file, signal);
  const canvas = document.createElement('canvas');
  try {
    const short = Math.min(video.videoWidth, video.videoHeight);
    const long = Math.max(video.videoWidth, video.videoHeight);
    if (!short || minSide * long > short * 2048) throw Error('dimensions');
    const scale = Math.min(Math.max(1, minSide / short), 2048 / long);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    const frames = [];
    const start = tailSeconds ? Math.max(0, video.duration - tailSeconds) : 0;
    for (const fraction of positions) {
      const time = Math.min(start + (video.duration - start) * fraction, Math.max(0, video.duration - 0.001));
      await seekFrame(video, time, signal);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
      if (!blob) throw Error('frame');
      frames.push(new File([blob], 'Veyrnox.ai-frame-' + (frames.length + 1) + '.jpg', { type: blob.type }));
    }
    return { frames, seconds: video.duration };
  } finally {
    video.close();
    canvas.width = canvas.height = 0;
  }
}
