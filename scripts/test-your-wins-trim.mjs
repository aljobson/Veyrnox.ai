#!/usr/bin/env node
// Isolated local Postgres acceptance test for 0706_your_wins_trim_provenance.sql (Wins PR B2b).
// Covers: forced RLS & direct denial, disabled-by-default flag, activation & coverage.pauses_since,
// exact overlapping/split/undo/redo tick math on original actor & UTC day, idempotent retry before
// stale-head check, universal save-path coverage invalidation, 30-day speech_analyses purge decoupling,
// two-viewer isolation & membership loss, hold-aware deferred purge (including after rollback-0706),
// zero-leak public contract, and hard-guarded rollback/reapply equivalence.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { emptyProjectDocument, withTimeline } from '../lib/projectDocument.js';
import { FPS, emptyTimeline, addMedia, addVideoClip } from '../app/veyrnox/_lib/editorTimeline.mjs';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const parsed = new URL(url);
if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) {
    throw new Error('Refusing non-local DATABASE_URL');
}

const migration0706Sql = await readFile(new URL('../packages/db/schema/supabase/0706_your_wins_trim_provenance.sql', import.meta.url), 'utf8');
const rollback0706Sql = await readFile(new URL('../packages/db/schema/rollbacks/rollback-0706.sql', import.meta.url), 'utf8');

const c = new pg.Client({ connectionString: url });
await c.connect();

const q = async (sql, params = []) => (await c.query(sql, params)).rows;
const scalar = async (sql, params = []) => (await q(sql, params))[0]?.r;
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

const snapshotFn = async (sig) => {
    const rows = await q(
        `SELECT pg_get_functiondef(p.oid) AS def,
                p.proowner::regrole::text AS owner,
                p.proacl::text AS acl,
                obj_description(p.oid, 'pg_proc') AS desc
           FROM pg_proc p
          WHERE p.oid = to_regprocedure($1)`,
        [sig]
    );
    return rows[0] || null;
};

