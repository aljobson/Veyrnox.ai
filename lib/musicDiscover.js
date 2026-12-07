import { MUSIC_DISCOVER_RECIPES } from './musicDiscoverRecipes.js';

export const MUSIC_SAMPLE_DIRECTION_MAX = 200;

const SECTIONS = ['For you', 'Fresh signal', 'Slow burn', 'Fast lane', 'Cinematic worlds'];
const KEYS = ['C minor', 'F minor', 'D major', 'E minor', 'A minor', 'C-sharp minor', 'E-flat major', 'F-sharp minor', 'D minor', 'G minor'];
const ROOTS = [130.81, 174.61, 146.83, 164.81, 110, 138.59, 155.56, 185, 146.83, 196];
const WAVES = ['triangle', 'sawtooth', 'sine', 'square'];
const BASS_PATTERNS = [
  [0, 0, 3, 7, 0, 10, 7, 3],
  [0, 7, 10, 7, 3, 7, 0, 10],
  [0, 7, 11, 7, 4, 11, 7, 2],
  [0, 0, 7, 3, 0, 10, 7, 12],
  [0, 7, 3, 10, 0, 12, 10, 7],
];

const GENRES = [
  {
    mood: 'Hip-hop', section: SECTIONS[0], accent: '#22d3ee',
    titles: ['Neon Rain', 'Pocket Theory', 'Eastbound Static', 'Low Key Cinema', 'Corner Light'],
  },
  {
    mood: 'Rock', section: SECTIONS[0], accent: '#fb7185',
    titles: ['Velvet Circuit', 'Iron Harbour', 'Midnight Amp', 'Open Road Echo', 'Signal Fire'],
  },
  {
    mood: 'Jazz', section: SECTIONS[0], accent: '#fbbf24',
    titles: ['Glass Horizon', 'Blue Room Steps', 'After Five', 'Copper Keys', 'Side Street Swing'],
  },
  {
    mood: 'Electronic', section: SECTIONS[0], accent: '#38bdf8',
    titles: ['After Hours', 'Chrome Current', 'Soft Machine', 'Pulse Window', 'Digital Coast'],
  },
  {
    mood: 'Funk', section: SECTIONS[1], accent: '#f97316',
    titles: ['Concrete Bloom', 'Pocket Mirror', 'Gold Wire', 'Sidewalk Elastic', 'Velour Steps'],
  },
  {
    mood: 'Ambient', section: SECTIONS[1], accent: '#67e8f9',
    titles: ['Cloud Archive', 'Quiet Latitude', 'Silver Air', 'Weightless Room', 'Drift Signal'],
  },
  {
    mood: 'Classical', section: SECTIONS[1], accent: '#c4b5fd',
    titles: ['Paper Sonata', 'North Hall', 'Small Orchestra', 'Ivory Current', 'String Lantern'],
  },
  {
    mood: 'Acoustic', section: SECTIONS[1], accent: '#f59e0b',
    titles: ['Sunday Tape', 'Woodsmoke Morning', 'Porch Light', 'Open Window Folk', 'Maple Thread'],
  },
  {
    mood: 'Soul', section: SECTIONS[2], accent: '#a78bfa',
    titles: ['Blue Velvet', 'Slow Gold', 'Velvet Morning', 'Tender Static', 'Deep Colour'],
  },
  {
    mood: 'Indie', section: SECTIONS[2], accent: '#f9a8d4',
    titles: ['Paper Satellites', 'Small Town Frequency', 'Window Seat', 'Polaroid Weather', 'Bright Sidewalk'],
  },
  {
    mood: 'Blues', section: SECTIONS[2], accent: '#60a5fa',
    titles: ['Midnight Freight', 'Blue Line Home', 'Dusty Valve', 'Riverbend Walk', 'Late Train'],
  },
  {
    mood: 'Reggae', section: SECTIONS[2], accent: '#4ade80',
    titles: ['Island Relay', 'Green Horizon', 'Dub Postcard', 'Sunline Echo', 'Easy Current'],
  },
  {
    mood: 'R&B', section: SECTIONS[3], accent: '#818cf8',
    titles: ['Moonlit Reply', 'Soft Focus', 'Velvet Call', 'Blue Hour Text', 'Slow Motion Glass'],
  },
  {
    mood: 'Afro House', section: SECTIONS[3], accent: '#34d399',
    titles: ['Palm Circuit', 'Copper Sun', 'Open Air Signal', 'Coastal Drum', 'Night Market'],
  },
  {
    mood: 'Drum & Bass', section: SECTIONS[3], accent: '#0ea5e9',
    titles: ['Skyline Runner', 'Blue Velocity', 'Rapid Glass', 'Night Platform', 'Liquid Avenue'],
  },
  {
    mood: 'Trap', section: SECTIONS[3], accent: '#e11d48',
    titles: ['Redline Bloom', 'Black Ice Bell', 'Low Ceiling', 'Chrome Shadow', 'Southbound Signal'],
  },
  {
    mood: 'Lo-fi', section: SECTIONS[4], accent: '#d97706',
    titles: ['Cassette Weather', 'Study Window', 'Dust Loop', 'Rainy Desk', 'Soft Pencil'],
  },
  {
    mood: 'Cinematic', section: SECTIONS[4], accent: '#fbbf24',
    titles: ['Golden Static', 'Distant Province', 'Last Light Frame', 'Wide Desert', 'Signal at Dawn'],
  },
  {
    mood: 'House', section: SECTIONS[4], accent: '#2dd4bf',
    titles: ['Mirror Floor', 'Night Key', 'Warehouse Air', 'Soft Strobe', 'Morning Club'],
  },
  {
    mood: 'Latin', section: SECTIONS[4], accent: '#fb923c',
    titles: ['Amber Plaza', 'Coastal Steps', 'Rooftop Marimba', 'Warm Street', 'Sunset Motion'],
  },
];

