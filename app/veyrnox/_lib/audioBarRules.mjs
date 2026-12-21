// Pure rules for the shared audio bar (AudioBar.jsx), unit-tested without a DOM.

/** "3:07" for a number of seconds; "0:00" for anything that is not a usable time. */
export function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** Elapsed time, followed by the total length once the length is known: "0:37 / 4:56". */
export function elapsedClock(time, duration) {
  const elapsed = formatClock(Number(time) || 0);
  return Number.isFinite(duration) && duration > 0 ? `${elapsed} / ${formatClock(duration)}` : elapsed;
}

/** The time left as "-4:19", or no text until the length is known. */
export function remainingClock(time, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return '';
  const left = Math.max(0, duration - (Number(time) || 0));
  return `-${formatClock(left)}`;
}

/** How much of the progress line is filled, 0 to 100. */
export function seekFill(time, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(100, Math.max(0, ((Number(time) || 0) / duration) * 100));
}

/** A class list without fixed heights: the bar sets its own height, and a leftover `h-10` would clip it. */
export function stripHeightClasses(className) {
  return String(className || '').split(/\s+/).filter((name) => name && !/^h-\d/.test(name)).join(' ');
}

// Small element actions, kept out of the component so it never mutates what it was handed.
export function seekTo(audio, seconds) { if (audio && Number.isFinite(seconds)) audio.currentTime = seconds; }
export function toggleMute(audio) { if (audio) audio.muted = !audio.muted; }
export function toggleLoop(audio) { if (audio) { audio.loop = !audio.loop; audio.dispatchEvent(new Event('volumechange')); } }
/** How far the Rewind and Forward buttons move the playhead. */
export const SKIP_SECONDS = 10;
/** Move the playhead by `delta` seconds, never before 0:00 and never past the end once the length is known. */
export function skipBy(audio, delta) {
  if (!audio || !Number.isFinite(delta)) return;
  const now = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  const end = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
  audio.currentTime = Math.min(end, Math.max(0, now + delta));
}
export function togglePlay(audio) {
  if (!audio) return;
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

// Labels, icon paths and the progress-line classes for AudioBar.jsx.
export const DEFAULT_LABELS = {
  play: 'Play', pause: 'Pause', rewind: 'Rewind 10 seconds', forward: 'Forward 10 seconds', previous: 'Previous track', next: 'Next track', seek: 'Seek', volume: 'Volume',
  mute: 'Mute', unmute: 'Unmute', repeat: 'Repeat', close: 'Close',
};

export const ICON = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  previous: 'M11,18V6l-8.5,6,8.5,6zm.5-6,8.5,6V6l-8.5,6z',
  next: 'M4,18l8.5-6L4,6v12zm9-12v12l8.5-6L13,6z',
  // Circular arrows with "10" drawn inside by AudioBar.jsx: back (anticlockwise) and ahead (clockwise).
  rewind: 'M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z',
  forward: 'M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z',
  repeat: 'M7,7h10v3l4-4-4-4v3H5v6h2V7zm10,10H7v-3l-4,4,4,4v-3h12v-6h-2v4z',
  volume: 'M3,9v6h4l5,5V4L7,9H3zm13.5,3A4.5,4.5,0,0,0,14,7.97v8.05c1.48-.73,2.5-2.25,2.5-4.02z',
  muted: 'M16.5,12A4.5,4.5,0,0,0,14,7.97v2.21l2.45,2.45c.03-.2.05-.41.05-.63zm2.5,0c0,.94-.2,1.82-.54,2.64l1.51,1.51A8.8,8.8,0,0,0,21,12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86,5,3.54,5,6.71zM4.27,3,3,4.27,7.73,9H3v6h4l5,5v-6.73l4.25,4.25c-.67.52-1.42.93-2.25,1.18v2.06a8.99,8.99,0,0,0,3.69-1.81L19.73,21,21,19.73l-9-9L4.27,3zM12,4,9.91,6.09,12,8.18V4z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  note: 'M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z',
};

/** A stroked "10" that sits inside the Rewind and Forward arrows (a "1" and an oval "0"), drawn so no text reaches the page. */
export const TEN_GLYPH = 'M9.6 11.2l1.2-.9v5.4M14 10.3a1.6 2.7 0 0 1 0 5.4a1.6 2.7 0 0 1 0-5.4z';

export const SEEK_CLASS = 'group h-4 w-full min-w-0 cursor-pointer appearance-none bg-transparent outline-none disabled:cursor-default '
  + 'focus-visible:ring-2 focus-visible:ring-vx-accent rounded-full '
  + '[&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[image:var(--seek)] '
  + '[&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[image:var(--seek)] '
  + '[&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none '
  + '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-vx-fg [&::-webkit-slider-thumb]:scale-0 '
  + 'hover:[&::-webkit-slider-thumb]:scale-100 focus-visible:[&::-webkit-slider-thumb]:scale-100 '
  + '[&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-vx-fg';

