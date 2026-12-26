#!/usr/bin/env node
// Every administrator function the gateway can reach follows the ADR-0318 role matrix and refuses a frozen administrator (ADR-0410).
// Disposable local PostgreSQL only. The race fixtures are committed and audit rows retained.
// Lock waits are observed through pg_stat_activity, never inferred from a delay.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw Error('isolated database required');
const [a, b, c] = [1, 2, 3].map(() => new pg.Client({ connectionString: url }));
for (const client of [a, b, c]) {
    await client.connect();
    await client.query("SET statement_timeout='60s'; SET lock_timeout='50s'");
}
// Earlier scripts on this database replay older migrations, which put back the functions 0748 changes. Applying it again is a no-op.
// 0755 follows: it holds the current role matrix and ops_metrics_24h.
for (const name of ['0748_admin_role_matrix_everywhere', '0755_admin_platform_overview']) {
    await a.query(await readFile(new URL(`../packages/db/schema/supabase/${name}.sql`, import.meta.url), 'utf8'));
}
const one = async (client, sql, args = []) => (await client.query(sql, args)).rows[0];
const ROLES = ['owner', 'finance', 'support', 'moderator', 'viewer'];
const NOBODY = randomUUID();
const key = () => `matrix-${randomUUID()}`;
const mfa = () => Math.floor(Date.now() / 1000);

