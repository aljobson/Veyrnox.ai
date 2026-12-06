export const EMPTY_MUSIC_DIRECTION = Object.freeze({ voice: '', genre: '', mood: '', tempo: '', structure: '' });

export const MUSIC_DIRECTION_OPTIONS = {
  voice: ['Female vocal', 'Male vocal', 'Duet', 'Choir', 'Spoken word', 'Instrumental'],
  genre: ['Pop', 'Rock', 'Hip-hop', 'R&B', 'Electronic', 'Cinematic', 'Folk', 'Jazz', 'Classical'],
  mood: ['Uplifting', 'Melancholic', 'Romantic', 'Dark', 'Dreamy', 'Energetic', 'Calm', 'Triumphant'],
  tempo: ['72 BPM · Slow', '84 BPM · Steady', '108 BPM · Driving', '128 BPM · Fast'],
  structure: ['Verse · chorus', 'Verse · pre-chorus · chorus', 'Intro · verse · chorus · bridge · outro', 'Loop / ambient progression'],
};

export const MUSIC_DIRECTION_LABELS = { voice: 'Voice', genre: 'Genre', mood: 'Mood', tempo: 'Tempo', structure: 'Song structure' };
export const MUSIC_DIRECTION_CHIPS = ['voice', 'genre', 'mood', 'tempo', 'structure'];

export function musicAdvancedDirectionText(value) {
  return Object.entries(MUSIC_DIRECTION_LABELS)
    .map(([key, label]) => value?.[key] ? `${label}: ${value[key]}` : '')
    .filter(Boolean)
    .join('; ');
}

function boundedJoin(base, suffix, max, separator) {
  const clean = (base || '').trim();
  if (!Number.isFinite(max)) return [clean, suffix].filter(Boolean).join(separator);
  if (!suffix) return Array.from(clean).slice(0, max).join('');
  const suffixText = Array.from(suffix);
  if (suffixText.length >= max) return suffixText.slice(0, max).join('');
  const remaining = Math.max(0, max - suffixText.length - separator.length);
  return [Array.from(clean).slice(0, remaining).join('').trimEnd(), suffix].filter(Boolean).join(separator);
}

export function buildMusicDirection(base, value, max = Infinity) {
  const advanced = musicAdvancedDirectionText(value);
  return boundedJoin(base, advanced, max, '\n\n');
}

export function canMergeMusicStyleDirection(base, value, max = Infinity) {
  if (!Number.isFinite(max)) return true;
  const clean = (base || '').replace(/\n?\[Smart direction: [^\]]*\]\s*$/u, '').trimEnd();
  const advanced = musicAdvancedDirectionText(value);
  if (!advanced) return true;
  return Array.from(`${clean}${clean ? '\n' : ''}[Smart direction: ${advanced}]`).length <= max;
}

export function mergeMusicStyleDirection(base, value, max = Infinity) {
  const clean = (base || '').replace(/\n?\[Smart direction: [^\]]*\]\s*$/u, '').trimEnd();
  const advanced = musicAdvancedDirectionText(value);
  if (!advanced) return clean;
  if (!canMergeMusicStyleDirection(base, value, max)) return base || '';
  return `${clean}${clean ? '\n' : ''}[Smart direction: ${advanced}]`;
}


const DIRECTION_SUFFIX = /\n?\[Smart direction: ([^\]]*)\]\s*$/u;

/** The saved style holds the user's words plus a "[Smart direction: …]" suffix the chips own; split them for display. */
export function splitMusicStyleDirection(styles) {
  const value = String(styles || '');
  const match = value.match(DIRECTION_SUFFIX);
  const direction = { ...EMPTY_MUSIC_DIRECTION };
  if (!match) return { text: value, direction };
  for (const part of match[1].split(';')) {
    const at = part.indexOf(':');
    const label = part.slice(0, at).trim();
    const choice = part.slice(at + 1).trim();
    const key = Object.keys(MUSIC_DIRECTION_LABELS).find((item) => MUSIC_DIRECTION_LABELS[item] === label);
    if (key && MUSIC_DIRECTION_OPTIONS[key].includes(choice)) direction[key] = choice;
  }
  return { text: value.slice(0, match.index), direction };
}

/** Replace only the user's words, keeping the saved Smart direction; the words give way when the cap is reached. */
export function replaceMusicStyleText(styles, text, max = Infinity) {
  const { direction } = splitMusicStyleDirection(styles);
  const advanced = musicAdvancedDirectionText(direction);
  if (!advanced) return Number.isFinite(max) ? Array.from(text).slice(0, max).join('') : text;
  const suffix = `[Smart direction: ${advanced}]`;
  const room = Number.isFinite(max) ? Math.max(0, max - Array.from(suffix).length - 1) : Infinity;
  const words = Array.from(text).slice(0, room).join('');
  return `${words}${words ? '\n' : ''}${suffix}`;
}