function slug(value) {
  return value.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function buildBeat(genre, genreIndex, title, titleIndex) {
  const { bpm, style } = MUSIC_DISCOVER_RECIPES[title];
  const variant = genreIndex * 5 + titleIndex;
  const musicalKey = KEYS[variant % KEYS.length];
  return Object.freeze({
    id: slug(title), title, creator: 'Veyrnox.ai Sessions', section: genre.section, mood: genre.mood,
    bpm, musicalKey, duration: '0:12', artwork: `/music-discover/samples/${slug(title)}.svg`,
    accent: genre.accent, root: ROOTS[variant % ROOTS.length], wave: WAVES[variant % WAVES.length],
    bass: BASS_PATTERNS[variant % BASS_PATTERNS.length], lead: BASS_PATTERNS[(variant + 2) % BASS_PATTERNS.length],
    recipe: `${style}. Instrumental, ${bpm} BPM, ${musicalKey}`,
  });
}

export const MUSIC_DISCOVER_BEATS = Object.freeze(GENRES.flatMap((genre, genreIndex) => (
  genre.titles.map((title, titleIndex) => buildBeat(genre, genreIndex, title, titleIndex))
)));

// Discover lists seven of the 100 audio starts (owner decision, 2026-11-14: at most 100 audio templates). The 87
// licensed tracks and six active Sound Effects starts stay. Every sample keeps resolving by id, so saved mixes and
// ?sample= links still open.
export const MUSIC_DISCOVER_LISTED_COUNT = 7;
export const MUSIC_DISCOVER_LISTED_BEATS = Object.freeze(
  MUSIC_DISCOVER_BEATS.filter((beat) => beat.section === SECTIONS[0]).slice(0, MUSIC_DISCOVER_LISTED_COUNT),
);
export const MUSIC_DISCOVER_MOODS = Object.freeze(['All', ...new Set(MUSIC_DISCOVER_LISTED_BEATS.map((beat) => beat.mood))]);
export const MUSIC_DISCOVER_SECTIONS = Object.freeze(SECTIONS);

export function getMusicDiscoverSeed(id) {
  if (typeof id !== 'string') return null;
  return MUSIC_DISCOVER_BEATS.find((beat) => beat.id === id) || null;
}

function clamp(value, minimum, maximum, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, number));
}

export function normalizeMusicSampleMix(input) {
  return Object.freeze({
    tempo: clamp(input?.tempo, 0.75, 1.25, 1),
    drums: Math.round(clamp(input?.drums, 0, 100, 100)),
    bass: Math.round(clamp(input?.bass, 0, 100, 100)),
    melody: Math.round(clamp(input?.melody, 0, 100, 100)),
  });
}

export function isDefaultMusicSampleMix(input) {
  const mix = normalizeMusicSampleMix(input);
  return mix.tempo === 1 && mix.drums === 100 && mix.bass === 100 && mix.melody === 100;
}

export function buildMusicSamplePrompt(seed, direction = '', sampleMix = null) {
  const canonical = getMusicDiscoverSeed(seed?.id);
  if (!canonical) return '';
  const next = typeof direction === 'string' ? direction.trim().slice(0, MUSIC_SAMPLE_DIRECTION_MAX) : '';
  const mix = normalizeMusicSampleMix(sampleMix);
  const mixDirection = sampleMix && !isDefaultMusicSampleMix(mix)
    ? ` Mix plan: ${Math.round(mix.tempo * 100)}% speed, drums ${mix.drums}%, bass ${mix.bass}%, melody ${mix.melody}%.`
    : '';
  return next
    ? `${canonical.recipe}.${mixDirection} New direction: ${next}`
    : `${canonical.recipe}.${mixDirection} Create a fresh instrumental variation with a distinct melody and arrangement.`;
}
