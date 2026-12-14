#!/usr/bin/env node
// 0693 / ADR-0402: the place of an ended fal job is freed only with proof, by the normal release (a signed
// callback) or by staff (fal's own history). Numbers 1 to 8 are the test groups of the design.
// Disposable replay DB only: it commits rows, and the checks of group 8 remove and reinstall the migration.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
    FAL, UNKNOWN, balance, blocked, breakStep, check, connect, encodedId, fal, finish, guideSql, held, job, later, one, picture, q,
    refunded, refunds, settle, setup, sounds, user, val,
} from './lib/unknown-submit-fixtures.mjs';

const SCHEMA = new URL('../packages/db/schema/supabase/', import.meta.url);
const migration = await readFile(new URL('0693_fal_ended_place.sql', SCHEMA), 'utf8').catch(() => 'SELECT 1/0');
const first = await readFile(new URL('0238_fal_admission_capacity.sql', SCHEMA), 'utf8');
const oldRelease = first.match(/FUNCTION public\.release_fal_capacity\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/)[1];
const STAFF = 'SELECT public.release_ended_fal_place($1,$2,$3,$4) AS r';
const COUNT = 'SELECT public.release_fal_capacity() AS r';

const free = (id, request, outcome = 'completed', by = 'Alex') => val(STAFF, [id, request, outcome, by]);
const refuse = async (code, ...args) => assert.deepEqual(await free(...args), { ok: false, code });
const normal = () => val(COUNT);
const place = (id) => one('SELECT released_at IS NULL AS held,release_reason AS reason FROM public.fal_capacity_reservations WHERE job_id=$1', [id]);
const HELD = { held: true, reason: null }, FREED = { held: false, reason: 'STAFF_CONFIRMED_ENDED' }, ENDED = { held: false, reason: 'CALLBACK_ENDED' };
const sent = (id) => one('SELECT state,provider_job_id AS request FROM public.fal_dispatch WHERE job_id=$1', [id]);
const log = () => q("SELECT kind,actor,job_id,old_values,new_values,reason FROM private.unknown_submit_change_log WHERE kind='fal_place' ORDER BY id");
const daily = () => one('SELECT count(*)::int AS jobs,sum(cost_microusd)::int AS cost FROM public.fal_capacity_reservations WHERE admission_day=(now() AT TIME ZONE \'UTC\')::date');
const recover = () => q("UPDATE public.fal_dispatch SET recovery_checked_at=NULL").then(() => val('SELECT public.recover_fal_dispatch(25)'));
const request = () => `fal-${randomUUID()}`;
/** A guide block with its placeholders filled in, as staff do; the request id as the script prints it, or NULL. */
const filled = async (name, values) => Object.entries(values).reduce((sql, [k, v]) => {
    const hole = k === 'encoded id' ? `<${k}>` : `'<${k}>'`;
    assert.ok(sql.includes(hole), `${name} has no placeholder ${k}`);
    return sql.replaceAll(hole, v === null ? 'NULL' : k === 'encoded id' ? encodedId(v) : `'${v}'`);
}, await guideSql(name));
async function apply(sql) { const c = await connect(); try { await c.query(sql); } finally { await c.end(); } }
async function plant(sql, args) {
    const c = await connect();
    try { await c.query('SET session_replication_role=replica'); await c.query(sql, args); } finally { await c.end(); }
}
/** A fal job whose reply was lost; refunded after the wait. Its send record stays UNKNOWN. */
async function lost(u) { const f = await fal(u); await settle(); await refunded(f.id); return f; }
/** A fal job that fal accepted and that runs. */
async function running(u, id = request()) {
    const f = await fal(u, { outcome: 'STARTED', marked: 0 });
    assert.equal((await val("SELECT public.record_fal_dispatch($1,$2,'ACCEPTED',$3)", [f.id, f.token, id])).ok, true);
    await recover(); assert.deepEqual(await job(f.id), { state: 'SUBMITTED', error_code: null, provider_job_id: id });
    return { ...f, request: id };
}
/** The same job after the failure steps of our callback handler: failed, refunded once. */
async function failed(u, id) {
    const f = await running(u, id);
    const r = await val("SELECT public.job_failed($1,'fal','provider_failed')", [f.request]); assert.equal(r.ok, true);
    assert.equal((await val("SELECT public.ledger_refund($1,$2,$3,'refund:provider_failed')", [f.id, r.user_id, r.credits])).ok, true);
    assert.equal((await job(f.id)).state, 'REFUNDED');
    return f;
}
const callback = (id, { status = 'ERROR', source = 'fal', processed = true, payload } = {}) => q(
    'INSERT INTO public.webhook_events(source,external_id,payload,processed_at) VALUES($1,$2,$3,CASE WHEN $4 THEN now() END)',
    [source, id, JSON.stringify(payload ?? { request_id: id, status }), processed]);
