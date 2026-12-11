import { metaSignatureWellFormed, readMetaInboxBody } from '../../../../../lib/requestBodyLimit.js';
import { parseMetaInboxEvents, verifyMetaWebhookSignature } from '../../../../../lib/social/metaInboxWebhook.js';
import { socialInboxEnabled, socialInboxWorkflowsEnabled } from '../../../../../lib/social/publishFeature.js';
import { withDeliveryLog } from '../../../../../lib/webhookDelivery.js';
import { envConfig, rpc } from '../../../../../packages/db/supabase-client.js';

const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });

export async function GET(req) {
    if (!socialInboxEnabled()) return json({ error: 'not_configured' }, 503);
    const url = new URL(req.url);
    const token = process.env.META_WEBHOOK_VERIFY_TOKEN;
    if (!token || url.searchParams.get('hub.mode') !== 'subscribe' || url.searchParams.get('hub.verify_token') !== token) return json({ error: 'verification_failed' }, 403);
    const challenge = url.searchParams.get('hub.challenge');
    if (!challenge || challenge.length > 256) return json({ error: 'verification_failed' }, 403);
    return new Response(challenge, { status: 200, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' } });
}

// ADR-0400 time budget: work 2.5 s + delivery log 1.5 s keeps the answer under 4.5 s (Meta allows 5 s).
const WORK_MS = 2500;
const CALL_MS = 2000;
const LOG_MS = 1500;
const LANES = 5;
const SAVE_CHUNK = 100;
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
    subject: e.subject, provider_url: e.providerUrl, can_reply: e.canReply, sent_at: e.sentAt });
/** Keep the fact that a message arrived when its content cannot be stored. */
const placeholder = (e) => ({ ...row(e), body: null, media: [], participant_name: null, participant_avatar_url: null,
    subject: null, provider_url: null, sent_at: new Date().toISOString() });

/** Same thread stays in one chunk (or one ordered chain of chunks); chunks are in a fixed lock order. */
export function planChains(events) {
    const threads = new Map();
    events.forEach((e, i) => {
        const key = [e.network, e.externalAccountId, e.kind, e.providerThreadId].join('\u0001');
        if (!threads.has(key)) threads.set(key, []);
        threads.get(key).push(i);
    });
    const ordered = [...threads.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, list]) =>
        list.sort((a, b) => (events[a].sentAt < events[b].sentAt ? -1 : events[a].sentAt > events[b].sentAt ? 1 : a - b)));
    const chains = [];
    let chunk = [];
    for (const list of ordered) {
        if (list.length > SAVE_CHUNK) {
            const chain = [];
            for (let i = 0; i < list.length; i += SAVE_CHUNK) chain.push(list.slice(i, i + SAVE_CHUNK));
            chains.push(chain);
            continue;
        }
        if (chunk.length + list.length > SAVE_CHUNK) { chains.push([chunk]); chunk = []; }
        chunk.push(...list);
    }
    if (chunk.length) chains.push([chunk]);
    return chains;
}

async function lanes(items, work) {
    const queue = [...items];
    await Promise.all(Array.from({ length: Math.min(LANES, queue.length) }, async () => {
        for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }));
}

