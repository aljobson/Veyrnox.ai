#!/usr/bin/env node
// 0749 (ADR-0411): 15% on every Pack, subscription payment and renewal for 12 months. Runs against the full migration replay
// (ledger-tests.yml). Every fixture is rolled back.
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replace(/-/g, '');
const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();

const sweep = () => rpc('public.referral_earnings_sweep()');
const oldSweep = () => rpc('public.referral_sweep()');
const problems = async () => (await q('SELECT problem FROM public.reconcile_referrals()')).map((p) => p.problem);
const earnings = (friend) => q('SELECT * FROM public.referral_earnings WHERE referee_user_id = $1 ORDER BY credits, id', [friend.id]);
const oldRewards = (friend) => q('SELECT * FROM public.referral_rewards WHERE referee_user_id = $1', [friend.id]);
const makeDue = (friend) => q(`UPDATE public.referral_earnings SET eligible_at = now() - interval '1 minute' WHERE referee_user_id = $1`, [friend.id]);
const balance = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id = $1', [u.id])).balance;
const summary = (u) => rpc('public.referral_summary($1)', [u.auth]);
const freeze = (u, at) => q('UPDATE public.users SET frozen_at = $2 WHERE id = $1', [u.id, at]); // fixture only, rolled back

/** A current account: confirmed email, no sign-up grant (0659). */
async function account(confirmed = true) {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, $3)', [auth, `${auth}@example.invalid`, confirmed ? new Date() : null]);
    return { auth, id: (await one('SELECT id FROM public.users WHERE auth_id = $1', [auth])).id };
}
async function friendOf(referrer) {
    const f = await account();
    const { code } = await rpc('public.referral_code_for($1)', [referrer.auth]);
    assert.equal((await rpc('public.attach_referral($1, $2)', [f.auth, code])).ok, true);
    return f;
}
async function buyPack(u, credits) {
    const packId = `rf-${hex().slice(0, 8)}`, variant = String(randomInt(1e9, 2e9)), price = credits * 10;
    await q(`INSERT INTO public.credit_packs (id, sales_channel, credits, price_usd_cents, variant_id, active) VALUES ($1, 'web', $2, $3, $4, true)`, [packId, credits, price, variant]);
    const pending = await rpc(`public.create_pending_top_up($1, $2, $3, '2026-09-13', 10, 600)`, [u.auth, packId, `test-${hex()}`]);
    assert.equal(pending.ok, true, JSON.stringify(pending));
    const order = String(randomInt(1e9, 2e9));
    assert.equal((await rpc(`public.credit_top_up($1, $2, $3, 'USD', $4)`, [pending.top_up_id, order, price, variant])).ok, true);
    return { order, price, topUpId: pending.top_up_id };
}
const refundPack = (pack, cents) => rpc('public.apply_top_up_refund($1, $2, $3)', [pack.order, cents, pack.price]);

