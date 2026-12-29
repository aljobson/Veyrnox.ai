import { carouselMediaError, dispatchCarousel } from './social/carouselDispatch.js';
import { admitPublishTarget } from './runtimeAdmission.js';
import { isTextPost } from './social/textPost.js';
/**
 * The publish-sweep: the five-minute Worker cron claims due
 * social_post_targets (ADR-0061 §2.6) and dispatches each to its network
 * adapter. Claim/complete are two separate RPC round trips (packages/db/
 * schema/supabase/0156, extended by 0161) rather than one in-process
 * transaction — Workers cannot hold a Postgres connection open across a
 * slow provider call, so the claim commits first and the result is
 * reported back after.
 *
 * Multi-step adapters return { inProgress, providerState, nextCheckAt }.
 * This includes Meta carousels, TikTok status and YouTube uploads. Progress
 * is checkpointed before the next v2 claim, without increasing the failure
 * counter for routine continuations (0161, 0395; ADR-0262).
 *
 * Any other network fails its target immediately with a named error
 * rather than being silently dropped, so it surfaces in
 * social_post_targets.last_error instead of hanging as "pending" forever.
 */
import { tokenNearExpiry, rotateCoreToken } from './socialPublishTokens.js';
import { HOLD_CHECKED_VIDEO_NETWORKS, NATIVE_VIDEO_NETWORKS } from './social/networks.js';
import { dispatchNativeVideo, START_UPLOADS_MS } from './social/videoDispatch.js';
import { rpc } from '../packages/db/supabase-client.js';
import { decryptToken, encryptToken } from './social/tokenCrypto.js';
import { unwrapTiktokToken } from './social/tiktokReviewTokens.js';
import { presignGetUrl, isConfigured as r2IsConfigured } from '../packages/adapters/r2.js';
import { createMediaProxyToken } from './social/mediaProxyToken.js';
import { EXTENDED_ADAPTERS } from './social/extendedAdapters.js';
import { renewExtendedToken } from './social/extendedTokens.js';
import { publishImageStep as publishInstagram } from '../packages/adapters/social/instagram.js';
import { publishPost as publishLinkedin } from '../packages/adapters/social/linkedin.js';
import { publishPost as publishX } from '../packages/adapters/social/twitter.js';
import { submitMediaUploadPost, checkPublishStatus as checkTiktokStatus } from '../packages/adapters/social/tiktok.js';
import {
    youtubeConfig, refreshAccessToken as refreshYoutubeToken, initResumableUpload, probeUploadOffset, uploadChunk,
    checkProcessingStatus as checkYoutubeProcessing,
} from '../packages/adapters/social/youtube.js';
export const BATCH = 25;
const MEDIA_URL_TTL_SECONDS = 900;
const TIKTOK_POLL_INTERVAL_MS = 30_000;
const YOUTUBE_UPLOAD_RETRY_MS = 5_000;
const YOUTUBE_PROCESSING_POLL_MS = 60_000;
const TIKTOK_MAX_POLL_MS = 2 * 60 * 60 * 1000; // 2h — photo posts should settle in minutes
const YOUTUBE_MAX_POLL_MS = 24 * 60 * 60 * 1000; // 24h — a large video at a slow chunk rate needs real headroom
const TOKEN_REFRESH_BUFFER_MS = 10 * 60 * 1000;
function inMs(ms) {
    return new Date(Date.now() + ms).toISOString();
}

const QUOTA_RESET_BUFFER_MS = 5 * 60 * 1000;
// Each fresh upload session spends a unit of the daily quota, so a session
// that keeps dying fails the post instead of restarting for ever.
const YOUTUBE_MAX_SESSION_RESTARTS = 2;
const PACIFIC_CLOCK = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** When the daily YouTube upload quota next resets: midnight Pacific Time,
 * the day consume_youtube_upload_quota counts on (0181), plus a few minutes
 * so the sweep isn't racing the rollover. On the two days a year the clocks
 * change this is an hour out; an early wake-up just defers again. */
