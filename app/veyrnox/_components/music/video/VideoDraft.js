'use client';

import { validSavedAt } from '../../../_lib/music/video/startingSong.mjs';
import { LOOKS, validMusicVideoMode } from '../../../_lib/music/video/storyboard.mjs';
import { chosenModelId } from '../../../_lib/music/video/model.mjs';
import { CAPTION_STYLES } from '../../../_lib/music/video/cutsCaptions.mjs';
import { templateById } from '../../../_lib/music/video/templates.mjs';

// The unsent form, kept per account in this browser so leaving or an expired sign-in does not lose it. It holds no key and no price.
// The style and template are in the match key: the style is sent with the text, so a change to it is a new form.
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
      modelId: chosenModelId(d.modelId),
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
// The style and template are in the key of every draft, including one saved before format 2. A press from before format 2 is
// kept only while its form is unchanged (any change drops the mark), so the stored style is the one it was sent with.
const form = (d) => {
  const b = beatFields(d);
  return JSON.stringify([d.song?.versionId, d.part?.startMs, d.part?.lengthSeconds, d.part?.aspect, d.part?.resolution || '720p', validMusicVideoMode(d.mvMode), text(d.character) ? d.character : '', d.lyricGuide !== false, d.look, d.board?.shots, b.cutsMs, b.captions, b.captionStyle, d.lookId ?? null, d.templateId ?? null,
    // Only a chosen model is in the key, so a form sent before there was a choice still matches its quote.
    ...(chosenModelId(d.modelId) ? [d.modelId] : [])]);
};
/**
 * The quote exactly this form was sent with, if it was. Read while rendering, so it must not lag behind an edit.
 */
export function pressedWith(account, draft) {
  const old = readVideoDraft(account);
  return old?.pressed && form(old) === form(draft) ? old.pressed : null;
}
/** `pressed` is the quote this exact form was sent with. It stays until the form is changed, so a form that was bought is known as bought. */
export function saveVideoDraft(account, draft, { markPressed = false } = {}) {
  const old = readVideoDraft(account);
  const savedAt = markPressed || !old || form(old) !== form(draft) ? new Date().toISOString() : old.savedAt;
  const pressed = draft.pressed ?? pressedWith(account, draft) ?? undefined;
  const pressedWords = draft.pressedWords ?? old?.pressedWords;
  // Every save is format 2, so a press made now (or a draft kept from before) is matched with its style and template.
  try { window.localStorage.setItem(name(account), JSON.stringify({ ...draft, format: DRAFT_FORMAT, pressed, pressedWords, savedAt })); } catch { /* not remembered */ }
}
export function clearVideoDraft(account) {
  try { window.localStorage.removeItem(name(account)); } catch { /* nothing to clear */ }
}
const ideaName = (account) => `veyrnox_music_video_idea_v1:${account}`;
/** Words from the home prompt box that no song holds yet, for this tab only: making a song first must not lose them. */
export function readVideoIdea(account) {
  try { return window.sessionStorage.getItem(ideaName(account)) || null; } catch { return null; }
}
export function saveVideoIdea(account, words) {
  try {
    if (words) window.sessionStorage.setItem(ideaName(account), words);
    else window.sessionStorage.removeItem(ideaName(account));
  } catch { /* not remembered */ }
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

export function matchesVideoDraft(account, draft) {
  const stored = readVideoDraft(account);
  return Boolean(stored && form(stored) === form(draft));
}
