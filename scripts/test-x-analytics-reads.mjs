// Run only against a disposable local database replayed through 0784.
// Everything happens inside one transaction that is rolled back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw Error('isolated local replay database required');
const { default: pg } = await import('pg');
const c = new pg.Client({ connectionString: url });
await c.connect();
const DAY = 86_400_000;
const REASON = 'Fixture plan for the X statistics reading test (never a real grant).';
const scalar = async (sql, args = []) => (await c.query(sql, args)).rows[0]?.r;

async function connect(network, { paid = false } = {}) {
    const auth = randomUUID();
    await c.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [auth, `${auth}@example.invalid`]);
    if (paid) await givePlan(auth);
    const brand = await scalar('SELECT public.get_or_create_default_social_brand($1) AS r', [auth]);
    const added = await scalar(`SELECT public.record_social_account_connection($1,$2,$3,$4,'@fixture',NULL,'{}'::text[],$5,NULL,NULL) AS r`,
        [auth, brand.brand_id, network, `ext-${randomUUID()}`, Buffer.from('cipher')]);
    assert.equal(added.ok, true);
    return { auth, id: added.account_id };
}
async function givePlan(auth) {
    const granted = await scalar('SELECT public.grant_social_publish_comp($1,$2,$3,$4,$5) AS r', [auth, 'publish-weekly', `fixture-${auth}`, 7, REASON]);
    assert.equal(granted.ok, true);
}
const claim = async (networks, { limit = 50, paidOnly = true } = {}) =>
    (await c.query('SELECT * FROM public.claim_social_analytics_reads($1,$2,$3)', [limit, networks, paidOnly])).rows;
const claimOne = async (account, network = 'twitter', options) => (await claim([network], options)).find(row => row.account_id === account.id);
/** Moves the account's clock: due again now, with the given last success and last wide read. */
const rewind = (account, { okDaysAgo, wideDaysAgo }) => c.query(`UPDATE public.social_analytics_sync SET next_sync_at = now() - interval '1 minute',
    last_ok_at = now() - $2 * interval '1 day', wide_read_at = now() - $3 * interval '1 day' WHERE account_id = $1`, [account.id, okDaysAgo, wideDaysAgo]);
const windowDays = row => (row.read_since === null ? null : Math.round((Date.now() - row.read_since.getTime()) / DAY));

