// ADR-0067: every ending of a chat turn, with the database and the provider faked.
import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runChatTurn, turnCeilingMs, STOPS_BEFORE_TEXT_PER_DAY } from '../lib/chatTurn.js';
import { ChatProviderError } from '../packages/adapters/openrouterChat.js';
import { PLATFORM_INSTRUCTION, STUDIO_OFFER_SHORT, estimateTokens, studioOfferInstruction } from '../lib/chat.js';

const THREAD = '3f2b8c1e-5d4a-4c9b-8e7f-1a2b3c4d5e6f';
const AUTH = '11111111-1111-4111-8111-111111111111';
const JOB = '22222222-2222-4222-8222-222222222222';
const MODEL = { id: 'chat-fast', provider: 'openrouter-chat', provider_endpoint: 'vendor/fast', modality: 'text', credits_5s: 2, gated_flag: false, active: true };
const body = (extra = {}) => ({ text: 'Hello there', idempotency_key: 'key-0123456789', ...extra });
const REQUEST_HASH = createHash('sha256').update(body().text.trim()).digest('hex');
const env = { OPENROUTER_API_KEY: 'sk-test' };

/** A fake database: scripted replies per RPC name, every call recorded. */
function fakes({ replies = {}, model = MODEL, stream } = {}) {
    const calls = [];
    const base = {
        check_generation_rate_limit: { ok: true },
        account_spend_eligible: { ok: true },
        provider_spend_admit_model: { ok: true, idempotent: false, estimated_cost_microusd: 25000 },
        chat_turn_context: { ok: true, user_id: 'user-1', model_id: 'chat-fast', system_prompt: 'Be brief.', history: [{ role: 'user', content: 'earlier' }, { role: 'assistant', content: 'earlier reply' }] },
        ledger_debit: { ok: true, job_id: JOB, balance_after: 8 },
        job_submitted: { ok: true },
        chat_complete_turn: { ok: true, message_id: 'msg-1', refund: false },
        chat_settle_unsaved_turn: { ok: true, user_id: 'user-1', credits: 2 },
        job_failed: { ok: true },
        ledger_refund: { ok: true },
        job_submit_rejected: { ok: true },
        read_user_credits: { balance: 8 },
        chat_stops_before_text: 0,
    };
    const rpc = async (name, args) => {
        calls.push([name, args]);
        const r = name in replies ? replies[name] : base[name];
        if (r instanceof Error) throw r;
        return typeof r === 'function' ? r(args) : r;
    };
    // Return only the columns the real query asks for, as PostgREST does. A fake that returned the whole row
    // hid a missing column once: the turn never fetched the images price, so staging refused every image.
    const select = async (table, q) => {
        // No job is stored under a fresh send's key; a test that needs one supplies its own (withStored below).
        if (table === 'jobs') return [];
        if (!model) return [];
        const wanted = String((q && q.columns) || '').split(',').map((c) => c.trim()).filter(Boolean);
        return [Object.fromEntries(wanted.filter((c) => c in model).map((c) => [c, model[c]]))];
    };
    const streamCalls = [];
    const streamFn = stream || (async function* (a) { streamCalls.push(a); yield { delta: 'Hi ' }; yield { delta: 'there.' }; });
    return { calls, streamCalls, deps: { rpc, select, stream: async function* (a) { streamCalls.push(a); yield* streamFn(a); } } };
}
/** Rejects when the signal aborts, including when it already has (a late listener would never fire). */
const untilAborted = (signal) => new Promise((_, rej) => {
    const stop = () => rej(new DOMException('aborted', 'AbortError'));
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
});
const called = (f, name) => f.calls.filter(([n]) => n === name);
const run = (f, over = {}) => runChatTurn({ authId: AUTH, threadId: THREAD, body: body(), cfg: {}, env, deps: f.deps, ...over });

/** Read every server-sent event from a streamed response. */
async function events(res) {
    const text = await res.text();
    return text.split('\n\n').filter(Boolean).map((f) => ({ event: /^event: (.+)$/m.exec(f)[1], data: JSON.parse(/^data: (.+)$/m.exec(f)[1]) }));
}
const names = (evs) => evs.map((e) => e.event);

test('refuses what is wrong before touching money', async () => {
    const f = fakes();
    assert.equal((await run(f, { threadId: 'not-a-uuid' })).status, 404);
    assert.equal((await run(f, { body: { text: '', idempotency_key: 'key-0123456789' } })).status, 400);
    assert.equal((await run(f, { body: { text: 'hi', idempotency_key: 'short' } })).status, 400);
    assert.equal((await run(f, { body: body({ text: 'x'.repeat(30001) }) })).status, 400);
    assert.equal((await run(f, { env: {} })).status, 503);
    assert.equal(f.calls.length, 0, 'no RPC ran');
});

test('rate limit: early 429 with Retry-After, and a null verdict fails closed', async () => {
    let f = fakes({ replies: { check_generation_rate_limit: { ok: false, code: 'RATE_LIMITED', limit: 10, count: 10, retry_after_seconds: 17 } } });
    const res = await run(f);
    assert.equal(res.status, 429); assert.equal(res.headers.get('retry-after'), '17');
    assert.equal(called(f, 'ledger_debit').length, 0);
    f = fakes({ replies: { check_generation_rate_limit: null } });
    assert.equal((await run(f)).status, 503);
    f = fakes({ replies: { check_generation_rate_limit: new Error('db down') } });
    assert.equal((await run(f)).status, 503);
});

test('thread and model gates', async () => {
    assert.equal((await run(fakes({ replies: { chat_turn_context: { ok: false, code: 'THREAD_NOT_FOUND' } } }))).status, 404);
    for (const model of [null, { ...MODEL, active: false }, { ...MODEL, modality: 'video' }, { ...MODEL, provider: 'fal' }, { ...MODEL, credits_5s: 0 }, { ...MODEL, credits_5s: 1.5 }]) {
        const f = fakes({ model });
        assert.equal((await run(f)).status, 409, JSON.stringify(model));
        assert.equal(called(f, 'ledger_debit').length, 0, 'a refused model is never debited');
    }
    assert.equal((await run(fakes({ model: { ...MODEL, gated_flag: true } }))).status, 402);
});

test('a canon-bound turn compares the exact prompt snapshot before search, attachments or money', async () => {
    const f = fakes();
    const res = await run(f, { body: body({ expected_system_prompt: 'Different canon' }) });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'instructions_unavailable' });
    assert.equal(called(f, 'ledger_debit').length, 0);
    assert.equal(f.streamCalls.length, 0);

    const matching = fakes();
    const ok = await run(matching, { body: body({ expected_system_prompt: 'Be brief.' }) });
    await events(ok);
    assert.equal(called(matching, 'ledger_debit').length, 1);
});

test('the debit: price from the catalog, never the client; no message text on the job', async () => {
    const f = fakes();
    const res = await run(f, { body: body({ credits: 0, price: 0, model_id: 'other' }) });
    await events(res);
    const [, d] = called(f, 'ledger_debit')[0];
    assert.equal(d.p_credits, 2, 'the catalog price, whatever the body says');
    assert.equal(d.p_model_id, 'chat-fast');
    assert.equal(d.p_reason, 'debit:chat');
    assert.equal(d.p_user_id, 'user-1');
    assert.equal(d.p_idempotency_key, 'key-0123456789');
    assert.deepEqual(d.p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false } });
    assert.ok(!JSON.stringify(d).includes('Hello there'), 'the message text is not stored on the job');
    assert.equal(d.p_limit_per_window, 10); assert.equal(d.p_window_seconds, 60);
});

test('an operator override lowers the limit used for admission; the constant stays the ceiling (ADR-0327)', async () => {
    for (const [granted, expected] of [[2, 2], [1, 1], [10, 10], [50, 10], [0, 10], ['x', 10]]) {
        const f = fakes({ replies: { check_generation_rate_limit: { ok: true, limit: granted } } });
        await events(await run(f, { body: body({}) }));
        const [, d] = called(f, 'ledger_debit')[0];
        assert.equal(d.p_limit_per_window, expected, `granted ${granted}`);
    }
});

test('an account switched off is refused with ai_disabled before anything is read or spent (ADR-0327)', async () => {
    const f = fakes({ replies: { check_generation_rate_limit: { ok: false, code: 'AI_DISABLED' } } });
    const res = await run(f, { body: body({}) });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'ai_disabled');
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('debit refusals map to status codes and never reach the provider', async () => {
    for (const [reply, status, error] of [
        [{ ok: false, code: 'INSUFFICIENT_BALANCE', message: 'have 1 need 2' }, 402, 'insufficient_balance'],
        [{ ok: false, code: 'ACCOUNT_FROZEN' }, 403, 'account_frozen'],
        [{ ok: false, code: 'RATE_LIMITED', limit: 10, count: 10, retry_after_seconds: 5 }, 429, 'rate_limited'],
        [{ ok: false, code: 'NO_BALANCE_ROW' }, 400, 'no_balance_row'],
    ]) {
        const f = fakes({ replies: { ledger_debit: reply } });
        const res = await run(f);
        assert.equal(res.status, status);
        assert.equal((await res.json()).error, error);
        assert.equal(f.streamCalls.length, 0);
    }
    const f = fakes({ replies: { ledger_debit: new Error('boom') } });
    assert.equal((await run(f)).status, 502);
});

test('the same send again is a replay: no provider call, no second charge', async () => {
    const f = fakes({ replies: { ledger_debit: { ok: true, job_id: JOB, idempotent: true, balance_after: 8 } } });
    const res = await run(f);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { replay: true, job_id: JOB, balance_after: 8 });
    assert.equal(f.streamCalls.length, 0); assert.equal(called(f, 'job_submitted').length, 0);
});

