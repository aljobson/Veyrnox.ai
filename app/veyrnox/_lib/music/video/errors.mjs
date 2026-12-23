// Words for every answer of /api/v1/music/videos/* (lib/musicVideoApi.js).
const OWN = new Set(['song_not_eligible', 'song_unreadable', 'song_too_large', 'song_too_short', 'song_read_unavailable', 'range_outside_song',
  'insufficient_balance', 'account_frozen', 'account_on_hold', 'ai_disabled', 'generation_limit_too_low', 'not_found', 'not_settled',
  'redo_required', 'not_reusable', 'not_cancellable', 'quote_expired', 'price_changed', 'too_many_open', 'render_limit',
  'look_required', 'prompt_required', 'text_refused', 'screening_unavailable', 'rate_limited', 'music_video_paused', 'network_error',
  'service_unavailable', 'unauthenticated', 'mfa_required', 'invalid_request', 'user_not_provisioned', 'quote_used', 'storage_blocked']);
const SAME = {
  source_still_running: 'not_settled', limit_reached: 'rate_limited', feature_unavailable: 'music_video_paused', feature_paused: 'music_video_paused',
  music_video_unavailable: 'music_video_paused', provider_admission_paused: 'music_video_paused', supplier_capacity_unavailable: 'music_video_paused',
  gateway_not_configured: 'service_unavailable', temporarily_unavailable: 'service_unavailable', no_token: 'unauthenticated',
  account_changed: 'unauthenticated', idempotency_conflict: 'quote_used', request_id_invalid: 'not_found',
};
export function errorKey(error) {
  // "Marked above" is not true where no box is marked, so a refusal is said in the words of its box (the box or the status line names it).
  if (error?.code === 'text_refused') return 'app.music.video.problem.refused';
  const code = SAME[error?.code] || error?.code;
  return `app.music.video.err.${OWN.has(code) ? code : 'unknown'}`;
}
/** The quote can no longer be bought: ask for another and let the person confirm it. */
export const needsNewQuote = (error) => ['quote_expired', 'quote_used', 'price_changed', 'idempotency_conflict', 'not_found',
  'not_reusable', 'prompt_required', 'look_required', 'song_not_eligible'].includes(error?.code);
/** Answers that are true whatever became of a press. Any other would claim something about it that is not known. */
export const saysNothingOfPress = (error) => ['network_error', 'no_token', 'unauthenticated', 'account_changed', 'mfa_required',
  'rate_limited', 'limit_reached', 'service_unavailable', 'temporarily_unavailable'].includes(error?.code);
