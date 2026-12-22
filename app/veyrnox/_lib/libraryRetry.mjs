// "Try again" for a failed Library card (UAT C-10): Create, filled in from the prompt this
// browser saved when the job was sent (generationReplay). No saved prompt means no retry
// link, because an empty Create form would not be a retry.
export function replayHref(jobId, replay) {
  if (!jobId || !replay?.model_id || replay.job_id !== jobId) return null;
  return `/app/create?model=${encodeURIComponent(replay.model_id)}&again=${encodeURIComponent(jobId)}`;
}

const tierLabel = (id) => (id === '4k' ? '4K' : id);

/**
 * When Try again cannot use the tier the failed job asked for, because the model no longer offers it, Create opens at
 * the model's base tier. Say so on the card (UAT 22 Dec I-11): { from: '4K', to: '720p' }, else null.
 */
export function retryTierChange(row, model) {
  const asked = row?.requested_resolution;
  const tiers = model?.resolutionTiers;
  if (!asked || !tiers?.base) return null;
  const offered = (tiers.options || []).some((option) => option?.id === asked) || tiers.base === asked;
  return offered ? null : { from: tierLabel(asked), to: tierLabel(tiers.base) };
}