export function nextYoutubeQuotaReset(now = new Date()) {
    const clock = Object.fromEntries(PACIFIC_CLOCK.formatToParts(now).map((p) => [p.type, Number(p.value)]));
    const sinceMidnightMs = ((clock.hour * 60 + clock.minute) * 60 + clock.second) * 1000;
    return new Date(now.getTime() + 24 * 60 * 60 * 1000 - sinceMidnightMs + QUOTA_RESET_BUFFER_MS).toISOString();
}

/** True once a continuation has run longer than its network's own outer
 * bound — a safeguard against a provider that never settles, not a normal
 * path. Falls through complete_social_post_target's existing attempts/
 * backoff logic exactly like any other failure. */
function pollTimedOut(providerState, maxMs) {
    return providerState?.started_at && Date.now() - Date.parse(providerState.started_at) > maxMs;
}

/**
 * The core networks publish in one call and had no "submission started" marker,
 * so a timeout after the provider had accepted the post, or a report that
 * failed, sent the post again on the next attempt or on the stale reclaim
 * (audit 2026-10-09, S-03). Same rule as the extended networks now: the row is
 * marked (0260 lets the function take these networks) immediately before the
 * publishing call, and a row already marked is never sent again and ends as a
 * result to reconcile, not a retry. The adapters throw plain errors, so a
 * definite refusal and a lost connection look the same here; a duplicate post
 * is the worse outcome, so both stop.
 *
 * The mark comes after the hold check, never before it: a hold check that
 * fails for a transient reason has sent nothing, and a mark left behind by it
 * would turn the next attempt into a reconcile and fail a post that was never
 * sent.
 * @returns {null|{ok:false, error:string}} null when the publish may go ahead
 */
function checkCoreSubmission(target) {
    if ((target.provider_state || {}).submission_started) return { ok: false, error: 'provider_result_unknown_reconcile_before_retry' };
    return null;
}

/** Hold check first, then the submission mark, right before the provider call. */
async function authorizeThenMark(target, network, ctx) {
    await authorizeDispatch(target, ctx);
    const marked = await rpc('mark_social_provider_submission', { p_target_id: target.target_id, p_claim_key: target.claim_key,
        p_network: network }, ctx.cfg);
    if (!marked?.ok) throw new Error('submission_claim_lost');
}

