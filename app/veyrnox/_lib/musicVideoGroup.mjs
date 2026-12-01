// Library shows a music video (ADR-0381) once. Every job says which press bought it (GET /jobs music_video);
// the press is shown by its join, or by its first shot when the join is not in the list, in the place of its first row.
// A join waits while its shots are made, so a waiting join is a video under way: running, not queued.
// `member_ids` are the jobs it stands for: a star on any of them is a star on the video.
export function collapseMusicVideos(rows) {
  if (!rows.some((row) => row.music_video)) return rows;
  const shown = new Map();
  const rank = ({ music_video: group }) => (group.part === 'join' ? 0 : group.ordinal);
  for (const row of rows) {
    const current = row.music_video && shown.get(row.music_video.id);
    if (row.music_video && (!current || rank(row) < rank(current))) shown.set(row.music_video.id, row);
  }
  const placed = new Set();
  return rows.flatMap((row) => {
    if (!row.music_video) return [row];
    if (placed.has(row.music_video.id)) return [];
    placed.add(row.music_video.id);
    const { id } = row.music_video;
    const one = shown.get(id);
    const state = one.music_video.part === 'join' && one.state === 'queued' ? 'running' : one.state;
    return [{ ...one, state, member_ids: rows.filter((r) => r.music_video?.id === id).map((r) => r.job_id) }];
  });
}
