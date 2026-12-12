import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}`));
const { GET, POST } = await import('../app/api/webhook/social/meta/route.js');

const secret = 'meta-webhook-test-secret';
Object.assign(process.env, {
    META_WEBHOOK_VERIFY_TOKEN: 'verify-test-token',
    META_WEBHOOK_APP_SECRET: secret,
    SUPABASE_URL: 'https://db.test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-test',
    PUBLISH_RUNTIME_FLAGS: '{"inbox":"true"}',
});

const payload = { object: 'instagram', entry: [{ id: 'ig-account', time: 1791970000,
    changes: [{ field: 'comments', value: { id: 'comment-1', text: 'Great post', from: { id: 'visitor', username: 'reader' }, media: { id: 'media-1' } } }],
}] };

function signedRequest(body = payload, valid = true) {
    const raw = JSON.stringify(body);
    const signature = createHmac('sha256', secret).update(raw).digest('hex');
    return new Request('https://veyrnox.test/api/webhook/social/meta', { method: 'POST', body: raw,
        headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${valid ? signature : '0'.repeat(64)}` } });
}

test('Meta webhook subscription challenge requires the configured verification token', async () => {
    const accepted = await GET(new Request('https://veyrnox.test/api/webhook/social/meta?hub.mode=subscribe&hub.verify_token=verify-test-token&hub.challenge=12345'));
    assert.equal(accepted.status, 200);
    assert.equal(await accepted.text(), '12345');
    const rejected = await GET(new Request('https://veyrnox.test/api/webhook/social/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345'));
    assert.equal(rejected.status, 403);
});

test('invalid signatures cannot reach inbox storage', async () => {
    let calls = 0;
    globalThis.fetch = async () => { calls += 1; return Response.json({ ok: true }); };
    const response = await POST(signedRequest(payload, false));
    assert.equal(response.status, 401);
    assert.equal(calls, 0);
});

test('a signed Meta event is normalized and passed to the idempotent inbox RPC', async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(init.body) });
        return Response.json({ ok: true, results: [{ ok: true, idempotent: false, thread_id: 't', message_id: 'm' }] });
    };
    const response = await POST(signedRequest());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { received: true, accepted: 1 });
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/rpc\/ingest_social_inbox_events$/);
    const { p_budget_ms: budgetMs, ...saved } = calls[0].body;
    assert.ok(Number.isInteger(budgetMs) && budgetMs >= 100 && budgetMs <= 1400);
    assert.deepEqual(saved, { p_events: [{
        network: 'instagram', external_account_id: 'ig-account', provider_thread_id: 'comment-1',
        kind: 'comment', provider_message_id: 'comment-1', direction: 'inbound', body: 'Great post',
        media: [], participant_external_id: 'visitor', participant_name: 'reader', participant_avatar_url: null,
        subject: 'Instagram comment', provider_url: null, can_reply: true,
        sent_at: new Date(1791970000 * 1000).toISOString(),
    }] });
});

test('an enabled workflow evaluates a newly stored inbound event without sending anything', async () => {
    process.env.PUBLISH_RUNTIME_FLAGS = '{"inbox":"true","inboxWorkflows":"true"}';
    const calls = [];
    globalThis.fetch = async (url, init) => {
        const name = new URL(url).pathname.split('/').pop(); calls.push({ name, body: JSON.parse(init.body) });
        return Response.json(name === 'ingest_social_inbox_events'
            ? { ok: true, results: [{ ok: true, idempotent: false, thread_id: '11111111-1111-4111-8111-111111111111', message_id: '22222222-2222-4222-8222-222222222222' }] }
            : { ok: true, results: [{ ok: true, matched: 1 }] });
    };
    try {
        const response = await POST(signedRequest()); assert.equal(response.status, 200);
        assert.deepEqual(calls.map((call) => call.name), ['ingest_social_inbox_events', 'evaluate_social_inbox_workflows_many']);
        const { p_budget_ms: budgetMs, ...checked } = calls[1].body; assert.ok(Number.isInteger(budgetMs));
        assert.deepEqual(checked, { p_items: [{ thread_id: '11111111-1111-4111-8111-111111111111', message_id: '22222222-2222-4222-8222-222222222222' }] });
    } finally { process.env.PUBLISH_RUNTIME_FLAGS = '{"inbox":"true"}'; }
});
