import { retryAfterSeconds } from '../../../../../lib/rateLimitHeaders.js';
import { PRICE_UNAVAILABLE } from '../../../../../lib/creditAmount.js';
import { rpc, select, envConfig } from '../../../../../packages/db/supabase-client.js';
import { publishFalDispatchWakeup } from '../../../../../lib/falDispatchWakeup.js';
import { publishCrunDispatchWakeup } from '../../../../../lib/crunDispatchWakeup.js';
import {
    MUSIC_BEAT_MODEL_ID, MUSIC_CRUN_CONTRACT, MUSIC_CRUN_JSON_MAX_BYTES,
    musicBeatAiEnabled, musicGenerationEnabled, musicRpcStatus, parseMusicGeneration, publicMusicError,
    readMusicJson, validMusicAuthId,
} from '../../../../../lib/musicBackend.js';

const reply = (body, status = 200, headers = {}) => Response.json(body, {
    status, headers: { 'Cache-Control': 'no-store', ...headers },
});

/** Atomically consume a quote, debit two units, and enqueue two fal jobs. */
export async function POST(request) {
    const authId = request.headers.get('x-veyrnox-auth-id');
    if (!validMusicAuthId(authId)) return reply({ error: 'not_authenticated' }, 401);
    if (!musicGenerationEnabled()) return reply({ error: 'music_unavailable' }, 404);

    const decoded = await readMusicJson(request, MUSIC_CRUN_JSON_MAX_BYTES);
    if (!decoded.ok) return reply({ error: decoded.error }, decoded.error === 'body_too_large' ? 413 : 400);
    const input = parseMusicGeneration(decoded.value);
    if (!input.ok) return reply({ error: input.error }, 400);

    const cfg = envConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return reply({ error: 'gateway_not_configured' }, 503);
    if (!musicBeatAiEnabled() || input.providerContract) {
        try {
            const users = await select('users', { columns: 'id', filter: `auth_id=eq.${encodeURIComponent(authId)}`, limit: 1 }, cfg);
            if (!Array.isArray(users)) throw new Error('invalid_guard_read');
            const userId = users[0]?.id;
            if (users.length && !validMusicAuthId(userId)) throw new Error('invalid_guard_user');
            const quotes = userId ? await select('music_generation_quotes', {
                columns: input.confirmedCredits !== undefined
                    ? 'model_id,consumed_at,provider_contract,charged_credits'
                    : input.providerContract ? 'model_id,consumed_at,provider_contract' : 'model_id,consumed_at',
                filter: `id=eq.${encodeURIComponent(input.quoteId)}&user_id=eq.${encodeURIComponent(userId)}`,
                limit: 1,
            }, cfg) : [];
            if (!Array.isArray(quotes)) throw new Error('invalid_guard_read');
            // This read can race the original transaction. Keep the receipt/key on
            // refusal; a consumed quote must reach the atomic replay path below.
            const quote = quotes?.[0];
            if (input.providerContract && quote?.provider_contract !== input.providerContract) {
                return reply({ error: 'quote_stale' }, 409);
            }
            if (input.confirmedCredits !== undefined && quote?.charged_credits !== input.confirmedCredits) {
                // A daily-free quote is a real 0; a quote that holds no whole number has no price to confirm.
                if (quote && !(Number.isSafeInteger(quote.charged_credits) && quote.charged_credits >= 0)) {
                    return reply({ error: PRICE_UNAVAILABLE }, 503);
                }
                return reply({
                    error: 'credit_confirmation_mismatch',
                    confirmed_credits: input.confirmedCredits,
                    expected_credits: Number.isSafeInteger(quote?.charged_credits) ? quote.charged_credits : null,
                }, 409);
            }
            if (!musicBeatAiEnabled() && quote?.model_id === MUSIC_BEAT_MODEL_ID && quote.consumed_at === null) {
                return reply({ error: 'beat_ai_unavailable' }, 503, { 'Retry-After': '60' });
            }
        } catch {
            console.error('[music/generations] beat quote guard unavailable');
            // The model is unknown and the client chooses the key, so every key fails closed.
            return reply({ error: 'temporarily_unavailable' }, 502);
        }
    }
    let result;
    try {
        result = await rpc('music_submit_pair', {
            p_auth_id: authId,
            p_quote_id: input.quoteId,
            p_idempotency_key: input.idempotencyKey,
        }, cfg);
    } catch (error) {
        // A lost acknowledgement may conceal a committed track. The caller must
        // replay the same idempotency key; never run a fallback debit here.
        console.error('[music/generations] track admission failed:', error?.message);
        return reply({ error: 'pair_acceptance_unknown' }, 503);
    }
    if (!result?.ok) {
        const unavailable = result?.code === 'MUSIC_UNAVAILABLE';
        const status = unavailable ? 503 : musicRpcStatus(result?.code);
        const headers = status === 429 || status === 503
            ? { 'Retry-After': String(retryAfterSeconds(result?.retry_after_seconds, { max: 600, fallback: 60 })) }
            : {};
        return reply({ error: unavailable ? 'music_unavailable' : publicMusicError(result?.code) }, status, headers);
    }

    const publishWakeup = result.provider_contract === 'crun-suno-v1'
        ? publishCrunDispatchWakeup : publishFalDispatchWakeup;
    // Preserve the existing fal replay wake-up: its fenced claim is a safe way
    // to recover a lost queue publish. Crun replays with a known contract need
    // no wake-up because its minute backstop owns recovery.
    const jobsToWake = result.idempotent && result.provider_contract === 'crun-suno-v1' ? [] : result.job_ids || [];
    for (const jobId of jobsToWake) {
        try { publishWakeup(jobId); }
        catch { console.error('[music/generations] dispatch wakeup unavailable:', jobId); }
    }
    return reply({
        generation_id: result.request_id,
        state: result.state,
        candidates: (result.job_ids || []).map((jobId, index, jobs) => ({
            ordinal: index + 1, label: jobs.length === 1 ? 'Track' : index === 0 ? 'A' : 'B', job_id: jobId, state: 'queued',
        })),
        balance_after: result.balance_after,
        ...(result.idempotent ? { idempotent: true } : {}),
    }, result.idempotent ? 200 : 202);
}
