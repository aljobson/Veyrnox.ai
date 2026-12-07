/** Draft timestamps are metadata, never part of a quote/form identity. */
export function validSavedAt(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

/** Input order breaks ties (including missing dates); the API already sorts by updated_at. */
export function startingSong({ songs = [], draft = null } = {}) {
  const ready = songs.filter(song => song?.version_id && typeof song.audio_url === 'string' && song.audio_url.startsWith('/api/v1/jobs/'));
  const newest = ready.reduce((best, song) => {
    const a = Date.parse(best?.created_at), b = Date.parse(song.created_at);
    return !best || (Number.isFinite(a) && Number.isFinite(b) && b > a) ? song : best;
  }, null);
  if (draft && (!newest || (validSavedAt(draft.savedAt) && (!Number.isFinite(Date.parse(newest.created_at)) || Date.parse(draft.savedAt) >= Date.parse(newest.created_at))))) {
    return { song: draft.song, resumeDraft: true };
  }
  return newest ? { song: newest, resumeDraft: false } : null;
}

export const refusedStartingSong = error => [404, 422].includes(error?.status) || ['song_too_short', 'song_not_eligible', 'not_eligible'].includes(error?.code);