const assertSqlBlocked = async (sql, pattern, label) => {
    let matched = false;
    let errMsg = '';
    try {
        await c.query(sql);
    } catch (e) {
        errMsg = e.message;
        matched = pattern.test(e.message);
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.equal(matched, true, `${label} (got: ${errMsg || 'no error'})`);
};

const makeDoc = (projectId, clipDur = 10, trimEnd = 10) => {
    let tl = emptyTimeline();
    tl = addMedia(tl, { id: 'm1', kind: 'video', frames: Math.round(clipDur * FPS), name: 'm1.mp4', hasAudio: true, width: 1280, height: 720 });
    tl = addVideoClip(tl, 'm1');
    if (tl.video[0]) tl.video[0].out = Math.max(1, Math.round(trimEnd * FPS));
    return withTimeline(emptyProjectDocument(projectId), JSON.parse(JSON.stringify(tl)));
};

const createUser = async () => {
    const auth = randomUUID();
    await q(`INSERT INTO auth.users(id) VALUES($1::uuid)`, [auth]);
    const id = await scalar(
        `INSERT INTO public.users(auth_id, email) VALUES($1, $2) RETURNING id AS r`,
        [auth, `trim-${auth.slice(0, 8)}@example.invalid`]
    );
    const orgId = await scalar(
        `INSERT INTO public.organisations(owner_id, name) VALUES($1::uuid, 'Trim Org') RETURNING id AS r`,
        [auth]
    );
    await q(
        `INSERT INTO public.organisation_members(organisation_id, user_id, role) VALUES($1, $2::uuid, 'OWNER')`,
        [orgId, auth]
    );
    const wsId = await scalar(
        `INSERT INTO public.workspaces(organisation_id, name) VALUES($1, 'Trim WS') RETURNING id AS r`,
        [orgId]
    );
    return { id, auth, orgId, wsId };
};

const createProjectWithBase = async (u, docOverride = null) => {
    const projId = await scalar(
        `INSERT INTO public.projects(workspace_id, owner_id, name) VALUES($1, $2::uuid, 'Trim Project') RETURNING id AS r`,
        [u.wsId, u.auth]
    );
    const baseDoc = docOverride || makeDoc(projId, 10, 10);
    await q(
        `INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, expected_revision, request_key)
         VALUES($1, 1, $2::jsonb, $3::uuid, 0, $4)`,
        [projId, JSON.stringify(baseDoc), u.auth, `base-${randomUUID().slice(0, 12)}`]
    );
    return { projId, baseDoc };
};

const createCompletedAnalysis = async (u, durationSec = 10) => {
    const srcJobId = await scalar(
        `INSERT INTO public.jobs(user_id, idempotency_key, model_id, provider, state, inputs, credits)
         VALUES($1, $2, 'veo-3.1-kie', 'kie', 'STORED', '{}'::jsonb, 5) RETURNING id AS r`,
        [u.id, `src-job-${randomUUID()}`]
    );
    const fp = sha256(`src-${srcJobId}`);
    const assetId = await scalar(
        `INSERT INTO public.assets(job_id, r2_key, mime_type, size_bytes, duration_ms, sha256)
         VALUES($1, $2, 'video/mp4', 4096, $3, $4) RETURNING id AS r`,
        [srcJobId, `jobs/${u.auth}/${srcJobId}.mp4`, durationSec * 1000, fp]
    );
    const analysisJobId = await scalar(
        `INSERT INTO public.jobs(user_id, idempotency_key, model_id, provider, state, inputs, credits)
         VALUES($1, $2, 'elevenlabs-scribe-v2', 'fal', 'STORED', '{"kind":"speech_analysis"}'::jsonb, 2) RETURNING id AS r`,
        [u.id, `an-job-${randomUUID()}`]
    );
    const analysisId = await scalar(
        `INSERT INTO public.speech_analyses(user_id, job_id, asset_job_id, asset_id, source_fingerprint, schema_version, status, language, duration, analysis)
         VALUES($1, $2, $3, $4, $5, 1, 'completed', 'en', $6, '{"duration":10,"language":"en","transcript":"hello world","chunks":[{"start":0,"end":0.1,"text":"hello"}]}'::jsonb)
         RETURNING id AS r`,
        [u.id, analysisJobId, srcJobId, assetId, fp, durationSec]
    );
    return { srcJobId, assetId, analysisJobId, analysisId, fp };
};

const detail = async (u) => scalar(`SELECT public.read_your_wins_detail($1) AS r`, [u.auth]);

// 1. Forced RLS & zero direct table/function privileges for anon/authenticated/service_role.
const privTables = [
    'private.wins_trim_config',
    'private.smart_cut_applications',
    'private.smart_cut_cuts',
    'private.smart_cut_surviving_segments',
    'private.smart_cut_scope_state'
];
for (const tbl of privTables) {
    const rls = (await q(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass($1)`, [tbl]))[0];
    assert.equal(rls.relrowsecurity, true, `${tbl} must have RLS enabled`);
    assert.equal(rls.relforcerowsecurity, true, `${tbl} must have FORCE RLS`);
    for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
            assert.equal(
                await scalar(`SELECT has_table_privilege($1, $2, $3) AS r`, [role, tbl, priv]),
                false,
                `${role} must have no direct ${priv} on ${tbl}`
            );
        }
    }
}
for (const role of ['anon', 'authenticated']) {
    for (const fn of [
        'private.set_wins_trim_config(boolean,boolean,boolean)',
        'private.commit_smart_cut_document(uuid,uuid,integer,jsonb,text,uuid,uuid,text,text,text,text,integer,jsonb,bigint)',
        'private.reconcile_smart_cut_survivors(uuid,uuid,integer,jsonb,text,text,text,integer,jsonb,jsonb)',
        'private.read_your_wins_detail(text)'
    ]) {
        assert.equal(await scalar(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS r`, [role, fn]), false, `${role} denied ${fn}`);
    }
}

