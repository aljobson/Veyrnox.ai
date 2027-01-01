#!/usr/bin/env node
// 0772: a store subscription restored on a second account. Refunds and expiry settle on the account that holds the
// plan; a paid period moves the plan to the account in use and is credited there once.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const PLAN_CREDITS = 2000;
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replaceAll('-', '');
const at = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    const customer = (await rpc('public.get_or_create_store_customer($1)', [auth])).rc_customer_id;
    // Sign-up credits are not under test: measure every balance from here.
    const start = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [id])).balance;
    return { id, customer, start };
}
// `day` orders the events; they all lie in the past so none is refused as a future event.
const generation = (u, otx, action, type, day, { id = `evt_${hex()}`, period = 'monthly', plan = 'starter' } = {}) => rpc(
    'public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [u.customer, 'ios', `ai.veyrnox.generation.${plan}.${period}`, otx, id, action, type, at(30), at(day - 20), null]);
const plan = (table, otx) => one(`SELECT user_id, status FROM public.${table} WHERE store_original_transaction_id=$1`, [otx]);
const credits = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance - u.start;
const grants = async (u) => (await one("SELECT count(*)::int n FROM public.ledger_entries WHERE user_id=$1 AND reason LIKE 'grant:subscription:%'", [u.id])).n;
const reconcile = async (...users) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = ANY($1)`, [users.map((u) => u.id)]), [], fn);
    }
};

const cases = {
    async 'a refund naming the second account takes the credits back from the account that got them'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        assert.equal((await generation(a, otx, 'activate', 'initial_purchase', 1)).granted, PLAN_CREDITS);
        const id = `evt_${hex()}`;
        const refund = await generation(b, otx, 'refund', 'cancellation', 2, { id });
        assert.deepEqual([refund.ok, refund.status], [true, 'ended']);
        assert.deepEqual([await credits(a), await credits(b)], [0, 0]);
        assert.equal((await plan('credit_subscriptions', otx)).user_id, a.id);
        assert.equal((await generation(b, otx, 'refund', 'cancellation', 2, { id })).idempotent, true);
        assert.deepEqual([await credits(a), await credits(b)], [0, 0], 'a replay changes nothing');
        await reconcile(a, b);
    },
    async 'a paid renewal moves the plan and credits the second account once'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        const id = `evt_${hex()}`;
        const renewal = await generation(b, otx, 'activate', 'renewal', 2, { id });
        assert.deepEqual([renewal.ok, renewal.granted, renewal.moved], [true, PLAN_CREDITS, true]);
        assert.deepEqual(await plan('credit_subscriptions', otx), { user_id: b.id, status: 'active' });
        assert.equal((await generation(b, otx, 'activate', 'renewal', 2, { id })).idempotent, true);
        assert.deepEqual([await grants(a), await grants(b)], [1, 1], 'one grant per payment');
        assert.deepEqual([await credits(a), await credits(b)], [0, PLAN_CREDITS], 'no rollover: the old period ends on the account it leaves');
        await generation(b, otx, 'refund', 'cancellation', 3);
        assert.deepEqual([await credits(a), await credits(b)], [0, 0], 'the refunded payment was the second account\'s');
        await reconcile(a, b);
    },
    async 'a lapsed plan bought again under the second account credits that account'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(a, otx, 'expire', 'expiration', 2);
        const again = await generation(b, otx, 'activate', 'renewal', 3);
        assert.deepEqual([again.granted, again.moved], [PLAN_CREDITS, true]);
        assert.deepEqual([await grants(a), await grants(b)], [1, 1]);
        await reconcile(a, b);
    },
    async 'expiry, a billing issue and renewal switched off or on settle on the holder and move nothing'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        for (const [action, type, day, status] of [['cancel_at_period_end', 'cancellation', 2, 'active'], ['activate', 'uncancellation', 3, 'active'],
            ['past_due', 'billing_issue', 4, 'past_due'], ['expire', 'expiration', 5, 'ended']]) {
            assert.equal((await generation(b, otx, action, type, day)).ok, true, type);
            assert.deepEqual(await plan('credit_subscriptions', otx), { user_id: a.id, status }, type);
        }
        assert.deepEqual([await grants(a), await grants(b)], [1, 0]);
        await reconcile(a, b);
    },
    async 'a renewal stays with the holder while the second account has its own live plan'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`; const own = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(b, own, 'activate', 'initial_purchase', 1);
        const renewal = await generation(b, otx, 'activate', 'renewal', 2);
        assert.deepEqual([renewal.granted, renewal.moved, renewal.flagged], [PLAN_CREDITS, false, false]);
        assert.deepEqual(await plan('credit_subscriptions', otx), { user_id: a.id, status: 'active' });
        assert.deepEqual([await grants(a), await grants(b)], [2, 1]);
        await reconcile(a, b);
    },
    async 'an ended plan renewed for an account with its own live plan reopens for its holder'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`; const own = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(a, otx, 'expire', 'expiration', 2);
        await generation(b, own, 'activate', 'initial_purchase', 2);
        const renewal = await generation(b, otx, 'activate', 'renewal', 3);
        assert.deepEqual([renewal.granted, renewal.moved, renewal.flagged], [PLAN_CREDITS, false, false]);
        assert.deepEqual(await plan('credit_subscriptions', otx), { user_id: a.id, status: 'active' });
        assert.deepEqual([await grants(a), await grants(b)], [2, 1]);
        await reconcile(a, b);
        await q('UPDATE public.users SET deleted_at=now() WHERE id=$1', [a.id]);
        const orphan = await generation(b, otx, 'activate', 'renewal', 4);
        assert.deepEqual([orphan.ok, orphan.flagged, orphan.granted], [true, true, 0], 'the holder is erased: flagged for a refund');
        assert.equal((await plan('credit_subscriptions', own)).status, 'active');
        assert.deepEqual([await grants(a), await grants(b)], [2, 1]);
        await reconcile(a, b);
    },
    async 'an ended plan renewed beside another live plan is flagged for a refund, not an error'() {
        const a = await user(); const [otx, own] = [`otx_${hex()}`, `otx_${hex()}`];
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(a, otx, 'expire', 'expiration', 2);
        await generation(a, own, 'activate', 'initial_purchase', 3);
        const renewal = await generation(a, otx, 'activate', 'renewal', 4);
        assert.deepEqual([renewal.ok, renewal.flagged, renewal.granted], [true, true, 0]);
        assert.equal((await plan('credit_subscriptions', own)).status, 'active');
        await reconcile(a);
    },
    async 'a plan change settles on the holder and moves nothing'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        const change = await generation(b, otx, 'activate', 'product_change', 2, { plan: 'plus' });
        assert.deepEqual([change.ok, change.moved, change.granted], [true, false, 0]);
        assert.deepEqual(await plan('credit_subscriptions', otx), { user_id: a.id, status: 'active' });
    },
    async 'an upgrade paid on the second account leaves one period of credits, as on one account'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(b, otx, 'activate', 'product_change', 2, { plan: 'plus' });
        const upgrade = await generation(b, otx, 'activate', 'renewal', 2.01, { plan: 'plus' });
        assert.equal(upgrade.moved, true);
        assert.ok(upgrade.granted > PLAN_CREDITS);
        assert.deepEqual([await credits(a), await credits(b)], [0, upgrade.granted]);
        await reconcile(a, b);
    },
    async 'a move leaves the credits of another plan the first account bought since'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(a, otx, 'expire', 'expiration', 2);
        await generation(a, `otx_${hex()}`, 'activate', 'initial_purchase', 3);
        assert.equal((await generation(b, otx, 'activate', 'renewal', 4)).moved, true);
        assert.deepEqual([await credits(a), await credits(b)], [PLAN_CREDITS, PLAN_CREDITS]);
        await reconcile(a, b);
    },
    async 'a late event cannot move the plan back'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await generation(b, otx, 'activate', 'renewal', 5);
        assert.equal((await generation(a, otx, 'activate', 'renewal', 3)).stale, true);
        assert.equal((await plan('credit_subscriptions', otx)).user_id, b.id);
        assert.deepEqual([await grants(a), await grants(b)], [1, 1]);
    },
    async 'a trial is still refused on a second account'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase_trial', 1);
        assert.deepEqual(await generation(b, otx, 'activate', 'initial_purchase_trial', 2), { ok: false, code: 'SUBSCRIPTION_OWNED_BY_OTHER' });
        assert.equal((await plan('credit_subscriptions', otx)).user_id, a.id);
        assert.deepEqual([await credits(b), await grants(b)], [0, 0]);
    },
    async 'an erased account takes no renewal, and an erased holder does not block the second account'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1);
        await q('UPDATE public.users SET deleted_at=now() WHERE id=$1', [b.id]);
        assert.deepEqual([(await generation(b, otx, 'activate', 'renewal', 2)).moved, await grants(a), await grants(b)], [false, 2, 0]);
        const d = await user();
        await q('UPDATE public.users SET deleted_at=now() WHERE id=$1', [a.id]);
        assert.equal((await generation(b, otx, 'activate', 'renewal', 3)).code, 'CUSTOMER_NOT_FOUND', 'both erased');
        assert.deepEqual([(await generation(d, otx, 'activate', 'renewal', 4)).moved, await grants(d)], [true, 1]);
        await reconcile(a, b, d);
    },
    async 'a yearly plan releases its months to the account it moved to'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1, { period: 'annual' });
        assert.equal((await generation(b, otx, 'activate', 'renewal', 2, { period: 'annual' })).moved, true);
        await rpc('public.grant_due_yearly_cycles($1,$2)', [at(20), 1000]);
        assert.deepEqual([await grants(a), await grants(b)], [1, 2]);
    },
    async 'a yearly plan that moves in a later month ends that month on the account it leaves'() {
        const [a, b] = [await user(), await user()]; const otx = `otx_${hex()}`;
        await generation(a, otx, 'activate', 'initial_purchase', 1, { period: 'annual' });
        await rpc('public.grant_due_yearly_cycles($1,$2)', [at(20), 1000]);
        assert.deepEqual([await grants(a), await credits(a)], [2, PLAN_CREDITS], 'month two is running');
        assert.equal((await generation(b, otx, 'activate', 'renewal', 2, { period: 'annual' })).moved, true);
        assert.deepEqual([await credits(a), await credits(b)], [0, PLAN_CREDITS]);
        await reconcile(a, b);
    },
    async 'Publish plans follow the same rules'() {
        const product = (await one("SELECT store_product_id p FROM public.social_publish_store_products WHERE channel='ios' ORDER BY 1 LIMIT 1")).p;
        const publish = (u, otx, action, type, day) => rpc('public.apply_store_publish_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [u.customer, 'ios', product, otx, `evt_${hex()}`, action, type, at(30), at(day - 20)]);
        const holds = (otx) => plan('social_publish_subscriptions', otx);
        const [a, b, d] = [await user(), await user(), await user()]; const [otx, own] = [`otx_${hex()}`, `otx_${hex()}`];
        await publish(a, otx, 'activate', 'initial_purchase', 1);
        assert.equal((await publish(b, otx, 'cancel_at_period_end', 'cancellation', 2)).ok, true);
        assert.deepEqual(await holds(otx), { user_id: a.id, status: 'active' });
        assert.equal((await publish(b, otx, 'activate', 'renewal', 3)).moved, true);
        assert.deepEqual(await holds(otx), { user_id: b.id, status: 'active' });
        await publish(d, own, 'activate', 'initial_purchase', 3);
        assert.equal((await publish(d, otx, 'activate', 'renewal', 4)).moved, false);
        assert.deepEqual(await holds(otx), { user_id: b.id, status: 'active' });
        assert.equal((await publish(a, otx, 'refund', 'cancellation', 5)).status, 'ended');
        assert.deepEqual(await holds(otx), { user_id: b.id, status: 'ended' });
        assert.equal((await publish(d, otx, 'activate', 'renewal', 6)).moved, false);
        assert.deepEqual(await holds(otx), { user_id: b.id, status: 'active' }, 'reopens for its holder');
        await publish(b, otx, 'expire', 'expiration', 7);
        await publish(b, `otx_${hex()}`, 'activate', 'initial_purchase', 8);
        assert.equal((await publish(b, otx, 'activate', 'renewal', 9)).flagged, true);
    },
    async 'Publish plans: a trial taken on the second account opens there (0796)'() {
        const product = (await one("SELECT store_product_id p FROM public.social_publish_store_products WHERE channel='ios' ORDER BY 1 LIMIT 1")).p;
        const publish = (u, otx, action, type, day, id = `evt_${hex()}`) => rpc('public.apply_store_publish_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [u.customer, 'ios', product, otx, id, action, type, at(30), at(day - 20)]);
        const [a, b] = [await user(), await user()]; const [otx, id] = [`otx_${hex()}`, `evt_${hex()}`];
        await publish(a, otx, 'activate', 'initial_purchase', 1);
        await publish(a, otx, 'expire', 'expiration', 2);
        assert.equal((await publish(b, otx, 'activate', 'initial_purchase_trial', 3, id)).moved, true);
        assert.deepEqual(await plan('social_publish_subscriptions', otx), { user_id: b.id, status: 'active' });
        assert.equal((await publish(b, otx, 'activate', 'initial_purchase_trial', 3, id)).idempotent, true);
        assert.equal((await one('SELECT private.paying_member($1) AS r', [b.id])).r, false, 'the first account\'s payment does not count for the trial');
        await publish(b, otx, 'activate', 'renewal', 4);
        assert.equal((await one('SELECT private.paying_member($1) AS r', [b.id])).r, true);
    },
    async 'Publish plans: a plan change moves nothing, a lapsed free grant does not block a move, erased accounts take no plan'() {
        const product = (await one("SELECT store_product_id p FROM public.social_publish_store_products WHERE channel='ios' ORDER BY 1 LIMIT 1")).p;
        const publish = (u, otx, action, type, day) => rpc('public.apply_store_publish_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [u.customer, 'ios', product, otx, `evt_${hex()}`, action, type, at(30), at(day - 20)]);
        const erase = (u) => q('UPDATE public.users SET deleted_at=now() WHERE id=$1', [u.id]);
        const [a, b, d] = [await user(), await user(), await user()]; const otx = `otx_${hex()}`;
        await publish(a, otx, 'activate', 'initial_purchase', 1);
        assert.equal((await publish(b, otx, 'activate', 'product_change', 2)).moved, false);
        const auth = (await one('SELECT auth_id a FROM public.users WHERE id=$1', [b.id])).a;
        const comp = await rpc('public.grant_social_publish_comp($1,$2,$3,$4,$5)', [auth, 'publish-weekly', `comp-${hex()}`, 7, 'Fixture for the moved plan test']);
        assert.equal(comp.ok, true);
        await q("UPDATE public.social_publish_subscriptions SET current_period_end = now() - interval '1 minute' WHERE id=$1", [comp.subscription_id]);
        assert.equal((await publish(b, otx, 'activate', 'renewal', 3)).moved, true);
        await erase(d);
        assert.equal((await publish(d, otx, 'activate', 'renewal', 4)).moved, false);
        assert.deepEqual(await plan('social_publish_subscriptions', otx), { user_id: b.id, status: 'active' });
        await erase(b);
        assert.equal((await publish(d, otx, 'activate', 'renewal', 5)).code, 'CUSTOMER_NOT_FOUND', 'both erased');
        const own = `otx_${hex()}`;
        await publish(a, own, 'activate', 'initial_purchase', 5);
        const orphan = await publish(a, otx, 'activate', 'renewal', 6);
        assert.deepEqual([orphan.ok, orphan.flagged], [true, true], 'the holder is erased: flagged for a refund');
        assert.equal((await plan('social_publish_subscriptions', own)).status, 'active');
    },
    async 'only the server can call either function'() {
        for (const fn of ['apply_store_generation_event(text,text,text,text,text,text,text,timestamptz,timestamptz,timestamptz)',
            'apply_store_publish_event(text,text,text,text,text,text,text,timestamptz,timestamptz)']) {
            for (const [role, allowed] of [['anon', false], ['authenticated', false], ['service_role', true]]) {
                assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') a", [role, `public.${fn}`])).a, allowed, `${role} ${fn}`);
            }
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
console.log(`moved store subscriptions: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