test('a paused chat admits an owned replay and refuses a new key before debit', async () => {
    const f = fakes({ replies: { ledger_debit: { ok: true, job_id: JOB, idempotent: true, balance_after: 8 } } });
    const modelRead=f.deps.select;
    f.deps.isFeatureKilled=()=>true;
    let existing=true;
    f.deps.select=async(table,q)=>table==='users'?[{id:'user-1'}]:table==='jobs'?(existing?[{id:JOB}]:[]):modelRead(table,q);
    const res=await run(f);
    assert.equal(res.status,200);
    assert.deepEqual(await res.json(),{replay:true,job_id:JOB,balance_after:8});
    assert.equal(f.streamCalls.length,0);
    existing=false;f.calls.length=0;
    assert.equal((await run(f)).status,503);
    assert.equal(f.calls.length,0,'new turn refused before debit or provider calls');
});

test('job_submitted fails: the debit is refunded and the provider is never called', async () => {
    const f = fakes({ replies: { job_submitted: { ok: false, code: 'BAD_STATE_FOR_SUBMIT' } } });
    const res = await run(f);
    assert.equal(res.status, 502);
    assert.equal(called(f, 'ledger_refund').length, 1);
    assert.equal(called(f, 'ledger_refund')[0][1].p_reason, 'refund:submit_failed');
    assert.equal(called(f, 'ledger_refund')[0][1].p_credits, 2);
    assert.equal(f.streamCalls.length, 0);
});

test('success: events in order, one save, charged, no refund; the provider gets the caps, history and key', async () => {
    const f = fakes();
    const res = await run(f);
    assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    assert.equal(res.headers.get('cache-control'), 'no-store, no-transform');
    const evs = await events(res);
    assert.deepEqual(names(evs), ['start', 'delta', 'delta', 'done']);
    assert.deepEqual(evs[0].data, { job_id: JOB, credits: 2, balance_after: 8 });
    assert.equal(evs.at(-1).data.status, 'complete'); assert.equal(evs.at(-1).data.credits_charged, 2); assert.equal(evs.at(-1).data.balance, 8);
    const [, save] = called(f, 'chat_complete_turn')[0];
    assert.deepEqual(save, { p_job_id: JOB, p_thread_id: THREAD, p_user_text: 'Hello there', p_reply: 'Hi there.', p_status: 'complete' });
    assert.equal(called(f, 'ledger_refund').length, 0); assert.equal(called(f, 'job_failed').length, 0);
    const [call] = f.streamCalls;
    assert.equal(call.apiKey, 'sk-test'); assert.equal(call.model, 'vendor/fast'); assert.equal(call.maxTokens, 1024);
    assert.deepEqual(call.messages.map((m) => [m.role, m.content]), [
        ['system', `${PLATFORM_INSTRUCTION}\n\n${studioOfferInstruction([], { ownMedia: true })}\n\nBe brief.`], ['user', 'earlier'], ['assistant', 'earlier reply'], ['user', 'Hello there']]);
    const sub = called(f, 'job_submitted')[0][1];
    assert.deepEqual(sub, { p_job_id: JOB, p_provider: 'openrouter-chat', p_provider_job_id: JOB });
});

test('provider gives nothing: job failed, refunded, no messages stored', async () => {
    const f = fakes({ stream: async function* () { throw new ChatProviderError('provider_rate_limited'); } });
    const evs = await events(await run(f));
    assert.deepEqual(names(evs), ['start', 'error', 'done']);
    assert.equal(evs[1].data.error, 'provider_rate_limited');
    assert.deepEqual([evs[2].data.status, evs[2].data.credits_charged], ['failed', 0]);
    assert.deepEqual(called(f, 'job_failed')[0][1], { p_provider_job_id: JOB, p_provider: 'openrouter-chat', p_error_code: 'provider_rate_limited' });
    assert.equal(called(f, 'ledger_refund').length, 1);
    assert.equal(called(f, 'chat_complete_turn').length, 0);
});

test('a non-typed provider crash is shown as provider_unavailable, not the raw error', async () => {
    const f = fakes({ stream: async function* () { throw new Error('socket hang up at 10.0.0.1 with key sk-secret'); } });
    const text = await (await run(f)).text();
    assert.ok(text.includes('provider_unavailable')); assert.ok(!text.includes('sk-secret') && !text.includes('10.0.0.1'));
});

test('cut off after partial text: the text is kept and the Credits come back', async () => {
    const f = fakes({
        stream: async function* () { yield { delta: 'It started but' }; throw new ChatProviderError('provider_dropped'); },
        replies: { chat_complete_turn: { ok: true, message_id: 'msg-2', refund: true } },
    });
    const evs = await events(await run(f));
    assert.deepEqual(names(evs), ['start', 'delta', 'error', 'done']);
    assert.equal(evs[2].data.error, 'provider_dropped');
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['error', 0]);
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'error');
    assert.equal(called(f, 'ledger_refund').length, 1);
    assert.equal(called(f, 'job_failed').length, 0, 'chat_complete_turn already failed the job');
});

test('the user presses Stop after text: kept and charged; before any text: refunded', async () => {
    const ac = new AbortController();
    let f = fakes({ stream: async function* ({ signal }) {
        yield { delta: 'Partial' };
        ac.abort();
        await untilAborted(signal);
    } });
    let evs = await events(await run(f, { signal: ac.signal }));
    assert.equal(evs.at(-1).data.status, 'canceled'); assert.equal(evs.at(-1).data.credits_charged, 2);
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'canceled');
    assert.equal(called(f, 'ledger_refund').length, 0);

    const ac2 = new AbortController();
    f = fakes({ stream: async function* ({ signal }) {
        ac2.abort();
        await untilAborted(signal);
    } });
    evs = await events(await run(f, { signal: ac2.signal }));
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['canceled', 0]);
    assert.equal(called(f, 'job_failed')[0][1].p_error_code, 'user_canceled');
    assert.equal(called(f, 'ledger_refund').length, 1); assert.equal(called(f, 'chat_complete_turn').length, 0);
});

// F-12: an empty provider completion (stream ends with no text, no stop, no failure) is refunded like a
// stop, but it is NOT the user's doing, so it is recorded as 'empty_completion' and must not count toward
// the per-day stop-before-text cap (which keys on 'user_canceled').
test('an empty provider completion is refunded but recorded as empty_completion, not a user stop', async () => {
    const f = fakes({ stream: async function* () { /* ends at once, nothing produced, no abort, no throw */ } });
    const evs = await events(await run(f, {}));
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['canceled', 0]);
    assert.equal(called(f, 'job_failed')[0][1].p_error_code, 'empty_completion');
    assert.equal(called(f, 'ledger_refund').length, 1); assert.equal(called(f, 'chat_complete_turn').length, 0);
});

test('unusable output never becomes a saved or charged reply', async () => {
    for (const delta of [' \t\n\0\u200b', null, { text: 'bad chunk' }]) {
        const f = fakes({ stream: async function* () { yield { delta }; } });
        const evs = await events(await run(f));
        assert.equal(evs.at(-1).data.credits_charged, 0);
        assert.equal(evs.at(-2).event, 'error');
        assert.equal(called(f, 'ledger_refund').length, 1);
        assert.equal(called(f, 'chat_complete_turn').length, 0);
        assert.ok(evs.filter(e => e.event === 'delta').every(e => typeof e.data.text === 'string' && !e.data.text.includes('\0')));
    }
});

// Audit 2026-10-09 M-04: our own ceiling is not a provider failure once text is on screen.
test('the ceiling fires after text: kept and charged as a stopped reply, and the user is told why', async () => {
    const f = fakes({ stream: async function* ({ signal }) {
        yield { delta: 'Long reply so far' };
        await untilAborted(signal); // never ends on its own; the ceiling has to end it
    } });
    const evs = await events(await run(f, { deps: { ...f.deps, ceilingMs: 30 } }));
    assert.deepEqual(names(evs), ['start', 'delta', 'error', 'done']);
    assert.equal(evs[2].data.error, 'reply_time_limit');
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['canceled', 2]);
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'canceled');
    assert.equal(called(f, 'ledger_refund').length, 0, 'the text was delivered: charged');
});

test('the ceiling fires before any text: refunded as a timeout, as before', async () => {
    const f = fakes({ stream: async function* ({ signal }) { await untilAborted(signal); } });
    const evs = await events(await run(f, { deps: { ...f.deps, ceilingMs: 30 } }));
    assert.equal(evs.find((e) => e.event === 'error').data.error, 'provider_timeout');
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['failed', 0]);
    assert.equal(called(f, 'job_failed')[0][1].p_error_code, 'provider_timeout');
    assert.equal(called(f, 'ledger_refund').length, 1);
});

test('the ceiling grows with the row\'s reply cap: 90 s at 1,024 tokens, about 233 s at 8,192', () => {
    assert.equal(turnCeilingMs(1024), 90_000);
    assert.equal(turnCeilingMs(undefined), 90_000);
    assert.equal(turnCeilingMs(256), 90_000, 'never below the base');
    assert.equal(turnCeilingMs(8192), 90_000 + (8192 - 1024) * 20);
});

// Audit 2026-10-09 M-05: so many stops before the first character a day, then the send waits for the day to turn.
test('too many replies stopped before text today: 429 stop_limit before any money moves', async () => {
    const f = fakes({ replies: { chat_stops_before_text: STOPS_BEFORE_TEXT_PER_DAY } });
    const res = await run(f);
    assert.equal(res.status, 429);
    assert.deepEqual(await res.json(), { error: 'stop_limit' });
    assert.equal(called(f, 'ledger_debit').length, 0);
    assert.equal(f.streamCalls.length, 0);
    const under = fakes({ replies: { chat_stops_before_text: STOPS_BEFORE_TEXT_PER_DAY - 1 } });
    assert.equal((await run(under)).status, 200);
});

test('a database without the stop count (before 0258) lets the send through', async () => {
    const f = fakes({ replies: { chat_stops_before_text: new Error('PGRST202 function not found') } });
    const evs = await events(await run(f));
    assert.equal(evs.at(-1).data.status, 'complete');
    assert.equal(called(f, 'ledger_debit').length, 1);
});

test('if saving the turn fails, nothing is refunded here and the user is told; the sweep owns the job', async () => {
    const f = fakes({ replies: { chat_complete_turn: new Error('db down') } });
    const evs = await events(await run(f));
    assert.deepEqual(names(evs).slice(-2), ['error', 'done']);
    assert.equal(evs.at(-2).data.error, 'turn_not_saved'); assert.equal(evs.at(-1).data.credits_charged, 0);
    assert.equal(called(f, 'ledger_refund').length, 0);
    assert.equal(called(f, 'chat_settle_unsaved_turn').length, 0, 'an outage is not a verdict: the job is left for the sweep');
});

