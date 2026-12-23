import { rpc, envConfig } from '../packages/db/supabase-client.js';
import { envConfig as r2EnvConfig, isConfigured as r2IsConfigured, presignGetUrl } from '../packages/adapters/r2.js';
import { appRuntimeFlag } from './appRuntime.js';
import { publicErrorCode, publicJobState } from './jobState.js';
import { ownAudioOpen, readMusicJson, validMusicAuthId } from './musicBackend.js';
import {
    MAX_SHOTS, MUSIC_VIDEO_JSON_MAX_BYTES, parseMusicVideoListQuery, parseMusicVideoQuote, parseMusicVideoRedo,
    parseMusicVideoSongQuery, parseMusicVideoSubmit,
} from './musicVideoInput.js';
import { screenMusicVideoText } from './musicVideoScreening.js';
import { measureMusicVideoSong } from './musicVideoSong.js';
import { providerSpendBody, providerSpendLimit } from './providerSpend.js';
import { featurePaused } from './runtimeAdmission.js';
import { retryAfterSeconds } from './rateLimitHeaders.js';
import { isUuid } from './validate.js';

/**
 * Music video routes (ADR-0381). Order for every quote: caller, flag, body, limiter, song or kept text,
 * screening, then the quote RPC. This file is the only caller of the two quote RPCs.
 */
const ERRORS = Object.freeze({
    NOT_FOUND: 404, SONG_NOT_ELIGIBLE: 404,
    INVALID_INPUTS: 400, INVALID_CURSOR: 400,
    INSUFFICIENT_BALANCE: 402,
    ACCOUNT_FROZEN: 403, ACCOUNT_ON_HOLD: 403, AI_DISABLED: 403, LIMIT_TOO_LOW: 403,
    NOT_SETTLED: 409, SOURCE_STILL_RUNNING: 409, REDO_REQUIRED: 409, NOT_REUSABLE: 409, NOT_CANCELLABLE: 409,
    QUOTE_USED: 409, QUOTE_EXPIRED: 409, PRICE_CHANGED: 409, TOO_MANY_OPEN: 409, RENDER_LIMIT: 409,
    IDEMPOTENCY_CONFLICT: 409, NO_BALANCE_ROW: 409,
    LOOK_REQUIRED: 422, PROMPT_REQUIRED: 422,
    RATE_LIMITED: 429,
    NOT_ENABLED: 503, PROVIDER_ADMISSION_PAUSED: 503, INVALID_CREDITS: 503,
});
const PUBLIC = Object.freeze({ INVALID_INPUTS: 'invalid_request', NO_BALANCE_ROW: 'user_not_provisioned',
    NOT_ENABLED: 'music_video_paused', INVALID_CREDITS: 'music_video_paused',
    LIMIT_TOO_LOW: 'generation_limit_too_low' });

const reply = (body, status = 200, headers = {}) => Response.json(body, {
    status, headers: { 'Cache-Control': 'no-store', ...headers },
});
const broken = () => reply({ error: 'temporarily_unavailable' }, 502);
const failed = (event) => { console.error(JSON.stringify({ event: `music_video.${event}` })); return broken(); };
const retryHeader = (seconds) => ({ 'Retry-After': String(retryAfterSeconds(seconds, { max: 600, fallback: 60 })) });
const ordinal = (value) => Number.isInteger(value) && value >= 1 && value <= MAX_SHOTS;

function refused(result) {
    if (result?.code === 'FEATURE_PAUSED') return featurePaused();
    const spend = result?.code === 'PROVIDER_SPEND_LIMIT' ? providerSpendLimit(result) : null;
    if (spend) return reply(providerSpendBody(spend), spend.status, { 'Retry-After': String(spend.retryAfter) });
    if (typeof result?.code !== 'string' || !Object.hasOwn(ERRORS, result.code)) return failed('unexpected_answer');
    const status = ERRORS[result.code];
    return reply({
        error: PUBLIC[result.code] || result.code.toLowerCase(),
        ...(result.code === 'REDO_REQUIRED' && Array.isArray(result.ordinals) ? { ordinals: result.ordinals.filter(ordinal) } : {}),
        ...(result.code === 'PROMPT_REQUIRED' && ordinal(result.ordinal) ? { ordinal: result.ordinal } : {}),
    }, status, status === 429 || status === 503 ? retryHeader(result.retry_after_seconds) : {});
}

