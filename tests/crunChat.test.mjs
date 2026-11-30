// ADR-0385: the CRUN chat adapter, which supplier a turn may use, and the fallback. Fake fetch and fake streams only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CRUN_CHAT_URL, streamCrunChat } from '../packages/adapters/crunChat.js';
import { ChatProviderError } from '../packages/adapters/openrouterChat.js';
import { crunChatRoute, withFallback } from '../lib/chatSupplier.js';

const enc = new TextEncoder();
const sse = (chunks, status = 200) => new Response(new ReadableStream({
    start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); },
}), { status });
const frame = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
const collect = async (it) => { const out = []; for await (const x of it) out.push(x.delta); return out; };
const base = { apiKey: 'ck-test', model: 'claude-opus-5-5', messages: [{ role: 'user', content: 'hi' }], maxTokens: 4096 };

test('adapter: constant URL, caps and effort in the body, no OpenRouter-only fields, text out', async () => {
    let seen;
    const fetchImpl = async (url, init) => { seen = { url, init }; return sse([frame('Hel'), frame('lo'), 'data: {"choices":[],"usage":{}}\n\n', 'data: [DONE]\n\n', frame('NEVER')]); };
    assert.deepEqual(await collect(streamCrunChat({ ...base, reasoningEffort: 'low', fetchImpl })), ['Hel', 'lo']);
    assert.equal(seen.url, CRUN_CHAT_URL);
    assert.equal(CRUN_CHAT_URL, 'https://api.crun.ai/api/v1/chat/completions');
    assert.equal(seen.init.headers.Authorization, 'Bearer ck-test');
    assert.equal(seen.init.redirect, 'manual');
    assert.deepEqual(JSON.parse(seen.init.body), { model: 'claude-opus-5-5', messages: base.messages, max_tokens: 4096, stream: true, reasoning_effort: 'low' });
});

test('adapter: refusals are typed codes without the vendor message, and nothing is called without a key', async () => {
    await assert.rejects(collect(streamCrunChat({ ...base, apiKey: '', fetchImpl: async () => assert.fail('called') })), { code: 'provider_not_configured' });
    for (const [status, code] of [[402, 'provider_payment_required'], [401, 'provider_auth_failed'], [404, 'provider_model_unavailable'], [429, 'provider_rate_limited'], [503, 'provider_unavailable']]) {
        const fetchImpl = async () => new Response('{"error":{"message":"account detail"}}', { status });
        await assert.rejects(collect(streamCrunChat({ ...base, fetchImpl })), (e) => e instanceof ChatProviderError && e.code === code && !e.message.includes('account'));
    }
    await assert.rejects(collect(streamCrunChat({ ...base, fetchImpl: async () => sse(['data: {"error":{"type":"api_error"}}\n\n']) })), { code: 'provider_error' });
});

test('adapter: a stream that closes without [DONE] was cut off, so it is not charged as complete', async () => {
    await assert.rejects(collect(streamCrunChat({ ...base, fetchImpl: async () => sse([frame('half')]) })), { code: 'provider_dropped' });
});

const on = { APP_RUNTIME_FLAGS: '{"chatCrun":true}', CRUN_API_KEY: 'ck-test' };
const row = { provider_endpoint: 'anthropic/claude-opus-5.5' };
const plain = { thinking: false, web: false };

test('route: off unless the flag and the key are both there', () => {
    for (const env of [{}, { CRUN_API_KEY: 'ck' }, { APP_RUNTIME_FLAGS: '{"chatCrun":true}' }, { ...on, APP_RUNTIME_FLAGS: '{"chatCrun":"true"}' }]) {
        assert.equal(crunChatRoute({ env, model: row, options: plain, hasImages: false, pluginWeb: false }), null);
    }
    assert.deepEqual(crunChatRoute({ env: on, model: row, options: plain, hasImages: false, pluginWeb: false }), { apiKey: 'ck-test', model: 'claude-opus-5-5' });
});

test('route: only the models CRUN lists, and never Thinking, images, research or the web plugin', () => {
    const ask = (over) => crunChatRoute({ env: on, model: row, options: plain, hasImages: false, pluginWeb: false, ...over });
    for (const slug of ['x-ai/grok-4.7', 'meta-llama/llama-4-maverick', 'mistralai/ministral-14b-2512', 'mistralai/mistral-small-2603', '__proto__', 'constructor']) {
        assert.equal(ask({ model: { provider_endpoint: slug } }), null, slug);
    }
    for (const [slug, crun] of [['anthropic/claude-sonnet-5.5', 'claude-sonnet-5-5'], ['openai/gpt-6.1-sol', 'gpt-6.1-sol'], ['openai/gpt-6-luna', 'gpt-6-luna'],
        ['google/gemini-3.8-flash', 'gemini-3.8-flash'], ['deepseek/deepseek-v4.1-flash', 'deepseek-v4.1-flash']]) {
        assert.equal(ask({ model: { provider_endpoint: slug } }).model, crun);
    }
    assert.equal(ask({ options: { thinking: true, web: false } }), null);
    assert.equal(ask({ options: { ...plain, research: true } }), null);
    assert.equal(ask({ hasImages: true }), null);
    assert.equal(ask({ pluginWeb: true }), null);
    assert.ok(ask({ options: { thinking: false, web: true } }), 'our own capped search is only prompt text');
});

const gen = (...pieces) => async function* () { for (const p of pieces) { if (p instanceof Error) throw p; yield { delta: p }; } };
const run = (primary, fallback, over = {}) => collect(withFallback({ primary, fallback, firstTextMs: 50, ...over }));
const never = () => assert.fail('the fallback must not run');

test('fallback: not used when the first supplier answers', async () => {
    assert.deepEqual(await run(gen('a', 'b'), never), ['a', 'b']);
});

test('fallback: a refusal or an empty reply before any text goes to the second supplier', async () => {
    assert.deepEqual(await run(gen(new ChatProviderError('provider_payment_required')), gen('ok')), ['ok']);
    assert.deepEqual(await run(gen(), gen('ok')), ['ok']);
});

test('fallback: no text inside the time limit aborts the first call and uses the second', async () => {
    let aborted = false;
    const hang = async function* (signal) {
        await new Promise((_, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('aborted', 'AbortError')); }, { once: true }));
    };
    assert.deepEqual(await run(hang, gen('ok')), ['ok']);
    assert.equal(aborted, true);
});

test('fallback: the time limit stops at the first text', async () => {
    const slow = async function* (signal) { yield { delta: 'a' }; await new Promise((r) => setTimeout(r, 80)); assert.equal(signal.aborted, false); yield { delta: 'b' }; };
    assert.deepEqual(await run(slow, never), ['a', 'b']);
});

test('fallback: after text has reached the user, a failure is passed on and nothing is asked twice', async () => {
    await assert.rejects(run(gen('half', new ChatProviderError('provider_dropped')), never), { code: 'provider_dropped' });
});

test('fallback: a Stop by the user never starts the second call', async () => {
    const outer = new AbortController();
    const hang = async function* (signal) {
        await new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }); outer.abort(); });
    };
    await assert.rejects(run(hang, never, { signal: outer.signal, firstTextMs: 5000 }), { name: 'AbortError' });
});

test('fallback: both failing gives the second supplier\'s error', async () => {
    await assert.rejects(run(gen(new ChatProviderError('provider_unavailable')), gen(new ChatProviderError('provider_rate_limited'))), { code: 'provider_rate_limited' });
});
