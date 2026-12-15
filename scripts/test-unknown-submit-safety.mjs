#!/usr/bin/env node
// 0688 / ADR-0401: what settle must never touch, two connections at once, rights, account deletion,
// privacy export, retention, installation and rollback. Disposable replay DB only: the last checks
// remove and reinstall the migration.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
    EXPIRED, MIGRATION, UNKNOWN, age, alerts, balance, blocked, check, connect, fal, finish, guideSql, held, job, later, music, one, picture,
    policy, q, record, refunded, refunds, release, settle, setup, sounds, status, user, val,
} from './lib/unknown-submit-fixtures.mjs';

const migration = await readFile(MIGRATION, 'utf8').catch(() => 'SELECT 1/0');
const spend = (u) => q('SELECT * FROM public.provider_spend_reservations WHERE user_id=$1 ORDER BY effect_key', [u.id]);
const SWEEP = 'SELECT public.sweep_stuck_jobs(15,120,$1) AS r';
/** Insert a row of a special flow without building the whole flow around it. */
async function plant(sql, args) {
    const c = await connect();
    try { await c.query('SET session_replication_role=replica'); await c.query(sql, args); } finally { await c.end(); }
}
/** Two open transactions; `run` gets both, and neither stays open after a failure. */
async function pair(run) {
    const a = await connect(), b = await connect();
    try { await run(a, b); } finally { await a.end(); await b.end(); }
}
async function apply(sql) {
    const c = await connect();
    try { await c.query(sql); } finally { await c.end(); }
}
const defs = () => val(`SELECT jsonb_object_agg(p.oid::regprocedure::text,md5(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''))) FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.prokind='f' AND p.prolang IN (SELECT oid FROM pg_language WHERE lanname IN ('sql','plpgsql'))`);