/** Money, job and daily limits of a job, as text: equal means that nothing changed. */
const money = async (id) => { const p = JSON.parse(await picture(id)); return JSON.stringify([p.job, p.ledger, p.balance, await daily()]); };
async function unchanged(id, run) { const was = [await picture(id), await place(id), await log()]; await run(); assert.deepEqual([await picture(id), await place(id), await log()], was); }
/** Two open transactions: `one` first and still open, `two` has to wait, then both finish. */
async function inTurn(a1, b1) {
    const a = await connect(), b = await connect();
    try {
        await a.query('BEGIN'); const ra = (await a.query(...a1)).rows[0]?.r;
        const pid = (await b.query('SELECT pg_backend_pid() AS p')).rows[0].p, wait = later(b, ...b1);
        await blocked(pid); await a.query('COMMIT');
        return [ra, (await wait).rows[0]?.r];
    } finally { await a.end(); await b.end(); }
}
const release = () => q("SELECT prosrc,proacl::text,prosecdef,proconfig::text FROM pg_proc WHERE oid='public.release_fal_capacity(integer)'::regprocedure").then((r) => r[0]);
const installed = () => val("SELECT to_regprocedure('public.release_ended_fal_place(uuid,text,text,text)') IS NOT NULL");
const reasons = () => val("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='fal_capacity_reservations_release_reason_check'");

