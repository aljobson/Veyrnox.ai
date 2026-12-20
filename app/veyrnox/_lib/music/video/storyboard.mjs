import { DEFAULT_SHOT_SECONDS } from './model.mjs';
import { templateById } from './templates.mjs';

// The storyboard of a music video (ADR-0381): fixed templates and the lyric lines. No model is called here.
// The server bounds are LOOK_MAX and SHOT_MAX (equal to lib/musicVideoInput.js). The prompt and the character are
// written into every shot that is sent (promptRules.mjs), so they are limited here, once, for the app and the site.
export const LOOK_MAX = 200;
export const SHOT_MAX = 800;
// The prompt box. The longest default shot with a full prompt and character still fits SHOT_MAX in every language, so this
// needs no server change. A higher value would: a test fails when the composed shot no longer fits.
export const PROMPT_MAX = 280;
export const CHARACTER_MAX = 200;
export const MIN_SECONDS = 5;
export const MAX_SECONDS = 30;
export const LOOKS = Object.freeze(['cinematic', 'neon', 'film', 'nature', 'anime', 'abstract', 'retro', 'noir']);
export const MUSIC_VIDEO_MODES = Object.freeze(['story', 'sing-story', 'sing', 'scenery']);
export const MUSIC_VIDEO_IDEAS = Object.freeze([
  Object.freeze({ id: 'after-hours', mode: 'story', lookId: 'neon' }),
  Object.freeze({ id: 'studio-memory', mode: 'sing-story', lookId: 'film' }),
  Object.freeze({ id: 'one-take', mode: 'sing', lookId: 'cinematic' }),
  Object.freeze({ id: 'elemental', mode: 'scenery', lookId: 'nature' }),
]);
const MODE_LOOK = Object.freeze({
  story: 'Narrative music video',
  'sing-story': 'Performance woven through narrative',
  sing: 'Character-led performance',
  scenery: 'Atmospheric scenery, no performer',
});
const LINE_MAX = 120;
const START_STEP_MS = 100;
const BAD_TEXT = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]|\p{Surrogate}/u;

/** How many shots a part needs: one per started shot length of the model. */
export const shotCount = (seconds, shotSeconds = DEFAULT_SHOT_SECONDS) => Math.ceil(seconds / shotSeconds);
// The framings of a longer storyboard. The opening view stays first and the final view stays last; 5 and 6 are framings
// every template can use, so a model with short shots repeats none.
const FRAME_ORDER = Object.freeze({ 5: '12354', 6: '125364' });
const OWN_FRAMES = 4;

/** Why the server would refuse this text: 'blank', 'long', 'characters', or null. */
export function textProblem(value, max) {
  if (typeof value !== 'string' || value.trim() === '') return 'blank';
  if ([...value].length > max) return 'long';
  return BAD_TEXT.test(value) ? 'characters' : null;
}

export const validMusicVideoMode = (value) => MUSIC_VIDEO_MODES.includes(value) ? value : 'story';

// Every shot is generated on its own from text, so with no character typed each shot invents its own singer.
// The look reaches every shot, so a fixed default here gives them one shared description. It is short enough
// to keep the longest look inside LOOK_MAX. Text alone narrows the drift; it cannot guarantee one face.
const PERFORMER_MODES = Object.freeze(['sing', 'sing-story']);
const DEFAULT_PERFORMER = 'Same performer in every shot: dark hair, jacket';
// With the song's singer known, the shared description names it, so a female-vocal song does not get a man.
const SINGER_PERFORMER = Object.freeze({
  female: 'Same female singer each shot: dark hair, jacket',
  male: 'Same male singer each shot: dark hair, jacket',
});
// Lip sync needs a visible, forward-facing mouth. Without this the shots drift to profiles, backs and closed eyes.
const SING_TO_CAMERA = 'Singing to camera, face visible';

/**
 * 'female' | 'male' | null: the one singer a song names in its own facts (the Library `about`: its style words, which
 * carry a Smart direction voice, and its Instrumental flag). Two singers, or none, name no single performer.
 */
export function songSinger(about) {
  if (!about || typeof about !== 'object' || about.instrumental === true) return null;
  const style = typeof about.style === 'string' ? about.style.toLowerCase() : '';
  const female = /\b(female|woman|women|girl)\b/.test(style);
  const male = /\b(male|man|men|boy)\b/.test(style);
  return female === male ? null : female ? 'female' : 'male';
}

