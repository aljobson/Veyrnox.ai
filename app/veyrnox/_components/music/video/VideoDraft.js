'use client';

import { validSavedAt } from '../../../_lib/music/video/startingSong.mjs';
import { LOOKS, validMusicVideoMode } from '../../../_lib/music/video/storyboard.mjs';
import { CAPTION_STYLES } from '../../../_lib/music/video/cutsCaptions.mjs';
import { templateById } from '../../../_lib/music/video/templates.mjs';

// The unsent form, kept per account in this browser so leaving or an expired sign-in does not lose it. It holds no key and no price.
// Format 2 keeps the style and template in the match key: the style is sent with the text, so a change to it is a new form.
export const DRAFT_FORMAT = 2;
const name = (account) => `veyrnox_music_video_draft_v1:${account}`;
const text = (value) => typeof value === 'string';

export function readVideoDraft(account) {
  try {
    const d = JSON.parse(window.localStorage.getItem(name(account)) || 'null');
    if (!d || !text(d.song?.versionId) || !text(d.song?.title) || !text(d.song?.audioUrl)) return null;
    if (!Array.isArray(d.board?.shots) || !d.board.shots.every(text) || !Array.isArray(d.board.edited)) return null;
    if (!Number.isFinite(d.part?.startMs) || !Number.isInteger(d.part?.lengthSeconds) || !['9:16', '16:9'].includes(d.part?.aspect)) return null;
    return {
      ...d,
      savedAt: validSavedAt(d.savedAt) ? d.savedAt : undefined,
      song: { ...d.song, singer: ['female', 'male'].includes(d.song.singer) ? d.song.singer : null },
      part: { ...d.part, resolution: ['720p', '1080p'].includes(d.part?.resolution) ? d.part.resolution : '720p' },
      lookId: LOOKS.includes(d.lookId) ? d.lookId : null,
      templateId: templateById(d.templateId)?.id ?? null,
      look: text(d.look) ? d.look : '',
      mvMode: validMusicVideoMode(d.mvMode),
      character: text(d.character) ? d.character : '',
      lyricGuide: d.lyricGuide !== false,
      ...beatFields(d),
    };
  } catch { return null; }
}
// Cuts, captions and caption style (musicVideoBeats) as sent; a draft saved before them has none of the three.
function beatFields(d) {
  const cutsMs = Array.isArray(d.cutsMs) && d.cutsMs.every(Number.isInteger) ? d.cutsMs : null;
  const captions = Array.isArray(d.captions) && d.captions.every((c) => text(c?.text) && Number.isInteger(c?.start_ms) && Number.isInteger(c?.end_ms)) ? d.captions : null;
  const captionStyle = captions && CAPTION_STYLES.includes(d.captionStyle) ? d.captionStyle : null;
  return { cutsMs, captions, captionStyle };
}
const form = (d, format = d.format) => {
  const b = beatFields(d);
  const words = format === DRAFT_FORMAT ? [d.lookId ?? null, d.templateId ?? null] : [];
  return JSON.stringify([d.song?.versionId, d.part?.startMs, d.part?.lengthSeconds, d.part?.aspect, d.part?.resolution || '720p', validMusicVideoMode(d.mvMode), text(d.character) ? d.character : '', d.lyricGuide !== false, d.look, d.board?.shots, b.cutsMs, b.captions, b.captionStyle, ...words]);
};
/**
 * The quote exactly this form was sent with, if it was. Read while rendering, so it must not lag behind an edit.
 * A draft kept before format 2 is matched the old way, so a form that was bought before this change stays bought.
 */
export function pressedWith(account, draft) {
  const old = readVideoDraft(account);
  return old?.pressed && form(old) === form(draft, old.format) ? old.pressed : null;
}
/** `pressed` is the quote this exact form was sent with. It stays until the form is changed, so a form that was bought is known as bought. */
export function saveVideoDraft(account, draft, { markPressed = false } = {}) {
  const old = readVideoDraft(account);
  const savedAt = markPressed || !old || form(old) !== form(draft) ? new Date().toISOString() : old.savedAt;
  const pressed = draft.pressed ?? pressedWith(account, draft) ?? undefined;
  const pressedWords = draft.pressedWords ?? old?.pressedWords;
  // A draft kept before format 2 that was already sent keeps its old format, so its key still matches.
  const format = old?.pressed && old.format !== DRAFT_FORMAT ? old.format : DRAFT_FORMAT;
  try { window.localStorage.setItem(name(account), JSON.stringify({ ...draft, format, pressed, pressedWords, savedAt })); } catch { /* not remembered */ }
}
export function clearVideoDraft(account) {
  try { window.localStorage.removeItem(name(account)); } catch { /* nothing to clear */ }
}
const redoName = (account, id) => `veyrnox_music_video_redo_v1:${account}:${id}`;
/** Unsent redo text, for this tab only: an expired sign-in must not lose it. */
export function readRedoDraft(account, id) {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(redoName(account, id)) || 'null');
    return d && Array.isArray(d.chosen) && d.texts && typeof d.texts === 'object' && text(d.look) && Object.values(d.texts).every(text) ? d : null;
  } catch { return null; }
}
const redoForm = (d) => JSON.stringify([[...d.chosen].sort(), d.texts, d.look]);
export function redoPressedWith(account, id, draft) {
  const old = readRedoDraft(account, id);
  return old?.pressed && redoForm(old) === redoForm(draft) ? old.pressed : null;
}
export function saveRedoDraft(account, id, draft) {
  const pressed = draft.pressed ?? redoPressedWith(account, id, draft) ?? undefined;
  try { window.sessionStorage.setItem(redoName(account, id), JSON.stringify({ ...draft, pressed })); } catch { /* not remembered */ }
}
export function clearRedoDraft(account, id) {
  try { window.sessionStorage.removeItem(redoName(account, id)); } catch { /* nothing to clear */ }
}

// The prompt and character a finished video was made with (MUSIC-VIDEO-FORM-01, A10): a redo of one of its shots adds
// them back. Kept in this browser only, for the newest 100 videos. A video made before this kept none of them.
const wordsName = (account) => `veyrnox_music_video_words_v1:${account}`;
const WORDS_KEEP = 100;
function readWords(account) {
  try {
    const list = JSON.parse(window.localStorage.getItem(wordsName(account)) || '[]');
    return Array.isArray(list) ? list.filter((entry) => Array.isArray(entry) && text(entry[0]) && entry[1] && typeof entry[1] === 'object') : [];
  } catch { return []; }
}
export function saveVideoWords(account, videoId, words) {
  if (!account || !text(videoId) || !words) return;
  const kept = readWords(account).filter(([id]) => id !== videoId);
  const entry = [videoId, { prompt: text(words.prompt) ? words.prompt : '', character: text(words.character) ? words.character : '' }];
  try { window.localStorage.setItem(wordsName(account), JSON.stringify([...kept, entry].slice(-WORDS_KEEP))); } catch { /* not remembered */ }
}
export function readVideoWords(account, videoId) {
  return readWords(account).find(([id]) => id === videoId)?.[1] ?? null;
}
