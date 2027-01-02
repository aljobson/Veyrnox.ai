import { submitJob } from '../packages/adapters/fal.js';
import { submitTask as submitCrunTask } from '../packages/adapters/crun.js';
import { rpc as realRpc } from '../packages/db/supabase-client.js';
import { presignGetUrl, getObject, putObject, deleteObject, listObjects } from '../packages/adapters/r2.js';
import { crunCallbackUrl } from './crunCallback.js';
import { readFilmMasterBytes } from './filmMasterBytes.js';
import { sliceMp3 } from './mp3Slice.js';
import { sliceWav } from './wavSlice.js';
import { MUSIC_VIDEO_MP3_MAX_BYTES } from './musicVideoSong.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// The purchase flow admits MP3 and WAV songs up to this size (lib/musicVideoSong.js); the finisher must accept the same.
const MAX_SONG_BYTES = MUSIC_VIDEO_MP3_MAX_BYTES;
const SONG_READ_MS = 30000;
const SONG_TYPES = { 'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mpeg', 'audio/wav': 'audio/wav' };
const missing = (error) => ['PGRST202', '42883'].includes(error?.body?.code || error?.code);


const toBase64 = (bytes) => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
};

/**
 * The finishing pass needs the song itself: Concat's export of the muted shots came out silent on the first live
 * purchase, so the assembly's own audio cannot be trusted as the lip sync audio (ADR-0381 amendment).
 * Returns { cut, mime } (exactly the segment the video uses), { defer } to retry, or { unusable }.
 */
async function songAudio(song, readSong) {
    const usable = song && typeof song.r2_key === 'string' && Object.hasOwn(SONG_TYPES, song.mime_type)
        && Number.isSafeInteger(Number(song.size_bytes)) && Number(song.size_bytes) > 0 && Number(song.size_bytes) <= MAX_SONG_BYTES
        && Number.isFinite(Number(song.start_ms)) && Number(song.start_ms) >= 0
        && Number.isFinite(Number(song.seconds)) && Number(song.seconds) > 0 && Number(song.seconds) <= 600;
    if (!usable) return { unusable: true };
    let bytes;
    // A confirmed missing object never comes back, so it refunds; any other failure may be transient and retries.
    try { bytes = await readSong(song.r2_key, Number(song.size_bytes)); }
    catch (error) { return error?.status === 404 ? { unusable: true } : { defer: true }; }
    const mime = SONG_TYPES[song.mime_type];
    const slice = mime === 'audio/wav' ? sliceWav : sliceMp3;
    const cut = slice(bytes, Number(song.start_ms) / 1000, Number(song.seconds));
    return cut ? { cut, mime } : { unusable: true };
}

const STAGE_PREFIX = 'music-video/lip-sync-audio';

// Crun fetches the staged cut within its 15 minute link and an unanswered submit is refunded after 30 minutes, so a
// day-old object is never needed again (ADR-0381 amendment).
export const STAGED_AUDIO_MAX_AGE_MS = 24 * 3600 * 1000;
const STAGED_KEY_RE = /^music-video\/lip-sync-audio\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp3|wav)$/i;
const REAP_PAGE = 200;
const REAP_MAX_PAGES = 5;

/**
 * Deletes staged lip sync audio cuts older than a day. Idempotent (a missing object is a no-op) and best effort: the
 * next run retries anything left. It lists R2 directly, so it needs no table, migration or binding. Listing costs one
 * request, so it runs only in the first five minutes of each hour.
 */
export async function reapStagedLipSyncAudio(env, deps = {}) {
    const now = deps.now ? deps.now() : Date.now();
    if (!deps.force && new Date(now).getUTCMinutes() >= 5) return { skipped: 'not_due' };
    if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) return { skipped: 'not_configured' };
    const r2cfg = {
        accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucket: env.R2_BUCKET,
        jurisdiction: env.R2_JURISDICTION || undefined,
    };
    const list = deps.list || ((token) => listObjects(`${STAGE_PREFIX}/`, r2cfg, { maxKeys: REAP_PAGE, continuationToken: token }));
    const remove = deps.remove || ((key) => deleteObject(key, r2cfg));
    let deleted = 0, failed = 0, token;
    for (let page = 0; page < REAP_MAX_PAGES; page++) {
        const out = await list(token);
        if (!out?.ok) return { deleted, failed, error: 'list_failed' };
        for (const object of out.objects) {
            if (!STAGED_KEY_RE.test(object.key) || now - object.lastModified.getTime() < STAGED_AUDIO_MAX_AGE_MS) continue;
            try { (await remove(object.key))?.ok === false ? failed++ : deleted++; } catch { failed++; }
        }
        token = out.nextToken;
        if (!token) break;
    }
    return { deleted, failed };
}

