// What a person is told about an account's access and a post that failed. The website and the phone app both use this.
// The other networks renew their own access. Threads does too, until it has lapsed.
const RECONNECT_NOTICE_MS = { instagram: 30 * 86400000, linkedin: 30 * 86400000, threads: 0 };

/** The access notice an account needs: a message key, or null. */
export function accessNoticeKey(account, now) {
  const notice = RECONNECT_NOTICE_MS[account.network];
  const left = Date.parse(account.token_expires_at || '') - now;
  if (notice === undefined || !(left <= notice)) return null;
  return left <= 0 ? 'app.publish.accessEnded' : 'app.publish.accessEnds';
}

const FAILURE_CODES = {
  reconnect: ['token_decrypt_failed', 'token_refresh_failed', 'token_refresh_unavailable', 'auth_removed'],
  disconnected: ['account_disconnected'],
  checkNetwork: ['provider_result_unknown_reconcile_before_retry', 'container_result_unknown_reconcile_before_retry',
    'published_container_requires_reconciliation', 'poll_timeout', 'submission_claim_lost', 'carousel_checkpoint_claim_lost',
    'missing_post_id', 'post_create_missing_id', 'upload_complete_missing_video_id', 'media_publish_failed'],
  media: ['invalid_media', 'unsupported_media_type', 'unsupported_image', 'unsupported_video', 'image_too_large',
    'image_too_large_for_single_append', 'tiktok_photo_format_not_supported', 'media_count_not_supported', 'invalid_carousel',
    'media_processing_failed', 'media_container_failed', 'container_failed', 'instagram_container_failed', 'facebook_video_failed',
    'tiktok_video_failed', 'linkedin_video_failed', 'youtube_processing_failed', 'codec', 'conversion', 'emptyFile', 'invalidFile', 'tooSmall', 'length',
    'file_format_check_failed', 'duration_check_failed', 'frame_rate_check_failed', 'picture_size_check_failed'],
  mediaMissing: ['missing_media', 'media_url_failed', 'invalid_media_url', 'source_media_fetch_failed', 'source_fetch_failed',
    'video_pull_failed', 'photo_pull_failed'],
  caption: ['caption_too_long'],
  unavailable: ['publishing_not_supported', 'network_not_implemented', 'network_unavailable', 'video_destinations_not_open',
    'media_proxy_not_configured'],
  rejected: ['google_post_rejected', 'claim', 'copyright', 'duplicate', 'inappropriate', 'legal', 'termsOfUse', 'trademark',
    'uploaderAccountClosed', 'uploaderAccountSuspended'],
  busy: ['youtube_quota_unavailable'],
  uploadFailed: ['youtube_upload_session_expired', 'upload_session_expired', 'uploadAborted', 'image_init_failed', 'image_upload_failed',
    'media_init_failed', 'media_append_failed', 'media_finalize_failed', 'upload_init_failed', 'upload_init_missing_session_uri',
    'video_init_failed', 'video_upload_failed', 'video_finalize_failed', 'video_upload_timeout', 'video_status_failed'],
  discarded: ['draft_discarded'],
  reviewerRejected: ['approval_rejected'],
};
const failureReasons = new Map(Object.entries(FAILURE_CODES).flatMap(([reason, codes]) => codes.map((code) => [code, reason])));

/** The message key that explains a stored publishing failure. Networks also send free text, so anything unknown gets the general one. */
export function postFailureKey(lastError) {
  const [, code, status] = /^(.*?)(?:_(\d{3}))?$/.exec(String(lastError || '').split(':')[0].trim()) || [];
  const reason = status === '401' ? 'reconnect' : status === '429' ? 'busy' : failureReasons.get(code) || 'general';
  return `app.publish.composer.failure.${reason}`;
}
