#!/usr/bin/env node
// Only a disposable local replay database: concurrency fixtures remain local.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw Error('isolated local replay database required');
const c = new pg.Client({ connectionString: url }); await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const val = async (sql, args = []) => (await q(sql, args))[0]?.r;
const argsFor = (u, external = randomUUID(), brand = u.brand) => [u.auth, brand, 'youtube', external, 'Fixture', null, ['scope'], Buffer.from('cipher'), Buffer.from('fixture-refresh'), null];
const writers = ['record_social_multi_account_connection', 'record_social_account_connection'];
const connectionSql = writer => `SELECT public.${writer}($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS r`;
const sql = connectionSql(writers[0]);
const connect = (args, db = c) => db.query(sql, args).then(r => r.rows[0].r);
const startPlan = (auth, key = `publish-${randomUUID().replaceAll('-', '')}`) => val(
    'SELECT public.start_social_publish_subscription($1,$2,$3,$4,5,600) AS r',
    [auth, 'publish', key, 'publish-plan-ci'],
);
const activatePlan = (subscriptionId, suffix = randomUUID().replaceAll('-', '')) => val(
    'SELECT public.apply_social_publish_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9) AS r',
    [`evt_${suffix}`, 'customer.subscription.updated', subscriptionId, `sub_${suffix}`, `cus_${suffix}`, 'active',
        new Date(Date.now() + 31 * 86400000).toISOString(), false, new Date().toISOString()],
);
async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email) VALUES($1,$2)', [auth, `${auth}@example.invalid`]);
    const id = await val('SELECT id AS r FROM public.users WHERE auth_id=$1', [auth]);
    const brand = (await val('SELECT public.get_or_create_default_social_brand($1) AS r', [auth])).brand_id;
    return { auth, id, brand };
}