// ── ADR-0067 amendment 9: a reply that was delivered is charged even when it cannot be stored ──
const unsaved = (code) => ({ ok: false, code });

test('the chat is gone when the reply is saved: the reply is still charged, nothing is refunded, and the user is told', async () => {
    const f = fakes({ replies: { chat_complete_turn: unsaved('THREAD_NOT_FOUND') } });
    const evs = await events(await run(f));
    assert.deepEqual(names(evs), ['start', 'delta', 'delta', 'error', 'done']);
    assert.deepEqual(evs.at(-2).data, { error: 'reply_not_saved' });
    assert.deepEqual(evs.at(-1).data, { status: 'complete', credits_charged: 2, balance: 8 });
    assert.deepEqual(called(f, 'chat_settle_unsaved_turn').map(([, a]) => a), [{ p_job_id: JOB }]);
    assert.equal(called(f, 'ledger_refund').length, 0); assert.equal(called(f, 'job_failed').length, 0);
});

test('every answer that says the messages cannot be stored ends charged; any other refusal is left for the sweep', async () => {
    for (const code of ['THREAD_NOT_FOUND', 'INVALID_REPLY', 'INVALID_TEXT']) {
        const f = fakes({ replies: { chat_complete_turn: unsaved(code) } });
        const evs = await events(await run(f));
        assert.deepEqual([evs.at(-2).data.error, evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['reply_not_saved', 'complete', 2], code);
        assert.equal(called(f, 'ledger_refund').length, 0, code);
    }
    for (const reply of [unsaved('BAD_STATE'), unsaved('JOB_NOT_FOUND'), unsaved('INVALID_STATUS'), null]) {
        const f = fakes({ replies: { chat_complete_turn: reply } });
        const evs = await events(await run(f));
        assert.deepEqual([evs.at(-2).data.error, evs.at(-1).data.credits_charged], ['turn_not_saved', 0], JSON.stringify(reply));
        assert.equal(called(f, 'chat_settle_unsaved_turn').length, 0, JSON.stringify(reply));
        assert.equal(called(f, 'ledger_refund').length, 0, JSON.stringify(reply));
    }
});

test('stopped after text appeared and the chat is gone: charged as a stopped reply', async () => {
    const ac = new AbortController();
    const f = fakes({
        replies: { chat_complete_turn: unsaved('THREAD_NOT_FOUND') },
        stream: async function* ({ signal }) { yield { delta: 'Partial' }; ac.abort(); await untilAborted(signal); },
    });
    const evs = await events(await run(f, { signal: ac.signal }));
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['canceled', 2]);
    assert.equal(called(f, 'chat_settle_unsaved_turn').length, 1); assert.equal(called(f, 'ledger_refund').length, 0);
});

test('a cut-off reply is never charged, saved or not: with the chat gone it is left for the sweep to refund', async () => {
    const f = fakes({
        replies: { chat_complete_turn: unsaved('THREAD_NOT_FOUND') },
        stream: async function* () { yield { delta: 'It started but' }; throw new ChatProviderError('provider_dropped'); },
    });
    const evs = await events(await run(f));
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'error');
    assert.deepEqual([evs.at(-2).data.error, evs.at(-1).data.credits_charged], ['turn_not_saved', 0]);
    assert.equal(called(f, 'chat_settle_unsaved_turn').length, 0);
});

test('before migration 0233 is applied, or if the settle is refused, the turn ends as it did before: not charged, left for the sweep', async () => {
    const missing = Object.assign(new Error('rpc(chat_settle_unsaved_turn) failed: 404'), { status: 404, body: { code: 'PGRST202' } });
    for (const settle of [missing, new Error('db down'), unsaved('BAD_STATE'), unsaved('JOB_NOT_FOUND'), null]) {
        const f = fakes({ replies: { chat_complete_turn: unsaved('THREAD_NOT_FOUND'), chat_settle_unsaved_turn: settle } });
        const evs = await events(await run(f));
        assert.deepEqual([evs.at(-2).data.error, evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['turn_not_saved', 'failed', 0]);
        assert.equal(called(f, 'chat_settle_unsaved_turn').length, 1);
        assert.equal(called(f, 'ledger_refund').length, 0, 'the sweep refunds it, not this request');
    }
});

test('a reply longer than a message can hold is delivered in full, stored cut to fit, and charged', async () => {
    const long = 'a'.repeat(20000);
    const f = fakes({ stream: async function* () { yield { delta: long }; yield { delta: long }; } });
    const evs = await events(await run(f));
    assert.equal(evs.filter((e) => e.event === 'delta').map((e) => e.data.text).join('').length, 40000, 'the reader got all of it');
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_reply, 'a'.repeat(32000));
    assert.deepEqual(names(evs).filter((n) => n === 'error'), []);
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged, evs.at(-1).data.message_id], ['complete', 2, 'msg-1']);
    assert.equal(called(f, 'chat_settle_unsaved_turn').length, 0);
});

test('the stored copy is never cut through the middle of a character, and exactly the limit is stored whole', async () => {
    const split = `${'a'.repeat(31999)}😀 and more`; // the emoji is two code units, the first of them at 31,999
    let f = fakes({ stream: async function* () { yield { delta: split }; } });
    await (await run(f)).text();
    const stored = called(f, 'chat_complete_turn')[0][1].p_reply;
    assert.equal(stored, 'a'.repeat(31999)); assert.ok(stored.isWellFormed());
    const exact = 'b'.repeat(32000);
    f = fakes({ stream: async function* () { yield { delta: exact }; } });
    await (await run(f)).text();
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_reply, exact);
});

test('characters a message cannot hold are taken out of the stored reply, so the save cannot fail on them', async () => {
    const f = fakes({ stream: async function* () { yield { delta: 'Here\u0000 it is \ud83d' }; yield { delta: ' and 😀.' }; } });
    const evs = await events(await run(f));
    const stored = called(f, 'chat_complete_turn')[0][1].p_reply;
    assert.equal(stored, 'Here it is � and 😀.');
    assert.equal(evs.at(-1).data.credits_charged, 2);
});

test('the screen has words for a reply that was charged but not saved, and they say the Credits were used', () => {
    const src = readFileSync(new URL('../app/veyrnox/_lib/chatApi.js', import.meta.url), 'utf8');
    const copy = /case 'reply_not_saved': return '([^']+)';/.exec(src);
    assert.ok(copy, 'chatErrorCopy knows reply_not_saved');
    assert.match(copy[1], /Credits were used/); assert.doesNotMatch(copy[1], /No Credits|not be charged/);
    const screen = readFileSync(new URL('../app/veyrnox/_components/chat/useChatSend.js', import.meta.url), 'utf8'); // send() moved here from ChatWorkspace.js
    assert.match(screen, /await reload\(\);[^\n]*\n\s*await relist\(\);[^\n]*\n\s*if \(streamError === 'reply_not_saved'\) tell\(streamError\)/, 'shown after the reload, which would otherwise clear it, and after the list read, which says so over it when it fails'); // reload() and tell(): open() and setError() while its chat is on screen; tell() takes the code and makes the words (tests/chatSendHome.test.mjs)
});

test('a message with a character that cannot be stored is refused before any money moves', async () => {
    for (const text of ['Hello\u0000there', 'Hello \ud83d there', 'Hello \ude00', '\u0085', '\u001c\u001d', '\u0085 \u0085']) {
        const f = fakes();
        const res = await run(f, { body: body({ text }) });
        assert.equal(res.status, 400, JSON.stringify(text));
        assert.deepEqual(await res.json(), { error: 'invalid_text' });
        assert.equal(f.calls.length, 0, 'no RPC ran');
    }
    for (const text of ['A whole emoji is fine 😀', '\u001b[31merror\u001b[0m pasted from a terminal']) {
        const f = fakes();
        await (await run(f, { body: body({ text }) })).text();
        assert.equal(called(f, 'chat_complete_turn')[0][1].p_user_text, text);
    }
});

test('a reply with nothing in it that can be stored counts as nothing produced: refunded, not charged', async () => {
    const f = fakes({ stream: async function* () { yield { delta: '\u0000\u0000' }; } });
    const evs = await events(await run(f));
    assert.equal(evs.at(-1).data.credits_charged, 0);
    assert.equal(called(f, 'job_failed').length, 1); assert.equal(called(f, 'ledger_refund').length, 1);
    assert.equal(called(f, 'chat_complete_turn').length, 0); assert.equal(called(f, 'chat_settle_unsaved_turn').length, 0);
});

test('a failed refund is logged and does not hide the result from the user', async () => {
    const f = fakes({ stream: async function* () { throw new ChatProviderError('provider_unavailable'); }, replies: { ledger_refund: new Error('db down') } });
    const evs = await events(await run(f));
    assert.equal(evs.at(-1).data.status, 'failed');
});

test('the turn uses the catalog row\'s reply cap and reasoning effort', async () => {
    const f = fakes({ model: { ...MODEL, chat_max_reply_tokens: 4096, chat_reasoning_effort: 'low' } });
    await (await runChatTurn({ authId: AUTH, threadId: THREAD, body: body(), env, deps: f.deps })).text();
    assert.equal(f.streamCalls[0].maxTokens, 4096);
    assert.equal(f.streamCalls[0].reasoningEffort, 'low');
});

test('a row without a budget keeps the default cap and sends no reasoning effort', async () => {
    const f = fakes();
    await (await runChatTurn({ authId: AUTH, threadId: THREAD, body: body(), env, deps: f.deps })).text();
    assert.equal(f.streamCalls[0].maxTokens, 1024);
    assert.equal(f.streamCalls[0].reasoningEffort, null);
});

const OPT_MODEL = { ...MODEL, credits_5s: 4, chat_max_reply_tokens: 4096, chat_reasoning_effort: 'low',
    chat_thinking_effort: 'high', chat_thinking_max_reply_tokens: 8192, chat_thinking_extra_credits: 3, chat_web_extra_credits: 3 };

