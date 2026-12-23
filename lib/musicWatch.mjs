// Music requests this browser sent and has not yet seen finish. Noted where every request passes (gateway.js), so a
// song, cover, stem or music video is celebrated whichever page is open when it lands. Display evidence only: nothing
// here grants, charges or refunds.
// It lives outside app/ so it does not use up the Library page's share of the help indexer's bounded file walk.
const WATCH_MAX_AGE_MS = 60 * 60 * 1000; // The same hour generationClaim.mjs allows: tests/musicWatch.test.mjs.

const PREFIX = 'veyrnox_music_watch_v1:';
const MAX = 20;
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SONG = String.raw`^/music/songs/[^/?]+`;
const ROUTES = [
  { kind: 'generation', path: new RegExp(String.raw`^/music/generations$|${SONG}/(extends|covers|sections|replacements)$|${SONG}\?phase=confirm$`), id: 'generation_id' },
  { kind: 'stems', path: new RegExp(`${SONG}/stems$`), id: 'request_id' },
  { kind: 'targetStems', path: new RegExp(`${SONG}/target-stems$`), id: 'request_id' },
  { kind: 'trackAdd', path: new RegExp(`${SONG}/track-adds$`), id: 'request_id' },
  { kind: 'video', path: /^\/music\/videos\/submit$/, id: 'request_id' },
];
const READ = {
  generation: '/music/generations/', stems: '/music/stem-requests/', targetStems: '/music/target-stem-requests/',
  trackAdd: '/music/track-add-requests/', video: '/music/videos/',
};
const ENDED = ['failed', 'refunded', 'cancelled'];

/** One id per result, the same on every page that sees it, so the shared claim lets only one of them announce it. */
export const musicResultId = (generation, candidate) => candidate.job_id || candidate.id || `music:${generation.id}:${candidate.ordinal}`;

export function readMusicWatch(storage, owner, now = Date.now()) {
  if (!owner) return [];
  try {
    const rows = JSON.parse(storage.getItem(PREFIX + owner) || '[]');
    return Array.isArray(rows) ? rows.filter(r => r && ID.test(r.id) && Object.hasOwn(READ, r.kind) && Number.isFinite(r.at) && now - r.at < WATCH_MAX_AGE_MS) : [];
  } catch { return []; }
}
const write = (storage, owner, rows) => { try { storage.setItem(PREFIX + owner, JSON.stringify(rows.slice(0, MAX))); } catch { /* The page itself still celebrates. */ } };

/**
 * Called with every accepted answer; anything but a music request is ignored. A replay counts too: its first answer may have
 * been lost. One that was celebrated already is not announced again, because the shared claim remembers it.
 */
export function noteMusicRequest(storage, owner, method, path, body, now = Date.now()) {
  if (!owner || String(method || 'GET').toUpperCase() !== 'POST' || !body) return;
  const route = ROUTES.find(r => r.path.test(path));
  const id = route && body[route.id];
  if (!ID.test(id || '')) return;
  const rows = readMusicWatch(storage, owner, now);
  if (!rows.some(r => r.id === id)) write(storage, owner, [{ kind: route.kind, id, at: now }, ...rows]);
}
export function dropMusicWatch(storage, owner, id) {
  if (owner) write(storage, owner, readMusicWatch(storage, owner).filter(r => r.id !== id));
}
export const musicWatchPath = row => READ[row.kind] + encodeURIComponent(row.id);

/**
 * What an answer says: null while it runs, else the finished results (none for a failure). The ids and links are the ones
 * useMusicCelebrations gives the same result, so the shared claim lets only one of the two announce it.
 */
export function musicWatchResults(row, answer, { resultId, resultTarget }) {
  if (row.kind === 'video') {
    if (answer.status === 'stored') return [{ id: answer.join?.job_id || `music:${answer.id}`, name: answer.song_title, target: `/app/music/videos/${encodeURIComponent(answer.id)}` }];
    return ENDED.includes(answer.status) ? [] : null;
  }
  if (!['succeeded', 'partial', 'ready', ...ENDED].includes(answer.state)) return null;
  if (ENDED.includes(answer.state)) return [];
  const candidates = answer.candidates || [{ id: `music:${answer.id}`, job_id: answer.job_id, state: answer.state }];
  return candidates.filter(c => ['ready', 'succeeded'].includes(c.state) && !c.refunded)
    .map(c => ({ id: resultId(answer, c), name: answer.title, target: resultTarget(answer, c) }));
}
