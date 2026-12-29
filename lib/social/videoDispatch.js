import { rpc } from '../../packages/db/supabase-client.js';
import { instagramVideoStep, facebookVideoStep, submitTiktokVideo, videoProviderFetch } from '../../packages/adapters/social/videoPublishing.js';
import { xVideoStep, linkedinVideoStep } from '../../packages/adapters/social/videoUpload.js';
import { presignGetUrl } from '../../packages/adapters/r2.js';
import { checkPublishStatus } from '../../packages/adapters/social/tiktok.js';
import { createMediaProxyToken } from './mediaProxyToken.js';
import { UPLOADED_VIDEO_NETWORKS, videoDestinationEnabled } from './networks.js';

const SOURCE_URL_SECONDS = 900;
// One sweep starts uploads only this long, so a batch of large videos cannot outlast its claims. The rest wait a minute without using an attempt.
export const START_UPLOADS_MS = 2 * 60 * 1000;
const nextCheck = () => new Date(Date.now() + 60000).toISOString();
async function mark(target, cfg) {
    if (target.provider_state?.submission_started) throw new Error('provider_result_unknown_reconcile_before_retry');
    const result = await rpc('mark_social_provider_submission', { p_target_id: target.target_id, p_claim_key: target.claim_key, p_network: target.network }, cfg);
    if (!result?.ok) throw new Error('submission_claim_lost');
}

// Claims supply actor-owned source keys. Nothing in a handoff URL selects a
// provider account or bypasses the existing explicit post/schedule request.
export async function dispatchNativeVideo(target, token, ctx) {
    if (target.media?.length > 1) return { ok: false, error: 'media_count_not_supported' };
    const state = target.provider_state || {};
    if (!videoDestinationEnabled(target.network, ctx.env) && !state.submission_started && !state.post_id && !state.video_id && !state.publish_id) return { ok: false, error: 'video_destinations_not_open' };
    if (target.mime_type !== 'video/mp4' || !Number.isSafeInteger(Number(target.size_bytes)) || Number(target.size_bytes) < 1 || Number(target.size_bytes) > 100 * 1024 * 1024) return { ok: false, error: 'unsupported_video' };
    const authorize = ctx.authorizeDispatch || (async () => {});
    const beforePublish = async () => { await authorize(); await mark(target, ctx.cfg); };
    const input = { externalAccountId: target.external_account_id, caption: target.text_override || target.global_text || '', mediaType: 'video', state };
    if (UPLOADED_VIDEO_NETWORKS.has(target.network)) {
        if (!state.upload_id) {
            if (Date.now() > ctx.startUploadsBefore) return { inProgress: true, providerState: state, nextCheckAt: nextCheck() };
            await authorize();
        }
        const { url } = await presignGetUrl(target.r2_key, SOURCE_URL_SECONDS, ctx.r2cfg);
        const step = target.network === 'twitter' ? xVideoStep : linkedinVideoStep;
        return step(token, { ...input, mediaUrl: url, sizeBytes: Number(target.size_bytes) }, fetch, beforePublish);
    }
    let host;
    try { host = new URL(ctx.publicHost); } catch { return { ok: false, error: 'media_proxy_not_configured' }; }
    if (host.protocol !== 'https:' || host.username || host.password || host.port || host.hash || typeof ctx.mediaProxySecret !== 'string' || !ctx.mediaProxySecret.trim()) return { ok: false, error: 'media_proxy_not_configured' };
    if (!state.container_id && !state.post_id && !state.video_id && !state.publish_id) await authorize();
    // Covers the bounded two-hour processing window and TikTok's full hour
    // to fetch the video after initialization. No redirect to an R2 host.
    const proxy = await createMediaProxyToken({ r2Key: target.r2_key, expiresInSeconds: 2 * 3600 + 60 }, ctx.mediaProxySecret);
    const mediaUrl = new URL(`/media/social/${proxy}`, host).toString();
    const pulled = { ...input, mediaUrl };
    if (target.network === 'instagram') return instagramVideoStep(token, pulled, fetch, beforePublish);
    if (target.network === 'facebook') return facebookVideoStep(token, pulled, fetch, beforePublish);
    if (target.network !== 'tiktok') return { ok: false, error: 'network_not_implemented' };
    if (state.publish_id) {
        if (typeof state.publish_id !== 'string' || !/^[A-Za-z0-9_:.\-/]{1,200}$/.test(state.publish_id)) return { ok: false, error: 'invalid_publish_id' };
        const started = Date.parse(state.started_at || '');
        if (!Number.isFinite(started) || Date.now() - started > 2 * 60 * 60 * 1000 || started > Date.now() + 60000) return { ok: false, error: 'poll_timeout' };
        const status = await checkPublishStatus(token, state.publish_id, videoProviderFetch(fetch)).catch(() => { throw new Error('tiktok_status_failed'); });
        if (['PUBLISH_COMPLETE', 'SEND_TO_USER_INBOX'].includes(status.status)) return { ok: true, delivered: true, platformPostId: state.publish_id, platformPostUrl: null };
        if (status.status === 'FAILED') return { ok: false, error: 'tiktok_video_failed' };
        if (!['PROCESSING_DOWNLOAD', 'PROCESSING_UPLOAD', 'PROCESSING'].includes(status.status)) return { ok: false, error: 'invalid_publish_status' };
        return { inProgress: true, providerState: state, nextCheckAt: nextCheck() };
    }
    await beforePublish();
    const { publishId } = await submitTiktokVideo(token, pulled);
    return { inProgress: true, providerState: { submission_started: true, publish_id: publishId, started_at: new Date().toISOString() }, nextCheckAt: nextCheck() };
}