async function handle(req, held) {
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
    // N1/N1-M: one read into one pre-sized buffer, under the isolate's in-flight budget. The reservation is
    // held until this delivery is answered (handler's finally), because the bytes are held until then.
    const read = await readMetaInboxBody(req); if (read.response) return read.response;
    held.release = read.release;
    const raw = read.bytes;
    if (!await verifyMetaWebhookSignature(raw, signature, secret)) return json({ error: 'invalid_signature' }, 401);
    let payload; try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: 'invalid_body' }, 400); }

    const deadline = Date.now() + WORK_MS;
    const left = () => deadline - Date.now();
    const call = async (name, args) => {
        const budget = left();
        if (budget <= 0) throw Object.assign(new Error('budget'), { status: 0, budget: true });
        const timeoutMs = Math.min(CALL_MS, budget);
        try { return await rpc(name, args, { ...cfg, timeoutMs }); }
        catch (err) { if (!err?.status && left() <= 0) err.budget = true; throw err; }
    };

    const stats = {};
    const events = parseMetaInboxEvents(payload, stats);
    const outcome = new Array(events.length);
    const saved = new Array(events.length);
    let lastCode = null;
    const fail = (list, err) => { lastCode = codeOf(err); for (const i of list) outcome[i] = err?.budget ? 'partial' : 'retry'; };
    /** done | invalid */
    const apply = (i, r) => {
        if (r?.ok === true && r.thread_id && r.message_id) {
            outcome[i] = r.idempotent ? 'duplicate' : 'stored';
            saved[i] = { thread_id: r.thread_id, message_id: r.message_id, checked: r.checked === true };
        } else if (r?.ok === false && r.code === 'ACCOUNT_NOT_FOUND') outcome[i] = 'ignored';
        else if (r?.ok === false && r.code === 'ACCOUNT_INACTIVE') outcome[i] = 'inactive';
        else if (r?.ok === false && r.code === 'INVALID_EVENT') return 'invalid';
        else { outcome[i] = 'retry'; lastCode = 'bad_answer'; }
        return 'done';
    };
    const ingest = async (rows) => {
        const res = await call(INGEST, { p_events: rows });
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

    /** Save a list in one call; a refused batch is halved until the refused event is alone. Returns null or the error that stopped it. */
    const saveList = async (list) => {
        let results;
        try { results = await ingest(list.map((i) => row(events[i]))); }
        catch (err) {
            const resendOne = splitRetry(err);
            if (!permanent(err) && !resendOne) { fail(list, err); return err; }
            lastCode = codeOf(err);
            if (list.length === 1) {
                // N2: the event alone is resent (503 inbox_retry); the chain goes on with the rest.
                if (resendOne) fail(list, err); else await saveAlone(list[0], 1);
                return null;
            }
            const half = Math.ceil(list.length / 2);
            const stop = await saveList(list.slice(0, half));
            if (stop) { fail(list.slice(half), stop); return stop; }
            return saveList(list.slice(half));
        }
        for (const [k, i] of list.entries()) if (apply(i, results[k]) === 'invalid') await saveAlone(i, 1);
        return null;
    };

    // Phase 1: save every event, a chain per lane, chunks of up to 100 in thread order.
    await lanes(planChains(events), async (chain) => {
        for (const [n, list] of chain.entries()) {
            const stop = await saveList(list);
            if (stop) { fail(chain.slice(n + 1).flat(), stop); return; }
        }
    });

    // Phase 2: only when every event is saved, suggestions with the time left.
    const suggestion = { done: 0, retry: 0, partial: 0, failed: 0 };
    const savesComplete = outcome.every((o) => o !== 'retry' && o !== 'partial');
    if (savesComplete && socialInboxWorkflowsEnabled()) {
        // Messages whose suggestions were already checked on an earlier try are skipped, so resends make progress.
        const items = events.map((e, i) => (e.direction === 'inbound' && saved[i] && !saved[i].checked
            ? { thread_id: saved[i].thread_id, message_id: saved[i].message_id } : null)).filter(Boolean);
        const chunks = [];
        for (let i = 0; i < items.length; i += SUGGEST_CHUNK) chunks.push(items.slice(i, i + SUGGEST_CHUNK));
        await lanes(chunks, async (chunk) => {
            let res;
            try { res = await call(EVALUATE, { p_items: chunk }); }
            catch (err) {
                lastCode = codeOf(err);
                if (err?.budget) suggestion.partial += chunk.length;
                else if (suggestionResend(err)) suggestion.retry += chunk.length;
                else suggestion.failed += chunk.length;
                return;
            }
            if (res?.ok !== true || !Array.isArray(res.results) || res.results.length !== chunk.length) { suggestion.failed += chunk.length; lastCode = 'bad_answer'; return; }
            for (const r of res.results) {
                if (r?.ok === true) suggestion.done += 1;
                else { suggestion.failed += 1; lastCode = r?.code === 'EVENT_NOT_FOUND' ? 'EVENT_NOT_FOUND' : 'bad_answer'; }
            }
        });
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

async function handler(req) {
    const held = { release: () => {} };
    try { return await handle(req, held); }
    catch { console.error(JSON.stringify({ event: 'meta_inbox.result', code: 'internal' })); return json({ error: 'internal' }, 503); }
    finally { held.release(); }
}

// One row per delivery and its answer for /app/admin/webhooks (ADR-0083).
export const POST = withDeliveryLog('meta-inbox', handler, { timeoutMs: LOG_MS });
