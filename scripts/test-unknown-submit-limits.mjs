#!/usr/bin/env node
// 0688 / ADR-0401: the limit for each account, staff work, the change log and the status words.
// Disposable replay DB only. Start with test-unknown-submit-settle.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
    UNKNOWN, age, alerts, blocked, breakStep, check, connect, fal, finish, freeJob, guideSql, held, job, later, music, one, picture, policy,
    q, record, refunded, refunds, release, retryNow, settle, setup, sounds, status, user, val,
} from './lib/unknown-submit-fixtures.mjs';

const LIMIT = 5;
const waiting = async () => (await q(await guideSql('held-jobs'))).map((r) => r.job_id);
const several = async (u, n, marked = 40) => { const ids = []; for (let i = 0; i < n; i++) ids.push(await sounds(u, { marked: marked - i })); return ids; };
const isHeld = async (id) => { await held(id); assert.ok((await record(id)).staff_hold_at); };
/** An account at its limit, with `n` further jobs that wait for staff. */
async function atLimit(u, n = 1) {
    await several(u, LIMIT); assert.equal((await settle()).settled, LIMIT);
    const ids = await several(u, n, 30); assert.equal((await settle()).held, n);
    for (const id of ids) await isHeld(id);
    return ids;
}
/** One job that stopped after five failures, for a reason that is then repaired. */
const stopped = async (u, make = () => sounds(u)) => stopAgain(await make());
async function stopAgain(id) {
    const undo = await breakStep('public.ledger_entries', 'INSERT', 'NEW.delta>0');
    try { for (let i = 0; i < 5; i++) { assert.equal((await settle()).failed, 1); await retryNow(id); } } finally { await undo(); }
    assert.equal((await record(id)).failures, 5);
    return id;
}
const logs = (id) => q("SELECT actor,reason,kind FROM private.unknown_submit_change_log WHERE job_id=$1 ORDER BY id", [id]);

