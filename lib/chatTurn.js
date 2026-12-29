import { retryAfterSeconds } from './rateLimitHeaders.js';
import { CHAT_STORED_REPLY_MAX as MAX_STORED_REPLY, hasChatContent } from './chatLimits.js';
import { readAccountLanguage } from './accountLanguage.js';
import { hasRuntimeReplay } from './runtimeReplay.js';
import { isFeatureKilled } from './runtimeSwitchCache.js';
import { featurePaused } from './runtimeAdmission.js';
/**
 * One chat turn (ADR-0067): check, debit, stream, then finish or refund.
 *
 *   1. rate check, then chat_turn_context (who owns the thread, which model, the history)
 *   2. the model must be an active text row of provider openrouter-chat; its Credits per reply is the price
 *   3. ledger_debit creates the job (kind 'chat'); job_submitted moves it to SUBMITTED
 *   4. stream the reply to the browser as server-sent events
 *   5. finish, exactly one of:
 *        text produced, stream complete or user stopped -> chat_complete_turn, job STORED, charged
 *        the same, but the messages cannot be stored    -> chat_settle_unsaved_turn, job STORED, charged, nothing stored
 *        text produced, provider cut off                -> chat_complete_turn 'error', then ledger_refund
 *        nothing produced (any reason)                  -> job_failed, then ledger_refund, nothing stored
 *
 * Web search on a row whose engine is 'capped' runs our own search first, before step 3: a failed or empty search is a typed
 * refusal with nothing charged. The plugin engine is unchanged.
 *
 * A reply that reached the user is charged whether or not it could be stored (ADR-0067 amendment 9): deleting the
 * chat does not undo the charge. Only when the database gives no answer at all (an outage, or the isolate cut after
 * a disconnect) does the job stay SUBMITTED, and sweep_stuck_jobs refunds it after 120 minutes: the safe direction
 * for the user. Every dependency is injected so the money paths are tested with fakes.
 */

import { rpc as realRpc, select as realSelect } from '../packages/db/supabase-client.js';
import { streamChat as realStream, completeChat as realComplete, ChatProviderError } from '../packages/adapters/openrouterChat.js';
import { STORED_SEND_UNKNOWN, findStoredSend, storedImageInputs, resolveAttachments } from './chatAttachments.js';
import { SearchError } from '../packages/adapters/exa.js';
import { resolveChatSearch, searchChatWeb } from './chatSearch.js';
import { crunChatRoute, withFallback } from './chatSupplier.js';
import { streamCrunChat as realCrunStream } from '../packages/adapters/crunChat.js';
import { runResearch, RESEARCH } from './chatResearch.js';
import { readEarlierMedia, readStudioOffer, studioOfferFor } from './chatStudioOffer.js';
import { resolveUploadedSource, resolveAssetSource } from './resolveSource.js';
import { freeAllowanceOn, takeFreeJobDetailed } from './freeJob.js';
import { isClosedSend } from './chatSendClose.js';
import { providerSpendBody, providerSpendError, providerSpendLimit } from './providerSpend.js';
import { envConfig as r2EnvConfig } from '../packages/adapters/r2.js';
import {
    MAX_HISTORY_CHARS, RATE_LIMIT_PER_WINDOW, RATE_WINDOW_SECONDS,
    agentModeInstruction, buildMessages, chatApiKey, isLongText, replyBudget, replyPrice, searchContextBlock, selectChatModels, sourcesFromResults, sourcesMarkdown, sseFrame, webEngine,
    validateTurn, MODEL_ID_RE, UUID_RE, researchEnabled, researchSettings, editorOnlyModel,
} from './chat.js';

const PROVIDER = 'openrouter-chat';
// The reply ceiling. 90 seconds covers the 1,024-token default at any plausible speed; a row with a larger cap
// (Thinking, 8,192) gets 20 ms more per extra token, about 50 tokens a second, so our own ceiling does not cut a
// reply that is merely long (audit 2026-10-09, M-04). Research has its own (ADR-0070).
const PROVIDER_TIMEOUT_MS = 90_000;
const CEILING_MS_PER_EXTRA_TOKEN = 20;
const DEFAULT_CEILING_TOKENS = 1024;
export const turnCeilingMs = (maxTokens) => PROVIDER_TIMEOUT_MS
    + Math.max(0, (Number(maxTokens) || DEFAULT_CEILING_TOKENS) - DEFAULT_CEILING_TOKENS) * CEILING_MS_PER_EXTRA_TOKEN;
