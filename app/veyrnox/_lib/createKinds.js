import { MUSIC_VIDEO_DRAFT, writeStudioDraft } from './landingDraft';
import { getSession, getStoredUserId } from '../../lib/authClient';
import { stageSong } from '../../lib/songHandoff.mjs';
import { starterModel } from './starterModels';
import { MUSIC_VIDEO_MODEL } from './music/video/model.mjs';

/** The four things a prompt box can make, in the order every box shows them. */
export const CREATE_KINDS = [['image', 'home.models.image'], ['video', 'home.models.video'], ['musicVideo', 'slip.musicVideo'], ['song', 'slip.song']];
// These two have their own screens, which choose the model and quote the price. A box only hands them the words.
export const HANDED_OVER = { musicVideo: { promptMax: MUSIC_VIDEO_MODEL.promptMax }, song: { promptMax: 500 } };
const SONG_STUDIO = '/app/music/create';

/** Opens the Song or Music Video screen with the words so far. They never travel in the address. */
export function openHandedKind(kind, words, router) {
  if (kind === 'song') {
    stageSong(words, getStoredUserId());
    if (getSession()?.access_token) { router.push(SONG_STUDIO); return; }
    window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail: { mode: 'sign_up', returnTo: SONG_STUDIO } }));
    return;
  }
  // With storage off the words are lost, but the form still opens.
  try { writeStudioDraft(window.sessionStorage, { prompt: words, model: MUSIC_VIDEO_DRAFT }); } catch { /* opens empty */ }
  router.push('/app/music/videos/new');
}

/** Back to Image or Video from the Song or Music Video box, on the model that type starts with. */
export function openCreateKind(kind, words, models, router) {
  // A type with nothing on sale opens the model Create falls back to, so the words still arrive.
  const model = starterModel(models, kind) || starterModel(models, 'all') || models[0];
  if (!model) { router.push('/app/create'); return; }
  try { if (words) writeStudioDraft(window.sessionStorage, { prompt: words, model: model.id }); } catch { /* opens empty */ }
  router.push(`/app/create?${new URLSearchParams({ model: model.id })}`);
}