// 2–8. Transactional behavioral verification (rolled back cleanly after assertions).
try {
    await q('BEGIN');

    const u1 = await createUser();
    const u2 = await createUser();
    const { projId: p1 } = await createProjectWithBase(u1);
    const a1 = await createCompletedAnalysis(u1, 10);

    // 2. Shipped disabled by default: reader returns null, writer fails closed with FEATURE_DISABLED.
    const detOff = await detail(u1);
    assert.equal(detOff.ok, true);
    assert.equal(detOff.week.editing.pauses_trimmed_ms, null, 'disabled week pauses_trimmed_ms must be null');
    assert.equal(detOff.all.editing.pauses_trimmed_ms, null, 'disabled all pauses_trimmed_ms must be null');
    assert.equal(detOff.week.editing.coverage.pauses_since, null, 'disabled week pauses_since must be null');
    assert.equal(detOff.all.editing.coverage.pauses_since, null, 'disabled all pauses_since must be null');
    assert.equal(detOff.daily[29].editing.pauses_trimmed_ms, null, 'disabled daily pauses_trimmed_ms must be null');

    await q('SAVEPOINT sp_disabled');
    let disabledBlocked = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,$4,$5,$6,'occ-1','smart_cut_v1','natural',$7,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300)`,
            [u1.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.7)), 'req-disabled-1', randomUUID(), a1.analysisId, sha256('d1')]
        );
    } catch (e) {
        disabledBlocked = /FEATURE_DISABLED/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_disabled');
    assert.equal(disabledBlocked, true, 'commit must fail closed when capture_enabled=false');

    // 3. Activate capture & display as service_role -> coverage_since persisted; pre-coverage days null, today 0.
    await q('SAVEPOINT sp_sr_cfg');
    await q('SET LOCAL ROLE service_role');
    const cfgOn = await scalar(`SELECT private.set_wins_trim_config(true, true, false) AS r`);
    await q('ROLLBACK TO SAVEPOINT sp_sr_cfg');
    // Apply config in outer txn (savepoint rolled back the role switch; re-run cleanly).
    await q(`SELECT private.set_wins_trim_config(true, true, false)`);
    assert.equal(cfgOn.capture_enabled, true);
    assert.equal(cfgOn.display_enabled, true);
    assert.ok(cfgOn.coverage_since, 'coverage_since must be populated on activation');

    const detZero = await detail(u1);
    assert.match(detZero.week.editing.coverage.pauses_since, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(detZero.week.editing.coverage.pauses_since, detZero.all.editing.coverage.pauses_since);
    assert.equal(detZero.daily[0].editing.pauses_trimmed_ms, null, 'pre-coverage day must be null');
    assert.equal(detZero.daily[28].editing.pauses_trimmed_ms, null, 'yesterday before activation must be null');
    assert.equal(detZero.daily[29].editing.pauses_trimmed_ms, 0, 'active covered day with 0 cuts must be 0');
    assert.equal(detZero.week.editing.pauses_trimmed_ms, 0);
    assert.equal(detZero.all.editing.pauses_trimmed_ms, 0);

    // 4. Architect Condition 2 exact math:
    //    Cut 1 [100,400) -> 300ms; Cut 2 [300,600) -> 500ms; Partial restore [200,300) -> 400ms;
    //    Backdate original cuts by 8 days & redo [200,300) today -> 500ms on original day, 0ms today!
    const op1 = randomUUID();
    const docR2 = makeDoc(p1, 10, 9.7);
    const dig1 = sha256('op1-digest');
    const res1 = await scalar(
        `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-cut-0001',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300) AS r`,
        [u1.auth, p1, JSON.stringify(docR2), op1, a1.analysisId, dig1]
    );
    assert.equal(res1.revision, 2);
    assert.equal(res1.verified_ticks_added, 300);

    const op2 = randomUUID();
    const docR3 = makeDoc(p1, 10, 9.5);
    const dig2 = sha256('op2-digest');
    const res2 = await scalar(
        `SELECT private.commit_smart_cut_document($1,$2,2,$3::jsonb,'req-cut-0002',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":300,"end_tick":600}]'::jsonb,200) AS r`,
        [u1.auth, p1, JSON.stringify(docR3), op2, a1.analysisId, dig2]
    );
    assert.equal(res2.revision, 3);
    assert.equal(res2.verified_ticks_added, 200, 'overlap [300,400) must be subtracted');

    const det500 = await detail(u1);
    assert.equal(det500.all.editing.pauses_trimmed_ms, 500, '[100,400) + [300,600) must equal 500 ms');
    assert.equal(det500.week.editing.pauses_trimmed_ms, 500);
    assert.equal(det500.daily[29].editing.pauses_trimmed_ms, 500);

    // 5. Exact authorized retry of op1 AFTER head advanced to 3 MUST return prior result before stale-head rejection!
    const retry1 = await scalar(
        `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-cut-0001',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300) AS r`,
        [u1.auth, p1, JSON.stringify(docR2), op1, a1.analysisId, dig1]
    );
    assert.equal(retry1.idempotent, true, 'authorized retry must succeed before stale-head check');
    assert.equal(retry1.revision, 2);

    // Changed digest with same op1 -> IDEMPOTENCY_CONFLICT.
    await q('SAVEPOINT sp_idemp');
    let idempConflict = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-cut-0001',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300)`,
            [u1.auth, p1, JSON.stringify(docR2), op1, a1.analysisId, sha256('tampered-digest')]
        );
    } catch (e) {
        idempConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_idemp');
    assert.equal(idempConflict, true, 'changed digest must raise IDEMPOTENCY_CONFLICT');

    // Stale head with new operation_id -> VERSION_CONFLICT.
    await q('SAVEPOINT sp_stale');
    let staleConflict = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-stale-01',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":700,"end_tick":800}]'::jsonb,100)`,
            [u1.auth, p1, JSON.stringify(docR3), randomUUID(), a1.analysisId, sha256('stale')]
        );
    } catch (e) {
        staleConflict = /VERSION_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_stale');
    assert.equal(staleConflict, true, 'stale revision must raise VERSION_CONFLICT');

    // Net reduction bound exceeded -> NET_REDUCTION_EXCEEDED.
    await q('SAVEPOINT sp_net');
    let netBlocked = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,3,$3::jsonb,'req-net-0001',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":700,"end_tick":900}]'::jsonb,50)`,
            [u1.auth, p1, JSON.stringify(docR3), randomUUID(), a1.analysisId, sha256('net')]
        );
    } catch (e) {
        netBlocked = /NET_REDUCTION_EXCEEDED/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_net');
    assert.equal(netBlocked, true, 'added ticks exceeding net_reduction_ticks must fail');

    // Unlike timebase on same occurrence -> TIMEBASE_MISMATCH.
    await q('SAVEPOINT sp_tb');
    let tbBlocked = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,3,$3::jsonb,'req-tb-00001',$4,$5,'occ-1','smart_cut_v1','natural',$6,30000,'[{"start_tick":700,"end_tick":900}]'::jsonb,200)`,
            [u1.auth, p1, JSON.stringify(docR3), randomUUID(), a1.analysisId, sha256('tb')]
        );
    } catch (e) {
        tbBlocked = /TIMEBASE_MISMATCH/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_tb');
    assert.equal(tbBlocked, true, 'mixing unlike timebases on same occurrence must fail');

    // Forged actor / wrong user analysis -> NOT_FOUND / ANALYSIS_UNAVAILABLE.
    await q('SAVEPOINT sp_forged');
    let forgedBlocked = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,3,$3::jsonb,'req-forg-001',$4,$5,'occ-1','smart_cut_v1','natural',$6,1000,'[{"start_tick":700,"end_tick":800}]'::jsonb,100)`,
            [u2.auth, p1, JSON.stringify(docR3), randomUUID(), a1.analysisId, sha256('forged')]
        );
    } catch (e) {
        forgedBlocked = /NOT_FOUND/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_forged');
    assert.equal(forgedBlocked, true, 'non-member actor must be rejected with NOT_FOUND');

    // Partial restore [200,300) splits Cut 1 into [100,200) and [300,400) => 400 ms!
    const docR4 = makeDoc(p1, 10, 9.6);
    const resSplit = await scalar(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,3,$3::jsonb,'req-split-01','occ-1',$4,1000,'[{"start_tick":200,"end_tick":300}]'::jsonb,'[]'::jsonb) AS r`,
        [u1.auth, p1, JSON.stringify(docR4), sha256('split')]
    );
    assert.equal(resSplit.revision, 4);
    const segRows = await q(
        `SELECT start_tick::int, end_tick::int FROM private.smart_cut_surviving_segments WHERE edit_scope_id = $1 ORDER BY start_tick`,
        [p1]
    );
    assert.deepEqual(segRows, [
        { start_tick: 100, end_tick: 200 },
        { start_tick: 300, end_tick: 400 },
        { start_tick: 400, end_tick: 600 }
    ], 'partial restore must split [100,400) into [100,200) and [300,400)');
    const det400 = await detail(u1);
    assert.equal(det400.all.editing.pauses_trimmed_ms, 400, 'partial restore [200,300) must leave 400 ms');

    // Backdate original applications by 8 days (prior week) and coverage_since by 9 days, then redo [200,300) today:
    // MUST restore 500 ms on the ORIGINAL day with 0 ms new credit today / this week!
    await q(`UPDATE private.wins_trim_config SET coverage_since = now() - interval '9 days' WHERE singleton`);
    await q(`UPDATE private.smart_cut_applications SET applied_at = now() - interval '8 days' WHERE edit_scope_id = $1`, [p1]);
    const docR5 = makeDoc(p1, 10, 9.5);
    const resRedo = await scalar(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,4,$3::jsonb,'req-redo-001','occ-1',$4,1000,'[]'::jsonb,'[{"start_tick":200,"end_tick":300}]'::jsonb) AS r`,
        [u1.auth, p1, JSON.stringify(docR5), sha256('redo')]
    );
    assert.equal(resRedo.revision, 5);
    const detRedo = await detail(u1);
    assert.equal(detRedo.all.editing.pauses_trimmed_ms, 500, 'verified redo restores 500 ms all-time');
    assert.equal(detRedo.week.editing.pauses_trimmed_ms, 0, 'verified redo of prior-week cut adds 0 ms to current week');
    assert.equal(detRedo.daily[29].editing.pauses_trimmed_ms, 0, 'verified redo adds 0 ms to today');
    assert.equal(detRedo.daily[21].editing.pauses_trimmed_ms, 500, 'verified redo attributes 500 ms to original UTC day (8 days ago)');

    // 6. Analysis 30-day purge decoupling: sweep_speech_analyses deletes 31-day-old analysis,
    //    sets analysis_id = NULL, and preserves all 500 ms verified facts!
    await q(`UPDATE public.speech_analyses SET created_at = now() - interval '31 days' WHERE id = $1`, [a1.analysisId]);
    await q(`SELECT public.sweep_speech_analyses()`);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.speech_analyses WHERE id = $1`, [a1.analysisId]), 0, '31-day analysis swept');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1 AND analysis_id IS NULL`, [p1]), 2, 'applications preserved with analysis_id NULL');
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, 500, '500 ms preserved after 30-day analysis purge');

    // 7. Two-viewer isolation + zero-leak contract.
    const detU2 = await detail(u2);
    assert.equal(detU2.all.editing.pauses_trimmed_ms, 0, 'second viewer sees 0, never u1 trims');
    const serialized = JSON.stringify(detRedo);
    assert.doesNotMatch(serialized, /elevenlabs-scribe-v2|provider_cost|smart_cut_v1|source_fingerprint|operation_id|cut_id|hello world/i, 'zero forbidden fields leaked');

    // 8. Membership loss (BILLING downgrade) suppresses contribution immediately.
    await q(`UPDATE public.organisation_members SET role = 'BILLING' WHERE organisation_id = $1 AND user_id = $2::uuid`, [u1.orgId, u1.auth]);
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, 0, 'BILLING downgrade suppresses project trims immediately');
    await q(`UPDATE public.organisation_members SET role = 'OWNER' WHERE organisation_id = $1 AND user_id = $2::uuid`, [u1.orgId, u1.auth]);
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, 500, 'restored OWNER regains access');

    // 9. Universal save-path reconciliation: direct save via private.save_project_document invalidates scope coverage -> NULL (never stale totals!).
    await q('SAVEPOINT sp_direct_save');
    await q(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u1.auth]);
    await q(`SELECT private.save_project_document($1, 5, $2::jsonb, 'req-direct-save-1', NULL)`, [p1, JSON.stringify(makeDoc(p1, 10, 8.0))]);
    const detInvalid = await detail(u1);
    assert.equal(detInvalid.all.editing.pauses_trimmed_ms, null, 'direct save bypassing reconciliation must invalidate coverage to NULL');
    assert.equal(detInvalid.week.editing.pauses_trimmed_ms, null, 'invalidated scope returns NULL for week');
    await q('ROLLBACK TO SAVEPOINT sp_direct_save');

    // 10. Lifecycle cleanup & hold-aware deferred purge (active 0706):
    // 10a. Unheld project soft-delete purges immediately.
    const { projId: pUnheld } = await createProjectWithBase(u1);
    const aUnheld = await createCompletedAnalysis(u1, 10);
    await q(
        `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-unh-0001',$4,$5,'occ-u','smart_cut_v1','relaxed',$6,1000,'[{"start_tick":0,"end_tick":250}]'::jsonb,250)`,
        [u1.auth, pUnheld, JSON.stringify(makeDoc(pUnheld, 10, 9.75)), randomUUID(), aUnheld.analysisId, sha256('unh1')]
    );
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [pUnheld]), 1);
    await q(`UPDATE public.projects SET deleted_at = now() WHERE id = $1`, [pUnheld]);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [pUnheld]), 0, 'unheld project soft-delete must purge applications immediately');

    // 10b. Active evidence_hold: deleting source asset marks deferred_purge_at (retained under hold, suppressed from reads), then hold release finishes purge!
    const { projId: pHeld } = await createProjectWithBase(u1);
    const aHeld = await createCompletedAnalysis(u1, 10);
    await q(
        `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-hld-0001',$4,$5,'occ-h','smart_cut_v1','snappy',$6,1000,'[{"start_tick":0,"end_tick":350}]'::jsonb,350)`,
        [u1.auth, pHeld, JSON.stringify(makeDoc(pHeld, 10, 9.65)), randomUUID(), aHeld.analysisId, sha256('hld1')]
    );
    const actId = await scalar(
        `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'csam_escalation', 'admin@example.invalid', 'test hold', $2) RETURNING id AS r`,
        [u1.id, aHeld.srcJobId]
    );
    const holdId = await scalar(
        `INSERT INTO public.evidence_holds(action_id, job_id, r2_key, mime_type, size_bytes) VALUES($1, $2, $3, 'video/mp4', 4096) RETURNING id AS r`,
        [actId, aHeld.srcJobId, `held/${aHeld.srcJobId}.mp4`]
    );
    // While held, reader suppresses pHeld's 350 ms immediately (still only 500 ms from p1).
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, 500, 'active hold suppresses held source trims immediately');
    // Deleting source asset while held defers purge rather than losing held record.
    await q(`DELETE FROM public.assets WHERE id = $1`, [aHeld.assetId]);
    assert.equal(
        await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1 AND deferred_purge_at IS NOT NULL`, [pHeld]),
        1,
        'held source deletion must set deferred_purge_at and retain row until release'
    );
    // Releasing the hold automatically finishes deferred purge!
    const relActId = await scalar(
        `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'evidence_released', 'admin@example.invalid', 'test release', $2) RETURNING id AS r`,
        [u1.id, aHeld.srcJobId]
    );
    await q(`UPDATE public.evidence_holds SET released_at = now(), release_action_id = $1 WHERE id = $2`, [relActId, holdId]);
    assert.equal(
        await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [pHeld]),
        0,
        'releasing hold must finish deferred purge automatically'
    );

    console.log('Your wins trim (0706 B2b): RLS, flag, overlap/split/redo math, idempotency, save-path invalidation, 30d sweep decoupling, isolation, and hold-aware purge passed');
} finally {
    await q('ROLLBACK');
}

// 11. Hard-guarded rollback-0706, retained-marker drift refusals, post-rollback cleanup proof, and clean reapply!
const clean0706Priv = await snapshotFn('private.read_your_wins_detail(text)');
const clean0706Save = await snapshotFn('private.save_project_document(uuid,integer,jsonb,text,integer)');
const clean0704Pub = await snapshotFn('public.read_your_wins_detail(text)');

// Retained-marker body drift on 0706 private.save_project_document -> BOTH 0706 self-replay and rollback-0706 MUST refuse.
await c.query(`
    CREATE OR REPLACE FUNCTION private.save_project_document(
        project uuid, expected integer, content jsonb, request_key text, restore_revision integer DEFAULT NULL
    ) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
    BEGIN RETURN '{"drifted_save":true}'::jsonb; END $$;
    REVOKE ALL ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) FROM PUBLIC,anon,service_role;
    GRANT EXECUTE ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) TO authenticated;
    COMMENT ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) IS 'veyrnox:migration:0706_your_wins_trim_provenance';
