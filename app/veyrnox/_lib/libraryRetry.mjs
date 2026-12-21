// "Try again" for a failed Library card (UAT C-10): Create, filled in from the prompt this
// browser saved when the job was sent (generationReplay). No saved prompt means no retry
// link, because an empty Create form would not be a retry.
export function replayHref(jobId, replay) {
  if (!jobId || !replay?.model_id || replay.job_id !== jobId) return null;
  return `/app/create?model=${encodeURIComponent(replay.model_id)}&again=${encodeURIComponent(jobId)}`;
}
