// Library description of a Music track from the `about` facts music_library_songs returns (0665).
// The style is the person's own words, shown as written; the facts line is translated here.

const KEY_SCALE = /^([A-G]#?) (Major|Minor)$/;

export function formatTrackLength(seconds) {
  const total = Math.round(Number(seconds));
  if (!Number.isFinite(total) || total <= 0) return null;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function trackAbout(about, t) {
  if (!about || typeof about !== 'object') return { style: null, facts: [] };
  const style = typeof about.style === 'string' && about.style.trim() ? about.style.trim() : null;
  const facts = [];
  if (about.operation === 'studio_mixdown') facts.push(t('app.music.suno.about.beatMix'));
  if (about.instrumental === true) facts.push(t('app.music.suno.instrumental'));
  if (about.instrumental === false) facts.push(t('app.music.suno.about.vocals'));
  if (Number.isInteger(about.bpm) && about.bpm > 0) facts.push(t('app.music.suno.about.bpm', { bpm: about.bpm }));
  const key = typeof about.key_scale === 'string' ? KEY_SCALE.exec(about.key_scale) : null;
  if (key) facts.push(t(key[2] === 'Major' ? 'app.music.suno.about.keyMajor' : 'app.music.suno.about.keyMinor', { note: key[1] }));
  const length = formatTrackLength(about.duration_seconds);
  if (length) facts.push(length);
  return { style, facts };
}
