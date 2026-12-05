'use client';
// Reads small grayscale thumbnails from a clip in this browser: nothing is uploaded and no credit is spent.

export const PICTURE_THUMB_W = 48;
export const PICTURE_THUMB_H = 27;
const MAX_FRAMES = 240;
const SEEK_TIMEOUT_MS = 8000;
const METADATA_TIMEOUT_MS = 15000;

export const pictureStep = (seconds) => Math.max(0.25, Math.ceil((seconds / MAX_FRAMES) * 100) / 100);

const seek = (video, time) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { cleanup(); reject(new Error('seek_timeout')); }, SEEK_TIMEOUT_MS);
  const done = () => { cleanup(); resolve(); };
  const fail = () => { cleanup(); reject(new Error('seek_failed')); };
  const cleanup = () => { clearTimeout(timer); video.removeEventListener('seeked', done); video.removeEventListener('error', fail); };
  video.addEventListener('seeked', done, { once: true });
  video.addEventListener('error', fail, { once: true });
  video.currentTime = time;
});

// A tab that is not in front decodes blank or stale frames, which would read as "nothing wrong". Wait until the tab is
// visible again instead of sampling it, and tell the caller so it can say the check is paused.
const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
const whenVisible = (signal, onPaused) => new Promise((resolve, reject) => {
  if (!isHidden()) { resolve(); return; }
  const cleanup = () => { document.removeEventListener('visibilitychange', check); signal?.removeEventListener('abort', stop); };
  const check = () => { if (isHidden()) return; cleanup(); onPaused(false); resolve(); };
  const stop = () => { cleanup(); onPaused(false); const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
  if (signal?.aborted) { stop(); return; }
  onPaused(true);
  document.addEventListener('visibilitychange', check);
  signal?.addEventListener('abort', stop, { once: true });
});

// True if the tab was hidden at any moment while a frame was read, even if it is visible again by the end.
const watchHidden = () => {
  const watch = { hidden: isHidden() };
  const check = () => { if (isHidden()) watch.hidden = true; };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', check);
  watch.stop = () => { if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', check); };
  return watch;
};

// Waits for the clip's length. A file that never answers must not hold the check busy, and Stop must end the wait.
const metadata = (video, signal) => new Promise((resolve, reject) => {
  const cleanup = () => { clearTimeout(timer); video.removeEventListener('loadedmetadata', done); video.removeEventListener('error', fail); signal?.removeEventListener('abort', stop); };
  const timer = setTimeout(() => { cleanup(); reject(new Error('unreadable')); }, METADATA_TIMEOUT_MS);
  const done = () => { cleanup(); resolve(); };
  const fail = () => { cleanup(); reject(new Error('unreadable')); };
  const stop = () => { cleanup(); const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
  if (signal?.aborted) { stop(); return; }
  video.addEventListener('loadedmetadata', done, { once: true });
  video.addEventListener('error', fail, { once: true });
  signal?.addEventListener('abort', stop, { once: true });
});

/**
 * @returns {Promise<{frames:{t:number,luma:Uint8Array,width:number,height:number}[], step:number, analysis:*}>}
 * Rejects with Error('unreadable') when the browser will not hand the picture over (for example a cross-origin file
 * without permission), or with an AbortError when `signal` aborts.
 */
export async function samplePicture({ url, start, end, signal, onProgress = () => {}, onPaused = () => {}, analyse = null }) {
  const step = pictureStep(end - start);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_THUMB_W;
  canvas.height = PICTURE_THUMB_H;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const aborted = () => { const e = new Error('aborted'); e.name = 'AbortError'; return e; };
  try {
    video.src = url;
    await metadata(video, signal);
    // One grayscale thumbnail at time t. Redone if the tab was in the background at any moment while it was being read.
    const readFrame = async (t) => {
      let tainted;
      do {
        if (signal?.aborted) throw aborted();
        await whenVisible(signal, onPaused);
        const watch = watchHidden();
        try {
          await seek(video, Math.min(t, Math.max(0, (video.duration || end) - 0.05)));
          context.drawImage(video, 0, 0, PICTURE_THUMB_W, PICTURE_THUMB_H);
        } finally { watch.stop(); }
        tainted = watch.hidden || isHidden();
      } while (tainted);
      if (signal?.aborted) throw aborted();
      let data;
      try { data = context.getImageData(0, 0, PICTURE_THUMB_W, PICTURE_THUMB_H).data; } catch { throw new Error('unreadable'); }
      const luma = new Uint8Array(PICTURE_THUMB_W * PICTURE_THUMB_H);
      for (let p = 0; p < luma.length; p += 1) luma[p] = Math.round(0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2]);
      return { t, luma, width: PICTURE_THUMB_W, height: PICTURE_THUMB_H };
    };
    const frames = [];
    const total = Math.max(1, Math.floor((end - start) / step));
    for (let i = 0; i < total; i += 1) {
      if (signal?.aborted) throw aborted();
      frames.push(await readFrame(start + i * step));
      onProgress((i + 1) / total);
    }
    // The caller may read a few more frames while the clip is still open, for example to place edges more exactly.
    const analysis = analyse ? await analyse({ frames, step, readFrame }) : null;
    return { frames, step, analysis };
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('unreadable');
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
