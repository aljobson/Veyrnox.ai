#!/usr/bin/env node
// 0688 / ADR-0401: a paid job whose supplier reply was lost is refunded once, on time.
// Disposable replay DB only. Limits and staff work: test-unknown-submit-limits.mjs.
// Guards, locks, rights, retention and rollback: test-unknown-submit-safety.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
    EXPIRED, UNKNOWN, age, balance, breakStep, check, fal, finish, freeJob, guideSql, held, job, mark, music, one, picture, policy,
    q, record, refunded, refunds, retryNow, settle, setup, sounds, user, val,
} from './lib/unknown-submit-fixtures.mjs';

const MUSIC = { reason: 'refund:crun_unknown_reconciled' };
await setup();
// A 0-credit job that is not a free allowance cannot be inserted today; ledger_refund always refuses it.
await q('ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_credits_check');

try {
    await check('1 held before the limit, refunded once after it, recorded as automatic', async () => {
        const u = await user(), before = await balance(u);
        const early = await sounds(u, { marked: 14 }), due = await sounds(u, { marked: 15.1 });
        await settle();
        await held(early); assert.equal(await record(early), undefined);
        await refunded(due, { credits: 4 }); assert.equal((await record(due)).kind, 'generic');
        assert.equal(await balance(u), before - 4);
        await settle();
        assert.equal((await refunds(due)).length, 1); assert.equal(await balance(u), before - 4);
        await age(early, 15.1); await settle();
        await refunded(early); assert.equal(await balance(u), before);
    });
    await check('2 a job sent to a second supplier is settled once', async () => {
        const u = await user(), key = `sfx.${randomUUID()}`, id = await sounds(u, { key });
        await q(`INSERT INTO public.provider_spend_reservations(user_id,effect_key,model_id,provider,purpose,estimated_cost_microusd)
            VALUES($1,$2,'suno-sounds','crun','job',100)`, [u.id, `${key}:a2`]);
        await q('DELETE FROM public.provider_spend_reservations WHERE user_id=$1 AND effect_key=$2', [u.id, key]);
        await settle(); await settle();
        await refunded(id, { credits: 4 });
    });
    await check('3 a free use is given back once', async () => {
        const u = await user(), before = await balance(u), id = await freeJob(u);
        const claims = () => val("SELECT count(*)::int FROM public.model_free_allowance_claims WHERE user_id=$1 AND state='RETURNED'", [u.id]);
        assert.equal(await claims(), 0);
        await settle(); await settle();
        assert.deepEqual(await job(id), { state: 'REFUNDED', error_code: EXPIRED, provider_job_id: null });
        assert.equal(await claims(), 1); assert.equal(await balance(u), before);
        assert.equal((await record(id)).ended_by, 'auto');
    });
    await check('4 a refused refund leaves job, send record, balance and ledger as they were', async () => {
        const u = await user(), plain = await sounds(u), sent = (await fal(u)).id, song = (await music(u)).jobs[0];
        const before = await Promise.all([plain, sent, song].map(picture));
        const undo = await breakStep('public.ledger_entries', 'INSERT', 'NEW.delta>0');
        try { assert.equal((await settle()).failed, 3); } finally { await undo(); }
        assert.deepEqual(await Promise.all([plain, sent, song].map(picture)), before);
        for (const id of [plain, sent, song]) {
            const r = await record(id);
            assert.equal(r.failures, 1); assert.equal(r.settled_at, null); assert.equal(r.ended_by, null);
            await retryNow(id);
        }
        await settle();
        await refunded(plain); await refunded(sent); await refunded(song, MUSIC);
    });
    await check('5 an old refund entry is never paid twice and does not stop the next job', async () => {
        const u = await user(), odd = await sounds(u, { marked: 30 }), good = await sounds(u, { marked: 16 });
        await q("INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason,job_id) VALUES($1,4,0,'refund:earlier',$2)", [u.id, odd]);
        const before = await balance(u);
        for (const failures of [1, 2]) {
            await settle();
            assert.equal((await job(odd)).state, 'DEBITED'); assert.equal((await job(odd)).error_code, UNKNOWN);
            assert.equal((await record(odd)).failures, failures); assert.equal((await refunds(odd)).length, 1);
            await retryNow(odd);
        }
        await refunded(good, { credits: 4 }); assert.equal(await balance(u), before + 4);
    });
    await check('6 supplier cost records are not changed', async () => {
        const total = () => one('SELECT count(*)::int n,sum(estimated_cost_microusd)::text s FROM public.provider_spend_reservations');
        const u = await user(); await sounds(u); await fal(u); await music(u);
        const before = await total(); assert.equal((await settle()).settled, 3); assert.deepEqual(await total(), before);
    });
    await check('7 a full account gets its next place back', async () => {
        const u = await user();
        for (let i = 0; i < 30; i++) await sounds(u, { marked: i ? 5 : 16 });
        await assert.rejects(sounds(u), /INFLIGHT|LIMIT|flight|in progress/i);
        assert.equal((await settle()).settled, 1);
        await sounds(u, { marked: 1 });
    });
    await check('8 a frozen account is refunded too', async () => {
        const u = await user(), id = await sounds(u);
        await q('UPDATE public.users SET frozen_at=now() WHERE id=$1', [u.id]);
        await settle(); await refunded(id);
    });
    await check('9 the waiting time stays inside its range', async () => {
        for (const m of [9, 61]) await assert.rejects(policy({ hold_minutes: m }), /hold_minutes/);
        await policy({ hold_minutes: 30 });
        const u = await user(), id = await sounds(u, { marked: 29 });
        await settle(); await held(id); await age(id, 31); await settle(); await refunded(id);
    });
    await check('10 the clock starts when the reply was lost, not when the job was paid', async () => {
        const sent = await fal(await user(), { marked: 1, created: 20 });
        await settle(); await held(sent.id); assert.equal(await record(sent.id), undefined);
        await age(sent.id, 15.1, 35); await settle(); await refunded(sent.id);
    });
    await check('11 an older job still gets ten minutes', async () => {
        const u = await user(), a = await sounds(u, { marked: 9, created: 68 }), b = (await fal(u, { marked: 1, created: 61 })).id;
        await settle(); await held(a); await held(b);
        await age(a, 10.1, 69.1); await age(b, 10.1, 70.1);
        await settle(); await refunded(a); await refunded(b);
    });
    await check('12 a lost reply that is noted again and again is settled by minute 70', async () => {
        const u = await user(), id = await sounds(u, { marked: 1, created: 69 });
        await settle(); await held(id);
        await age(id, 1, 70.1); await settle(); await refunded(id);
        const sent = await fal(u, { marked: 1, created: 71 });
        await settle(); await held(sent.id);
    });
    await check('13 a young song is simply not due', async () => {
        const s = await music(await user(), { marked: 9.5, created: 200 });
        assert.equal((await settle()).failed, 0); await held(s.jobs[0]); assert.equal(await record(s.jobs[0]), undefined);
    });
    await check('14 one song: job, song and request all show the refund, once', async () => {
        const u = await user(), before = await balance(u), s = await music(u), id = s.jobs[0];
        await settle(); await refunded(id, MUSIC); assert.equal((await record(id)).kind, 'music');
        const song = () => one(`SELECT c.status,c.failure_code,r.status AS request FROM public.music_generation_candidates c
            JOIN public.music_generation_requests r ON r.id=c.generation_request_id WHERE c.job_id=$1`, [id]);
        assert.deepEqual(await song(), { status: 'refunded', failure_code: EXPIRED, request: 'refunded' });
        assert.deepEqual(await one('SELECT state,failure_code FROM public.crun_dispatch WHERE job_id=$1', [id]),
            { state: 'CLOSED', failure_code: 'provider_submit_failed' });
        assert.equal(await balance(u), before);
        const after = await picture(id); await settle(); assert.equal(await picture(id), after);
    });
    await check('15 two songs: only the lost one is settled', async () => {
        const s = await music(await user(), { songs: 2, unknown: [1] });
        await settle();
        await refunded(s.jobs[1], MUSIC); await held(s.jobs[0]);
        assert.equal(await val('SELECT state FROM public.crun_dispatch WHERE job_id=$1', [s.jobs[0]]), 'READY');
        assert.equal(await val('SELECT status FROM public.music_generation_requests WHERE id=$1', [s.request]), 'debited');
    });
    await check('16 a fal task that turned up is recovered, not refunded', async () => {
        const f = await fal(await user());
        assert.equal((await val("SELECT public.record_fal_dispatch($1,$2,'ACCEPTED','found-1')", [f.id, f.token])).ok, true);
        assert.equal((await settle()).settled, 0); await held(f.id);
        await q('SELECT public.recover_fal_dispatch(25)');
        assert.deepEqual(await job(f.id), { state: 'SUBMITTED', error_code: null, provider_job_id: 'found-1' });
        await settle(); assert.equal((await job(f.id)).state, 'SUBMITTED');
    });
    await check('17 every other send state is left alone', async () => {
        for (const [make, table, states] of [[async () => (await fal(await user())).id, 'fal_dispatch', ['READY', 'STARTED', 'ACCEPTED', 'REJECTED', 'CLOSED']],
            [async () => (await music(await user())).jobs[0], 'crun_dispatch', ['READY', 'STARTED', 'ACCEPTED', 'REJECTED', 'DEFERRED', 'CLOSED']]]) {
            for (const state of states) {
                const id = await make();
                await q(`UPDATE public.${table} SET state=$2 WHERE job_id=$1`, [id, state]);
                const before = await picture(id), run = await settle();
                assert.equal(run.settled + run.failed + run.held, 0, `${table} ${state}`);
                assert.equal(await picture(id), before, `${table} ${state}`);
            }
        }
    });
    await check('18 a fal task that turns up after the refund changes nothing for the customer', async () => {
        const u = await user(), f = await fal(u); await settle(); await refunded(f.id);
        const place = () => val('SELECT released_at IS NULL FROM public.fal_capacity_reservations WHERE job_id=$1', [f.id]);
        const paid = await balance(u); assert.equal(await place(), true);
        assert.equal((await val("SELECT public.record_fal_dispatch($1,$2,'ACCEPTED','late-1')", [f.id, f.token])).ok, true);
        await q('SELECT public.recover_fal_dispatch(25)'); await q('SELECT public.release_fal_capacity(25)'); await settle();
        assert.deepEqual(await job(f.id), { state: 'REFUNDED', error_code: EXPIRED, provider_job_id: null });
        assert.equal(await balance(u), paid); assert.equal((await refunds(f.id)).length, 1); assert.equal(await place(), true);
        assert.equal(await val('SELECT count(*)::int FROM public.assets WHERE job_id=$1', [f.id]), 0);
    });
    await check('19 the Library can delete a refunded fal job, and still refuses the others', async () => {
        const u = await user(), done = await fal(u), open = await fal(u, { marked: 2 }), other = await fal(u); await q("UPDATE public.fal_dispatch SET resolved_at=now() WHERE job_id=$1", [other.id]);
        await settle(); await refunded(done.id); await held(open.id);
        await q("UPDATE public.jobs SET error_code='provider_submit_failed' WHERE id=$1", [other.id]);
        await val("SELECT public.ledger_refund($1,$2,10,'refund:test')", [other.id, u.id]);
        const remove = (id) => val('SELECT public.delete_user_job($1,$2)', [u.auth, id]);
        for (const id of [open.id, other.id]) assert.notEqual((await remove(id)).ok, true);
        assert.equal((await remove(done.id)).ok, true);
        assert.ok(await val('SELECT deleted_at FROM public.jobs WHERE id=$1', [done.id]));
        assert.equal(await val('SELECT state FROM public.fal_dispatch WHERE job_id=$1', [done.id]), 'UNKNOWN');
    });
    await check('20 staff can count the places that refunded fal jobs still hold', async () => {
        const sql = await guideSql('fal-places'), count = async () => Number((await one(sql)).refunded_jobs);
        const before = await count(), u = await user(), f = await fal(u), young = await fal(u, { marked: 2 });
        await settle(); await refunded(f.id); await held(young.id);
        assert.ok(Number.isInteger(before)); // a missing column gives NaN, which equals NaN + 1
        assert.equal(await count(), before + 1);
    });
    await check('23a a save that arrives late is kept and clears the old code (C19)', async () => {
        const u = await user(), id = await sounds(u, { marked: 5 });
        assert.equal((await val("SELECT public.job_submitted($1,'crun','task-1')", [id])).ok, true);
        assert.deepEqual(await job(id), { state: 'SUBMITTED', error_code: null, provider_job_id: 'task-1' });
        assert.equal((await mark(id)).ok, false);
        await age(id, 20); await settle(); assert.equal((await job(id)).state, 'SUBMITTED');
        const other = await sounds(u); await q("UPDATE public.jobs SET error_code='other_code' WHERE id=$1", [other]);
        await val("SELECT public.job_submitted($1,'crun','task-2')", [other]);
        assert.equal((await job(other)).error_code, 'other_code');
        const gone = await sounds(u); await settle(); await refunded(gone); const before = await picture(gone);
        assert.equal((await val("SELECT public.job_submitted($1,'crun','task-3')", [gone])).code, 'BAD_STATE_FOR_SUBMIT');
        assert.equal(await picture(gone), before);
    });
    await check('27 jobs that always fail do not fill the queue, and stop after five tries', async () => {
        const bad = [];
        for (let i = 0; i < 30; i++) {
            const u = await user(); bad.push(await sounds(u, { marked: 60 - i }));
            if (i) await q("INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason,job_id) VALUES($1,4,0,'refund:earlier',$2)", [u.id, bad[i]]);
            else await q('UPDATE public.jobs SET credits=0 WHERE id=$1', [bad[0]]);
        }
        const good = await sounds(await user());
        assert.equal((await settle()).failed, 25); assert.equal((await job(good)).state, 'DEBITED');
        assert.deepEqual([(await settle()).failed, (await job(good)).state], [5, 'REFUNDED']);
        const waits = [];
        for (let i = 2; i <= 5; i++) {
            waits.push(await val('SELECT round(extract(epoch FROM next_try_at-updated_at)/60)::int FROM public.unknown_submit_settlements WHERE job_id=$1', [bad[0]]));
            await retryNow(bad[0]); await settle(); assert.equal((await record(bad[0])).failures, i);
        }
        assert.deepEqual(waits, [2, 4, 8, 16]);
        await retryNow(bad[0]); await settle(); assert.equal((await record(bad[0])).failures, 5);
        assert.equal((await val('SELECT public.unknown_jobs_status()')).reason, 'settle_failed');
    });
    await check('28 a run takes the oldest jobs, up to its size', async () => {
        for (const n of [0, 26]) await assert.rejects(policy({ batch_limit: n }), /batch_limit/);
        await policy({ batch_limit: 2 });
        const u = await user(), ids = [];
        for (const m of [20, 40, 30]) ids.push(await sounds(u, { marked: m }));
        assert.equal((await settle()).settled, 2);
        await held(ids[0]); await refunded(ids[1]); await refunded(ids[2]);
        await settle(); await refunded(ids[0]);
    });
    await check('C23 if the record cannot be written the refund is undone and counted as one failure', async () => {
        const id = await sounds(await user()), before = await picture(id);
        const undo = await breakStep('public.unknown_submit_settlements', 'INSERT OR UPDATE', 'NEW.settled_at IS NOT NULL');
        try { assert.equal((await settle()).failed, 1); } finally { await undo(); }
        assert.equal(await picture(id), before); assert.equal((await record(id)).failures, 1);
        await retryNow(id); await settle(); await refunded(id);
    });
} finally { await finish(); }
