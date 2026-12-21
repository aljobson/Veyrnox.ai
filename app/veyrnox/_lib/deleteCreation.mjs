// Deleting a creation (ADR-0116). The job id is the key, so a repeat is a success; a 404 means nothing is left to delete.
const REFUSALS = ['job_in_progress', 'job_on_hold', 'account_frozen', 'used_by_post', 'used_by_cinema', 'used_by_library', 'used_by_music', 'used_by_music_video', 'rate_limited'];

export async function deleteCreation(call, jobId) {
  try {
    const answer = await call(`/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
    if (answer?.deleted !== true) throw new Error('delete_not_confirmed');
  } catch (error) {
    if (error?.status === 404 && error?.code === 'not_found') return;
    throw error;
  }
}

export const deleteErrorKey = (error) => `app.library.delete.${REFUSALS.includes(error?.code) ? error.code : 'failed'}`;

// What the Library may offer to delete (ADR-0116): a finished creation with a file, or a
// failed one (UAT C-10) once its refund has landed or it cost nothing, so the delete
// never sits beside a refund still on its way. The server allows FAILED and REFUNDED jobs.
export function canDeleteCreation(row) {
  if (!row || row.held) return false;
  if (row.state === 'succeeded') return !!(row.has_asset || row.asset_url);
  return row.state === 'failed' && (row.refunded === true || row.credits === 0);
}

// A failed creation has no file and no footage in an edit, and no credits to lose.
export const deleteBodyKeys = (row) => (row?.state === 'failed'
  ? ['app.library.delete.failedBody']
  : ['app.library.delete.body', 'app.library.delete.edits']);

// The words after "Delete" for a screen reader (UAT G-2): the card's own title, not an id.
export const deleteTargetName = (row, name) => name || row.name || row.prompt || row.song_title || row.job_id.slice(0, 8);
