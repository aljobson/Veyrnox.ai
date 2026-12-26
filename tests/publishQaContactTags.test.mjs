import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { cleanTag, cleanTags, typedTags } from '../lib/social/tagRule.js';
import { keepOnlyFileColumns } from '../app/veyrnox/app/publish/contacts/csvColumns.js';
import { parseContactCsv } from '../lib/social/contactCsv.js';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}`));
const inbox = await import('../app/api/v1/social/inbox/route.js');
const thread = await import('../app/api/v1/social/inbox/[threadId]/route.js');
const contacts = await import('../app/api/v1/social/contacts/route.js');

const auth = '11111111-1111-4111-8111-111111111111', brand = '22222222-2222-4222-8222-222222222222', id = '33333333-3333-4333-8333-333333333333';
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only',
  ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true', PUBLISH_RUNTIME_FLAGS: '{"plans":"true","inbox":"true"}' });
let calls;
function stub() {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop(); calls.push({ name, args: JSON.parse(init.body) });
    return Response.json({ ok: true, brand_id: brand, role: 'owner', threads: [], contacts: [], counts: {}, imported: 1, tags: [] });
  };
}
const request = (path, method = 'GET', body) => new Request(`https://veyrnox.test/api/v1/social/${path}`, { method, headers: { 'x-veyrnox-auth-id': auth }, ...(body ? { body: JSON.stringify(body) } : {}) });

test('a tag that can be saved can also be used as a filter', async () => {
  for (const tag of ['vip!', 'café', '客户', 'عميل', 'q&a (new)', 'x'.repeat(32)]) {
    stub(); const saved = await thread.PATCH(request(`inbox/${id}`, 'PATCH', { action: 'tags', tags: [tag] }), { params: Promise.resolve({ threadId: id }) });
    assert.equal(saved.status, 200, tag);
    for (const [route, path] of [[inbox, 'inbox'], [contacts, 'contacts']]) {
      stub(); assert.equal((await route.GET(request(`${path}?tag=${encodeURIComponent(tag)}`))).status, 200, `${path} ${tag}`);
      assert.equal(calls.at(-1).args.p_tag, tag);
    }
  }
});

test('a tag that cannot be saved is refused in both places', async () => {
  for (const tag of ['x'.repeat(33), '<b>', 'a\nb']) {
    assert.equal(cleanTag(tag), null);
    stub(); assert.equal((await thread.PATCH(request(`inbox/${id}`, 'PATCH', { action: 'tags', tags: [tag] }), { params: Promise.resolve({ threadId: id }) })).status, 400);
    stub(); assert.equal((await inbox.GET(request(`inbox?tag=${encodeURIComponent(tag)}`))).status, 400);
    assert.equal(calls.length, 0);
  }
  assert.deepEqual(typedTags(' VIP, vip ,,Café'), ['vip', 'café']);
  assert.equal(cleanTags(Array.from({ length: 11 }, (_, i) => `t${i}`)), null);
});

const upload = async (contact) => {
  stub(); const response = await contacts.POST(request('contacts', 'POST', { accountId: id, source: 'csv', contacts: [contact] }));
  return { status: response.status, sent: calls.find((call) => call.name === 'import_social_inbox_contacts')?.args.p_contacts[0] };
};

test('a column the file leaves out is not sent, so the saved value stays', async () => {
  const csv = 'external_id,name\np1,Zoe\n';
  const [contact] = keepOnlyFileColumns(csv, parseContactCsv(csv));
  assert.deepEqual(contact, { externalId: 'p1', name: 'Zoe' });
  assert.deepEqual(await upload(contact), { status: 201, sent: { external_id: 'p1', name: 'Zoe' } });
});

test('an empty cell is sent as empty, so tags and notes are cleared', async () => {
  const csv = '\r\n"external_id","name","tags","subscription_status","notes"\r\np1,Zoe,,,\r\n';
  const [contact] = keepOnlyFileColumns(csv, parseContactCsv(csv));
  assert.deepEqual((await upload(contact)).sent, { external_id: 'p1', name: 'Zoe', tags: [], subscription_status: 'unknown', notes: '' });
  assert.equal((await upload({ externalId: 'p1', name: 'Zoe', tags: ['<b>'] })).status, 400);
});

test('a CSV import follows the same tag rule as the editor', () => {
    const csv = (tags) => parseContactCsv(`external_id,name,tags\n1,Ana,${tags}`);
    assert.deepEqual(csv('Café| VIP! |café')[0].tags, ['café', 'vip!']);
    assert.throws(() => csv('a'.repeat(33)), /Row 2/);
});