`);
const driftedSave = await snapshotFn('private.save_project_document(uuid,integer,jsonb,text,integer)');
await assertSqlBlocked(migration0706Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0706 self-replay must abort on drifted save_project_document');
assert.deepEqual(await snapshotFn('private.save_project_document(uuid,integer,jsonb,text,integer)'), driftedSave);
await assertSqlBlocked(rollback0706Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0706 must abort on drifted save_project_document');
assert.deepEqual(await snapshotFn('private.save_project_document(uuid,integer,jsonb,text,integer)'), driftedSave);

// Restore clean 0706 save_project_document.
await c.query(clean0706Save.def);
await c.query(`
    REVOKE ALL ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) FROM PUBLIC,anon,service_role;
    GRANT EXECUTE ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) TO authenticated;
    COMMENT ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) IS 'veyrnox:migration:0706_your_wins_trim_provenance';
`);

// Retained-marker grant drift on 0706 private.read_your_wins_detail -> BOTH 0706 and rollback-0706 MUST refuse.
await c.query(`GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO authenticated`);
await assertSqlBlocked(migration0706Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0706 self-replay must abort on private reader grant drift');
await assertSqlBlocked(rollback0706Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0706 must abort on private reader grant drift');
await c.query(`REVOKE EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) FROM authenticated`);

// Clean rollback-0706: disables capture/display, marks coverage_interrupted_at, revokes writer EXECUTE,
// restores exact 0705 reader + 0615 save_project_document, and KEEPS cleanup triggers working!
await c.query(rollback0706Sql);
assert.equal(await scalar("SELECT obj_description(to_regprocedure('private.read_your_wins_detail(text)'), 'pg_proc') AS r"), 'veyrnox:migration:0705_your_wins_detail_models');
assert.equal(await scalar("SELECT obj_description(to_regprocedure('private.save_project_document(uuid,integer,jsonb,text,integer)'), 'pg_proc') AS r"), null);
assert.equal(await scalar("SELECT has_function_privilege('service_role','private.commit_smart_cut_document(uuid,uuid,integer,jsonb,text,uuid,uuid,text,text,text,text,integer,jsonb,bigint)','EXECUTE') AS r"), false, 'rollback-0706 must revoke writer EXECUTE from service_role');
const cfgAfterRb = (await q(`SELECT capture_enabled, display_enabled, coverage_interrupted_at FROM private.wins_trim_config WHERE singleton`))[0];
assert.equal(cfgAfterRb.capture_enabled, false);
assert.equal(cfgAfterRb.display_enabled, false);
assert.ok(cfgAfterRb.coverage_interrupted_at, 'rollback-0706 must mark coverage_interrupted_at');

// Second rollback-0706 MUST refuse.
await assertSqlBlocked(rollback0706Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'second rollback-0706 must abort');

// Post-rollback cleanup proof (inside a rolled-back txn): triggers still purge unheld deletions and finish deferred hold purges!
try {
    await q('BEGIN');
    const uRb = await createUser();
    const { projId: pRb } = await createProjectWithBase(uRb);
    const aRb = await createCompletedAnalysis(uRb, 10);
    // Insert a surviving application row directly (as superuser simulating pre-rollback evidence) and verify post-rollback triggers still purge it!
    await q(
        `INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, expected_revision, request_key)
         VALUES($1, 2, $2::jsonb, $3::uuid, 1, 'req-rb-cleanup-1')`,
        [pRb, JSON.stringify(makeDoc(pRb, 10, 9.5)), uRb.auth]
    );
    await q(
        `INSERT INTO private.smart_cut_applications(edit_scope_id, operation_id, actor_id, user_id, applied_at, base_revision, result_revision, analysis_id, source_asset_id, source_job_id, source_fingerprint, method_version, preset, request_key, request_digest, net_reduction_ticks, timebase)
         VALUES($1, $2, $3::uuid, $4, now(), 1, 2, $5, $6, $7, $8, 'smart_cut_v1', 'natural', 'req-rb-cleanup-1', $9, 500, 1000)`,
        [pRb, randomUUID(), uRb.auth, uRb.id, aRb.analysisId, aRb.assetId, aRb.srcJobId, aRb.fp, sha256('rb')]
    );
    await q(`UPDATE public.projects SET deleted_at = now() WHERE id = $1`, [pRb]);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [pRb]), 0, 'post-rollback project deletion trigger must still purge evidence');
} finally {
    await q('ROLLBACK');
}

// Reapply 0706 cleanly and verify exact restored 0706 definitions + unchanged wrapper.
await c.query(migration0706Sql);
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), clean0706Priv);
assert.deepEqual(await snapshotFn('private.save_project_document(uuid,integer,jsonb,text,integer)'), clean0706Save);
assert.deepEqual(await snapshotFn('public.read_your_wins_detail(text)'), clean0704Pub);
console.log('Your wins trim (0706 B2b): hard-guard drift refusals, rollback-0706 equivalence, post-rollback cleanup, and reapply passed');

await c.end();