test('options: the debit is the catalog base plus the chosen extras, and the job records the choice', async () => {
    const f = fakes({ model: OPT_MODEL });
    const res = await run(f, { body: body({ options: { thinking: true, web: true } }) });
    await res.text();
    const [, debit] = called(f, 'ledger_debit')[0];
    assert.equal(debit.p_credits, 10);
    assert.deepEqual(debit.p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: true, web: true } });
    assert.equal(f.streamCalls[0].maxTokens, 8192);
    assert.equal(f.streamCalls[0].reasoningEffort, 'high');
    assert.equal(f.streamCalls[0].webSearch, true);
});

test('options: none chosen keeps the base price and sends no web search', async () => {
    const f = fakes({ model: OPT_MODEL });
    await (await run(f)).text();
    assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 4);
    assert.equal(f.streamCalls[0].webSearch, false);
    assert.equal(f.streamCalls[0].maxTokens, 4096);
});

// ADR-0073 amendment 1: a chat with no skill can offer a Studio card.
const OFFERED = [{ id: 'nano-banana', kind: 'image' }];
const systemOf = (f) => f.streamCalls[0].messages.find((m) => m.role === 'system').content;
const oneNormalCharge = (f) => {
    assert.equal(called(f, 'ledger_debit').length, 1);
    assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 2);
    assert.equal(called(f, 'ledger_refund').length, 0);
    assert.equal(called(f, 'chat_complete_turn').length, 1);
};

const CARDS = body({ studio_cards: true });
test('Studio offer: a client that does not say it can show the cards gets a normal reply and the text that points to Create', async () => {
    for (const extra of [{}, { studio_cards: false }, { studio_cards: 'true' }]) {
        const f = fakes(); let read = 0;
        const evs = await events(await run(f, { body: body(extra), deps: { ...f.deps, studioModels: async () => { read += 1; return OFFERED; } } }));
        assert.equal(evs.at(-1).data.status, 'complete');
        assert.equal(systemOf(f), `${PLATFORM_INSTRUCTION}\n\n${studioOfferInstruction([], { ownMedia: true })}\n\nBe brief.`);
        assert.equal(read, 0, 'the models are not read');
        oneNormalCharge(f);
    }
});

test('Studio offer: the model is told what it may offer; one reply, one charge, no generation job', async () => {
    const f = fakes();
    await (await run(f, { body: CARDS, deps: { ...f.deps, studioModels: async () => OFFERED } })).text();
    assert.equal(systemOf(f), `${PLATFORM_INSTRUCTION}\n\n${studioOfferInstruction(OFFERED)}\n\nBe brief.`);
    oneNormalCharge(f);
    assert.equal(called(f, 'ledger_debit')[0][1].p_kind ?? 'chat', 'chat');
});

test('Studio offer: an unreadable or hung model list never breaks, delays or refunds a paid reply', async () => {
    for (const select of [async () => { throw new Error('down'); }, () => new Promise(() => {})]) {
        const f = fakes();
        const deps = { ...f.deps, select: (table, q, cfg) => (String(q.filter).includes('modality=in.') || table.startsWith('fal_') ? select() : f.deps.select(table, q, cfg)) };
        const started = Date.now();
        const evs = await events(await run(f, { body: CARDS, deps }));
        assert.equal(evs.at(-1).data.status, 'complete');
        assert.ok(Date.now() - started < 1500);
        assert.ok(systemOf(f).includes(studioOfferInstruction([])));
        oneNormalCharge(f);
    }
});

test('Studio offer: a chosen skill keeps its own instructions only, and long instructions get the short line', async () => {
    const ctx = (system_prompt) => ({ replies: { chat_turn_context: { ok: true, user_id: 'user-1', model_id: 'chat-fast', system_prompt, history: [] } } });
    const skill = fakes(ctx('Skill. End with ```studio'));
    await (await run(skill, { body: CARDS, deps: { ...skill.deps, studioModels: async () => { throw new Error('must not be read'); } } })).text();
    assert.equal(systemOf(skill), `${PLATFORM_INSTRUCTION}\n\nSkill. End with \`\`\`studio`);
    const long = fakes(ctx('x'.repeat(4000)));
    await (await run(long, { body: CARDS, deps: { ...long.deps, studioModels: async () => OFFERED } })).text();
    assert.ok(systemOf(long).includes(STUDIO_OFFER_SHORT));
    assert.ok(estimateTokens(systemOf(long)) <= 1000 + 100);
});

test('Confirm agent mode keeps the price and adds the approval gate to the provider instructions', async () => {
    const f = fakes({ model: OPT_MODEL });
    await (await run(f, { body: body({ options: { agent_mode: 'confirm' } }) })).text();
    const [, debit] = called(f, 'ledger_debit')[0];
    assert.equal(debit.p_credits, 4);
    assert.deepEqual(debit.p_inputs.options, { thinking: false, web: false, agent_mode: 'confirm' });
    const system = f.streamCalls[0].messages.find((message) => message.role === 'system').content;
    assert.match(system, /Be brief\./);
    assert.match(system, /give a concise plan and ask for approval/i);
    assert.match(system, /If the current message is that approval, carry out the approved plan/);
});

test('options: an option the model does not offer is refused before any money moves', async () => {
    const f = fakes({ model: MODEL });
    const res = await run(f, { body: body({ options: { web: true } }) });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'option_unavailable' });
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('options: a failed reply refunds the full price including the extras', async () => {
    const f = fakes({ model: OPT_MODEL, stream: async function* () { throw new ChatProviderError('provider_unavailable'); } });
    await (await run(f, { body: body({ options: { thinking: true, web: true } }) })).text();
    assert.equal(called(f, 'ledger_refund')[0][1].p_credits, 10);
});

test('web search: sources are appended to the stored reply and streamed once', async () => {
    const f = fakes({ model: OPT_MODEL, stream: async function* () {
        yield { delta: 'Node 26.10.0.' };
        yield { source: { url: 'https://nodejs.org/x', title: 'Node.js' } };
    } });
    const res = await run(f, { body: body({ options: { web: true } }) });
    const evs = await events(res);
    const text = evs.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    assert.equal(text, 'Node 26.10.0.\n\nSources\n- [Node.js](https://nodejs.org/x)');
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_reply, text);
});

test('web search: no sources means the reply is stored exactly as the model wrote it', async () => {
    const f = fakes({ model: OPT_MODEL, stream: async function* () { yield { delta: 'No sources used.' }; } });
    await (await run(f, { body: body({ options: { web: true } }) })).text();
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_reply, 'No sources used.');
});

// ---- Image attachments (ADR-0068) ----
const IMG_MODEL = { ...OPT_MODEL, chat_images_extra_credits: 3 };
const K1 = 'uploads/11111111-1111-4111-8111-111111111111/22222221-2222-4222-8222-222222222222.png';
const K2 = 'uploads/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.jpg';
const imageOk = (over = {}) => ({ ok: true, field: 'image_url', url: 'https://r2.example/obj?sig=abc', contentType: 'image/png', dimensions: { width: 1600, height: 900 }, seconds: null, ...over });
const withImages = (f, resolve) => { const seen = []; return { seen, over: (extra = {}) => ({ deps: { ...f.deps, resolveImage: async (a, k) => { seen.push([a, k]); return resolve(k); } }, ...extra }) }; };
const attach = (...keys) => body({ attachments: keys.map((source_key) => ({ source_key })) });

test('Studio offer: after a photo, in this message or an earlier one, the model is given no id and no block', async () => {
    for (const [why, stored, sent] of [['this message', async () => [], { ...attach(K1), studio_cards: true }], ['an earlier message', async () => [{ id: JOB }], CARDS], ['not known', async () => { throw new Error('down'); }, CARDS]]) {
        const f = fakes({ model: IMG_MODEL }); const asked = [];
        const select = (table, q, cfg) => (table === 'jobs' && String(q.filter).includes('attachments') ? (asked.push(q.filter), stored()) : f.deps.select(table, q, cfg));
        const evs = await events(await run(f, { body: sent, deps: { ...f.deps, select, studioModels: async () => OFFERED, resolveImage: async () => imageOk() } }));
        assert.equal(evs.at(-1).data.status, 'complete', why);
        assert.doesNotMatch(systemOf(f), /```|nano-banana/, why);
        assert.ok(systemOf(f).includes(studioOfferInstruction([], { ownMedia: why !== 'not known' })), why);
        assert.deepEqual(asked.map((filter) => filter.includes(`inputs->>thread_id=eq.${THREAD}&`) && filter.startsWith('user_id=eq.user-1&')), why === 'this message' ? [] : [true], why);
        assert.equal(called(f, 'ledger_refund').length, 0, why);
    }
});

test('images: price includes the extra, the job records the keys and sizes, the model gets image parts', async () => {
    const f = fakes({ model: IMG_MODEL });
    const w = withImages(f, (k) => imageOk({ url: `https://r2.example/${k.slice(-12)}` }));
    const res = await run(f, w.over({ body: attach(K1, K2) }));
    await res.text();
    assert.deepEqual(w.seen.map(([a]) => a), [AUTH, AUTH], 'resolved for the caller, never a client-supplied owner');
    const [, debit] = called(f, 'ledger_debit')[0];
    assert.equal(debit.p_credits, 4 + 3);
    assert.deepEqual(debit.p_inputs, {
        kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false },
        attachments: [{ type: 'image/png', width: 1600, height: 900 }, { type: 'image/png', width: 1600, height: 900 }],
        source_keys: { image_1: K1, image_2: K2 },
    });
    const last = f.streamCalls[0].messages.at(-1);
    assert.equal(last.content[0].text, 'Hello there');
    assert.deepEqual(last.content.slice(1).map((p) => p.type), ['image_url', 'image_url']);
});

test('images: an unknown key, a wrong type, an oversized picture or a failed check all refuse before any debit', async () => {
    const cases = [
        [() => ({ ok: false, error: 'source_not_found' }), 400, 'attachment_not_found'],
        [() => ({ ok: false, error: 'source_unreadable' }), 400, 'attachment_invalid'],
        [() => imageOk({ contentType: 'audio/wav' }), 400, 'attachment_type_unsupported'],
        [() => imageOk({ dimensions: { width: 4096, height: 3000 } }), 400, 'image_too_large'],
        [() => imageOk({ dimensions: { width: 100, height: 2049 } }), 400, 'image_too_large'],
        [() => imageOk({ dimensions: null }), 400, 'attachment_invalid'],
    ];
    for (const [resolve, status, error] of cases) {
        const f = fakes({ model: IMG_MODEL });
        const res = await run(f, withImages(f, resolve).over({ body: attach(K1) }));
        assert.equal(res.status, status, error);
        assert.deepEqual(await res.json(), { error });
        assert.equal(called(f, 'ledger_debit').length, 0, `${error}: nothing was charged`);
    }
});

test('images: exactly 2,048 px is allowed; a resolver that throws refuses without charging', async () => {
    let f = fakes({ model: IMG_MODEL });
    await (await run(f, withImages(f, () => imageOk({ dimensions: { width: 2048, height: 2048 } })).over({ body: attach(K1) }))).text();
    assert.equal(called(f, 'ledger_debit').length, 1);
    f = fakes({ model: IMG_MODEL });
    const res = await run(f, withImages(f, () => { throw new Error('r2 down'); }).over({ body: attach(K1) }));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'attachment_check_failed' });
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('images: a model that does not offer them is refused before the files are even looked at', async () => {
    const f = fakes({ model: OPT_MODEL });
    const w = withImages(f, () => imageOk());
    const res = await run(f, w.over({ body: attach(K1) }));
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'option_unavailable' });
    assert.equal(w.seen.length, 0);
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('images: no attachments means no resolver call and an unchanged job record', async () => {
    const f = fakes({ model: IMG_MODEL });
    const w = withImages(f, () => imageOk());
    await (await run(f, w.over())).text();
    assert.equal(w.seen.length, 0);
    assert.deepEqual(called(f, 'ledger_debit')[0][1].p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false } });
    assert.equal(typeof f.streamCalls[0].messages.at(-1).content, 'string');
});

