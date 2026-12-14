// Pure window helpers for the Library grid (#perf). Job history holds up to 50
// entries and each hydration costs two authenticated gateway calls, so both the
// initial fetch and the poller are scoped to a visible window.

/** Merge by identity: the account list can differ from this browser's history. */
export function mergeHydrated(prev, results) {
  const updates = new Map(results.map((r) => [r.job_id, r]));
  const existing = new Set(prev.map((r) => r.job_id));
  return [...results.filter((r) => !existing.has(r.job_id)),
    ...prev.map((r) => updates.has(r.job_id) ? { ...r, ...updates.get(r.job_id) } : r)];
}

const NEW_JOB_MS = 2 * 60 * 1000;

/**
 * The first page of the account list, newest first. A job this browser sent moments ago may not be in that page yet, so
 * it stays in front. Any other row only this browser remembers is older than the page: "Load more" brings it, in order.
 */
export function withAccountList(prev, server, now = Date.now()) {
  const seen = new Set(server.map((r) => r.job_id));
  return [...prev.filter((r) => !seen.has(r.job_id) && r.state === 'queued' && now - Number(r.submitted_at) < NEW_JOB_MS), ...server];
}

/**
 * True when the poller should fetch this row: inside the window and in-flight.
 * Rows past the window are optimistic placeholders that read as 'queued';
 * polling them would undo the pagination.
 * @param {object} row
 * @param {number} index
 * @param {number} visible
 */
export function shouldPoll(row, index, visible) {
  return index < visible && (row.state === 'queued' || row.state === 'running');
}
