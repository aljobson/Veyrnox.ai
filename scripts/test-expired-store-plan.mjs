#!/usr/bin/env node
// 0793: a store plan that has run out does not block the next purchase, though its expiry notice was lost. A plan the store
// may still renew or collect for keeps its place.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const STARTER_WEEK = 460;
const PLUS_WEEK = 1430;
const DAY_MS = 86400000;
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replaceAll('-', '');
const NOW = Date.now();
const at = (days) => new Date(NOW + days * DAY_MS).toISOString();

async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    const customer = (await rpc('public.get_or_create_store_customer($1)', [auth])).rc_customer_id;
    // Sign-up credits are not under test: measure every balance from here.
    const start = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [id])).balance;
    return { id, auth, customer, start };
}
const FIRST = { occurred: -8, ends: -1 };
const SECOND = { occurred: -0.1, ends: 6.9 };
const JUST_ENDED = -0.12; // 2.9 hours ago: a renewal notice can still be on its way
const STILL_COLLECTED = -59; // the stores collect an overdue payment for up to 60 days
const PAST_ALL_RETRIES = -61;
/** `occurred` is when the store event happened and `ends` when its period ends, both in days from now. */
const generation = (u, otx, action, type, { occurred, ends, id = `evt_${hex()}`, plan = 'starter' }) => rpc(
    'public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [u.customer, 'ios', `ai.veyrnox.generation.${plan}.weekly`, otx, id, action, type, at(ends), at(occurred), null]);
const publish = (u, otx, action, type, { occurred, ends, id = `evt_${hex()}` }) => rpc(
    'public.apply_store_publish_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [u.customer, 'ios', 'ai.veyrnox.publish.weekly', otx, id, action, type, at(ends), at(occurred)]);
const row = (table, otx) => one(
    `SELECT id, user_id, status, ended_at, end_reason, current_period_end FROM public.${table} WHERE store_original_transaction_id=$1`, [otx]);
const generationRow = (otx) => row('credit_subscriptions', otx);
const publishRow = (otx) => row('social_publish_subscriptions', otx);
const publishTier = async (u) => (await rpc('public.read_social_publish_entitlement($1)', [u.auth])).tier;
const credits = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance - u.start;
const grants = async (u) => (await one("SELECT count(*)::int n FROM public.ledger_entries WHERE user_id=$1 AND reason LIKE 'grant:subscription:%'", [u.id])).n;
const reconcile = async (...users) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = ANY($1)`, [users.map((u) => u.id)]), [], fn);
    }
};
/** A paid credit week that is over, by default for a day. No expiry notice ever came, so the row still says it is live. */
async function lapsedGeneration(u, { status = 'active', ends = FIRST.ends } = {}) {
    const otx = `otx_${hex()}`;
    assert.equal((await generation(u, otx, 'activate', 'initial_purchase', { ...FIRST, ends: 0.01 })).granted, STARTER_WEEK);
    await q('UPDATE public.credit_subscriptions SET status=$2, current_period_end=$3 WHERE store_original_transaction_id=$1', [otx, status, at(ends)]);
    await q('UPDATE public.credit_balances SET subscription_expires_at=$2 WHERE user_id=$1', [u.id, at(ends)]);
    return otx;
}
async function lapsedPublish(u, { status = 'active', ends = FIRST.ends } = {}) {
    const otx = `otx_${hex()}`;
    assert.equal((await publish(u, otx, 'activate', 'initial_purchase', { ...FIRST, ends })).status, 'active');
    await q('UPDATE public.social_publish_subscriptions SET status=$2 WHERE store_original_transaction_id=$1', [otx, status]);
    return otx;
}
const startOnWebsite = (u) => rpc('public.start_social_publish_subscription($1,$2,$3,$4,$5,$6)', [u.auth, 'publish-weekly', hex(), 'consent-v1', 10, 3600]);
const endedAtItsPeriodEnd = (s, ends = FIRST.ends) => assert.deepEqual(
    [s.status, s.end_reason, s.ended_at?.toISOString()], ['ended', 'subscription_ended', at(ends)]);

const cases = {
    async 'a credit plan bought after the last one ran out is credited once'() {
        for (const gone of [{ status: 'active', ends: FIRST.ends }, { status: 'past_due', ends: PAST_ALL_RETRIES }]) {
            const u = await user(); const old = await lapsedGeneration(u, gone);
            const otx = `otx_${hex()}`; const id = `evt_${hex()}`;
            const bought = await generation(u, otx, 'activate', 'initial_purchase', { ...SECOND, id, plan: 'plus' });
            assert.deepEqual([bought.status, bought.flagged, bought.granted], ['active', false, PLUS_WEEK], gone.status);
            endedAtItsPeriodEnd(await generationRow(old), gone.ends);
            assert.equal((await generation(u, otx, 'activate', 'initial_purchase', { ...SECOND, id, plan: 'plus' })).idempotent, true);
            assert.deepEqual([await credits(u), await grants(u)], [PLUS_WEEK, 2], 'the old week does not roll over');
            await reconcile(u);
        }
    },
    async 'a Publish plan bought after the last one ran out unlocks Publish'() {
        for (const gone of [{ status: 'active', ends: FIRST.ends }, { status: 'past_due', ends: PAST_ALL_RETRIES }]) {
            const u = await user(); const old = await lapsedPublish(u, gone);
            assert.equal(await publishTier(u), 'free');
            const bought = await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
            assert.deepEqual([bought.status, bought.flagged, await publishTier(u)], ['active', false, 'publish'], gone.status);
            endedAtItsPeriodEnd(await publishRow(old), gone.ends);
        }
    },
    async 'a plan the store may still renew or collect for is not ended, and its next payment is credited'() {
        for (const waiting of [{ status: 'past_due', ends: FIRST.ends }, { status: 'past_due', ends: STILL_COLLECTED }, { status: 'active', ends: JUST_ENDED }]) {
            const u = await user(); const [otx, publishOtx, trial] = [await lapsedGeneration(u, waiting), await lapsedPublish(u, waiting), `otx_${hex()}`];
            assert.equal((await generation(u, trial, 'activate', 'initial_purchase_trial', { occurred: -0.05, ends: 2.9 })).flagged, true, waiting.status);
            assert.equal((await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', { occurred: -0.05, ends: 6.9 })).flagged, true);
            assert.equal((await startOnWebsite(u)).code, 'SUBSCRIPTION_ALREADY_ACTIVE');
            assert.deepEqual([(await generationRow(otx)).status, (await publishRow(publishOtx)).status], [waiting.status, waiting.status]);
            assert.equal((await generation(u, otx, 'activate', 'renewal', { occurred: -0.02, ends: 6.9 })).granted, STARTER_WEEK);
            assert.equal((await publish(u, publishOtx, 'activate', 'renewal', { occurred: -0.02, ends: 6.9 })).status, 'active');
            await generation(u, trial, 'expire', 'expiration', { occurred: -0.01, ends: -0.01 });
            assert.equal((await generation(u, otx, 'activate', 'renewal', { occurred: 0, ends: 13.9 })).granted, STARTER_WEEK);
            assert.deepEqual([await credits(u), await grants(u), await publishTier(u)], [STARTER_WEEK, 3, 'publish']);
            await reconcile(u);
        }
    },
    async 'a notice that pays for nothing ends no credit plan'() {
        const [u, holder] = [await user(), await user()]; const [past, held, second] = [`otx_${hex()}`, `otx_${hex()}`, `otx_${hex()}`];
        await generation(u, past, 'activate', 'initial_purchase', { occurred: -20, ends: 0.005 });
        await generation(u, past, 'expire', 'expiration', { occurred: -13, ends: -13 });
        await generation(holder, held, 'activate', 'initial_purchase', SECOND);
        const otx = await lapsedGeneration(u);
        await q("UPDATE public.credit_subscriptions SET current_period_end=$2 WHERE store_original_transaction_id=$1", [otx, at(1)]);
        assert.equal((await generation(u, second, 'activate', 'initial_purchase', SECOND)).flagged, true);
        await q("UPDATE public.credit_subscriptions SET current_period_end=$2 WHERE store_original_transaction_id=$1", [otx, at(FIRST.ends)]);
        await generation(u, past, 'activate', 'product_change', { occurred: -0.05, ends: 6.9 });
        await generation(u, past, 'activate', 'uncancellation', { occurred: -0.05, ends: 6.9 });
        assert.equal((await generation(u, held, 'activate', 'initial_purchase_trial', { occurred: -0.05, ends: 2.9 })).code, 'SUBSCRIPTION_OWNED_BY_OTHER');
        assert.equal((await generation(u, second, 'activate', 'renewal', { occurred: -0.05, ends: 6.9 })).stale, true);
        assert.equal((await generationRow(otx)).status, 'active');
    },
    async 'a purchase that arrives after its own week is over is recorded, not refused for ever'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`; const over = { occurred: -0.9, ends: -0.5 };
        await lapsedGeneration(a);
        assert.deepEqual((({ flagged, granted }) => [flagged, granted])(await generation(a, `otx_${hex()}`, 'activate', 'initial_purchase', over)), [true, 0]);
        // One that would have moved to another account stays with its holder, whose own balance refuses a week that is over.
        await generation(b, otx, 'activate', 'initial_purchase', { occurred: -7.1, ends: 0.01 });
        await c.query('SAVEPOINT late');
        await assert.rejects(generation(a, otx, 'activate', 'renewal', over), /INVALID_PERIOD_END/);
        await c.query('ROLLBACK TO SAVEPOINT late');
    },
    async 'a purchase leaves the run-out plan of another account alone'() {
        const [u, other] = [await user(), await user()];
        const [otx, publishOtx] = [await lapsedGeneration(other), await lapsedPublish(other)];
        await lapsedGeneration(u); await lapsedPublish(u);
        await generation(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
        await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
        assert.deepEqual([(await generationRow(otx)).status, (await publishRow(publishOtx)).status], ['active', 'active']);
    },
    async 'a free trial after the last plan ran out starts'() {
        const u = await user(); await lapsedGeneration(u);
        const trial = await generation(u, `otx_${hex()}`, 'activate', 'initial_purchase_trial', { occurred: -0.1, ends: 2.9 });
        assert.deepEqual([trial.status, trial.flagged, trial.granted], ['active', false, 0]);
        await reconcile(u);
    },
    async 'the expiry notice of the old plan changes nothing when it comes after the purchase'() {
        const u = await user(); const [oldCredits, oldPublish] = [await lapsedGeneration(u), await lapsedPublish(u)];
        const [otx, publishOtx] = [`otx_${hex()}`, `otx_${hex()}`];
        await generation(u, otx, 'activate', 'initial_purchase', SECOND);
        await publish(u, publishOtx, 'activate', 'initial_purchase', SECOND);
        const expiry = { occurred: FIRST.ends, ends: FIRST.ends };
        assert.equal((await generation(u, oldCredits, 'expire', 'expiration', expiry)).status, 'ended');
        assert.equal((await publish(u, oldPublish, 'expire', 'expiration', expiry)).status, 'ended');
        assert.deepEqual([(await generationRow(otx)).status, await credits(u), await publishTier(u)], ['active', STARTER_WEEK, 'publish']);
        endedAtItsPeriodEnd(await generationRow(oldCredits));
        endedAtItsPeriodEnd(await publishRow(oldPublish));
        await reconcile(u);
    },
    async 'a plan that is still running keeps its place, and the second payment is flagged for a refund'() {
        const u = await user(); const [otx, publishOtx] = [`otx_${hex()}`, `otx_${hex()}`];
        await generation(u, otx, 'activate', 'initial_purchase', SECOND);
        await publish(u, publishOtx, 'activate', 'initial_purchase', SECOND);
        const second = await generation(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
        assert.deepEqual([second.flagged, second.granted, await credits(u)], [true, 0, STARTER_WEEK]);
        assert.equal((await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND)).flagged, true);
        assert.deepEqual([(await generationRow(otx)).status, (await publishRow(publishOtx)).status], ['active', 'active']);
        await reconcile(u);
    },
    async 'a plan billed on the website is not ended, however old its period is'() {
        const u = await user();
        await q(`INSERT INTO public.credit_subscriptions (user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,stripe_subscription_id,current_period_end)
            VALUES ($1,'starter-monthly',$2,1900,2000,'v1','past_due',$3,$4)`, [u.id, hex(), `sub_${hex()}`, at(PAST_ALL_RETRIES)]);
        await q(`INSERT INTO public.social_publish_subscriptions (user_id,plan_id,idempotency_key,price_usd_cents,consent_version,status,stripe_subscription_id,current_period_end)
            VALUES ($1,'publish-weekly',$2,499,'v1','past_due',$3,$4)`, [u.id, hex(), `sub_${hex()}`, at(PAST_ALL_RETRIES)]);
        assert.equal((await generation(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND)).flagged, true);
        assert.equal((await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND)).flagged, true);
        for (const table of ['credit_subscriptions', 'social_publish_subscriptions']) {
            assert.equal((await one(`SELECT status FROM public.${table} WHERE user_id=$1 AND stripe_subscription_id IS NOT NULL`, [u.id])).status, 'past_due', table);
        }
    },
    async 'a renewal that comes after its own period ran out carries the same plan on'() {
        const u = await user(); const [otx, publishOtx] = [await lapsedGeneration(u), await lapsedPublish(u)];
        assert.equal((await generation(u, otx, 'activate', 'renewal', SECOND)).granted, STARTER_WEEK);
        assert.equal((await publish(u, publishOtx, 'activate', 'renewal', SECOND)).flagged, false);
        for (const s of [await generationRow(otx), await publishRow(publishOtx)]) {
            assert.deepEqual([s.status, s.ended_at, s.end_reason, s.current_period_end.toISOString()], ['active', null, null, at(SECOND.ends)]);
        }
        assert.deepEqual([await credits(u), await grants(u)], [STARTER_WEEK, 2]);
        await reconcile(u);
    },
    async 'an old plan the store renews after a new one started is flagged for a refund'() {
        const u = await user(); const [old, oldPublish] = [await lapsedGeneration(u), await lapsedPublish(u)];
        await generation(u, `otx_${hex()}`, 'activate', 'initial_purchase', { ...SECOND, plan: 'plus' });
        await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
        const late = { occurred: -0.05, ends: 6.95 };
        const renewal = await generation(u, old, 'activate', 'renewal', late);
        assert.deepEqual([renewal.flagged, renewal.granted, await credits(u)], [true, 0, PLUS_WEEK]);
        assert.equal((await publish(u, oldPublish, 'activate', 'renewal', late)).flagged, true);
        assert.equal(await publishTier(u), 'publish');
        await reconcile(u);
    },
    async 'a plan restored on an account whose own plan ran out moves there and is credited once'() {
        const [a, b] = [await user(), await user()]; const [otx, publishOtx] = [`otx_${hex()}`, `otx_${hex()}`];
        await generation(a, otx, 'activate', 'initial_purchase', { occurred: -7.1, ends: 0.01 });
        await publish(a, publishOtx, 'activate', 'initial_purchase', { occurred: -7.1, ends: 0.01 });
        const [old, oldPublish] = [await lapsedGeneration(b), await lapsedPublish(b)];
        const renewal = await generation(b, otx, 'activate', 'renewal', SECOND);
        assert.deepEqual([renewal.moved, renewal.flagged, renewal.granted], [true, false, STARTER_WEEK]);
        const moved = await publish(b, publishOtx, 'activate', 'renewal', SECOND);
        assert.deepEqual([moved.moved, moved.flagged, await publishTier(b)], [true, false, 'publish']);
        assert.deepEqual([(await generationRow(otx)).user_id, await credits(a), await credits(b)], [b.id, 0, STARTER_WEEK]);
        endedAtItsPeriodEnd(await generationRow(old));
        endedAtItsPeriodEnd(await publishRow(oldPublish));
        await reconcile(a, b);
    },
    async 'a renewal that stays with its holder is not blocked by the holder\'s other lapsed plan'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', { occurred: -9, ends: 0.005 });
        await generation(a, otx, 'expire', 'expiration', { occurred: -8.5, ends: -8.5 });
        const other = await lapsedGeneration(a);
        await generation(b, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
        const renewal = await generation(b, otx, 'activate', 'renewal', SECOND);
        assert.deepEqual([renewal.moved, renewal.flagged, renewal.granted, renewal.user_id], [false, false, STARTER_WEEK, a.id]);
        endedAtItsPeriodEnd(await generationRow(other));
        await reconcile(a, b);
    },
    async 'a complimentary Publish plan ends with its period, with no wait'() {
        const u = await user();
        const comp = await rpc('public.grant_social_publish_comp($1,$2,$3,$4,$5)', [u.auth, 'publish-weekly', hex(), 7, 'A complimentary plan for this fixture.']);
        assert.equal((await startOnWebsite(u)).code, 'SUBSCRIPTION_ALREADY_ACTIVE', 'a running one still blocks');
        await q("UPDATE public.social_publish_subscriptions SET current_period_end = now() - interval '1 minute' WHERE id=$1", [comp.subscription_id]);
        assert.equal((await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND)).flagged, false);
        assert.equal((await one('SELECT status FROM public.social_publish_subscriptions WHERE id=$1', [comp.subscription_id])).status, 'ended');
    },
    async 'the website sells a Publish plan again once a store plan ran out'() {
        const u = await user(); const old = await lapsedPublish(u);
        assert.equal((await startOnWebsite(u)).ok, true);
        endedAtItsPeriodEnd(await publishRow(old));
        await publish(u, `otx_${hex()}`, 'activate', 'initial_purchase', SECOND);
        assert.equal((await startOnWebsite(u)).code, 'SUBSCRIPTION_ALREADY_ACTIVE', 'a running store plan still blocks');
    },
    async 'a browser role can run none of the functions'() {
        for (const fn of ['public.store_plan_ran_out(text,text,timestamptz)', 'public.end_lapsed_social_publish_comps(uuid)',
            'public.apply_store_generation_event(text,text,text,text,text,text,text,timestamptz,timestamptz,timestamptz)']) {
            for (const role of ['anon', 'authenticated']) {
                assert.equal(await rpc("has_function_privilege($1,$2,'EXECUTE')", [role, fn]), false, `${role} ${fn}`);
            }
            assert.equal(await rpc("has_function_privilege('service_role',$1,'EXECUTE')", [fn]), true, fn);
        }
    },
};

let failed = 0;
try {
    for (const [name, run] of Object.entries(cases)) {
        await c.query('BEGIN');
        try {
            await run();
            console.log(`ok   ${name}`);
        } catch (err) {
            failed += 1;
            console.error(`FAIL ${name}\n     ${String(err.message).split('\n').slice(0, 12).join('\n     ')}`);
        } finally {
            await c.query('ROLLBACK');
        }
    }
} finally {
    await c.end();
}
console.log(`expired store plans: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