/** Vidu Lip Sync on Crun is preferred while Crun is configured; fal's latentsync is the fallback (ADR-0381 amendment). */
async function submitToCrun(env, deps, claim, videoUrl, song, r2cfg) {
    const ext = song.mime === 'audio/wav' ? 'wav' : 'mp3';
    const key = `${STAGE_PREFIX}/${claim.job_id}.${ext}`;
    let audio;
    try {
        // Crun fetches links, so the cut is stored for this one job. Nothing is spent until the submit below.
        const staged = await (deps.stageAudio || ((k, bytes, mime) => putObject(k, bytes, mime, r2cfg)))(key, song.cut, song.mime);
        if (!staged?.ok) return { fallback: true };
        audio = await (deps.signGet || ((k, config) => presignGetUrl(k, 900, config)))(key, r2cfg);
    } catch { return { fallback: true }; }
    try {
        const answer = await (deps.submitCrun || submitCrunTask)({
            job_id: claim.job_id, provider_endpoint: 'crun:vidu/lip-sync',
            inputs: { video_url: videoUrl, audio_url: audio.url },
        }, { apiKey: env.CRUN_API_KEY, callbackUrl: await crunCallbackUrl(claim.job_id, env) });
        if (answer?.ok) return { accepted: answer.providerJobId };
        // Only a definite refusal leaves Crun; anything unknown might already be paid for there.
        if (answer?.outcome === 'rejected') {
            // Crun refused, so nothing will fetch the staged cut. Best effort: a miss only leaves a small object.
            try { await (deps.deleteStaged || ((k) => deleteObject(k, r2cfg)))(key); } catch { /* left for a later sweep */ }
            // A 505 is refunded and never sent to a second supplier, like every other 505 (ADR-0381 amendment).
            if (answer.scope === 'route' && answer.bodyCode === 505) return { refused: answer.errorCode };
            return { fallback: true };
        }
        return { unknown: true };
    } catch { return { unknown: true }; }
}

/**
 * Music Video owns this pass. It is intentionally not a client-selectable tool:
 * the prepaid final job is claimed only after the private assembly is stored.
 */