await setup();
try {
    await check('31 five refunds, then staff: two wait, one alert, another account goes on', async () => {
        const u = await user(), ids = await several(u, 7), other = await user(), theirs = await sounds(other);
        const run = await settle(); assert.deepEqual([run.settled, run.held], [6, 2]);
        for (const id of ids.slice(0, LIMIT)) await refunded(id);
        for (const id of ids.slice(LIMIT)) await isHeld(id);
        await refunded(theirs);
        const list = await alerts(); assert.equal(list.length, 1);
        assert.deepEqual([list[0].entity, list[0].event_count, list[0].status, list[0].severity], [u.id, 2, 'open', 'high']);
        assert.match(list[0].dedup_key, new RegExp(`^SEC-009\\|${u.id}\\|\\d{8}$`));
        assert.deepEqual((await settle()).held, 0);
        await q("UPDATE public.security_alerts SET status='resolved' WHERE rule_id='SEC-009'");
        await sounds(u); await settle();
        const again = await alerts(); assert.equal(again.length, 1); assert.deepEqual([again[0].event_count, again[0].status], [3, 'open']);
    });
    await check('32 no limit: all seven refunded, nothing waits', async () => {
        await policy({ daily_refund_limit: null });
        const ids = await several(await user(), 7); assert.equal((await settle()).settled, 7);
        for (const id of ids) await refunded(id);
        assert.deepEqual(await alerts(), []);
        await assert.rejects(policy({ daily_refund_limit: 0 }), /daily_refund_limit/);
    });
    await check('33 the count rolls over 24 hours', async () => {
        const u = await user(), ids = await several(u, LIMIT); await settle();
        const move = (minutes) => q("UPDATE public.unknown_submit_settlements SET settled_at=now()-interval '1 minute'*$2 WHERE job_id=$1", [ids[0], minutes]);
        await move(24 * 60 - 1); const a = await sounds(u); await settle(); await isHeld(a);
        await move(24 * 60 + 1); const b = await sounds(u); await settle(); await refunded(b); await isHeld(a);
    });
    await check('34 a held job stays held the next day, and after the limit goes up', async () => {
        const u = await user(), [id] = await atLimit(u);
        await q("UPDATE public.unknown_submit_settlements SET settled_at=settled_at-interval '25 hours',staff_hold_at=staff_hold_at-interval '25 hours' WHERE user_id=$1 AND (settled_at IS NOT NULL OR job_id=$2)", [u.id, id]);
        await settle(); await isHeld(id);
        await policy({ daily_refund_limit: 100 }); await settle(); await isHeld(id);
        await policy({ daily_refund_limit: null }); await settle(); await isHeld(id);
    });
    await check('34 thirty held jobs do not block another account', async () => {
        const u = await user(); await several(u, LIMIT); await settle();
        for (let i = 0; i < 30; i++) await sounds(u, { marked: 200 - i });
        const good = await sounds(await user());
        assert.equal((await settle()).held, 25);
        const run = await settle(); assert.deepEqual([run.held, run.settled], [5, 1]); await refunded(good);
        assert.equal((await alerts())[0].event_count, 30);
    });
    await check('35 deleting jobs does not reset the count; free uses and music count', async () => {
        const u = await user(), ids = [await freeJob(u, { marked: 50 }), (await music(u, { marked: 49 })).jobs[0], (await fal(u, { marked: 48 })).id, ...await several(u, 2)];
        assert.equal((await settle()).settled, LIMIT);
        assert.deepEqual((await Promise.all(ids.map(record))).map((r) => r.kind), ['generic', 'music', 'fal', 'generic', 'generic']);
        for (const id of [ids[0], ids[2], ids[3], ids[4]]) assert.equal((await val('SELECT public.delete_user_job($1,$2)', [u.auth, id])).ok, true);
        const next = await sounds(u); await settle(); await isHeld(next);
    });
    await check('36 a released job is refunded once, as staff, and does not use the limit', async () => {
        const u = await user(), [id, second] = await atLimit(u, 2);
        assert.deepEqual(await release(id, 'Alex', 'supplier_confirmed_not_run'), { ok: true, job_id: id });
        await held(id); // release itself refunds nothing
        await settle(); await settle(); await refunded(id, { by: 'staff', credits: 4 }); await isHeld(second);
        const r = await record(id); assert.deepEqual([r.released_by, r.release_reason], ['Alex', 'supplier_confirmed_not_run']); assert.ok(r.released_at);
        assert.deepEqual(await logs(id), [{ actor: 'Alex', reason: 'supplier_confirmed_not_run', kind: 'release' }]);
        await q("UPDATE public.unknown_submit_settlements SET settled_at=settled_at-interval '25 hours' WHERE job_id=(SELECT job_id FROM public.unknown_submit_settlements WHERE user_id=$1 AND ended_by='auto' LIMIT 1)", [u.id]);
        const next = await sounds(u); await settle(); await refunded(next); // four automatic ones left inside 24 hours
    });
    await check('37 release refuses everything that does not wait for staff', async () => {
        const u = await user(), [id] = await atLimit(u);
        const code = async (...args) => (await release(...args)).code;
        for (const by of [null, '', ' ', 'alex@example.invalid', 'x'.repeat(41)]) assert.equal(await code(id, by), 'INVALID_STAFF');
        for (const why of [null, '', 'because I say so']) assert.equal(await code(id, 'Alex', why), 'INVALID_REASON');
        assert.equal(await code(randomUUID()), 'JOB_NOT_FOUND'); assert.equal(await code(null), 'JOB_NOT_FOUND');
        const young = await sounds(u, { marked: 1 }), refundedJob = await val("SELECT job_id FROM public.unknown_submit_settlements WHERE user_id=$1 AND ended_by='auto' LIMIT 1", [u.id]);
        for (const other of [young, refundedJob]) assert.equal(await code(other), 'NOT_WAITING_FOR_STAFF');
        await q(`UPDATE public.jobs SET inputs='{"kind":"chat"}' WHERE id=$1`, [id]); // excluded
        assert.equal(await code(id), 'NOT_WAITING_FOR_STAFF');
        await q("UPDATE public.jobs SET inputs='{}' WHERE id=$1", [id]);
        assert.deepEqual(await logs(id), []);
        await policy({ enabled: false }); assert.equal((await release(id)).ok, true);
        assert.equal((await settle()).state, 'off'); await held(id);
        await policy({ enabled: true }); await settle(); await refunded(id, { by: 'staff' });
    });
    for (const why of ['held', 'failed']) {
        const word = why === 'held' ? 'warn staff_review' : 'critical settle_failed';
        const make = (u) => (why === 'held' ? atLimit(u).then((ids) => ids[0]) : stopped(u));
        for (const [end, sql, state] of [
            ['task found', "SELECT public.reconcile_provider_submit_unknown($1,'ACCEPTED','found-1')", 'SUBMITTED'],
            ['refused by supplier', "SELECT public.reconcile_provider_submit_unknown($1,'REJECTED')", 'REFUNDED'],
            ['late save', "SELECT public.job_submitted($1,'crun','found-2')", 'SUBMITTED']]) {
            await check(`38 C25 ${why}, then ${end}: nothing waits any more`, async () => {
                const u = await user(), id = await make(u);
                assert.equal(await status(), word); assert.deepEqual(await waiting(), [id]);
                assert.equal((await val(sql, [id])).ok, true); assert.equal((await job(id)).state, state);
                assert.equal(await status(), 'ok none'); assert.deepEqual(await waiting(), []);
                assert.equal((await release(id)).code, 'NOT_WAITING_FOR_STAFF');
                const before = await picture(id); await settle(); assert.equal(await picture(id), before);
                assert.equal((await refunds(id)).length, state === 'REFUNDED' ? 1 : 0);
                if (why === 'failed') await several(u, LIMIT);
                await settle(); const next = await sounds(u); await settle(); await isHeld(next);
                assert.equal((await alerts())[0].event_count, 1); // the job that ended is not counted
            });
        }
    }
    await check('40 every settings change is logged with old and new; an empty name is refused', async () => {
        const last = () => one("SELECT * FROM private.unknown_submit_change_log WHERE kind='setting' ORDER BY id DESC LIMIT 1");
        await q("UPDATE public.unknown_submit_policy SET hold_minutes=20,updated_by='Alex'");
        const l = await last();
        assert.deepEqual([l.actor, l.old_values.hold_minutes, l.new_values.hold_minutes, l.db_role], ['Alex', 15, 20, await val('SELECT session_user')]);
        assert.ok(Date.now() - l.at < 60_000);
        for (const by of ['', ' ', null, 'a@example.invalid']) await assert.rejects(q('UPDATE public.unknown_submit_policy SET hold_minutes=30,updated_by=$1', [by]), /updated_by/);
        assert.equal((await last()).id, l.id);
        await q('DELETE FROM public.unknown_submit_policy'); const gone = await last();
        assert.deepEqual([gone.new_values, gone.old_values.hold_minutes], [null, 20]);
        await q("INSERT INTO public.unknown_submit_policy(updated_by) VALUES('Alex')");
        assert.deepEqual([(await last()).old_values, (await last()).new_values.enabled], [null, false]);
        for (const sql of ["UPDATE private.unknown_submit_change_log SET actor='x'", 'DELETE FROM private.unknown_submit_change_log',
            'TRUNCATE private.unknown_submit_change_log', 'TRUNCATE public.unknown_submit_policy']) await assert.rejects(q(sql), /refuses/);
    });
    await check('41 two words only, each in its case, the most serious first', async () => {
        assert.deepEqual(await val('SELECT public.unknown_jobs_status()'), { status: 'ok', reason: 'none' });
        const young = []; for (let i = 0; i < 3; i++) { const u = await user(); young.push(await sounds(u, { marked: 2 })); }
        assert.equal(await status(), 'warn supplier_unclear');
        await policy({ enabled: false }); const old = await sounds(await user(), { marked: 90 });
        assert.equal(await status(), 'warn settle_off');
        await policy({ enabled: true, daily_refund_limit: 1 }); await settle(); await refunded(old);
        const u = { id: await val('SELECT user_id FROM public.jobs WHERE id=$1', [old]) };
        await sounds(u, { marked: 80 }); await settle(); assert.equal(await status(), 'warn staff_review');
        await sounds(await user(), { marked: 31, inputs: { kind: 'chat' } }); assert.equal(await status(), 'critical excluded_waiting');
        const late = await sounds(await user(), { marked: 76 }); assert.equal(await status(), 'critical overdue');
        await q("INSERT INTO public.unknown_submit_settlements(job_id,user_id,kind,failures) SELECT id,user_id,'generic',5 FROM public.jobs WHERE id=$1", [late]);
        assert.equal(await status(), 'critical settle_failed');
        await q("UPDATE public.unknown_submit_heartbeat SET beat_at=now()-interval '11 minutes'");
        assert.equal(await status(), 'critical settle_stalled');
        await policy({ enabled: false }); assert.equal(await status(), 'critical settle_failed');
        await settle(); await policy({ enabled: true }); assert.equal(await status(), 'critical settle_failed');
        await q('DELETE FROM public.unknown_submit_heartbeat'); assert.equal(await status(), 'critical settle_stalled');
        await settle();
    });
    await check('41 a repeated note does not hide an old job from the alert', async () => {
        const id = await sounds(await user(), { marked: 4, created: 76 }); assert.equal(await status(), 'critical overdue');
        await age(id, 2, 76); assert.equal(await status(), 'ok none');
        await age(id, 74, 74); assert.equal(await status(), 'ok none');
    });
    await check('42 switch off with old jobs is never overdue', async () => {
        await policy({ enabled: false }); await sounds(await user(), { marked: 10_000 });
        assert.equal(await status(), 'warn settle_off');
    });
    await check('43 lip sync has its own later limit', async () => {
        const id = await sounds(await user(), { marked: 1 });
        const since = (m) => q(`INSERT INTO public.music_video_lip_sync_dispatch(job_id,state,updated_at) VALUES($1,'UNKNOWN',now()-interval '1 minute'*$2)
            ON CONFLICT(job_id) DO UPDATE SET updated_at=EXCLUDED.updated_at`, [id, m]);
        await since(44); assert.equal(await status(), 'ok none'); await since(46); assert.equal(await status(), 'critical excluded_waiting');
    });
    await check('44 three jobs of one account are no supplier warning, three accounts are', async () => {
        const u = await user(); for (let i = 0; i < 3; i++) await sounds(u, { marked: 16 });
        await sounds(await user(), { marked: 16 }); assert.equal(await status(), 'ok none');
        await sounds(await user(), { marked: 16 }); assert.equal(await status(), 'warn supplier_unclear');
        await settle(); assert.equal(await status(), 'warn supplier_unclear'); // refunded ones still count
    });
    await check('C24 no hold without its alert', async () => {
        const u = await user(); await several(u, LIMIT); await settle();
        const id = await sounds(u), before = await picture(id), undo = await breakStep('public.security_alerts', 'INSERT', 'true');
        try { const run = await settle(); assert.deepEqual([run.held, run.failed], [0, 1]); } finally { await undo(); }
        const r = await record(id); assert.deepEqual([r.staff_hold_at, r.failures], [null, 1]);
        assert.equal(await picture(id), before); assert.deepEqual(await alerts(), []);
        // The alert rule itself is gone: nothing is written, and that counts as a failure too.
        const rule = await one("DELETE FROM public.security_rules WHERE rule_id='SEC-009' RETURNING *");
        try { await retryNow(id); assert.equal((await settle()).failed, 1); assert.equal((await record(id)).staff_hold_at, null); } finally {
            await q('INSERT INTO public.security_rules SELECT * FROM jsonb_populate_record(NULL::public.security_rules,$1::jsonb)', [JSON.stringify(rule)]);
        }
        await retryNow(id); await settle(); await isHeld(id); assert.equal((await alerts()).length, 1);
    });
    await check('C26 a job stopped after five failures is released and refunded once; each release is logged', async () => {
        const id = await stopped(await user()); await settle(); await held(id);
        assert.equal((await release(id, 'Alex')).ok, true);
        assert.equal(await status(), 'ok none');
        const r = await record(id); assert.deepEqual([r.failures, r.staff_hold_at], [0, null]); assert.ok(r.next_try_at <= new Date());
        const undo = await breakStep('public.ledger_entries', 'INSERT', 'NEW.delta>0');
        try { for (let i = 0; i < 5; i++) { assert.equal((await settle()).failed, 1); await retryNow(id); } } finally { await undo(); }
        await settle(); await held(id); assert.equal(await status(), 'critical settle_failed');
        assert.equal((await release(id, 'Sam', 'approved_exception')).ok, true);
        await settle(); await settle(); await refunded(id, { by: 'staff' });
        assert.deepEqual(await logs(id), [{ actor: 'Alex', reason: 'not_found_at_supplier', kind: 'release' }, { actor: 'Sam', reason: 'approved_exception', kind: 'release' }]);
    });
    await check('C26 release and task found at the same moment, in both orders: one result', async () => {
        const accept = "SELECT public.reconcile_provider_submit_unknown($1,'ACCEPTED','found-3') AS r", free = "SELECT public.release_unknown_submit($1,'Alex','not_found_at_supplier',gen_random_uuid()) AS r";
        for (const [first, second, answers] of [[free, accept, [true, true]], [accept, free, [true, false]]]) {
            const [id] = await atLimit(await user()), a = await connect(), b = await connect();
            try {
                await a.query('BEGIN'); const one = (await a.query(first, [id])).rows[0].r;
                const wait = later(b, second, [id]); await blocked(b.processID);
                await a.query('COMMIT'); const two = (await wait).rows[0].r;
                assert.deepEqual([one.ok, two.ok], answers);
            } finally { await a.end(); await b.end(); }
            await settle(); assert.deepEqual(await job(id), { state: 'SUBMITTED', error_code: null, provider_job_id: 'found-3' });
            assert.equal((await refunds(id)).length, 0);
        }
    });
    /** Everything a release could change for one job, as text. */
    const trace = async (id) => JSON.stringify([await picture(id), await record(id), await q('SELECT * FROM private.unknown_submit_change_log ORDER BY id')]);
    await check('the same release sent again gets the first answer and changes nothing', async () => {
        const u = await user(), [id] = await atLimit(u), key = randomUUID(), again = () => release(id, 'Alex', 'not_found_at_supplier', key);
        const first = await again(); assert.deepEqual(first, { ok: true, job_id: id });
        const same = async () => { const before = await trace(id); assert.deepEqual(await again(), first); assert.equal(await trace(id), before); };
        await same(); assert.equal((await logs(id)).length, 1);
        assert.equal(await val('SELECT idempotency_key FROM private.unknown_submit_change_log WHERE job_id=$1', [id]), key);
        await settle(); await refunded(id, { by: 'staff' }); await same();
        await q("UPDATE public.unknown_submit_settlements SET updated_at=now()-interval '91 days' WHERE job_id=$1", [id]);
        assert.equal(await val('SELECT public.prune_unknown_submit_settlements()'), 1); await same(); assert.equal(await record(id), undefined);
    });
    await check('a late repeat does not release a job that is held again; a new key does', async () => {
        const id = await stopped(await user()), key = randomUUID(), old = () => release(id, 'Alex', 'not_found_at_supplier', key);
        assert.equal((await old()).ok, true); await stopAgain(id);
        assert.equal(await status(), 'critical settle_failed'); const before = await trace(id);
        assert.deepEqual(await old(), { ok: true, job_id: id }); assert.equal(await trace(id), before);
        await settle(); await held(id); assert.deepEqual(await waiting(), [id]);
        assert.equal((await release(id)).ok, true); await settle(); await refunded(id, { by: 'staff' }); assert.equal((await logs(id)).length, 2);
    });
    for (const [what, change] of [['job', (c, other) => [other, c[1], c[2]]], ['staff name', (c) => [c[0], 'Sam', c[2]]], ['reason', (c) => [c[0], c[1], 'approved_exception']]]) {
        await check(`a used key with another ${what} is refused and changes nothing`, async () => {
            const [id, other] = await atLimit(await user(), 2), key = randomUUID(), call = [id, 'Alex', 'not_found_at_supplier'];
            assert.equal((await release(...call, key)).ok, true); const before = [await trace(id), await trace(other)];
            assert.deepEqual(await release(...change(call, other), key), { ok: false, code: 'IDEMPOTENCY_CONFLICT' });
            assert.deepEqual([await trace(id), await trace(other)], before); await isHeld(other);
        });
    }
    await check('a release without a key is refused; a refused release leaves its key free', async () => {
        const [id] = await atLimit(await user()), key = randomUUID(), before = await trace(id);
        assert.deepEqual(await release(id, 'Alex', 'not_found_at_supplier', null), { ok: false, code: 'INVALID_IDEMPOTENCY_KEY' });
        for (const [args, code] of [[[id, 'a@b.invalid'], 'INVALID_STAFF'], [[id, 'Alex', 'other'], 'INVALID_REASON'], [[randomUUID()], 'JOB_NOT_FOUND']]) {
            assert.equal((await release(args[0], args[1] ?? 'Alex', args[2] ?? 'not_found_at_supplier', key)).code, code);
        }
        assert.equal(await trace(id), before);
        const early = await sounds(await user(), { marked: 1 }); assert.equal((await release(early, 'Alex', 'not_found_at_supplier', key)).code, 'NOT_WAITING_FOR_STAFF');
        assert.equal((await release(id, 'Alex', 'not_found_at_supplier', key)).ok, true);
    });
    await check('one key sent twice at the same moment: one release, also for two jobs', async () => {
        const free = "SELECT public.release_unknown_submit($1,'Alex','not_found_at_supplier',$2) AS r";
        for (const twoJobs of [false, true]) {
            const [id, other] = await atLimit(await user(), 2), next = twoJobs ? other : id, key = randomUUID(), a = await connect(), b = await connect();
            try {
                await a.query('BEGIN'); assert.equal((await a.query(free, [id, key])).rows[0].r.ok, true);
                const wait = later(b, free, [next, key]); await blocked(b.processID);
                await a.query('COMMIT');
                assert.deepEqual((await wait).rows[0].r, twoJobs ? { ok: false, code: 'IDEMPOTENCY_CONFLICT' } : { ok: true, job_id: id });
            } finally { await a.end(); await b.end(); }
            assert.equal(await val('SELECT count(*)::int FROM private.unknown_submit_change_log WHERE idempotency_key=$1', [key]), 1);
            await isHeld(other); await settle(); // the released one ends here
        }
    });
    await check('the guide: one key for each listed job, and the saved command can be sent again', async () => {
        const ids = await atLimit(await user(), 2), rows = await q(await guideSql('held-jobs')), command = await guideSql('release');
        assert.equal(new Set(rows.map((r) => r.release_key)).size, 2); assert.doesNotMatch(command, /gen_random_uuid/);
        const row = rows.find((r) => r.job_id === ids[0]);
        const sql = Object.entries({ '<job uuid>': row.job_id, '<work name>': 'Alex', '<release key>': row.release_key }).reduce((s, [k, v]) => s.replace(k, v), command);
        assert.doesNotMatch(sql, /</);
        for (let i = 0; i < 2; i++) assert.deepEqual(await val(sql), { ok: true, job_id: ids[0] });
        assert.equal((await logs(ids[0])).length, 1); await isHeld(ids[1]);
        await assert.rejects(q(command), (e) => e.code === '22P02'); // a placeholder left in
    });
    await check('the staff list shows what is needed and only open work', async () => {
        const [id] = await atLimit(await user()); await sounds(await user(), { marked: 2 });
        const rows = await q(await guideSql('held-jobs')); assert.equal(rows.length, 1);
        assert.deepEqual([rows[0].job_id, rows[0].provider, rows[0].model_id, rows[0].credits, rows[0].kind, rows[0].why], [id, 'crun', 'suno-sounds', 4, 'generic', 'held']);
        assert.ok(Number(rows[0].cost) > 0); assert.ok(rows[0].unknown_since instanceof Date);
        assert.equal((await job(id)).error_code, UNKNOWN);
    });
    await check('the guide finds a supplier task that another job already uses, wherever it is saved', async () => {
        const sql = await guideSql('task-links'), u = await user();
        const uses = async (task) => (await q(sql.replace('<supplier task id>', task))).map((r) => `${r.job_id} ${r.saved_in}`).sort();
        const taken = await sounds(u), free = `task-${taken}`;
        assert.deepEqual(await uses(free), []);
        await val("SELECT public.job_submitted($1,'crun',$2)", [taken, free]);
        assert.deepEqual(await uses(free), [`${taken} jobs`]);
        // A song whose send record has the task before the job does.
        const song = (await music(u)).jobs[0];
        await q("UPDATE public.crun_dispatch SET state='ACCEPTED',provider_job_id=$2 WHERE job_id=$1", [song, `late-${song}`]);
        assert.deepEqual(await uses(`late-${song}`), [`${song} crun_dispatch`]);
        const shot = await sounds(u);
        await q("INSERT INTO public.music_video_dispatch(job_id,endpoint,payload,state,resolved_at,attempt_token) VALUES($1,'crun:google/veo3-1-lite-t2v','{}','UNKNOWN',now(),gen_random_uuid())", [shot]);
        const rows = await q((await guideSql('video-shot')).replace('<job uuid>', shot));
        assert.equal(rows.length, 1); assert.equal(rows[0].state, 'UNKNOWN');
        const refund = async () => (await val("SELECT public.reconcile_music_video_dispatch_unknown($1,$2,'REJECTED',NULL)", [shot, rows[0].attempt_token])).code;
        assert.equal(await refund(), 'UNKNOWN_TOO_YOUNG');
    });
    // The list that staff read before the switch goes on. It must name the jobs of the first run and change nothing.
    const readOnly = async (sql) => {
        const c = await connect();
        try { await c.query('BEGIN READ ONLY'); return (await c.query(sql)).rows; } finally { await c.query('ROLLBACK'); await c.end(); }
    };
    const before = async () => new Map((await readOnly(await guideSql('waiting-jobs'))).map((r) => [r.job_id, r]));
    await check('the list before switch-on names exactly the jobs of the first run', async () => {
        await policy({ enabled: false, batch_limit: 5 });
        const u = await user(), seven = await several(u, 7, 90), plain = (await fal(await user(), { marked: 60 })).id;
        const song = (await music(await user(), { marked: 50 })).jobs[0], young = await sounds(await user(), { marked: 2 });
        const chat = await sounds(await user(), { marked: 70, inputs: { kind: 'chat' } }), free = await freeJob(await user(), { marked: 45 });
        const jobs = [...seven, plain, song, young, chat, free], pictures = await Promise.all(jobs.map(picture));
        const list = await before(); assert.equal(list.size, jobs.length);
        assert.deepEqual(await Promise.all(jobs.map(picture)), pictures);
        const of = (id) => { const r = list.get(id); return [r.product, r.kind, r.supplier, r.credits, r.first_run, r.outcome]; };
        for (const id of seven.slice(0, 5)) assert.deepEqual(of(id), ['suno-sounds', 'generic', 'crun', 4, true, 'refund']);
        for (const id of seven.slice(5)) assert.deepEqual(of(id), ['suno-sounds', 'generic', 'crun', 4, false, 'hold for staff']);
        assert.deepEqual(of(plain), ['uat-sfx-fal', 'fal', 'fal', 10, false, 'refund']);
        assert.deepEqual(of(song).slice(1, 3), ['music', 'crun']); assert.equal(list.get(song).outcome, 'refund');
        assert.equal(list.get(young).first_run, false); assert.equal(list.get(young).outcome, 'refund');
        assert.deepEqual(of(chat).slice(4), [false, 'own flow']); assert.equal(list.get(free).credits, 0);
        const r = list.get(seven[0]);
        assert.equal(Number(r.refund_total), 5 * 4 + 10 + list.get(song).credits + 4); assert.equal(Number(r.staff_total), 2 * 4);
        assert.ok(Number(r.supplier_cost) > 0); assert.match(r.waiting_for, /^0d 01:30$/);
        assert.equal(new Set(seven.map((id) => list.get(id).account_no)).size, 1);
        assert.notEqual(r.account_no, list.get(plain).account_no);
        // Switch on: the first run takes the jobs that the list named, and the later runs do what it said.
        await policy({ enabled: true }); assert.equal((await settle()).settled, 5);
        for (const id of jobs) assert.equal((await job(id)).state, list.get(id).first_run ? 'REFUNDED' : 'DEBITED', id);
        assert.equal(await status(), 'critical overdue'); // expected while old jobs wait for their run
        await settle(); await settle(); assert.notEqual(await status(), 'critical overdue');
        for (const id of seven.slice(5)) await isHeld(id);
        for (const id of [plain, song, free]) assert.equal((await job(id)).state, 'REFUNDED');
        for (const id of [young, chat]) await held(id);
    });
    await check('the list follows every setting: waiting time, batch, limit, earlier refunds, release and failure', async () => {
        const u = await user(), [waits] = await atLimit(u), first = await stopped(await user()), next = await sounds(u, { marked: 20 });
        let list = await before();
        assert.deepEqual([waits, first, next].map((id) => list.get(id).outcome), ['waits for staff', 'waits for staff', 'hold for staff']);
        assert.deepEqual([waits, first, next].map((id) => list.get(id).first_run), [false, false, true]);
        assert.deepEqual([list.get(next).refund_total, list.get(next).staff_total].map(Number), [0, 12]);
        await release(waits); list = await before();
        assert.deepEqual([list.get(waits).outcome, list.get(waits).first_run], ['refund', true]);
        await policy({ daily_refund_limit: null }); assert.equal((await before()).get(next).outcome, 'refund');
        await policy({ hold_minutes: 30 }); assert.equal((await before()).get(next).first_run, false);
        await policy({ hold_minutes: 15, batch_limit: 1 }); list = await before();
        assert.equal([...list.values()].filter((r) => r.first_run).length, 1);
        assert.deepEqual(Object.keys(list.get(next)), ['job_id', 'account_no', 'created_at', 'waiting_for', 'product', 'kind', 'supplier', 'credits',
            'supplier_cost', 'first_run', 'outcome', 'refund_total', 'staff_total']); // no account id, prompt or other content
    });
    await check('the check after a run shows one refund for each job and correct balances', async () => {
        const u = await user(), paid = await sounds(u), free = await freeJob(await user()), odd = await sounds(await user());
        await settle();
        const rows = new Map((await readOnly(await guideSql('run-check'))).map((r) => [r.job_id, r]));
        assert.equal(rows.size, 3);
        for (const id of [paid, odd, free]) assert.deepEqual([rows.get(id).state, rows.get(id).result], ['REFUNDED', 'ok']);
        await q("INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason,job_id) SELECT user_id,4,0,'refund:by hand',id FROM public.jobs WHERE id=$1", [odd])
            .then(() => assert.fail('a second refund entry was accepted'), (e) => assert.equal(e.code, '23505'));
        await q('UPDATE public.credit_balances SET balance=balance+1 WHERE user_id=$1', [u.id]);
        const wrong = await readOnly(await guideSql('run-check'));
        assert.deepEqual(wrong.filter((r) => r.result !== 'ok').map((r) => r.job_id), [paid]);
        await q('UPDATE public.credit_balances SET balance=balance-1 WHERE user_id=$1', [u.id]);
    });
    await check('staff free the place of a refunded fal job that never ran, once, and no other place', async () => {
        const list = async () => new Map((await q(await guideSql('fal-place-list'))).map((r) => [r.job_id, r]));
        const free = async (id) => (await q((await guideSql('fal-place-free')).replace('<job uuid>', id)));
        const held2 = (id) => val('SELECT released_at IS NULL FROM public.fal_capacity_reservations WHERE job_id=$1', [id]);
        const u = await user(), gone = (await fal(u)).id, ran = await fal(u), open = (await fal(u, { marked: 2 })).id;
        await settle(); await refunded(gone); await refunded(ran.id); await held(open);
        assert.equal((await val("SELECT public.record_fal_dispatch($1,$2,'ACCEPTED',$3)", [ran.id, ran.token, `fal-${ran.id}`])).ok, true);
        let rows = await list();
        assert.equal(rows.get(gone).next_step, 'look it up at fal'); assert.equal(rows.get(ran.id).next_step, 'fal ran it: keep the place');
        assert.equal(rows.has(open), false);
        const was = await picture(gone).then(JSON.parse), others = await Promise.all([ran.id, open].map(picture));
        for (const id of [ran.id, open]) assert.deepEqual(await free(id), []); // refuses both
        assert.equal((await free(gone)).length, 1); assert.deepEqual(await free(gone), []);
        await val('SELECT public.release_fal_capacity()');
        assert.deepEqual([await held2(gone), await held2(ran.id), await held2(open)], [false, true, true]);
        assert.equal(await val('SELECT release_reason FROM public.fal_capacity_reservations WHERE job_id=$1', [gone]), 'REJECTED');
        rows = await list(); assert.equal(rows.has(gone), false); assert.equal(rows.has(ran.id), true);
        await q('SELECT public.recover_fal_dispatch(25)'); await settle(); // a second refund would come from here
        assert.equal((await refunds(gone)).length, 1); await refunded(gone);
        const now = await picture(gone).then(JSON.parse);
        assert.deepEqual([now.job, now.ledger, now.balance], [was.job, was.ledger, was.balance]);
        assert.deepEqual(await Promise.all([picture(open)]), [others[1]]);
    });
} finally { await finish(); }
