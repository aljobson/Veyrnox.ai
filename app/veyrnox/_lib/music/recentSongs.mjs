// The rows of GET /api/v1/music/songs that the create page can show and play. A song whose job is already on screen
// under the current creation is left out, so it is not listed twice.
export function recentSongs(body, shownJobIds) {
  const shown = new Set(shownJobIds);
  if (!Array.isArray(body?.songs)) return [];
  return body.songs.filter((song) => song
    && typeof song.id === 'string' && song.id
    && typeof song.title === 'string'
    && typeof song.audio_url === 'string' && song.audio_url.startsWith('/api/v1/jobs/')
    && !shown.has(song.job_id));
}
