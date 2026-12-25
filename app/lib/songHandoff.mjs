// An anonymous prompt lives only for the current in-page sign-in. A different
// tab, cancelled sign-in or reload cannot claim it by opening the studio.
export const PUBLIC_SONG = 'veyrnox.music.public-draft.v1';
const OFFER = 'vx:offer-song';
let pending;

export function cancelSongHandoff() {
  pending = undefined;
}

export function stageSong(prompt, userId) {
  pending = undefined;
  const draft = { prompt, saved_at: Date.now() };
  if (!userId) pending = draft;
  try {
    sessionStorage.removeItem(PUBLIC_SONG);
    if (userId) sessionStorage.setItem(PUBLIC_SONG, JSON.stringify({ ...draft, userId }));
  } catch { /* Storage is optional. */ }
}

export function changeSongAccount(userId, localLogin = false) {
  const draft = pending;
  cancelSongHandoff();
  for (const key of [PUBLIC_SONG, OFFER]) {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw && (!userId || JSON.parse(raw)?.userId !== userId)) sessionStorage.removeItem(key);
    } catch { /* Never restore malformed records. */ }
  }
  if (localLogin && userId && draft && Date.now() - draft.saved_at < 600000) stageSong(draft.prompt, userId);
}

export function takeSong(userId) {
  function take(key) {
    try {
      const raw = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      const data = JSON.parse(raw);
      const age = Date.now() - (key === OFFER ? data?.at : data?.saved_at);
      if (userId && data?.userId === userId && age >= 0 && age < 3600000) return data;
    } catch { /* A malformed entry must not prevent consuming the other. */ }
  }
  const incoming = take(PUBLIC_SONG);
  const idea = take(OFFER);
  // The same words came back from another choice: the song they belong to keeps its title.
  if (incoming?.prompt && incoming.prompt.trim() !== idea?.description?.trim?.()) return { savedPrompt: incoming.prompt };
  return { idea };
}