let periodDay = 30;
const payInvoice = async (sub, cents = 1900) => {
    const invoice = `in_${hex()}`;
    const g = await rpc('public.grant_credit_subscription_invoice($1, $2, $3, $4, $5, now())', [sub, invoice, `evt_${hex()}`, cents, inDays(periodDay += 10)]);
    assert.equal(g.ok, true, JSON.stringify(g));
    return invoice;
};
async function subscribe(u, plan) {
    const s = await rpc('public.start_credit_subscription($1, $2, $3, $4, 5, 600)', [u.auth, plan, `k-${hex()}`, 'subscription-test-1']);
    assert.equal(s.ok, true, JSON.stringify(s));
    const sub = `sub_${hex()}`;
    await rpc('public.apply_credit_subscription_event($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [`evt_${hex()}`, 'customer.subscription.updated', s.subscription_id, sub, `cus_${hex()}`, 'active', inDays(365), false, new Date().toISOString()]);
    return { sub, id: s.subscription_id, invoice: await payInvoice(sub) };
}
const reverseInvoice = async (s, reason, invoice = s.invoice) => {
    const r = await rpc('public.reverse_credit_subscription_invoice($1, $2, $3, $4, $5, now())', [s.sub, invoice, `evt_${hex()}`, reason, 'ref_1']);
    assert.equal(r.ok, true, JSON.stringify(r));
};
/** App Store events for one customer, each a minute after the one before unless `at` says when it happened. */
async function storeCustomer(u) {
    const rc = randomUUID(), transaction = hex();
    await q('INSERT INTO public.store_customers(user_id, rc_customer_id) VALUES ($1, $2)', [u.id, rc]);
    let minute = -120;
    return async (type, action, at = (minute += 1)) => {
        const r = await rpc('public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9)', [rc, 'ios', 'ai.veyrnox.generation.starter.monthly', transaction, `store_${hex()}`,
            action, type, inDays(periodDay += 10), new Date(Date.now() + at * 6e4).toISOString()]);
        assert.equal(r.ok, true, JSON.stringify(r));
        return r;
    };
}

try {
    const migration = await readFile(new URL('../packages/db/schema/supabase/0749_referral_program_v2.sql', import.meta.url), 'utf8');
    await c.query('BEGIN'); await c.query(migration); await c.query(migration); await c.query('ROLLBACK'); // safe to apply twice

    await c.query('BEGIN');

    // ── Off (as shipped): nothing is earned under v2, and the first-Pack programme still runs. ──
    assert.equal((await q('SELECT 1 FROM public.referral_program_periods')).length, 0, 'ships off');
    const early = await account(), earlyFriend = await friendOf(early);
    await buyPack(earlyFriend, 1000);
    await subscribe(earlyFriend, 'starter-monthly');
    assert.deepEqual([(await sweep()).qualified, (await oldSweep()).qualified], [0, 1]);
    assert.equal((await summary(early)).program, null);
    assert.equal((await summary(early)).pending_credits, 100);
    // The referrer has no sign-up grant, as every account since 0659. A confirmed email is enough to be paid.
    await q(`UPDATE public.referral_rewards SET eligible_at = now() - interval '1 minute' WHERE referee_user_id = $1`, [earlyFriend.id]);
    await oldSweep();
    assert.equal((await oldRewards(earlyFriend))[0].status, 'released');
    assert.equal(await balance(early), 100);

    // ── On, but only for payments from then on. A payment belongs to one programme. ──
    assert.equal((await rpc('public.set_referral_program(true)')).ok, true);
    await rpc('public.set_referral_program(true)');
    assert.equal((await q('SELECT 1 FROM public.referral_program_periods')).length, 1, 'switching on twice changes nothing');
    await q(`UPDATE public.referral_program_periods SET started_at = now() + interval '1 second'`);
    assert.equal((await sweep()).qualified, 0, 'payments made before the switch are not picked up');
    await c.query('SAVEPOINT live');
    await q('UPDATE public.referral_program_periods SET started_at = now()');
    assert.deepEqual((await summary(early)).program, { percent: 15, months: 12 });

    // ── Every Pack earns 15%, not only the first, and the old programme leaves them alone. ──
    const a = await account(), af = await friendOf(a);
    await buyPack(af, 1050); await buyPack(af, 2620); await buyPack(af, 6);
    await sweep();
    let rows = await earnings(af);
    assert.deepEqual(rows.map((r) => [r.credits, r.status]), [[157, 'pending'], [393, 'pending']], '15% rounded down; too small a Pack earns nothing');
    assert.equal(Math.round((new Date(rows[0].eligible_at) - new Date(rows[0].created_at)) / 864e5), 14);
    await oldSweep();
    assert.deepEqual(await oldRewards(af), []);
    assert.equal((await sweep()).qualified, 0, 'a second run finds nothing new');
    assert.equal((await sweep()).released, 0, 'nothing is paid before 14 days');
    assert.deepEqual([(await summary(a)).pending_credits, (await summary(a)).earned_credits], [550, 0]);
    await makeDue(af);
    assert.equal((await sweep()).released >= 2, true);
    assert.equal(await balance(a), 550);
    const grants = await q(`SELECT delta, free_delta, subscription_delta, reason FROM public.ledger_entries WHERE user_id = $1 AND reason LIKE 'grant:referral#refearn-%' ORDER BY delta`, [a.id]);
    assert.deepEqual(grants.map((g) => [g.delta, g.free_delta, g.subscription_delta]), [[157, 0, 0], [393, 0, 0]], 'Pack Credits, one entry each');
    await sweep();
    assert.equal(await balance(a), 550, 'a replay pays nothing more');
    assert.deepEqual([(await summary(a)).referred, (await summary(a)).pending_credits, (await summary(a)).earned_credits], [1, 0, 550]);
    assert.deepEqual(await problems(), []);

    // ── A subscription payment and its renewal each earn; two events for one invoice earn once. ──
    const b = await account(), bf = await friendOf(b);
    const monthly = await subscribe(bf, 'starter-monthly');
    await rpc('public.grant_credit_subscription_invoice($1, $2, $3, 1900, $4, now())', [monthly.sub, monthly.invoice, `evt_${hex()}`, inDays(60)]);
    const renewal = await payInvoice(monthly.sub);
    await sweep();
    assert.deepEqual((await earnings(bf)).map((r) => r.credits), [300, 300]);

    // ── Refunding one payment cancels that reward only. ──
    await reverseInvoice(monthly, 'refunded', renewal);
    await makeDue(bf); await sweep();
    assert.deepEqual((await earnings(bf)).map((r) => [r.status, r.cancel_reason]).sort(), [['cancelled', 'refunded'], ['released', null]]);
    assert.equal(await balance(b), 300);

    // ── A yearly plan earns month by month. A refund takes back every month it paid for. ──
    const y = await account(), yf = await friendOf(y);
    const yearly = await subscribe(yf, 'starter-yearly');
    await sweep();
    assert.deepEqual((await earnings(yf)).map((r) => r.credits), [300], 'month 1, not the whole year');
    await q(`UPDATE public.credit_subscriptions SET cycle_anchor = cycle_anchor - interval '1 month' WHERE id = $1`, [yearly.id]);
    await q(`UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id = $1`, [yf.id]);
    await rpc('public.grant_due_yearly_cycles()');
    await sweep(); await makeDue(yf); await sweep();
    assert.equal(await balance(y), 600);
    await reverseInvoice(yearly, 'refunded');
    assert.equal((await sweep()).clawed_back, 600);
    assert.equal(await balance(y), 0);
    assert.equal((await sweep()).clawed_back, 0, 'taken back once');
    assert.equal((await summary(y)).earned_credits, 0);
    assert.deepEqual(await problems(), []);

    // ── A plan cancelled in the 14-day cooling-off period earns nothing, even if Stripe's refund notice never arrives. ──
    const k = await account(), kf = await friendOf(k), cooled = await subscribe(kf, 'starter-monthly');
    await sweep();
    const cancelled = await rpc('public.take_credit_subscription_cooling_off($1, $2, $3)', [kf.auth, cooled.id, cooled.invoice]);
    assert.equal(cancelled.ok, true, JSON.stringify(cancelled));
    await makeDue(kf); await sweep();
    assert.deepEqual((await earnings(kf)).map((r) => [r.status, r.cancel_reason]), [['cancelled', 'refunded']]);
    assert.equal(await balance(k), 0);

    // ── A part refund of an invoice: a waiting reward is cancelled, a paid one is kept. ──
    const p = await account(), pf = await friendOf(p), part = await subscribe(pf, 'starter-monthly');
    await sweep(); await makeDue(pf); await sweep();
    const partSecond = await payInvoice(part.sub);
    await reverseInvoice(part, 'partially_refunded'); await reverseInvoice(part, 'partially_refunded', partSecond);
    await sweep(); await q(`UPDATE public.referral_earnings SET eligible_at = now() WHERE referee_user_id = $1 AND status = 'pending'`, [pf.id]);
    assert.equal((await sweep()).clawed_back, 0);
    assert.deepEqual((await earnings(pf)).map((r) => r.status).sort(), ['cancelled', 'released']);

    // ── A subscription dispute takes the reward back, also from a referrer who has spent it: recorded, never below zero. ──
    const d = await account(), df = await friendOf(d), disputed = await subscribe(df, 'starter-monthly');
    await sweep(); await makeDue(df); await sweep();
    assert.equal((await rpc(`public.ledger_debit($1, $2, 250, 'debit:generation', 'seedance-2.0-fast', '{}'::jsonb)`, [d.id, randomUUID()])).ok, true);
    await reverseInvoice(disputed, 'disputed');
    let s = await sweep();
    assert.deepEqual([s.clawed_back, s.shortfall], [50, 250]);
    assert.equal(await balance(d), 0);

    // ── Pack refunds after payment: the same share comes back, the rest with a later refund. A disputed Pack takes it all. ──
    const g = await account(), gf = await friendOf(g), pack = await buyPack(gf, 1000);
    await sweep(); await makeDue(gf); await sweep();
    await refundPack(pack, pack.price / 2);
    assert.equal((await sweep()).clawed_back, 75);
    await refundPack(pack, pack.price);
    assert.equal((await sweep()).clawed_back, 75);
    assert.equal(await balance(g), 0);
    // The card was charged tax on top of the Pack's price: half of the charge is still half of the reward.
    const taxed = await account(), tf = await friendOf(taxed), withTax = await buyPack(tf, 1000);
    await sweep(); await makeDue(tf); await sweep();
    assert.equal((await rpc('public.apply_top_up_refund($1, $2, $3)', [withTax.order, withTax.price * 0.6, withTax.price * 1.2])).ok, true);
    assert.equal((await sweep()).clawed_back, 75);
    const h = await account(), hf = await friendOf(h), chargeback = await buyPack(hf, 1000);
    await sweep(); await makeDue(hf); await sweep();
    assert.equal((await rpc(`public.apply_dispute_event($1, 'created', $2)`, [chargeback.order, `dsp_${randomInt(1e6, 9e6)}`])).ok, true);
    assert.equal((await sweep()).clawed_back, 150);
    assert.deepEqual(await problems(), []);

    // ── App Store: purchase and renewal earn, a trial does not, turning renewal off costs nothing, a refund hits the latest payment. ──
    const i = await account(), iff = await friendOf(i), store = await storeCustomer(iff);
    await store('initial_purchase_trial', 'activate');
    assert.equal((await sweep()).qualified, 0);
    await store('renewal', 'activate'); await store('renewal', 'activate');
    await store('cancellation', 'cancel_at_period_end');
    await sweep();
    assert.deepEqual((await earnings(iff)).map((r) => r.credits), [300, 300]);
    await makeDue(iff); await sweep();
    assert.equal(await balance(i), 600);
    await store('cancellation', 'refund');
    // The store follows a refund with an expiry; that must not hide it.
    await store('expiration', 'expire');
    assert.equal((await sweep()).clawed_back, 300, 'one payment, not both');
    await store('cancellation', 'refund');
    assert.equal((await sweep()).clawed_back, 300, 'a second refund is for the payment before');
    assert.equal(await balance(i), 0);
    // Turning renewal off after the plan ended is no refund; a refund that arrives after a later expiry is one.
    const j = await account(), jf = await friendOf(j), late = await storeCustomer(jf);
    await late('initial_purchase', 'activate', -60);
    await sweep(); await makeDue(jf); await sweep();
    await late('expiration', 'expire', -40);
    await late('cancellation', 'cancel_at_period_end', -39);
    assert.equal((await sweep()).clawed_back, 0, 'the money stayed paid');
    await late('cancellation', 'refund', -50);
    assert.equal((await sweep()).clawed_back, 300);
    assert.deepEqual(await problems(), []);

    // ── The window: 12 months from the day the friend joined. ──
    const w = await account(), inside = await friendOf(w), outside = await friendOf(w);
    await q(`UPDATE public.referrals SET created_at = now() - interval '11 months' WHERE referee_user_id = $1`, [inside.id]);
    await q(`UPDATE public.referrals SET created_at = now() - interval '12 months' WHERE referee_user_id = $1`, [outside.id]);
    await buyPack(inside, 1000); await buyPack(outside, 1000);
    await sweep(); await oldSweep();
    assert.equal((await earnings(inside)).length, 1);
    assert.deepEqual([await earnings(outside), await oldRewards(outside)], [[], []]);

    // ── A frozen friend, a frozen referrer and an unconfirmed referrer wait. ──
    const z = await account(), zf = await friendOf(z);
    await buyPack(zf, 1000); await sweep(); await makeDue(zf);
    await freeze(zf, new Date()); await sweep(); assert.equal((await earnings(zf))[0].status, 'pending');
    await freeze(zf, null); await freeze(z, new Date()); await sweep(); assert.equal((await earnings(zf))[0].status, 'pending');
    await freeze(z, null); await sweep(); assert.equal((await earnings(zf))[0].status, 'released');
    const unconfirmed = await account(false), uf = await friendOf(unconfirmed);
    await buyPack(uf, 1000); await sweep(); await makeDue(uf); await sweep();
    assert.equal((await earnings(uf))[0].status, 'pending');

    // ── Monthly limits: 20 friends (a friend who pays again is still one friend) and 13,400 Credits, shared with the old programme. ──
    const boss = await account(), crowd = [];
    for (let n = 0; n < 21; n += 1) { const f = await friendOf(boss); await buyPack(f, 100); crowd.push(f); }
    await sweep(); for (const f of crowd) await makeDue(f);
    await sweep();
    const paidFriends = (await Promise.all(crowd.map(async (f) => [f, (await earnings(f))[0].status]))).filter(([, st]) => st === 'released').map(([f]) => f);
    assert.equal(paidFriends.length, 20);
    await buyPack(paidFriends[0], 100); await sweep(); await makeDue(paidFriends[0]); await sweep();
    assert.deepEqual((await earnings(paidFriends[0])).map((r) => r.status), ['released', 'released']);
    const whale = await account(), w1 = await friendOf(whale), w2 = await friendOf(whale);
    await buyPack(w1, 60000); await buyPack(w2, 60000); await sweep(); await makeDue(w1); await makeDue(w2); await sweep();
    assert.deepEqual([await balance(whale), (await summary(whale)).pending_credits], [9000, 9000], 'the second waits for next month');
    assert.deepEqual(await problems(), []);
    await q(`UPDATE public.referral_earnings SET released_at = date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '1 day' WHERE referrer_user_id = $1 AND status = 'released'`, [whale.id]);
    await sweep();
    assert.equal(await balance(whale), 18000, 'and is paid when the month turns');

    // ── Switched off: what was earned while on is still paid, new payments go back to the old programme. ──
    const o = await account(), of = await friendOf(o);
    await buyPack(of, 1000); await sweep();
    await q(`UPDATE public.referral_program_periods SET started_at = now() - interval '1 hour', ended_at = now()`);
    const after = await friendOf(o);
    await c.query('SAVEPOINT closed');
    await q(`UPDATE public.referral_program_periods SET ended_at = now() + interval '1 second'`); // the friend above paid inside the period
    assert.deepEqual(await problems(), []);
    await makeDue(of); await sweep();
    assert.equal(await balance(o), 150);
    await c.query('ROLLBACK TO SAVEPOINT closed');
    await buyPack(after, 1000); await sweep(); await oldSweep();
    assert.deepEqual([(await earnings(after)).length, (await oldRewards(after)).length], [0, 1]);
    assert.equal((await rpc('public.set_referral_program(false)')).enabled, false);
    assert.equal((await summary(o)).program, null);

    // ── Reconcile sees drift. ──
    await c.query('ROLLBACK TO SAVEPOINT live');
    await q('UPDATE public.referral_program_periods SET started_at = now()');
    const x = await account(), xf = await friendOf(x);
    await buyPack(xf, 1000); await sweep();
    await c.query('SAVEPOINT drift');
    await q('UPDATE public.referral_earnings SET credits = credits + 1 WHERE referee_user_id = $1', [xf.id]);
    assert.deepEqual(await problems(), ['earning_not_its_share_of_the_payment']);
    await c.query('ROLLBACK TO SAVEPOINT drift');
    await rpc(`public.ledger_grant($1, 5, 'grant:referral', $2)`, [x.id, `refearn-${randomUUID()}`]);
    assert.deepEqual(await problems(), ['ledger_entry_without_released_earning']);
    await c.query('ROLLBACK TO SAVEPOINT drift');

    // ── One referral sweep at a time, whichever programme it is for. ──
    const other = new pg.Client({ connectionString: url });
    await other.connect();
    try {
        await other.query(`SET lock_timeout = '300ms'`);
        for (const fn of ['referral_sweep', 'referral_earnings_sweep']) await assert.rejects(other.query(`SELECT public.${fn}()`), /lock timeout/, fn);
    } finally { await other.end(); }

    // ── Access: tables closed to everyone, functions to browsers, helpers to all but the owner. ──
    for (const table of ['referral_earnings', 'referral_program_periods']) {
        assert.deepEqual(await one('SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = $1::regclass', [`public.${table}`]), { relrowsecurity: true, relforcerowsecurity: true });
        for (const role of ['anon', 'authenticated', 'service_role']) {
            assert.equal((await one(`SELECT has_table_privilege($1, $2, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') AS ok`, [role, `public.${table}`])).ok, false, `${role} ${table}`);
        }
    }
    const access = async (sig) => one(`SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon, has_function_privilege('authenticated', $1, 'EXECUTE') AS auth, has_function_privilege('service_role', $1, 'EXECUTE') AS svc`, [`public.${sig}`]);
    for (const sig of ['set_referral_program(boolean)', 'referral_earnings_sweep(integer)', 'referral_sweep(integer)', 'reconcile_referrals()', 'referral_summary(text)', 'admin_referrals_summary(text,integer,integer)']) {
        assert.deepEqual(await access(sig), { anon: false, auth: false, svc: true }, sig);
    }
    for (const sig of ['referral_referrer_ready(uuid)', 'referral_month_has_room(uuid,uuid,integer)', 'referral_payment_reversal(uuid,uuid)']) {
        assert.deepEqual(await access(sig), { anon: false, auth: false, svc: false }, sig);
    }
    await c.query('ROLLBACK');
    console.log('referral programme v2: ok');
} finally {
    await c.end();
}