const runtime = (deps) => {
    const { env = process.env, dbcfg = envConfig(), call = rpc } = deps;
    return { r2cfg: r2EnvConfig(), measure: measureMusicVideoSong, sign: presignGetUrl, screen: screenMusicVideoText, ...deps,
        env, dbcfg, db: (name, args) => call(name, args, dbcfg) };
};
/** Reading and cancelling paid work stay open when the flag is off. */
function gate(request, deps, { flagged }) {
    const authId = request.headers.get('x-veyrnox-auth-id');
    if (!validMusicAuthId(authId)) return { stop: reply({ error: 'not_authenticated' }, 401) };
    if (flagged && !appRuntimeFlag('musicVideo', deps.env || process.env)) {
        return { stop: reply({ error: 'music_video_unavailable' }, 404) };
    }
    return { authId };
}
/** An address with no handler for this method (405, naming the ones it has) or no handler at all (404). */
export function musicVideoRouteRefusal(request, allow, deps = {}) {
    const caller = gate(request, deps, { flagged: false });
    if (caller.stop) return caller.stop;
    return allow ? reply({ error: 'method_not_allowed' }, 405, { allow }) : reply({ error: 'not_found' }, 404);
}
const unavailable = () => reply({ error: 'feature_unavailable' }, 400);
const configured = ({ dbcfg }) => Boolean(dbcfg.supabaseUrl && dbcfg.serviceRoleKey);
const unconfigured = () => reply({ error: 'gateway_not_configured' }, 503);

async function readBody(request, parse) {
    const decoded = await readMusicJson(request, MUSIC_VIDEO_JSON_MAX_BYTES);
    if (!decoded.ok) return { stop: reply({ error: decoded.error }, decoded.error === 'body_too_large' ? 413 : 400) };
    const input = parse(decoded.value);
    return input.ok ? { input } : { stop: reply({ error: input.error }, 400) };
}

/** One slot of the account's upload window, before any storage read or screening call. */
async function limited({ db }, authId) {
    let rate;
    try { rate = await db('consume_upload_request', { p_auth_id: authId }); } catch { return failed('limiter_failed'); }
    if (rate?.ok === true) return null;
    if (rate?.code === 'RATE_LIMITED') return refused(rate);
    if (rate?.code === 'NOT_FOUND') return reply({ error: 'user_not_provisioned' }, 409);
    return failed('limiter_failed');
}

const LISTEN_SECONDS = 300;

async function measuredSong(run, authId, { versionId, ownAudio }) {
    let source;
    try {
        source = ownAudio ? await run.db('music_video_owned_source', { p_auth_id: authId, p_source_id: versionId })
            : await run.db('music_video_song_source', { p_auth_id: authId, p_version_id: versionId });
    }
    catch { return { stop: failed('song_source_failed') }; }
    if (source?.ok !== true) return { stop: refused(source) };
    if (!r2IsConfigured(run.r2cfg)) return { stop: unconfigured() };
    const measured = await run.measure(source, run.r2cfg);
    if (!measured.ok) {
        return { stop: reply({ error: measured.error }, measured.status, measured.status === 503 ? retryHeader(5) : {}) };
    }
    return { durationMs: measured.durationMs, r2Key: source.r2_key, lyrics: typeof source.lyrics === 'string' ? source.lyrics : null };
}

async function screened(run, text) {
    const answer = await run.screen(text, { env: run.env });
    if (answer?.ok === true) return null;
    if (answer?.error === 'text_refused') {
        return reply({ error: 'text_refused', field: answer.field,
            ...(answer.field === 'shot' ? { ordinal: answer.ordinal } : {}) }, 422);
    }
    return reply({ error: 'screening_unavailable' }, 503, retryHeader(30));
}

function quoteReply(result) {
    if (result?.ok !== true) return refused(result);
    if (!isUuid(result.quote_id || '') || !Number.isSafeInteger(result.total_credits) || !Array.isArray(result.lines)) {
        return failed('unexpected_answer');
    }
    return reply({
        quote_id: result.quote_id, shots: result.shots, shot_credits: result.shot_credits, join_credits: result.join_credits,
        total_credits: result.total_credits, lines: result.lines, balance: result.balance, affordable: result.affordable,
        expires_at: result.expires_at, ...(Array.isArray(result.reused) ? { reused: result.reused } : {}),
    });
}

export async function getMusicVideoSong(request, deps = {}) {
    const caller = gate(request, deps, { flagged: true });
    if (caller.stop) return caller.stop;
    // Said before the id is read, so an app can ask with an empty source_id whether uploads are open, at no cost.
    if (new URL(request.url).searchParams.has('source_id') && !ownAudioOpen(deps.env || process.env)) return unavailable();
    if (new URL(request.url).searchParams.get('source_id') === '') return reply({ error: 'source_id_required' }, 400);
    const input = parseMusicVideoSongQuery(request.url);
    if (!input.ok) return reply({ error: input.error }, 400);
    const run = runtime(deps);
    if (!configured(run)) return unconfigured();
    const busy = await limited(run, caller.authId);
    if (busy) return busy;
    const song = await measuredSong(run, caller.authId, input);
    if (song.stop) return song.stop;
    // An upload has no job asset route, so its owner listens to it through this short-lived link.
    let listen = {};
    if (input.ownAudio) {
        try { listen = { url: (await run.sign(song.r2Key, LISTEN_SECONDS, run.r2cfg)).url }; } catch { return failed('listen_link_failed'); }
    }
    return reply({ duration_ms: song.durationMs, lyrics: song.lyrics, ...listen });
}

