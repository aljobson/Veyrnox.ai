import { accountReadLimit } from '../../../../lib/accountReadLimit.js';
import { isCreditAmount } from '../../../../lib/creditAmount.js';
import { readMusicJson, validMusicAuthId } from '../../../../lib/musicBackend.js';
import { ownVoiceFailure, ownVoiceLengthOk, parseOwnVoiceDelete, parseOwnVoiceMutation } from '../../../../lib/ownVoices.js';
import { ownVoicesEnabled } from '../../../../lib/ownVoiceSource.js';
import { OWN_VOICE_MODEL } from '../../../../lib/privateModelIds.js';
import { inspectStoredSource } from '../../../../lib/resolveSource.js';
import { socialPostWriteLimit } from '../../../../lib/socialPostWriteLimit.js';
import { envConfig as r2EnvConfig, isConfigured as r2IsConfigured, presignGetUrl, presignPutUrl } from '../../../../packages/adapters/r2.js';
import { envConfig, rpc, select } from '../../../../packages/db/supabase-client.js';

const PREVIEW_SECONDS = 300;
const UPLOAD_SECONDS = 900;
// The file may still be fine after these, so the person can retry. Anything else means it never will be.
const RETRYABLE = new Set(['internal', 'source_unreadable', 'source_not_found']);
const BODY_LIMIT = 4096;
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

// Removing a recording is withdrawing consent, so listing and removing work with the switch off.
function context(request, { needsSwitch = true } = {}) {
    const authId = request.headers.get('x-veyrnox-auth-id');
    if (!validMusicAuthId(authId)) return { error: reply({ error: 'not_authenticated' }, 401) };
    if (needsSwitch && !ownVoicesEnabled()) return { error: reply({ error: 'own_voices_unavailable' }, 404) };
    const cfg = envConfig(), r2cfg = r2EnvConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !r2IsConfigured(r2cfg)) return { error: reply({ error: 'gateway_not_configured' }, 503) };
    return { authId, cfg, r2cfg };
}

const refuse = result => { const { error, status } = ownVoiceFailure(result); return reply({ error }, status); };
const readVoices = (ctx, id) => rpc('own_voice_read', { p_auth_id: ctx.authId, ...(id ? { p_id: id } : {}) }, ctx.cfg);

async function project(voice, r2cfg) {
    const { r2_key: key, ...safe } = voice;
    return { ...safe, preview_url: (await presignGetUrl(key, PREVIEW_SECONDS, r2cfg)).url };
}

/** The price shown on the page. Null while the catalog row is inactive. */
async function readOffer(cfg) {
    const rows = await select('model_catalog', { columns: 'id,credits_5s', filter: `id=eq.${OWN_VOICE_MODEL}&active=eq.true` }, cfg);
    const row = rows?.[0];
    return row && isCreditAmount(row.credits_5s) ? { model_id: row.id, credits: row.credits_5s } : null;
}

export async function GET(request) {
    const ctx = context(request, { needsSwitch: false });
    if (ctx.error) return ctx.error;
    const limited = await accountReadLimit(ctx.authId, ctx.cfg);
    if (limited) return limited;
    try {
        const [result, offer] = await Promise.all([readVoices(ctx), ownVoicesEnabled() ? readOffer(ctx.cfg) : null]);
        if (!result?.ok) return refuse(result);
        return reply({ voices: await Promise.all(result.voices.map(voice => project(voice, ctx.r2cfg))), offer });
    } catch (error) {
        console.error('[own-voices] read failed:', error?.message);
        return reply({ error: 'voices_unavailable' }, 502);
    }
}

async function reserve(ctx, input) {
    const result = await rpc('own_voice_reserve', {
        p_auth_id: ctx.authId, p_id: crypto.randomUUID(), p_name: input.name, p_mime_type: input.contentType,
        p_size: input.sizeBytes, p_consent_version: input.consentVersion, p_idempotency_key: input.idempotencyKey,
    }, ctx.cfg);
    if (!result?.ok) return refuse(result);
    if (result.status === 'ready') return replyVoice(ctx, result.id);
    const signed = await presignPutUrl(result.r2_key, input.contentType, UPLOAD_SECONDS, ctx.r2cfg, input.sizeBytes);
    return reply({ id: result.id, upload_url: signed.url, content_type: signed.contentType, headers: signed.headers, idempotent: result.idempotent === true },
        result.idempotent ? 200 : 201);
}

async function replyVoice(ctx, id) {
    const voice = (await readVoices(ctx, id))?.voices?.[0];
    return voice ? reply({ voice: await project(voice, ctx.r2cfg) }) : reply({ error: 'voice_not_found' }, 404);
}

async function complete(ctx, id) {
    const voice = (await readVoices(ctx, id))?.voices?.[0];
    if (!voice) return reply({ error: 'voice_not_found' }, 404);
    if (voice.status === 'ready') return reply({ voice: await project(voice, ctx.r2cfg) });
    const inspected = await inspectStoredSource(voice.r2_key, { contentType: voice.mime_type, field: 'audio_url' }, ctx.r2cfg);
    if (!inspected.ok) {
        // A bad file must not hold one of the three places.
        if (!RETRYABLE.has(inspected.error)) await rpc('own_voice_remove', { p_auth_id: ctx.authId, p_id: id }, ctx.cfg);
        return reply({ error: inspected.error }, inspected.error === 'internal' ? 502 : 400);
    }
    if (!ownVoiceLengthOk(inspected.seconds)) {
        await rpc('own_voice_remove', { p_auth_id: ctx.authId, p_id: id }, ctx.cfg);
        return reply({ error: 'voice_duration_invalid' }, 400);
    }
    const result = await rpc('own_voice_complete', { p_auth_id: ctx.authId, p_id: id, p_duration_seconds: inspected.seconds }, ctx.cfg);
    return result?.ok ? replyVoice(ctx, id) : refuse(result);
}

export async function POST(request) {
    const ctx = context(request);
    if (ctx.error) return ctx.error;
    const body = await readMusicJson(request, BODY_LIMIT);
    if (!body.ok) return reply({ error: body.error }, body.error === 'body_too_large' ? 413 : 400);
    const input = parseOwnVoiceMutation(body.value);
    if (!input.ok) return reply({ error: input.error }, 400);
    const limited = await socialPostWriteLimit(ctx.authId, ctx.cfg);
    if (limited) return limited;
    try {
        return input.action === 'reserve' ? await reserve(ctx, input) : await complete(ctx, input.id);
    } catch (error) {
        console.error('[own-voices] save failed:', error?.message);
        return reply({ error: 'voices_unavailable' }, 502);
    }
}

export async function DELETE(request) {
    const ctx = context(request, { needsSwitch: false });
    if (ctx.error) return ctx.error;
    const body = await readMusicJson(request, BODY_LIMIT);
    if (!body.ok) return reply({ error: body.error }, body.error === 'body_too_large' ? 413 : 400);
    const input = parseOwnVoiceDelete(body.value);
    if (!input.ok) return reply({ error: input.error }, 400);
    const limited = await socialPostWriteLimit(ctx.authId, ctx.cfg);
    if (limited) return limited;
    try {
        const result = await rpc('own_voice_remove', { p_auth_id: ctx.authId, p_id: input.id }, ctx.cfg);
        return result?.ok ? reply({ ok: true }) : refuse(result);
    } catch (error) {
        console.error('[own-voices] remove failed:', error?.message);
        return reply({ error: 'voices_unavailable' }, 502);
    }
}
