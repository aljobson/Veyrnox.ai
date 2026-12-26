// The admin home figures and the customer list (0755, ADR-0414), on a throwaway local Postgres. Everything is rolled back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || new URL(url).searchParams.has('host')) {
    throw new Error('isolated local DATABASE_URL required');
}
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, params = []) => (await c.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const call = async (name, args) => (await one(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) AS value`, args)).value;
const overview = (who, days = 30) => call('admin_platform_overview', [who.auth, days]);
const customers = (who, filter = 'all', before = null, limit = 25) => call('admin_customers_list', [who.auth, filter, before && JSON.stringify(before), limit]);

/** Every page of the list: the database may already hold more accounts than one page. */
async function everyone(who, filter = 'all', limit = 100) {
    const rows = [];
    for (let page = await customers(who, filter, null, limit); ; page = await customers(who, filter, page.next, limit)) {
        rows.push(...page.customers);
        if (!page.next) return rows;
    }
}

async function person(role, { daysAgo = 0, confirmed = true } = {}) {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)', [auth, `${auth}@example.invalid`, confirmed ? new Date() : null]);
    const user = await one("UPDATE public.users SET is_admin=$2, created_at=now()-make_interval(days=>$3) WHERE auth_id=$1 RETURNING id,email", [auth, Boolean(role), daysAgo]);
    if (role) await q('INSERT INTO public.admin_roles(user_id,role) VALUES($1,$2)', [user.id, role]);
    return { ...user, auth };
}
async function job(user, state, daysAgo, model = 'overview-video') {
    return (await one(`INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,state,provider,inputs,created_at)
        VALUES($1,$2,$3,5,$4::public.job_state,'fal','{}',now()-make_interval(days=>$5)) RETURNING id`, [user.id, randomUUID(), model, state, daysAgo])).id;
}
async function rejects(run, code, message) {
    await q('SAVEPOINT refused');
    try { await assert.rejects(run, (e) => e.code === code && (!message || e.message === message), `expected ${code} ${message ?? ''}`); }
    finally { await q('ROLLBACK TO SAVEPOINT refused'); }
}
const delta = (after, before) => Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - before[k]]));

try {
    await q('BEGIN');
    const migration = (await readFile(new URL('../packages/db/schema/supabase/0755_admin_platform_overview.sql', import.meta.url), 'utf8'))
        .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
    await q(migration);
    const body = () => one("SELECT pg_get_functiondef('public.ops_metrics_24h(text)'::regprocedure) AS def");
    const patched = await body();
    await q(migration);
    assert.deepEqual(await body(), patched, 'running 0755 twice changes nothing');
    await q(`INSERT INTO public.model_catalog(id,name,provider,provider_endpoint,modality,credits_5s,provider_cost_per_unit,active) VALUES
        ('overview-video','Overview video','fal','test/video','image-to-video',5,0.01,false),('overview-image','Overview image','fal','test/image','text-to-image',5,0.01,false)`);

    const owner = await person('owner', { daysAgo: 400 });
    const before = await overview(owner);
    const metricsBefore = await call('ops_metrics_24h', [owner.auth]);
    assert.equal(before.daily.length, 30);
    const today = (await one("SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS d")).d;
    assert.equal(before.daily.at(-1).day, today);
    assert.equal(new Set(before.daily.map((d) => d.day)).size, 30, 'one row per day, quiet days included');

    // Two customers: one made three things and paid, one never confirmed.
    const buyer = await person(null, { daysAgo: 2 });
    await person(null, { daysAgo: 1, confirmed: false });
    await job(buyer, 'STORED', 0); await job(buyer, 'REFUNDED', 1); await job(buyer, 'STORED', 2, 'overview-image');
    await job(buyer, 'STORED', 35);
    assert.equal((await call('ledger_grant', [buyer.id, 100, 'grant:test', randomUUID()])).ok, true);
    await q("INSERT INTO public.ledger_entries(user_id,delta,reason,free_delta) VALUES($1,-20,'debit:generation',0),($1,5,'refund:generation',0),($1,-7,'expire:free',0),($1,-9,'reverse:topup_refund',0),($1,-4,'unlock:cinema:x',0),($1,4,'reverse:cinema_unlock:x',0)", [buyer.id]);
    const grant = await one("SELECT id FROM public.ledger_entries WHERE user_id=$1 AND delta=100", [buyer.id]);
    await q(`INSERT INTO public.top_ups(id,user_id,pack_id,idempotency_key,sales_channel,credits,price_usd_cents,variant_id,status,consent_at,consent_version,order_id,credited_at,grant_entry_id)
        VALUES($1,$2,'web-100',$3,'web',100,1000,'1','credited',now(),'test','987654321',now(),$4)`, [randomUUID(), buyer.id, randomUUID(), grant.id]);
    await q(`INSERT INTO public.content_reports(reporter_id,subject_kind,subject_id,category,details,status) SELECT $1,'job',id,'other','test details','open' FROM public.jobs WHERE user_id=$1 LIMIT 1`, [buyer.id]);

    const after = await overview(owner);
    assert.deepEqual(delta(after.current, before.current), { signups: 2, active: 1, generations: 3, failed: 1, credits_used: 24, credits_returned: 9 });
    assert.equal(after.previous.generations - before.previous.generations, 1, 'the job 35 days ago belongs to the earlier window');
    assert.deepEqual(delta(after.customers, before.customers), { total: 2, confirmed: 1, created: 1, paid: 1, frozen: 0 });
    const sum = (rows, key) => rows.reduce((n, r) => n + Number(r[key]), 0);
    for (const key of ['signups', 'generations', 'failed', 'credits_used', 'credits_returned']) {
        assert.equal(sum(after.daily, key), after.current[key], `the days add up to the ${key} total`);
    }
    const kind = (o, k) => o.kinds.find((r) => r.kind === k)?.generations ?? 0;
    assert.equal(kind(after, 'video') - kind(before, 'video'), 2);
    assert.equal(kind(after, 'image') - kind(before, 'image'), 1);
    assert.equal(after.attention.reports - before.attention.reports, 1);
    assert.equal(sum(after.revenue.pack_purchase_cohorts, 'net_cents') - sum(before.revenue.pack_purchase_cohorts, 'net_cents'), 1000);
    const metrics = await call('ops_metrics_24h', [owner.auth]);
    assert.equal(metrics.credits_debited - metricsBefore.credits_debited, 24, 'an expiry or a clawback is not use');
    for (const days of [7, 90]) assert.equal((await overview(owner, days)).daily.length, days);
    console.log('PASS overview: totals, daily rows, earlier window, customers, kinds, revenue; expiry and clawback are not use');

    // The list.
    const row = (await everyone(owner)).find((r) => r.id === buyer.id);
    assert.deepEqual([row.email, row.generations, row.paid, row.confirmed, row.frozen_at], [buyer.email, 4, true, true, null]);
    assert.ok((await everyone(owner, 'paid')).every((r) => r.paid));
    assert.ok((await everyone(owner, 'active')).some((r) => r.id === buyer.id));
    const seen = (await everyone(owner, 'all', 1)).map((r) => r.id);
    const expected = (await q('SELECT id FROM public.users WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC')).map((r) => r.id);
    assert.deepEqual(seen, expected, 'paging returns everyone once, newest first');
    await q("UPDATE public.jobs SET deleted_at=now() WHERE user_id=$1 AND state='REFUNDED'", [buyer.id]);
    assert.equal((await everyone(owner)).find((r) => r.id === buyer.id).generations, 3, 'a creation the person deleted is not listed as theirs');
    await q("SET LOCAL TimeZone = 'Asia/Tokyo'");
    assert.match((await customers(owner, 'all', null, 1)).next.created_at, /\+00:00$/, 'the cursor is UTC whatever the session is');
    await q('UPDATE public.top_ups SET refunded_cents=price_usd_cents WHERE user_id=$1', [buyer.id]);
    assert.equal((await everyone(owner)).find((r) => r.id === buyer.id).paid, false, 'a pack refunded in full is not a paying customer');
    await q('UPDATE public.users SET deleted_at=now() WHERE id=$1', [buyer.id]);
    assert.ok(!(await everyone(owner)).some((r) => r.id === buyer.id), 'a deleted account is not listed');
    console.log(`PASS customers: filters, ${seen.length} accounts paged once each, deleted accounts left out`);

    // Who may read what.
    const may = { admin_platform_overview: ['owner', 'finance', 'viewer'], admin_customers_list: ['owner'] };
    const run = { admin_platform_overview: (w) => overview(w), admin_customers_list: (w) => customers(w) };
    for (const role of ['owner', 'finance', 'support', 'moderator', 'viewer']) {
        const actor = await person(role);
        for (const [name, roles] of Object.entries(may)) {
            if (roles.includes(role)) assert.equal((await run[name](actor)).ok, true, `${role} ${name}`);
            else await rejects(() => run[name](actor), '42501', 'permission_denied');
        }
        if (role === 'finance') {
            const { attention } = await overview(actor);
            assert.deepEqual([attention.reports, attention.appeals, attention.support], [null, null, null], 'a queue the role cannot open is null');
        }
    }
    const frozen = await person('owner');
    await q('UPDATE public.users SET frozen_at=now() WHERE id=$1', [frozen.id]);
    for (const actor of [await person(null), frozen]) for (const name of Object.keys(run)) await rejects(() => run[name](actor), '42501', 'not_admin');
    for (const days of [null, 0, 1, 365]) await rejects(() => overview(owner, days), '22023');
    await rejects(() => customers(owner, 'everyone'), '22023');
    for (const limit of [null, 0, 101]) await rejects(() => customers(owner, 'all', null, limit), '22023');
    for (const cursor of [[], {}, { created_at: 'x', id: buyer.id }, { created_at: today, id: 'x' }]) await rejects(() => customers(owner, 'all', cursor), '22023');
    for (const name of ['public.admin_platform_overview(text,integer)', 'public.admin_customers_list(text,text,jsonb,integer)', 'private.admin_overview_totals(timestamptz,timestamptz)', 'private.admin_customer_paid(uuid)']) {
        for (const role of ['anon', 'authenticated', ...(name.startsWith('private.') ? ['service_role'] : [])]) {
            assert.equal((await one('SELECT has_function_privilege($1,$2,$3) AS yes', [role, name, 'EXECUTE'])).yes, false, `${role} ${name}`);
        }
    }
    console.log('PASS access: roles, customers, frozen owner, bad filters, browser roles');
} finally {
    await q('ROLLBACK').catch(() => {});
    await c.end();
}