// Continuations: Threads container status/permalink reads are status-only; threads_publish publishes.
// TikTok publish_id polling is status-only. YouTube processing and offset probes are status-only;
// uploadChunk can finish a public upload and needs authorization. Facebook, Pinterest, Bluesky,
// GMB, Instagram, LinkedIn and X publish on first dispatch; GMB processing and stored results
// only reconcile. Twitch cannot publish. Authorize steps, including continuations, not claim status.
const DISPATCHERS = {
    ...Object.fromEntries(['facebook', 'pinterest', 'bluesky', 'gmb'].map((network) => [network, async (target, accessToken, mediaUrl, ctx) => {
        const state = target.provider_state || {};
        if (state.result) {
            if (network === 'gmb' && state.result.processing) {
                if (pollTimedOut(state, 2 * 60 * 60 * 1000)) return { ok: false, error: 'poll_timeout' };
                const status = await EXTENDED_ADAPTERS.gmb.checkPost(accessToken, state.result.platformPostId);
                return status.processing ? { inProgress: true, providerState: state, nextCheckAt: inMs(60000) } : status;
            }
            return { ok: true, ...state.result };
        }
        if (state.submission_started) return { ok: false, error: 'provider_result_unknown_reconcile_before_retry' };
        const result = await EXTENDED_ADAPTERS[network].publishPost(accessToken, {
            externalAccountId: target.external_account_id, caption: target.text_override || target.global_text || '',
            mediaType: target.media_type, media: target.carouselMedia, mediaUrl, targetId: target.target_id,
        }, fetch, () => authorizeThenMark(target, network, ctx));
        return { inProgress: true, providerState: { submission_started: true, result, started_at: new Date().toISOString() }, nextCheckAt: inMs(5000) };
    }])),
    threads: async (target, accessToken, _mediaUrl, ctx) => {
        if (!ctx.publicHost || !ctx.mediaProxySecret) return { ok: false, error: 'media_proxy_not_configured' };
        let mediaUrl;
        if (target.media_type !== 'text' && !target.provider_state?.container_id && !target.provider_state?.post_id) {
            const token = await createMediaProxyToken({ r2Key: target.r2_key }, ctx.mediaProxySecret);
            mediaUrl = new URL(`/media/social/${token}`, ctx.publicHost).toString();
        }
        return EXTENDED_ADAPTERS.threads.publishStep(accessToken, {
            externalAccountId: target.external_account_id, caption: target.text_override || target.global_text || '',
            mediaType: target.media_type, mediaUrl, state: target.provider_state || {},
        }, fetch, () => authorizeThenMark(target, 'threads', ctx));
    },
    twitch: async () => ({ ok: false, error: 'publishing_not_supported' }),
    instagram: async (target, accessToken, mediaUrl, ctx) => {
        const guard = checkCoreSubmission(target);
        if (guard) return guard;
        const result = await publishInstagram(accessToken, {
            externalAccountId: target.external_account_id,
            caption: target.text_override || target.global_text || '',
            mediaType: target.media_type,
            mediaUrl, media: target.carouselMedia,
            state: target.provider_state || {},
        }, fetch, () => authorizeThenMark(target, 'instagram', ctx));
        return result;
    },
    linkedin: async (target, accessToken, mediaUrl, ctx) => {
        const guard = checkCoreSubmission(target);
        if (guard) return guard;
        const result = await publishLinkedin(accessToken, {
            externalAccountId: target.external_account_id,
            caption: target.text_override || target.global_text || '',
            mediaType: target.media_type,
            mediaUrl, media: target.carouselMedia,
        }, fetch, () => authorizeThenMark(target, 'linkedin', ctx));
        return { ok: true, platformPostId: result.platformPostId, platformPostUrl: result.platformPostUrl };
    },
    // No username field reaches the claim row (only the numeric
    // external_account_id does) — publishPost falls back to X's own
    // handle-agnostic i/web/status/ permalink form when it's absent.
    twitter: async (target, accessToken, mediaUrl, ctx) => {
        const guard = checkCoreSubmission(target);
        if (guard) return guard;
        const result = await publishX(accessToken, {
            caption: target.text_override || target.global_text || '',
            mediaType: target.media_type,
            mediaUrl, media: target.carouselMedia,
        }, fetch, () => authorizeThenMark(target, 'twitter', ctx));
        return { ok: true, platformPostId: result.platformPostId, platformPostUrl: result.platformPostUrl };
    },

    // MEDIA_UPLOAD only (see packages/adapters/social/tiktok.js's own
    // header) — a "delivered" success means content reached the
    // creator's TikTok inbox, not that it's publicly live.
    tiktok: async (target, accessToken, mediaUrl, ctx) => {
        const state = target.provider_state || {};
        if (state.publish_id) {
            if (pollTimedOut(state, TIKTOK_MAX_POLL_MS)) return { ok: false, error: 'poll_timeout' };
            const status = await checkTiktokStatus(accessToken, state.publish_id);
            if (status.status === 'PUBLISH_COMPLETE' || status.status === 'SEND_TO_USER_INBOX') {
                return { ok: true, delivered: true, platformPostId: state.publish_id, platformPostUrl: null };
            }
            if (status.status === 'FAILED') {
                return { ok: false, error: status.failReason || 'tiktok_publish_failed' };
            }
            return { inProgress: true, providerState: state, nextCheckAt: inMs(TIKTOK_POLL_INTERVAL_MS) };
        }
        const guard = checkCoreSubmission(target);
        if (guard) return guard;
        if (!['image/jpeg', 'image/webp'].includes(target.mime_type)) return { ok: false, error: 'tiktok_photo_format_not_supported' };
        const token = await createMediaProxyToken({ r2Key: target.r2_key }, ctx.mediaProxySecret);
        const photoUrl = new URL(`/media/social/${token}`, ctx.publicHost).toString();
        await authorizeThenMark(target, 'tiktok', ctx);
        const { publishId } = await submitMediaUploadPost(accessToken, {
            photoUrl, photoUrls: target.carouselMedia?.map(item => item.mediaUrl), caption: target.text_override || target.global_text || '',
        });
        return {
            inProgress: true,
            providerState: { submission_started: true, publish_id: publishId, started_at: new Date().toISOString() },
            nextCheckAt: inMs(TIKTOK_POLL_INTERVAL_MS),
        };
    },

    // Resumable upload, one chunk per tick — see packages/adapters/social/
    // youtube.js's own header. provider_state.phase distinguishes an
    // in-progress byte upload from the post-upload processing wait.
    youtube: async (target, accessToken, mediaUrl, ctx) => {
        const state = target.provider_state || {};
        const visibility = state.youtube_visibility === undefined ? 'public' : state.youtube_visibility;
        if (!['private', 'unlisted', 'public'].includes(visibility)) return { ok: false, error: 'invalid_youtube_visibility' };
        const visibilityState = state.youtube_visibility !== undefined ? { youtube_visibility: visibility } : {};

        if (state.phase === 'processing') {
            if (pollTimedOut(state, YOUTUBE_MAX_POLL_MS)) return { ok: false, error: 'poll_timeout' };
            const status = await checkYoutubeProcessing(accessToken, state.video_id);
            if (status.processingStatus === 'succeeded') {
                return {
                    ok: true, platformPostId: state.video_id,
                    platformPostUrl: `https://www.youtube.com/watch?v=${state.video_id}`,
                };
            }
            if (status.processingStatus === 'failed' || status.uploadStatus === 'failed' || status.uploadStatus === 'rejected') {
                return { ok: false, error: status.failureReason || status.rejectionReason || 'youtube_processing_failed' };
            }
            return { inProgress: true, providerState: state, nextCheckAt: inMs(YOUTUBE_PROCESSING_POLL_MS) };
        }

        if (state.phase === 'uploading' && state.session_uri) {
            if (pollTimedOut(state, YOUTUBE_MAX_POLL_MS)) return { ok: false, error: 'poll_timeout' };
            let probe;
            try {
                // Reconciles against what the session actually has — a
                // prior tick's PUT may have landed even if the Worker died
                // before we recorded it.
                probe = await probeUploadOffset(state.session_uri, state.total_bytes, accessToken);
            } catch (err) {
                if (err && err.code === 'UPLOAD_SESSION_EXPIRED') {
                    // If the final publishing chunk was already attempted, a
                    // 404/410 can mean YouTube finalized and closed the session
                    // before we recorded phase='processing' — never start a
                    // duplicate upload without reconciling first.
                    if (state.submission_started) {
                        return { ok: false, error: 'provider_result_unknown_reconcile_before_retry' };
                    }
                    // The session URI is permanently dead (Google docs: a
                    // 404/410 here never recovers) — clearing provider_state
                    // makes the next tick fall through to "first dispatch"
                    // below and open a fresh session, rather than burning
                    // the 3-attempt retry budget re-probing a URI that can
                    // never succeed.
                    const restarts = (state.restarts || 0) + 1;
                    if (restarts > YOUTUBE_MAX_SESSION_RESTARTS) return { ok: false, error: 'youtube_upload_session_expired' };
                    return { inProgress: true, providerState: { ...visibilityState, restarts }, nextCheckAt: inMs(YOUTUBE_UPLOAD_RETRY_MS) };
                }
                throw err;
            }
            if (probe.done) {
                return {
                    inProgress: true,
                    providerState: { ...visibilityState, submission_started: true, phase: 'processing', video_id: probe.videoId, started_at: state.started_at },
                    nextCheckAt: inMs(YOUTUBE_PROCESSING_POLL_MS),
                };
            }
            const startByte = probe.bytesConfirmed;
            const endByte = Math.min(startByte + ctx.youtubeChunkBytes - 1, state.total_bytes - 1);
            const isFinalChunk = endByte === state.total_bytes - 1;
            await authorizeDispatch(target, ctx);
            const { url: chunkMediaUrl } = await presignGetUrl(target.r2_key, MEDIA_URL_TTL_SECONDS, ctx.r2cfg);
            if (isFinalChunk && !state.submission_started) {
                await authorizeThenMark(target, 'youtube', ctx);
            } else {
                await authorizeDispatch(target, ctx);
            }
            const result = await uploadChunk(state.session_uri, {
                mediaUrl: chunkMediaUrl, startByte, endByte, totalBytes: state.total_bytes, mimeType: state.mime_type, accessToken,
            });
            if (result.done) {
                return {
                    inProgress: true,
                    providerState: { ...visibilityState, submission_started: true, phase: 'processing', video_id: result.videoId, started_at: state.started_at },
                    nextCheckAt: inMs(YOUTUBE_PROCESSING_POLL_MS),
                };
            }
            return {
                inProgress: true,
                providerState: { ...state, bytes_confirmed: result.bytesConfirmed },
                nextCheckAt: inMs(YOUTUBE_UPLOAD_RETRY_MS),
            };
        }

        // First dispatch: the daily videos.insert quota (0161) is only
        // spent here — every later chunk PUT and status poll is free.
        // Exhaustion is deferred, not failed: it resets at midnight Pacific and
        // has nothing to do with whether THIS post is postable, so it must
        // not burn the same 3-attempt budget a genuine per-post failure
        // would (that budget exhausts in ~15 minutes — every post queued
        // behind an exhausted quota would otherwise fail permanently long
        // before the quota actually resets).
        const quota = await rpc('consume_youtube_upload_quota', {}, ctx.cfg);
        const restarts = { ...visibilityState, ...(state.restarts ? { restarts: state.restarts } : {}) };
        if (quota && quota.code === 'QUOTA_EXHAUSTED') {
            return { inProgress: true, providerState: restarts, nextCheckAt: nextYoutubeQuotaReset() };
        }
        // Anything else is not a full quota; let the normal retry budget handle it.
        if (!quota || quota.ok !== true) return { ok: false, error: 'youtube_quota_unavailable' };
        const { sessionUri } = await initResumableUpload(accessToken, {
            title: target.text_override || target.global_text || '',
            description: target.text_override || target.global_text || '',
            privacyStatus: visibility,
            mimeType: target.mime_type,
            totalBytes: target.size_bytes,
        });
        return {
            inProgress: true,
            providerState: {
                phase: 'uploading', session_uri: sessionUri, total_bytes: target.size_bytes,
                mime_type: target.mime_type, bytes_confirmed: 0, started_at: new Date().toISOString(), ...restarts,
            },
            nextCheckAt: inMs(YOUTUBE_UPLOAD_RETRY_MS),
        };
    },
};

