import { motionMedia } from './motionMedia.mjs';

import { presenterTime } from './motionVoice.mjs';

const localSources = new WeakMap();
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

export async function motionVideo(source, signal) {
  // Imported clips are blobs. A template ID must resolve through the published media catalogue.
  const local = source instanceof Blob;
  const preview = local ? null : motionMedia(source);
  if (!local && !preview) throw new Error('media');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const objectUrl = local ? URL.createObjectURL(source) : null;
  video.src = objectUrl ?? preview + '.mp4';
  if (local) localSources.set(video, source);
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

export function motionFrame(project, images, reel, time, play, onError) {
  const index = Math.min(project.scenes.length - 1, Math.floor(time / project.seconds));
  const image = images[index] || reel;
  images.forEach(item => { if (item !== image) item?.pause?.(); });
  if (image !== reel) reel?.pause();
  if (image?.videoWidth) {
    const span = image === reel ? project.seconds * project.scenes.length : project.seconds;
    const rate = image === reel ? Math.max(0.25, Math.min(4, image.duration / span)) : 1;
    const target = Math.min(image.duration - 0.001, ((time % span) * rate) % image.duration);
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