await setup();
try {
    await check('8 the undo before use puts the old release back; the migration can run twice and frees nothing itself', async () => {
        assert.equal(await installed(), true); const now = await release(), wide = await reasons();
        await apply(await guideSql('fal-place-rollback'));
        assert.equal(await installed(), false); assert.equal((await release()).prosrc, oldRelease);
        assert.deepEqual({ ...await release(), prosrc: 0 }, { ...now, prosrc: 0 }); assert.equal(await reasons(), wide);
        const u = await user(), f = await failed(u); await callback(f.request);
        assert.equal(await normal(), 0); assert.deepEqual(await place(f.id), HELD); // what happens today
        const was = await q('SELECT * FROM public.fal_capacity_reservations ORDER BY id');
        await apply(migration); await q('GRANT EXECUTE ON FUNCTION public.release_ended_fal_place(uuid,text,text,text) TO anon, service_role');
        await apply(migration); // the second run also takes away rights that somebody added
        assert.equal(await val("SELECT has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE') FROM pg_proc p WHERE proname='release_ended_fal_place'"), false);
        assert.deepEqual(await release(), now); assert.equal(await installed(), true); assert.equal(await reasons(), wide);
        assert.deepEqual(await q('SELECT * FROM public.fal_capacity_reservations ORDER BY id'), was); assert.deepEqual(await log(), []);
        assert.equal(await normal(), 1); assert.deepEqual(await place(f.id), ENDED);
    });
    await check('1 a normal failure with a callback is freed once', async () => {
        for (const status of ['ERROR', 'failed', 'OK', 'completed', 'SUCCESS']) {
            const u = await user(), f = await failed(u); await callback(f.request, { status });
            const was = await money(f.id);
            assert.equal(await normal(), 1, status); assert.deepEqual(await place(f.id), ENDED);
            const at = await val('SELECT released_at::text FROM public.fal_capacity_reservations WHERE job_id=$1', [f.id]);
            assert.equal(await normal(), 0); assert.equal(await val('SELECT released_at::text FROM public.fal_capacity_reservations WHERE job_id=$1', [f.id]), at);
            assert.equal(await money(f.id), was); assert.equal((await refunds(f.id)).length, 1);
        }
        assert.deepEqual(await log(), []);
    });
    await check('1 without that proof the place stays held, however old the job is', async () => {
        const stays = async (name, f) => {
            await q("UPDATE public.fal_capacity_reservations SET created_at=now()-interval '90 days' WHERE job_id=$1", [f.id]);
            await normal(); assert.deepEqual(await place(f.id), HELD, name);
        };
        const u = await user();
        await stays('no callback', await failed(u));
        for (const [name, how] of Object.entries({ unprocessed: { processed: false }, 'another supplier': { source: 'kie' }, 'still running': { status: 'IN_PROGRESS' },
            queued: { status: 'IN_QUEUE' }, 'no status': { payload: { error: 'x' } }, 'status is not text': { payload: { status: { a: 1 } } }, 'a list': { payload: ['ERROR'] } })) {
            const f = await failed(await user()); await callback(f.request, how); await stays(name, f);
        }
        const other = await failed(await user()); await callback(`${other.request}x`); await stays('another request id', other);
        const differs = await failed(await user()); await callback(differs.request); // job and send record do not agree
        await q('UPDATE public.fal_dispatch SET provider_job_id=$2 WHERE job_id=$1', [differs.id, `${differs.request}-b`]); await callback(`${differs.request}-b`);
        await stays('job and send record differ', differs);
        const supplier = await failed(await user()); await callback(supplier.request);
        await q("UPDATE public.jobs SET provider='kie' WHERE id=$1", [supplier.id]); await stays('job of another supplier', supplier);
        const runs = await running(await user()); await callback(runs.request); await stays('running job', runs);
        await q("UPDATE public.jobs SET state='FAILED' WHERE id=$1", [runs.id]); await stays('failed, not refunded', runs);
        const unknown = await lost(await user()); await callback(request()); await stays('lost reply', unknown);
    });
    await check('1 the reasons that existed still work', async () => {
        const u = await user(), stored = await running(u), rejected = await fal(u, { outcome: 'STARTED', marked: 0 });
        await q("UPDATE public.jobs SET state='STORED' WHERE id=$1", [stored.id]);
        await val("SELECT public.record_fal_dispatch($1,$2,'REJECTED',NULL)", [rejected.id, rejected.token]);
        const closed = await val('SELECT public.admit_fal_dispatch($1,$2,$3,$4,$4,$5,false)', [u.id, randomUUID(), FAL.model, { prompt: 'x' }, FAL.endpoint]);
        await q("UPDATE public.fal_dispatch SET state='CLOSED' WHERE job_id=$1", [closed.job_id]);
        await normal();
        assert.deepEqual([(await place(stored.id)).reason, (await place(rejected.id)).reason, (await place(closed.job_id)).reason], ['STORED', 'REJECTED', 'NOT_SUBMITTED']);
    });
    await check('2 a lost reply that fal ran: staff free it; one refund, same balance, the job stays refunded', async () => {
        for (const outcome of ['completed', 'failed', 'cancelled']) {
            const u = await user(), f = await lost(u), id = request(), was = await money(f.id), before = (await log()).length, paid = await balance(u);
            await normal(); assert.deepEqual(await place(f.id), HELD);
            assert.deepEqual(await free(f.id, id, outcome, 'Sam B.'), { ok: true, job_id: f.id, release_reason: 'STAFF_CONFIRMED_ENDED' });
            assert.deepEqual(await place(f.id), FREED); assert.deepEqual(await sent(f.id), { state: 'ACCEPTED', request: id });
            assert.deepEqual((await log()).slice(before), [{ kind: 'fal_place', actor: 'Sam B.', job_id: f.id, reason: outcome,
                old_values: { send_state: 'UNKNOWN', request_id: null }, new_values: { send_state: 'ACCEPTED', request_id: id, release_reason: 'STAFF_CONFIRMED_ENDED' } }]);
            await recover(); await settle(); await q('SELECT public.sweep_stuck_jobs()'); await normal();
            assert.equal(await money(f.id), was); await refunded(f.id); assert.equal(await balance(u), paid);
            await unchanged(f.id, () => refuse('NO_HELD_PLACE', f.id, id, outcome, 'Sam B.')); // a second call changes nothing
        }
    });
    await check('2 a saved request id: staff free it after a look at fal, the send record stays as it is', async () => {
        const f = await failed(await user()), was = await picture(f.id);
        assert.deepEqual(await free(f.id, f.request, 'failed'), { ok: true, job_id: f.id, release_reason: 'STAFF_CONFIRMED_ENDED' });
        assert.deepEqual(await place(f.id), FREED); assert.equal(await picture(f.id), was);
        assert.deepEqual((await log()).at(-1).old_values, { send_state: 'ACCEPTED', request_id: f.request });
    });
    await check('3 refused: running or stored job, wrong request id, bad name, outcome or id', async () => {
        const u = await user(), runs = await running(u), id = request();
        const no = (code, ...args) => unchanged(args[0], () => refuse(code, ...args));
        await no('NOT_REFUNDED', runs.id, runs.request); // still running
        for (const state of ['SUCCEEDED', 'STORED', 'FAILED']) {
            await q('UPDATE public.jobs SET state=$2 WHERE id=$1', [runs.id, state]); await no('NOT_REFUNDED', runs.id, runs.request);
        }
        const open = await fal(await user(), { marked: 1 }); await no('NOT_REFUNDED', open.id, id); await held(open.id);
        const saved = await failed(await user());
        for (const wrong of [id, `${saved.request}x`, saved.request.toUpperCase()]) await no('REQUEST_MISMATCH', saved.id, wrong);
        const late = await lost(await user()); // only the send record knows the id
        await val("SELECT public.record_fal_dispatch($1,$2,'ACCEPTED',$3)", [late.id, late.token, request()]); await no('REQUEST_MISMATCH', late.id, id);
        const f = await lost(await user());
        for (const name of ['alex@example.invalid', '', ' ', null, 'A'.repeat(41), 'Alex\nroot']) await no('INVALID_STAFF', f.id, id, 'completed', name);
        for (const outcome of [null, '', 'COMPLETED', 'running', 'not_found', 'expired']) await no('INVALID_OUTCOME', f.id, id, outcome);
        for (const bad of [null, '', ' ', 'a b', 'x'.repeat(129), "a';--", 'id\n']) await no('INVALID_REQUEST_ID', f.id, bad);
        await refuse('JOB_NOT_FOUND', randomUUID(), id); await refuse('JOB_NOT_FOUND', null, id);
        const song = await sounds(await user()); await settle(); await refuse('NO_HELD_PLACE', song, id); // not a fal job
        await q("UPDATE public.jobs SET provider_job_id=$2 WHERE id=$1", [f.id, 'other-1']); await no('REQUEST_MISMATCH', f.id, id); // the job names another request
        await q('UPDATE public.jobs SET provider_job_id=NULL WHERE id=$1', [f.id]);
        for (const [state, token] of [['STARTED', f.token], ['READY', null], ['CLOSED', null], ['REJECTED', f.token]]) {
            await q('UPDATE public.fal_dispatch SET state=$2,attempt_token=$3 WHERE job_id=$1', [f.id, state, token]); await no('WRONG_SEND_STATE', f.id, id);
        }
        await q("UPDATE public.fal_dispatch SET state='UNKNOWN',attempt_token=$2 WHERE job_id=$1", [f.id, f.token]);
        assert.equal((await free(f.id, id)).ok, true);
    });
    await check('3 refused: a request id that belongs to another job, in each of the six tables', async () => {
        const f = await lost(await user()), other = await sounds(await user(), { marked: 1 }), step = randomUUID(), id = () => `t-${randomUUID()}`;
        const tables = {
            jobs: (r) => plant('UPDATE public.jobs SET provider_job_id=$2 WHERE id=$1', [other, r]),
            crun_dispatch: (r) => plant("INSERT INTO public.crun_dispatch(job_id,endpoint,payload,provider_job_id) VALUES($1,'crun:suno/music-generate','{}',$2)", [other, r]),
            music_video_dispatch: (r) => plant("INSERT INTO public.music_video_dispatch(job_id,endpoint,payload,provider_job_id) VALUES($1,'crun:google/veo3-1-lite-t2v','{}',$2)", [other, r]),
            fal_dispatch: (r) => plant("INSERT INTO public.fal_dispatch(job_id,endpoint,payload,state,provider_job_id) VALUES($1,$3,'{}','ACCEPTED',$2)", [other, r, FAL.endpoint]),
            job_steps: (r) => plant("INSERT INTO public.job_steps(id,job_id,step,provider,provider_endpoint,provider_job_id,state) VALUES($3,$1,'audio','fal','fal-ai/x',$2,'SUBMITTED')", [other, r, step]),
            job_attempts: (r) => plant('INSERT INTO public.job_attempts(job_id,attempt_no,route_id,supplier_job_id,cost_snapshot) SELECT $1,1,id,$2,0.03 FROM public.model_routes LIMIT 1', [other, r]),
        };
        try {
            for (const [name, put] of Object.entries(tables)) {
                const r = id(); await put(r); await unchanged(f.id, () => refuse('REQUEST_TAKEN', f.id, r)); assert.ok(name);
            }
        } finally { for (const t of Object.keys(tables).slice(1)) await plant(`DELETE FROM public.${t} WHERE job_id=$1`, [other]); }
        const mine = id(); await tables.job_attempts(mine); await plant('UPDATE public.job_attempts SET job_id=$2 WHERE job_id=$1', [other, f.id]); // its own attempt is fine
        assert.equal((await free(f.id, mine)).ok, true);
    });
    await check('4 never_ran: only for a lost reply, without a request id, and it is logged', async () => {
        const saved = await failed(await user()), f = await lost(await user()), id = request();
        await unchanged(saved.id, () => refuse('REQUEST_KNOWN', saved.id, null, 'never_ran'));
        await unchanged(f.id, () => refuse('INVALID_REQUEST_ID', f.id, id, 'never_ran'));
        await plant('UPDATE public.jobs SET provider_job_id=$2 WHERE id=$1', [f.id, id]); await unchanged(f.id, () => refuse('REQUEST_KNOWN', f.id, null, 'never_ran'));
        await plant('UPDATE public.jobs SET provider_job_id=NULL WHERE id=$1', [f.id]);
        await plant('INSERT INTO public.job_attempts(job_id,attempt_no,route_id,supplier_job_id,cost_snapshot) SELECT $1,1,id,$2,0.03 FROM public.model_routes LIMIT 1', [f.id, id]);
        await unchanged(f.id, () => refuse('REQUEST_KNOWN', f.id, null, 'never_ran')); await plant('DELETE FROM public.job_attempts WHERE job_id=$1', [f.id]);
        const was = await money(f.id);
        assert.deepEqual(await free(f.id, null, 'never_ran'), { ok: true, job_id: f.id, release_reason: 'REJECTED' });
        assert.deepEqual(await place(f.id), { held: false, reason: 'REJECTED' }); assert.deepEqual(await sent(f.id), { state: 'REJECTED', request: null });
        assert.deepEqual((await log()).at(-1), { kind: 'fal_place', actor: 'Alex', job_id: f.id, reason: 'never_ran',
            old_values: { send_state: 'UNKNOWN', request_id: null }, new_values: { send_state: 'REJECTED', request_id: null, release_reason: 'REJECTED' } });
        await recover(); await settle(); assert.equal(await money(f.id), was); await refunded(f.id); // no second refund
    });
    await check('5 two staff at once: one release, and one request is never used for two jobs', async () => {
        const u = await user(), a = await lost(u), b = await lost(u), id = request(), before = (await log()).length;
        assert.deepEqual((await inTurn([STAFF, [a.id, id, 'completed', 'Alex']], [STAFF, [a.id, id, 'failed', 'Sam']])).map((r) => r.code ?? 'ok'), ['ok', 'NO_HELD_PLACE']);
        assert.equal((await log()).length, before + 1);
        const c = await lost(u), next = request();
        assert.deepEqual((await inTurn([STAFF, [b.id, next, 'completed', 'Alex']], [STAFF, [c.id, next, 'completed', 'Sam']])).map((r) => r.code ?? 'ok'), ['ok', 'REQUEST_TAKEN']);
        assert.deepEqual([await place(b.id), await place(c.id), (await sent(c.id)).request], [FREED, HELD, null]);
    });
    await check('5 staff at the same time as the normal release, recovery, a late save and account deletion, in both orders', async () => {
        for (const staffFirst of [true, false]) {
            const run = (staff, other) => staffFirst ? inTurn(staff, other) : inTurn(other, staff).then((r) => r.reverse());
            const f = await failed(await user()); await callback(f.request); // both may free this one
            const [mine, count] = await run([STAFF, [f.id, f.request, 'failed', 'Alex']], [COUNT]);
            assert.deepEqual([mine.code ?? 'ok', count], staffFirst ? ['ok', 0] : ['NO_HELD_PLACE', 1]);
            assert.deepEqual(await place(f.id), staffFirst ? FREED : ENDED);

            const late = await lost(await user()), id = request();
            const [staff, save] = await run([STAFF, [late.id, id, 'completed', 'Alex']], ["SELECT public.record_fal_dispatch($1,$2,'ACCEPTED',$3) AS r", [late.id, late.token, id]]);
            assert.deepEqual([staff.ok, save.ok], [true, true]); assert.deepEqual(await place(late.id), FREED);

            const u = await user(), gone = await lost(u), token = (await val('SELECT public.prepare_account_deletion($1)', [u.auth])).confirmation_token;
            const [freed, erased] = await run([STAFF, [gone.id, null, 'never_ran', 'Alex']], ['SELECT public.erase_account($1,$2) AS r', [u.auth, token]]);
            assert.deepEqual([freed.ok, erased.ok], [true, true]); assert.equal((await place(gone.id)).held, false); assert.equal((await refunds(gone.id)).length, 1);
        }
        // A late save waits for recovery: recovery steps over a job that staff holds, and staff wait for recovery.
        for (const staffFirst of [true, false]) {
            const f = await lost(await user()), id = request(), recovery = 'SELECT public.recover_fal_dispatch(25) AS r';
            await recover(); await val("SELECT public.record_fal_dispatch($1,$2,'ACCEPTED',$3)", [f.id, f.token, id]);
            if (staffFirst) {
                const a = await connect();
                try { await a.query('BEGIN'); await a.query(STAFF, [f.id, id, 'completed', 'Alex']); assert.equal((await val(recovery)).processed, 0); await a.query('COMMIT'); } finally { await a.end(); }
            } else assert.deepEqual((await inTurn([recovery, []], [STAFF, [f.id, id, 'completed', 'Alex']])).map((r) => r.ok), [true, true]);
            await recover(); assert.deepEqual(await place(f.id), FREED); await refunded(f.id);
        }
    });
    await check('5 staff lock the job first, then the send record and the place, like every other function', async () => {
        const f = await lost(await user()), a = await connect(), b = await connect();
        try {
            await a.query('BEGIN'); await a.query('SELECT 1 FROM public.jobs WHERE id=$1 FOR UPDATE', [f.id]);
            const wait = later(b, STAFF, [f.id, request(), 'completed', 'Alex']); await blocked(b.processID);
            for (const t of ['fal_dispatch', 'fal_capacity_reservations']) await a.query(`SELECT 1 FROM public.${t} WHERE job_id=$1 FOR UPDATE NOWAIT`, [f.id]);
            await a.query('COMMIT'); assert.equal((await wait).rows[0].r.ok, true);
        } finally { await a.end(); await b.end(); }
    });
    await check('5 everything at once: one release for each job and no deadlock', async () => {
        const jobs = [], dead = () => val('SELECT deadlocks::int FROM pg_stat_database WHERE datname=current_database()'), was = await dead(), before = (await log()).length;
        for (let i = 0; i < 6; i++) { const u = await user(); jobs.push({ u, f: i % 2 ? await lost(u) : await failed(u) }); if (i % 2 === 0) await callback(jobs[i].f.request, { processed: i % 4 === 0 }); }
        const buyers = await Promise.all(Array.from({ length: 4 }, () => user()));
        const clients = await Promise.all(Array.from({ length: 12 }, connect));
        const work = [];
        for (const { u, f } of jobs) {
            const id = f.request ?? request(), erase = (await val('SELECT public.prepare_account_deletion($1)', [u.auth])).confirmation_token;
            work.push([STAFF, [f.id, id, 'completed', 'Alex']], [STAFF, [f.id, id, 'failed', 'Sam']], ['SELECT public.erase_account($1,$2) AS r', [u.auth, erase]], [COUNT], ['SELECT public.recover_fal_dispatch(25) AS r']);
        }
        for (const b of buyers) work.push(['SELECT public.admit_fal_dispatch($1,$2,$3,$4,$4,$5,false) AS r', [b.id, randomUUID(), FAL.model, { prompt: 'x' }, FAL.endpoint]]);
        work.sort(() => Math.random() - 0.5);
        try {
            await Promise.all(clients.map(async (c) => { for (let w; (w = work.pop());) { const r = (await c.query(...w)).rows[0].r; if (w[0].includes('erase') || w[0].includes('admit')) assert.equal(r.ok, true, JSON.stringify(r)); } }));
        } finally { await Promise.all(clients.map((c) => c.end())); }
        for (const { f } of jobs) { assert.equal((await place(f.id)).held, false); assert.equal((await refunds(f.id)).length, 1); assert.equal((await job(f.id)).state, 'REFUNDED'); }
        const mine = await val("SELECT count(*)::int FROM public.fal_capacity_reservations WHERE job_id=ANY($1) AND release_reason='STAFF_CONFIRMED_ENDED'", [jobs.map((j) => j.f.id)]);
        assert.equal((await log()).length, before + mine); assert.equal(await dead(), was);
    });
    await check('6 when the log fails the place stays held, and nothing else changes', async () => {
        const f = await lost(await user()), fix = await breakStep('private.unknown_submit_change_log', 'INSERT', "NEW.kind='fal_place'");
        try {
            for (const args of [[request(), 'completed'], [null, 'never_ran']]) await unchanged(f.id, () => assert.rejects(free(f.id, ...args), /forced failure/));
        } finally { await fix(); }
        const stop = await breakStep('public.fal_capacity_reservations', 'UPDATE', 'NEW.released_at IS NOT NULL');
        try { await unchanged(f.id, () => assert.rejects(free(f.id, request()), /forced failure/)); } finally { await stop(); }
        assert.equal((await free(f.id, request())).ok, true);
    });
    await check('6 no API role can call it, the log cannot be changed, and nobody else gets the normal release', async () => {
        const f = await lost(await user()), c = await connect();
        try {
            for (const role of ['anon', 'authenticated', 'service_role']) {
                await c.query(`SET ROLE ${role}`);
                await assert.rejects(c.query(STAFF, [f.id, request(), 'completed', 'Alex']), (e) => e.code === '42501', role);
                await assert.rejects(c.query("UPDATE public.fal_capacity_reservations SET released_at=now(),release_reason='STAFF_CONFIRMED_ENDED'"), (e) => e.code === '42501', role);
                await c.query('RESET ROLE');
                assert.equal(await val("SELECT has_function_privilege($1,'public.release_fal_capacity(integer)','EXECUTE')", [role]), role === 'service_role', role);
            }
        } finally { await c.end(); }
        assert.equal(await val("SELECT count(*)::int FROM pg_proc p, aclexplode(p.proacl) a WHERE p.proname='release_ended_fal_place' AND a.grantee<>p.proowner"), 0);
        assert.equal((await free(f.id, request())).ok, true);
        for (const sql of ["UPDATE private.unknown_submit_change_log SET actor='x' WHERE kind='fal_place'", "DELETE FROM private.unknown_submit_change_log WHERE kind='fal_place'"]) await assert.rejects(q(sql), /refuses/);
        assert.doesNotMatch(JSON.stringify(await log()), /@|user_id|prompt/);
    });
    await check('7 with 2 places held a new order is refused; after one release exactly one fits', async () => {
        await q("UPDATE public.fal_capacity_reservations SET released_at=now(),release_reason='REJECTED' WHERE released_at IS NULL");
        const u = await user(), one1 = await failed(u), two = await lost(u), order = () => val('SELECT public.admit_fal_dispatch($1,$2,$3,$4,$4,$5,false)', [u.id, randomUUID(), FAL.model, { prompt: 'x' }, FAL.endpoint]);
        await q('UPDATE public.fal_capacity_policy SET outstanding_limit=2');
        try {
            const full = await daily(), refused = async () => assert.equal((await order()).code, 'PROVIDER_CAPACITY_UNAVAILABLE');
            await refused(); assert.equal((await free(two.id, request())).ok, true); assert.deepEqual(await daily(), full);
            assert.equal((await order()).ok, true); await refused();
            assert.deepEqual(await daily(), { jobs: full.jobs + 1, cost: full.cost + 30000 });
            await callback(one1.request); // the next order frees this place by itself
            assert.equal((await order()).ok, true); await refused(); assert.deepEqual(await place(one1.id), ENDED);
            assert.deepEqual(await daily(), { jobs: full.jobs + 2, cost: full.cost + 60000 });
        } finally { await q('UPDATE public.fal_capacity_policy SET outstanding_limit=10000'); }
    });
    await check('guide: the lists show every refunded job that still holds a place, and the two rare groups', async () => {
        await q("UPDATE public.fal_capacity_reservations SET released_at=now(),release_reason='REJECTED' WHERE released_at IS NULL");
        const list = async () => new Map((await q(await guideSql('fal-place-list'))).map((r) => [r.job_id, r])), counts = async () => Object.values(await one(await guideSql('fal-places'))).map(Number);
        const base = await counts(), u = await user(), unknown = await lost(u), plain = await failed(u), proven = await failed(u), open = await running(u), done = await lost(u);
        const fresh = await fal(u, { outcome: 'STARTED', marked: 0 }); await callback(proven.request); await free(done.id, request());
        await q("UPDATE public.jobs SET state='REFUNDED' WHERE id=$1", [fresh.id]);
        const rows = await list();
        assert.deepEqual([...rows.keys()].sort(), [unknown.id, plain.id, proven.id, fresh.id].sort()); assert.equal(rows.has(open.id), false);
        assert.deepEqual([unknown, plain, proven, fresh].map((f) => rows.get(f.id).next_step), ['find it at fal', 'look up this request at fal', 'run the normal release', 'wait two minutes']);
        assert.deepEqual([rows.get(plain.id).request_id, rows.get(unknown.id).request_id], [plain.request, null]);
        assert.deepEqual(await counts(), [5, 4, base[2], base[3]]);
        await q("INSERT INTO public.fal_capacity_reservations(admission_day,cost_microusd) VALUES(current_date,30000)");
        const bare = done; await q('DELETE FROM public.fal_capacity_reservations WHERE job_id=$1', [bare.id]);
        assert.deepEqual(await counts(), [6, 4, base[2] + 1, base[3] + 1]);
        assert.equal((await list()).has(bare.id), false); await refuse('NO_HELD_PLACE', bare.id, request());
        assert.equal((await one(await filled('fal-place-free', { 'job uuid': unknown.id, 'encoded id': request(), outcome: 'completed', 'work name': 'Alex' }))).answer.ok, true);
        assert.equal(await normal(), 1); assert.deepEqual([...(await list()).keys()].sort(), [plain.id, fresh.id].sort());
        await q("DELETE FROM public.fal_capacity_reservations WHERE job_id IS NULL"); await q('DELETE FROM public.fal_dispatch WHERE job_id=$1', [bare.id]);
    });
    await check('guide: a placeholder left in changes nothing, and the saved record shows what staff wrote', async () => {
        const u = await user(), f = await lost(u), g = await lost(u), mistake = await lost(u), id = request();
        const good = { 'job uuid': f.id, 'encoded id': id, outcome: 'failed', 'work name': 'Alex' };
        const saved = async (job) => (await q(await filled('fal-place-record', { 'job uuid': job })))
            .map((r) => [r.work_name, r.outcome, r.request_id, r.send_state, r.release_reason, r.place_is_free]);
        await unchanged(f.id, async () => {
            await assert.rejects(q(await guideSql('fal-place-free')), (e) => e.code === '42601');
            for (const [k, code] of Object.entries({ 'job uuid': null, 'encoded id': null, outcome: 'INVALID_OUTCOME', 'work name': 'INVALID_STAFF' })) {
                const { [k]: _, ...rest } = good, sql = await filled('fal-place-free', rest);
                if (code) assert.deepEqual((await one(sql)).answer, { ok: false, code }); else await assert.rejects(q(sql), (e) => e.code === (k === 'encoded id' ? '42601' : '22P02'));
            }
            for (const wrong of [{ 'encoded id': null }, { outcome: 'never_ran' }]) {
                assert.equal((await one(await filled('fal-place-free', { ...good, ...wrong }))).answer.code, 'INVALID_REQUEST_ID');
            }
            assert.deepEqual(await saved(f.id), []);
        });
        assert.equal((await one(await filled('fal-place-free', good))).answer.ok, true);
        assert.deepEqual(await saved(f.id), [['Alex', 'failed', id, 'ACCEPTED', 'STAFF_CONFIRMED_ENDED', true]]);
        assert.equal((await one(await filled('fal-place-free', { ...good, 'job uuid': g.id, 'encoded id': null, outcome: 'never_ran' }))).answer.ok, true);
        assert.deepEqual(await saved(g.id), [['Alex', 'never_ran', '(none)', 'REJECTED', 'REJECTED', true]]);
        // The mistake that the guide warns about: our own job uuid as the request. It can be seen in the record.
        assert.equal((await one(await filled('fal-place-free', { ...good, 'job uuid': mistake.id, 'encoded id': mistake.id, outcome: 'completed' }))).answer.ok, true);
        assert.deepEqual(await saved(mistake.id), [['Alex', 'completed', mistake.id, 'ACCEPTED', 'STAFF_CONFIRMED_ENDED', true]]);
    });
    await check('guide: the send time is in UTC, and a request id of another job is seen before and after', async () => {
        const u = await user(), mine = await lost(u), other = await running(u), late = await lost(u), id = request();
        await q("UPDATE public.fal_dispatch SET started_at='2026-07-01 12:34:56+00' WHERE job_id=$1", [mine.id]);
        const c = await connect();
        try {
            await c.query("SET TIME ZONE 'Asia/Tokyo'");
            const row = (await c.query(await guideSql('fal-place-list'))).rows.find((r) => r.job_id === mine.id);
            assert.equal(row.sent_at, '2026-07-01 12:34:56 UTC');
        } finally { await c.end(); }
        const ask = async (job, req) => { const r = await one(await filled('fal-place-request', { 'job uuid': job, 'encoded id': req })); return [r.answer.split(':')[0], r.other_jobs]; };
        assert.deepEqual(await ask(mine.id, id), ['ok', null]); assert.deepEqual(await ask(other.id, other.request), ['ok', null]);
        assert.deepEqual(await ask(mine.id, other.request), ['stop', [other.id]]);
        for (const no of [mine.id, mine.id.toUpperCase()]) assert.deepEqual(await ask(mine.id, no), ['stop', null]);
        // The check in the SQL stays as a second one, also for an id that somebody typed in quotes.
        const typed = await filled('fal-place-request', { 'job uuid': mine.id });
        for (const no of ['NULL', 'none', mine.id, `${id} `]) assert.equal((await one(typed.replace('<encoded id>', `'${no}'`))).answer, 'stop: this is not a fal request id', no);
        await assert.rejects(q(typed), (e) => e.code === '42601');
        const step = await sounds(u); await plant('UPDATE public.jobs SET provider_job_id=$2 WHERE id=$1', [step, `${id}-c`]); // a job of another supplier
        assert.deepEqual(await ask(mine.id, `${id}-c`), ['stop', [step]]);
        const twice = async () => (await q(await guideSql('fal-place-duplicates'))).filter((r) => r.request_id === id).map((r) => [r.request_id, Number(r.jobs), r.job_ids.sort()]);
        assert.equal((await free(mine.id, id)).ok, true); assert.deepEqual(await twice(), []);
        await plant("UPDATE public.fal_dispatch SET state='ACCEPTED',provider_job_id=$2 WHERE job_id=$1", [late.id, id]);
        assert.deepEqual(await twice(), [[id, 2, [mine.id, late.id].sort()]]);
        await plant("UPDATE public.fal_dispatch SET state='UNKNOWN',provider_job_id=NULL WHERE job_id=$1", [late.id]);
    });
    await check('8 the undo after use keeps the freed places, the reasons and the log; then it installs again', async () => {
        const u = await user(), used = await lost(u), auto = await failed(u); await free(used.id, request()); await callback(auto.request); await normal();
        const all = () => q('SELECT * FROM public.fal_capacity_reservations ORDER BY id'), was = [await all(), await log()];
        assert.ok(was[1].length > 0); const now = await release();
        await apply(await guideSql('fal-place-rollback')); assert.equal(await installed(), false); assert.equal((await release()).prosrc, oldRelease);
        assert.deepEqual([await all(), await log()], was); const open = await failed(u); await callback(open.request);
        await normal(); assert.deepEqual(await place(open.id), HELD); await recover(); assert.equal((await refunds(used.id)).length, 1);
        await apply(migration); await apply(migration); assert.deepEqual(await release(), now); assert.deepEqual(await place(open.id), HELD);
        assert.deepEqual(await log(), was[1]); await normal(); assert.deepEqual(await place(open.id), ENDED);
    });
    await check('8 without 0688 or on a busy table the migration changes nothing', async () => {
        const c = await connect();
        try {
            await c.query('BEGIN'); await c.query('LOCK TABLE public.fal_capacity_reservations IN ROW EXCLUSIVE MODE');
            const now = await release(); await assert.rejects(apply(migration), (e) => e.code === '55P03'); assert.deepEqual(await release(), now); await c.query('ROLLBACK');
            await c.query('ALTER TABLE private.unknown_submit_change_log RENAME TO not_there');
            const wide = await reasons(); await assert.rejects(apply(migration), (e) => e.code === '42P01'); assert.deepEqual([await release(), await reasons()], [now, wide]);
        } finally { await c.query('ROLLBACK'); await c.query('ALTER TABLE IF EXISTS private.not_there RENAME TO unknown_submit_change_log'); await c.end(); }
    });
} finally { await finish(); }
