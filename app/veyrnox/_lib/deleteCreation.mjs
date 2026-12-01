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