export async function postMusicVideoQuote(request, deps = {}) {
    const caller = gate(request, deps, { flagged: true });
    if (caller.stop) return caller.stop;
    const { stop, input } = await readBody(request, parseMusicVideoQuote);
    if (stop) return stop;
    // Uploaded audio, another model, cuts and captions work only while their switches are on. The web hides them; the server enforces it, before
    // any rate slot, song read or screening call, so a refused body costs nothing (ADR-0381 amendment 2026-12-11).
    const env = deps.env || process.env;
    if ((input.ownAudio && !ownAudioOpen(env))
        || (input.cutsMs && !appRuntimeFlag('musicVideoBeats', env))
        || (input.modelId && !appRuntimeFlag('musicVideoModels', env))
        || (input.captions && !appRuntimeFlag('musicVideoCaptions', env))) return unavailable();
    const run = runtime(deps);
    if (!configured(run)) return unconfigured();
    const busy = await limited(run, caller.authId);
    if (busy) return busy;
    const song = await measuredSong(run, caller.authId, input);
    if (song.stop) return song.stop;
    if (input.startMs + input.lengthSeconds * 1000 > song.durationMs) return reply({ error: 'range_outside_song' }, 400);
    const unsafe = await screened(run, { look: input.look, shots: input.shots.map((text, i) => ({ ordinal: i + 1, text })),
        ...(input.captions ? { captions: input.captions.map(({ text }) => text) } : {}) });
    if (unsafe) return unsafe;
    // Cuts and captions name the twelve-argument overload (0666); without them the nine-argument one is called, so a
    // client that sends neither works before that migration is applied.
    const shaped = input.cutsMs || input.captions
        ? { p_cuts_ms: input.cutsMs, p_captions: input.captions, p_caption_style: input.captionStyle } : {};
    try {
        return quoteReply(await run.db('music_video_quote', {
            p_auth_id: caller.authId, p_version_id: input.versionId, p_song_duration_ms: song.durationMs, p_start_ms: input.startMs,
            p_length_seconds: input.lengthSeconds, p_aspect: input.aspect, p_resolution: input.resolution, p_look: input.look, p_shot_prompts: input.shots,
            ...shaped,
            // Needs the quote function that takes a model (not migrated yet). Without it this fails before any charge.
            ...(input.modelId ? { p_shot_model_id: input.modelId } : {}),
        }));
    } catch { return failed('quote_failed'); }
}

/**
 * Kept text is screened here but never sent back: SQL reads it again for the quote. Stored text can only be
 * blanked in between (music_video_quote_immutable), and the quote refuses blank text, so it cannot be swapped.
 */
export async function postMusicVideoRedoQuote(request, deps = {}) {
    const caller = gate(request, deps, { flagged: true });
    if (caller.stop) return caller.stop;
    const { stop, input } = await readBody(request, parseMusicVideoRedo);
    if (stop) return stop;
    const run = runtime(deps);
    if (!configured(run)) return unconfigured();
    const busy = await limited(run, caller.authId);
    if (busy) return busy;
    let kept;
    try { kept = await run.db('music_video_redo_text', { p_auth_id: caller.authId, p_request_id: input.requestId }); }
    catch { return failed('redo_text_failed'); }
    if (kept?.ok !== true) return refused(kept);
    if (kept.own_audio === true && !ownAudioOpen(run.env)) return unavailable();
    if (typeof kept.look !== 'string' || !Array.isArray(kept.shots)) return failed('unexpected_answer');
    if (input.ordinals.some((n) => n > kept.shots.length)) return refused({ code: 'INVALID_INPUTS' });
    const look = input.look ?? kept.look;
    if (!look.trim()) return refused({ code: 'LOOK_REQUIRED' });
    const shots = input.ordinals.map((n) => ({ ordinal: n, text: input.prompts[n] ?? kept.shots[n - 1] }));
    const blank = shots.find(({ text }) => typeof text !== 'string' || !text.trim());
    if (blank) return refused({ code: 'PROMPT_REQUIRED', ordinal: blank.ordinal });
    const unsafe = await screened(run, { look, shots });
    if (unsafe) return unsafe;
    try {
        return quoteReply(await run.db('music_video_redo_quote', {
            p_auth_id: caller.authId, p_request_id: input.requestId, p_ordinals: input.ordinals,
            p_prompts: { ...input.prompts, ...(input.look === undefined ? {} : { look: input.look }) },
        }));
    } catch { return failed('redo_quote_failed'); }
}