/**
 * @param {{cfg: {supabaseUrl:string, serviceRoleKey:string}, cryptoCfg: {raw: Uint8Array}|null,
 *   r2cfg: object, publicHost?: string, mediaProxySecret?: string, youtubeChunkBytes?: number}} deps
 * @returns {Promise<{ok:boolean, skipped?:string, claimed?:number, published?:number, failed?:number, errors?:number, claimLost?:number}>}
 */
export async function runPublishSweep({ cfg, cryptoCfg, r2cfg, publicHost, mediaProxySecret, youtubeChunkBytes, env = process.env }) {
    if (!cfg?.supabaseUrl || !cfg.serviceRoleKey || !cryptoCfg || !r2IsConfigured(r2cfg)) {
        return { ok: false, skipped: 'not_configured' };
    }

    let rows;
    try {
        if (env.SOCIAL_HOLD_CHECKS_ENABLED === 'true') {
            try {
                const zero = '00000000-0000-0000-0000-000000000000';
                const probe = await rpc('authorize_social_target_dispatch', { p_target_id: zero, p_claim_key: zero }, cfg);
                if (probe?.ok !== false || !probe.code) throw new Error('hold_checks_probe_invalid');
            } catch (err) {
                if (err?.status !== 404 || err?.body?.code !== 'PGRST202') throw err;
                console.error('[publish-sweep] missing authorize_social_target_dispatch; no targets claimed');
                return { ok: false, error: 'hold_checks_unavailable', claimed: 0 };
            }
        }
        let claimed;
        try { claimed = await rpc('claim_due_social_post_targets_v2', { p_limit: BATCH }, cfg); }
        catch (err) {
            if (err?.body?.code !== 'PGRST202') throw err;
            claimed = await rpc('claim_due_social_post_targets', { p_limit: BATCH }, cfg);
        }
        rows = Array.isArray(claimed) ? claimed : [];
    } catch (err) {
        console.error('[publish-sweep] claim failed:', err && err.message);
        return { ok: false, error: 'claim_failed' };
    }

    const ctx = { cfg, r2cfg, env, publicHost, startUploadsBefore: Date.now() + START_UPLOADS_MS, mediaProxySecret, youtubeChunkBytes: youtubeChunkBytes || 8 * 1024 * 1024 };
    // claimLost is reported only when it happens, so the usual shape is unchanged.
    const out = { claimed: rows.length, published: 0, failed: 0, errors: 0 };
    for (const target of rows) {
        let outcome;
        try {
            outcome = await dispatch(target, cryptoCfg, r2cfg, ctx);
        } catch (err) {
            if (err?.code === 'feature_paused') { out.paused = (out.paused || 0) + 1; continue; }
            if (holdCheckRequired(target, env) && ['MEDIA_HELD', 'MEDIA_EVIDENCE_HELD', 'MEDIA_REMOVED', 'MEDIA_SCANNING', 'CLAIM_LOST', 'HOLD_CHECK_UNAVAILABLE'].includes(err?.code)) {
                out.deferred = (out.deferred || 0) + 1;
                continue;
            }
            outcome = { ok: false, error: (err && err.message) || 'dispatch_failed' };
        }
        // 0168 returns a claim_key with each row and refuses a report whose
        // key no longer matches (CLAIM_LOST). Sent only when the claim
        // returned one, so this also runs against the pre-0168 functions.
        const claim = target.claim_key ? { p_claim_key: target.claim_key } : {};
        try {
            let res;
            if (outcome.inProgress) {
                res = await rpc('report_social_post_progress', {
                    p_target_id: target.target_id,
                    p_provider_state: outcome.providerState,
                    p_next_check_at: outcome.nextCheckAt,
                    ...claim,
                }, cfg);
                // Not published or failed yet — no counter to bump.
            } else {
                res = await rpc('complete_social_post_target', {
                    p_target_id: target.target_id,
                    p_ok: outcome.ok,
                    p_platform_post_id: outcome.platformPostId || null,
                    p_platform_post_url: outcome.platformPostUrl || null,
                    p_error: outcome.ok ? null : outcome.error,
                    p_delivered: !!outcome.delivered,
                    ...claim,
                }, cfg);
            }
            if (res && res.code === 'CLAIM_LOST') {
                // Another sweep reclaimed this target (or the account was
                // disconnected); its report is the one that counts.
                out.claimLost = (out.claimLost || 0) + 1;
                console.error('[publish-sweep] claim lost for target', target.target_id);
            } else if (!outcome.inProgress) {
                if (outcome.ok) out.published += 1; else out.failed += 1;
            }
        } catch (err) {
            // The target is left 'publishing'; claim's stale-reclaim backstop
            // (15 minutes) picks it up again rather than double-reporting here.
            out.errors += 1;
            console.error('[publish-sweep] report failed for target', target.target_id, err && err.message);
        }
    }
    return { ok: true, ...out };
}

