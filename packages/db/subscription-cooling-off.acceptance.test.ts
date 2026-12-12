import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const databaseUrl = process.env.DATABASE_URL;
const disposableFlag = process.env.VEYRNOX_DISPOSABLE_DB === '1';
const invoice = () => `in_${randomUUID().replaceAll('-', '')}`;
const event = () => `evt_${randomUUID().replaceAll('-', '')}`;
const subKey = () => `sub_${randomUUID().replaceAll('-', '')}`;

test('subscription cooling-off check and take bind the checked invoice to the current subscription grant',
  { skip: (!databaseUrl || !disposableFlag) && 'requires DATABASE_URL and VEYRNOX_DISPOSABLE_DB=1' }, async () => {
    const host = new URL(databaseUrl!).hostname;
    assert.ok(['localhost', '127.0.0.1', '::1'].includes(host), 'use a loopback database');
    const pg = (await import('pg')).default;
    const db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
    const one = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0];
    const value = async (sql: string, params: unknown[] = []) => (await one(`SELECT ${sql} AS value`, params)).value;
    const dbName = (await one('SELECT current_database() AS name')).name as string;
    assert.match(dbName, /(?:^veyrnox_test_|_disposable$)/, 'database name must identify a disposable test database');
    const migration = await readFile(new URL('./schema/supabase/0683_subscription_refund_check.sql', import.meta.url), 'utf8');
    const legacyBefore = await one(`SELECT pg_get_functiondef(p.oid) AS definition, p.proacl::text AS acl
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.cancel_credit_subscription_cooling_off(text,uuid)')`);
    assert.ok(legacyBefore, 'legacy server RPC must exist before 0683');
    const user = async () => {
      const auth = randomUUID();
      await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@cooling-off.invalid`]);
      return { auth, id: await value('public.provision_user($1,$2)', [auth, `${auth}@cooling-off.invalid`]) as string };
    };
    const subscription = async (owner: { auth: string }, plan: string, { yearly = false } = {}) => {
      const started = await value('public.start_credit_subscription($1,$2,$3,$4,$5,600)',
        [owner.auth, plan, `cooling-${randomUUID()}`, 'cooling-off-test', 5]);
      const stripeSub = subKey();
      const periodEnd = new Date(Date.now() + (yearly ? 365 : 30) * 86400000).toISOString();
      await value('public.apply_credit_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [event(), 'customer.subscription.updated', started.subscription_id, stripeSub, `cus_${randomUUID().replaceAll('-', '')}`,
          'active', periodEnd, false, new Date().toISOString()]);
      const paidInvoice = invoice();
      await value('public.grant_credit_subscription_invoice($1,$2,$3,$4,$5,now())',
        [stripeSub, paidInvoice, event(), yearly ? 20520 : 1900, periodEnd]);
      return { id: started.subscription_id as string, stripeSub, invoice: paidInvoice };
    };

    try {
      await db.query(migration);
      await db.query(migration);
      assert.deepEqual(await one(`SELECT pg_get_functiondef(p.oid) AS definition, p.proacl::text AS acl
        FROM pg_proc p WHERE p.oid=to_regprocedure('public.cancel_credit_subscription_cooling_off(text,uuid)')`), legacyBefore,
      'the deployed server contract and grants are unchanged');
      await db.query('BEGIN');
      await db.query('DROP FUNCTION public.take_credit_subscription_cooling_off(TEXT, UUID, TEXT)');
      await db.query('DROP FUNCTION public.read_credit_subscription_cooling_off(TEXT, UUID)');
      await db.query('COMMIT');
      assert.equal((await one(`SELECT to_regprocedure('public.read_credit_subscription_cooling_off(text,uuid)') IS NULL
        AND to_regprocedure('public.take_credit_subscription_cooling_off(text,uuid,text)') IS NULL AS rolled_back`)).rolled_back, true);
      await db.query(migration);
      await db.query('BEGIN');

      // A: monthly check returns the first successfully granted Stripe invoice for this exact row.
      const owner = await user();
      const monthly = await subscription(owner, 'starter-monthly');
      const checked = await value('public.read_credit_subscription_cooling_off($1,$2)', [owner.auth, monthly.id]);
      assert.deepEqual([checked.ok, checked.state, checked.invoice_id, checked.stripe_subscription_id],
        [true, 'eligible', monthly.invoice, monthly.stripeSub]);
      assert.equal((await value('public.read_credit_subscription_cooling_off($1,$2)', [randomUUID(), monthly.id])).code,
        'SUBSCRIPTION_NOT_FOUND');

      // A same-user grant/event from another subscription cannot be selected by a user-wide lookup.
      await db.query('SAVEPOINT other_subscription_grant');
      const foreignId = randomUUID();
      const foreignInvoice = invoice();
      await db.query(`INSERT INTO public.credit_subscriptions
        (id,user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,started_at,ended_at,end_reason)
        VALUES($1,$2,'starter-monthly',$3,1900,1,'cooling-off-test','ended',now(),now(),'subscription_ended')`,
      [foreignId, owner.id, `foreign-${randomUUID()}`]);
      await db.query(`INSERT INTO public.credit_subscription_events
        (subscription_id,stripe_event_id,type,status,detail,period_end,occurred_at)
        VALUES($1,$2,'invoice.paid','granted',$3,$4,now())`,
      [foreignId, event(), foreignInvoice, new Date(Date.now() + 30 * 86400000).toISOString()]);
      await db.query(`INSERT INTO public.ledger_entries
        (user_id,delta,free_delta,subscription_delta,subscription_cycle,reason,job_id)
        SELECT $1,1,0,1,subscription_cycle,$2,NULL FROM public.credit_balances WHERE user_id=$1`,
      [owner.id, `grant:subscription:${foreignInvoice}`]);
      assert.equal((await value('public.read_credit_subscription_cooling_off($1,$2)', [owner.auth, monthly.id])).code,
        'REFUND_NEEDS_REVIEW');
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)',
        [owner.auth, monthly.id, monthly.invoice])).code, 'REFUND_NEEDS_REVIEW');
      await db.query('ROLLBACK TO SAVEPOINT other_subscription_grant');

      // Store-generated grant keys are opaque, even when stored in the same ledger prefix.
      await db.query('SAVEPOINT store_grant_key');
      const storeKey = `rcg_${randomUUID().replaceAll('-', '')}`;
      const storeOwner = await user();
      const storeSubId = randomUUID();
      const storePeriodEnd = new Date(Date.now() + 30 * 86400000).toISOString();
      await db.query(`INSERT INTO public.credit_subscriptions
        (id,user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,
         current_period_end,started_at)
        VALUES($1,$2,'starter-monthly',$3,1900,270,'cooling-off-test','active',$4,now())`,
      [storeSubId, storeOwner.id, `store-${randomUUID()}`, storePeriodEnd]);
      await db.query(`UPDATE public.credit_balances SET balance=270,subscription_balance=270,
        subscription_expires_at=$2,subscription_cycle=1 WHERE user_id=$1`, [storeOwner.id, storePeriodEnd]);
      await db.query(`INSERT INTO public.ledger_entries
        (user_id,delta,free_delta,subscription_delta,subscription_cycle,reason,job_id)
        VALUES($1,270,0,270,1,$2,NULL)`, [storeOwner.id, `grant:subscription:${storeKey}`]);
      await db.query(`INSERT INTO public.credit_subscription_events
        (subscription_id,stripe_event_id,type,status,detail,period_end,occurred_at)
        VALUES($1,$2,'store.initial_purchase','granted',$3,$4,now())`,
      [storeSubId, `rc_${randomUUID().replaceAll('-', '')}`, storeKey, storePeriodEnd]);
      assert.equal((await value('public.read_credit_subscription_cooling_off($1,$2)', [storeOwner.auth, storeSubId])).code,
        'REFUND_NEEDS_REVIEW');
      await db.query('ROLLBACK TO SAVEPOINT store_grant_key');

      // A global deterministic event-key collision fails closed before mutation.
      await db.query('SAVEPOINT event_key_collision');
      await db.query(`INSERT INTO public.credit_subscription_events
        (subscription_id,stripe_event_id,type,status,detail,period_end,occurred_at)
        VALUES(NULL,$1,'subscription.cooling_off','ended',$2,$3,now())`,
      [`cs_cooling_off_${monthly.invoice}`, invoice(), new Date(Date.now() + 30 * 86400000).toISOString()]);
      const collisionBefore = await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [owner.id]);
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)',
        [owner.auth, monthly.id, monthly.invoice])).code, 'REFUND_NEEDS_REVIEW');
      assert.deepEqual(await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [owner.id]), collisionBefore);
      assert.equal((await one('SELECT status FROM public.credit_subscriptions WHERE id=$1', [monthly.id])).status, 'active');
      await db.query('ROLLBACK TO SAVEPOINT event_key_collision');

      // B: an invoice that cannot be the proven current grant is a no-op.
      const before = await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [owner.id]);
      const mismatch = await value('public.take_credit_subscription_cooling_off($1,$2,$3)', [owner.auth, monthly.id, invoice()]);
      assert.equal(mismatch.code, 'INVOICE_CHANGED');
      assert.deepEqual(await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [owner.id]), before);
      assert.equal((await one('SELECT status FROM public.credit_subscriptions WHERE id=$1', [monthly.id])).status, 'active');

      const taken = await value('public.take_credit_subscription_cooling_off($1,$2,$3)', [owner.auth, monthly.id, monthly.invoice]);
      assert.deepEqual([taken.ok, taken.idempotent, taken.status, taken.invoice_id], [true, false, 'ended', monthly.invoice]);
      const repeated = await value('public.take_credit_subscription_cooling_off($1,$2,$3)', [owner.auth, monthly.id, monthly.invoice]);
      assert.deepEqual([repeated.ok, repeated.idempotent, repeated.invoice_id], [true, true, monthly.invoice]);
      const alreadyTaken = await value('public.read_credit_subscription_cooling_off($1,$2)', [owner.auth, monthly.id]);
      assert.deepEqual([alreadyTaken.ok, alreadyTaken.state, alreadyTaken.invoice_id], [true, 'already_taken', monthly.invoice]);
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)', [owner.auth, monthly.id, invoice()])).code,
        'INVOICE_CHANGED');

      // Rows ended by the old server path retain its latest-granted lookup, scoped to that subscription.
      const legacyOwner = await user();
      const legacy = await subscription(legacyOwner, 'starter-monthly');
      const legacyTake = await value('public.cancel_credit_subscription_cooling_off($1,$2)', [legacyOwner.auth, legacy.id]);
      assert.equal(legacyTake.ok, true);
      const legacyRead = await value('public.read_credit_subscription_cooling_off($1,$2)', [legacyOwner.auth, legacy.id]);
      assert.deepEqual([legacyRead.state, legacyRead.invoice_id], ['already_taken', legacy.invoice]);
      const legacyRetry = await value('public.take_credit_subscription_cooling_off($1,$2,$3)',
        [legacyOwner.auth, legacy.id, legacy.invoice]);
      assert.deepEqual([legacyRetry.ok, legacyRetry.idempotent, legacyRetry.invoice_id], [true, true, legacy.invoice]);

      // C: old server signature remains executable after 0683 is installed.
      assert.equal((await one("SELECT to_regprocedure('public.cancel_credit_subscription_cooling_off(text,uuid)') IS NOT NULL AS present")).present, true);
      for (const signature of ['public.read_credit_subscription_cooling_off(text,uuid)',
        'public.take_credit_subscription_cooling_off(text,uuid,text)']) {
        assert.equal((await one('SELECT has_function_privilege($1,$2,\'EXECUTE\') AS allowed', ['service_role', signature])).allowed, true);
        for (const role of ['anon', 'authenticated']) {
          assert.equal((await one('SELECT has_function_privilege($1,$2,\'EXECUTE\') AS allowed', [role, signature])).allowed, false);
        }
        assert.equal((await one(`SELECT NOT EXISTS (
          SELECT 1 FROM pg_proc p, aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
          WHERE p.oid=to_regprocedure($1) AND a.grantee=0 AND a.privilege_type='EXECUTE'
        ) AS revoked`, [signature])).revoked, true);
      }

      // Yearly first cycle must use the invoice id, not the internal ysub cycle key.
      const annualOwner = await user();
      const priorMonthly = await subscription(annualOwner, 'starter-monthly');
      assert.equal((await value('public.cancel_credit_subscription_cooling_off($1,$2)',
        [annualOwner.auth, priorMonthly.id])).ok, true);
      const annual = await subscription(annualOwner, 'starter-yearly', { yearly: true });
      const annualCheck = await value('public.read_credit_subscription_cooling_off($1,$2)', [annualOwner.auth, annual.id]);
      assert.deepEqual([annualCheck.ok, annualCheck.state, annualCheck.invoice_id], [true, 'eligible', annual.invoice]);
      const annualCycle = (await one('SELECT subscription_cycle FROM public.credit_balances WHERE user_id=$1', [annualOwner.id])).subscription_cycle;
      assert.ok(annualCycle > 1, 'the balance sequence continues across subscriptions');
      assert.equal((await one("SELECT reason FROM public.ledger_entries WHERE user_id=$1 AND subscription_cycle=$2 AND reason LIKE 'grant:subscription:%'", [annualOwner.id, annualCycle])).reason,
        `grant:subscription:${annual.invoice}`);

      // A $0 trial is refused and cannot displace the first paid invoice.
      const trialOwner = await user();
      const trialStart = await value('public.start_credit_subscription($1,$2,$3,$4,$5,600)',
        [trialOwner.auth, 'starter-monthly', `cooling-${randomUUID()}`, 'cooling-off-test', 5]);
      const trialSub = subKey();
      await value('public.apply_credit_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [event(), 'customer.subscription.updated', trialStart.subscription_id, trialSub, `cus_${randomUUID().replaceAll('-', '')}`,
          'active', new Date(Date.now() + 365 * 86400000).toISOString(), false, new Date().toISOString()]);
      await value('public.grant_credit_subscription_invoice($1,$2,$3,0,$4,now())',
        [trialSub, invoice(), event(), new Date(Date.now() + 30 * 86400000).toISOString()]);
      const trialInvoice = invoice();
      await value('public.grant_credit_subscription_invoice($1,$2,$3,1900,$4,now())',
        [trialSub, trialInvoice, event(), new Date(Date.now() + 30 * 86400000).toISOString()]);
      const trial = { id: trialStart.subscription_id as string, stripeSub: trialSub, invoice: trialInvoice };
      const trialCheck = await value('public.read_credit_subscription_cooling_off($1,$2)', [trialOwner.auth, trial.id]);
      assert.equal(trialCheck.invoice_id, trial.invoice);

      // Duplicate events for one invoice with conflicting paid periods are ambiguous.
      const duplicateOwner = await user();
      const duplicate = await subscription(duplicateOwner, 'starter-monthly');
      await db.query(`INSERT INTO public.credit_subscription_events
        (subscription_id,stripe_event_id,type,status,detail,period_end,occurred_at)
        SELECT id,$2,'invoice.paid','granted',$3,current_period_end + interval '1 day',now()
        FROM public.credit_subscriptions WHERE id=$1`, [duplicate.id, event(), duplicate.invoice]);
      assert.equal((await value('public.read_credit_subscription_cooling_off($1,$2)',
        [duplicateOwner.auth, duplicate.id])).code, 'REFUND_NEEDS_REVIEW');
      const duplicateBefore = await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [duplicateOwner.id]);
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)',
        [duplicateOwner.auth, duplicate.id, duplicate.invoice])).code, 'REFUND_NEEDS_REVIEW');
      assert.deepEqual(await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [duplicateOwner.id]), duplicateBefore);

      // A later paid invoice cannot be mistaken for the original invoice that owns this refund window.
      const multiOwner = await user();
      const multi = await subscription(multiOwner, 'starter-monthly');
      const laterInvoice = invoice();
      await value('public.grant_credit_subscription_invoice($1,$2,$3,1900,$4,now())',
        [multi.stripeSub, laterInvoice, event(), new Date(Date.now() + 60 * 86400000).toISOString()]);
      assert.equal((await value('public.read_credit_subscription_cooling_off($1,$2)', [multiOwner.auth, multi.id])).code,
        'REFUND_NEEDS_REVIEW');
      const multiBefore = await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [multiOwner.id]);
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)', [multiOwner.auth, multi.id, multi.invoice])).code,
        'INVOICE_CHANGED');
      assert.deepEqual(await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [multiOwner.id]), multiBefore);
      assert.equal((await one('SELECT status FROM public.credit_subscriptions WHERE id=$1', [multi.id])).status, 'active');

      // C2/current-year-cycle protection: later yearly months carry opaque internal keys and require review.
      await value('public.grant_due_yearly_cycles($1,10)', [new Date(Date.now() + 35 * 86400000).toISOString()]);
      const cycleTwo = await value('public.read_credit_subscription_cooling_off($1,$2)', [annualOwner.auth, annual.id]);
      assert.equal(cycleTwo.code, 'REFUND_NEEDS_REVIEW');
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)',
        [annualOwner.auth, annual.id, annual.invoice])).code, 'REFUND_NEEDS_REVIEW');

      // A partial spend is preserved: neither the check nor the take consumes the remaining balance.
      const spentOwner = await user();
      const spent = await subscription(spentOwner, 'starter-monthly');
      await db.query(`INSERT INTO public.ledger_entries
        (user_id,delta,free_delta,subscription_delta,subscription_cycle,reason,job_id)
        SELECT $1,-1,0,-1,subscription_cycle,'debit:cooling-off-test',NULL
        FROM public.credit_balances WHERE user_id=$1`, [spentOwner.id]);
      await db.query(`UPDATE public.credit_balances SET balance=balance-1,subscription_balance=subscription_balance-1
        WHERE user_id=$1`, [spentOwner.id]);
      assert.equal((await value('public.read_credit_subscription_cooling_off($1,$2)', [spentOwner.auth, spent.id])).code,
        'CREDITS_SPENT');
      const spentBefore = await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [spentOwner.id]);
      assert.equal((await value('public.take_credit_subscription_cooling_off($1,$2,$3)',
        [spentOwner.auth, spent.id, spent.invoice])).code, 'CREDITS_SPENT');
      assert.deepEqual(await one('SELECT balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [spentOwner.id]), spentBefore);
    } finally {
      await db.query('ROLLBACK');
      await db.end();
    }

    // Use committed fixtures and independent connections for the lock races.
    const seed = new pg.Client({ connectionString: databaseUrl });
    await seed.connect();
    const raceUserAuth = randomUUID();
    const raceAuthIds = [raceUserAuth];
    const raceUserIds: string[] = [];
    const raceSubscriptionIds: string[] = [];
    try {
    await seed.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',
      [raceUserAuth, `${raceUserAuth}@cooling-race.invalid`]);
    const raceUserId = (await seed.query('SELECT public.provision_user($1,$2) AS id',
      [raceUserAuth, `${raceUserAuth}@cooling-race.invalid`])).rows[0].id as string;
    raceUserIds.push(raceUserId);
    const raceStart = (await seed.query('SELECT public.start_credit_subscription($1,$2,$3,$4,$5,600) AS value',
      [raceUserAuth, 'starter-monthly', `cooling-${randomUUID()}`, 'cooling-off-test', 5])).rows[0].value;
    raceSubscriptionIds.push(raceStart.subscription_id);
    const raceStripeSub = subKey();
    const racePeriodEnd = new Date(Date.now() + 30 * 86400000).toISOString();
    await seed.query('SELECT public.apply_credit_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [event(), 'customer.subscription.updated', raceStart.subscription_id, raceStripeSub,
        `cus_${randomUUID().replaceAll('-', '')}`, 'active', racePeriodEnd, false, new Date().toISOString()]);
    const raceInvoice = invoice();
    await seed.query('SELECT public.grant_credit_subscription_invoice($1,$2,$3,1900,$4,now())',
      [raceStripeSub, raceInvoice, event(), racePeriodEnd]);

    // A spend holds the balance lock first. The waiting take must observe the
    // reduced grant and leave the subscription active.
    const spendSession = new pg.Client({ connectionString: databaseUrl });
    const takeSession = new pg.Client({ connectionString: databaseUrl });
    await spendSession.connect(); await takeSession.connect();
    try {
      await spendSession.query('BEGIN');
      const spend = (await spendSession.query(`SELECT public.ledger_debit(
        $1,$2,1,'debit:generation','seedance-2.0-fast','{}'::jsonb) AS value`, [raceUserId, randomUUID()])).rows[0].value;
      assert.equal(spend.ok, true);
      const pendingTake = takeSession.query('SELECT public.take_credit_subscription_cooling_off($1,$2,$3) AS value',
        [raceUserAuth, raceStart.subscription_id, raceInvoice]);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await spendSession.query('COMMIT');
      const afterSpendTake = (await pendingTake).rows[0].value;
      assert.equal(afterSpendTake.code, 'CREDITS_SPENT');
      assert.equal((await seed.query('SELECT status FROM public.credit_subscriptions WHERE id=$1', [raceStart.subscription_id])).rows[0].status,
        'active');
    } finally {
      await spendSession.query('ROLLBACK');
      await spendSession.end(); await takeSession.end();
    }

    // Two takes for the same invoice serialize: one takes the grant, the other
    // sees the deterministic cooling-off event and returns idempotently.
    const twinAuth = randomUUID();
    raceAuthIds.push(twinAuth);
    await seed.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',
      [twinAuth, `${twinAuth}@cooling-race.invalid`]);
    const twinUserId = (await seed.query('SELECT public.provision_user($1,$2) AS id',
      [twinAuth, `${twinAuth}@cooling-race.invalid`])).rows[0].id as string;
    raceUserIds.push(twinUserId);
    const twinStart = (await seed.query('SELECT public.start_credit_subscription($1,$2,$3,$4,$5,600) AS value',
      [twinAuth, 'starter-monthly', `cooling-${randomUUID()}`, 'cooling-off-test', 5])).rows[0].value;
    raceSubscriptionIds.push(twinStart.subscription_id);
    const twinStripeSub = subKey();
    const twinPeriodEnd = new Date(Date.now() + 30 * 86400000).toISOString();
    await seed.query('SELECT public.apply_credit_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [event(), 'customer.subscription.updated', twinStart.subscription_id, twinStripeSub,
        `cus_${randomUUID().replaceAll('-', '')}`, 'active', twinPeriodEnd, false, new Date().toISOString()]);
    const twinInvoice = invoice();
    await seed.query('SELECT public.grant_credit_subscription_invoice($1,$2,$3,1900,$4,now())',
      [twinStripeSub, twinInvoice, event(), twinPeriodEnd]);
    const takeA = new pg.Client({ connectionString: databaseUrl });
    const takeB = new pg.Client({ connectionString: databaseUrl });
    await takeA.connect(); await takeB.connect();
    try {
      const [a, b] = await Promise.all([
        takeA.query('SELECT public.take_credit_subscription_cooling_off($1,$2,$3) AS value', [twinAuth, twinStart.subscription_id, twinInvoice]),
        takeB.query('SELECT public.take_credit_subscription_cooling_off($1,$2,$3) AS value', [twinAuth, twinStart.subscription_id, twinInvoice]),
      ]);
      assert.deepEqual([a.rows[0].value.idempotent, b.rows[0].value.idempotent].sort(), [false, true]);
      assert.equal((await seed.query('SELECT subscription_balance FROM public.credit_balances WHERE user_id=(SELECT id FROM public.users WHERE auth_id=$1)', [twinAuth])).rows[0].subscription_balance, 0);
    } finally {
      await takeA.end(); await takeB.end();
    }
    } finally {
      // Append-only triggers are disabled only on this explicitly disposable
      // database, inside the cleanup transaction, then restored before commit.
      try {
        await seed.query('BEGIN');
        await seed.query('ALTER TABLE public.credit_subscription_events DISABLE TRIGGER USER');
        await seed.query('ALTER TABLE public.ledger_entries DISABLE TRIGGER USER');
        await seed.query('DELETE FROM public.credit_subscription_events WHERE subscription_id=ANY($1::uuid[])', [raceSubscriptionIds]);
        await seed.query('DELETE FROM public.credit_subscriptions WHERE id=ANY($1::uuid[])', [raceSubscriptionIds]);
        await seed.query('DELETE FROM public.ledger_entries WHERE user_id=ANY($1::uuid[])', [raceUserIds]);
        await seed.query('DELETE FROM public.provider_spend_reservations WHERE user_id=ANY($1::uuid[])', [raceUserIds]);
        await seed.query('DELETE FROM public.jobs WHERE user_id=ANY($1::uuid[])', [raceUserIds]);
        await seed.query('DELETE FROM public.credit_balances WHERE user_id=ANY($1::uuid[])', [raceUserIds]);
        await seed.query('DELETE FROM public.users WHERE id=ANY($1::uuid[])', [raceUserIds]);
        await seed.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])', [raceAuthIds]);
        await seed.query('ALTER TABLE public.ledger_entries ENABLE TRIGGER USER');
        await seed.query('ALTER TABLE public.credit_subscription_events ENABLE TRIGGER USER');
        await seed.query('COMMIT');
      } catch (error) {
        await seed.query('ROLLBACK');
        throw error;
      } finally {
        await seed.end();
      }
    }
  });
