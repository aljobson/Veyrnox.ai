#!/usr/bin/env node
// 0736 (ADR-0405): developer API job notifications. Runs against the full migration replay
// (ledger-tests.yml). Everything is rolled back.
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
const call = async (fn, ...args) => (await one(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) AS r`, args)).r;
const refusedAs = async (role, sql, args = []) => {
    await c.query('SAVEPOINT r');
    try { await c.query(`SET LOCAL ROLE ${role}`); await c.query(sql, args); assert.fail(`${role} was allowed: ${sql}`); }
    catch (err) { assert.equal(err.code, '42501', err.message); }
    finally { await c.query('ROLLBACK TO SAVEPOINT r'); }
};

const HOOK = 'https://hooks.example.com/veyrnox';
const CLIENT = randomUUID();
const OTHER_CLIENT = randomUUID();
const signUp = async () => {
    const authId = randomUUID();
    await c.query('INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())', [authId, `${randomUUID()}@test.veyrnox.ai`]);
    return { authId, userId: (await one('SELECT id FROM public.users WHERE auth_id = $1', [authId])).id };
};
const approve = (authId, clientId) => c.query('INSERT INTO auth.oauth_consents(user_id, client_id) VALUES ($1, $2)', [authId, clientId]);
const job = async (userId, state) => (await one(
    `INSERT INTO public.jobs (user_id, idempotency_key, model_id, credits, state, provider, inputs)
     VALUES ($1, $2, 'test-model', 3, $3::job_state, 'fal', '{"prompt":"p"}') RETURNING id`, [userId, randomUUID(), state])).id;
const create = (authId, clientId = CLIENT, hook = HOOK, key = randomUUID()) => call('create_developer_webhook', authId, clientId, hook, key);
const event = (jobId) => one('SELECT * FROM public.developer_webhook_events WHERE job_id = $1', [jobId]);
const claim = () => call('developer_webhook_claim', 20);
const settle = (e, delivered, status = null, error = null) => call('developer_webhook_settle', e.id, e.claim_key, delivered, status, error);
const makeDue = () => c.query(`UPDATE public.developer_webhook_events SET next_attempt_at = now() WHERE state = 'pending'`);

await c.query('BEGIN');
try {
    // Supabase Auth owns this table; a plain replay has none.
    await c.query(`CREATE TABLE IF NOT EXISTS auth.oauth_consents (id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL, client_id UUID NOT NULL, granted_at TIMESTAMPTZ NOT NULL DEFAULT now(), revoked_at TIMESTAMPTZ)`);
    const migration = await readFile(new URL('../packages/db/schema/supabase/0736_developer_webhooks.sql', import.meta.url), 'utf8');
    await c.query(migration); await c.query(migration);

    const alice = await signUp();
    const bob = await signUp();
    await approve(alice.authId, CLIENT); await approve(alice.authId, OTHER_CLIENT); await approve(bob.authId, CLIENT);

    // 1. Register: input, approval, replay, limits.
    assert.equal((await create(alice.authId, CLIENT, 'http://hooks.example.com')).code, 'INVALID_INPUT');
    assert.equal((await create(alice.authId, CLIENT, HOOK, 'short')).code, 'INVALID_INPUT');
    assert.equal((await create(randomUUID())).code, 'NOT_FOUND');
    assert.equal((await create(bob.authId, OTHER_CLIENT)).code, 'CLIENT_NOT_APPROVED');
    const hook = await create(alice.authId, CLIENT, HOOK, 'first-key');
    assert.deepEqual([hook.ok, hook.replayed], [true, false]);
    const replay = await create(alice.authId, CLIENT, HOOK, 'first-key');
    assert.deepEqual([replay.id, replay.replayed], [hook.id, true]);
    assert.equal((await create(alice.authId, CLIENT, `${HOOK}/other`, 'first-key')).code, 'IDEMPOTENCY_CONFLICT');
    const second = await create(alice.authId);
    assert.equal((await create(alice.authId)).code, 'WEBHOOK_LIMIT');

    // 2. Remove: own client and account only; again is a no-op.
    assert.equal((await call('revoke_developer_webhook', bob.authId, CLIENT, second.id)).code, 'NOT_FOUND');
    assert.equal((await call('revoke_developer_webhook', alice.authId, OTHER_CLIENT, second.id)).code, 'NOT_FOUND');
    assert.deepEqual(await call('revoke_developer_webhook', alice.authId, CLIENT, second.id), { ok: true });
    assert.deepEqual(await call('revoke_developer_webhook', alice.authId, CLIENT, second.id), { ok: true });
    assert.deepEqual((await call('list_developer_webhooks', alice.authId, CLIENT)).webhooks.map((w) => w.id), [hook.id]);
    assert.deepEqual((await call('list_developer_webhooks', alice.authId, OTHER_CLIENT)).webhooks, []);

    // 3. Only a job of this account, started through a client with an address, is watched, and once.
    const done = await job(alice.userId, 'SUBMITTED');
    const failed = await job(alice.userId, 'SUBMITTED');
    const elsewhere = await job(alice.userId, 'STORED');
    assert.equal(await call('watch_developer_job', alice.authId, CLIENT, done), 1);
    assert.equal(await call('watch_developer_job', alice.authId, CLIENT, done), 0);
    assert.equal(await call('watch_developer_job', alice.authId, CLIENT, failed), 1);
    assert.equal(await call('watch_developer_job', alice.authId, OTHER_CLIENT, elsewhere), 0);
    assert.equal(await call('watch_developer_job', bob.authId, CLIENT, elsewhere), 0);
    const bobHook = await create(bob.authId);
    assert.equal(await call('watch_developer_job', bob.authId, CLIENT, elsewhere), 0, "bob cannot watch alice's job");

    // 4. Nothing is sent before the job ends; then one message, with the right type.
    assert.equal((await call('developer_webhook_prepare')).ready, 0);
    assert.deepEqual(await claim(), []);
    const money = await one('SELECT count(*) AS n FROM public.ledger_entries');
    await c.query(`UPDATE public.jobs SET state = 'STORED' WHERE id = $1`, [done]);
    await c.query(`UPDATE public.jobs SET state = 'FAILED' WHERE id = $1`, [failed]);
    assert.equal((await call('developer_webhook_prepare')).ready, 2);
    await c.query(`UPDATE public.jobs SET state = 'REFUNDED' WHERE id = $1`, [failed]);
    assert.equal((await call('developer_webhook_prepare')).ready, 0, 'FAILED then REFUNDED is one message');
    const firstBatch = await claim();
    assert.equal(firstBatch.length, 1, 'one message per address at a time');
    const secondBatch = await claim();
    assert.deepEqual([...firstBatch, ...secondBatch].map((e) => [e.job_id, e.type, e.url]).sort(),
        [[done, 'generation.succeeded', HOOK], [failed, 'generation.failed', HOOK]].sort());
    assert.deepEqual(Object.keys(firstBatch[0]).sort(), ['claim_key', 'id', 'job_id', 'occurred_at', 'type', 'url', 'webhook_id']);
    assert.deepEqual(await claim(), [], 'a leased message is not claimed again');

    // 5. Settle: delivered is final, a lost claim changes nothing, a sixth failure closes it.
    const ok = [...firstBatch, ...secondBatch].find((e) => e.job_id === done);
    let bad = [...firstBatch, ...secondBatch].find((e) => e.job_id === failed);
    assert.equal((await settle({ ...ok, claim_key: randomUUID() }, true, 200)).code, 'CLAIM_LOST');
    assert.equal((await settle(ok, true, 204)).state, 'delivered');
    assert.equal((await settle(ok, false, 500)).code, 'CLAIM_LOST');
    const waits = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
        const outcome = await settle(bad, false, 500, 'http_500');
        const row = await one('SELECT state, round(extract(epoch FROM next_attempt_at - now()) / 60) AS wait FROM public.developer_webhook_events WHERE id = $1', [bad.id]);
        assert.equal(outcome.state, attempt === 6 ? 'failed' : 'pending');
        if (attempt === 6) break;
        waits.push(Number(row.wait));
        assert.deepEqual(await claim(), [], 'not before its time');
        await makeDue();
        [bad] = await claim();
    }
    assert.deepEqual(waits, [1, 5, 30, 120, 360]);
    const listed = (await call('list_developer_webhooks', alice.authId, CLIENT)).deliveries;
    assert.deepEqual(listed.map((d) => [d.job_id, d.state, d.attempts, d.last_status]).sort(),
        [[done, 'delivered', 1, 204], [failed, 'failed', 6, 500]].sort());
    assert.equal((await one('SELECT count(*) AS n FROM public.ledger_entries')).n, money.n);

    // 6. An expired lease is claimed again, and the first sender's result is ignored.
    const leased = await job(alice.userId, 'STORED');
    await call('watch_developer_job', alice.authId, CLIENT, leased);
    await call('developer_webhook_prepare');
    const [crashed] = await claim();
    await c.query(`UPDATE public.developer_webhook_events SET claimed_until = now() - interval '1 second' WHERE id = $1`, [crashed.id]);
    const [retaken] = await claim();
    assert.equal(retaken.id, crashed.id);
    assert.equal((await settle(crashed, true, 200)).code, 'CLAIM_LOST');

    await c.query(`UPDATE public.developer_webhook_events SET attempts = 6, claimed_until = now() - interval '1 second' WHERE id = $1`, [crashed.id]);
    await call('developer_webhook_prepare');
    assert.deepEqual([(await event(leased)).state, (await event(leased)).last_error], ['failed', 'outcome_unknown'], 'a crash on the last attempt is closed');
    await c.query(`UPDATE public.developer_webhook_events SET state = 'pending', settled_at = NULL WHERE id = $1`, [crashed.id]);

    // A failure holds back the same address's other messages for the same time, and nobody else's.
    const bobSent = await job(bob.userId, 'STORED');
    const queued = [await job(alice.userId, 'STORED'), await job(alice.userId, 'STORED')];
    for (const id of queued) assert.equal(await call('watch_developer_job', alice.authId, CLIENT, id), 1);
    await call('watch_developer_job', bob.authId, CLIENT, bobSent);
    await c.query(`UPDATE public.developer_webhook_events SET attempts = 1, claimed_until = now() + interval '1 hour' WHERE id = $1`, [crashed.id]);
    await call('developer_webhook_prepare');
    const round = await claim();
    assert.equal(round.length, 2);
    await settle(round.find((e) => queued.includes(e.job_id)), false, null, 'timeout');
    assert.deepEqual(await claim(), [], "alice's second message waits");
    assert.equal((await settle(round.find((e) => e.job_id === bobSent), true, 200)).state, 'delivered');

    // 7. Access revoked in Supabase: no claim even before the next prepare, then closed for good.
    await makeDue(); await c.query('UPDATE public.developer_webhook_events SET claimed_until = NULL, attempts = 1 WHERE id = $1', [crashed.id]);
    await c.query('UPDATE auth.oauth_consents SET revoked_at = now() WHERE user_id = $1 AND client_id = $2', [alice.authId, CLIENT]);
    assert.deepEqual(await claim(), []);
    assert.equal((await call('developer_webhook_prepare')).revoked, 1);
    assert.deepEqual([(await event(leased)).state, (await event(leased)).last_error], ['failed', 'access_revoked']);
    await c.query('UPDATE auth.oauth_consents SET revoked_at = NULL WHERE user_id = $1 AND client_id = $2', [alice.authId, CLIENT]);
    assert.deepEqual((await call('list_developer_webhooks', alice.authId, CLIENT)).webhooks, [], 'approving again does not bring it back');

    // 8. Erasing the account removes its addresses and messages.
    const bobJob = await job(bob.userId, 'SUBMITTED');
    assert.equal(await call('watch_developer_job', bob.authId, CLIENT, bobJob), 1);
    await c.query('UPDATE public.users SET deleted_at = now() WHERE id = $1', [bob.userId]);
    assert.equal(await one('SELECT id FROM public.developer_webhook_endpoints WHERE id = $1', [bobHook.id]), undefined);
    assert.equal(await event(bobJob), undefined);

    // 9. Creation is capped per day, and old rows go.
    const carol = await signUp(); await approve(carol.authId, CLIENT);
    for (let i = 0; i < 20; i += 1) await call('revoke_developer_webhook', carol.authId, CLIENT, (await create(carol.authId)).id);
    assert.equal((await create(carol.authId)).code, 'RATE_LIMITED');
    await c.query(`UPDATE public.developer_webhook_endpoints SET revoked_at = now() - interval '31 days' WHERE user_id = $1`, [carol.userId]);
    await call('developer_webhook_prepare');
    assert.equal((await one('SELECT count(*) AS n FROM public.developer_webhook_endpoints WHERE user_id = $1', [carol.userId])).n, '0');

    // 10. Browser roles reach nothing, and service_role only the functions.
    for (const role of ['anon', 'authenticated', 'service_role']) {
        await refusedAs(role, 'SELECT * FROM public.developer_webhook_endpoints');
        await refusedAs(role, 'SELECT * FROM public.developer_webhook_events');
    }
    for (const role of ['anon', 'authenticated']) {
        await refusedAs(role, 'SELECT public.developer_webhook_claim(1)');
        await refusedAs(role, 'SELECT public.list_developer_webhooks($1, $2)', [alice.authId, CLIENT]);
    }
    console.log('developer webhooks: ok');
} finally {
    await c.query('ROLLBACK');
    await c.end();
}