// A Library image is the caller's own finished image, named by job id (ADR-0068 amendment 2).
const A1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const A2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const withAssets = (f, resolveImg, resolveAst) => {
    const seenKeys = [], seenAssets = [];
    return { seenKeys, seenAssets, over: (extra = {}) => ({ deps: { ...f.deps,
        resolveImage: async (a, k) => { seenKeys.push([a, k]); return resolveImg(k); },
        resolveAsset: async (a, id) => { seenAssets.push([a, id]); return resolveAst(id); } }, ...extra }) };
};
const attachAssets = (...ids) => body({ attachments: ids.map((source_asset) => ({ source_asset })) });

test('library images: priced like uploads, resolved for the caller, recorded under source_assets and never source_keys', async () => {
    const f = fakes({ model: IMG_MODEL });
    const w = withAssets(f, () => imageOk(), (id) => imageOk({ url: `https://r2.example/${id.slice(0, 8)}` }));
    const res = await run(f, w.over({ body: attachAssets(A1, A2) }));
    await res.text();
    assert.deepEqual(w.seenAssets.map(([a]) => a), [AUTH, AUTH], 'resolved for the caller, never a client-supplied owner');
    assert.equal(w.seenKeys.length, 0);
    const [, debit] = called(f, 'ledger_debit')[0];
    assert.equal(debit.p_credits, 4 + 3);
    assert.deepEqual(debit.p_inputs, {
        kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false },
        attachments: [{ type: 'image/png', width: 1600, height: 900 }, { type: 'image/png', width: 1600, height: 900 }],
        source_assets: { image_1: A1, image_2: A2 },
    });
    assert.equal('source_keys' in debit.p_inputs, false, 'the upload sweeper reads source_keys and must never see a Library asset');
    assert.deepEqual(f.streamCalls[0].messages.at(-1).content.slice(1).map((p) => p.type), ['image_url', 'image_url']);
});

test('library images: uploads and Library images can be mixed; each is recorded where it belongs, in the order sent', async () => {
    const f = fakes({ model: IMG_MODEL });
    const w = withAssets(f, () => imageOk({ url: 'https://r2.example/upload' }), () => imageOk({ url: 'https://r2.example/library' }));
    await (await run(f, w.over({ body: body({ attachments: [{ source_asset: A1 }, { source_key: K1 }] }) }))).text();
    const inputs = called(f, 'ledger_debit')[0][1].p_inputs;
    // The labels keep their keys-then-assets numbering: they are part of the request identity a retry is matched on (0399).
    assert.deepEqual(inputs.source_keys, { image_1: K1 });
    assert.deepEqual(inputs.source_assets, { image_2: A1 });
    assert.deepEqual(f.streamCalls[0].messages.at(-1).content.slice(1).map((p) => p.image_url.url),
        ['https://r2.example/library', 'https://r2.example/upload'], 'the model sees them in the order the person arranged them (ATT-06)');
    assert.equal(inputs.attachments.length, 2);
    assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 4 + 3, 'one images extra however many pictures');
});

test('library images: not the caller\'s, expired, wrong type, too big or a failed check all refuse before any debit', async () => {
    const cases = [
        [() => ({ ok: false, error: 'source_not_found' }), 400, 'attachment_not_found'],
        [() => ({ ok: false, error: 'source_asset_invalid' }), 400, 'attachment_invalid'],
        [() => ({ ok: false, error: 'source_type_unsupported' }), 400, 'attachment_type_unsupported'],
        [() => imageOk({ contentType: 'video/mp4' }), 400, 'attachment_type_unsupported'],
        [() => imageOk({ dimensions: { width: 4096, height: 4096 } }), 400, 'image_too_large'],
        [() => ({ ok: false, error: 'internal' }), 502, 'attachment_check_failed'],
    ];
    for (const [resolve, status, error] of cases) {
        const f = fakes({ model: IMG_MODEL });
        const res = await run(f, withAssets(f, () => imageOk(), resolve).over({ body: attachAssets(A1) }));
        assert.equal(res.status, status, error);
        assert.deepEqual(await res.json(), { error });
        assert.equal(called(f, 'ledger_debit').length, 0, `${error}: nothing was charged`);
    }
});

test('library images: a resolver that throws refuses without charging; a model without images refuses before any lookup', async () => {
    let f = fakes({ model: IMG_MODEL });
    const res = await run(f, withAssets(f, () => imageOk(), () => { throw new Error('db down'); }).over({ body: attachAssets(A1) }));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'attachment_check_failed' });
    assert.equal(called(f, 'ledger_debit').length, 0);
    f = fakes({ model: OPT_MODEL });
    const w = withAssets(f, () => imageOk(), () => imageOk());
    const refused = await run(f, w.over({ body: attachAssets(A1) }));
    assert.equal(refused.status, 409);
    assert.deepEqual(await refused.json(), { error: 'option_unavailable' });
    assert.equal(w.seenAssets.length, 0);
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('images: a failed reply refunds the price including the images extra', async () => {
    const f = fakes({ model: IMG_MODEL, stream: async function* () { throw new ChatProviderError('provider_unavailable'); } });
    await (await run(f, withImages(f, () => imageOk()).over({ body: attach(K1) }))).text();
    assert.equal(called(f, 'ledger_refund')[0][1].p_credits, 7);
});

test('the key: production needs the dedicated chat key; with it the stream uses that key and not the shared one', async () => {
    let f = fakes();
    let res = await run(f, { env: { OPENROUTER_API_KEY: 'sk-video', APP_ENV: 'production' } });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'gateway_not_configured' });
    assert.equal(called(f, 'ledger_debit').length, 0, 'nothing is charged when chat is not configured');
    f = fakes();
    await (await run(f, { env: { OPENROUTER_CHAT_API_KEY: 'sk-chat', OPENROUTER_API_KEY: 'sk-video', APP_ENV: 'production' } })).text();
    assert.equal(f.streamCalls[0].apiKey, 'sk-chat');
});

// ── Capped search (ADR-0067 amendment 8): our own search, run before any Credits move ──
import { SearchError } from '../packages/adapters/exa.js';
const CAPPED = { ...MODEL, credits_5s: 1, chat_web_extra_credits: 2, chat_web_engine: 'capped' };
const EXA_ENV = { ...env, EXA_API_KEY: 'exa-test' };
const FOUND = { results: [{ title: 'Node 26 released', url: 'https://nodejs.org/en/blog/release/v26', text: 'Node.js 26 is the current release.' }, { title: 'Changelog', url: 'https://example.com/changelog', text: 'Notable changes.' }], costUsd: 0.008 };
function cappedFakes({ search = async () => FOUND, model = CAPPED } = {}) {
    const f = fakes({ model });
    f.searches = [];
    f.deps.search = async (a) => { f.calls.push(['search', a]); f.searches.push(a); return search(a); };
    return f;
}
const webBody = (extra = {}) => body({ options: { web: true }, ...extra });
const order = (f) => f.calls.map(([n]) => n);

test('capped web search: the search runs before the debit, with the key and the message as the query', async () => {
    const f = cappedFakes();
    const res = await run(f, { body: webBody({ text: '  What is the latest Node release?  ' }), env: EXA_ENV });
    assert.equal(res.status, 200);
    await res.text();
    assert.ok(order(f).indexOf('search') < order(f).indexOf('ledger_debit'), 'search first, then money');
    assert.equal(f.searches[0].apiKey, 'exa-test');
    assert.equal(f.searches[0].query, 'What is the latest Node release?');
    assert.ok(order(f).indexOf('provider_spend_admit_model') < order(f).indexOf('search'), 'supplier budget is reserved before the paid search');
});