async function person(role) {
    const auth = randomUUID();
    await a.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@test.invalid`]);
    const { id } = await one(a, 'UPDATE public.users SET is_admin=$2 WHERE auth_id=$1 RETURNING id', [auth, role !== undefined]);
    if (role) await a.query('INSERT INTO public.admin_roles(user_id,role) VALUES($1,$2)', [id, role]);
    return { auth, id };
}
async function image(user, held = false) {
    const id = randomUUID(), r2 = `matrix/${id}.png`;
    await a.query("INSERT INTO public.jobs(id,user_id,idempotency_key,model_id,credits,state,inputs) VALUES($1::uuid,$2,$1::text,'test-model',1,'STORED','{}')", [id, user.id]);
    await a.query("INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,held_at) VALUES($1,$2,'image/png',100,CASE WHEN $3 THEN now() END)", [id, r2, held]);
    return { id, r2 };
}
const call = async (client, name, args) => {
    const holes = args.map((_, i) => `$${i + 1}`).join(',');
    return (await one(client, `SELECT public.${name}(${holes}) AS value`, args)).value;
};
const settle = (promise) => {
    const state = { done: false };
    state.finished = promise.then((value) => { state.value = value; }, (error) => { state.error = error; }).finally(() => { state.done = true; });
    return state;
};
async function waitForLock(client, state) {
    const { pid } = client.backend, deadline = Date.now() + 45_000;
    while (!state.done) {
        const row = await one(watcher, 'SELECT cardinality(pg_blocking_pids($1)) AS blockers', [pid]);
        if (row.blockers > 0) return;
        assert.ok(Date.now() < deadline, 'neither completed nor reached a lock wait');
    }
    assert.fail(`expected a lock wait; value=${JSON.stringify(state.value)} error=${state.error?.message}`);
}
const watcher = new pg.Client({ connectionString: url });
await watcher.connect();
for (const client of [b, c]) client.backend = await one(client, 'SELECT pg_backend_pid() AS pid');

try {
    const victim = await person();
    const strike = await image(victim), escalated = await image(victim), heldJob = await image(victim, true);
    const owner = await person('owner');
    const takedown = await call(a, 'record_content_violation', [owner.auth, victim.id, strike.id, 'takedown', 'test takedown', key()]);
    assert.equal(takedown.ok, true);
    const appeal = randomUUID();
    await a.query("INSERT INTO public.content_appeals(id,user_id,action_id,statement) VALUES($1,$2,$3,'test appeal statement')", [appeal, victim.id, takedown.action_id]);
    const escalation = await call(a, 'record_csam_escalation', [owner.auth, victim.id, escalated.id, 'test escalation', key()]);
    assert.equal(escalation.preserved, 1);

    // Function -> [roles allowed, arguments after p_auth_id, writes]. Arguments are valid enough to reach the last check.
    const month = new Date().toISOString().slice(0, 8) + '01';
    const review = (action, extra = {}) => JSON.stringify({ action, id: NOBODY, reason: 'test reason', ...extra });
    const REPORTS = ['owner', 'moderator'];
    const matrix = {
        release_evidence_hold: [['owner'], () => [escalation.action_id, 'test release'], true],
        release_content_hold: [REPORTS, () => [heldJob.id, 'test release'], true],
        admin_held_asset: [REPORTS, () => [heldJob.id], true],
        resolve_content_report: [REPORTS, () => [NOBODY, 'test resolution'], true],
        disarm_content_scan_monitor: [['owner'], () => ['test disarm'], true],
        list_content_reports: [REPORTS, () => ['open', 5]],
        list_content_violations: [REPORTS, () => [null, 5]],
        record_content_violation: [REPORTS, () => [victim.id, null, 'warning', 'test warning', key()], true],
        record_csam_escalation: [REPORTS, () => [victim.id, heldJob.id, 'test escalation', key()], true],
        list_content_appeals: [REPORTS, () => ['open', 5]],
        decide_content_appeal: [REPORTS, () => [appeal, 'rejected', 'test decision', key()], true],
        music_comment_review_list: [REPORTS, () => []],
        music_song_report_list: [REPORTS, () => []],
        music_album_report_list: [REPORTS, () => []],
        music_comment_review: [REPORTS, () => [key(), review('resolve_report')], true],
        music_song_report_resolve: [REPORTS, () => [key(), review('resolve_song_report')], true],
        music_album_report_resolve: [REPORTS, () => [key(), review('resolve_album_report', { decision: 'takedown' })], true],
        operator_cinema_earnings: [REPORTS, () => [month]],
        admin_lookup_user: [['owner', 'support', 'viewer', 'moderator'], () => [null, victim.id, null]],
        admin_user_ledger: [['owner', 'support', 'viewer'], () => [victim.id, 5]],
        admin_webhook_deliveries: [['owner', 'viewer'], () => [24, 5]],
        ops_metrics_24h: [['owner', 'finance', 'viewer'], () => []],
        admin_security_alerts: [['owner'], () => [null, 5]],
        admin_security_alert_set_status: [['owner'], () => [NOBODY, 'resolved', null], true],
        begin_cinema_operator_action: [['owner'], () => ['aal2', mfa(), NOBODY, 'reverse_unlocks', NOBODY, 'test reversal', NOBODY], true],
        complete_cinema_operator_refund: [['owner'], () => ['aal2', mfa(), NOBODY, 're_test', 100, NOBODY]],
    };
    // Cinema operator functions answer a value instead of raising.
    const refusal = async (client, name, actor) => {
        try {
            const value = await call(client, name, [actor.auth, ...matrix[name][1]()]);
            return value?.error === 'not_authorized' ? 'not_authorized' : null;
        } catch (error) {
            if (error.code !== '42501') throw error;
            return error.message;
        }
    };
    const rolledBack = async (work) => {
        await a.query('BEGIN');
        try { return await work(); } finally { await a.query('ROLLBACK'); }
    };

    const actors = {};
    for (const role of ROLES) actors[role] = await person(role);
    const unassigned = await person(null), customer = await person(), frozen = await person('owner'), deleted = await person('owner');
    await a.query("SELECT public.freeze_account($1,'test freeze',NULL)", [frozen.id]);
    await a.query('UPDATE public.users SET deleted_at=now() WHERE id=$1', [deleted.id]);

    const problems = [];
    const expect = (label, actual, expected) => { if (!expected.includes(actual)) problems.push(`${label}: ${actual ?? 'allowed'}, expected ${expected.map((e) => e ?? 'allowed').join(' or ')}`); };
    for (const [name, [allowed]] of Object.entries(matrix)) {
        const cinema = name.includes('cinema_operator');
        for (const role of ROLES) {
            expect(`${name} as ${role}`, await rolledBack(() => refusal(a, name, actors[role])),
                allowed.includes(role) ? [null] : [cinema ? 'not_authorized' : 'permission_denied']);
        }
        expect(`${name} without a role`, await rolledBack(() => refusal(a, name, unassigned)), [cinema ? 'not_authorized' : 'permission_denied']);
        for (const [label, actor] of Object.entries({ 'a customer': customer, 'a frozen owner': frozen, 'a deleted owner': deleted })) {
            expect(`${name} as ${label}`, await rolledBack(() => refusal(a, name, actor)), [cinema ? 'not_authorized' : 'not_admin']);
        }
    }
    assert.deepEqual(problems, []);
    console.log(`PASS matrix: ${Object.keys(matrix).length} functions, ${ROLES.length} roles, no role, customer, frozen and deleted owner`);

    // The Endpoints page shares this function for per-source totals only.
    await rolledBack(async () => {
        await a.query("INSERT INTO public.webhook_deliveries(source,outcome,http_status,error) VALUES('fal','failed',500,'test')");
        const seen = await call(a, 'admin_webhook_deliveries', [actors.viewer.auth, 24, 5]);
        assert.ok(seen.by_source.length > 0);
        assert.deepEqual([seen.failures, seen.stuck_events], [[], []]);
        assert.ok((await call(a, 'admin_webhook_deliveries', [actors.owner.auth, 24, 5])).failures.length > 0);
    });
    console.log('PASS webhook detail: the endpoints permission sees totals only');

    // A new function that checks is_admin alone fails here. admin_permissions tells a caller their own role and nothing else.
    const { rows: unguarded } = await a.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
        AND p.prosrc ~ '\\mis_admin\\M' AND has_function_privilege('service_role',p.oid,'EXECUTE')
        AND p.prosrc !~ 'admin_(require_permission|has_permission|lock_permission|lock_mutation|role_permissions)' ORDER BY 1`);
    assert.deepEqual(unguarded.map((r) => r.proname), []);
    console.log('PASS inventory: no callable function checks is_admin without a role');

    // Cinema administrators are appointed by membership, not by an administrator role (ADR-0049). A closed account is still refused.
    const cinemaCalls = {
        list_cinema_creator_applications: () => [],
        list_cinema_submissions: () => [],
        list_cinema_voting_review: () => [],
        list_cinema_comment_review: () => [],
        list_cinema_ranking_review: () => [],
        list_cinema_story_polls_review: () => [],
        manage_cinema_voting: () => [randomUUID(), '{}', randomUUID()],
        manage_cinema_comments: () => [randomUUID(), '{}', randomUUID()],
        manage_cinema_rankings: () => [randomUUID(), '{}', randomUUID()],
        manage_cinema_story_polls: () => [randomUUID(), '{}', randomUUID()],
        review_cinema_creator: () => [randomUUID(), NOBODY, 'rejected', 'test reason', randomUUID()],
        review_cinema_submission: () => [randomUUID(), NOBODY, 'rejected', 'test reason', null, randomUUID()],
        review_cinema_submission_safe: () => [randomUUID(), NOBODY, 'rejected', 'test reason', null, randomUUID()],
        suspend_cinema_title: () => [randomUUID(), NOBODY, 'test reason', randomUUID()],
    };
    const cinemaRefused = async (client, name, member) =>
        (await call(client, name, [member.auth, 'aal2', mfa(), ...cinemaCalls[name]()]))?.error === 'not_authorized';
    const member = async (role = 'administrator') => {
        const who = await person();
        await a.query("INSERT INTO public.cinema_memberships(user_id,role,account_status) VALUES($1,$2,'active')", [who.id, role]);
        return who;
    };
    const cinemaAdmin = await member(), cinemaViewer = await member('viewer'), cinemaFrozen = await member(), cinemaDeleted = await member();
    await a.query("SELECT public.freeze_account($1,'test freeze',NULL)", [cinemaFrozen.id]);
    await a.query('UPDATE public.users SET deleted_at=now() WHERE id=$1', [cinemaDeleted.id]);
    const cinemaProblems = [];
    for (const name of Object.keys(cinemaCalls)) {
        for (const [label, who, expected] of [['active', cinemaAdmin, false], ['viewer', cinemaViewer, true], ['frozen', cinemaFrozen, true], ['deleted', cinemaDeleted, true]]) {
            if (await rolledBack(() => cinemaRefused(a, name, who)) !== expected) cinemaProblems.push(`${name} as ${label}: ${expected ? 'allowed' : 'refused'}`);
        }
    }
    assert.deepEqual(cinemaProblems, []);
    const { rows: openCinema } = await a.query(`SELECT p.proname FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
        AND p.prosrc ~ 'role\\s*=\\s*''administrator''' AND has_function_privilege('service_role',p.oid,'EXECUTE')
        AND NOT (p.prosrc ~ 'frozen_at' AND p.prosrc ~ 'deleted_at') AND p.prosrc !~ 'cinema_community_admin\\(' ORDER BY 1`);
    assert.deepEqual(openCinema.map((r) => r.proname), []);
    for (const name of ['review_cinema_creator', 'review_cinema_submission', 'review_cinema_submission_safe', 'suspend_cinema_title']) {
        const who = await member();
        await a.query('BEGIN');
        await a.query("SELECT public.freeze_account($1,'test freeze',NULL)", [who.id]);
        const state = settle(cinemaRefused(b, name, who));
        await waitForLock(b, state);
        await a.query('COMMIT');
        await state.finished;
        assert.deepEqual([state.error, state.value], [undefined, true], `${name} during a freeze`);
    }
    console.log(`PASS Cinema administrators: ${Object.keys(cinemaCalls).length} functions refuse a viewer, a frozen and a deleted one; a freeze during the wait is seen`);

    // The panel must not show a closed account its old sections.
    for (const actor of [frozen, deleted]) {
        await assert.rejects(call(a, 'admin_permissions', [actor.auth]), (e) => e.code === '42501' && e.message === 'not_admin');
    }
    console.log('PASS admin_permissions: closed accounts refused');

    // A refused release leaves the evidence and the reap queue alone; an owner's goes through.
    const evidence = () => one(a, `SELECT (SELECT count(*)::int FROM public.evidence_holds WHERE action_id=$1 AND released_at IS NULL) AS held,
        (SELECT count(*)::int FROM public.asset_reap_queue WHERE r2_key=$2) AS queued`, [escalation.action_id, escalated.r2]);
    for (const role of ROLES.filter((r) => r !== 'owner')) {
        assert.equal(await refusal(a, 'release_evidence_hold', actors[role]), 'permission_denied');
    }
    assert.equal(await refusal(a, 'release_evidence_hold', frozen), 'not_admin');
    assert.deepEqual(await evidence(), { held: 1, queued: 0 });
    await rolledBack(async () => {
        assert.equal((await call(a, 'release_evidence_hold', [actors.owner.auth, escalation.action_id, 'test release'])).released, 1);
        assert.deepEqual(await evidence(), { held: 0, queued: 1 });
    });
    console.log('PASS evidence: refusals keep the hold, an owner releases it');

    // A demotion or freeze that commits while a call waits is seen, for every function that writes.
    const writers = Object.entries(matrix).filter(([, [, , writes]]) => writes).map(([name]) => name);
    const changes = {
        demotion: [(who) => a.query("UPDATE public.admin_roles SET role='viewer' WHERE user_id=$1", [who.id]), 'permission_denied'],
        revocation: [(who) => a.query('DELETE FROM public.admin_roles WHERE user_id=$1', [who.id]), 'permission_denied'],
        freeze: [(who) => a.query("SELECT public.freeze_account($1,'test freeze',NULL)", [who.id]), 'not_admin'],
    };
    for (const name of writers) {
        for (const [label, [change, expected]] of Object.entries(changes)) {
            const actor = await person('owner');
            await a.query('BEGIN');
            await change(actor);
            const state = settle(refusal(b, name, actor));
            await waitForLock(b, state);
            await a.query('COMMIT');
            await state.finished;
            assert.equal(state.error, undefined, `${name} ${label}: ${state.error?.message}`);
            assert.equal(state.value, expected, `${name} during a ${label}`);
        }
    }
    assert.deepEqual(await evidence(), { held: 1, queued: 0 });
    console.log(`PASS races: ${writers.length} writers refuse a demotion, revocation or freeze committed during the wait`);

    // Once past the check, the role cannot change until the call ends, however long its own target lock takes.
    const actor = await person('moderator');
    await a.query('BEGIN');
    await a.query('SELECT 1 FROM public.assets WHERE job_id=$1 FOR UPDATE', [heldJob.id]);
    const release = settle(refusal(b, 'release_content_hold', actor));
    await waitForLock(b, release);
    const demote = settle(c.query("UPDATE public.admin_roles SET role='viewer' WHERE user_id=$1", [actor.id]));
    await waitForLock(c, demote);
    await a.query('COMMIT');
    await Promise.all([release.finished, demote.finished]);
    assert.deepEqual([release.error, release.value, demote.error], [undefined, null, undefined]);
    console.log('PASS ordering: a demotion waits for a call that already passed the check');
    // Two administrators sanctioning each other take the same balance locks first.
    for (let i = 0; i < 10; i++) {
        const [x, y] = [await person('owner'), await person('owner')];
        const warn = (client, from, to) => call(client, 'record_content_violation', [from.auth, to.id, null, 'warning', 'test warning', key()]);
        for (const r of await Promise.all([warn(b, x, y), warn(c, y, x)])) assert.equal(r.ok, true);
    }
    console.log('PASS lock order: 10 mutual sanctions, no deadlock');
} finally {
    await a.query('ROLLBACK').catch(() => {});
    await Promise.all([a, b, c, watcher].map((client) => client.end()));
}
