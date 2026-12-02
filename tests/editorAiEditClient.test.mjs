import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AI_EDIT_PATH, aiEditDigest, aiEditErrorKey, aiEditKeyFor, ambiguousAiEditError, fetchAiEditQuote, pendingAiEditFor, recoverAiEdit, runAiEdit, timelineTooLarge, updatePendingAiEdits } from '../app/veyrnox/_lib/editorAiEditClient.mjs';

const failure = (status, code, body = {}) => Object.assign(new Error(code), { status, code, body });
const tl = { schemaVersion: 3, video: [], audio: [], text: [], media: {}, tracks: [] };

test('the quote is read from the quote route and only a whole positive price is accepted', async () => {
    const seen = [];
    const quote = await fetchAiEditQuote(async path => { seen.push(path); return { credits: 10, max_commands: 20, max_instruction_chars: 500 }; });
    assert.deepEqual(seen, [`${AI_EDIT_PATH}/quote`]);
    assert.equal(quote.credits, 10);
    assert.equal(await fetchAiEditQuote(async () => ({ credits: 0 })), null);
    assert.equal(await fetchAiEditQuote(async () => ({ credits: 1.5 })), null);
    assert.equal(await fetchAiEditQuote(async () => { throw failure(501, 'editor_ai_edit_unavailable'); }), null, 'switch off: no AI section');
    assert.equal(await fetchAiEditQuote(async () => { throw failure(401, 'unauthenticated'); }), null);
});

test('the same instruction on the same timeline keeps one key, so a retry cannot charge twice', () => {
    let n = 0; const make = () => `vx-key-${++n}`;
    const first = aiEditKeyFor(null, ' trim the intro ', tl, make);
    assert.equal(aiEditKeyFor(first, 'trim   the intro', tl, make).key, first.key, 'spacing does not make a new request');
    assert.notEqual(aiEditKeyFor(first, 'trim the outro', tl, make).key, first.key);
    assert.notEqual(aiEditKeyFor(first, 'trim the intro', { ...tl, seq: 2 }, make).key, first.key, 'a changed timeline is a new request');
});

test('a run posts exactly the five fields the server accepts and reads the outcome', async () => {
    const calls = [];
    const outcome = await runAiEdit(async (path, init) => { calls.push([path, init]); return { status: 'completed', credits: 10, plan: { commands: [] } }; },
        { instruction: 'trim', timeline: tl, key: 'vx-abc12345', expectedCredits: 10 });
    assert.equal(outcome.status, 'completed');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], AI_EDIT_PATH);
    assert.equal(calls[0][1].method, 'POST');
    assert.deepEqual(Object.keys(JSON.parse(calls[0][1].body)).sort(), ['expectedCredits', 'idempotencyKey', 'instruction', 'timeline']);
});

test('an unclear failure is recovered by key and never re-sent; a clear one is shown at once', async () => {
    const paths = [];
    const fetcher = async path => {
        paths.push(path);
        if (path === AI_EDIT_PATH) throw failure(0, 'network');
        return { status: 'completed', credits: 10, plan: { commands: [] } };
    };
    const outcome = await runAiEdit(fetcher, { instruction: 'trim', timeline: tl, key: 'vx-abc12345', expectedCredits: 10 });
    assert.equal(outcome.status, 'completed');
    assert.deepEqual(paths, [AI_EDIT_PATH, `${AI_EDIT_PATH}/by-key/vx-abc12345`]);

    await assert.rejects(runAiEdit(async () => { throw failure(409, 'price_changed', { credits: 12 }); }, { instruction: 'x', timeline: tl, key: 'vx-abc12345', expectedCredits: 10 }), { code: 'price_changed' });
    await assert.rejects(runAiEdit(async () => { throw failure(502, 'provider_unavailable', { refunded: true }); }, { instruction: 'x', timeline: tl, key: 'vx-abc12345', expectedCredits: 10 }), { code: 'provider_unavailable' });
    await assert.rejects(runAiEdit(async path => { if (path === AI_EDIT_PATH) throw failure(0, 'network'); throw failure(0, 'network'); }, { instruction: 'x', timeline: tl, key: 'vx-abc12345', expectedCredits: 10 }), { code: 'outcome_pending' });
    assert.equal((await recoverAiEdit(async path => ({ path }), 'a b')).path, `${AI_EDIT_PATH}/by-key/a%20b`);
});

test('which failures are unclear', () => {
    assert.equal(ambiguousAiEditError(failure(0, 'network')), true);
    assert.equal(ambiguousAiEditError(new Error('x')), true);
    assert.equal(ambiguousAiEditError(failure(503, 'outcome_pending')), true);
    assert.equal(ambiguousAiEditError(failure(503, 'editor_ai_edit_unavailable')), false);
    assert.equal(ambiguousAiEditError(failure(402, 'insufficient_balance')), false);
});