// A reply stopped before its first character is refunded in full while the provider still bills the thinking it did
// (audit 2026-10-09, M-05). The balance never moves, so this bounds it instead: so many such endings per rolling day,
// then the next send is refused until the day turns. Counted in the database (0258) from the jobs those endings leave.
export const STOPS_BEFORE_TEXT_PER_DAY = 20;
// chat_complete_turn's answers that mean this turn's messages cannot be stored: the chat is gone, or the text is refused.
const UNSAVED_CODES = new Set(['THREAD_NOT_FOUND', 'INVALID_REPLY', 'INVALID_TEXT']);
const ERROR_CODE_RE = /^[a-z0-9_]{1,64}$/;
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

function limited(r) {
    const retry = retryAfterSeconds(r.retry_after_seconds, { max: 600, fallback: RATE_WINDOW_SECONDS });
    return json({ error: 'rate_limited', limit: r.limit, count: r.count, retry_after_seconds: retry }, 429, { 'Retry-After': String(retry) });
}

/**
 * @param {{authId:string, threadId:string, body:unknown, signal?:AbortSignal, cfg:object,
 *          waitUntil?:((work:Promise<unknown>)=>void)|null, env?:Record<string,string|undefined>,
 *          deps?:{rpc?:Function, select?:Function, stream?:Function, resolveImage?:Function, search?:Function}}} args
 * @returns {Promise<Response>} JSON for a refusal, text/event-stream for a started turn
 */
