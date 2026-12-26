import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { register } from 'node:module';
import { parseMetaInboxEvents } from '../lib/social/metaInboxWebhook.js';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}`));
const { POST } = await import('../app/api/webhook/social/meta/route.js');
const secret = 'publish-qa-own-reply';
Object.assign(process.env, { META_WEBHOOK_APP_SECRET: secret, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-test',
  PUBLISH_RUNTIME_FLAGS: '{"inbox":"true","inboxWorkflows":"true"}' });

const instagram = (value) => ({ object: 'instagram', entry: [{ id: 'brand', time: 1791970000, changes: [{ field: 'comments', value }] }] });
const facebook = (value) => ({ object: 'page', entry: [{ id: 'page', time: 1791970000, changes: [{ field: 'feed', value: { item: 'comment', ...value } }] }] });
const shape = ({ ownComment, direction, providerThreadId, providerMessageId, participantExternalId }) => ({ ownComment, direction, providerThreadId, providerMessageId, participantExternalId });

test('the brand\'s own Instagram or Facebook reply belongs to the conversation it answers', () => {
  const own = { ownComment: true, direction: 'outbound', providerThreadId: 'c1', providerMessageId: 'r1', participantExternalId: null };
  const [ig] = parseMetaInboxEvents(instagram({ id: 'r1', parent_id: 'c1', text: 'Thanks', from: { id: 'brand', username: 'us' } }));
  const [fb] = parseMetaInboxEvents(facebook({ comment_id: 'r1', parent_id: 'c1', message: 'Thanks', from: { id: 'page', name: 'Us' } }));
  assert.deepEqual([shape(ig), shape(fb)], [own, own]);
});

test('a visitor\'s reply stays an inbound conversation of its own', () => {
  const visitor = { ownComment: undefined, direction: 'inbound', providerThreadId: 'r2', providerMessageId: 'r2', participantExternalId: 'fan' };
  const [ig] = parseMetaInboxEvents(instagram({ id: 'r2', parent_id: 'c1', text: 'Hi', from: { id: 'fan', username: 'fan' } }));
  const [fb] = parseMetaInboxEvents(facebook({ comment_id: 'r2', parent_id: 'c1', message: 'Hi', from: { id: 'fan', name: 'Fan' } }));
  assert.deepEqual([shape(ig), shape(fb)], [visitor, visitor]);
});

async function deliver(result) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop(); calls.push({ name, args: JSON.parse(init.body) });
    return Response.json({ ok: true, results: [result] });
  };
  const body = JSON.stringify(instagram({ id: 'r1', parent_id: 'c1', text: 'Thanks', from: { id: 'brand', username: 'us' } }));
  const response = await POST(new Request('https://veyrnox.test/api/webhook/social/meta', { method: 'POST', body,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` } }));
  return { status: response.status, calls };
}

test('an own comment is marked for storage and never gets a suggested reply', async () => {
  const { status, calls } = await deliver({ ok: true, idempotent: false, thread_id: '11111111-1111-4111-8111-111111111111', message_id: '22222222-2222-4222-8222-222222222222' });
  assert.equal(status, 200);
  assert.deepEqual([calls[0].args.p_events[0].own_comment, calls[0].args.p_events[0].direction], [true, 'outbound']);
  // Its own id is the thread and the parent goes beside it, so a database without 0753 cannot confuse it with a reply being sent.
  assert.deepEqual([calls[0].args.p_events[0].provider_thread_id, calls[0].args.p_events[0].parent_id], [calls[0].args.p_events[0].provider_message_id, 'c1']);
  assert.deepEqual(calls.map((call) => call.name), ['ingest_social_inbox_events']);
});

test('an own comment that answers no stored conversation is accepted and dropped', async () => {
  const { status, calls } = await deliver({ ok: false, code: 'NO_CONVERSATION' });
  assert.equal(status, 200);
  assert.equal(calls.length, 1);
});