test('every server code has a message key, and an unknown one falls back to a plain failure', () => {
    for (const [code, key] of [['plan_unusable', 'unusable'], ['price_changed', 'priceChanged'], ['insufficient_balance', 'balance'], ['rate_limited', 'rateLimited'],
        ['editor_ai_edit_unavailable', 'unavailable'], ['outcome_pending', 'pending'], ['refund_pending', 'pending'], ['idempotency_conflict', 'conflict'], ['result_expired', 'expired']]) {
        assert.equal(aiEditErrorKey(failure(400, code)), `app.editor.agent.ai.${key}`);
    }
    assert.equal(aiEditErrorKey(failure(500, 'something_new')), 'app.editor.agent.ai.failed');
    assert.equal(aiEditErrorKey(new Error('x')), 'app.editor.agent.ai.failed');
});

test('a timeline over the server body limit is refused before anything is sent', () => {
    assert.equal(timelineTooLarge(tl), false);
    assert.equal(timelineTooLarge({ ...tl, text: Array.from({ length: 3000 }, (_, i) => ({ id: `t${i}`, text: 'x'.repeat(80) })) }), true);
});

test('the panel asks for the price first, shows the steps before Apply, and only the AI route is paid', () => {
    const panel = readFileSync(new URL('../app/veyrnox/_components/editor/AgentPanel.js', import.meta.url), 'utf8');
    const ask = readFileSync(new URL('../app/veyrnox/_components/editor/AgentAiAsk.js', import.meta.url), 'utf8');
    assert.match(panel, /<AgentAiAsk/);
    assert.match(panel, /checkPlan\(captured, plan\)|checkPlan\(tl, plan\)/);
    assert.match(ask, /fetchAiEditQuote\(gatewayFetch\)/);
    assert.match(ask, /getSession\(\)/, 'a signed-out editor never asks for a price');
    assert.match(ask, /expectedCredits: quote\.credits/);
    assert.match(ask, /notifyBalanceChanged\(\)/);
    assert.doesNotMatch(ask, /dangerouslySetInnerHTML/);
});

test('the POST leaves the content type to the gateway, so it is not sent twice (415)', async () => {
    let init;
    await runAiEdit(async (_path, options) => { init = options; return { status: 'pending', credits: 10 }; }, { instruction: 'x', timeline: tl, key: 'vx-abc12345', expectedCredits: 10 });
    assert.equal(Object.keys(init.headers || {}).length, 0);
});

test('the timeline fingerprint ignores key order and changes with content', async () => {
    assert.equal(await aiEditDigest({ a: 1, b: 2 }), await aiEditDigest({ b: 2, a: 1 }));
    assert.notEqual(await aiEditDigest(tl), await aiEditDigest({ ...tl, seq: 5 }));
});

test('pending paid requests remain recoverable per account', () => {
    let stored = updatePendingAiEdits(null, 'account-a', { key: 'key-a', instruction: 'trim', digest: 'digest-a' });
    stored = updatePendingAiEdits(stored, 'account-b', { key: 'key-b', instruction: 'crop', digest: 'digest-b' });
    assert.equal(pendingAiEditFor(stored, 'account-a').key, 'key-a');
    assert.equal(pendingAiEditFor(stored, 'account-b').key, 'key-b');
    stored = updatePendingAiEdits(stored, 'account-b', null);
    assert.equal(pendingAiEditFor(stored, 'account-a').key, 'key-a');
    assert.equal(pendingAiEditFor(stored, 'account-b'), null);
});

test('an unresolved request is only read back: no retry button, a 404 keeps the key, a plan needs its own instruction and timeline', () => {
    const ask = readFileSync(new URL('../app/veyrnox/_components/editor/AgentAiAsk.js', import.meta.url), 'utf8');
    const panel = readFileSync(new URL('../app/veyrnox/_components/editor/AgentPanel.js', import.meta.url), 'utf8');
    assert.doesNotMatch(ask, /ai\.retry/);
    assert.match(ask, /error\?\.status === 410/);
    assert.doesNotMatch(ask, /status === 404/);
    assert.match(ask, /onSessionChange/);
    assert.match(ask, /epoch\.current !== requestEpoch/, 'an old account response cannot mutate the next account request');
    assert.match(ask, /receive\(result, requestEpoch\)/, 'timeline digest recovery keeps the account epoch guard');
    assert.match(ask, /liveOwner\.current !== owner/, 'payment actions stop immediately when the session owner changes');
    assert.match(ask, /if \(!store\.write\(owner,/, 'a paid POST is refused unless its recovery key was persisted');
    assert.match(ask, /return value \? saved\?\.key === value\.key : saved === null/, 'the recovery write is verified by reading it back');
    assert.match(ask, /instruction: waiting\.instruction/);
    assert.match(ask, /digest === await aiEditDigest/);
    assert.match(panel, /function receivePlan\(plan, captured, text\)/);
    assert.match(panel, /return true;/);
});

test('a paid request is not sent unless its recovery key was saved first', () => {
    const ask = readFileSync(new URL('../app/veyrnox/_components/editor/AgentAiAsk.js', import.meta.url), 'utf8');
    assert.match(ask, /catch \{ return false; \}/);
    assert.match(ask, /if \(!store\.write\(owner, \{ key: keyRef\.current\.key/);
    assert.ok(ask.indexOf('if (!store.write(owner, { key') < ask.indexOf('await runAiEdit(gatewayFetch'), 'the save comes before the send');
});
