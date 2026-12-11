import { isFullSocialReplay } from './test-support/social-acceptance-bootstrap.js';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

// ADR-0400: batched, resend-safe Meta inbox ingest (0676) on real Postgres.
// Covers what the PGlite checks cannot: a second session racing the same message (U3).
// Named to run right after the inbox-workflow suite, with the same migration list plus 0676: running before
// social-inbox.acceptance would leave newer list_social_inbox overloads that make its 0299 call ambiguous.
describe('Meta inbox batch ingest (0676)', { skip: !process.env.DATABASE_URL }, () => {
  let pool: pg.Pool;
  const one = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0];
  const value = async (sql: string, args: unknown[] = []) => (await one(sql, args)).value;
  const migration = () => readFile(new URL('./schema/supabase/0676_social_inbox_batch_ingest.sql', import.meta.url), 'utf8');

  before(async () => {
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
    if (await isFullSocialReplay(pool)) return;
    for (const file of ['0071_signup_grant_on_email_confirmation.sql', '0154_social_publish_foundation.sql',
      '0293_social_publish_plans.sql', '0299_social_inbox.sql', '0305_social_team_roles.sql', '0306_social_brand_access.sql',
      '0307_social_team_actions.sql', '0308_social_team_publishing.sql', '0309_social_inbox_workflow.sql',
      '0316_social_inbox_analytics.sql', '0318_social_inbox_contacts.sql', '0319_social_contact_import.sql',
      '0320_social_inbox_workflows.sql', '0676_social_inbox_batch_ingest.sql']) {
      const sql = await readFile(new URL(`./schema/supabase/${file}`, import.meta.url), 'utf8');
      await pool.query(sql); await pool.query(sql);
    }
  });
  after(async () => { if (pool) await pool.end(); });

  async function brand() {
    const auth = randomUUID(); const email = `inbox-batch-${randomUUID()}@test.veyrnox.ai`;
    await pool.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [auth, email]);
    await value('SELECT public.provision_user($1,$2) value', [auth, email]);
    return (await value('SELECT public.get_or_create_default_social_brand($1) value', [auth])).brand_id as string;
  }
  async function account(brandId: string, status = 'active', network = 'instagram') {
    const external = `${network}-${randomUUID()}`;
    await pool.query(`INSERT INTO public.social_accounts(brand_id,network,external_account_id,display_name,scopes_granted,access_token_enc,status,disconnected_at)
      VALUES($1,$2,$3,'@batch',ARRAY['instagram_business_manage_messages'],decode('00','hex'),$4,CASE WHEN $4='revoked' THEN now() END)`,
    [brandId, network, external, status]);
    return external;
  }
  const event = (external: string, o: Record<string, unknown> = {}) => ({
    network: 'instagram', external_account_id: external, provider_thread_id: 't1', kind: 'message', provider_message_id: 'm1',
    direction: 'inbound', body: 'hello', media: [], participant_external_id: 'u1', participant_name: 'N',
    participant_avatar_url: null, subject: null, provider_url: null, can_reply: true, sent_at: '2026-12-01T10:00:00Z', ...o,
  });
  const ingest = async (events: unknown, client: pg.Pool | pg.PoolClient = pool) =>
    (await client.query('SELECT public.ingest_social_inbox_events($1::jsonb) value', [JSON.stringify(events)])).rows[0].value;

  it('runs twice, leaves 0299 alone and is open to service_role only', async () => {
    const before0299 = (await one("SELECT md5(prosrc) h FROM pg_proc WHERE proname='ingest_social_inbox_event'")).h;
    const sql = await migration(); await pool.query(sql); await pool.query(sql);
    assert.equal((await one("SELECT md5(prosrc) h FROM pg_proc WHERE proname='ingest_social_inbox_event'")).h, before0299);
    for (const fn of ['ingest_social_inbox_events', 'evaluate_social_inbox_workflows_many']) {
      const rows = (await pool.query(`SELECT p.prosecdef, p.proconfig,
        has_function_privilege('anon',p.oid,'EXECUTE') a, has_function_privilege('authenticated',p.oid,'EXECUTE') u,
        has_function_privilege('service_role',p.oid,'EXECUTE') s FROM pg_proc p WHERE p.proname=$1`, [fn])).rows;
      assert.equal(rows.length, 1, `${fn}: one overload`);
      assert.equal(rows[0].prosecdef, true);
      assert.ok(rows[0].proconfig.includes('search_path=""') && rows[0].proconfig.includes('lock_timeout=2s'), fn);
      assert.deepEqual([rows[0].a, rows[0].u, rows[0].s], [false, false, true], fn);
    }
    const checks = await one(`SELECT has_table_privilege('service_role','public.social_inbox_workflow_checks','SELECT') s,
      has_table_privilege('anon','public.social_inbox_workflow_checks','SELECT') a,
      has_table_privilege('authenticated','public.social_inbox_workflow_checks','SELECT') u`);
    assert.deepEqual([checks.s, checks.a, checks.u], [false, false, false]);
  });

  it('stores a batch once; a resend reports the first message and keeps the thread resolved and read', async () => {
    const external = await account(await brand());
    const first = await ingest([event(external), event(external, { provider_message_id: 'm2', sent_at: '2026-12-01T10:00:01Z' })]);
    assert.equal(first.ok, true);
    assert.ok(first.results.every((r: { ok: boolean; idempotent: boolean; message_id: string }) => r.ok && r.message_id && r.idempotent === false));
    await pool.query(`UPDATE public.social_inbox_threads SET status='resolved', unread_count=0 WHERE id=$1`, [first.results[0].thread_id]);
    const again = await ingest([event(external), event(external, { provider_message_id: 'm2' })]);
    assert.deepEqual(again.results.map((r: { message_id: string }) => r.message_id), first.results.map((r: { message_id: string }) => r.message_id));
    assert.ok(again.results.every((r: { idempotent: boolean }) => r.idempotent === true));
    const thread = await one('SELECT status, unread_count FROM public.social_inbox_threads WHERE id=$1', [first.results[0].thread_id]);
    assert.deepEqual([thread.status, thread.unread_count], ['resolved', 0]);
  });

  it('reports expired and errored accounts as ACCOUNT_INACTIVE, revoked and unknown as ACCOUNT_NOT_FOUND', async () => {
    const b = await brand();
    const ids = [await account(b, 'expired', 'facebook'), await account(b, 'error', 'facebook'), await account(b, 'revoked', 'facebook'), `facebook-${randomUUID()}`];
    const result = await ingest(ids.map((id) => event(id, { network: 'facebook' })));
    assert.deepEqual(result.results.map((r: { code: string }) => r.code), ['ACCOUNT_INACTIVE', 'ACCOUNT_INACTIVE', 'ACCOUNT_NOT_FOUND', 'ACCOUNT_NOT_FOUND']);
  });

  it('two sessions racing the same message store one row and both report it', async () => {
    const external = await account(await brand());
    const raced = event(external, { provider_thread_id: `race-${randomUUID()}`, provider_message_id: `race-${randomUUID()}` });
    const a = await pool.connect(); const b = await pool.connect();
    try {
      await a.query('BEGIN');
      const fromA = await ingest([raced], a);
      // B blocks on A's thread and message rows until A commits (well inside the 2 s lock_timeout).
      const pendingB = ingest([raced], b);
      await new Promise((r) => setTimeout(r, 300));
      await a.query('COMMIT');
      const fromB = await pendingB;
      assert.equal(fromA.results[0].ok, true);
      assert.equal(fromB.results[0].ok, true);
      assert.equal(fromB.results[0].message_id, fromA.results[0].message_id);
      const rows = await one(`SELECT count(*)::int n FROM public.social_inbox_messages m JOIN public.social_inbox_threads t ON t.id=m.thread_id
        WHERE t.provider_thread_id=$1`, [raced.provider_thread_id]);
      assert.equal(rows.n, 1);
    } finally { a.release(); b.release(); }
  });

  it('checks reply suggestions once per stored message', async () => {
    const external = await account(await brand());
    const thread = `wf-${randomUUID()}`;
    const stored = (await ingest([event(external, { provider_thread_id: thread })])).results[0];
    const item = JSON.stringify([{ thread_id: stored.thread_id, message_id: stored.message_id }]);
    const first = await value('SELECT public.evaluate_social_inbox_workflows_many($1::jsonb) value', [item]);
    const second = await value('SELECT public.evaluate_social_inbox_workflows_many($1::jsonb) value', [item]);
    assert.equal(first.results[0].ok, true);
    assert.equal(second.results[0].checked, true);
    assert.equal((await ingest([event(external, { provider_thread_id: thread })])).results[0].checked, true, 'a resend tells the Worker to skip suggestions');
    for (const bad of [[], {}, Array.from({ length: 101 }, (_, i) => event(external, { provider_message_id: `b${i}` }))]) {
      assert.equal((await ingest(bad)).code, 'INVALID_BATCH');
    }
  });
});