/**
 * The look the server gets: the mode, a default performer when no character is typed, the singing line, and the style's
 * English direction. The prompt and the character are not here: they go into each shot (composeShot).
 */
export function buildProductionLook({ mode, style = '', character = '', singer = null }) {
  const kind = validMusicVideoMode(mode);
  const typed = typeof character === 'string' ? character.trim() : '';
  const performs = PERFORMER_MODES.includes(kind);
  const who = !typed && performs ? SINGER_PERFORMER[singer] ?? DEFAULT_PERFORMER : '';
  const direction = typeof style === 'string' ? style.trim() : '';
  return [MODE_LOOK[kind], who, performs ? SING_TO_CAMERA : '', direction].filter(Boolean).join('. ');
}

/** Sung lines only: no [Verse] tags, no (stage directions) alone on a line. */
export function lyricLines(lyrics) {
  if (typeof lyrics !== 'string') return [];
  return lyrics.split(/\r\n|\r|\n|\u2028|\u2029/)
    .map((line) => line.replace(/[\u0000-\u001f\u007f-\u009f]|\p{Surrogate}/gu, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line && !/^[[(].*[\])]$/.test(line))
    .map((line) => [...line].slice(0, LINE_MAX).join(''));
}

/** One line per shot, read at the middle of the shot as if the lines were spread evenly over the song. */
export function pickLines(lines, { startMs, lengthSeconds, durationMs }, shots) {
  return Array.from({ length: shots }, (_, i) => {
    if (!lines.length) return null;
    const middle = startMs + ((i + 0.5) * lengthSeconds * 1000) / shots;
    return lines[Math.min(lines.length - 1, Math.floor((middle / durationMs) * lines.length))];
  });
}

// Which shots show the singer: every shot when singing, every other one (starting on the singer) when the
// performance is woven through the story, none otherwise.
const performs = (mode, index) => mode === 'sing' || (mode === 'sing-story' && index % 2 === 0);

/**
 * @param {string|null} [templateId] a known template's id (templates.mjs): its own framings replace the default ones
 * `shotSeconds` is the shot length of the chosen model (model.mjs).
 * @returns {string[]} one description per shot, in the reader's language so it can be edited
 */
export function buildStoryboard(t, { lyrics, part, mode = 'story', templateId = null, shotSeconds = DEFAULT_SHOT_SECONDS }) {
  const shots = shotCount(part.lengthSeconds, shotSeconds);
  const kind = validMusicVideoMode(mode);
  const frame = templateById(templateId) ? `app.music.video.template.${templateId}.frame` : 'app.music.video.frame';
  return pickLines(lyricLines(lyrics), part, shots).map((line, i) => {
    const n = Number(FRAME_ORDER[shots]?.[i] ?? i + 1);
    const text = t(n > OWN_FRAMES ? `app.music.video.frame.${n}` : `${frame}.${n}`);
    if (performs(kind, i)) return `${text} ${line ? t('app.music.video.frame.sing', { line }) : t('app.music.video.frame.singOpen')}`;
    return `${text} ${line ? t('app.music.video.frame.line', { line }) : t(`app.music.video.frame.scene.${n}`)}`;
  });
}

/** Keeps the boxes the person edited and refills the others. */
export function refitStoryboard(current, fresh) {
  const edited = fresh.map((_, i) => current?.edited?.[i] === true);
  return { shots: fresh.map((text, i) => (edited[i] ? current.shots[i] : text)), edited };
}

/** The part, kept inside the song. null when the song is too short for any video. */
export function partBounds(durationMs, startMs, lengthSeconds) {
  const maxLength = Math.min(MAX_SECONDS, Math.floor(durationMs / 1000));
  if (maxLength < MIN_SECONDS) return null;
  const length = Math.max(MIN_SECONDS, Math.min(maxLength, lengthSeconds));
  const maxStartMs = durationMs - length * 1000;
  return { startMs: Math.max(0, Math.min(Math.floor(maxStartMs / START_STEP_MS) * START_STEP_MS, startMs)), lengthSeconds: length, maxStartMs, maxLength };
}
