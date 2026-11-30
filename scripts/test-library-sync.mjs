#!/usr/bin/env node
// 0500 and 0628 (ADR-0340): Library favourites and the unsent Create draft follow the account. Runs against the full
// migration replay (ledger-tests.yml). Everything is rolled back.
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

const signUp = async () => {
    const authId = randomUUID();
    await c.query('INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())', [authId, `${randomUUID()}@test.veyrnox.ai`]);
    const user = await one('SELECT id FROM public.users WHERE auth_id = $1', [authId]);
    return { authId, userId: user.id };
};
const newJob = async (userId) => (await one(
    `INSERT INTO public.jobs (user_id, idempotency_key, model_id, credits, state, inputs)
     VALUES ($1, $2, 'test-model', 3, 'STORED'::job_state, '{}'::jsonb) RETURNING id`, [userId, randomUUID()])).id;
const refusedAs = async (role, sql, args = []) => {
    await c.query('SAVEPOINT r');
    try { await c.query(`SET LOCAL ROLE ${role}`); await c.query(sql, args); assert.fail(`${role} was allowed: ${sql}`); }
    catch (err) { assert.equal(err.code, '42501', err.message); }
    finally { await c.query('ROLLBACK TO SAVEPOINT r'); }
};
const draft = (extra = {}) => ({ v: 1, modelId: 'veo-3', prompt: 'a red fox', duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '', ...extra });
const put = (authId, d) => call('put_create_draft', authId, JSON.stringify(d));

