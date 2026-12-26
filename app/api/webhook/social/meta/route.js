import { HEADERS, metaSignatureWellFormed, readMetaInboxBody } from '../../../../../lib/requestBodyLimit.js';
import { parseMetaInboxEvents, verifyMetaWebhookSignature } from '../../../../../lib/social/metaInboxWebhook.js';
import { socialInboxEnabled, socialInboxWorkflowsEnabled } from '../../../../../lib/social/publishFeature.js';
import { withDeliveryLog } from '../../../../../lib/webhookDelivery.js';
import { envConfig, rpc } from '../../../../../packages/db/supabase-client.js';

/** Same security headers as an edge refusal: the Worker answers this POST without Next's header rules. */
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

export async function GET(req) {
    if (!socialInboxEnabled()) return json({ error: 'not_configured' }, 503);
    const url = new URL(req.url);
    const token = process.env.META_WEBHOOK_VERIFY_TOKEN;
    if (!token || url.searchParams.get('hub.mode') !== 'subscribe' || url.searchParams.get('hub.verify_token') !== token) return json({ error: 'verification_failed' }, 403);
    const challenge = url.searchParams.get('hub.challenge');
    if (!challenge || challenge.length > 256) return json({ error: 'verification_failed' }, 403);
    return new Response(challenge, { status: 200, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' } });
}

// ADR-0400 time budget, all from one arrival time (Meta allows 5 s): the body is complete by READ_MS, the work
// ends by WORK_MS, and the delivery log gets what is left up to ANSWER_MS.
const READ_MS = 2000;
const WORK_MS = 3000;
const ANSWER_MS = 4300;
const LOG_MS = 1500;
const CALL_MS = 2000;
// The database stops taking events after its own budget and commits. CALL_MARGIN_MS is left for the event it is
// on (lock_timeout 250 ms) and the way back, so the Worker does not cancel a call that has saved something (N4).
const DB_MAX_MS = 1400;
const DB_MIN_MS = 100;
const CALL_MARGIN_MS = 600;
const LANES = 5;
const SAVE_CHUNK = 100;
/** First chunk of a thread longer than this. It doubles with every finished call. */
const THREAD_CHUNK = 25;
/** Largest chunk, used only while every event was already stored by an earlier try. */
const DUPLICATE_CHUNK = 400;
const SUGGEST_CHUNK = 100;
const INGEST = 'ingest_social_inbox_events';
const EVALUATE = 'evaluate_social_inbox_workflows_many';
/** HTTP 400 with one of these codes: the database refused this content; a resend cannot help. */
const PERMANENT = new Set(['22P05', '22021', '22P02', '22007', '22008', 'PGRST102']);
const permanent = (err) => err?.status === 400 && PERMANENT.has(err.body?.code);
/** HTTP 400 with one of these codes: one event in the batch broke a database rule. It may be our
 * bug and a later release can store it, so it is resent, but the batch is halved like a permanent
 * refusal so the other events are saved now and only that event is resent (N2). */
const SPLIT_RETRY = new Set(['23502', '23514', '22003', 'P0001']);
const splitRetry = (err) => err?.status === 400 && SPLIT_RETRY.has(err.body?.code);
/** Suggestions: resend only when the database did not answer or may answer later. */
const suggestionResend = (err) => !err?.status || [408, 409, 429].includes(err.status) || err.status >= 500;
/** Log-safe code: a 5-character SQLSTATE, a PostgREST code or a fixed word. Never the body or message. */
const codeOf = (err) => {
    const code = err?.body?.code;
    if (typeof code === 'string' && /^([0-9A-Z]{5}|PGRST[0-9]{3})$/.test(code)) return code;
    if (err?.budget) return 'budget';
    if (!err?.status) return 'no_answer';
    return Number.isInteger(err.status) ? `http_${err.status}` : 'bad_answer';
};

const row = (e) => ({ network: e.network, external_account_id: e.externalAccountId, provider_thread_id: e.providerThreadId,
    kind: e.kind, provider_message_id: e.providerMessageId, direction: e.direction, body: e.body, media: e.media,
    participant_external_id: e.participantExternalId, participant_name: e.participantName, participant_avatar_url: e.participantAvatarUrl,
    subject: e.subject, provider_url: e.providerUrl, can_reply: e.canReply, sent_at: e.sentAt,
    // Filed under its own id with the parent beside it: a database without 0757 then stores it as it always did.
    ...(e.ownComment ? { own_comment: true, provider_thread_id: e.providerMessageId, parent_id: e.providerThreadId } : {}) });
/** Keep the fact that a message arrived when its content cannot be stored. */
const placeholder = (e) => ({ ...row(e), body: null, media: [], participant_name: null, participant_avatar_url: null,
    subject: null, provider_url: null, sent_at: new Date().toISOString() });

const threadKey = (e) => [e.network, e.externalAccountId, e.kind, e.providerThreadId].join('\u0001');
const budgetError = () => Object.assign(new Error('budget'), { status: 0, budget: true });

/** Queues of events, each saved in order by one lane. A long thread has its own queue; short threads share
 * queues of up to 100 events. Queues are in a fixed lock order. */
export function planChains(events) {
    const threads = new Map();
    events.forEach((e, i) => {
        const key = threadKey(e);
        if (!threads.has(key)) threads.set(key, []);
        threads.get(key).push(i);
    });
    const ordered = [...threads.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, list]) =>
        list.sort((a, b) => (events[a].sentAt < events[b].sentAt ? -1 : events[a].sentAt > events[b].sentAt ? 1 : a - b)));
    const chains = [];
    let chunk = [];
    for (const list of ordered) {
        if (list.length > THREAD_CHUNK) { chains.push({ queue: list, size: THREAD_CHUNK }); continue; }
        if (chunk.length + list.length > SAVE_CHUNK) { chains.push({ queue: chunk, size: SAVE_CHUNK }); chunk = []; }
        chunk.push(...list);
    }
    if (chunk.length) chains.push({ queue: chunk, size: SAVE_CHUNK });
    return chains;
}

