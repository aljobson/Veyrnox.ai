// ADR-0385: a whole chat turn with CRUN first. One debit, at most one refund, whichever supplier answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runChatTurn } from '../lib/chatTurn.js';
import { ChatProviderError } from '../packages/adapters/openrouterChat.js';

const THREAD = '3f2b8c1e-5d4a-4c9b-8e7f-1a2b3c4d5e6f';
const AUTH = '11111111-1111-4111-8111-111111111111';
const MODEL = { id: 'chat-x', provider: 'openrouter-chat', provider_endpoint: 'openai/gpt-6.1-sol', modality: 'text', credits_5s: 21, gated_flag: false, active: true };
const env = { OPENROUTER_API_KEY: 'sk-test', CRUN_API_KEY: 'ck-test', APP_RUNTIME_FLAGS: '{"chatCrun":true}' };

const gen = (log, name, ...pieces) => async function* (args) {
    log.push([name, args]);
    for (const p of pieces) { if (p instanceof Error) throw p; yield { delta: p }; }
};

async function turn({ crun, openrouter, useEnv = env }) {
    const calls = [], asked = [];
    const replies = {
        check_generation_rate_limit: { ok: true }, chat_stops_before_text: 0, job_submitted: { ok: true }, job_failed: { ok: true },
        chat_turn_context: { ok: true, user_id: 'user-1', model_id: 'chat-x', system_prompt: '', history: [] },
        ledger_debit: { ok: true, job_id: '22222222-2222-4222-8222-222222222222', balance_after: 8 },
        ledger_refund: { ok: true }, read_user_credits: { balance: 8 },
    };
    // As the database does: a cut-off reply ('error') is stored and marked for refund.
    const rpc = async (name, args) => {
        calls.push([name, args]);
        return name === 'chat_complete_turn' ? { ok: true, message_id: 'm', refund: args.p_status === 'error' } : replies[name];
    };
    const select = async (table) => (table === 'jobs' ? [] : [MODEL]);
    const res = await runChatTurn({
        authId: AUTH, threadId: THREAD, body: { text: 'Hello', idempotency_key: 'aaaaaaaa' }, cfg: {}, env: useEnv,
        deps: { rpc, select, crunStream: gen(asked, 'crun', ...crun), stream: gen(asked, 'openrouter', ...openrouter) },
    });
    const body = await res.text();
    const count = (name) => calls.filter(([n]) => n === name).length;
    return { body, asked, count };
}

test('flag on: CRUN answers with its own key and model id; OpenRouter is not called', async () => {
    const t = await turn({ crun: ['Hi'], openrouter: [] });
    assert.deepEqual(t.asked.map(([n]) => n), ['crun']);
    assert.equal(t.asked[0][1].apiKey, 'ck-test');
    assert.equal(t.asked[0][1].model, 'gpt-6.1-sol');
    assert.equal(t.count('ledger_debit'), 1);
    assert.equal(t.count('ledger_refund'), 0);
});

test('CRUN refuses: OpenRouter answers on the same job, charged once', async () => {
    const t = await turn({ crun: [new ChatProviderError('provider_payment_required')], openrouter: ['Hi'] });
    assert.deepEqual(t.asked.map(([n]) => n), ['crun', 'openrouter']);
    assert.equal(t.asked[1][1].apiKey, 'sk-test');
    assert.equal(t.asked[1][1].model, 'openai/gpt-6.1-sol');
    assert.equal(t.count('ledger_debit'), 1);
    assert.equal(t.count('ledger_refund'), 0);
    assert.match(t.body, /"status":"complete"/);
});

test('both refuse: one refund', async () => {
    const t = await turn({ crun: [new ChatProviderError('provider_unavailable')], openrouter: [new ChatProviderError('provider_unavailable')] });
    assert.equal(t.count('ledger_debit'), 1);
    assert.equal(t.count('ledger_refund'), 1);
});

test('CRUN drops after text: refunded as today, OpenRouter not asked', async () => {
    const t = await turn({ crun: ['half', new ChatProviderError('provider_dropped')], openrouter: [] });
    assert.deepEqual(t.asked.map(([n]) => n), ['crun']);
    assert.equal(t.count('ledger_refund'), 1);
});

test('flag off: OpenRouter only, as today', async () => {
    const t = await turn({ crun: [], openrouter: ['Hi'], useEnv: { OPENROUTER_API_KEY: 'sk-test', CRUN_API_KEY: 'ck-test' } });
    assert.deepEqual(t.asked.map(([n]) => n), ['openrouter']);
});