await c.query('BEGIN');
try {
    const alice = await signUp();
    const bob = await signUp();
    const aJob = await newJob(alice.userId);
    const bJob = await newJob(bob.userId);

    // Nothing stored yet.
    assert.deepEqual(await call('get_library_sync', alice.authId), { ok: true, favourites: [], draft: null, draft_updated_at: null });
    assert.deepEqual(await call('get_library_sync', randomUUID()), { ok: false, error: 'account_not_found' });

    // Star, replay, unstar, replay.
    assert.deepEqual(await call('set_library_favourite', alice.authId, aJob, true), { ok: true, changed: true });
    assert.deepEqual(await call('set_library_favourite', alice.authId, aJob, true), { ok: true, changed: false });
    assert.deepEqual((await call('get_library_sync', alice.authId)).favourites, [aJob]);
    assert.deepEqual(await call('set_library_favourite', alice.authId, aJob, false), { ok: true, changed: true });
    assert.deepEqual(await call('set_library_favourite', alice.authId, aJob, false), { ok: true, changed: false });
    assert.deepEqual((await call('get_library_sync', alice.authId)).favourites, []);

    // Another account's job, and a job that does not exist, are the same answer; nothing is written or leaked.
    assert.deepEqual(await call('set_library_favourite', alice.authId, bJob, true), { ok: false, error: 'job_not_found' });
    assert.deepEqual(await call('set_library_favourite', alice.authId, randomUUID(), true), { ok: false, error: 'job_not_found' });
    assert.deepEqual((await call('get_library_sync', bob.authId)).favourites, []);
    assert.equal((await one('SELECT count(*)::int AS n FROM public.library_favourites')).n, 0);

    // Newest first; a creation the owner deleted (ADR-0116) drops out of the list.
    const j1 = await newJob(alice.userId), j2 = await newJob(alice.userId);
    await call('set_library_favourite', alice.authId, j1, true);
    await c.query(`UPDATE public.library_favourites SET created_at = now() - interval '1 minute' WHERE job_id = $1`, [j1]);
    await call('set_library_favourite', alice.authId, j2, true);
    assert.deepEqual((await call('get_library_sync', alice.authId)).favourites, [j2, j1]);
    await c.query('UPDATE public.jobs SET deleted_at = now() WHERE id = $1', [j2]);
    assert.deepEqual((await call('get_library_sync', alice.authId)).favourites, [j1]);
    assert.deepEqual(await call('set_library_favourite', alice.authId, j2, true), { ok: false, error: 'job_not_found' });

    // The 201st star is refused (1 is already starred).
    for (let i = 0; i < 199; i++) await c.query('INSERT INTO public.library_favourites (user_id, job_id) VALUES ($1, $2)', [alice.userId, await newJob(alice.userId)]);
    assert.equal((await call('get_library_sync', alice.authId)).favourites.length, 200, 'the deleted creation\'s star does not count');
    assert.deepEqual(await call('set_library_favourite', alice.authId, await newJob(alice.userId), true), { ok: false, error: 'too_many_favourites' });

    // Draft: store, read back, replay keeps updated_at, replace changes it, 24 h life, clear.
    assert.deepEqual(await put(alice.authId, draft()), { ok: true });
    assert.equal((await call('get_library_sync', alice.authId)).draft.prompt, 'a red fox');
    const stamp = async () => (await one('SELECT updated_at FROM public.create_drafts WHERE user_id = $1', [alice.userId])).updated_at.getTime();
    const t1 = await stamp();
    await put(alice.authId, draft());
    assert.equal(await stamp(), t1, 'the same draft again changes nothing');
    await put(alice.authId, draft({ prompt: 'a blue fox' }));
    assert.equal((await call('get_library_sync', alice.authId)).draft.prompt, 'a blue fox');
    assert.equal((await call('get_library_sync', bob.authId)).draft, null, "one account never sees another account's draft");
    await c.query(`UPDATE public.create_drafts SET updated_at = now() - interval '25 hours' WHERE user_id = $1`, [alice.userId]);
    assert.equal((await call('get_library_sync', alice.authId)).draft, null, 'older than 24 hours reads as none');
    await put(alice.authId, draft());
    assert.deepEqual(await call('clear_create_draft', alice.authId), { ok: true });
    assert.equal((await call('get_library_sync', alice.authId)).draft, null);

    // Bad drafts are refused.
    for (const bad of [draft({ v: 2 }), draft({ modelId: 'bad id!' }), draft({ prompt: 'x'.repeat(30001) }), draft({ prompt: 5 }), [1], 'x']) {
        assert.deepEqual(await put(alice.authId, bad), { ok: false, error: 'invalid_draft' });
    }

    // ── 0628: a save or delete made from a stale revision is refused and the newer draft stays. ──
    const migration = await readFile(new URL('../packages/db/schema/supabase/0628_create_draft_revision.sql', import.meta.url), 'utf8');
    await c.query(migration); // replay changes nothing and does not fail
    const carol = await signUp();
    // The revision exactly as the Worker sees it: the JSON text, microseconds included.
    const read = async () => call('get_library_sync', carol.authId);
    const putIf = (prompt, base) => call('put_create_draft_if', carol.authId, JSON.stringify(draft({ prompt })), base);
    const clearIf = (base) => call('clear_create_draft_if', carol.authId, base);
    const conflict = { ok: false, error: 'draft_conflict' };

    const first = await putIf('one', null);
    assert.equal(first.ok, true);
    assert.equal(first.draft_updated_at, (await read()).draft_updated_at, 'the save answers the revision the read gives');
    assert.deepEqual(await putIf('two', null), conflict, 'expecting no draft, one exists');
    const second = await putIf('two', first.draft_updated_at);
    assert.equal(second.ok, true);
    assert.notEqual(second.draft_updated_at, first.draft_updated_at, 'every change is a new revision, even in one transaction');
    assert.deepEqual(await putIf('stale', first.draft_updated_at), conflict);
    assert.deepEqual(await clearIf(first.draft_updated_at), conflict);
    assert.deepEqual(await clearIf(null), conflict);
    assert.equal((await read()).draft.prompt, 'two', 'the newer draft is kept');
    // Replaying a save that already landed is a no-op, whatever base it carries.
    assert.deepEqual(await putIf('two', first.draft_updated_at), { ok: true, draft_updated_at: second.draft_updated_at });
    assert.equal((await read()).draft_updated_at, second.draft_updated_at);

    // A client with no revision still writes, and that write makes older revisions stale.
    assert.deepEqual(await put(carol.authId, draft({ prompt: 'from an old app' })), { ok: true });
    assert.deepEqual(await putIf('stale', second.draft_updated_at), conflict);

    // Delete with the current revision, then again: the replay is a no-op. An empty marker keeps the new revision.
    const current = (await read()).draft_updated_at;
    const cleared = await clearIf(current);
    assert.equal(cleared.ok, true);
    assert.notEqual(cleared.draft_updated_at, current);
    assert.deepEqual(await clearIf(current), cleared);
    assert.deepEqual((await read()).draft, {});
    assert.equal((await read()).draft_updated_at, cleared.draft_updated_at);
    // A save sent before the delete and replayed after it does not bring the words back.
    assert.deepEqual(await putIf('two', null), conflict);
    assert.deepEqual(await putIf('from an old app', current), conflict);
    // A save made from the cleared state lands.
    assert.equal((await putIf('three', cleared.draft_updated_at)).ok, true);

    // A draft past its 24 hours reads as none, so it neither blocks a save nor stays expired after one.
    await c.query(`UPDATE public.create_drafts SET updated_at = now() - interval '25 hours' WHERE user_id = $1`, [carol.userId]);
    assert.equal((await putIf('three', null)).ok, true);
    assert.equal((await read()).draft.prompt, 'three');
    await c.query(`UPDATE public.create_drafts SET updated_at = now() - interval '25 hours' WHERE user_id = $1`, [carol.userId]);
    assert.deepEqual(await clearIf(null), { ok: true, draft_updated_at: null });

    assert.deepEqual(await call('put_create_draft_if', carol.authId, JSON.stringify(draft({ v: 2 })), null), { ok: false, error: 'invalid_draft' });
    assert.deepEqual(await call('put_create_draft_if', randomUUID(), JSON.stringify(draft()), null), { ok: false, error: 'account_not_found' });
    assert.deepEqual(await call('clear_create_draft_if', randomUUID(), null), { ok: false, error: 'account_not_found' });

    // The browser roles hold nothing: not the tables, not the functions.
    for (const role of ['anon', 'authenticated']) {
        await refusedAs(role, 'SELECT * FROM public.library_favourites');
        await refusedAs(role, 'SELECT * FROM public.create_drafts');
        await refusedAs(role, 'SELECT public.get_library_sync($1)', [alice.authId]);
        await refusedAs(role, 'SELECT public.set_library_favourite($1, $2, true)', [alice.authId, aJob]);
        await refusedAs(role, 'SELECT public.put_create_draft($1, $2::jsonb)', [alice.authId, JSON.stringify(draft())]);
        await refusedAs(role, 'SELECT public.clear_create_draft($1)', [alice.authId]);
        await refusedAs(role, 'SELECT public.put_create_draft_if($1, $2::jsonb, NULL)', [alice.authId, JSON.stringify(draft())]);
        await refusedAs(role, 'SELECT public.clear_create_draft_if($1, NULL)', [alice.authId]);
    }
    for (const fn of ['put_create_draft_if(text,jsonb,timestamptz)', 'clear_create_draft_if(text,timestamptz)']) {
        assert.equal((await one(`SELECT has_function_privilege('service_role', $1, 'EXECUTE') AS ok`, [`public.${fn}`])).ok, true, fn);
    }
    for (const table of ['library_favourites', 'create_drafts']) {
        assert.equal((await one(`SELECT relrowsecurity AS r, relforcerowsecurity AS f FROM pg_class WHERE oid = $1::regclass`, [`public.${table}`])).f, true, table);
    }

    // Account deletion removes both in the same transaction.
    await put(bob.authId, draft());
    await call('set_library_favourite', bob.authId, bJob, true);
    await c.query('UPDATE public.users SET deleted_at = now() WHERE id = $1', [bob.userId]);
    assert.equal((await one('SELECT count(*)::int AS n FROM public.library_favourites WHERE user_id = $1', [bob.userId])).n, 0);
    assert.equal((await one('SELECT count(*)::int AS n FROM public.create_drafts WHERE user_id = $1', [bob.userId])).n, 0);

    // The telemetry allowlist admits the three routes and keeps the earlier ones.
    for (const p of ['/api/v1/library-sync', '/api/v1/library-sync/favourites', '/api/v1/library-sync/draft', '/api/v1/first-goal', '/app/photo-studio']) {
        assert.equal((await one('SELECT public.telemetry_path_allowed($1) AS ok', [p])).ok, true, p);
    }
    // 0614 restores Photo Studio; Video Enhance remains retired by 0575.
    assert.equal((await one('SELECT public.telemetry_path_allowed($1) AS ok', ['/app/enhance'])).ok, false, '/app/enhance');
    assert.equal((await one('SELECT public.telemetry_path_allowed($1) AS ok', ['/api/v1/library-sync/other'])).ok, false);

    // Ledger and balances are untouched.
    assert.deepEqual(await q('SELECT * FROM public.reconcile_balances()'), []);
    console.log('library sync: ok');
} finally {
    await c.query('ROLLBACK');
    await c.end();
}