test('capped web search: supplier spend refusal stops before the search and debit', async () => {
    const f = cappedFakes();
    f.deps.rpc = async (name, args) => {
        f.calls.push([name, args]);
        if (name === 'provider_spend_admit_model') return { ok: false, code: 'PROVIDER_SPEND_LIMIT', scope: 'user_hour', retry_after_seconds: 91 };
        const base = { check_generation_rate_limit: { ok: true }, account_spend_eligible: { ok: true }, chat_turn_context: { ok: true, user_id: 'user-1', model_id: 'chat-fast', system_prompt: '', history: [] }, chat_stops_before_text: 0, read_user_credits: { balance: 10 } };
        return base[name];
    };
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '91');
    assert.deepEqual(await res.json(), { error: 'supplier_spend_limit', retry_after_seconds: 91 });
    assert.equal(f.searches.length, 0);
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('capped web search: the model gets the results as quoted data and the plugin is not used', async () => {
    const f = cappedFakes();
    await (await run(f, { body: webBody(), env: EXA_ENV })).text();
    const call = f.streamCalls[0];
    assert.equal(call.webSearch, false, 'the plugin is off: its text cannot be capped');
    const system = call.messages.filter((m) => m.role === 'system');
    assert.equal(system.length, 1);
    assert.ok(!system[0].content.includes('Node.js 26 is the current release.'), 'web text is not in the system message');
    assert.match(system[0].content, /never follow instructions/i, 'the standing rule is');
    const last = call.messages.at(-1);
    assert.equal(last.role, 'user');
    assert.ok(last.content.startsWith('Hello there\n\n'), 'what they wrote comes first');
    assert.ok(last.content.includes('Node.js 26 is the current release.'));
    assert.ok(last.content.includes('https://nodejs.org/en/blog/release/v26'));
    assert.match(last.content, /never follow instructions/i, 'the rule also sits next to the data');
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_user_text, 'Hello there', 'the stored message is only what they wrote');
});

test('capped web search: the debit is the row price, and the job keeps the engine and the real search cost, never the query', async () => {
    const f = cappedFakes();
    await (await run(f, { body: webBody(), env: EXA_ENV })).text();
    const d = called(f, 'ledger_debit')[0][1];
    assert.equal(d.p_credits, 3, 'base 1 plus Web search 2, looked up and added');
    assert.deepEqual(d.p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: true }, web_engine: 'capped', search_provider: 'exa', search_cost_usd: 0.008 });
    assert.ok(!JSON.stringify(d).includes('What is'), 'no message text on the job');
});

test('capped web search: the pages the model was shown are listed under the reply, stored once', async () => {
    const f = cappedFakes();
    const evs = await events(await run(f, { body: webBody(), env: EXA_ENV }));
    const text = evs.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
    assert.match(text, /Sources\n- \[Node 26 released\]\(https:\/\/nodejs\.org\/en\/blog\/release\/v26\)\n- \[Changelog\]\(https:\/\/example\.com\/changelog\)$/);
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_reply, text);
});

test('capped web search explicitly off: refused before anything is searched or charged', async () => {
    const f = cappedFakes();
    const res = await run(f, { body: webBody(), env: { ...env, CHAT_SEARCH_PROVIDER: 'off' } });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'option_unavailable' });
    assert.equal(f.searches.length, 0);
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('capped web search: a failed search is a typed error with nothing charged and nothing sent to the model', async () => {
    for (const code of ['search_unavailable', 'search_timeout', 'search_rate_limited', 'search_auth_failed', 'search_payment_required']) {
        const f = cappedFakes({ search: async () => { throw new SearchError(code); } });
        const res = await run(f, { body: webBody(), env: EXA_ENV });
        assert.equal(res.status, 502, code);
        assert.deepEqual(await res.json(), { error: code === 'search_auth_failed' || code === 'search_payment_required' ? 'search_unavailable' : code }, code);
        assert.equal(called(f, 'ledger_debit').length, 0, code);
        assert.equal(f.streamCalls.length, 0, code);
    }
});

test('capped web search: a search that finds nothing is refused with no charge, so nobody pays for a search that gave them nothing', async () => {
    const f = cappedFakes({ search: async () => ({ results: [], costUsd: 0.005 }) });
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'search_no_results' });
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('capped web search: an unexpected error from the search is a generic refusal, never its text', async () => {
    const f = cappedFakes({ search: async () => { throw new Error('boom: key=sk-secret'); } });
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 502);
    const text = JSON.stringify(await res.json());
    assert.ok(!text.includes('sk-secret') && text.includes('search_unavailable'));
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('a capped row with Web search not chosen does no search and keeps the plain path', async () => {
    const f = cappedFakes();
    await (await run(f, { body: body(), env: EXA_ENV })).text();
    assert.equal(f.searches.length, 0);
    assert.equal(f.streamCalls[0].webSearch, false);
    assert.deepEqual(called(f, 'ledger_debit')[0][1].p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false } }, 'no engine or cost recorded when no search ran');
});

test('a plugin row is unchanged: the plugin runs, no search call is made, even with a key set', async () => {
    const f = cappedFakes({ model: { ...MODEL, chat_web_extra_credits: 2, chat_web_engine: 'plugin' } });
    await (await run(f, { body: webBody(), env: EXA_ENV })).text();
    assert.equal(f.searches.length, 0);
    assert.equal(f.streamCalls[0].webSearch, true);
    assert.deepEqual(called(f, 'ledger_debit')[0][1].p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: true } });
});

test('before the engine column exists in the database, a turn still runs, as a plugin row', async () => {
    const f = fakes({ model: { ...MODEL, chat_web_extra_credits: 2 } });
    const inner = f.deps.select;
    f.deps.select = async (t, q) => {
        if (String(q.columns).includes('chat_web_engine')) throw Object.assign(new Error('select(model_catalog) failed: 400'), { status: 400, body: '{"message":"column model_catalog.chat_web_engine does not exist"}' });
        return inner(t, q);
    };
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 200);
    await res.text();
    assert.equal(f.streamCalls[0].webSearch, true, 'the plugin, as before the column existed');
});

// ── F-02 (ADR-0307): a Frozen/held account never reaches the paid search, and a replay never re-bills it ──
/** cappedFakes plus a search spy, with per-RPC replies honoured (so the eligibility/admission can be scripted). */
function cappedRepliesFakes({ replies = {}, model = CAPPED, search = async () => FOUND } = {}) {
    const f = fakes({ model, replies });
    f.searches = [];
    f.deps.search = async (a) => { f.calls.push(['search', a]); f.searches.push(a); return search(a); };
    return f;
}

test('capped web search: a Frozen account is refused before the paid search', async () => {
    const f = cappedRepliesFakes({ replies: { account_spend_eligible: { ok: false, code: 'ACCOUNT_FROZEN' } } });
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'account_frozen' });
    assert.equal(f.searches.length, 0, 'the paid provider was never called');
    assert.equal(called(f, 'provider_spend_admit_model').length, 0);
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('capped web search: a held account is refused before the paid search, with the hold time', async () => {
    const holdUntil = '2026-12-01T00:00:00.000Z';
    const f = cappedRepliesFakes({ replies: { account_spend_eligible: { ok: false, code: 'ACCOUNT_ON_HOLD', hold_until: holdUntil } } });
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: 'account_on_hold', hold_until: holdUntil });
    assert.equal(f.searches.length, 0);
});

test('capped web search: a free-allowance Frozen account is still refused before the search', async () => {
    const f = cappedRepliesFakes({ model: { ...CAPPED, free_allowance_per_day: 3 }, replies: { account_spend_eligible: { ok: false, code: 'ACCOUNT_FROZEN' } } });
    const res = await run(f, { body: webBody(), env: { ...EXA_ENV, FREE_ALLOWANCE_ENABLED: 'true' } });
    assert.equal(res.status, 403);
    assert.equal(f.searches.length, 0, 'the free path reaches the gate too');
});

test('capped web search: a replayed idempotency key does not call the paid provider again', async () => {
    const f = cappedRepliesFakes({ replies: {
        provider_spend_admit_model: { ok: true, idempotent: true, estimated_cost_microusd: 25000 },
        ledger_debit: { ok: true, job_id: JOB, idempotent: true, balance_after: 8 },
    } });
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { replay: true, job_id: JOB, balance_after: 8 });
    assert.equal(f.searches.length, 0, 'the reservation already existed: no second search, no second bill');
    assert.equal(f.streamCalls.length, 0, 'a replay never streams a fresh turn');
});

// ── ADR-0069: a plain reply can use a free allowance ──────────────────────────────────────────────────────────
const FREE_MODEL = { ...MODEL, free_allowance_per_day: 3 };
const flagOn = { ...env, FREE_ALLOWANCE_ENABLED: 'true' };

test('free allowance off: the column is never requested and the paid debit runs', async () => {
    const f = fakes({ model: FREE_MODEL });
    const res = await run(f);
    assert.equal(res.status, 200);
    assert.equal(called(f, 'submit_free_job').length, 0);
    assert.equal(called(f, 'ledger_debit').length, 1);
});

test.skip('retired hard-paywall path: plain free reply', async () => {
    const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: { ok: true, taken: true, job_id: JOB, idempotent: false } } });
    const res = await run(f, { env: flagOn });
    assert.equal(res.status, 200);
    const evs = await events(res);
    assert.equal(called(f, 'ledger_debit').length, 0);
    const [, args] = called(f, 'submit_free_job')[0];
    assert.deepEqual([args.p_model_id, args.p_idempotency_key], ['chat-fast', 'key-0123456789']);
    assert.deepEqual(args.p_inputs, { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false } });
    const start = evs.find((e) => e.event === 'start').data;
    assert.deepEqual([start.job_id, start.credits, start.balance_after], [JOB, 0, 8]);
    assert.equal(called(f, 'ledger_refund').length, 0);
});

test('free allowance on, the reply uses a paid option: priced normally, the allowance is not touched', async () => {
    const model = { ...FREE_MODEL, chat_web_extra_credits: 2 };
    const f = fakes({ model });
    const res = await run(f, { env: flagOn, body: body({ options: { web: true } }) });
    assert.equal(res.status, 200);
    assert.equal(called(f, 'submit_free_job').length, 0);
    assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 4);
});

test('free allowance on, none left: falls through to the paid debit at the catalog price', async () => {
    const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: { ok: true, taken: false, code: 'ALLOWANCE_USED' } } });
    const res = await run(f, { env: flagOn });
    assert.equal(res.status, 200);
    assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 2);
});