export async function postMusicVideoSubmit(request, deps = {}) {
    const caller = gate(request, deps, { flagged: true });
    if (caller.stop) return caller.stop;
    const { stop, input } = await readBody(request, parseMusicVideoSubmit);
    if (stop) return stop;
    const run = runtime(deps);
    if (!configured(run)) return unconfigured();
    // A lost acknowledgement may conceal a committed press. The caller must replay the same idempotency key;
    // this answer never says that nothing was charged.
    const unknown = () => {
        console.error(JSON.stringify({ event: 'music_video.acceptance_unknown' }));
        return reply({ error: 'music_video_acceptance_unknown' }, 503, retryHeader(5));
    };
    let result;
    try {
        result = await run.db('music_video_submit', {
            p_auth_id: caller.authId, p_quote_id: input.quoteId, p_idempotency_key: input.idempotencyKey,
        });
    } catch { return unknown(); }
    if (result?.ok === false && typeof result.code === 'string') return refused(result);
    if (result?.ok !== true || !isUuid(result.request_id || '') || !isUuid(result.join_job_id || '')
        || !Array.isArray(result.shot_job_ids) || !result.shot_job_ids.every((id) => isUuid(id || ''))
        || !Number.isSafeInteger(result.total_credits)) return unknown();
    return reply({
        request_id: result.request_id, shot_job_ids: result.shot_job_ids, join_job_id: result.join_job_id,
        total_credits: result.total_credits, balance_after: result.balance_after,
        ...(result.idempotent ? { idempotent: true } : {}),
    }, result.idempotent ? 200 : 202);
}

/**
 * Ids and facts only: no prompt, no storage key. Amounts are the ledger's, passed through.
 * refunded_credits is the ledger refund, not what can be spent: the part an ended subscription cycle
 * paid for is expired again in the same call.
 */
function publicVideo(video) {
    return {
        id: video.id, idempotency_key: video.idempotency_key, status: video.status, aspect: video.aspect,
        length_seconds: video.length_seconds, song_title: video.song_title ?? null, redo_of: video.redo_of, created_at: video.created_at,
        shots: video.shots.map((shot) => ({
            ordinal: shot.ordinal, job_id: shot.job_id, state: publicJobState(shot.state),
            error_code: publicErrorCode(shot.error_code) ?? null, credits: shot.credits, refunded: shot.refunded, reused: shot.reused,
        })),
        join: { job_id: video.join.job_id, state: publicJobState(video.join.state), refunded: video.join.refunded },
        receipt: video.receipt.map((line) => ({
            kind: line.kind, ordinal: line.ordinal, type: line.type, credits: line.credits, created_at: line.created_at,
        })),
        charged_credits: video.charged_credits, refunded_credits: video.refunded_credits,
        can_cancel: video.can_cancel === true, can_redo: video.can_redo === true,
    };
}

export async function listMusicVideos(request, deps = {}) {
    const caller = gate(request, deps, { flagged: false });
    if (caller.stop) return caller.stop;
    const input = parseMusicVideoListQuery(request.url);
    if (!input.ok) return reply({ error: input.error }, 400);
    const run = runtime(deps);
    if (!configured(run)) return unconfigured();
    try {
        const result = await run.db('music_video_list', { p_auth_id: caller.authId, p_limit: input.limit, p_before: input.before });
        if (result?.ok !== true) return refused(result);
        return reply({ videos: result.videos.map(publicVideo), next_before: result.next_before ?? null });
    } catch { return failed('list_failed'); }
}

/** A request named in the path: caller, id shape, then one owner-scoped RPC. */
async function forRequest(request, { params }, deps, name, answer) {
    const caller = gate(request, deps, { flagged: false });
    if (caller.stop) return caller.stop;
    const { id } = await params;
    if (!isUuid(id || '')) return reply({ error: 'request_id_invalid' }, 400);
    const run = runtime(deps);
    if (!configured(run)) return unconfigured();
    try {
        const result = await run.db(name, { p_auth_id: caller.authId, p_request_id: id });
        return result?.ok === true ? reply(answer(result)) : refused(result);
    } catch { return failed(`${name}_failed`); }
}

export const getMusicVideo = (request, context, deps = {}) =>
    forRequest(request, context, deps, 'music_video_get', (result) => publicVideo(result.video));

export const cancelMusicVideo = (request, context, deps = {}) =>
    forRequest(request, context, deps, 'music_video_cancel', (result) => ({
        cancelled: true, replayed: result.idempotent === true, refunded: result.refunded, still_running: result.still_running,
    }));
