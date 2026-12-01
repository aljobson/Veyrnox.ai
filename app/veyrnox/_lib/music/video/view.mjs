// What a music video (GET /music/videos/:id) is doing, for the page and the Library card. Amounts are never computed here.
const active = (state) => state === 'queued' || state === 'running';
const ordinals = (shots, keep) => shots.filter(keep).map((shot) => shot.ordinal);

export function describeVideo(video) {
  const { shots, join, status } = video;
  const open = status === 'debited' || status === 'joining';
  const ready = ordinals(shots, (s) => s.state === 'succeeded');
  const runningShots = ordinals(shots, (s) => active(s.state));
  const pendingRefundShots = ordinals(shots, (s) => s.state === 'failed' && !s.refunded && !s.reused);
  const joinRefundPending = join.state === 'failed' && !join.refunded;
  const phase = !open ? status : status === 'joining' ? 'joining' : ready.length === shots.length ? 'waiting' : 'shots';
  return {
    phase, done: ready.length, total: shots.length, runningShots, pendingRefundShots, joinRefundPending,
    refundedShots: ordinals(shots, (s) => s.refunded && !s.reused),
    keptShots: ordinals(shots, (s) => s.state === 'succeeded' && !s.refunded && !s.reused),
    reusedShots: ordinals(shots, (s) => s.reused),
    failedShots: ordinals(shots, (s) => s.state === 'failed'),
    joinRefunded: join.refunded,
    // Every shot is there and only the join is missing.
    joinOnly: status === 'failed' && ready.length === shots.length,
    live: open || runningShots.length > 0 || pendingRefundShots.length > 0 || joinRefundPending,
  };
}

/** The rows a refresh of the newest page does not reach: each one still live is read by itself. A failed read keeps its row. */
export async function refreshOlder(videos, newest, read) {
  const known = new Set(newest.map((v) => v.id));
  const older = videos.filter((v) => !known.has(v.id));
  return Promise.all(older.map(async (v) => {
    if (!describeVideo(v).live) return v;
    try { return { ...v, ...(await read(v.id)) }; } catch { return v; }
  }));
}

const POLL_MS = 5000;
const POLL_MAX_MS = 60000;
/** Milliseconds until the next read, or null when nothing can change. */
const OLD_MS = 2 * 60 * 60_000;
export function pollDelay({ live, failures = 0, retryAfter, ageMs = 0 }) {
  if (!live) return null;
  // Work this old is held for an operator: it changes rarely.
  if (ageMs > OLD_MS && !failures) return POLL_MAX_MS;
  if (failures && retryAfter) return Math.min(retryAfter, 600) * 1000;
  return Math.min(POLL_MAX_MS, POLL_MS * 2 ** failures);
}