try {
    await c.query('BEGIN');
    const migration = await readFile(new URL('../packages/db/schema/supabase/0784_x_analytics_reads.sql', import.meta.url), 'utf8');
    await c.query(migration); await c.query(migration);
    // Accounts other suites left in this database are never due here.
    await c.query(`INSERT INTO public.social_analytics_sync (account_id, next_sync_at) SELECT id, now() + interval '1 year' FROM public.social_accounts
        ON CONFLICT (account_id) DO UPDATE SET next_sync_at = EXCLUDED.next_sync_at`);

    // A paid X account: everything once, then the last week, with the last month once a week.
    const paid = await connect('twitter', { paid: true });
    const first = await claimOne(paid);
    assert.equal(first.read_since, null, 'the first read has no start date');
    assert.deepEqual(first.access_token_enc, Buffer.from('cipher'));
    assert.equal(await claimOne(paid), undefined, 'claimed once, not again until its next turn');
    const dueAgain = () => c.query(`UPDATE public.social_analytics_sync SET next_sync_at = now() - interval '1 minute' WHERE account_id = $1`, [paid.id]);
    await scalar('SELECT public.record_social_analytics_failure($1,$2) AS r', [paid.id, 'x_analytics_failed_503']);
    await dueAgain();
    assert.equal((await claimOne(paid)).read_since, null, 'a first read that failed is asked for again in full');
    const stored = await scalar('SELECT public.record_social_analytics($1,$2,$3,$4) AS r', [paid.id, new Date().toISOString().slice(0, 10), '{"followers":1}', '[]']);
    assert.equal(stored.ok, true);
    await dueAgain();
    assert.equal(windowDays(await claimOne(paid)), 7, 'and once it is stored, the next turn reads the last week');
    await rewind(paid, { okDaysAgo: 0.25, wideDaysAgo: 0.26 });
    assert.equal(windowDays(await claimOne(paid)), 7, 'an ordinary turn reads the last week');
    await rewind(paid, { okDaysAgo: 0.25, wideDaysAgo: 7.1 });
    assert.equal(windowDays(await claimOne(paid)), 30, 'a week after the last wide read, the last month');
    await rewind(paid, { okDaysAgo: 0.25, wideDaysAgo: 0.24 });
    assert.equal(windowDays(await claimOne(paid)), 30, 'a wide read that never succeeded is asked for again');
    await rewind(paid, { okDaysAgo: 0.1, wideDaysAgo: 0.24 });
    assert.equal(windowDays(await claimOne(paid)), 7, 'and once it has, turns go back to the last week');
    await rewind(paid, { okDaysAgo: 0.25, wideDaysAgo: null });
    assert.equal(windowDays(await claimOne(paid)), 30, 'an account collected before 0784 starts with the last month');
    await rewind(paid, { okDaysAgo: 31, wideDaysAgo: 31 });
    assert.equal(windowDays(await claimOne(paid)), null, 'a month without a good read starts over');

    // Without a plan nobody can open the numbers, so X is not asked for them.
    const free = await connect('twitter');
    assert.equal(await claimOne(free), undefined, 'no plan, no read');
    await givePlan(free.auth);
    assert.ok(await claimOne(free), 'a new plan makes it due at once');
    await c.query(`UPDATE public.social_publish_subscriptions SET status = 'past_due' WHERE user_id = (SELECT id FROM public.users WHERE auth_id = $1)`, [free.auth]);
    await rewind(free, { okDaysAgo: 0.25, wideDaysAgo: 0.26 });
    assert.ok(await claimOne(free), 'a late payment inside the paid period is still read');
    await c.query(`UPDATE public.social_publish_subscriptions SET current_period_end = now() - interval '1 minute'
        WHERE user_id = (SELECT id FROM public.users WHERE auth_id = $1)`, [free.auth]);
    await rewind(free, { okDaysAgo: 0.25, wideDaysAgo: 0.26 });
    assert.equal(await claimOne(free), undefined, 'a lapsed plan stops the reads');
    assert.ok(await claimOne(free, 'twitter', { paidOnly: false }), 'with plans switched off every account is read');

    // An unpaid X account waiting its turn never uses up the batch.
    const waiting = await connect('twitter');
    const instagram = await connect('instagram');
    await c.query(`INSERT INTO public.social_analytics_sync (account_id, next_sync_at) VALUES ($1, now() - interval '1 day')`, [waiting.id]);
    const batch = await claim(['twitter', 'instagram'], { limit: 1 });
    assert.deepEqual(batch.map(row => row.account_id), [instagram.id]);
    assert.equal(batch[0].read_since, null, 'other networks are read as before, with no plan and no start date');
    await rewind(instagram, { okDaysAgo: 0.25, wideDaysAgo: null });
    assert.equal((await claimOne(instagram, 'instagram')).read_since, null);
    assert.equal(await scalar('SELECT wide_read_at AS r FROM public.social_analytics_sync WHERE account_id=$1', [instagram.id]), null);

    // The previous release keeps its own claim, and browsers reach neither.
    assert.equal(await scalar(`SELECT to_regprocedure('public.claim_social_analytics_accounts(integer,text[])') IS NOT NULL AS r`), true);
    for (const role of ['anon', 'authenticated']) assert.equal(await scalar(
        `SELECT has_function_privilege($1,'public.claim_social_analytics_reads(integer,text[],boolean)','EXECUTE') AS r`, [role]), false, role);
    assert.equal(await scalar(`SELECT has_function_privilege('service_role','public.claim_social_analytics_reads(integer,text[],boolean)','EXECUTE') AS r`), true);
    console.log('X analytics reads: ok');
} finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
}