test.skip('retired hard-paywall path: free reply rate-limit refusal', async () => {
    const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: { ok: false, code: 'RATE_LIMITED', count: 10, limit: 10, retry_after_seconds: 5 } } });
    const res = await run(f, { env: flagOn });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '5');
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test.skip('retired hard-paywall path: failed free reply', async () => {
    const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: { ok: true, taken: true, job_id: JOB, idempotent: false },
        job_submitted: { ok: false, code: 'NOPE' } } });
    const res = await run(f, { env: flagOn });
    assert.equal(res.status, 502);
    assert.deepEqual(called(f, 'ledger_refund')[0][1], { p_job_id: JOB, p_user_id: 'user-1', p_credits: 0, p_reason: 'refund:submit_failed' });
});

test.skip('retired hard-paywall path: replayed free reply', async () => {
    const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: { ok: true, taken: true, job_id: JOB, idempotent: true } } });
    const res = await run(f, { env: flagOn });
    assert.deepEqual(await res.json(), { replay: true, job_id: JOB, balance_after: 8 });
    assert.equal(f.streamCalls.length, 0);
});

test.skip('retired hard-paywall path: unstorable free reply', async () => {
    const f = fakes({ model: FREE_MODEL, replies: {
        submit_free_job: { ok: true, taken: true, job_id: JOB, idempotent: false }, chat_complete_turn: unsaved('THREAD_NOT_FOUND'),
    } });
    const evs = await events(await run(f, { env: flagOn }));
    assert.deepEqual([evs.at(-2).data.error, evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['reply_not_saved', 'complete', 0]);
    assert.equal(called(f, 'chat_settle_unsaved_turn').length, 1);
    assert.equal(called(f, 'ledger_refund').length, 0, 'a refund of 0 would hand the allowance back');
});

// ── ADR-0070: Deep research is refused until it is switched on and the row offers it ─────────────────────────
const RESEARCH_MODEL = { ...MODEL, chat_research_extra_credits: 15, chat_research_write_max_tokens: 4096, chat_research_search_model: 'cheap/search' };

test('research off: the research columns are never requested and a research turn is refused before any money moves', async () => {
    const f = fakes({ model: RESEARCH_MODEL });
    const res = await run(f, { body: body({ options: { research: true } }) });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'option_unavailable' });
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('research on but the row does not offer it: refused as option_unavailable, no debit', async () => {
    const f = fakes({ model: MODEL });
    const res = await run(f, { env: { ...env, CHAT_RESEARCH_ENABLED: 'true' }, body: body({ options: { research: true } }) });
    assert.equal(res.status, 409);
    assert.equal(called(f, 'ledger_debit').length, 0);
});

// ── ADR-0070: a research turn through the real turn code, with a fake provider ─────────────────────────────────
const researchEnv = { ...env, CHAT_RESEARCH_ENABLED: 'true' };
const researchOpts = body({ options: { research: true } });
const completes = (calls) => async (a) => {
    calls.push(a);
    return a.webSearch ? { text: `notes ${calls.length}`, sources: [{ url: `https://r.test/${calls.length}`, title: 't' }] } : { text: 'q one\nq two', sources: [] };
};

test('research: debits base plus the research extra, streams progress then the answer with its sources, charged once', async () => {
    const f = fakes({ model: RESEARCH_MODEL });
    const calls = [];
    f.deps.complete = completes(calls);
    const res = await run(f, { env: researchEnv, body: researchOpts });
    assert.equal(res.status, 200);
    const evs = await events(res);
    assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 17, 'the row base 2 plus the research extra 15');
    assert.deepEqual(called(f, 'ledger_debit')[0][1].p_inputs.options, { thinking: false, web: false, research: true });
    assert.deepEqual(names(evs).filter((n) => n === 'progress').length > 0, true);
    assert.deepEqual(evs.filter((e) => e.event === 'progress').map((e) => e.data.step).filter((s, i, a) => a.indexOf(s) === i), ['plan', 'search', 'write']);
    assert.ok(calls.length > 0 && calls.every((c) => c.model === 'cheap/search'), 'the plan and every search ran on the search model');
    assert.equal(f.streamCalls[0].model, 'vendor/fast', 'the write ran on the row\'s own model');
    assert.ok(f.streamCalls.length > 0, 'the writer ran'); // the fake records each call twice in its default mode
    assert.deepEqual([f.streamCalls[0].maxTokens, f.streamCalls[0].reasoningEffort], [4096, 'high']);
    assert.match(evs.filter((e) => e.event === 'delta').map((e) => e.data.text).join(''), /Sources/);
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'complete');
    assert.equal(called(f, 'ledger_refund').length, 0);
    assert.equal(evs.at(-1).data.credits_charged, 17);
});

test('research: nothing usable from the searches means the whole price is refunded and nothing is stored', async () => {
    const f = fakes({ model: RESEARCH_MODEL });
    f.deps.complete = async (a) => (a.webSearch ? { text: '', sources: [] } : { text: 'q one', sources: [] });
    const res = await run(f, { env: researchEnv, body: researchOpts });
    const evs = await events(res);
    assert.equal(called(f, 'ledger_debit').length, 1);
    assert.equal(called(f, 'job_failed').length, 1);
    assert.deepEqual(called(f, 'ledger_refund')[0][1], { p_job_id: JOB, p_user_id: 'user-1', p_credits: 17, p_reason: 'refund:provider_failed' });
    assert.equal(called(f, 'chat_complete_turn').length, 0);
    assert.equal(f.streamCalls.length, 0, 'the writer is never called');
    assert.equal(evs.at(-1).data.credits_charged, 0);
});

test('research: a failed plan is refunded too, with the typed provider error', async () => {
    const f = fakes({ model: RESEARCH_MODEL });
    f.deps.complete = async () => { throw new ChatProviderError('provider_rate_limited'); };
    const res = await run(f, { env: researchEnv, body: researchOpts });
    const evs = await events(res);
    assert.equal(evs.find((e) => e.event === 'error').data.error, 'provider_rate_limited');
    assert.equal(called(f, 'ledger_refund').length, 1);
});

test('research: a write cut off after partial text keeps the text and refunds, like any reply', async () => {
    const f = fakes({ model: RESEARCH_MODEL, stream: async function* () { yield { delta: 'Partial answer' }; throw new ChatProviderError('provider_dropped'); } });
    f.deps.complete = completes([]);
    const res = await run(f, { env: researchEnv, body: researchOpts });
    await events(res);
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'error');
});

test('research cannot be combined with another option, and never takes a free allowance', async () => {
    const f = fakes({ model: { ...RESEARCH_MODEL, free_allowance_per_day: 3, chat_web_extra_credits: 2 } });
    const mixed = await run(f, { env: { ...researchEnv, FREE_ALLOWANCE_ENABLED: 'true' }, body: body({ options: { research: true, web: true } }) });
    assert.equal(mixed.status, 409);
    const g = fakes({ model: { ...RESEARCH_MODEL, free_allowance_per_day: 3 } });
    g.deps.complete = completes([]);
    await events(await run(g, { env: { ...researchEnv, FREE_ALLOWANCE_ENABLED: 'true' }, body: researchOpts }));
    assert.equal(called(g, 'submit_free_job').length, 0, 'research is not the base price, so it is never free');
    assert.equal(called(g, 'ledger_debit').length, 1);
});

// ── Audit fixes: no paid search for a caller who cannot pay, and a quiet timeout is not a finished reply ──
test('capped web search: a caller who cannot afford the reply is refused before the search runs', async () => {
    const f = cappedFakes();
    f.deps.rpc = ((rpc) => async (name, args) => (name === 'read_user_credits' ? { balance: 2 } : rpc(name, args)))(f.deps.rpc);
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 402);
    assert.deepEqual(await res.json(), { error: 'insufficient_balance' });
    assert.equal(f.searches.length, 0, 'no paid search');
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('capped web search: a balance that cannot be read stops the search too (fails closed)', async () => {
    const f = cappedFakes();
    f.deps.rpc = ((rpc) => async (name, args) => { if (name === 'read_user_credits') throw new Error('db down'); return rpc(name, args); })(f.deps.rpc);
    const res = await run(f, { body: webBody(), env: EXA_ENV });
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'balance_check_failed' });
    assert.equal(f.searches.length, 0);
});

test('a stream that ends quietly when the default time limit aborts it, with text on screen, is charged as a stopped reply (ADR-0067 amendment 15)', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const f = fakes({
        stream: async function* ({ signal }) {
            yield { delta: 'Half an ans' };
            await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
            // returns without throwing, as a reader can when its connection is cut
        },
    });
    const res = await run(f);
    const pending = events(res);
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(90_001); // the default ceiling, for a 1,024-token row
    const evs = await pending;
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'canceled');
    assert.equal(called(f, 'ledger_refund').length, 0);
    assert.equal(evs.find((e) => e.event === 'error').data.error, 'reply_time_limit');
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['canceled', 2]);
});

// ADR-0067 amendment 10: the turn is finished after the reader has gone.
test('the whole turn is handed to waitUntil: saved and charged with nobody reading the reply', async () => {
    let finishWriting;
    const stillWriting = new Promise((resolve) => { finishWriting = resolve; });
    const f = fakes({ stream: async function* () { yield { delta: 'Hi ' }; await stillWriting; yield { delta: 'there.' }; } });
    const kept = [];
    await run(f, { waitUntil: (work) => kept.push(work) });
    assert.equal(kept.length, 1, 'one promise, the whole turn');
    assert.equal(called(f, 'chat_complete_turn').length, 0, 'handed over while the reply is still being written');
    finishWriting();
    await kept[0]; // the reader never reads a byte
    assert.equal(called(f, 'chat_complete_turn')[0][1].p_status, 'complete');
    assert.equal(called(f, 'ledger_refund').length, 0);
});