// The first session keeps its transaction open until PostgreSQL confirms the
// second is blocked by it. A sleep alone would also pass sequential executions.
async function raceErasure(peer, writer, revoked, eraseFirst, rollback) {
    const u = await user();
    const params = argsFor(u);
    const write = db => db.query(connectionSql(writer), params).then(result => result.rows[0].r);
    let original;
    if (revoked) {
        original = (await write(c)).account_id;
        assert.equal((await val('SELECT public.disconnect_social_account($1,$2) AS r', [u.auth, original])).ok, true);
    }
    const prepared = await val('SELECT public.prepare_account_deletion($1) AS r', [u.auth]);
    assert.equal(prepared.eligible, true);
    const erase = db => db.query('SELECT public.erase_account($1,$2) AS r', [u.auth, prepared.confirmation_token])
        .then(result => result.rows[0].r);
    const first = eraseFirst ? erase : write;
    const second = eraseFirst ? write : erase;
    await q('BEGIN');
    await q('SET LOCAL ROLE service_role');
    const winner = await first(c);
    assert.equal(winner.ok, true);
    const pending = second(peer).then(value => ({ value }), error => ({ error }));
    let blocked = false;
    try {
        const deadline = performance.now() + 3000;
        while (!blocked && performance.now() < deadline) {
            blocked = await val('SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS r', [peer.processID]);
            if (!blocked) await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal(blocked, true, 'expected overlapping erasure and callback');
        await q(rollback ? 'ROLLBACK' : 'COMMIT');
    } finally {
        if (!blocked) await q('ROLLBACK');
    }
    const { value, error } = await pending;
    if (error) throw error;
    const erased = !eraseFirst || !rollback;
    const connectionCommitted = eraseFirst ? rollback : !rollback;
    const callback = eraseFirst ? value : winner;
    if (eraseFirst && !rollback) assert.deepEqual(callback, { ok: false, code: 'USER_NOT_FOUND' });
    else {
        assert.equal(callback.ok, true);
        assert.equal(callback.idempotent, revoked);
        if (revoked) assert.equal(callback.account_id, original);
    }
    assert.equal((eraseFirst ? winner : value).state, 'erased');
    assert.equal(await val('SELECT deleted_at IS NOT NULL AS r FROM public.users WHERE id=$1', [u.id]), erased);
    if (erased) assert.deepEqual(await write(peer), { ok: false, code: 'USER_NOT_FOUND' });
    const accounts = await q(`SELECT status, access_token_enc IS NOT NULL AS access,
        refresh_token_enc IS NOT NULL AS refresh FROM public.social_accounts WHERE brand_id=$1`, [u.brand]);
    assert.deepEqual(accounts, !erased ? [{ status: 'active', access: true, refresh: true }]
        : revoked || connectionCommitted ? [{ status: 'revoked', access: false, refresh: false }] : []);
    const audits = await q(`SELECT action FROM public.social_account_actions
        WHERE brand_id=$1 AND action IN ('connect','reconnect') ORDER BY action`, [u.brand]);
    const expected = revoked ? ['connect'] : [];
    if (connectionCommitted) expected.push(revoked ? 'reconnect' : 'connect');
    assert.deepEqual(audits.map(row => row.action), expected);
}

async function testErasure() {
    const peer = new pg.Client({ connectionString: url, statement_timeout: 8000 });
    await peer.connect();
    try {
        await peer.query('SET ROLE service_role');
        await q("SET statement_timeout='8s'");
        for (const writer of writers) {
            for (const revoked of [false, true]) {
                for (const eraseFirst of [true, false]) {
                    for (const rollback of [false, true]) {
                        await raceErasure(peer, writer, revoked, eraseFirst, rollback);
                    }
                }
            }
        }
        console.log('Both writers: 16 observed erasure races including new, revoked, commit and rollback passed');
    } finally {
        await q('ROLLBACK');
        await peer.end();
    }
}

try {
    for (const file of ['0265_social_publish_free_multi_account.sql', '0695_unlimited_social_accounts.sql']) {
        const migration = await readFile(new URL(`../packages/db/schema/supabase/${file}`, import.meta.url), 'utf8');
        const body = migration.replace(/^BEGIN;\n/m, '').replace(/^COMMIT;\n?$/m, '');
        await q('BEGIN'); await q(body); await q(body); await q('ROLLBACK');
    }
    await q('BEGIN');
    const a = await user(), b = await user();
    const ledger = await val('SELECT count(*)::int AS r FROM public.ledger_entries');
    const balances = await q('SELECT user_id,balance,free_balance,subscription_balance FROM public.credit_balances ORDER BY user_id');
    assert.equal((await connect(argsFor({ ...a, auth: 'bad' }))).code, 'USER_NOT_FOUND');
    assert.equal((await connect(argsFor({ ...a, auth: randomUUID() }))).code, 'USER_NOT_FOUND');
    assert.equal((await connect(argsFor({ ...b, brand: a.brand }))).code, 'BRAND_NOT_FOUND');
    const freeChannel = randomUUID();
    assert.equal((await connect(argsFor(a, freeChannel))).ok, true);
    assert.equal((await connect(argsFor(a))).ok, true);
    // Connections are supported across brands owned by the same user.
    const secondBrand = randomUUID();
    await q("INSERT INTO public.social_brands(id,owner_user_id,label) VALUES($1,$2,'Fixture brand')", [secondBrand, a.id]);
    assert.equal((await connect(argsFor(a, randomUUID(), secondBrand))).ok, true);
    const reconnect = await connect(argsFor(a, freeChannel));
    assert.equal(reconnect.ok, true); assert.equal(reconnect.idempotent, true);
    const disconnected = await val('SELECT public.disconnect_social_account($1,$2) AS r', [a.auth, reconnect.account_id]);
    assert.equal(disconnected.ok, true);
    const replacement = await connect(argsFor(a, randomUUID(), secondBrand)); assert.equal(replacement.ok, true);
    assert.equal((await connect(argsFor(a, freeChannel))).ok, true, 'revoked accounts can reconnect');
    // The legacy callback also allows additional connections.
    assert.equal((await val(connectionSql(writers[1]), argsFor(a))).ok, true);
    // Existing and revoked accounts remain reconnectable.
    const grandfathered = randomUUID();
    await q("INSERT INTO public.social_accounts(brand_id,network,external_account_id,access_token_enc,status) VALUES($1,'youtube',$2,$3,'active')", [a.brand, grandfathered, Buffer.from('cipher')]);
    assert.equal((await connect(argsFor(a, grandfathered))).ok, true);
    assert.equal((await connect(argsFor(a))).ok, true);
    assert.equal((await connect(argsFor(a, freeChannel))).ok, true);

    // A live Publish Plan also permits more than five connections.
    const started = await startPlan(b.auth);
    assert.equal(started.ok, true);
    assert.equal((await activatePlan(started.subscription_id)).ok, true);
    const paidChannels = Array.from({ length: 5 }, () => randomUUID());
    for (const channel of paidChannels) assert.equal((await connect(argsFor(b, channel))).ok, true);
    assert.equal((await connect(argsFor(b))).ok, true);
    assert.equal((await connect(argsFor(b, paidChannels[0]))).ok, true, 'paid active reconnect remains idempotent');
    assert.equal(await val('SELECT count(*)::int AS r FROM public.ledger_entries'), ledger);
    assert.deepEqual(await q('SELECT user_id,balance,free_balance,subscription_balance FROM public.credit_balances ORDER BY user_id'), balances);
    for (const fn of ['reconcile_balances','reconcile_free_credits','reconcile_top_ups','reconcile_failed_refunds','reconcile_subscription_credits','reconcile_free_allowance','reconcile_referrals']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}()`), []);
    }
    for (const writer of writers) {
        const signature = `public.${writer}(text,uuid,text,text,text,text,text[],bytea,bytea,timestamptz)`;
        const write = args => val(connectionSql(writer), args);
        assert.equal((await write(argsFor(b, randomUUID(), a.brand))).code, 'BRAND_NOT_FOUND');
        await q('SAVEPOINT anonymous_identity');
        await q('UPDATE auth.users SET is_anonymous=true WHERE id=$1', [a.auth]);
        assert.equal((await write(argsFor(a))).code, 'USER_NOT_FOUND');
        await q('ROLLBACK TO SAVEPOINT anonymous_identity');
        for (const role of ['anon', 'authenticated']) {
            assert.equal(await val("SELECT has_function_privilege($1,$2,'EXECUTE') AS r", [role, signature]), false);
            await q('SAVEPOINT denied'); await q(`SET LOCAL ROLE ${role}`);
            await assert.rejects(write(argsFor(b)), e => e.code === '42501');
            await q('ROLLBACK TO SAVEPOINT denied');
        }
        assert.equal(await val("SELECT has_function_privilege('service_role',$1,'EXECUTE') AS r", [signature]), true);
        const def = (await q("SELECT proconfig,prosecdef FROM pg_proc WHERE oid=$1::regprocedure", [signature]))[0];
        assert.equal(def.prosecdef, true); assert.ok(def.proconfig.includes('search_path=""'));
        await q('SET LOCAL ROLE service_role');
        for (const owner of [a, b]) {
            for (let n = 0; n < 6; n++) assert.equal((await write(argsFor(owner))).ok, true);
        }
        await q('RESET ROLE');
    }
    // Inject an audit failure inside this rolled-back fixture transaction.
    await q('ALTER TABLE public.social_account_actions ADD CONSTRAINT fixture_fail_audit CHECK (false) NOT VALID');
    for (const writer of writers) {
        const params = argsFor(a);
        await q('SAVEPOINT audit_failure');
        await assert.rejects(val(connectionSql(writer), params), e => e.code === '23514' && e.constraint === 'fixture_fail_audit');
        await q('ROLLBACK TO SAVEPOINT audit_failure');
        assert.equal(await val('SELECT count(*)::int AS r FROM public.social_accounts WHERE brand_id=$1 AND external_account_id=$2',
            [a.brand, params[3]]), 0);
    }
    await q('ROLLBACK');
    await testErasure();
    // Commit only synthetic local fixtures so independent connections can see them.
    const race = await user();
    const results = await Promise.all(Array.from({ length: 2 }, async () => {
        const db = new pg.Client({ connectionString: url }); await db.connect();
        try { return await connect(argsFor(race), db); } finally { await db.end(); }
    }));
    assert.equal(results.filter(r => r.ok).length, 2);
    assert.equal(results.filter(r => r.code === 'ACCOUNT_LIMIT').length, 0);
    assert.equal(await val("SELECT count(*)::int AS r FROM public.social_accounts a JOIN public.social_brands b ON b.id=a.brand_id WHERE b.owner_user_id=$1 AND a.status='active'", [race.id]), 2);
    const same = argsFor(race);
    const peer = new pg.Client({ connectionString: url, statement_timeout: 8000 });
    await peer.connect();
    try {
        const [left, right] = await Promise.all([connect(same), peer.query(connectionSql(writers[1]), same).then(r => r.rows[0].r)]);
        assert.ok(left.ok && right.ok);
        assert.equal(left.account_id, right.account_id);
        assert.deepEqual([left.idempotent, right.idempotent].sort(), [false, true]);
        const actions = await q('SELECT action FROM public.social_account_actions WHERE target_id=$1 ORDER BY action', [left.account_id]);
        assert.deepEqual(actions.map(r => r.action), ['connect', 'reconnect']);
    } finally { await peer.end(); }
    console.log('Publish connections: unlimited free and paid, cross-brand, reconnect, ownership/ACL, unchanged ledger and concurrent callbacks passed');
} finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