export async function runChatTurn({ authId, threadId, body, signal, waitUntil, cfg, env = process.env, deps = {} }) {
    const rpc = deps.rpc || realRpc;
    const select = deps.select || realSelect;
    const stream = deps.stream || realStream;
    const crunStream = deps.crunStream || realCrunStream;
    const search = deps.search || ((args) => searchChatWeb({ ...args, env }));
    const searchConfig = resolveChatSearch(env);
    const complete = deps.complete || realComplete;
    const resolveImage = deps.resolveImage || ((a, k) => resolveUploadedSource(a, k, r2EnvConfig()));
    const resolveAsset = deps.resolveAsset || ((a, id) => resolveAssetSource(a, id, r2EnvConfig(), cfg));

    if (!UUID_RE.test(threadId || '')) return json({ error: 'thread_not_found' }, 404);
    const turn = validateTurn(body);
    if (!turn.ok) return json({ error: turn.error }, 400);
    const apiKey = chatApiKey(env);
    if (!apiKey) return json({ error: 'gateway_not_configured' }, 503);
    if (await (deps.isFeatureKilled || isFeatureKilled)('chat', cfg) && !await hasRuntimeReplay(authId, turn.key, cfg, select)) return featurePaused();

    // Cheap early 429, before anything else is read. Fails closed, like generations.
    // ADR-0327: an override may lower the limit; the same number goes to admission below.
    let effectiveLimit = RATE_LIMIT_PER_WINDOW;
    try {
        const rl = await rpc('check_generation_rate_limit', {
            p_auth_id: authId, p_limit_per_window: RATE_LIMIT_PER_WINDOW, p_window_seconds: RATE_WINDOW_SECONDS,
        }, cfg);
        if (!rl || typeof rl.ok !== 'boolean') return json({ error: 'rate_check_unavailable' }, 503);
        if (rl.ok === false) {
            if (rl.code === 'RATE_LIMITED') return limited(rl);
            if (rl.code === 'USER_NOT_FOUND') return json({ error: 'user_not_provisioned' }, 409);
            if (rl.code === 'AI_DISABLED') return json({ error: 'ai_disabled' }, 403); // ADR-0327
            return json({ error: rl.code ? String(rl.code).toLowerCase() : 'rate_check_failed' }, 400);
        }
        const granted = Number(rl.limit);
        if (Number.isInteger(granted) && granted >= 1 && granted < RATE_LIMIT_PER_WINDOW) effectiveLimit = granted;
    } catch (err) {
        console.error('[chat] rate check errored:', err && err.message);
        return json({ error: 'rate_check_unavailable' }, 503);
    }

    let ctx;
    try {
        ctx = await rpc('chat_turn_context', { p_auth_id: authId, p_thread_id: threadId, p_history_chars: MAX_HISTORY_CHARS }, cfg);
    } catch (err) {
        console.error('[chat] context failed:', err && err.message);
        return json({ error: 'context_failed' }, 502);
    }
    if (!ctx || ctx.ok !== true) return json({ error: 'thread_not_found' }, 404);
    // A canon-bound client names the exact prompt it expects this turn to use. Compare it with the
    // same context snapshot passed to the provider, before attachments, search, supplier admission,
    // or the ledger can spend anything. A concurrent PATCH after this read cannot alter this turn:
    // `buildMessages` below uses this immutable `ctx.system_prompt` value.
    if (turn.expectedSystemPrompt !== undefined && ctx.system_prompt !== turn.expectedSystemPrompt) {
        return json({ error: 'instructions_unavailable' }, 409);
    }

    // A send already admitted under this key (a retry after a dropped connection) is answered from its job, by the
    // ledger's replay, before anything that could refuse a fresh send: the stop limit, the images (the sweeper removes a
    // finished job's uploads), the balance, the search and the free allowance. Each of those refusals reads to a client as
    // "never charged" and invites a second, charged send (ADR-0068 amendment 4). A lookup that fails says so and charges
    // nothing; it never falls through to checks that could refuse a send already paid for.
    const storedSend = await findStoredSend(select, ctx.user_id, turn.key, cfg);
    if (storedSend === STORED_SEND_UNKNOWN) return json({ error: 'replay_check_unavailable' }, 503, { 'Retry-After': '5' });

    // So many replies stopped before their first character in a rolling day, and the next send waits for the day to
    // turn (M-05). A database from before 0258 has no such function: that errors, and the send goes on as before.
    if (!storedSend) try {
        const stops = await rpc('chat_stops_before_text', { p_user_id: ctx.user_id }, cfg);
        if (Number(stops) >= STOPS_BEFORE_TEXT_PER_DAY) return json({ error: 'stop_limit' }, 429);
    } catch (err) {
        console.error('[chat] stop count errored, send allowed:', err && err.message);
    }

    let model;
    try {
        if (!MODEL_ID_RE.test(ctx.model_id || '')) return json({ error: 'model_unavailable' }, 409);
        const rows = await selectChatModels(select, {
            columns: 'id,provider,provider_endpoint,modality,credits_5s,gated_flag,active,chat_max_reply_tokens,chat_reasoning_effort,'
                + 'chat_thinking_effort,chat_thinking_max_reply_tokens,chat_thinking_extra_credits,chat_web_extra_credits,chat_web_engine,chat_images_extra_credits,chat_long_text_extra_credits'
                // Asked for only when the flag is on, so a Worker running before migration 0205 never queries it.
                + (freeAllowanceOn(env) ? ',free_allowance_per_day' : '')
                // Research columns only when it is on: before migration 0208 a Worker must not query them. With it off a
                // research turn finds no offer on the row and is refused as option_unavailable.
                + (researchEnabled(env) ? ',chat_research_extra_credits,chat_research_write_max_tokens,chat_research_search_model' : ''),
            filter: `id=eq.${encodeURIComponent(ctx.model_id)}`,
        }, cfg);
        model = Array.isArray(rows) && rows[0];
    } catch (err) {
        console.error('[chat] catalog lookup failed:', err && err.message);
        return json({ error: 'catalog_lookup_failed' }, 502);
    }
    if (!model || !model.active || model.modality !== 'text' || model.provider !== PROVIDER || editorOnlyModel(model.id)) return json({ error: 'model_unavailable' }, 409);
    if (model.gated_flag) return json({ error: 'model_gated' }, 402);
    const assetIds = turn.assets || [];
    // A message over the standard length is priced with the row's long-message extra, set here from the text, never by the caller.
    const longText = isLongText(turn.text);
    const price = replyPrice(model, { ...turn.options, images: turn.attachments.length + assetIds.length > 0, longText });
    if (!price.ok) return json({ error: price.error }, 409);
    const aboveCeiling = !storedSend && turn.maxChargeCredits !== undefined && price.credits > turn.maxChargeCredits;
    const priceChanged = () => json({ error: 'price_changed', expected_credits: price.credits, max_charge_credits: turn.maxChargeCredits }, 409);
    const mayUseFree = freeAllowanceOn(env) && Number(model.free_allowance_per_day) > 0 && price.credits === Number(model.credits_5s);
    if (aboveCeiling && (!mayUseFree || (turn.options.web && webEngine(model) === 'capped'))) return priceChanged();
    // A stored send names its images by the labels its job recorded. The same images in the same order present that record
    // again (no file is read); any other images under the same key are a different request.
    const replayedImages = storedSend && turn.attachments.length + assetIds.length ? storedImageInputs(storedSend, turn.attachments, assetIds) : null;
    if (storedSend && turn.attachments.length + assetIds.length && !replayedImages) return json({ error: 'idempotency_conflict' }, 409);
    // Attachments are checked before any money moves: the caller's own key, really an image, within the size cap.
    const attached = replayedImages || (!storedSend && turn.attachments.length + assetIds.length ? await resolveAttachments(authId, turn.attachments, assetIds, resolveImage, resolveAsset, turn.order) : null);
    if (attached && !attached.ok) return json({ error: attached.error }, attached.status);
    const spendInputs = {
        kind: 'chat', thread_id: threadId, options: turn.options, ...(attached ? attached.inputs : {}), ...(longText ? { long_text: true } : {}),
        request_hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(turn.text.trim()))), byte => byte.toString(16).padStart(2, '0')).join(''),
    };
    // Capped Web search: our own search, before any Credits move. Nothing is charged for a search that did not work.
    let searched = null;
    if (!storedSend && turn.options.web && webEngine(model) === 'capped') {
        if (searchConfig.provider === 'off') return json({ error: 'option_unavailable' }, 409);
        // A Frozen or held account must never reach the paid search: the debit is the only other place that refuses
        // it, and it runs after the search (F-02). This gate runs for free and paid turns alike — a free-allowance
        // turn skips the balance check below, so without it a Frozen free account would search for nothing.
        try {
            const eligible = await rpc('account_spend_eligible', { p_user_id: ctx.user_id }, cfg);
            if (!eligible || eligible.ok !== true) {
                if (eligible && eligible.code === 'ACCOUNT_FROZEN') return json({ error: 'account_frozen' }, 403);
                if (eligible && eligible.code === 'ACCOUNT_ON_HOLD') return json({ error: 'account_on_hold', hold_until: eligible.hold_until }, 403);
                if (eligible && eligible.code === 'USER_NOT_FOUND') return json({ error: 'user_not_provisioned' }, 409);
                return json({ error: 'eligibility_check_failed' }, 502);
            }
        } catch (err) {
            console.error('[chat] eligibility check errored:', err && err.message);
            return json({ error: 'eligibility_check_failed' }, 502);
        }
        // Search can cost us money before the debit can refuse anyone, so a caller who could not pay is turned away
        // first. A reply the free allowance may cover (price is the row's base) is left to the debit to decide.
        const maybeFree = freeAllowanceOn(env) && Number(model.free_allowance_per_day) > 0 && price.credits === Number(model.credits_5s);
        if (!maybeFree) {
            let spendable;
            try { spendable = Number((await rpc('read_user_credits', { p_auth_id: authId }, cfg)).balance); }
            catch (err) { console.error('[chat] balance check errored:', err && err.message); }
            if (!Number.isFinite(spendable)) return json({ error: 'balance_check_failed' }, 502);
            if (spendable < price.credits) return json({ error: 'insufficient_balance' }, 402);
        }
        // Search may be separately billed before the job debit. Reserve the full
        // reply + search ceiling first, so an automated caller cannot spend
        // through search while repeatedly failing later in the turn. The
        // reservation is the atomic, payload-bound claim keyed on (user, key):
        // a replayed idempotency key finds it already there (idempotent) and we
        // skip the live provider call, so a replay never re-bills the search
        // (F-02). The debit below reports the replay to the caller.
        let reservedReplay = false;
        try {
            const admitted = await rpc('provider_spend_admit_model', {
                p_user_id: ctx.user_id, p_effect_key: turn.key, p_model_id: model.id,
                p_inputs: spendInputs, p_credits: price.credits,
            }, cfg);
            const limit = providerSpendLimit(admitted);
            if (limit) return json(providerSpendBody(limit), limit.status, { 'Retry-After': String(limit.retryAfter) });
            if (!admitted || admitted.ok !== true) return json({ error: 'supplier_capacity_unavailable' }, 503, { 'Retry-After': '60' });
            reservedReplay = admitted.idempotent === true;
        } catch (err) {
            console.error('[chat] supplier spend admission failed:', err && err.message);
            return json({ error: 'supplier_capacity_unavailable' }, 503, { 'Retry-After': '60' });
        }
        // A replay: this turn's search was already dispatched (or is being) under the same key. Do not call the paid
        // provider again; the debit below returns the original turn's replay. The turn never streams on this path.
        if (!reservedReplay) {
            try {
                searched = await search({ apiKey: searchConfig.apiKey, query: turn.text.trim(), signal, sessionId: threadId, modelName: model.provider_endpoint });
            } catch (err) {
                const code = err instanceof SearchError ? err.code : 'search_unavailable';
                if (!(err instanceof SearchError)) console.error('[chat] search errored:', err && err.message);
                // Keys and billing are our business, not the user's: they only learn that search is not working.
                return json({ error: code === 'search_timeout' || code === 'search_rate_limited' ? code : 'search_unavailable' }, 502);
            }
            if (!searched.results.length) return json({ error: 'search_no_results' }, 409);
        }
    }
    let credits = price.credits;
    const budget = replyBudget(model, turn.options);

    // ADR-0069: a plain reply (no Thinking, Web search or images, so the price is the row's base) can use a free
    // allowance. A reply with a paid option is priced normally: the extras are real extra cost.
    let debit = null;
    let allowanceKind = 'none';
    if (!storedSend && freeAllowanceOn(env) && Number(model.free_allowance_per_day) > 0 && credits === Number(model.credits_5s)) {
        const allowance = await takeFreeJobDetailed({
            rpc, cfg, authId, userId: ctx.user_id, key: turn.key, modelId: model.id,
            inputs: spendInputs,
            limit: effectiveLimit, windowSeconds: RATE_WINDOW_SECONDS,
        });
        allowanceKind = allowance.kind;
        // As on generations (ADR-0069): with a ceiling an unclear answer is not trusted. The paid debit below finds a
        // job already made for this key, so it never charges twice.
        debit = allowance.kind === 'ambiguous' && turn.maxChargeCredits !== undefined ? null : allowance.result;
        if (debit && debit.free) credits = 0;
    }
    if (!debit && aboveCeiling) return allowanceKind === 'ambiguous' ? json({ error: 'admission_unknown' }, 503) : priceChanged();
    try {
        if (!debit) debit = await rpc('ledger_debit', {
            p_user_id: ctx.user_id,
            p_idempotency_key: turn.key,
            p_credits: credits,
            p_reason: 'debit:chat',
            p_model_id: model.id,
            // The job row never holds message text: that lives in chat_messages.
            p_inputs: {
                ...spendInputs,
                // The engine and the provider's own cost for the search: the real figure, kept so the price can be checked against it.
                ...(searched ? { web_engine: 'capped', search_provider: searchConfig.provider, ...(searched.costUsd !== null ? { search_cost_usd: searched.costUsd } : {}) } : {}),
            },
            p_limit_per_window: effectiveLimit,
            p_window_seconds: RATE_WINDOW_SECONDS,
        }, cfg);
    } catch (err) {
        // The person stopped this send before it started and it was then closed (amendment 11): the database refuses
        // to make its job, so nothing was debited. The reader has gone; this is not a failure of ours.
        if (isClosedSend(err)) return json({ error: 'send_closed' }, 409);
        const spend = providerSpendError(err);
        if (spend) return json(providerSpendBody(spend), spend.status, { 'Retry-After': String(spend.retryAfter) });
        console.error('[chat] ledger_debit failed:', err && err.message);
        return json({ error: 'debit_failed' }, 502);
    }
    if (debit && debit.ok === false && debit.code === 'RATE_LIMITED') return limited(debit);
    const spendLimit = providerSpendLimit(debit);
    if (spendLimit) return json(providerSpendBody(spendLimit), spendLimit.status, { 'Retry-After': String(spendLimit.retryAfter) });
    if (!debit || debit.ok === false) {
        const status = debit && debit.code === 'INSUFFICIENT_BALANCE' ? 402 : debit && (debit.code === 'ACCOUNT_FROZEN' || debit.code === 'ACCOUNT_ON_HOLD') ? 403 : debit && (debit.code === 'SEND_CLOSED' || debit.code === 'IDEMPOTENCY_CONFLICT') ? 409 : 400;
        if (debit && debit.message) console.error('[chat] debit rejected:', debit.code, debit.message);
        return json({ error: debit && debit.code ? String(debit.code).toLowerCase() : 'debit_rejected' }, status);
    }
    const jobId = debit.job_id;
    // The same send again: the turn already ran (or is running). Nothing is resubmitted or charged twice.
    if (debit.idempotent) return json({ replay: true, job_id: jobId, balance_after: debit.balance_after });
    // A stored job was found under this key, so the ledger can only replay it. Anything else would be a turn with no images
    // to send: it is refunded and refused, never streamed.
    if (storedSend) {
        console.error('[chat] stored send under this key was not replayed; refunding');
        try { await rpc('ledger_refund', { p_job_id: jobId, p_user_id: ctx.user_id, p_credits: credits, p_reason: 'refund:replay_mismatch' }, cfg); }
        catch (err) { console.error('[chat] refund failed, the job stays for the sweep:', err && err.message); }
        return json({ error: 'idempotency_conflict' }, 409);
    }

    const refundNow = async (reason) => {
        try { await rpc('ledger_refund', { p_job_id: jobId, p_user_id: ctx.user_id, p_credits: credits, p_reason: reason }, cfg); }
        catch (err) { console.error('[chat] refund failed, the job stays for the sweep:', err && err.message); }
    };

    try {
        const sub = await rpc('job_submitted', { p_job_id: jobId, p_provider: PROVIDER, p_provider_job_id: jobId }, cfg);
        if (!sub || sub.ok !== true) throw new Error(`job_submitted ${sub && sub.code}`);
    } catch (err) {
        console.error('[chat] job_submitted failed:', err && err.message);
        try { await rpc('job_submit_rejected', { p_job_id: jobId, p_error_code: 'provider_submit_failed' }, cfg); } catch { /* the refund still runs */ }
        await refundNow('refund:submit_failed');
        return json({ error: 'provider_submit_failed' }, 502);
    }

    const agentInstruction = agentModeInstruction(turn.options.agent_mode);
    const effectiveSystemPrompt = [ctx.system_prompt, agentInstruction].filter(Boolean).join('\n\n');
    // Both are optional context for a reply that is already paid for: each is bounded, answers with nothing on failure, and cannot end the turn.
    const studioModels = deps.studioModels || (() => readStudioOffer({ cfg, select }));
    const [locale, studioOffer] = await Promise.all([
        readAccountLanguage(authId, cfg, rpc),
        studioOfferFor({
            turn, systemPrompt: effectiveSystemPrompt, history: ctx.history, read: studioModels, attached: turn.attachments.length + assetIds.length > 0,
            earlierMedia: () => readEarlierMedia({ cfg, select, userId: ctx.user_id, threadId }),
        }),
    ]);
    const messages = buildMessages({
        locale, studioOffer,
        systemPrompt: effectiveSystemPrompt, history: ctx.history, text: turn.text, images: attached ? attached.urls : [],
        searchContext: searched ? searchContextBlock(searched.results) : '',
    });
    const ac = new AbortController();
    let stopped = false; // the user ended it: Stop pressed, or the browser closed the stream
    const stop = () => { stopped = true; ac.abort(); };
    // A reader who has already gone never fires the listener, so that case is stopped here.
    if (signal && signal.aborted) stop();
    else if (signal) signal.addEventListener('abort', stop, { once: true });
    // A research run is plan, searches and a write, so it gets its own, longer ceiling (ADR-0070).
    const research = turn.options.research === true;
    const ceilingMs = research ? RESEARCH.timeoutMs : (Number.isFinite(deps.ceilingMs) ? deps.ceilingMs : turnCeilingMs(budget.maxTokens));
    const timer = setTimeout(() => ac.abort(new DOMException('Timed out', 'TimeoutError')), ceilingMs);
    const enc = new TextEncoder();

    // One reply, from CRUN when it may serve this turn and OpenRouter otherwise or if CRUN gives no text (ADR-0385). Both
    // calls ride on the one job: one debit, and the endings below refund it as before.
    const pluginWeb = turn.options.web === true && !searched;
    const ask = { messages, maxTokens: budget.maxTokens, reasoningEffort: budget.reasoningEffort };
    const openrouter = (abort) => stream({ ...ask, apiKey, model: model.provider_endpoint, webSearch: pluginWeb, signal: abort });
    const crun = crunChatRoute({ env, model, options: turn.options, hasImages: !!attached && attached.urls.length > 0, pluginWeb });
    if (crun) console.info('[chat] asking crun first:', jobId);
    const reply = !crun ? openrouter : (abort) => withFallback({
        primary: (first) => crunStream({ ...ask, ...crun, signal: first }),
        fallback: openrouter,
        signal: abort,
        onFallback: (code) => console.error('[chat] crun gave no text, using openrouter:', jobId, code),
    });
    const sseStream = turnStream({
        async start(controller) {
            const send = (event, data) => { try { controller.enqueue(enc.encode(sseFrame(event, data))); } catch { /* client gone */ } };
            let out = '';
            const sources = searched ? sourcesFromResults(searched.results) : [];
            let failure = null;
            send('start', { job_id: jobId, credits, balance_after: debit.balance_after });
            try {
                // Research: the plan and searches yield progress, then the answer streams like any other reply. A failure
                // before the write throws with nothing produced, so the turn refunds the whole price as it always has.
                const pieces = research
                    ? runResearch({ apiKey, model: model.provider_endpoint, searchModel: researchSettings(model).searchModel, question: turn.text,
                        locale, systemPrompt: effectiveSystemPrompt, history: ctx.history, writeMaxTokens: researchSettings(model).writeMaxTokens,
                        signal: ac.signal, complete, stream })
                    : reply(ac.signal);
                for await (const piece of pieces) {
                    if (piece.progress) { send('progress', piece.progress); continue; }
                    if (piece.source) { sources.push(piece.source); continue; }
                    if (typeof piece.delta !== 'string') throw new ChatProviderError('provider_unavailable');
                    const text = piece.delta.replaceAll('\0', '');
                    if (!text) continue;
                    out += text;
                    send('delta', { text });
                }
                // Web search: the pages it used go at the end of the reply, stored with it. Never on a reply
                // that was stopped, and never if they would push the stored text past its limit.
                const md = hasChatContent(out) && !ac.signal.aborted ? sourcesMarkdown(sources) : '';
                if (md && out.length + md.length <= MAX_STORED_REPLY) { out += md; send('delta', { text: md }); }
            } catch (err) {
                if (!ac.signal.aborted) failure = err instanceof ChatProviderError ? err.code : 'provider_unavailable';
            } finally {
                clearTimeout(timer);
            }
            // Our own ceiling ended it. With text on screen that is a Stop by us, not a provider failure: the text is
            // kept and charged, like a Stop by the user (ADR-0067 amendment 15). With nothing produced it is a timeout, refunded.
            const timedOut = !failure && !stopped && ac.signal.aborted && ac.signal.reason && ac.signal.reason.name === 'TimeoutError';
            if (timedOut) { if (storedReply(out)) stopped = true; else failure = 'provider_timeout'; }

            let result;
            try {
                result = await finish({ rpc, cfg, jobId, threadId, credits, userText: turn.text, out, failure, stopped, refundNow });
            } catch (err) {
                // Nothing here is lost: the job is still SUBMITTED and the sweep refunds it.
                console.error('[chat] finishing the turn failed:', err && err.message);
                send('error', { error: 'turn_not_saved' });
                send('done', { status: 'failed', credits_charged: 0 });
                try { controller.close(); } catch { /* closed */ }
                return;
            }
            if (result.status === 'failed') send('error', { error: ERROR_CODE_RE.test(failure || '') ? failure : 'provider_unavailable' });
            if (result.status === 'canceled' && !result.charged && !stopped) send('error', { error: 'provider_failed' });
            if (result.status === 'error') send('error', { error: ERROR_CODE_RE.test(failure || '') ? failure : 'provider_cut_off' });
            if (timedOut && result.status === 'canceled') send('error', { error: 'reply_time_limit' });
            if (result.unsaved) send('error', { error: 'reply_not_saved' });
            let balance;
            try { balance = (await rpc('read_user_credits', { p_auth_id: authId }, cfg)).balance; } catch { /* optional */ }
            send('done', { status: result.status, credits_charged: result.charged ? credits : 0, message_id: result.messageId, ...(balance !== undefined ? { balance } : {}) });
            try { controller.close(); } catch { /* closed */ }
        },
        cancel() { stop(); },
    }, waitUntil);

    return new Response(sseStream, {
        headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store, no-transform',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}


/**
 * The reply as a message can hold it: no NUL, no half of a surrogate pair (Postgres refuses both), and no longer than
 * the column allows. The cut never ends on the first half of a pair.
 */
function storedReply(out) {
    const clean = out.replaceAll('\0', '').toWellFormed();
    const last = clean.charCodeAt(MAX_STORED_REPLY - 1);
    const stored = clean.slice(0, last >= 0xD800 && last <= 0xDBFF ? MAX_STORED_REPLY - 1 : MAX_STORED_REPLY);
    return hasChatContent(stored) ? stored : '';
}

/**
 * The endings. Returns { status, charged, messageId, unsaved } where status is
 *   complete | canceled (text kept, charged; `unsaved` when it was delivered but could not be stored)
 *   error (text kept, refunded)   failed (provider gave nothing, refunded)
 *   canceled with charged false (stopped before any text, refunded)
 */
async function finish({ rpc, cfg, jobId, threadId, credits, userText, out, failure, stopped, refundNow }) {
    const reply = storedReply(out);
    if (!reply) {
        // Nothing the user can use. Record why, then give the Credits back; no messages are stored.
        // Separate a genuine user stop from an empty provider completion (a stream that ends with no
        // content and no failure, e.g. an exhausted reasoning budget): only a real stop is 'user_canceled'
        // and counts toward the per-day stop-before-text cap (chat_stops_before_text, 0258/0410). An empty
        // completion is not the user's fault, so it gets its own code and never throttles them (F-12).
        const code = ERROR_CODE_RE.test(failure || '') ? failure : (stopped ? 'user_canceled' : 'empty_completion');
        try { await rpc('job_failed', { p_provider_job_id: jobId, p_provider: PROVIDER, p_error_code: code }, cfg); }
        catch (err) { console.error('[chat] job_failed errored:', err && err.message); }
        await refundNow('refund:provider_failed');
        return { status: failure ? 'failed' : 'canceled', charged: false };
    }
    // A provider failure wins over a stop: a cut-off reply is refunded even if the user also pressed Stop.
    const status = failure ? 'error' : stopped ? 'canceled' : 'complete';
    const saved = await rpc('chat_complete_turn', {
        p_job_id: jobId, p_thread_id: threadId, p_user_text: userText, p_reply: reply, p_status: status,
    }, cfg);
    if (!saved || saved.ok !== true) {
        // The reply reached the user but its messages cannot be stored. It is charged all the same: the job ends
        // STORED with no messages. A cut-off reply is never charged, so that one is left for the sweep to refund, as is
        // a settle that fails or is refused (a database from before migration 0233 has no such function).
        if (status !== 'error' && saved && UNSAVED_CODES.has(saved.code)) {
            console.error('[chat] the reply was delivered but could not be stored:', saved.code);
            const settled = await rpc('chat_settle_unsaved_turn', { p_job_id: jobId }, cfg);
            if (!settled || settled.ok !== true) throw new Error(`chat_settle_unsaved_turn ${settled && settled.code}`);
            return { status, charged: true, unsaved: true };
        }
        throw new Error(`chat_complete_turn ${saved && saved.code}`);
    }
    if (saved.refund) {
        await refundNow('refund:provider_failed');
        return { status: 'error', charged: false, messageId: saved.message_id };
    }
    return { status, charged: true, messageId: saved.message_id };
}

/**
 * The reply stream. Its start() is the whole turn, and that work is handed to the Worker's waitUntil (ADR-0067
 * amendment 10): pressing Stop or closing the tab ends the response, and the save and the charge still have to run.
 * Without a waitUntil (next dev, tests) the stream alone carries the work, as it always has.
 */
function turnStream(source, waitUntil) {
    return new ReadableStream({
        start(controller) {
            const work = source.start(controller);
            if (waitUntil) {
                try { waitUntil(work); }
                catch (err) { console.error('[chat] the turn could not be handed to waitUntil:', err && err.message); }
            }
            return work;
        },
        cancel(reason) { return source.cancel(reason); },
    });
}
