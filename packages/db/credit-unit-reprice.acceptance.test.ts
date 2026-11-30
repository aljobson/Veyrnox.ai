// ADR-0386. Host-only: creates and drops its own local database, never calls a supplier.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import type pg from 'pg';

const url = process.env.DATABASE_URL;
const local = url && ['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname);
const schema = new URL('./schema/', import.meta.url);
const migration = await readFile(new URL('supabase/0641_credit_unit_reprice.sql', schema), 'utf8');
const transactional = migration.replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');

describe('0637 credit unit release', { skip: !local && 'Requires disposable local Postgres with CREATEDB', concurrency: false }, () => {
  let admin: pg.Client;
  let db: pg.Client;
  const name = `reprice_${randomUUID().replaceAll('-', '')}`;
  const one = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0];
  const rows = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
  const balances = () => rows('SELECT user_id,balance,free_balance,subscription_balance FROM public.credit_balances ORDER BY user_id');
  const accounts: Record<string, { id: string; auth: string }> = {};
  const referralFriends: string[] = [];
  let referralOwner: string;
  let oldQuote: string;
  let pendingTopUp: string;
  let snapshots: unknown;
  let totals: unknown;
  let falRoutes: unknown;
  let replayInactiveCredits: number;
  const makeUser = async (free = true, packs = 0) => {
    const auth = randomUUID();
    await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)', [auth, `${auth}@reprice.test`, free ? new Date() : null]);
    const { id } = await one(`SELECT public.${free ? 'signup_grant_base' : 'provision_user'}($1,$2) id`, [auth, `${auth}@reprice.test`]);
    if (packs) assert.equal((await one("SELECT public.ledger_grant($1,$2,'grant:test',$3) r", [id, packs, randomUUID()])).r.ok, true);
    return { id, auth };
  };
  const quote = async (auth: string) => (await one(`SELECT public.music_create_quote(
    $1,'Warm piano and quiet strings',NULL,'ace-step',NULL,NULL,NULL,60,'crun-suno-v1',true,'v6','auto',NULL) r`, [auth])).r;
  const submit = async (auth: string, id: string) => (await one('SELECT public.music_submit_pair($1,$2,$3) r', [auth, id, randomUUID()])).r;

  before(async () => {
    const { default: pg } = await import('pg');
    admin = new pg.Client({ connectionString: url }); await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
    const target = new URL(url!); target.pathname = `/${name}`;
    db = new pg.Client({ connectionString: target.toString() }); await db.connect();
    await db.query(`DO $$ DECLARE r TEXT; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN',r); END IF;
      END LOOP; END $$;`);
    await db.query(await readFile(new URL('prereqs.sql', schema), 'utf8'));
    for (const file of (await readdir(schema)).filter(f => f.endsWith('.sql') && f !== 'prereqs.sql').sort()) {
      await db.query(await readFile(new URL(file, schema), 'utf8'));
    }
    const supabase = new URL('supabase/', schema);
    for (const file of (await readdir(supabase)).filter(f => f.endsWith('.sql') && f < '0641').sort()) {
      await db.query(await readFile(new URL(file, supabase), 'utf8'));
    }
    falRoutes = await rows("SELECT id,cost_per_unit FROM public.model_routes WHERE model_id IN('ace-step','ace-step-1.5') AND supplier='fal' ORDER BY id");
    replayInactiveCredits = (await one("SELECT greatest(credits_5s,ceil(provider_cost_per_unit*309))::integer credits FROM public.model_catalog WHERE id='ace-step-1.5' AND provider='fal'")).credits;
    accounts.free = await makeUser();
    accounts.pack = await makeUser(false, 20);
    accounts.mixed = await makeUser(true, 21);
    accounts.deleted = await makeUser(true, 10);
    // Fixture tombstone: production deletion remains exclusively behind its RPCs.
    await db.query('UPDATE public.users SET deleted_at=now() WHERE id=$1', [accounts.deleted.id]);
    accounts.zero = await makeUser(false);
    pendingTopUp = (await one(`INSERT INTO public.top_ups(user_id,pack_id,idempotency_key,sales_channel,credits,price_usd_cents,variant_id,consent_at,consent_version)
      VALUES($1,'web-156',$2,'web',156,999,'123',now(),'reprice-test') RETURNING id`, [accounts.free.id, randomUUID()])).id;
    accounts.frozen = await makeUser(true, 10);
    await db.query("SELECT public.freeze_account($1,'reprice fixture',NULL)", [accounts.frozen.id]);
    for (const [status, price, credits] of [['pending', 1000, 157], ['active', 1099, 209], ['past_due', 1000, 157], ['ended', 1000, 157], ['flagged', 1000, 157]] as const) {
      const u = await makeUser(false);
      await db.query(`INSERT INTO public.credit_subscriptions(user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,ended_at)
        VALUES($1,'lite-monthly',$2,$3,$4,'reprice-test',$5,CASE WHEN $5='ended' THEN now() END)`, [u.id, randomUUID(), price, credits, status]);
    }
    const referrer = await makeUser(); referralOwner = referrer.id;
    const referralCode = (await one('SELECT public.referral_code_for($1) r', [referrer.auth])).r.code;
    const purchase = async () => {
      const friend = await makeUser(); referralFriends.push(friend.id);
      assert.equal((await one('SELECT public.attach_referral($1,$2) r', [friend.auth, referralCode])).r.ok, true);
      const pack = `rf-${randomUUID().replaceAll('-', '').slice(0,29)}`;
      const variant = String(randomInt(1000000000,2000000000));
      await db.query("INSERT INTO public.credit_packs(id,sales_channel,credits,price_usd_cents,variant_id,active) VALUES($1,'web',156,999,$2,true)", [pack,variant]);
      const pending = (await one("SELECT public.create_pending_top_up($1,$2,$3,'reprice-test',10,600) r", [friend.auth,pack,randomUUID()])).r;
      assert.equal(pending.ok,true,JSON.stringify(pending));
      const credited = (await one("SELECT public.credit_top_up($1,$2,999,'USD',$3) r", [pending.top_up_id,String(randomInt(1000000000,2000000000)),variant])).r;
      assert.equal(credited.ok,true,JSON.stringify(credited));
      // The fixture pack must not linger on sale: later checks list the active web packs.
      await db.query('UPDATE public.credit_packs SET active=false WHERE id=$1', [pack]);
    };
    await purchase(); await purchase();
    await one('SELECT public.referral_sweep()');
    await db.query("UPDATE public.referral_rewards SET eligible_at=now()-interval '1 day' WHERE referee_user_id=$1", [referralFriends[1]]);
    await one('SELECT public.referral_sweep()');
    await purchase(); // credited before the switch, not yet qualified by the sweep
    assert.deepEqual((await rows('SELECT credits,status FROM public.referral_rewards WHERE referrer_user_id=$1 ORDER BY status',[referrer.id])),
      [{credits:15,status:'pending'},{credits:15,status:'released'}]);
    const q = await quote(accounts.mixed.auth); assert.equal(q.ok, true, JSON.stringify(q)); oldQuote = q.quote_id;
  });
  after(async () => {
    if (db) await db.end();
    if (admin) { await admin.query(`DROP DATABASE IF EXISTS "${name}"`); await admin.end(); }
  });

  for (const [state, age] of [['SUBMITTED', 0], ['FAILED', 0], ['SUCCEEDED', 0], ['SUBMITTED', 25]] as const) {
    it(`refuses unsettled ${state} at ${age} hours without a partial switch`, async () => {
      await db.query('BEGIN');
      try {
        const d = (await one("SELECT public.ledger_debit($1,$2,1,'debit:test','background-remove-fast','{}'::jsonb) r", [accounts.pack.id, randomUUID()])).r;
        assert.equal(d.ok, true, JSON.stringify(d));
        await db.query("UPDATE public.jobs SET state=$2,updated_at=now()-make_interval(hours=>$3) WHERE id=$1", [d.job_id, state, age]);
        await assert.rejects(db.query(transactional), error => {
          assert.match(String(error), /0637 drain required: 1 unsettled debited jobs/);
          assert.match(String(error), new RegExp(d.job_id)); return true;
        });
      } finally { await db.query('ROLLBACK'); }
      assert.equal((await one("SELECT credits FROM public.credit_subscription_plans WHERE id='lite-monthly'")).credits, 157);
    });
  }
  for (const state of ['STORED', 'REFUNDED']) {
    it(`permits financially settled ${state}`, async () => {
      await db.query('BEGIN');
      try {
        const d = (await one("SELECT public.ledger_debit($1,$2,1,'debit:test','background-remove-fast','{}'::jsonb) r", [accounts.pack.id, randomUUID()])).r;
        assert.equal(d.ok, true);
        if (state === 'REFUNDED') await one("SELECT public.ledger_refund($1,$2,1,'refund:test')", [d.job_id, accounts.pack.id]);
        else await db.query("UPDATE public.jobs SET state='STORED' WHERE id=$1", [d.job_id]);
        await db.query(transactional);
      } finally { await db.query('ROLLBACK'); }
    });
  }
  it('times out cleanly behind an existing row-lock writer while plain balance reads work', async () => {
    const { default: pg } = await import('pg');
    const target = new URL(url!); target.pathname = `/${name}`;
    const writer = new pg.Client({ connectionString: target.toString() }); await writer.connect();
    await writer.query('BEGIN');
    try {
      await writer.query('SELECT 1 FROM public.credit_balances WHERE user_id=$1 FOR UPDATE',[accounts.pack.id]);
      const applying = db.query(migration);
      const rejected = assert.rejects(applying, /lock timeout/);
      assert.equal((await writer.query('SELECT balance FROM public.credit_balances WHERE user_id=$1',[accounts.pack.id])).rows[0].balance,20);
      await rejected;
      await db.query('ROLLBACK');
      assert.equal((await one("SELECT credits FROM public.credit_subscription_plans WHERE id='lite-monthly'")).credits,157);
    } finally { await writer.query('ROLLBACK'); await writer.end(); }
  });
  it('aborts the release if an eligible account still has subscription credits', async () => {
    await db.query('BEGIN');
    try {
      const grant = (await one("SELECT public.subscription_grant($1,1,now()+interval '1 day','reprice_fixture') r", [accounts.zero.id])).r;
      assert.equal(grant.ok, true, JSON.stringify(grant));
      await assert.rejects(db.query(transactional), /subscription balance must drain/);
    } finally { await db.query('ROLLBACK'); }
  });
  it('aborts atomically on an unexpected recorded catalog cost', async () => {
    await db.query('BEGIN');
    try {
      await db.query("UPDATE public.model_catalog SET provider_cost_per_unit=0.003 WHERE id='background-remove-fast'");
      await assert.rejects(db.query(transactional), /active catalog drift/);
    } finally { await db.query('ROLLBACK'); }
  });
  it('rejects an ACE-Step price/cost pair that is neither the old nor the new pair', async () => {
    await db.query('BEGIN');
    try {
      await db.query("UPDATE public.model_catalog SET credits_5s=18 WHERE id='ace-step'");
      await assert.rejects(db.query(transactional), /active catalog drift/);
    } finally { await db.query('ROLLBACK'); }
  });
  it('reprices the inactive production Suno variant without activating it', async () => {
    await db.query('BEGIN');
    try {
      await db.query(`UPDATE public.model_catalog SET provider='crun',provider_endpoint='crun:suno/music-generate',
        credits_5s=4,provider_cost_per_unit=0.0536 WHERE id='ace-step-1.5' AND NOT active`);
      await db.query(transactional);
      assert.deepEqual(await one(`SELECT credits_5s,provider_cost_per_unit::text cost,active
        FROM public.model_catalog WHERE id='ace-step-1.5'`), {credits_5s:18,cost:'0.0583',active:false});
    } finally { await db.query('ROLLBACK'); }
  });
  it('tops up each bucket exactly once and preserves deleted and zero accounts', async () => {
    await db.query(migration);
    const expected = { free: [67, 67], pack: [134, 0], mixed: [208, 67], deleted: [20, 10], zero: [0, 0], frozen: [134, 67] };
    for (const [key, values] of Object.entries(expected)) {
      const b = await one('SELECT balance,free_balance FROM public.credit_balances WHERE user_id=$1', [accounts[key].id]);
      assert.deepEqual([b.balance, b.free_balance], values, key);
    }
    snapshots = await rows('SELECT id,credits FROM public.credit_subscriptions ORDER BY id');
    totals = await balances();
    const rewards = await rows('SELECT * FROM public.referral_rewards ORDER BY referee_user_id');
    assert.equal(rewards.find(r => r.referee_user_id === referralFriends[0]).credits,101);
    assert.equal(rewards.find(r => r.referee_user_id === referralFriends[1]).credits,15);
    const newly = await makeUser();
    assert.equal((await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [newly.id])).balance, 65);
    await db.query(migration);
    assert.deepEqual(await rows('SELECT id,credits FROM public.credit_subscriptions ORDER BY id'), snapshots);
    assert.deepEqual(await rows('SELECT * FROM public.referral_rewards ORDER BY referee_user_id'),rewards);
    assert.deepEqual((await balances()).filter(b => b.user_id !== newly.id), totals);
    assert.equal((await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [newly.id])).balance, 65);
    const afterReplay = await makeUser();
    assert.equal((await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [afterReplay.id])).balance, 65);
    assert.equal((await one("SELECT to_regprocedure('private.reprice_0637_free(uuid,integer)') f")).f, null);
  });
  it('converts grandfathered snapshots once and leaves historical snapshots alone', async () => {
    const result = await rows('SELECT status,price_usd_cents,credits FROM public.credit_subscriptions ORDER BY status');
    assert.deepEqual(result.map(r => [r.status,r.credits]), [['active',1401],['ended',157],['flagged',157],['past_due',1050],['pending',1050]]);
  });
  it('reconciles all five financial views', async () => {
    for (const name of ['balances','free_credits','subscription_credits','top_ups','referrals']) {
      assert.deepEqual(await rows(`SELECT * FROM public.reconcile_${name}()`), [], name);
    }
  });
  it('qualifies old purchases in new units, rejects mismatches, and caps clawback at the grant', async () => {
    await db.query('BEGIN');
    try {
      await one('SELECT public.referral_sweep()');
      assert.deepEqual(await one('SELECT credits,status FROM public.referral_rewards WHERE referee_user_id=$1',[referralFriends[2]]),{credits:101,status:'pending'});
      assert.deepEqual(await rows('SELECT * FROM public.reconcile_referrals()'),[]);
      await db.query('SAVEPOINT mismatch');
      await db.query('UPDATE public.referral_rewards SET credits=credits+1 WHERE referee_user_id=$1',[referralFriends[0]]);
      assert.deepEqual((await rows('SELECT * FROM public.reconcile_referrals()')).map(r=>r.problem),['reward_not_ten_percent_of_first_pack']);
      await db.query('ROLLBACK TO mismatch');
      await db.query("UPDATE public.referral_rewards SET eligible_at=now()-interval '1 day' WHERE referrer_user_id=$1",[referralOwner]);
      await one('SELECT public.referral_sweep()');
      assert.deepEqual((await rows('SELECT credits FROM public.referral_rewards WHERE referrer_user_id=$1 ORDER BY credits',[referralOwner])).map(r=>r.credits),[15,101,101]);
      assert.deepEqual(await rows('SELECT * FROM public.reconcile_referrals()'),[]);
      // Refund fixture: the referral sweep must reverse exactly each actual grant.
      await db.query('UPDATE public.top_ups SET refunded_cents=price_usd_cents WHERE user_id=ANY($1::uuid[])',[referralFriends]);
      await one('SELECT public.referral_sweep()');
      const clawed = await rows('SELECT credits,clawed_back_credits,clawback_shortfall FROM public.referral_rewards WHERE referrer_user_id=$1',[referralOwner]);
      for (const r of clawed) assert.equal(r.clawed_back_credits+r.clawback_shortfall,r.credits);
      await one('SELECT public.referral_sweep()');
      assert.deepEqual(await rows('SELECT credits,clawed_back_credits,clawback_shortfall FROM public.referral_rewards WHERE referrer_user_id=$1',[referralOwner]),clawed);
      assert.deepEqual(await rows('SELECT * FROM public.reconcile_referrals()'),[]);
    } finally { await db.query('ROLLBACK'); }
  });
  it('quotes and admits 67-credit renders and keeps the pre-switch spend reservation', async () => {
    assert.equal((await one("SELECT public.quote_server_render(15,'720p') r")).r.credits,67);
    for (const [seconds,cost] of [[5,100000],[15,100000],[120,100000]]) {
      assert.equal(Number((await one("SELECT cost_microusd FROM private.provider_spend_model_cost('editor-server-render',jsonb_build_object('seconds',$1::integer),67)",[seconds])).cost_microusd),cost);
    }
    assert.equal((await one("SELECT has_function_privilege('service_role','public.model_catalog_margin_floor()','EXECUTE') allowed")).allowed,false);
    await db.query('BEGIN');
    try {
      const before = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1',[accounts.mixed.id])).balance;
      const render = (await one(`SELECT public.admit_server_render($1,$2,'{"canvas":{"frame_rate":30}}'::jsonb,'720p',15,'Reprice render',67) r`,[accounts.mixed.auth,randomUUID()])).r;
      assert.equal(render.ok,true,JSON.stringify(render)); assert.equal(render.credits,67);
      assert.equal((await one('SELECT balance FROM public.credit_balances WHERE user_id=$1',[accounts.mixed.id])).balance,before-67);
    } finally { await db.query('ROLLBACK'); }
  });
  it('publishes the exact packs, plans and owner swap and Kling prices', async () => {
    assert.deepEqual(await one('SELECT credits,status FROM public.top_ups WHERE id=$1',[pendingTopUp]), {credits:156,status:'pending'});
    assert.deepEqual(await rows('SELECT id FROM public.credit_packs WHERE price_usd_cents::bigint*1000<credits::bigint*643'), []);
    assert.deepEqual(await rows('SELECT id FROM public.credit_subscription_plans WHERE price_usd_cents::bigint*1000<credits::bigint*649'), []);
    assert.deepEqual((await rows("SELECT credits FROM public.credit_packs WHERE active AND sales_channel='web' ORDER BY credits")).map(r=>r.credits), [1050,2620,7870]);
    assert.deepEqual((await rows("SELECT store_product_id,credits FROM public.credit_packs WHERE active AND sales_channel='ios' ORDER BY credits")), [
      {store_product_id:'ai.veyrnox.credits.156',credits:1050},{store_product_id:'ai.veyrnox.credits.392',credits:2620},{store_product_id:'ai.veyrnox.credits.1177',credits:7870}]);
    assert.deepEqual((await rows("SELECT credits FROM public.credit_subscription_plans WHERE billing_interval='month' ORDER BY price_usd_cents")).map(r=>r.credits),[1050,2000,6200,13450]);
    assert.deepEqual(await one("SELECT credits_5s,provider_cost_per_unit::text cost FROM public.model_catalog WHERE id='ace-step'"),
      {credits_5s:18,cost:'0.0583'});
    assert.deepEqual((await rows("SELECT cost_per_unit::text cost FROM public.model_routes WHERE model_id IN('ace-step','ace-step-1.5') AND supplier='crun' AND endpoint='crun:suno/music-generate' ORDER BY model_id")).map(r=>r.cost), ['0.0583','0.0583']);
    assert.deepEqual(await rows("SELECT id,cost_per_unit FROM public.model_routes WHERE model_id IN('ace-step','ace-step-1.5') AND supplier='fal' ORDER BY id"),falRoutes);
    assert.deepEqual(await one("SELECT credits_5s,active FROM public.model_catalog WHERE id='ace-step-1.5'"),{credits_5s:replayInactiveCredits,active:false});
    assert.deepEqual(await one('SELECT private.crun_suno_margin_ok(18,0.0583) accepted,private.crun_suno_margin_ok(17,0.0583) underpriced'),
      {accepted:true,underpriced:false});
    assert.equal((await one("SELECT credits_5s FROM public.model_catalog WHERE id='kling-3.0-i2v'")).credits_5s,135);
    assert.deepEqual((await rows("SELECT credits_5s FROM public.model_catalog WHERE id IN('kling-o1-reference','kling-o1-swap-crun','kling-o1-swap-crun-1080')")).map(r=>r.credits_5s),[203,203,203]);
    assert.deepEqual(await rows('SELECT id FROM public.model_catalog WHERE active AND provider_cost_per_unit*1000000>credits_5s::numeric*3245'), []);
    await assert.rejects(db.query("UPDATE public.model_catalog SET credits_5s=134 WHERE id='kling-3.0-i2v'"), /below the 50 percent floor/);
  });
  it('refuses the old music quote and debits exactly a new quote', async () => {
    const stale = await submit(accounts.mixed.auth, oldQuote); assert.equal(stale.code, 'QUOTE_STALE');
    const q = await quote(accounts.mixed.auth); assert.equal(q.ok, true, JSON.stringify(q));
    assert.equal(q.unit_credits,18); assert.equal(q.total_credits,18);
    const b = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1',[accounts.mixed.id])).balance;
    const result = await submit(accounts.mixed.auth,q.quote_id); assert.equal(result.ok,true,JSON.stringify(result));
    assert.equal((await one('SELECT balance FROM public.credit_balances WHERE user_id=$1',[accounts.mixed.id])).balance,b-q.total_credits);
    assert.deepEqual((await rows('SELECT credits FROM public.jobs WHERE id=ANY($1::uuid[])',[result.job_ids])).map(r=>r.credits),[18]);
    assert.deepEqual((await rows(`SELECT r.estimated_cost_microusd FROM public.provider_spend_reservations r
      JOIN public.jobs j ON j.user_id=r.user_id AND j.idempotency_key=r.effect_key
      WHERE j.id=ANY($1::uuid[])`,[result.job_ids])).map(r=>Number(r.estimated_cost_microusd)),[58300]);
  });
  it('releases legitimate referrals above 2000, caps at 13400, and reconciles both limits', async () => {
    await db.query('BEGIN');
    try {
      const referrer = await makeUser();
      const code = (await one('SELECT public.referral_code_for($1) r', [referrer.auth])).r.code;
      const friends: string[] = [];
      for (const credits of [67000, 67000, 10]) {
        const friend = await makeUser(); friends.push(friend.id);
        const attached = (await one('SELECT public.attach_referral($1,$2) r', [friend.auth, code])).r;
        assert.equal(attached.ok, true, JSON.stringify(attached));
        const pack = `rf-${randomUUID().replaceAll('-', '').slice(0, 29)}`, variant = String(randomInt(1000000000, 2000000000));
        await db.query("INSERT INTO public.credit_packs(id,sales_channel,credits,price_usd_cents,variant_id,active) VALUES($1,'web',$2,$3,$4,true)", [pack,credits,credits*10,variant]);
        const pending = (await one("SELECT public.create_pending_top_up($1,$2,$3,'reprice-test',10,600) r", [friend.auth,pack,randomUUID()])).r;
        assert.equal(pending.ok,true,JSON.stringify(pending));
        const credited = (await one("SELECT public.credit_top_up($1,$2,$3,'USD',$4) r", [pending.top_up_id,String(randomInt(1000000000,2000000000)),credits*10,variant])).r;
        assert.equal(credited.ok,true,JSON.stringify(credited));
      }
      await one('SELECT public.referral_sweep()');
      // Make the two larger rewards eligible first so the small one tests the boundary.
      await db.query("UPDATE public.referral_rewards SET eligible_at=now()-interval '1 day' WHERE referee_user_id=ANY($1::uuid[])", [friends.slice(0,2)]);
      await one('SELECT public.referral_sweep()');
      assert.equal(Number((await one("SELECT sum(credits) n FROM public.referral_rewards WHERE referrer_user_id=$1 AND status='released'",[referrer.id])).n),13400);
      assert.deepEqual(await rows('SELECT * FROM public.reconcile_referrals()'),[]);
      await db.query("UPDATE public.referral_rewards SET eligible_at=now()-interval '1 day' WHERE referee_user_id=$1", [friends[2]]);
      await one('SELECT public.referral_sweep()');
      assert.equal((await one('SELECT status FROM public.referral_rewards WHERE referee_user_id=$1',[friends[2]])).status,'pending');
      assert.deepEqual(await rows('SELECT * FROM public.reconcile_referrals()'),[]);
      // Corrupt only this rollback fixture to prove the independent reconciliation cap.
      const grant = (await one("SELECT public.ledger_grant($1,1,'grant:referral',$2) r",[referrer.id,`referral-${friends[2]}`])).r;
      assert.equal(grant.ok,true);
      await db.query("UPDATE public.referral_rewards SET status='released',released_at=now(),ledger_entry_id=$2 WHERE referee_user_id=$1",[friends[2],grant.entry_id]);
      assert.deepEqual((await rows('SELECT * FROM public.reconcile_referrals()')).map(r=>r.problem),['referrer_over_monthly_cap']);
    } finally { await db.query('ROLLBACK'); }
  });

});
