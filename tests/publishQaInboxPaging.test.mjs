import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}`));
const inbox = await import('../app/api/v1/social/inbox/route.js');
const contacts = await import('../app/api/v1/social/contacts/route.js');
const { decodePageCursor, encodePageCursor } = await import('../app/api/v1/social/inbox/pageCursor.js');

const auth = '11111111-1111-4111-8111-111111111111', brand = '22222222-2222-4222-8222-222222222222', id = '33333333-3333-4333-8333-333333333333';
const at = '2026-12-20T10:11:12.123456+00:00';
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only',
  ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true', PUBLISH_RUNTIME_FLAGS: '{"plans":"true","inbox":"true"}' });
let calls;
function stub(results) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop(); calls.push({ name, args: JSON.parse(init.body) });
    const result = { consume_account_read_request: { ok: true }, get_or_create_default_social_brand: { ok: true, brand_id: brand, role: 'owner' }, ...results }[name];
    return result ? Response.json(result) : Response.json({ code: 'PGRST202', message: `Could not find the function public.${name}(p_auth_id) in the schema cache` }, { status: 404 });
  };
}
const read = async (route, path, query = '') => {
  const response = await route.GET(new Request(`https://veyrnox.test/api/v1/social/${path}${query}`, { headers: { 'x-veyrnox-auth-id': auth } }));
  return { status: response.status, body: await response.json() };
};

test('the next page of conversations starts after the last one shown', async () => {
  stub({ list_social_inbox_page: { ok: true, counts: { all: 60 }, threads: [{ id, latest_message_at: at }], has_more: true } });
  const first = await read(inbox, 'inbox', '?state=all');
  assert.deepEqual([calls.at(-1).args.p_before, calls.at(-1).args.p_before_id, first.body.counts.all], [null, null, 60]);
  stub({ list_social_inbox_page: { ok: true, counts: { all: 60 }, threads: [], has_more: false } });
  const second = await read(inbox, 'inbox', `?state=all&cursor=${first.body.next_cursor}`);
  assert.deepEqual([calls.at(-1).args.p_before, calls.at(-1).args.p_before_id, second.body.next_cursor], [at, id, null]);
});

test('the next page of contacts keeps an id in any language and the total', async () => {
  stub({ list_social_inbox_contacts_page: { ok: true, total: 150, contacts: [{ account_id: id, external_id: 'zoë 客户', last_active_at: at }], has_more: true } });
  const first = await read(contacts, 'contacts');
  assert.equal(first.body.total, 150);
  await read(contacts, 'contacts', `?cursor=${first.body.next_cursor}`);
  const { p_before, p_before_account_id, p_before_external_id } = calls.at(-1).args;
  assert.deepEqual([p_before, p_before_account_id, p_before_external_id], [at, id, 'zoë 客户']);
});

test('a cursor that is not ours is refused before storage is read', async () => {
  for (const [route, path, length] of [[inbox, 'inbox', 2], [contacts, 'contacts', 3]]) {
    const other = encodePageCursor(length === 2 ? [at, id, 'x'] : [at, id]);
    for (const cursor of ['%27', 'abc', other, encodePageCursor(['now', id]), encodePageCursor([at, 'id'])]) {
      stub({}); const { status } = await read(route, path, `?cursor=${cursor}`);
      assert.deepEqual([status, calls.length], [400, 0], `${path} ${cursor}`);
    }
  }
  assert.deepEqual(decodePageCursor(encodePageCursor([at, id]), 2), [at, id]);
});

test('before the migration lands the first page still loads', async () => {
  stub({ list_social_inbox: { ok: true, counts: { all: 1 }, threads: [{ id, latest_message_at: at }] }, list_social_inbox_contacts: { ok: true, contacts: [] } });
  const conversations = await read(inbox, 'inbox');
  assert.deepEqual([conversations.status, conversations.body.threads.length, conversations.body.next_cursor], [200, 1, null]);
  const people = await read(contacts, 'contacts');
  assert.deepEqual([people.status, people.body.total, people.body.next_cursor], [200, null, null]);
});
