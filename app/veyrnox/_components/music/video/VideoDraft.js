'use client';

import { LOOKS } from '../../../_lib/music/video/storyboard.mjs';

// The unsent form, kept per account in this browser so leaving or an expired sign-in does not lose it. It holds no key and no price.
const name = (account) => `veyrnox_music_video_draft_v1:${account}`;
const text = (value) => typeof value === 'string';

export function readVideoDraft(account) {
  try {
    const d = JSON.parse(window.localStorage.getItem(name(account)) || 'null');
    if (!d || !text(d.song?.versionId) || !text(d.song?.title) || !text(d.song?.audioUrl)) return null;
    if (!Array.isArray(d.board?.shots) || !d.board.shots.every(text) || !Array.isArray(d.board.edited)) return null;
    if (!Number.isFinite(d.part?.startMs) || !Number.isInteger(d.part?.lengthSeconds) || !['9:16', '16:9'].includes(d.part?.aspect)) return null;
    return { ...d, lookId: LOOKS.includes(d.lookId) ? d.lookId : null, look: text(d.look) ? d.look : '' };
  } catch { return null; }
}
export function saveVideoDraft(account, draft) {
  try { window.localStorage.setItem(name(account), JSON.stringify(draft)); } catch { /* not remembered */ }
}
export function clearVideoDraft(account) {
  try { window.localStorage.removeItem(name(account)); } catch { /* nothing to clear */ }
}
/** The form was bought with this quote. A form changed since, or another one, is kept. */
export function clearPressedDraft(account, quoteId) {
  if (readVideoDraft(account)?.pressed === quoteId) clearVideoDraft(account);
}

const redoName = (account, id) => `veyrnox_music_video_redo_v1:${account}:${id}`;
/** Unsent redo text, for this tab only: an expired sign-in must not lose it. */
export function readRedoDraft(account, id) {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(redoName(account, id)) || 'null');
    return d && Array.isArray(d.chosen) && d.texts && typeof d.texts === 'object' && text(d.look) && Object.values(d.texts).every(text) ? d : null;
  } catch { return null; }
}
export function saveRedoDraft(account, id, draft) {
  try { window.sessionStorage.setItem(redoName(account, id), JSON.stringify(draft)); } catch { /* not remembered */ }
}