export async function runMusicVideoLipSync(env, deps = {}) {
    const cfg = { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY };
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { skipped: 'not_configured' };
    const rpc = (name, args) => deps.rpc ? deps.rpc(name, args) : realRpc(name, args, cfg);
    try {
        const settled = await rpc('music_video_settle_lip_sync', { p_limit: 25 });
        if (missing(settled)) return { skipped: 'migration_missing' };
        if (!env.FAL_KEY || !env.PUBLIC_HOST || !env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID
            || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) return { settled, started: 0 };
        const claim = await rpc('claim_music_video_lip_sync', {});
        if (missing(claim)) return { skipped: 'migration_missing' };
        if (!claim) return { settled, started: 0 };
        if (!UUID_RE.test(claim.job_id) || !UUID_RE.test(claim.attempt_token)
            || claim.endpoint !== 'fal-ai/latentsync' || typeof claim.r2_key !== 'string') {
            await rpc('record_music_video_lip_sync', {
                p_job_id: claim.job_id, p_attempt_token: claim.attempt_token,
                p_outcome: 'REJECTED', p_provider_job_id: null, p_failure_code: 'dispatch_payload_invalid',
            });
            return { settled, started: 0, failed: 1 };
        }
        const r2cfg = {
            accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucket: env.R2_BUCKET,
            jurisdiction: env.R2_JURISDICTION || undefined,
        };
        let url;
        try { url = (await (deps.signGet || ((key, config) => presignGetUrl(key, 900, config)))(claim.r2_key, r2cfg)).url; }
        catch {
            await rpc('record_music_video_lip_sync', {
                p_job_id: claim.job_id, p_attempt_token: claim.attempt_token,
                p_outcome: 'DEFERRED', p_provider_job_id: null, p_failure_code: 'source_signing_unavailable',
            });
            return { settled, started: 0, held: true };
        }
        // An older claim has no song: keep its previous inputs rather than failing every job.
        let audioUrl = url;
        let cutSong = null;
        if (Object.hasOwn(claim, 'song')) { // null = the song is gone: refund, never the assembly's silence
            const readSong = deps.readSong || (async (key, size) => {
                // One signal bounds the request, the headers and the body, so a stall defers before the claim expires.
                const signal = AbortSignal.timeout(SONG_READ_MS);
                const object = await (deps.getObject || getObject)(key, r2cfg, { signal });
                if (!object?.ok) {
                    const status = Number(/^R2 GET (\d{3})$/.exec(object?.error)?.[1]);
                    throw Object.assign(new Error('song_read_failed'), { status });
                }
                return await readFilmMasterBytes(object.response.body, size, signal, MAX_SONG_BYTES);
            });
            const song = await songAudio(claim.song, readSong);
            if (song.defer || song.unusable) {
                const code = song.defer ? 'song_read_unavailable' : 'song_audio_unusable';
                await rpc('record_music_video_lip_sync', {
                    p_job_id: claim.job_id, p_attempt_token: claim.attempt_token,
                    p_outcome: song.defer ? 'DEFERRED' : 'REJECTED', p_provider_job_id: null, p_failure_code: code,
                });
                return song.defer ? { settled, started: 0, held: true } : { settled, started: 1, failed: 1 };
            }
            cutSong = song;
            audioUrl = `data:${song.mime};base64,${toBase64(song.cut)}`;
        }
        if (cutSong && env.CRUN_ENABLED === 'true' && env.CRUN_API_KEY) {
            const viaCrun = await submitToCrun(env, deps, claim, url, cutSong, r2cfg);
            if (viaCrun.accepted || viaCrun.unknown || viaCrun.refused) {
                const accepted = !!viaCrun.accepted;
                const crunRecorded = await rpc('record_music_video_lip_sync', {
                    p_job_id: claim.job_id, p_attempt_token: claim.attempt_token,
                    p_outcome: accepted ? 'ACCEPTED' : viaCrun.refused ? 'REJECTED' : 'UNKNOWN',
                    p_provider_job_id: accepted ? viaCrun.accepted : null,
                    p_failure_code: accepted ? null : viaCrun.refused || 'provider_outcome_unknown',
                    p_supplier: 'crun',
                });
                if (!crunRecorded?.ok) return { settled, started: 1, failed: 1 };
                return { settled, started: 1, failed: accepted ? 0 : 1 };
            }
        }
        let answer;
        try {
            answer = await (deps.submit || submitJob)({
                job_id: claim.job_id, provider_endpoint: claim.endpoint,
                // The video is the owned assembly; the audio is the exact song segment it was cut to
                // (its own sound was lost in the join, ADR-0381 amendment). Without a song, the old pairing.
                inputs: { video_url: url, audio_url: audioUrl },
            }, {
                falKey: env.FAL_KEY,
                webhookBaseUrl: new URL('/api/webhook/fal', env.PUBLIC_HOST).toString(),
                sanitisedSubmission: true,
            });
        } catch { answer = { ok: false, outcome: 'unknown' }; }
        const outcome = answer?.ok ? 'ACCEPTED' : answer?.outcome === 'rejected' ? 'REJECTED' : 'UNKNOWN';
        const recorded = await rpc('record_music_video_lip_sync', {
            p_job_id: claim.job_id, p_attempt_token: claim.attempt_token, p_outcome: outcome,
            p_provider_job_id: outcome === 'ACCEPTED' ? answer.providerJobId : null,
            p_failure_code: outcome === 'REJECTED' ? 'provider_submit_failed'
                : outcome === 'UNKNOWN' ? 'provider_outcome_unknown' : null,
        });
        if (!recorded?.ok) return { settled, started: 1, failed: 1 };
        return { settled, started: 1, failed: outcome === 'ACCEPTED' ? 0 : 1 };
    } catch (error) {
        if (missing(error)) return { skipped: 'migration_missing' };
        throw error;
    }
}