async function lanes(items, work) {
    const queue = [...items];
    await Promise.all(Array.from({ length: Math.min(LANES, queue.length) }, async () => {
        for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }));
}

async function handle(req, held, arrivedAt) {
    if (!socialInboxEnabled()) return json({ error: 'not_configured' }, 503);
    // A webhook subscription belongs to one Meta app. Keep its signing secret
    // explicit so credentials for another Instagram/Facebook app cannot be
    // accepted accidentally when environments contain more than one app.
    const secret = process.env.META_WEBHOOK_APP_SECRET || process.env.META_APP_SECRET;
    const cfg = envConfig();
    if (!secret || !cfg.supabaseUrl || !cfg.serviceRoleKey) return json({ error: 'not_configured' }, 503);
    // N1: refuse a missing or malformed signature before a byte of the body is read.
    const signature = req.headers.get('x-hub-signature-256');
    if (!metaSignatureWellFormed(signature)) { void req.body?.cancel().catch(() => {}); return json({ error: 'invalid_signature' }, 401); }
    // N1/N1-M: one bounded read. The reservation is held until this delivery is answered (handler's finally).
    const read = await readMetaInboxBody(req, { until: arrivedAt + READ_MS }); if (read.response) return read.response;
    held.release = read.release;
    if (!await verifyMetaWebhookSignature(read.bytes, signature, secret)) return json({ error: 'invalid_signature' }, 401);
    let payload; try { payload = JSON.parse(new TextDecoder().decode(read.bytes)); } catch { return json({ error: 'invalid_body' }, 400); }
    read.bytes = null;

    const deadline = arrivedAt + WORK_MS;
    const left = () => deadline - Date.now();
    const call = async (name, args) => {
        const budget = left();
        if (budget <= 0) throw budgetError();
        const timeoutMs = Math.min(CALL_MS, budget);
        try { return await rpc(name, args, { ...cfg, timeoutMs }); }
        catch (err) { if (!err?.status && left() <= 0) err.budget = true; throw err; }
    };
    /** Time the database may spend on one call, so that it answers before the Worker gives up. */
    const dbBudget = () => {
        const ms = Math.floor(Math.min(DB_MAX_MS, left() - CALL_MARGIN_MS));
        if (ms < DB_MIN_MS) throw budgetError();
        return ms;
    };

    const stats = {};
    const events = parseMetaInboxEvents(payload, stats);
    const outcome = new Array(events.length);
    const saved = new Array(events.length);
    let lastCode = null;
    /** Threads another transaction holds: their other events wait for the resend, in order (N4-a). */
    const busy = new Set();
    const fail = (list, err) => { lastCode = codeOf(err); for (const i of list) outcome[i] = err?.budget ? 'partial' : 'retry'; };
    /** done | invalid */
    const apply = (i, r) => {
        if (r?.ok === true && r.thread_id && r.message_id) {
            outcome[i] = r.idempotent ? 'duplicate' : 'stored';
            saved[i] = { thread_id: r.thread_id, message_id: r.message_id, checked: r.checked === true };
        } else if (r?.ok === false && ['ACCOUNT_NOT_FOUND', 'NO_CONVERSATION'].includes(r.code)) outcome[i] = 'ignored';
        else if (r?.ok === false && r.code === 'ACCOUNT_INACTIVE') outcome[i] = 'inactive';
        else if (r?.ok === false && r.code === 'INVALID_EVENT') return 'invalid';
        else if (r?.ok === false && r.code === 'BUSY') { outcome[i] = 'retry'; lastCode = '55P03'; busy.add(threadKey(events[i])); }
        else { outcome[i] = 'retry'; lastCode = 'bad_answer'; }
        return 'done';
    };
    const ingest = async (rows) => {
        const res = await call(INGEST, { p_events: rows, p_budget_ms: dbBudget() });
        if (res?.ok !== true || !Array.isArray(res.results) || res.results.length !== rows.length) {
            throw Object.assign(new Error('bad answer'), { status: 502 });
        }
        return res.results;
    };
    /** One event alone, then once more as a content-free placeholder. */
    const saveAlone = async (i, start) => {
        for (let attempt = start; attempt < 2; attempt += 1) {
            let r;
            try { [r] = await ingest([attempt === 0 ? row(events[i]) : placeholder(events[i])]); }
            catch (err) { if (permanent(err)) { lastCode = codeOf(err); continue; } fail([i], err); return; }
            if (apply(i, r) === 'invalid') { lastCode = 'INVALID_EVENT'; continue; }
            if (attempt === 1 && (outcome[i] === 'stored' || outcome[i] === 'duplicate')) outcome[i] = 'placeholder';
            return;
        }
        outcome[i] = 'rejected';
    };

    /**
     * Save a list in one call; a refused batch is halved until the refused event is alone.
     * Returns { stop: the error that stopped it, or null, rest: events the database did not start, in order }.
     */
    const saveList = async (list) => {
        let results;
        try { results = await ingest(list.map((i) => row(events[i]))); }
        catch (err) {
            const resendOne = splitRetry(err);
            if (!permanent(err) && !resendOne) { fail(list, err); return { stop: err, rest: [] }; }
            lastCode = codeOf(err);
            if (list.length === 1) {
                // N2: the event alone is resent (503 inbox_retry); the queue goes on with the rest.
                if (resendOne) fail(list, err); else await saveAlone(list[0], 1);
                return { stop: null, rest: [] };
            }
            const half = Math.ceil(list.length / 2);
            const first = await saveList(list.slice(0, half));
            if (first.stop) { fail(list.slice(half), first.stop); return first; }
            if (first.rest.length) return { stop: null, rest: [...first.rest, ...list.slice(half)] };
            return saveList(list.slice(half));
        }
        const rest = [];
        for (const [k, i] of list.entries()) {
            if (results[k]?.ok === false && results[k].code === 'DEFERRED') rest.push(i);
            else if (apply(i, results[k]) === 'invalid') await saveAlone(i, 1);
        }
        return { stop: null, rest };
    };

    // Phase 1: save every event. Events the database did not start go back to the front of their queue.
    await lanes(planChains(events), async ({ queue, size }) => {
        while (queue.length) {
            const list = queue.splice(0, size);
            const { stop, rest } = await saveList(list);
            if (stop) { fail(queue, stop); return; }
            queue.unshift(...rest);
            for (let k = queue.length - 1; busy.size && k >= 0; k -= 1) {
                if (busy.has(threadKey(events[queue[k]]))) outcome[queue.splice(k, 1)[0]] = 'retry';
            }
            if (!rest.length) size = Math.min(list.every((i) => outcome[i] === 'duplicate') ? DUPLICATE_CHUNK : SAVE_CHUNK, size * 2);
        }
    });

    // Phase 2: only when every event is saved, suggestions with the time left.
    const suggestion = { done: 0, retry: 0, partial: 0, failed: 0 };
    const savesComplete = outcome.every((o) => o !== 'retry' && o !== 'partial');
    if (savesComplete && socialInboxWorkflowsEnabled()) {
        // Messages whose suggestions were already checked on an earlier try are skipped, so resends make progress.
        const queue = events.map((e, i) => (e.direction === 'inbound' && saved[i] && !saved[i].checked
            ? { thread_id: saved[i].thread_id, message_id: saved[i].message_id } : null)).filter(Boolean);
        await Promise.all(Array.from({ length: Math.min(LANES, Math.ceil(queue.length / SUGGEST_CHUNK)) }, async () => {
            while (queue.length) {
                const chunk = queue.splice(0, SUGGEST_CHUNK);
                let res;
                try { res = await call(EVALUATE, { p_items: chunk, p_budget_ms: dbBudget() }); }
                catch (err) {
                    lastCode = codeOf(err);
                    if (err?.budget) { suggestion.partial += chunk.length + queue.splice(0).length; return; }
                    if (suggestionResend(err)) suggestion.retry += chunk.length;
                    else suggestion.failed += chunk.length;
                    continue;
                }
                if (res?.ok !== true || !Array.isArray(res.results) || res.results.length !== chunk.length) { suggestion.failed += chunk.length; lastCode = 'bad_answer'; continue; }
                for (const [k, r] of res.results.entries()) {
                    if (r?.ok === true) suggestion.done += 1;
                    else if (r?.code === 'DEFERRED') queue.push(chunk[k]);
                    else if (r?.code === 'BUSY') { suggestion.retry += 1; lastCode = '55P03'; }
                    else { suggestion.failed += 1; lastCode = r?.code === 'EVENT_NOT_FOUND' ? 'EVENT_NOT_FOUND' : 'bad_answer'; }
                }
            }
        }));
    }

    const count = { stored: 0, duplicate: 0, ignored: 0, inactive: 0, placeholder: 0, rejected: stats.rejected + stats.malformed, retry: 0, partial: 0 };
    for (const o of outcome) count[o] += 1;
    const accepted = count.stored + count.duplicate + count.placeholder;
    const clean = !count.inactive && !count.placeholder && !count.rejected && !count.retry && !count.partial
        && !suggestion.retry && !suggestion.partial && !suggestion.failed;
    if (!clean) {
        console.error(JSON.stringify({ event: 'meta_inbox.result', network: payload?.object === 'instagram' ? 'instagram' : 'facebook',
            total: events.length, ...count, suggestion_retry: suggestion.retry, suggestion_partial: suggestion.partial,
            suggestion_failed: suggestion.failed, code: lastCode }));
    }
    if (count.retry) return json({ error: 'inbox_retry' }, 503);
    if (count.partial || suggestion.partial) return json({ error: 'inbox_partial' }, 503);
    if (suggestion.retry) return json({ error: 'suggestion_retry' }, 503);
    if (count.rejected) return json({ received: true, accepted, warn: 'events_rejected' });
    if (count.placeholder) return json({ received: true, accepted, warn: 'events_placeholder' });
    if (count.inactive) return json({ received: true, accepted, warn: 'account_inactive' });
    if (suggestion.failed) return json({ received: true, accepted, warn: 'suggestion_failed' });
    if (!accepted) return json({ received: true, accepted, ignored: true });
    return json({ received: true, accepted });
}

async function handler(req, { arrivedAt }) {
    const held = { release: () => {} };
    try { return await handle(req, held, arrivedAt); }
    catch { console.error(JSON.stringify({ event: 'meta_inbox.result', code: 'internal' })); return json({ error: 'internal' }, 503); }
    finally { held.release(); }
}

// One row per delivery and its answer for /app/admin/webhooks (ADR-0083).
const logged = withDeliveryLog('meta-inbox', handler, {
    timeoutMs: ({ arrivedAt }) => Math.max(100, Math.min(LOG_MS, arrivedAt + ANSWER_MS - Date.now())),
});

/** worker.js calls this before OpenNext, with the time the request arrived (ADR-0400 N1, N5). */
export async function POST(req, context) {
    return logged(req, { arrivedAt: Number.isFinite(context?.arrivedAt) ? context.arrivedAt : Date.now() });
}