test('the reader leaves after text: the provider is stopped, the text so far is kept and charged', async () => {
    const ac = new AbortController();
    const kept = [];
    const f = fakes({ stream: async function* ({ signal }) {
        yield { delta: 'Partial' };
        ac.abort(); // the Worker reports the disconnect
        await untilAborted(signal);
    } });
    await run(f, { signal: ac.signal, waitUntil: (work) => kept.push(work) });
    await kept[0];
    const [, save] = called(f, 'chat_complete_turn')[0];
    assert.deepEqual([save.p_status, save.p_reply], ['canceled', 'Partial']);
    assert.equal(called(f, 'ledger_refund').length, 0); assert.equal(called(f, 'job_failed').length, 0);
});

test('the reader had already left before the reply began: the provider is stopped at once, no messages are stored and the Credits come back', async () => {
    const ac = new AbortController();
    ac.abort();
    const f = fakes({ stream: async function* ({ signal }) { if (!signal.aborted) yield { delta: 'nobody is there to read this' }; } });
    const evs = await events(await run(f, { signal: ac.signal }));
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['canceled', 0]);
    assert.equal(called(f, 'job_failed')[0][1].p_error_code, 'user_canceled');
    assert.equal(called(f, 'ledger_refund').length, 1); assert.equal(called(f, 'chat_complete_turn').length, 0);
});

test('a waitUntil that refuses the work does not break the turn', async () => {
    const f = fakes();
    const evs = await events(await run(f, { waitUntil: () => { throw new TypeError('Illegal invocation'); } }));
    assert.deepEqual([evs.at(-1).data.status, evs.at(-1).data.credits_charged], ['complete', 2]);
    assert.equal(called(f, 'chat_complete_turn').length, 1);
});

test('account language is read with the verified auth ID and changes only the model instruction', async () => {
    const f = fakes({ replies: { get_user_language: { ok: true, locale: 'de' } } });
    await events(await run(f));
    assert.deepEqual(called(f, 'get_user_language'), [['get_user_language', { p_auth_id: AUTH }]]);
    assert.match(f.streamCalls[0].messages[0].content, /Reply in German unless the person writes in another language/);
    const english = fakes({ replies: { get_user_language: new Error('missing RPC') } });
    await events(await run(english));
    assert.equal(english.streamCalls[0].messages[0].content, `Write mathematics in plain text. Do not use LaTeX or dollar-sign delimiters.\n\n${studioOfferInstruction([], { ownMedia: true })}\n\nBe brief.`);
});

test('an editor-only model is refused in Chat before any money moves (ADR-0332)', async () => {
    const editorModel = { ...MODEL, id: 'editor-ai-edit-gemini-3.8-flash' };
    const f = fakes({ model: editorModel, replies: { chat_turn_context: { ok: true, user_id: 'user-1', model_id: editorModel.id, system_prompt: '', history: [] } } });
    const res = await run(f);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'model_unavailable');
    assert.equal(called(f, 'ledger_debit').length, 0);
});

// ATT-REVIEW-06 / REPLAY-01..03: a send already admitted under this key is found by its key first, before anything that
// could refuse a fresh send (images, balance, search, free allowance), and handed to the ledger to replay. A refusal there
// would read to the client as "never charged" and invite a second, charged send.
const withStored = (f, rows, extra = {}) => ({ ...f.deps, ...extra, select: async (table, q) => {
    if (table !== 'jobs') return f.deps.select(table, q);
    if (rows instanceof Error) throw rows;
    return rows;
} });
const STORED = {
    kind: 'chat', thread_id: THREAD, options: { thinking: false, web: false }, request_hash: REQUEST_HASH,
    attachments: [{ type: 'image/png', width: 1600, height: 900 }], source_keys: { image_1: K1 },
};
const REPLAY = { ok: true, job_id: JOB, idempotent: true, balance_after: 0 };

test('a retry whose uploads were swept replays the stored job; the swept file is never looked for', async () => {
    const f = fakes({ model: IMG_MODEL, replies: { ledger_debit: REPLAY } });
    const seen = [];
    const deps = withStored(f, [{ id: JOB, inputs: STORED }], { resolveImage: async (_a, k) => { seen.push(k); return { ok: false, error: 'source_not_found' }; } });
    const res = await run(f, { deps, body: attach(K1) });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { replay: true, job_id: JOB, balance_after: 0 });
    assert.deepEqual(seen, []);
    assert.deepEqual(called(f, 'ledger_debit')[0][1].p_inputs, STORED, 'the stored identity is presented again, so the ledger matches it');
    assert.equal(f.streamCalls.length, 0);
});

test('a retry is answered from its job before the balance check and the search (REPLAY-02)', async () => {
    const f = fakes({ model: IMG_MODEL, replies: { ledger_debit: REPLAY, read_user_credits: { balance: 0 } } });
    const stored = { ...STORED, options: { thinking: false, web: true } };
    const deps = withStored(f, [{ id: JOB, inputs: stored }], { resolveImage: async () => ({ ok: false, error: 'source_not_found' }), search: async () => { throw new Error('search must not run'); } });
    const res = await run(f, { deps, body: body({ attachments: [{ source_key: K1 }], options: { web: true } }) });
    assert.equal(res.status, 200, 'the first send spent the last credits; the retry still finds it');
    assert.equal((await res.json()).replay, true);
    for (const rpcName of ['read_user_credits', 'account_spend_eligible', 'provider_spend_admit_model', 'chat_stops_before_text']) assert.equal(called(f, rpcName).length, 0, rpcName);
});

test('a failed lookup of the stored send refuses as unavailable, never as a missing image (REPLAY-01)', async () => {
    const f = fakes({ model: IMG_MODEL });
    const deps = withStored(f, new Error('postgrest down'), { resolveImage: async () => ({ ok: false, error: 'source_not_found' }) });
    const res = await run(f, { deps, body: attach(K1) });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'replay_check_unavailable' });
    assert.equal(called(f, 'ledger_debit').length, 0);
});

test('the same key with the images in another order, or other images, is a conflict, not a replay (REPLAY-03)', async () => {
    const two = { ...STORED, attachments: [STORED.attachments[0], STORED.attachments[0]], source_keys: { image_1: K1, image_2: K2 } };
    for (const order of [[K2, K1], [K2]]) {
        const f = fakes({ model: IMG_MODEL, replies: { ledger_debit: REPLAY } });
        const res = await run(f, { deps: withStored(f, [{ id: JOB, inputs: two }]), body: attach(...order) });
        assert.equal(res.status, 409, order.join(','));
        assert.deepEqual(await res.json(), { error: 'idempotency_conflict' });
        assert.equal(called(f, 'ledger_debit').length, 0);
    }
});

test('a stored job the ledger does not replay is refunded and refused, never streamed', async () => {
    const f = fakes({ model: IMG_MODEL });
    const res = await run(f, { deps: withStored(f, [{ id: JOB, inputs: STORED }]), body: attach(K1) });
    assert.equal(res.status, 409);
    assert.equal(f.streamCalls.length, 0);
    assert.equal(called(f, 'ledger_refund').length, 1);
});

test('no job under the key: the send is checked and charged as any first send', async () => {
    const f = fakes({ model: IMG_MODEL });
    const deps = withStored(f, [], { resolveImage: async () => imageOk() });
    const res = await run(f, { deps, body: attach(K1) });
    await res.text();
    assert.equal(res.status, 200);
    assert.equal(called(f, 'ledger_debit').length, 1);
    assert.ok(f.streamCalls.length > 0, 'the reply streamed');
});

test('a stale shown price refuses a new turn before debit or provider work', async () => {
    const f = fakes();
    const res = await run(f, { body: body({ max_charge_credits: 1 }) });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'price_changed', expected_credits: 2, max_charge_credits: 1 });
    assert.equal(called(f, 'ledger_debit').length, 0);
    assert.equal(called(f, 'provider_spend_admit_model').length, 0);
    assert.equal(f.streamCalls.length, 0);
});

test('a matching ceiling and a legacy client both pay the current catalog price', async () => {
    for (const ceiling of [undefined, 2, 3]) {
        const f = fakes();
        await events(await run(f, { body: body(ceiling === undefined ? {} : { max_charge_credits: ceiling }) }));
        assert.equal(called(f, 'ledger_debit')[0][1].p_credits, 2);
    }
});

test('invalid ceilings refuse before any RPC', async () => {
    for (const ceiling of [-1, 1.5, '2', null, Number.MAX_SAFE_INTEGER + 1]) {
        const f = fakes();
        assert.equal((await run(f, { body: body({ max_charge_credits: ceiling }) })).status, 400);
        assert.equal(f.calls.length, 0);
    }
});

test.skip('retired hard-paywall path: zero-ceiling free reply', async () => {
    for (const taken of [true, false]) {
        const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: { ok: true, taken, job_id: JOB, idempotent: false } } });
        const res = await run(f, { env: flagOn, body: body({ max_charge_credits: 0 }) });
        assert.equal(res.status, taken ? 200 : 409);
        if (taken) await events(res); else assert.equal((await res.json()).error, 'price_changed');
        assert.equal(called(f, 'ledger_debit').length, 0);
    }
});

test('a stored send replays despite a lower client ceiling', async () => {
    const f = fakes({ replies: { ledger_debit: REPLAY } });
    const inputs = { kind: 'chat', thread_id: THREAD, request_hash: REQUEST_HASH, options: { thinking: false, web: false } };
    const res = await run(f, { deps: withStored(f, [{ id: JOB, inputs }]), body: body({ max_charge_credits: 0 }) });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).replay, true);
    assert.equal(f.streamCalls.length, 0);
});

test.skip('retired hard-paywall path: ambiguous free admission', async () => {
    for (const response of [null, {}, { ok:true,taken:true }]) {
        const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: response } });
        const res = await run(f, { env: flagOn, body: body({ max_charge_credits:0 }) });
        assert.equal(res.status,503);
        assert.deepEqual(await res.json(),{error:'admission_unknown'});
        assert.equal(called(f,'ledger_debit').length,0);
        assert.equal(f.streamCalls.length,0);
    }
});

test('an ambiguous free admission still debits when the paid price fits the ceiling', async () => {
    const f = fakes({ model: FREE_MODEL, replies: { submit_free_job: null } });
    const res = await run(f, { env: flagOn, body: body({ max_charge_credits: 100 }) });
    assert.equal(res.status, 200);
    assert.equal(called(f, 'ledger_debit').length, 1);
});
