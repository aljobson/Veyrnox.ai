import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

type Row = Record<string, any>;

// One connection, one transaction, rolled back at the end: nothing is left in the database.
describe('inbox paging, own comments and contact re-import (0762)', { skip: !process.env.DATABASE_URL }, () => {
  let db: pg.Client; let auth: string; let brand: string; let account: string; let external: string;
  const value = async (sql: string, args: unknown[] = []): Promise<any> => (await db.query(sql, args)).rows[0]?.value;

  before(async () => {
    db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect(); await db.query('BEGIN');
    const migration = (await readFile(new URL('./schema/supabase/0762_social_inbox_paging_and_import.sql', import.meta.url), 'utf8'))
      .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
    await db.query(migration); await db.query(migration);
    auth = randomUUID(); external = `ig-${randomUUID()}`;
    await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [auth, `${auth}@test.veyrnox.ai`]);
    const user = await value('SELECT public.provision_user($1,$2) value', [auth, `${auth}@test.veyrnox.ai`]);
    brand = (await value('SELECT public.get_or_create_default_social_brand($1) value', [auth])).brand_id;
    await db.query(`INSERT INTO public.social_publish_plans(id,name,billing_interval,price_usd_cents,analytics_days,best_time_enabled)
      VALUES('publish','Publish Plan','month',1500,366,true) ON CONFLICT (id) DO NOTHING`);
    await db.query(`INSERT INTO public.social_publish_subscriptions(user_id,plan_id,idempotency_key,price_usd_cents,consent_version,status,current_period_end)
      VALUES($1,'publish',$2,1500,'publish-plan-2026-10-13','active',now()+interval '30 days')`, [user, `paging-${randomUUID()}`]);
    account = await value(`INSERT INTO public.social_accounts(brand_id,network,external_account_id,display_name,scopes_granted,access_token_enc,status)
      VALUES($1,'instagram',$2,'@brand',ARRAY['instagram_business_manage_comments'],decode('00','hex'),'active') RETURNING id value`, [brand, external]);
  });
  after(async () => { if (db) { await db.query('ROLLBACK'); await db.end(); } });

  const event = (over: Row) => ({ network: 'instagram', external_account_id: external, kind: 'comment', direction: 'inbound', media: [],
    can_reply: true, sent_at: new Date().toISOString(), body: 'hello', ...over });
  const fan = (id: string, over: Row = {}) => event({ provider_thread_id: id, provider_message_id: id, participant_external_id: `fan-${id}`, participant_name: `Fan ${id}`, ...over });
  const own = (id: string, parent: string, body: string) => event({ provider_thread_id: parent, provider_message_id: id, direction: 'outbound', own_comment: true, body });
  const ingest = async (events: Row[]) => (await value('SELECT public.ingest_social_inbox_events($1::jsonb) value', [JSON.stringify(events)])).results as Row[];
  const inbox = (args = '') => value(`SELECT public.list_social_inbox_page(p_auth_id=>$1,p_brand_id=>$2,p_state=>'all'${args}) value`, [auth, brand]);
  const contacts = (args = '') => value(`SELECT public.list_social_inbox_contacts_page(p_auth_id=>$1,p_brand_id=>$2${args}) value`, [auth, brand]);
  const thread = async (id: string) => value('SELECT public.get_social_inbox_thread($1,$2,$3) value', [auth, brand, id]);
  const reply = (id: string, body: string) => value('SELECT public.create_social_inbox_reply($1,$2,$3,$4,$5) value', [auth, brand, id, body, `reply-${randomUUID()}`]);
  const finish = (id: string, provider: string) => value('SELECT public.finish_social_inbox_reply($1,true,$2,NULL) value', [id, provider]);

  it('files the brand\'s own comment under the conversation it answers', async () => {
    const [first] = await ingest([fan('c1')]);
    const [stored] = await ingest([own('r1', 'c1', 'Written on Instagram')]);
    assert.deepEqual([stored.ok, stored.thread_id, stored.idempotent], [true, first.thread_id, false]);
    assert.equal((await ingest([own('r1', 'c1', 'Written on Instagram')]))[0].idempotent, true);
    const detail = await thread(first.thread_id);
    assert.deepEqual(detail.messages.map((m: Row) => [m.direction, m.body]), [['inbound', 'hello'], ['outbound', 'Written on Instagram']]);
    assert.deepEqual([detail.thread.unread_count, detail.thread.participant_name], [1, 'Fan c1']);
    assert.equal((await ingest([own('own-post-comment', 'unknown', 'Our own comment')]))[0].code, 'NO_CONVERSATION');
    assert.equal((await inbox()).counts.all, 1);
    assert.deepEqual((await contacts()).contacts.map((c: Row) => c.external_id), ['fan-c1']);
  });

  it('does not repeat a reply sent from the inbox, whichever answer comes first', async () => {
    const [{ thread_id: id }] = await ingest([fan('c2')]);
    const sent = await reply(id, 'After'); await finish(sent.message_id, 'r2');
    assert.equal((await ingest([own('r2', 'another-parent', 'After')]))[0].message_id, sent.message_id);
    const early = await reply(id, 'Before');
    assert.equal((await ingest([own('r3', 'c2', 'Before')]))[0].message_id, early.message_id);
    assert.equal((await finish(early.message_id, 'r3')).code, 'MESSAGE_NOT_FOUND');
    assert.deepEqual((await thread(id)).messages.map((m: Row) => [m.body, m.delivery_status]).sort(), [['After', 'sent'], ['Before', 'sent'], ['hello', 'received']]);
  });

  it('reads the parent when the comment is filed under its own id', async () => {
    const [{ thread_id: id }] = await ingest([fan('c3')]);
    const [stored] = await ingest([{ ...own('r4', 'r4', 'Beside'), parent_id: 'c3' }]);
    assert.deepEqual([stored.thread_id, stored.idempotent], [id, false]);
    assert.equal((await ingest([{ ...own('r4', 'r4', 'Beside'), parent_id: 'c3' }]))[0].idempotent, true);
    await db.query('DELETE FROM public.social_inbox_threads WHERE id=$1', [id]);
  });

  it('still opens a conversation for events from the previous release', async () => {
    assert.equal((await ingest([event({ provider_thread_id: 'old', provider_message_id: 'old', direction: 'outbound' })]))[0].ok, true);
    await db.query("DELETE FROM public.social_inbox_threads WHERE provider_thread_id='old'");
  });

  it('reaches every conversation and contact once, with equal times, and keeps the totals', async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    for (let n = 0; n < 230; n += 115) await ingest(Array.from({ length: 115 }, (_, i) => fan(`p${n + i}`, { sent_at: at })));
    const ids: string[] = []; let page = await inbox(); assert.deepEqual([page.threads.length, page.has_more, page.counts.all], [50, true, 232]);
    for (;;) {
      ids.push(...page.threads.map((t: Row) => t.id)); if (!page.has_more) break;
      const last = page.threads.at(-1); page = await inbox(`,p_before=>'${last.latest_message_at}',p_before_id=>'${last.id}'`);
      assert.equal(page.counts.all, 232);
    }
    assert.deepEqual([ids.length, new Set(ids).size], [232, 232]);
    const people: string[] = []; page = await contacts(); assert.deepEqual([page.contacts.length, page.total], [100, 232]);
    for (;;) {
      people.push(...page.contacts.map((c: Row) => c.external_id)); if (!page.has_more) break;
      const last = page.contacts.at(-1);
      page = await contacts(`,p_before=>'${last.last_active_at}',p_before_account_id=>'${last.account_id}',p_before_external_id=>'${last.external_id}'`);
      assert.equal(page.total, 232);
    }
    assert.deepEqual([people.length, new Set(people).size], [232, 232]);
  });

  it('searches for % and _ as they are typed', async () => {
    await ingest([fan('pct', { body: '50% off, a_b' })]);
    for (const text of ['%', 'a_b']) assert.equal((await inbox(`,p_search=>'${text}'`)).threads.length, 1);
    assert.equal((await inbox(`,p_search=>'a\\b'`)).threads.length, 0);
    assert.equal((await inbox(`,p_search=>'!'`)).threads.length, 0);
    assert.equal((await contacts(`,p_search=>'%'`)).contacts.length, 0);
  });

  it('a re-import keeps what it does not mention and never undoes an unsubscribe by omission', async () => {
    const load = (contact: Row) => value("SELECT public.import_social_inbox_contacts($1,$2,$3,'csv',$4::jsonb) value", [auth, brand, account, JSON.stringify([{ external_id: 'zoe', name: 'Zoë', ...contact }])]);
    const zoe = async () => { const c = (await contacts(",p_search=>'zoe'")).contacts[0]; return [c.name, c.tags, c.subscription_status, c.notes]; };
    assert.equal((await load({ tags: ['café', 'vip!'], subscription_status: 'unsubscribed', notes: 'Asked to stop' })).ok, true);
    assert.equal((await load({ name: 'Zoë N' })).ok, true);
    assert.deepEqual(await zoe(), ['Zoë N', ['café', 'vip!'], 'unsubscribed', 'Asked to stop']);
    await load({ tags: [], subscription_status: 'unknown', notes: '' });
    assert.deepEqual(await zoe(), ['Zoë', [], 'unsubscribed', null]);
    await load({ subscription_status: 'subscribed' });
    assert.equal((await zoe())[2], 'subscribed');
    await load({ subscription_status: 'unknown' });
    assert.equal((await zoe())[2], 'subscribed', 'an untouched form keeps consent');
    assert.equal((await load({ tags: ['<b>'] })).code, 'INVALID_CONTACTS');
  });

  it('saves and filters contact tags in any language', async () => {
    const save = (tags: string[]) => value("SELECT public.update_social_inbox_contact($1,$2,$3,'zoe',$4::jsonb,'unknown',NULL) value", [auth, brand, account, JSON.stringify(tags)]);
    assert.deepEqual((await save(['café', '客户'])).tags.length, 2);
    assert.equal((await contacts(",p_tag=>'客户'")).total, 1);
    for (const bad of ['a,b', '<b>', 'x'.repeat(33)]) assert.equal((await save([bad])).code, 'INVALID_CONTACT');
  });

  it('the same words in another conversation do not mark a failed reply as sent', async () => {
    const [{ thread_id: a }, { thread_id: b }] = await ingest([fan('c4'), fan('c5')]);
    const failed = await reply(a, 'Thanks!');
    await db.query('SELECT public.finish_social_inbox_reply($1,false,NULL,$2)', [failed.message_id, 'provider_error']);
    const [stored] = await ingest([own('r5', 'c5', 'Thanks!')]);
    assert.equal(stored.thread_id, b);
    assert.ok((await thread(a)).messages.some((m: Row) => m.body === 'Thanks!' && m.delivery_status === 'failed'));
  });

  it('is reachable by the server only', async () => {
    const open = await db.query(`SELECT p.oid::regprocedure::text fn FROM pg_proc p WHERE p.proname = ANY($1)
      AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR NOT has_function_privilege('service_role',p.oid,'EXECUTE'))`,
    [['ingest_social_inbox_own_comment', 'ingest_social_inbox_events', 'list_social_inbox_page', 'list_social_inbox_contacts_page', 'import_social_inbox_contacts', 'update_social_inbox_contact']]);
    assert.deepEqual(open.rows, []);
  });
});
