// Runs the real Sentry.withSentry with our sentryOptions (ADR-0170), so an SDK upgrade that changes how the
// wrapper treats a request fails here. Nothing leaves the process: fetch is replaced and the DSN is a dummy.
import test from 'node:test';
import assert from 'node:assert/strict';

/** @type {{ url: string, body: string }[]} */
const sent = [];
// Replaced before the SDK loads, because the SDK wraps the global fetch when it starts.
globalThis.fetch = async (input, init) => {
    sent.push({ url: String(input?.url ?? input), body: typeof init?.body === 'string' ? init.body : new TextDecoder().decode(init?.body) });
    return new Response('{}', { status: 200 });
};
const Sentry = await import('@sentry/cloudflare');
const { sentryOptions } = await import('../lib/sentryConfig.js');

const DSN = 'https://00000000000000000000000000000000@sentry.invalid/1';

/** @param {(request: Request) => Promise<Response> | Response} fetchHandler */
function wrapped(fetchHandler) {
    const pending = [];
    const worker = Sentry.withSentry((env) => ({ ...sentryOptions(env), dsn: DSN }), { fetch: fetchHandler });
    const ctx = { waitUntil: (promise) => { pending.push(promise); }, passThroughOnException() {} };
    return {
        call: (request) => worker.fetch(request, { APP_ENV: 'test' }, ctx),
        settled: async () => { while (pending.length) await pending.shift(); },
    };
}

test('the handler gets a JSON POST straight away, with its body still unread', async () => {
    let reads = 0;
    // No Content-Length, and the body stays open. highWaterMark 0 means only a reader can trigger pull.
    const body = new ReadableStream({ pull() { reads += 1; return new Promise(() => {}); } }, { highWaterMark: 0 });
    const request = new Request('https://veyrnox.test/api/v1/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half',
    });
    assert.equal(request.headers.get('content-length'), null);

    let atHandler;
    const { call, settled } = wrapped((received) => {
        atHandler = { reads, bodyUsed: received.bodyUsed };
        return new Response('ok');
    });
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, 1000, 'late'); });
    const answer = call(request);
    const first = await Promise.race([answer, late]);
    clearTimeout(timer);

    assert.notEqual(first, 'late', 'the handler was not reached within 1 second');
    assert.equal(await first.text(), 'ok');
    await settled();
    assert.deepEqual(atHandler, { reads: 0, bodyUsed: false });
    assert.equal(reads, 0);
});

test('a thrown error is still reported, without the body, headers or query', async () => {
    sent.length = 0;
    let seen;
    const { call, settled } = wrapped(async (request) => {
        seen = await request.json();
        throw new TypeError('private-message');
    });
    await assert.rejects(call(new Request('https://veyrnox.test/api/v1/chat?token=private-query', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer private-header', cookie: 'sid=private-cookie' },
        body: JSON.stringify({ prompt: 'private-body' }),
    })), TypeError);
    await settled();

    assert.deepEqual(seen, { prompt: 'private-body' }, 'the handler reads the body itself');
    assert.ok(sent.every(({ url }) => new URL(url).hostname === 'sentry.invalid'));
    const events = sent.flatMap(({ body }) => body.split('\n').filter(Boolean).map((line) => JSON.parse(line))).filter((item) => item.exception);
    assert.equal(events.length, 1);
    assert.equal(events[0].exception.values[0].type, 'TypeError');
    assert.ok(events[0].exception.values[0].stacktrace.frames.length > 0);
    assert.deepEqual(events[0].request, { method: 'POST', url: 'https://veyrnox.test/api/v1/chat' });
    assert.doesNotMatch(sent.map(({ body }) => body).join('\n'), /private-/);
});
