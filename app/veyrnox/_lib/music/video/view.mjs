// What a music video (GET /music/videos/:id) is doing, for the page and the Library card. Amounts are never computed here.
const active = (state) => state === 'queued' || state === 'running';
const ordinals = (shots, keep) => shots.filter(keep).map((shot) => shot.ordinal);

export const ledgerView = (video) => ({
  charges: (video.receipt || []).filter((line) => line.type === 'debit'),
  refunded: video.refunded_credits > 0 ? video.refunded_credits : null,
});

export function describeVideo(video) {
  const { shots, join, status } = video;
  const open = status === 'debited' || status === 'joining';
  const ready = ordinals(shots, (s) => s.state === 'succeeded');
  const runningShots = ordinals(shots, (s) => active(s.state));
  const makingShots = ordinals(shots, (s) => s.state === 'running');
  const pendingRefundShots = ordinals(shots, (s) => s.state === 'failed' && !s.refunded && !s.reused);
  const joinRefundPending = join.state === 'failed' && !join.refunded;
  const phase = !open ? status : status === 'joining' ? 'joining' : ready.length === shots.length ? 'waiting' : 'shots';
  return {
    phase, done: ready.length, total: shots.length, runningShots, makingShots, pendingRefundShots, joinRefundPending,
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

/**
 * How far along a video is, 0 to 100, in steps: every shot is a step and the join is the last. A shot being made counts as half
 * a step, and the join in progress as half, so the bar moves between finishes. It is a count of steps, not a time estimate.
 */
export function progressPercent(d) {
  if (d.phase === 'stored') return 100;
  const steps = d.total + 1;
  const partial = d.phase === 'joining' ? 0.5 : d.phase === 'shots' ? Math.min(d.makingShots.length, d.total - d.done) * 0.5 : 0;
  return Math.min(99, Math.round((100 * (d.done + partial)) / steps));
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

/**
 * "Redo this shot" on the shot canvas: the redo panel is set to that one shot. Shots that failed stay in the redo, because the
 * panel locks them on. Null when the server says the video cannot be redone now, or the shot is not one of its shots.
 */
export function redoOneShot(video, ordinal) {
  if (video?.can_redo !== true) return null;
  return video.shots.some((shot) => shot.ordinal === ordinal) ? [ordinal] : null;
}
