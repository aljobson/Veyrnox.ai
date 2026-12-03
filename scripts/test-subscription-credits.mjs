#!/usr/bin/env node
// 0183/0184 (ADR-0064, IMPLEMENTATION-PLAN C2/C3): the Subscription Credit
// bucket. Runs against the full migration replay (ledger-tests.yml), after
// the Cinema scripts, so a published title exists to unlock. Every fixture is
// rolled back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const key = () => `in_${randomUUID().replace(/-/g, '')}`;
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();

async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())', [auth, `${auth}@example.invalid`]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id = $1', [auth])).id;
    // Bucket-ordering compatibility case: model a preserved pre-hard-paywall
    // account explicitly; current signups remain zero-credit.
    await q(`INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason,job_id)
        VALUES($1,50,50,'grant:signup',NULL)`, [id]);
    await q('UPDATE public.credit_balances SET balance=50,free_balance=50,updated_at=now() WHERE user_id=$1', [id]);
    return { auth, id };
}
const buckets = async (u) => {
    const b = await one('SELECT balance, free_balance, subscription_balance FROM public.credit_balances WHERE user_id = $1', [u.id]);
    return [b.balance, b.free_balance, b.subscription_balance];
};
const parts = async (entryWhere, args) => {
    const r = await one(`SELECT delta, free_delta, subscription_delta FROM public.ledger_entries WHERE ${entryWhere} ORDER BY created_at DESC, id DESC LIMIT 1`, args);
    return [r.delta, r.free_delta, r.subscription_delta];
};
const debit = (u, credits) => rpc(`public.ledger_debit($1, $2, $3, 'debit:generation', 'seedance-2.0-fast', '{}'::jsonb)`, [u.id, randomUUID(), credits]);
const refund = (u, job, credits) => rpc(`public.ledger_refund($1, $2, $3, 'refund:provider_failed')`, [job, u.id, credits]);
const grant = (u, credits, end, k = key()) => rpc('public.subscription_grant($1, $2, $3, $4)', [u.id, credits, end, k]);
const pack = (u, credits) => rpc(`public.ledger_grant($1, $2, 'grant:test')`, [u.id, credits]);
const endCycle = (u) => q(`UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id = $1`, [u.id]);
const reconciles = async (u) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = $1`, [u.id]), [], fn);
    }
};
const refused = async (sql, args, code) => {
    await c.query('SAVEPOINT r');
    try { await c.query(sql, args); assert.fail(`expected ${code}`); }
    catch (err) { assert.equal(err.code, code, err.message); }
    finally { await c.query('ROLLBACK TO SAVEPOINT r'); }
};

try {
    // Both migrations are safe to apply twice.
    for (const f of ['0183_subscription_credit_bucket.sql', '0184_subscription_credit_cycle.sql']) {
        const sql = await readFile(new URL(`../packages/db/schema/supabase/${f}`, import.meta.url), 'utf8');
        await c.query('BEGIN'); await c.query(sql); await c.query(sql); await c.query('ROLLBACK');
    }

    await c.query('BEGIN');

    // ── With no subscription, nothing changes: Free first, then Pack. ──
    const a = await user(); // explicit preserved legacy Free Credit fixture
    await pack(a, 20);
    assert.deepEqual(await buckets(a), [70, 50, 0]);
    const d0 = await debit(a, 4);
    assert.equal(d0.balance_after, 66);
    assert.deepEqual(await parts('job_id = $1', [d0.job_id]), [-4, -4, 0]);

    // ── subscription_grant: validates, grants once per key. ──
    for (const [args, code] of [
        [[a.id, 0, inDays(30), key()], 'INVALID_CREDITS'],
        [[a.id, 100001, inDays(30), key()], 'INVALID_CREDITS'],
        [[a.id, 100, inDays(-1), key()], 'INVALID_PERIOD_END'],
        [[a.id, 100, inDays(500), key()], 'INVALID_PERIOD_END'],
        [[a.id, 100, null, key()], 'INVALID_PERIOD_END'],
        [[a.id, 100, inDays(30), 'bad key!'], 'INVALID_GRANT_KEY'],
        [[a.id, 100, inDays(30), null], 'INVALID_GRANT_KEY'],
        [[randomUUID(), 100, inDays(30), key()], 'USER_NOT_FOUND'],
    ]) {
        const r = await rpc('public.subscription_grant($1, $2, $3, $4)', args);
        assert.deepEqual([r.ok, r.code], [false, code]);
    }
    assert.deepEqual(await buckets(a), [66, 46, 0]);

    const k1 = key();
    const g1 = await grant(a, 100, inDays(30), k1);
    assert.deepEqual([g1.ok, g1.idempotent, g1.expired, g1.balance_after], [true, false, 0, 166]);
    assert.deepEqual(await buckets(a), [166, 46, 100]);
    assert.deepEqual(await parts('id = $1', [g1.entry_id]), [100, 0, 100]);

    const replay = await grant(a, 100, inDays(30), k1);
    assert.deepEqual([replay.ok, replay.idempotent, replay.entry_id], [true, true, g1.entry_id]);
    assert.deepEqual(await buckets(a), [166, 46, 100]);

    // The same invoice can never credit a second account, and the refusal
    // leaves that account's previous cycle alone.
    const thief = await user();
    await grant(thief, 40, inDays(30));
    const stolen = await grant(thief, 100, inDays(30), k1);
    assert.deepEqual([stolen.ok, stolen.code], [false, 'GRANT_KEY_REUSED']);
    assert.deepEqual(await buckets(thief), [90, 50, 40]);
    await reconciles(thief);

    // ── Spend order: Subscription, then Free, then Pack. ──
    const d1 = await debit(a, 145); // 100 subscription, 45 of the 46 free
    assert.equal(d1.balance_after, 21);
    assert.deepEqual(await parts('job_id = $1 AND delta < 0', [d1.job_id]), [-145, -45, -100]);
    assert.deepEqual(await buckets(a), [21, 1, 0]);

    // ── A Credit Refund returns each part to its own bucket. ──
    const r1 = await refund(a, d1.job_id, 145);
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.deepEqual(await parts('id = $1', [r1.entry_id]), [145, 45, 100]);
    assert.deepEqual(await buckets(a), [166, 46, 100]);
    const r1again = await refund(a, d1.job_id, 145);
    assert.deepEqual([r1again.idempotent, r1again.entry_id], [true, r1.entry_id]);
    assert.deepEqual(await buckets(a), [166, 46, 100]);

    // A partial refund returns Subscription Credits first.
    const d2 = await debit(a, 150); // 100 subscription, 46 free, 4 pack
    assert.deepEqual(await parts('job_id = $1 AND delta < 0', [d2.job_id]), [-150, -46, -100]);
    const r2 = await refund(a, d2.job_id, 103);
    assert.deepEqual(await parts('id = $1', [r2.entry_id]), [103, 3, 100]);
    assert.deepEqual(await buckets(a), [119, 3, 100]);
    await reconciles(a);

    // ── A Pack clawback takes Pack Credits only. ──
    const buyer = await user();
    // web-270 was retired by 0365; a fixture pack with the same shape keeps the numbers below.
    await q(`INSERT INTO public.credit_packs (id, sales_channel, credits, price_usd_cents, active)
             VALUES ('test-270', 'web', 270, 1900, true) ON CONFLICT (id) DO UPDATE SET active = true`);
    const start = await rpc(`public.create_pending_top_up($1, 'test-270', $2, 'supply-consent-v1', 10, 600)`, [buyer.auth, `test-${randomUUID()}`]);
    assert.equal(start.ok, true, JSON.stringify(start));
    const order = `pi_3Q${randomUUID().replace(/-/g, '')}`;
    const credited = await rpc(`public.credit_top_up($1, $2, $3, 'USD', NULL)`, [start.top_up_id, order, start.price_usd_cents]);
    assert.equal(credited.ok, true, JSON.stringify(credited));
    await grant(buyer, 500, inDays(30));
    assert.deepEqual(await buckets(buyer), [820, 50, 500]);
    await debit(buyer, 640); // 500 subscription, 50 free, 90 pack: 180 pack left
    assert.deepEqual(await buckets(buyer), [180, 0, 0]);
    await grant(buyer, 500, inDays(60));
    assert.deepEqual(await buckets(buyer), [680, 0, 500]);
    const claw = await rpc('public.apply_top_up_refund($1, $2, $3, $4)', [order, start.price_usd_cents, start.price_usd_cents, start.top_up_id]);
    assert.deepEqual([claw.ok, claw.taken, claw.shortfall], [true, 180, 90]);
    assert.deepEqual(await buckets(buyer), [500, 0, 500]);
    await reconciles(buyer);

    // ── Credits past their cycle end cannot be spent; the sweep removes them. ──
    const b = await user();
    await pack(b, 5);
    await grant(b, 50, inDays(30));
    const spent = await debit(b, 20); // 20 subscription
    assert.deepEqual(await buckets(b), [85, 50, 30]);
    await endCycle(b);
    assert.equal(await rpc('public.read_user_balance($1)', [b.auth]), 55);
    const read = await rpc('public.read_user_credits($1)', [b.auth]);
    assert.deepEqual([read.balance, read.free_credits, read.subscription_credits, read.subscription_expires_at], [55, 50, 0, null]);
    const tooMuch = await debit(b, 56);
    assert.deepEqual([tooMuch.ok, tooMuch.code, tooMuch.balance], [false, 'INSUFFICIENT_BALANCE', 55]);
    const within = await debit(b, 52); // 50 free, 2 pack, no subscription
    assert.equal(within.balance_after, 3);
    assert.deepEqual(await parts('job_id = $1', [within.job_id]), [-52, -50, 0]);
    assert.deepEqual(await buckets(b), [33, 0, 30]);

    const swept = await rpc('public.expire_subscription_credits()');
    assert.ok(swept.expired_users >= 1 && swept.expired_credits >= 30, JSON.stringify(swept));
    assert.deepEqual(await buckets(b), [3, 0, 0]);
    assert.deepEqual(await parts(`user_id = $1 AND reason = 'expire:subscription'`, [b.id]), [-30, 0, -30]);
    await reconciles(b);

    // A refund that lands after the cycle is returned and expired in the same
    // call: it never becomes spendable, and never becomes permanent credit.
    const late = await refund(b, spent.job_id, 20);
    assert.deepEqual(await parts('id = $1', [late.entry_id]), [20, 0, 20]);
    assert.equal(late.balance_after, 3);
    assert.deepEqual(await buckets(b), [3, 0, 0]);
    // Every row in a transaction shares one created_at, so pick it by amount.
    assert.deepEqual(await parts(`user_id = $1 AND reason = 'expire:subscription' AND delta = -20`, [b.id]), [-20, 0, -20]);
    assert.equal(await rpc('public.read_user_balance($1)', [b.auth]), 3);
    assert.equal((await debit(b, 4)).code, 'INSUFFICIENT_BALANCE');
    await reconciles(b);
    const idle = await one(`SELECT count(*)::int AS n FROM public.ledger_entries WHERE user_id = $1 AND reason = 'expire:subscription'`, [b.id]);
    await rpc('public.expire_subscription_credits()');
    assert.equal((await one(`SELECT count(*)::int AS n FROM public.ledger_entries WHERE user_id = $1 AND reason = 'expire:subscription'`, [b.id])).n, idle.n);
    await reconciles(b);

    // A sweep "as of" an earlier time leaves a live cycle alone.
    const live = await user();
    await grant(live, 70, inDays(10));
    await rpc('public.expire_subscription_credits()');
    assert.deepEqual(await buckets(live), [120, 50, 70]);
    await rpc('public.expire_subscription_credits($1, 10)', [inDays(11)]);
    assert.deepEqual(await buckets(live), [50, 50, 0]);

    // ── No rollover: a renewal expires what the last cycle left. ──
    const s = await user();
    await grant(s, 100, inDays(30));
    await debit(s, 30);
    const renewed = await grant(s, 100, inDays(60));
    assert.deepEqual([renewed.ok, renewed.expired, renewed.balance_after], [true, 70, 150]);
    assert.deepEqual(await buckets(s), [150, 50, 100]);
    assert.equal(new Date((await rpc('public.read_user_credits($1)', [s.auth])).subscription_expires_at).getTime() > Date.now() + 50 * 86400000, true);
    await reconciles(s);

    // A job the old cycle paid for, refunded after the renewal: its
    // Subscription part does not roll into the new cycle.
    const carry = await user();
    await pack(carry, 10);
    await grant(carry, 100, inDays(30));
    const oldJob = await debit(carry, 105); // 100 subscription, 5 free
    const mixedJob = await debit(carry, 3); // 3 free
    await grant(carry, 100, inDays(60));
    assert.deepEqual(await buckets(carry), [152, 42, 100]);
    const afterRenewal = await refund(carry, oldJob.job_id, 105);
    assert.deepEqual(await parts('id = $1', [afterRenewal.entry_id]), [105, 5, 100]);
    assert.deepEqual(await buckets(carry), [157, 47, 100]); // the Free part is back, the old cycle's 100 is not
    assert.equal(afterRenewal.balance_after, 157);
    await refund(carry, mixedJob.job_id, 3);
    assert.deepEqual(await buckets(carry), [160, 50, 100]);
    // A job this cycle paid for is refunded in full.
    const newJob = await debit(carry, 40);
    await refund(carry, newJob.job_id, 40);
    assert.deepEqual(await buckets(carry), [160, 50, 100]);
    await reconciles(carry);

    // A late retry of a granted invoice is still a no-op, even past its end;
    // an older invoice delivered out of order never replaces a newer cycle.
    const o = await user();
    const kOld = key();
    await grant(o, 100, inDays(30), kOld);
    await grant(o, 100, inDays(60));
    await endCycle(o);
    const lateReplay = await grant(o, 100, inDays(-5), kOld);
    // The cycle has ended and is unswept: the reply reports what can be spent.
    assert.deepEqual([lateReplay.ok, lateReplay.idempotent, lateReplay.balance_after], [true, true, 50]);
    const p = await user();
    await grant(p, 100, inDays(60));
    const older = await grant(p, 100, inDays(30));
    assert.deepEqual([older.ok, older.code], [false, 'PERIOD_NOT_NEWER']);
    const same = await grant(p, 100, (await one('SELECT subscription_expires_at AS e FROM public.credit_balances WHERE user_id = $1', [p.id])).e);
    assert.equal(same.code, 'PERIOD_NOT_NEWER');
    assert.deepEqual(await buckets(p), [150, 50, 100]);

    // The largest grant, spent, expired and renewed: no integer overflow.
    const big = await user();
    await pack(big, 100000);
    const bigGrant = await grant(big, 100000, inDays(30));
    assert.equal(bigGrant.ok, true, JSON.stringify(bigGrant));
    const bigDebit = await debit(big, 150000);
    assert.equal(bigDebit.ok, true, JSON.stringify(bigDebit));
    assert.deepEqual(await parts('job_id = $1', [bigDebit.job_id]), [-150000, -50, -100000]);
    await refund(big, bigDebit.job_id, 150000);
    assert.deepEqual(await buckets(big), [200050, 50, 100000]);
    assert.equal((await grant(big, 100000, inDays(60))).expired, 100000);
    await endCycle(big);
    await rpc('public.expire_subscription_credits()');
    assert.deepEqual(await buckets(big), [100050, 50, 0]);
    await reconciles(big);

    // Free Credit expiry leaves Subscription Credits alone.
    const f = await user();
    await grant(f, 30, inDays(200));
    await rpc('public.expire_free_credits($1, 5000)', [inDays(91)]);
    assert.deepEqual(await buckets(f), [30, 0, 30]);
    await reconciles(f);

    // A Frozen account is granted what it paid for, and still cannot spend.
    const z = await user();
    await q('UPDATE public.users SET frozen_at = now() WHERE id = $1', [z.id]);
    assert.equal((await grant(z, 20, inDays(30))).ok, true);
    assert.equal((await debit(z, 1)).code, 'ACCOUNT_FROZEN');

    // An account that never subscribed reads as zero.
    const never = await rpc('public.read_user_credits($1)', [thief.auth === a.auth ? a.auth : (await user()).auth]);
    assert.deepEqual([never.balance, never.subscription_credits, never.subscription_expires_at], [50, 0, null]);

    // ── Cinema unlocks spend and return the same way. ──
    const title = await one(`SELECT id FROM public.cinema_content ORDER BY created_at LIMIT 1`);
    assert.ok(title, 'the Cinema scripts left a title to unlock');
    const viewer = await user();
    await grant(viewer, 4, inDays(30));
    const unlocked = await rpc(`public.ledger_unlock($1, $2, 6, 'test-consent')`, [viewer.id, title.id]);
    assert.equal(unlocked.ok, true, JSON.stringify(unlocked));
    assert.deepEqual(await parts('id = $1', [unlocked.entry_id]), [-6, -2, -4]);
    assert.deepEqual(await buckets(viewer), [48, 48, 0]);
    // A second viewer's unlock is paid by a cycle that is then replaced.
    const viewer2 = await user();
    await grant(viewer2, 4, inDays(30));
    assert.equal((await rpc(`public.ledger_unlock($1, $2, 6, 'test-consent')`, [viewer2.id, title.id])).ok, true);
    await grant(viewer2, 4, inDays(60));
    assert.deepEqual(await buckets(viewer2), [52, 48, 4]);
    const reversed = await rpc(`public.reverse_cinema_unlocks($1, 'test operator', 'subscription bucket test')`, [title.id]);
    assert.equal(reversed.ok, true, JSON.stringify(reversed));
    assert.deepEqual(await buckets(viewer), [54, 50, 4]);
    assert.deepEqual(await buckets(viewer2), [54, 50, 4]); // Free back; the old cycle's 4 returned and expired
    await reconciles(viewer);
    await reconciles(viewer2);

    // ── ledger_grant cannot mint or expire Subscription Credits. ──
    await refused(`SELECT public.ledger_grant($1, 5, 'grant:subscription:in_forged')`, [a.id], '23514');
    await refused(`INSERT INTO public.ledger_entries (user_id, delta, free_delta, subscription_delta, reason) VALUES ($1, -5, 0, 0, 'expire:subscription')`, [a.id], '23514');
    // The tracked parts can never exceed the row.
    await refused(`INSERT INTO public.ledger_entries (user_id, delta, free_delta, subscription_delta, reason) VALUES ($1, 5, 3, 3, 'refund:forged')`, [a.id], '23514');
    await refused(`INSERT INTO public.ledger_entries (user_id, delta, free_delta, subscription_delta, reason) VALUES ($1, 5, 0, -1, 'refund:forged')`, [a.id], '23514');
    // Nor can the buckets exceed the balance, or Subscription Credits lack an end.
    await refused('UPDATE public.credit_balances SET subscription_balance = balance + 1 WHERE user_id = $1', [a.id], '23514');
    await refused('UPDATE public.credit_balances SET subscription_expires_at = NULL WHERE user_id = $1', [a.id], '23514');

    // ── The reconciler sees drift. ──
    await c.query('SAVEPOINT drift');
    await q('UPDATE public.credit_balances SET subscription_balance = subscription_balance - 1 WHERE user_id = $1', [a.id]);
    assert.equal((await q('SELECT * FROM public.reconcile_subscription_credits() WHERE user_id = $1', [a.id])).length, 1);
    await c.query('ROLLBACK TO SAVEPOINT drift');
    await c.query('SAVEPOINT stale');
    await q(`UPDATE public.credit_balances SET subscription_expires_at = now() - interval '3 days' WHERE user_id = $1`, [a.id]);
    assert.equal((await q('SELECT * FROM public.reconcile_subscription_credits() WHERE user_id = $1', [a.id])).length, 1, 'a dead sweep is drift');
    await c.query('ROLLBACK TO SAVEPOINT stale');

    // ── Only the Worker's role may call the new functions. ──
    for (const fn of ['public.subscription_grant(uuid, integer, timestamptz, text)',
        'public.expire_subscription_credits(timestamptz, integer)', 'public.reconcile_subscription_credits()']) {
        const p = await one(`SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
            has_function_privilege('authenticated', $1, 'EXECUTE') AS authed,
            has_function_privilege('service_role', $1, 'EXECUTE') AS service`, [fn]);
        assert.deepEqual([p.anon, p.authed, p.service], [false, false, true], fn);
    }

    await c.query('ROLLBACK');
    console.log('subscription credits: ok');
} catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    console.error(err);
    process.exitCode = 1;
} finally {
    await c.end();
}