async function dispatch(claimed, cryptoCfg, r2cfg, ctx) {
    const isText = isTextPost(claimed);
    const target = isText ? { ...claimed, media_type: 'text' } : claimed;
    const paused = await admitPublishTarget(target, ctx.cfg);
    if (paused) throw Object.assign(new Error(paused.error), { code: paused.error, status: paused.status });
    const handler = DISPATCHERS[target.network];
    if (!handler) return { ok: false, error: 'network_not_implemented' };
    if (!isText && (!target.media_type || !target.r2_key)) return { ok: false, error: 'missing_media' };
    if (!isText && target.media !== undefined && (!Array.isArray(target.media) || !target.media.length)) return { ok: false, error: 'missing_media' };
    if (target.media?.length > 1) {
        const invalid = carouselMediaError(target.network, target.media);
        if (invalid) return { ok: false, error: invalid };
    }

    let accessToken;
    try {
        accessToken = await decryptToken(target.network === 'tiktok' ? unwrapTiktokToken(target.access_token_enc) : target.access_token_enc, cryptoCfg);
    } catch {
        return { ok: false, error: 'token_decrypt_failed' };
    }

    if (EXTENDED_ADAPTERS[target.network]) {
        try { accessToken = await renewExtendedToken(target, accessToken, { cfg: ctx.cfg, cryptoCfg, env: ctx.env }); }
        catch { return { ok: false, error: 'token_refresh_failed' }; }
    }

    // A YouTube upload can span many ticks and easily outlive Google's
    // ~1h access token — nothing dispatched before this needed a
    // mid-flight refresh, since every prior network finishes in one tick.
    if (target.network === 'youtube' && target.token_expires_at
        && Date.parse(target.token_expires_at) - Date.now() < TOKEN_REFRESH_BUFFER_MS && target.refresh_token_enc) {
        try {
            const refreshToken = await decryptToken(target.refresh_token_enc, cryptoCfg);
            const refreshed = await refreshYoutubeToken(youtubeConfig(), refreshToken);
            accessToken = refreshed.accessToken;
            const accessTokenEnc = await encryptToken(refreshed.accessToken, cryptoCfg);
            await rpc('update_social_account_token', {
                p_account_id: target.account_id,
                p_access_token_enc: accessTokenEnc,
                p_token_expires_at: refreshed.expiresAt,
            }, ctx.cfg);
        } catch (err) {
            return { ok: false, error: 'token_refresh_failed' };
        }
    }

    // X access tokens last about two hours and TikTok's a day; neither was refreshed on this path
    // (audit 2026-10-09, S-04). Both rotate the refresh token on use, so the stored pair is replaced
    // only when it still matches what was read; a sweep that lost that race reports and tries again.
    if ((target.network === 'twitter' || target.network === 'tiktok') && target.refresh_token_enc && tokenNearExpiry(target)) {
        try { accessToken = await rotateCoreToken(target, { cfg: ctx.cfg, cryptoCfg, env: ctx.env }); }
        catch (err) { return { ok: false, error: err && err.message === 'token_refresh_unavailable' ? 'token_refresh_unavailable' : 'token_refresh_failed' }; }
    }

    if (target.media?.length > 1) {
        return dispatchCarousel(target, accessToken, ctx, handler, () => authorizeDispatch(target, ctx),
            () => authorizeThenMark(target, target.network, ctx));
    }
    if (target.media_type === 'video' && NATIVE_VIDEO_NETWORKS.has(target.network)) {
        return dispatchNativeVideo(target, accessToken, { ...ctx, authorizeDispatch: () => authorizeDispatch(target, ctx) });
    }
    const state = target.provider_state || {};
    const statusOnly = (target.network === 'threads' && (state.container_id || state.post_id))
        || (target.network === 'instagram' && state.container_id)
        || (target.network === 'tiktok' && state.publish_id)
        || (target.network === 'youtube' && ['processing', 'uploading'].includes(state.phase))
        || state.result || state.submission_started;
    if (statusOnly) return handler(target, accessToken, undefined, ctx);
    await authorizeDispatch(target, ctx);
    if (isText) return handler(target, accessToken, undefined, ctx);
    let mediaUrl;
    try {
        ({ url: mediaUrl } = await presignGetUrl(target.r2_key, MEDIA_URL_TTL_SECONDS, r2cfg));
    } catch {
        return { ok: false, error: 'media_url_failed' };
    }

    return handler(target, accessToken, mediaUrl, ctx);
}

const holdCheckRequired = (target, env) => env.SOCIAL_HOLD_CHECKS_ENABLED === 'true'
    || (HOLD_CHECKED_VIDEO_NETWORKS.has(target.network) && [target, ...(target.media || [])].some(item => item.media_type === 'video'));

async function authorizeDispatch(target, ctx) {
    // Apply 0289 before enabling this gate; Worker deployment can precede migrations.
    if (!holdCheckRequired(target, ctx.env)) return;
    let result;
    try {
        result = await rpc('authorize_social_target_dispatch', {
            p_target_id: target.target_id, p_claim_key: target.claim_key,
        }, ctx.cfg);
    } catch (err) {
        if (err?.status !== 404 || err?.body?.code !== 'PGRST202') throw err;
        if (!ctx.holdCheckMissingLogged) console.error('[publish-sweep] missing authorize_social_target_dispatch; dispatch deferred');
        ctx.holdCheckMissingLogged = true;
        throw Object.assign(err, { code: 'HOLD_CHECK_UNAVAILABLE' });
    }
    if (result?.ok !== true) throw Object.assign(new Error('dispatch_authorization_refused'), { code: result?.code });
}
