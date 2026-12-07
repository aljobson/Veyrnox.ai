// Real audio previews for Discover starts, written by scripts/music-preview-clips.mjs. Each clip is a short
// excerpt of one Suno take of that start's recipe, stored under public/music-discover/previews/. A start with
// no clip falls back to the in-browser sketch in app/veyrnox/_lib/music/samplePreview.js.
export const MUSIC_PREVIEW_CLIPS = Object.freeze({});

const ID = /^[a-z0-9-]{1,80}$/;

/** @returns {{ src: string, seconds: number, peaks: number[] } | null} */
export function musicPreviewClipFor(id) {
  if (typeof id !== 'string' || !ID.test(id)) return null;
  return Object.hasOwn(MUSIC_PREVIEW_CLIPS, id) ? MUSIC_PREVIEW_CLIPS[id] : null;
}