await setup();
await q('CREATE TABLE IF NOT EXISTS auth.mfa_factors(user_id uuid,factor_type text,status text)');
try {
    await check('21 jobs with their own flow stay exactly as they are', async () => {
        await q('SELECT public.sweep_stuck_jobs(0,120,100000)'); // leftovers of earlier files, counted below
        const kinds = {
            video: (id) => q("INSERT INTO public.music_video_dispatch(job_id,endpoint,payload,state,resolved_at) VALUES($1,'crun:google/veo3-1-lite-t2v','{}','UNKNOWN',now()-interval '100 minutes')", [id]),
            join: (id, u) => plant('INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key,join_job_id) VALUES($1,$2,$3,$4)', [u.id, randomUUID(), `join.${randomUUID()}`, id]),
            lip_sync: (id) => q("INSERT INTO public.music_video_lip_sync_dispatch(job_id,state,updated_at) VALUES($1,'UNKNOWN',now()-interval '100 minutes')", [id]),
            editor: (id, u) => plant(`INSERT INTO public.editor_manual_commit_operations(actor_id,user_id,project_id,request_key,revision,source_fingerprint,source_hashes,job_id,credits)
                VALUES($1,$1,$2,$3,1,repeat('a',64),'[]',$4,5)`, [u.id, randomUUID(), `commit.${randomUUID()}`, id]),
            speech: (id) => q(`UPDATE public.jobs SET inputs='{"kind":"speech_analysis"}' WHERE id=$1`, [id]),
            chat: (id) => q(`UPDATE public.jobs SET inputs='{"kind":"chat"}' WHERE id=$1`, [id]),
            editor_ai: (id) => q(`UPDATE public.jobs SET inputs='{"kind":"editor_ai_edit"}' WHERE id=$1`, [id]),
            unreserved: (id, u) => q('DELETE FROM public.provider_spend_reservations WHERE user_id=$1', [u.id]),
        };
        const jobs = {}, users = {}, before = {};
        for (const [kind, make] of Object.entries(kinds)) {
            users[kind] = await user(); jobs[kind] = await sounds(users[kind], { marked: 100 }); await make(jobs[kind], users[kind]);
        }
        users.fal = await user(); jobs.fal = (await fal(users.fal, { marked: 100 })).id; await kinds.unreserved(jobs.fal, users.fal);
        for (const kind of Object.keys(jobs)) before[kind] = [await picture(jobs[kind]), await spend(users[kind])];
        const good = await sounds(await user());
        assert.equal((await settle()).settled, 1); await refunded(good);
        for (const kind of Object.keys(jobs)) {
            // The second look, under the lock, refuses them too.
            assert.equal(await val('SELECT private.settle_one_unknown_submit($1,15,5)', [jobs[kind]]), 'skipped', kind);
            assert.deepEqual([await picture(jobs[kind]), await spend(users[kind])], before[kind], kind);
            assert.equal(await record(jobs[kind]), undefined, kind);
        }
        assert.equal((await val('SELECT public.sweep_stuck_jobs()')).refunded, 2); // the two without a reservation, as today
        for (const kind of ['unreserved', 'fal']) assert.equal((await job(jobs[kind])).state, 'REFUNDED');
        await held(jobs.chat); await held(jobs.video);
        await q('DELETE FROM public.music_video_requests WHERE join_job_id=$1', [jobs.join]);
        await q('DELETE FROM public.editor_manual_commit_operations WHERE job_id=$1', [jobs.editor]);
    });
    await check('21 a song without a reservation is settled: the normal sweep never would', async () => {
        const u = await user(), s = await music(u); await q('DELETE FROM public.provider_spend_reservations WHERE user_id=$1', [u.id]);
        await q('SELECT public.sweep_stuck_jobs()'); await held(s.jobs[0]);
        await settle(); await refunded(s.jobs[0], { reason: 'refund:crun_unknown_reconciled' });
    });
    await check('22 every other job state, and a paid job without the mark, stay as they are', async () => {
        for (const [state, code, handle] of [['SUBMITTED', UNKNOWN], ['SUCCEEDED', UNKNOWN], ['STORED', UNKNOWN], ['FAILED', UNKNOWN], ['REFUNDED', UNKNOWN],
            ['DEBITED', null], ['DEBITED', 'provider_submit_failed'], ['DEBITED', EXPIRED], ['DEBITED', UNKNOWN, 'task-9']]) {
            const id = await sounds(await user(), { marked: 100 });
            await q('UPDATE public.jobs SET state=$2,error_code=$3,provider_job_id=$4 WHERE id=$1', [id, state, code, handle ?? null]);
            const before = await picture(id), run = await settle();
            assert.deepEqual([run.settled, run.held, run.failed, run.busy], [0, 0, 0, 0], state);
            assert.equal(await picture(id), before, `${state} ${code}`);
        }
    });
    await check('23 the migration changes two existing functions, one line each', async () => {
        const named = [...migration.matchAll(/FUNCTION (?:public|private)\.(\w+)\s*\([^;]*?\)\s*RETURNS/g)].map((m) => m[1]).sort();
        assert.deepEqual(named, ['delete_user_job', 'job_submitted', 'prune_unknown_submit_settlements', 'release_unknown_submit', 'settle_one_unknown_submit',
            'settle_unknown_submits', 'unknown_jobs_status', 'unknown_submit_append_only', 'unknown_submit_due', 'unknown_submit_late', 'unknown_submit_policy_log', 'unknown_submit_policy_stamp']);
        for (const [name, file, added] of [
            ['job_submitted', '0007_job_state_transitions.sql', ["        error_code = CASE WHEN error_code = 'provider_outcome_unknown' THEN NULL ELSE error_code END,"]],
            ['delete_user_job', '0643_music_video_redo.sql', ["      AND d.state NOT IN ('CLOSED','ACCEPTED','REJECTED')",
                "      AND NOT (d.state='UNKNOWN' AND v_job.state='REFUNDED' AND v_job.error_code='provider_outcome_expired'))"]]]) {
            const body = (text) => text.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$\\$;`))[0].split('\n');
            const old = body(await readFile(new URL(`../packages/db/schema/supabase/${file}`, import.meta.url), 'utf8')), now = body(migration);
            assert.deepEqual(now.filter((l) => !old.includes(l)), added, name);
            assert.deepEqual(old.filter((l) => !now.includes(l)), name === 'job_submitted' ? [] : ["      AND d.state NOT IN ('CLOSED','ACCEPTED','REJECTED'))"], name);
        }
        assert.ok(await val("SELECT to_regprocedure('public.settle_unknown_submits()') IS NOT NULL"), '0688 is not installed');
        const before = await defs(); await apply(migration); assert.deepEqual(await defs(), before);
    });
    await check('24 task found and settle at the same moment, in both orders: one result', async () => {
        const makers = [
            async () => { const id = await sounds(await user()); return { id, sql: "SELECT public.job_submitted($1,'crun','task-5') AS r", args: [id] }; },
            async () => { const f = await fal(await user()); return { id: f.id, sql: "SELECT public.record_fal_dispatch($1,$2,'ACCEPTED','task-5') AS r", args: [f.id, f.token] }; },
            async () => { const s = await music(await user()); return { id: s.jobs[0], sql: "SELECT public.reconcile_crun_dispatch_unknown($1,$2,'ACCEPTED','task-5') AS r", args: [s.jobs[0], s.tokens[0]] }; }];
        for (const make of makers) {
            const a1 = await make();
            await pair(async (a, b) => { // found first
                await a.query('BEGIN'); assert.equal((await a.query(a1.sql, a1.args)).rows[0].r.ok, true);
                const run = (await b.query('SELECT public.settle_unknown_submits() AS r')).rows[0].r;
                assert.deepEqual([run.settled, run.failed, run.busy], [0, 0, 1]);
                await a.query('COMMIT');
            });
            await q('SELECT public.recover_fal_dispatch(25)'); await settle();
            assert.equal((await job(a1.id)).state, 'SUBMITTED'); assert.equal((await refunds(a1.id)).length, 0);
            const a2 = await make();
            await pair(async (a, b) => { // settle first
                await a.query('BEGIN'); assert.equal((await a.query('SELECT public.settle_unknown_submits() AS r')).rows[0].r.settled, 1);
                const late = later(b, a2.sql, a2.args); await blocked(b.processID); await a.query('COMMIT'); await late;
            });
            await q('SELECT public.recover_fal_dispatch(25)'); await settle();
            assert.deepEqual([(await job(a2.id)).state, (await job(a2.id)).provider_job_id], ['REFUNDED', null]); assert.equal((await refunds(a2.id)).length, 1);
        }
    });
    await check('25 settle gives way to the normal sweep, and nothing is lost or doubled', async () => {
        await q('SELECT public.sweep_stuck_jobs()'); // leftovers of earlier checks
        const x = await user(), y = await user(), start = [await balance(x), await balance(y)];
        const stuck = async (u, marked) => { const id = await sounds(u, { marked }); await q('UPDATE public.jobs SET error_code=NULL WHERE id=$1', [id]); return id; };
        const sweepX = await stuck(x, 90), sweepY = await stuck(y, 80), lostY = await sounds(y, { marked: 70 }), lostX = await sounds(x, { marked: 60 });
        await pair(async (a, b) => {
            await a.query('BEGIN'); assert.equal((await a.query(SWEEP, [1])).rows[0].r.refunded, 1); // holds the balance of x
            const run = later(b, 'SELECT public.settle_unknown_submits() AS r'); await blocked(b.processID); // holds y, wants x
            const rest = (await a.query(SWEEP, [1])).rows[0].r; assert.equal(rest.refunded, 1); // wants y, gets it
            await a.query('COMMIT');
            const r = (await run).rows[0].r; assert.deepEqual([r.settled, r.busy, r.failed], [1, 1, 0]);
        });
        assert.equal(await record(lostX), undefined); await settle();
        await refunded(lostX); await refunded(lostY);
        for (const id of [sweepX, sweepY]) { assert.equal((await job(id)).state, 'REFUNDED'); assert.equal((await refunds(id)).length, 1); }
        assert.deepEqual([await balance(x), await balance(y)], start);
    });
    await check('25 settle ends its own wait, also when nobody waits for it', async () => {
        const u = await user(), id = await sounds(u);
        await pair(async (a, b) => {
            await a.query('BEGIN'); await a.query('SELECT 1 FROM public.credit_balances WHERE user_id=$1 FOR UPDATE', [u.id]);
            await b.query("SET statement_timeout='5s'");
            const r = (await b.query('SELECT public.settle_unknown_submits() AS r')).rows[0].r; assert.deepEqual([r.settled, r.busy, r.failed], [0, 1, 0]);
            await a.query('COMMIT');
        });
        await settle(); await refunded(id);
    });
    await check('the second look, under the lock, checks the waiting time again', async () => {
        const id = await sounds(await user(), { marked: 5 }), before = await picture(id);
        assert.equal(await val('SELECT private.settle_one_unknown_submit($1,15,5)', [id]), 'skipped'); assert.equal(await picture(id), before);
    });
    await check('26 a second run at the same time ends at once', async () => {
        const id = await sounds(await user());
        await pair(async (a, b) => {
            await a.query('BEGIN'); await a.query('SELECT public.settle_unknown_submits()');
            assert.deepEqual((await b.query('SELECT public.settle_unknown_submits() AS r')).rows[0].r, { ok: true, state: 'busy' });
            await a.query('COMMIT');
        });
        await refunded(id);
    });
    await check('29 the search reads only unknown jobs', async () => {
        const u = await user(); await sounds(u, { marked: 1 });
        // Many open jobs of the ordinary kind: an index on the state alone would read them all.
        await plant("INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,inputs,state) SELECT $1,'bulk.'||g,'suno-sounds',4,'{}','DEBITED' FROM generate_series(1,5000) g", [u.id]);
        await q('ANALYZE public.jobs');
        const plan = (await q('EXPLAIN SELECT * FROM private.unknown_submit_jobs')).map((r) => r['QUERY PLAN']).join('\n');
        await plant("DELETE FROM public.jobs WHERE user_id=$1 AND idempotency_key LIKE 'bulk.%'", [u.id]);
        assert.match(plan, /jobs_unknown_submit_idx/); assert.doesNotMatch(plan, /Seq Scan on jobs/);
    });
    await check('30 off or without settings: heartbeat only; off during the wait: no refund', async () => {
        const id = await sounds(await user(), { marked: 10 });
        for (const off of [() => policy({ enabled: false }), () => q('DELETE FROM public.unknown_submit_policy')]) {
            await off(); await age(id, 30); await q("UPDATE public.unknown_submit_heartbeat SET beat_at=now()-interval '1 hour'");
            const before = await picture(id); assert.deepEqual(await settle(), { ok: true, state: 'off' });
            assert.equal(await picture(id), before); assert.equal(await record(id), undefined); assert.deepEqual(await alerts(), []);
            assert.ok(await val("SELECT beat_at>now()-interval '1 minute' FROM public.unknown_submit_heartbeat"));
        }
    });
    await check('39 browser and server roles are refused everywhere except the status words', async () => {
        const tables = ['public.unknown_submit_policy', 'public.unknown_submit_settlements', 'public.unknown_submit_heartbeat', 'private.unknown_submit_change_log'];
        assert.equal(await val('SELECT count(*)::int FROM pg_class WHERE oid=ANY($1::regclass[]) AND relrowsecurity AND relforcerowsecurity', [tables]), 4);
        const statements = [...[...tables, 'private.unknown_submit_jobs'].map((t) => `SELECT * FROM ${t}`),
            ...tables.flatMap((t) => [`DELETE FROM ${t}`, `INSERT INTO ${t} DEFAULT VALUES`, `TRUNCATE ${t}`]),
            'UPDATE public.unknown_submit_policy SET enabled=true', 'UPDATE public.unknown_submit_settlements SET staff_hold_at=NULL',
            'SELECT public.settle_unknown_submits()', "SELECT public.release_unknown_submit(gen_random_uuid(),'Alex','approved_exception',gen_random_uuid())",
            'SELECT public.prune_unknown_submit_settlements()', 'SELECT private.settle_one_unknown_submit(gen_random_uuid(),15,5)'];
        const c = await connect();
        try {
            for (const role of ['anon', 'authenticated', 'service_role']) {
                await c.query(`SET ROLE ${role}`);
                for (const sql of statements) await assert.rejects(c.query(sql), (e) => e.code === '42501', `${role}: ${sql}`);
                const ask = c.query('SELECT public.unknown_jobs_status() AS r');
                if (role === 'authenticated') await assert.rejects(ask, (e) => e.code === '42501');
                else assert.deepEqual(Object.keys((await ask).rows[0].r).sort(), ['reason', 'status']);
                for (const name of ['job_submitted(uuid,text,text)', 'delete_user_job(text,uuid)']) {
                    assert.equal(await val('SELECT has_function_privilege($1,$2,$3)', [role, `public.${name}`, 'EXECUTE']), role === 'service_role', `${role} ${name}`);
                }
                await c.query('RESET ROLE');
            }
        } finally { await c.end(); }
    });
    await check('answer 2: an open unknown job blocks account deletion; afterwards the record stays, without personal data', async () => {
        const u = await user(), id = await sounds(u, { inputs: { prompt: 'private words' } }), prepare = () => val('SELECT public.prepare_account_deletion($1)', [u.auth]);
        assert.deepEqual((await prepare()).blockers, ['generation_in_progress']);
        await q("INSERT INTO public.unknown_submit_settlements(job_id,user_id,kind,staff_hold_at) VALUES($1,$2,'generic',now())", [id, u.id]);
        assert.deepEqual((await prepare()).blockers, ['generation_in_progress']);
        assert.equal((await release(id)).ok, true); await settle(); await refunded(id, { by: 'staff' });
        const kept = await record(id), paid = await balance(u), entries = await q('SELECT * FROM public.ledger_entries WHERE user_id=$1 ORDER BY id', [u.id]);
        const ready = await prepare(); assert.equal(ready.eligible, true);
        assert.equal((await val('SELECT public.erase_account($1,$2)', [u.auth, ready.confirmation_token])).ok, true);
        assert.ok(await val('SELECT deleted_at FROM public.users WHERE id=$1', [u.id]));
        assert.deepEqual(await record(id), kept); assert.equal(await balance(u), paid);
        assert.deepEqual(await q('SELECT * FROM public.ledger_entries WHERE user_id=$1 ORDER BY id', [u.id]), entries);
        assert.doesNotMatch(JSON.stringify(kept), /private words|@|example/);
        assert.deepEqual(Object.keys(kept).sort(), ['ended_by', 'failures', 'job_id', 'kind', 'next_try_at', 'release_reason', 'released_at', 'released_by', 'settled_at', 'staff_hold_at', 'updated_at', 'user_id']);
    });
    await check('answer 2: the privacy export shows the refund, not our controls', async () => {
        const u = await user(), id = await sounds(u); await policy({ daily_refund_limit: 1 }); await settle();
        const second = await sounds(u); await settle(); assert.equal((await alerts()).length, 1); await release(second); await settle();
        await refunded(second, { by: 'staff' });
        const third = await sounds(u); await settle(); assert.ok((await record(third)).staff_hold_at);
        const start = await val("SELECT public.start_privacy_export($1,'aal1')", [u.auth]); assert.equal(start.ok, true);
        const page = (section) => val("SELECT public.read_privacy_export_page($1,'aal1',$2,$3,NULL,NULL,NULL,NULL)", [u.auth, start.export_id, section]);
        const made = await page('creations'), credits = await page('credit_history');
        assert.equal(made.rows.length, 3);
        assert.deepEqual([id, second, third].map((x) => made.rows.find((r) => r.id === x).state), ['REFUNDED', 'REFUNDED', 'DEBITED']);
        assert.deepEqual([id, second].map((x) => credits.rows.find((r) => r.job_id === x && r.delta > 0)?.reason), Array(2).fill('refund:submit_unknown_expired'));
        assert.doesNotMatch(JSON.stringify([start, made, credits, await page('profile')]), /Alex|not_found_at_supplier|SEC-009|staff|hold_at|"limit|alert|released/i);
        assert.notEqual((await page('unknown_submit_settlements')).ok, true);
    });
    await check('C22 the cleanup keeps 89 days, open jobs and the log, and removes 91 days', async () => {
        const u = await user(), ids = []; for (let i = 0; i < 4; i++) ids.push(await sounds(u, { marked: 30 - i }));
        await settle(); const [young, old, open, recent] = ids;
        const touched = (id, days) => q("UPDATE public.unknown_submit_settlements SET updated_at=now()-interval '1 day'*$2 WHERE job_id=$1", [id, days]);
        await touched(young, 89); await touched(old, 91);
        await q(`UPDATE public.jobs SET state='DEBITED',error_code='${UNKNOWN}' WHERE id=$1`, [open]); await touched(open, 91);
        const log = await val('SELECT count(*)::int FROM private.unknown_submit_change_log'), prune = () => val('SELECT public.prune_unknown_submit_settlements()');
        assert.equal(await prune(), 1); assert.equal(await record(old), undefined);
        for (const id of [young, open, recent]) assert.ok(await record(id));
        assert.equal(await prune(), 0); assert.equal(await val('SELECT count(*)::int FROM private.unknown_submit_change_log'), log);
        await q("UPDATE public.jobs SET state='REFUNDED' WHERE id=$1", [open]);
        const before = await picture(old); await settle(); assert.equal(await picture(old), before); assert.equal(await record(old), undefined);
    });
    await check('C22 the cleanup removes at most 1,000 rows in one run', async () => {
        const u = await user();
        await q(`INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,inputs,state) SELECT $1,'old.'||g,'suno-sounds',4,'{}','REFUNDED' FROM generate_series(1,1001) g`, [u.id]);
        const fill = () => q(`INSERT INTO public.unknown_submit_settlements(job_id,user_id,kind,settled_at,ended_by,updated_at)
            SELECT id,$1,'generic',now()-interval '91 days','auto',now()-interval '91 days' FROM public.jobs WHERE user_id=$1`, [u.id]);
        // Statistics of an emptied table: the database then expects one row, and may read the list of old rows once for each row.
        await fill(); await q('DELETE FROM public.unknown_submit_settlements'); await q('ANALYZE public.unknown_submit_settlements'); await fill();
        const c = await connect();
        try {
            for (const off of ['', 'SET LOCAL enable_hashagg=off', 'SET LOCAL enable_hashjoin=off; SET LOCAL enable_mergejoin=off', 'SET LOCAL enable_hashagg=off; SET LOCAL enable_material=off; SET LOCAL enable_sort=off']) {
                await c.query(`BEGIN; ${off}`);
                for (const n of [1000, 1]) assert.equal((await c.query('SELECT public.prune_unknown_submit_settlements() AS n')).rows[0].n, n, off);
                await c.query('ROLLBACK');
            }
        } finally { await c.end(); }
    });
    await check('45, 29, 30 remove it with the guide, refuse to install on a locked table, install again twice', async () => {
        const u = await user(), done = await sounds(u, { marked: 100 }), open = await sounds(u, { marked: 10 }); await settle(); await refunded(done);
        const kept = await record(done), wrong = await q('SELECT * FROM public.reconcile_balances()'), remove = await guideSql('rollback');
        const exists = (name) => val('SELECT to_regclass($1) IS NOT NULL', [name]);
        const functions = () => val("SELECT count(*)::int FROM pg_proc WHERE proname ~ 'unknown_submit|unknown_jobs_status'");
        // A stand-in for the scheduler extension: only its name is checked by the migration.
        const c = await connect();
        await c.query("SET allow_system_table_mods=on; INSERT INTO pg_extension(oid,extname,extowner,extnamespace,extrelocatable,extversion) SELECT 999001,'pg_cron',10,oid,false,'0' FROM pg_namespace WHERE nspname='public'");
        const schedules = () => q("SELECT jobname,schedule,command FROM cron.job WHERE jobname ~ 'unknown' ORDER BY 1");
        try {
            await apply(migration); await apply(migration);
            assert.deepEqual(await q("SELECT pg_get_function_identity_arguments(oid) AS takes FROM pg_proc WHERE proname='release_unknown_submit'"),
                [{ takes: 'p_job_id uuid, p_staff text, p_reason text, p_idempotency_key uuid' }]);
            const twice = await schedules();
            assert.deepEqual(twice, [
                { jobname: 'veyrnox-prune-unknown-settlements', schedule: '41 3 * * *', command: 'SELECT public.prune_unknown_submit_settlements();' },
                { jobname: 'veyrnox-settle-unknown-submits', schedule: '*/2 * * * *', command: 'SELECT public.settle_unknown_submits();' }]);
            const check4 = async () => { const r = await one(await guideSql('schedule-check')); return [Number(r.settle_jobs), Number(r.cleanup_jobs), r.running, r.switched_on]; };
            await settle(); assert.deepEqual(await check4(), [1, 1, true, true]);
            await q("UPDATE public.unknown_submit_heartbeat SET beat_at=now()-interval '6 minutes'"); assert.deepEqual(await check4(), [1, 1, false, true]);
            await q("DELETE FROM cron.job WHERE jobname='veyrnox-settle-unknown-submits'"); assert.deepEqual((await check4()).slice(0, 2), [0, 1]);
            await apply(migration);
            await apply(remove);
            assert.deepEqual(await schedules(), []); assert.equal(await exists('public.jobs_unknown_submit_idx'), false);
            for (const t of ['public.unknown_submit_policy', 'public.unknown_submit_heartbeat', 'private.unknown_submit_jobs']) assert.equal(await exists(t), false, t);
            for (const t of ['public.unknown_submit_settlements', 'private.unknown_submit_change_log']) assert.equal(await exists(t), true, t);
            assert.deepEqual(await record(done), kept); assert.equal(await val("SELECT actor FROM private.unknown_submit_change_log ORDER BY id DESC LIMIT 1"), 'rollback-0688');
            assert.equal(await functions(), 1); // the append-only guard of the kept log
            await age(open, 100); await q('SELECT public.sweep_stuck_jobs()'); await held(open); // today's behaviour again
            assert.deepEqual(await q('SELECT * FROM public.reconcile_balances()'), wrong);
            assert.equal((await val("SELECT public.job_submitted($1,'crun','after-1')", [open])).ok, true); assert.equal((await job(open)).error_code, null);
            assert.equal((await val('SELECT public.delete_user_job($1,$2)', [u.auth, done])).ok, true);

            await c.query('BEGIN'); await c.query('LOCK TABLE public.jobs IN ROW EXCLUSIVE MODE'); // what every running job write holds
            const t0 = Date.now();
            await assert.rejects(apply(migration), (e) => e.code === '55P03');
            const took = Date.now() - t0; assert.ok(took > 4000 && took < 9000, `${took} ms`);
            await c.query('ROLLBACK');
            assert.equal(await exists('public.unknown_submit_policy'), false); assert.equal(await functions(), 1); assert.deepEqual(await schedules(), []);

            await apply(migration); assert.equal(await exists('public.jobs_unknown_submit_idx'), true);
            assert.deepEqual(await one('SELECT enabled,hold_minutes,batch_limit,daily_refund_limit,updated_by FROM public.unknown_submit_policy'),
                { enabled: false, hold_minutes: 15, batch_limit: 5, daily_refund_limit: 5, updated_by: 'migration-0688' });
            assert.deepEqual(await record(done), kept); assert.equal((await settle()).state, 'off'); assert.equal(await status(), 'ok none');
        } finally {
            await c.query("ROLLBACK; DELETE FROM pg_extension WHERE oid=999001; DELETE FROM cron.job WHERE jobname ~ 'unknown'"); await c.end();
        }
    });
} finally { await finish(); }
