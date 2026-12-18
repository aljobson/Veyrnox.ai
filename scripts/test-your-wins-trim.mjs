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
    'private.smart_cut_scope_state',
    'private.smart_cut_reconciliations',
    'private.smart_cut_revision_kinds'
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

    // 2b. Finding 4: display-only startup MUST NOT start coverage_since or invent zeros.
    await q('SAVEPOINT sp_display_only');
    await q(`SET LOCAL ROLE service_role`);
    const cfgDispOnly = await scalar(`SELECT private.set_wins_trim_config(false, true, false) AS r`);
    await q(`RESET ROLE`);
    assert.equal(cfgDispOnly.capture_enabled, false);
    assert.equal(cfgDispOnly.display_enabled, true);
    assert.equal(cfgDispOnly.coverage_since, null, 'display-only startup must not create coverage_since');
    const detDispOnly = await detail(u1);
    assert.equal(detDispOnly.all.editing.pauses_trimmed_ms, null, 'display-only startup must return null, never 0');
    assert.equal(detDispOnly.week.editing.pauses_trimmed_ms, null, 'display-only startup week must return null');
    assert.equal(detDispOnly.all.editing.coverage.pauses_since, null, 'display-only startup pauses_since must be null');
    await q('ROLLBACK TO SAVEPOINT sp_display_only');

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
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, null, 'BILLING downgrade on only eligible scope returns null (unknown), never invented 0');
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
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, null, 'active hold returns null for affected range without disclosing hidden facts');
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

    // 10c. Releasing hold & completing deferred purge restores u1's clean 500 ms total.
    assert.equal((await detail(u1)).all.editing.pauses_trimmed_ms, 500, 'after deferred purge completes, remaining accessible total is 500 ms');

    // 10d. Finding 1: Project role overrides (both directions), REVIEWER read access, deleted caller,
    //      reconcile kind/rate parity, and unavailable source (commit & reader).
    await q('SAVEPOINT sp_f1_auth');
    const uRestr = await createUser();
    const uElev = await createUser();
    const uRev = await createUser();
    // uRestr: org EDITOR, project VIEWER -> must be DENIED writes on both commit & reconcile (even on retry).
    await q(`INSERT INTO public.organisation_members(organisation_id, user_id, role) VALUES($1, $2::uuid, 'EDITOR')`, [u1.orgId, uRestr.auth]);
    await q(`INSERT INTO public.project_members(project_id, user_id, role) VALUES($1, $2::uuid, 'VIEWER')`, [p1, uRestr.auth]);
    // uElev: org VIEWER, project EDITOR -> must be ALLOWED writes on both commit & reconcile.
    await q(`INSERT INTO public.organisation_members(organisation_id, user_id, role) VALUES($1, $2::uuid, 'VIEWER')`, [u1.orgId, uElev.auth]);
    await q(`INSERT INTO public.project_members(project_id, user_id, role) VALUES($1, $2::uuid, 'EDITOR')`, [p1, uElev.auth]);
    // uRev: org REVIEWER -> denied writes, ALLOWED to read own trims in read_your_wins_detail.
    await q(`INSERT INTO public.organisation_members(organisation_id, user_id, role) VALUES($1, $2::uuid, 'REVIEWER')`, [u1.orgId, uRev.auth]);

    const aRestr = await createCompletedAnalysis(uRestr, 10);
    await q('SAVEPOINT sp_f1_restr_commit');
    let restrCommitDenied = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,5,$3::jsonb,'req-restr-c1',$4,$5,'occ-restr','smart_cut_v1','natural',$6,1000,'[{"start_tick":0,"end_tick":100}]'::jsonb,100)`,
            [uRestr.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.4)), randomUUID(), aRestr.analysisId, sha256('restr-c1')]
        );
    } catch (e) {
        restrCommitDenied = /NOT_FOUND/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_restr_commit');
    assert.equal(restrCommitDenied, true, 'org EDITOR restricted to project VIEWER must be denied commit');

    await q('SAVEPOINT sp_f1_restr_rec');
    let restrRecDenied = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,5,$3::jsonb,'req-restr-r1','occ-1',$4,1000,'[{"start_tick":100,"end_tick":200}]'::jsonb,'[]'::jsonb)`,
            [uRestr.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.6)), sha256('restr-r1')]
        );
    } catch (e) {
        restrRecDenied = /NOT_FOUND/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_restr_rec');
    assert.equal(restrRecDenied, true, 'org EDITOR restricted to project VIEWER must be denied reconcile');

    // Org VIEWER elevated to project EDITOR succeeds on both commit and reconcile!
    const aElev = await createCompletedAnalysis(uElev, 10);
    const opElev = randomUUID();
    const docElev1 = makeDoc(p1, 10, 9.3);
    const resElevC = await scalar(
        `SELECT private.commit_smart_cut_document($1,$2,5,$3::jsonb,'req-elev-c1',$4,$5,'occ-elev','smart_cut_v1','natural',$6,1000,'[{"start_tick":0,"end_tick":200}]'::jsonb,200) AS r`,
        [uElev.auth, p1, JSON.stringify(docElev1), opElev, aElev.analysisId, sha256('elev-c1')]
    );
    assert.equal(resElevC.revision, 6, 'org VIEWER elevated to project EDITOR must succeed on commit');
    const docElev2 = makeDoc(p1, 10, 9.4);
    const resElevR = await scalar(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,6,$3::jsonb,'req-elev-r1','occ-elev',$4,1000,'[{"start_tick":0,"end_tick":100}]'::jsonb,'[]'::jsonb) AS r`,
        [uElev.auth, p1, JSON.stringify(docElev2), sha256('elev-r1')]
    );
    assert.equal(resElevR.revision, 7, 'org VIEWER elevated to project EDITOR must succeed on reconcile');
    assert.equal((await detail(uElev)).all.editing.pauses_trimmed_ms, 100, 'elevated editor sees own 100 ms trim');

    // Now demote uElev to project REVIEWER: write/retry denied, read STILL ALLOWED (REVIEWER included in reader)!
    await q(`UPDATE public.project_members SET role = 'REVIEWER' WHERE project_id = $1 AND user_id = $2::uuid`, [p1, uElev.auth]);
    assert.equal((await detail(uElev)).all.editing.pauses_trimmed_ms, 100, 'REVIEWER must still read accessible trims');
    await q('SAVEPOINT sp_f1_rev_retry');
    let revRetryDenied = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,6,$3::jsonb,'req-elev-r1','occ-elev',$4,1000,'[{"start_tick":0,"end_tick":100}]'::jsonb,'[]'::jsonb)`,
            [uElev.auth, p1, JSON.stringify(docElev2), sha256('elev-r1')]
        );
    } catch (e) {
        revRetryDenied = /NOT_FOUND/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_rev_retry');
    assert.equal(revRetryDenied, true, 'demoted REVIEWER must be denied even on reconcile retry');

    // Unavailable source (expired asset): commit fails closed AND reader returns null (no disclosure).
    await q(`UPDATE public.assets SET expires_at = now() - interval '1 minute' WHERE id = $1`, [aElev.assetId]);
    assert.equal((await detail(uElev)).all.editing.pauses_trimmed_ms, null, 'expired source makes affected trim range null (no disclosure)');
    await q(`UPDATE public.project_members SET role = 'EDITOR' WHERE project_id = $1 AND user_id = $2::uuid`, [p1, uElev.auth]);
    await q('SAVEPOINT sp_f1_unavail_src');
    let unavailSrcBlocked = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,7,$3::jsonb,'req-unavail-1',$4,$5,'occ-elev','smart_cut_v1','natural',$6,1000,'[{"start_tick":200,"end_tick":300}]'::jsonb,100)`,
            [uElev.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.2)), randomUUID(), aElev.analysisId, sha256('unavail-1')]
        );
    } catch (e) {
        unavailSrcBlocked = /SOURCE_UNAVAILABLE/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_unavail_src');
    assert.equal(unavailSrcBlocked, true, 'expired source asset must fail commit with SOURCE_UNAVAILABLE');

    // Deleted caller on reconcile -> UNAUTHORIZED.
    await q('SAVEPOINT sp_f1_del_caller');
    await q(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [uElev.id]);
    let delCallerBlocked = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,7,$3::jsonb,'req-del-rec1','occ-elev',$4,1000,'[{"start_tick":100,"end_tick":200}]'::jsonb,'[]'::jsonb)`,
            [uElev.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.5)), sha256('del-rec1')]
        );
    } catch (e) {
        delCallerBlocked = /UNAUTHORIZED/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_del_caller');
    assert.equal(delCallerBlocked, true, 'deleted caller must be rejected on reconcile with UNAUTHORIZED');

    // Reconcile unsupported document kind & rate limit parity.
    await q('SAVEPOINT sp_f1_rec_kind');
    let recKindBlocked = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,7,$3::jsonb,'req-kind-rec1','occ-elev',$4,1000,'[{"start_tick":100,"end_tick":200}]'::jsonb,'[]'::jsonb)`,
            [uElev.auth, p1, JSON.stringify({ schema_version: 4, project_id: p1, brief: {}, canvas: {}, oddlings: [] }), sha256('kind-rec1')]
        );
    } catch (e) {
        recKindBlocked = /UNSUPPORTED_TIMELINE|INVALID_DOCUMENT|KIND_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_rec_kind');
    assert.equal(recKindBlocked, true, 'reconcile must reject unsupported schema_version 4');

    await q('SAVEPOINT sp_f1_rec_rate');
    for (let i = 0; i < 30; i += 1) {
        await q(`INSERT INTO public.audit_events(request_id, actor_id, organisation_id, action, resource_id) VALUES(gen_random_uuid(), $1::uuid, $2, 'PROJECT_DOCUMENT_SAVED', $3)`, [uElev.auth, u1.orgId, p1]);
    }
    let recRateBlocked = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,7,$3::jsonb,'req-rate-rec1','occ-elev',$4,1000,'[{"start_tick":100,"end_tick":200}]'::jsonb,'[]'::jsonb)`,
            [uElev.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.5)), sha256('rate-rec1')]
        );
    } catch (e) {
        recRateBlocked = /RATE_LIMITED/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f1_rec_rate');
    assert.equal(recRateBlocked, true, 'reconcile must enforce 30/min rate limit');
    await q('ROLLBACK TO SAVEPOINT sp_f1_auth');

    // 10e. Finding 2: Duplicate redo across actors & UTC weeks (exact Architect counterexample) + mixed timebase after full undo.
    await q('SAVEPOINT sp_f2_dup_redo');
    const uA = await createUser();
    const uB = await createUser();
    const { projId: pDup } = await createProjectWithBase(uA);
    await q(`INSERT INTO public.organisation_members(organisation_id, user_id, role) VALUES($1, $2::uuid, 'EDITOR')`, [uA.orgId, uB.auth]);
    const aA = await createCompletedAnalysis(uA, 10);
    const aB = await createCompletedAnalysis(uB, 10);

    // Cut 1 by uA on [100,400) backdated 8 days ago (prior UTC week), then restore fully.
    const opA = randomUUID();
    await q(
        `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-dup-a1',$4,$5,'occ-dup','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300)`,
        [uA.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 9.7)), opA, aA.analysisId, sha256('dup-a1')]
    );
    await q(`UPDATE private.smart_cut_applications SET applied_at = now() - interval '8 days' WHERE edit_scope_id = $1 AND operation_id = $2`, [pDup, opA]);
    await q(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,'req-dup-u1','occ-dup',$4,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
        [uA.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 10)), sha256('dup-u1')]
    );

    // Mixed timebase after full undo (0 surviving segments) MUST still fail with TIMEBASE_MISMATCH!
    await q('SAVEPOINT sp_f2_mixed_tb_after_undo');
    let mixedTbAfterUndoBlocked = false;
    try {
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,3,$3::jsonb,'req-dup-tb1',$4,$5,'occ-dup','smart_cut_v1','natural',$6,30000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300)`,
            [uA.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 9.7)), randomUUID(), aA.analysisId, sha256('dup-tb1')]
        );
    } catch (e) {
        mixedTbAfterUndoBlocked = /TIMEBASE_MISMATCH/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f2_mixed_tb_after_undo');
    assert.equal(mixedTbAfterUndoBlocked, true, 'mixed timebase after full undo must fail with TIMEBASE_MISMATCH');

    // Cut 2 by uB on the SAME [100,400) today (current UTC week), then restore fully.
    const opB = randomUUID();
    await q(
        `SELECT private.commit_smart_cut_document($1,$2,3,$3::jsonb,'req-dup-b1',$4,$5,'occ-dup','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,300)`,
        [uB.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 9.7)), opB, aB.analysisId, sha256('dup-b1')]
    );
    await q(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,4,$3::jsonb,'req-dup-u2','occ-dup',$4,1000,'[{"start_tick":100,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
        [uB.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 10)), sha256('dup-u2')]
    );

    // Unqualified redo on [100,400) MUST reject with REDO_AMBIGUOUS (never double-insert 600 ms!).
    await q('SAVEPOINT sp_f2_ambig');
    let ambigBlocked = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,5,$3::jsonb,'req-dup-ambig','occ-dup',$4,1000,'[]'::jsonb,'[{"start_tick":100,"end_tick":400}]'::jsonb)`,
            [uA.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 9.7)), sha256('dup-ambig')]
        );
    } catch (e) {
        ambigBlocked = /REDO_AMBIGUOUS/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f2_ambig');
    assert.equal(ambigBlocked, true, 'ambiguous redo across two historical cuts must raise REDO_AMBIGUOUS');

    // Wrong timebase on reconcile MUST reject with TIMEBASE_MISMATCH.
    await q('SAVEPOINT sp_f2_rec_tb');
    let recTbBlocked = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,5,$3::jsonb,'req-dup-rtb','occ-dup',$4,30000,'[]'::jsonb,$5::jsonb)`,
            [uA.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 9.7)), sha256('dup-rtb'), JSON.stringify([{ start_tick: 100, end_tick: 400, operation_id: opA }])]
        );
    } catch (e) {
        recTbBlocked = /TIMEBASE_MISMATCH/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f2_rec_tb');
    assert.equal(recTbBlocked, true, 'wrong timebase on redo must raise TIMEBASE_MISMATCH');

    // Disambiguated redo bound to opA reinstates EXACTLY 300 ms once on uA's original UTC day (8 days ago), never 600 ms!
    await q(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,5,$3::jsonb,'req-dup-redo-a','occ-dup',$4,1000,'[]'::jsonb,$5::jsonb)`,
        [uA.auth, pDup, JSON.stringify(makeDoc(pDup, 10, 9.7)), sha256('dup-redo-a'), JSON.stringify([{ start_tick: 100, end_tick: 400, operation_id: opA }])]
    );
    const detA = await detail(uA);
    const detB = await detail(uB);
    assert.equal(detA.all.editing.pauses_trimmed_ms, 300, 'disambiguated redo attributes exactly 300 ms once, never 600');
    assert.equal(detA.week.editing.pauses_trimmed_ms, 0, 'disambiguated redo adds 0 ms to current week');
    assert.equal(detA.daily[21].editing.pauses_trimmed_ms, 300, 'disambiguated redo attributes 300 ms to original UTC day');
    assert.equal(detB.all.editing.pauses_trimmed_ms, 0, 'other actor uB gets 0 ms from uA redo');

    // Table-level overlap trigger prevents a second overlapping surviving segment across cuts.
    await q('SAVEPOINT sp_f2_overlap_trg');
    let overlapTrgBlocked = false;
    const appB = await scalar(`SELECT id AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1 AND operation_id = $2`, [pDup, opB]);
    try {
        await q(
            `INSERT INTO private.smart_cut_surviving_segments(edit_scope_id, cut_id, start_tick, end_tick, application_id, source_occurrence_id, timebase)
             VALUES($1, $2, 100, 400, $3, 'occ-dup', 1000)`,
            [pDup, `${opB}:1`, appB]
        );
    } catch (e) {
        overlapTrgBlocked = /OVERLAPPING_SURVIVING_SEGMENT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f2_overlap_trg');
    assert.equal(overlapTrgBlocked, true, 'surviving_segments trigger must block overlapping spans across cuts');
    await q('ROLLBACK TO SAVEPOINT sp_f2_dup_redo');

    // 10f. Finding 3: Reconciliation retry contract (exact retry, changed digest/intervals/occurrence conflict,
    //      ordinary save collision in both directions, and no-match restore refusal).
    await q('SAVEPOINT sp_f3_retry');
    const recKey = 'req-split-01'; // already used at rev 3 -> 4 (split [200,300) on occ-1)
    const exactRecRetry = await scalar(
        `SELECT private.reconcile_smart_cut_survivors($1,$2,3,$3::jsonb,$4,'occ-1',$5,1000,'[{"start_tick":200,"end_tick":300}]'::jsonb,'[]'::jsonb) AS r`,
        [u1.auth, p1, JSON.stringify(docR4), recKey, sha256('split')]
    );
    assert.equal(exactRecRetry.idempotent, true, 'exact reconcile retry returns idempotent: true even after rev 5');
    assert.equal(exactRecRetry.revision, 4, 'exact reconcile retry returns original revision 4');

    // Changed intervals with same key & same request_digest -> IDEMPOTENCY_CONFLICT (canonical_digest).
    await q('SAVEPOINT sp_f3_chg_iv');
    let chgIvConflict = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,3,$3::jsonb,$4,'occ-1',$5,1000,'[{"start_tick":200,"end_tick":250}]'::jsonb,'[]'::jsonb)`,
            [u1.auth, p1, JSON.stringify(docR4), recKey, sha256('split')]
        );
    } catch (e) {
        chgIvConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f3_chg_iv');
    assert.equal(chgIvConflict, true, 'same-key reconcile with changed intervals must raise IDEMPOTENCY_CONFLICT');

    // Changed occurrence with same key -> IDEMPOTENCY_CONFLICT.
    await q('SAVEPOINT sp_f3_chg_occ');
    let chgOccConflict = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,3,$3::jsonb,$4,'occ-other',$5,1000,'[{"start_tick":200,"end_tick":300}]'::jsonb,'[]'::jsonb)`,
            [u1.auth, p1, JSON.stringify(docR4), recKey, sha256('split')]
        );
    } catch (e) {
        chgOccConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f3_chg_occ');
    assert.equal(chgOccConflict, true, 'same-key reconcile with changed occurrence must raise IDEMPOTENCY_CONFLICT');

    // Collision with ordinary save (both directions):
    // Direction A: save_project_document using reconcile's request_key -> IDEMPOTENCY_CONFLICT.
    await q('SAVEPOINT sp_f3_col_save');
    await q(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u1.auth]);
    let saveColConflict = false;
    try {
        await q(`SELECT private.save_project_document($1, 3, $2::jsonb, $3, NULL)`, [p1, JSON.stringify(docR4), recKey]);
    } catch (e) {
        saveColConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f3_col_save');
    assert.equal(saveColConflict, true, 'ordinary save colliding with reconcile request_key must raise IDEMPOTENCY_CONFLICT');

    // Direction B: reconcile using ordinary save's request_key -> IDEMPOTENCY_CONFLICT.
    await q('SAVEPOINT sp_f3_col_rec');
    const ordDoc = makeDoc(p1, 10, 8.8);
    await q(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u1.auth]);
    await q(`SELECT private.save_project_document($1, 5, $2::jsonb, 'req-ord-save-01', NULL)`, [p1, JSON.stringify(ordDoc)]);
    let recColConflict = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,5,$3::jsonb,'req-ord-save-01','occ-1',$4,1000,'[{"start_tick":100,"end_tick":200}]'::jsonb,'[]'::jsonb)`,
            [u1.auth, p1, JSON.stringify(ordDoc), sha256('col-rec')]
        );
    } catch (e) {
        recColConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f3_col_rec');
    assert.equal(recColConflict, true, 'reconcile colliding with ordinary save request_key must raise IDEMPOTENCY_CONFLICT');

    // No-match restore MUST fail with RESTORE_UNMATCHED and MUST NOT advance reconciled_revision.
    await q('SAVEPOINT sp_f3_nomatch');
    const revBeforeNoMatch = await scalar(`SELECT reconciled_revision AS r FROM private.smart_cut_scope_state WHERE edit_scope_id = $1`, [p1]);
    let noMatchBlocked = false;
    try {
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,5,$3::jsonb,'req-nomatch-01','occ-1',$4,1000,'[{"start_tick":900,"end_tick":950}]'::jsonb,'[]'::jsonb)`,
            [u1.auth, p1, JSON.stringify(makeDoc(p1, 10, 9.5)), sha256('nomatch')]
        );
    } catch (e) {
        noMatchBlocked = /RESTORE_UNMATCHED/.test(e.message);
    }
    await q('ROLLBACK TO SAVEPOINT sp_f3_nomatch');
    assert.equal(noMatchBlocked, true, 'no-match restore must raise RESTORE_UNMATCHED');
    assert.equal(
        await scalar(`SELECT reconciled_revision AS r FROM private.smart_cut_scope_state WHERE edit_scope_id = $1`, [p1]),
        revBeforeNoMatch,
        'no-match restore must not advance reconciled_revision'
    );
    await q('ROLLBACK TO SAVEPOINT sp_f3_retry');

    // 10g. Finding 4: Stopping capture automatically records interruption; interrupted coverage returns
    //      NULL pauses_trimmed_ms (never 0) and reports the last good coverage.pauses_since;
    //      restarting capture begins a new measured epoch (with genuinely measured zero = 0).
    await q('SAVEPOINT sp_f4_interrupted');
    const lastGoodSince = (await detail(u1)).all.editing.coverage.pauses_since;
    assert.ok(lastGoodSince, 'active coverage must have lastGoodSince');
    await q(`SET LOCAL ROLE service_role`);
    const cfgStopped = await scalar(`SELECT private.set_wins_trim_config(false, true, false) AS r`);
    await q(`RESET ROLE`);
    assert.ok(cfgStopped.coverage_interrupted_at, 'stopping capture must automatically set coverage_interrupted_at');
    const detInt = await detail(u1);
    assert.equal(detInt.all.editing.pauses_trimmed_ms, null, 'interrupted coverage must return null, never 0');
    assert.equal(detInt.week.editing.pauses_trimmed_ms, null, 'interrupted coverage week must return null');
    assert.equal(detInt.daily[29].editing.pauses_trimmed_ms, null, 'interrupted coverage daily must return null');
    assert.equal(detInt.all.editing.coverage.pauses_since, lastGoodSince, 'interrupted coverage must report last good pauses_since');

    // Restarting capture creates a new measured epoch; pre-gap cuts excluded, genuinely measured zero = 0.
    await q(`SET LOCAL ROLE service_role`);
    const cfgRestarted = await scalar(`SELECT private.set_wins_trim_config(true, true, false) AS r`);
    await q(`RESET ROLE`);
    assert.equal(cfgRestarted.coverage_interrupted_at, null, 'restarted capture clears coverage_interrupted_at');
    assert.notEqual(new Date(cfgRestarted.coverage_since).toISOString(), lastGoodSince, 'restarted capture starts a new measured epoch');
    const detRestarted = await detail(u1);
    assert.equal(detRestarted.all.editing.pauses_trimmed_ms, 0, 'new measured epoch with no post-epoch cuts reports genuinely measured 0');
    await q('ROLLBACK TO SAVEPOINT sp_f4_interrupted');

    // 10h. Pass 3 blocker regression: hold-aware receipt purge on account deletion (0347 auth_id replacement),
    //      project soft-deletion, and source asset deletion (unheld AND held-then-released), preserving
    //      immutable project_document_versions and post-purge ordinary-save IDEMPOTENCY_CONFLICT rejection.
    const placeHold = async (userId, jobId, reason) => {
        const actId = await scalar(
            `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'csam_escalation', 'admin@example.invalid', $2, $3) RETURNING id AS r`,
            [userId, reason, jobId]
        );
        return scalar(
            `INSERT INTO public.evidence_holds(action_id, job_id, r2_key, mime_type, size_bytes) VALUES($1, $2, $3, 'video/mp4', 4096) RETURNING id AS r`,
            [actId, jobId, `held/${jobId}-${reason}.mp4`]
        );
    };
    const releaseHold = async (userId, jobId, holdId) => {
        const relActId = await scalar(
            `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'evidence_released', 'admin@example.invalid', 'test release', $2) RETURNING id AS r`,
            [userId, jobId]
        );
        await q(`UPDATE public.evidence_holds SET released_at = now(), release_action_id = $1 WHERE id = $2`, [relActId, holdId]);
    };
    const setupActualReconciliation = async (tag) => {
        const u = await createUser();
        const { projId } = await createProjectWithBase(u);
        const a = await createCompletedAnalysis(u, 10);
        const commitKey = `req-p3-commit-${tag}`;
        const recKey = `req-p3-rec-${tag}`;
        const docCommit = makeDoc(projId, 10, 9.5);
        const docRec = makeDoc(projId, 10, 9.7);
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,$4,$5,$6,'occ-p3','smart_cut_v1','natural',$7,1000,'[{"start_tick":100,"end_tick":600}]'::jsonb,500)`,
            [u.auth, projId, JSON.stringify(docCommit), commitKey, randomUUID(), a.analysisId, sha256(`c-${tag}`)]
        );
        await q(
            `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,$4,'occ-p3',$5,1000,'[{"start_tick":200,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
            [u.auth, projId, JSON.stringify(docRec), recKey, sha256(`r-${tag}`)]
        );
        const revCount = await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]);
        assert.equal(revCount, 3, `${tag}: base + commit + reconcile revisions present`);
        assert.equal(
            await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]),
            1,
            `${tag}: reconciliation receipt created`
        );
        return { u, projId, a, commitKey, recKey, docCommit, docRec };
    };

    // 10h-1. Account deletion (0347 auth_id replacement): unheld immediate purge + immutable history preserved.
    await q('SAVEPOINT sp_p3_acct_unheld');
    {
        const { u, projId } = await setupActualReconciliation('acct-unheld');
        await q(
            `UPDATE public.users
                SET email = 'deleted-' || id::text || '@erased.invalid',
                    auth_id = 'erased:' || id::text,
                    deleted_at = now(),
                    updated_at = now()
              WHERE id = $1`,
            [u.id]
        );
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'account erasure (unheld) must purge reconciliation receipt even when auth_id is replaced');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'account erasure (unheld) must purge applications');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'account erasure must leave immutable project_document_versions unchanged');
    }
    await q('ROLLBACK TO SAVEPOINT sp_p3_acct_unheld');

    // 10h-2. Account deletion (0347 auth_id replacement): held then released.
    await q('SAVEPOINT sp_p3_acct_held');
    {
        const { u, projId, a } = await setupActualReconciliation('acct-held');
        const holdId = await placeHold(u.id, a.srcJobId, 'p3-acct-hold');
        await q(
            `UPDATE public.users
                SET email = 'deleted-' || id::text || '@erased.invalid',
                    auth_id = 'erased:' || id::text,
                    deleted_at = now(),
                    updated_at = now()
              WHERE id = $1`,
            [u.id]
        );
        const heldRec = (await q(`SELECT deferred_purge_at FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]))[0];
        assert.ok(heldRec && heldRec.deferred_purge_at, 'held account erasure must defer reconciliation receipt purge');
        await releaseHold(u.id, a.srcJobId, holdId);
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'hold release must finish deferred receipt purge after account erasure');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'hold release must finish deferred application purge');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'held account erasure + release must leave immutable project_document_versions unchanged');
    }
    await q('ROLLBACK TO SAVEPOINT sp_p3_acct_held');

    // 10h-3. Project soft-deletion: unheld immediate purge + held then released.
    await q('SAVEPOINT sp_p3_proj_unheld');
    {
        const { projId } = await setupActualReconciliation('proj-unheld');
        await q(`UPDATE public.projects SET deleted_at = now() WHERE id = $1`, [projId]);
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'project soft-deletion (unheld) must purge reconciliation receipt');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'project soft-deletion (unheld) must purge applications');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'project soft-deletion must leave immutable project_document_versions unchanged');
    }
    await q('ROLLBACK TO SAVEPOINT sp_p3_proj_unheld');

    await q('SAVEPOINT sp_p3_proj_held');
    {
        const { u, projId, a } = await setupActualReconciliation('proj-held');
        const holdId = await placeHold(u.id, a.srcJobId, 'p3-proj-hold');
        await q(`UPDATE public.projects SET deleted_at = now() WHERE id = $1`, [projId]);
        const heldRec = (await q(`SELECT deferred_purge_at FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]))[0];
        assert.ok(heldRec && heldRec.deferred_purge_at, 'held project soft-deletion must defer reconciliation receipt purge');
        await releaseHold(u.id, a.srcJobId, holdId);
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'hold release must finish deferred receipt purge after project soft-deletion');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'held project soft-deletion + release must leave immutable project_document_versions unchanged');
    }
    await q('ROLLBACK TO SAVEPOINT sp_p3_proj_held');

    // 10h-4. Source asset deletion: unheld immediate purge + post-purge ordinary-save IDEMPOTENCY_CONFLICT preserved.
    await q('SAVEPOINT sp_p3_src_unheld');
    {
        const { u, projId, a, commitKey, recKey, docCommit, docRec } = await setupActualReconciliation('src-unheld');
        await q(`DELETE FROM public.assets WHERE id = $1`, [a.assetId]);
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'source deletion (unheld) must purge reconciliation receipt');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'source deletion (unheld) must purge applications');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'source deletion must leave immutable project_document_versions unchanged');

        // Post-purge ordinary save reusing purged reconciliation request_key MUST still raise IDEMPOTENCY_CONFLICT!
        await q('SAVEPOINT sp_p3_postpurge_rec');
        let postPurgeRecConflict = false;
        try {
            await q(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u.auth]);
            await q(`SET LOCAL ROLE authenticated`);
            await q(`SELECT private.save_project_document($1, 2, $2::jsonb, $3, NULL)`, [projId, JSON.stringify(docRec), recKey]);
        } catch (e) {
            postPurgeRecConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
        }
        await q('ROLLBACK TO SAVEPOINT sp_p3_postpurge_rec');
        assert.equal(postPurgeRecConflict, true, 'ordinary save reusing purged reconciliation request_key must still raise IDEMPOTENCY_CONFLICT');

        // Post-purge ordinary save reusing purged commit request_key MUST still raise IDEMPOTENCY_CONFLICT!
        await q('SAVEPOINT sp_p3_postpurge_commit');
        let postPurgeCommitConflict = false;
        try {
            await q(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [u.auth]);
            await q(`SET LOCAL ROLE authenticated`);
            await q(`SELECT private.save_project_document($1, 1, $2::jsonb, $3, NULL)`, [projId, JSON.stringify(docCommit), commitKey]);
        } catch (e) {
            postPurgeCommitConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
        }
        await q('ROLLBACK TO SAVEPOINT sp_p3_postpurge_commit');
        assert.equal(postPurgeCommitConflict, true, 'ordinary save reusing purged commit request_key must still raise IDEMPOTENCY_CONFLICT');
    }
    await q('ROLLBACK TO SAVEPOINT sp_p3_src_unheld');

    // 10h-5. Source asset deletion: held then released (clears source_asset_id, refuses replay while deferred, purges on release).
    await q('SAVEPOINT sp_p3_src_held');
    {
        const { u, projId, a, recKey, docRec } = await setupActualReconciliation('src-held');
        const holdId = await placeHold(u.id, a.srcJobId, 'p3-src-hold');
        await q(`DELETE FROM public.assets WHERE id = $1`, [a.assetId]);
        const heldRec = (await q(`SELECT deferred_purge_at, source_asset_id FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]))[0];
        assert.ok(heldRec && heldRec.deferred_purge_at, 'held source deletion must defer reconciliation receipt purge');
        assert.equal(heldRec.source_asset_id, null, 'held source deletion must clear source_asset_id on deferred receipt');

        await q('SAVEPOINT sp_p3_src_held_retry');
        let deferredReplayBlocked = false;
        try {
            await q(
                `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,$4,'occ-p3',$5,1000,'[{"start_tick":200,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
                [u.auth, projId, JSON.stringify(docRec), recKey, sha256('r-src-held')]
            );
        } catch (e) {
            deferredReplayBlocked = /IDEMPOTENCY_CONFLICT/.test(e.message);
        }
        await q('ROLLBACK TO SAVEPOINT sp_p3_src_held_retry');
        assert.equal(deferredReplayBlocked, true, 'deferred-purge reconciliation receipt must not replay');

        await releaseHold(u.id, a.srcJobId, holdId);
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'hold release must finish deferred receipt purge after source deletion');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'held source deletion + release must leave immutable project_document_versions unchanged');
    }
    await q('ROLLBACK TO SAVEPOINT sp_p3_src_held');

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

// Post-rollback cleanup proof (inside a rolled-back txn): triggers still purge BOTH applications
// AND reconciliation receipts across account erasure (0347 auth_id replacement), project soft-deletion,
// source asset deletion, and held-then-released deferred purge, leaving project_document_versions unchanged!
try {
    await q('BEGIN');
    const seedPreRollbackReceipt = async (tag) => {
        const uRb = await createUser();
        const { projId: pRb } = await createProjectWithBase(uRb);
        const aRb = await createCompletedAnalysis(uRb, 10);
        await q(
            `INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, expected_revision, request_key)
             VALUES($1, 2, $2::jsonb, $3::uuid, 1, $4),
                   ($1, 3, $5::jsonb, $3::uuid, 2, $6)`,
            [pRb, JSON.stringify(makeDoc(pRb, 10, 9.5)), uRb.auth, `req-rb-app-${tag}`, JSON.stringify(makeDoc(pRb, 10, 9.7)), `req-rb-rec-${tag}`]
        );
        await q(
            `INSERT INTO private.smart_cut_applications(edit_scope_id, operation_id, actor_id, user_id, applied_at, base_revision, result_revision, analysis_id, source_asset_id, source_job_id, source_fingerprint, method_version, preset, request_key, request_digest, canonical_digest, net_reduction_ticks, timebase)
             VALUES($1, $2, $3::uuid, $4, now(), 1, 2, $5, $6, $7, $8, 'smart_cut_v1', 'natural', $9, $10, $11, 500, 1000)`,
            [pRb, randomUUID(), uRb.auth, uRb.id, aRb.analysisId, aRb.assetId, aRb.srcJobId, aRb.fp, `req-rb-app-${tag}`, sha256(`rb-a-${tag}`), sha256(`rb-ac-${tag}`)]
        );
        await q(
            `INSERT INTO private.smart_cut_reconciliations(edit_scope_id, actor_id, user_id, request_key, operation_kind, base_revision, result_revision, source_occurrence_id, source_asset_id, source_job_id, timebase, request_digest, canonical_digest)
             VALUES($1, $2::uuid, $3, $4, 'reconcile_survivors', 2, 3, 'occ-rb', $5, $6, 1000, $7, $8)`,
            [pRb, uRb.auth, uRb.id, `req-rb-rec-${tag}`, aRb.assetId, aRb.srcJobId, sha256(`rb-r-${tag}`), sha256(`rb-rc-${tag}`)]
        );
        return { uRb, pRb, aRb };
    };

    // 1) Post-rollback project soft-deletion
    const rbProj = await seedPreRollbackReceipt('proj');
    await q(`UPDATE public.projects SET deleted_at = now() WHERE id = $1`, [rbProj.pRb]);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [rbProj.pRb]), 0, 'post-rollback project deletion trigger must purge applications');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [rbProj.pRb]), 0, 'post-rollback project deletion trigger must purge reconciliation receipts');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [rbProj.pRb]), 3, 'post-rollback project deletion must leave immutable project_document_versions unchanged');

    // 2) Post-rollback account erasure (with 0347 auth_id replacement)
    const rbAcct = await seedPreRollbackReceipt('acct');
    await q(
        `UPDATE public.users
            SET email = 'deleted-' || id::text || '@erased.invalid',
                auth_id = 'erased:' || id::text,
                deleted_at = now(),
                updated_at = now()
          WHERE id = $1`,
        [rbAcct.uRb.id]
    );
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [rbAcct.pRb]), 0, 'post-rollback account erasure trigger must purge applications');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [rbAcct.pRb]), 0, 'post-rollback account erasure trigger must purge reconciliation receipts');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [rbAcct.pRb]), 3, 'post-rollback account erasure must leave immutable project_document_versions unchanged');

    // 3) Post-rollback source asset deletion (unheld)
    const rbSrc = await seedPreRollbackReceipt('src');
    await q(`DELETE FROM public.assets WHERE id = $1`, [rbSrc.aRb.assetId]);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [rbSrc.pRb]), 0, 'post-rollback source deletion trigger must purge applications');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [rbSrc.pRb]), 0, 'post-rollback source deletion trigger must purge reconciliation receipts');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [rbSrc.pRb]), 3, 'post-rollback source deletion must leave immutable project_document_versions unchanged');

    // 4) Post-rollback held source deletion -> deferred -> released -> purged
    const rbHeld = await seedPreRollbackReceipt('held');
    const rbActId = await scalar(
        `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'csam_escalation', 'admin@example.invalid', 'rb-p3-hold', $2) RETURNING id AS r`,
        [rbHeld.uRb.id, rbHeld.aRb.srcJobId]
    );
    const rbHoldId = await scalar(
        `INSERT INTO public.evidence_holds(action_id, job_id, r2_key, mime_type, size_bytes) VALUES($1, $2, $3, 'video/mp4', 4096) RETURNING id AS r`,
        [rbActId, rbHeld.aRb.srcJobId, `held/${rbHeld.aRb.srcJobId}-rb.mp4`]
    );
    await q(`DELETE FROM public.assets WHERE id = $1`, [rbHeld.aRb.assetId]);
    const rbHeldRec = (await q(`SELECT deferred_purge_at, source_asset_id FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [rbHeld.pRb]))[0];
    assert.ok(rbHeldRec && rbHeldRec.deferred_purge_at, 'post-rollback held source deletion must defer receipt purge');
    assert.equal(rbHeldRec.source_asset_id, null, 'post-rollback held source deletion must clear source_asset_id');
    const rbRelActId = await scalar(
        `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'evidence_released', 'admin@example.invalid', 'rb-p3-release', $2) RETURNING id AS r`,
        [rbHeld.uRb.id, rbHeld.aRb.srcJobId]
    );
    await q(`UPDATE public.evidence_holds SET released_at = now(), release_action_id = $1 WHERE id = $2`, [rbRelActId, rbHoldId]);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [rbHeld.pRb]), 0, 'post-rollback hold release must finish deferred application purge');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [rbHeld.pRb]), 0, 'post-rollback hold release must finish deferred receipt purge');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [rbHeld.pRb]), 3, 'post-rollback held deletion + release must leave immutable project_document_versions unchanged');
} finally {
    await q('ROLLBACK');
}

// Finding 5a: Foreign same-name trigger on public.users MUST cause 0706 reapply to abort AND survive untouched.
await c.query(`
    DROP TRIGGER users_smart_cut_erased ON public.users;
    CREATE FUNCTION private.foreign_dummy_trigger_fn() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    CREATE TRIGGER users_smart_cut_erased
     AFTER UPDATE OF deleted_at ON public.users
     FOR EACH ROW EXECUTE FUNCTION private.foreign_dummy_trigger_fn();
`);
await assertSqlBlocked(migration0706Sql, /PREEXISTING_TRIGGER_COLLISION/, '0706 must abort on foreign same-name trigger');
const foreignTrigStillThere = await scalar(
    `SELECT count(*)::int AS r FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND tgname = 'users_smart_cut_erased' AND tgfoid = to_regprocedure('private.foreign_dummy_trigger_fn()')`
);
assert.equal(foreignTrigStillThere, 1, 'foreign same-name trigger must survive aborted 0706 untouched');
await c.query(`
    DROP TRIGGER users_smart_cut_erased ON public.users;
    DROP FUNCTION private.foreign_dummy_trigger_fn();
    CREATE TRIGGER users_smart_cut_erased
     AFTER UPDATE OF deleted_at ON public.users
     FOR EACH ROW EXECUTE FUNCTION private.smart_cut_user_erased();
    COMMENT ON TRIGGER users_smart_cut_erased ON public.users IS 'veyrnox:migration:0706_your_wins_trim_provenance';
`);

// Finding 5b: Duplicate trigger calling the same cleanup function under another name MUST abort 0706.
await c.query(`
    CREATE TRIGGER projects_duplicate_cleanup
     AFTER UPDATE OF deleted_at ON public.projects
     FOR EACH ROW EXECUTE FUNCTION private.smart_cut_project_deleted();
`);
await assertSqlBlocked(migration0706Sql, /PREEXISTING_TRIGGER_COLLISION/, '0706 must abort on duplicate cleanup trigger targeting same function');
await c.query(`DROP TRIGGER projects_duplicate_cleanup ON public.projects`);

// Finding 5c: Marked-but-drifted retained table (extra column) MUST abort 0706 on reapply.
await c.query(`ALTER TABLE private.wins_trim_config ADD COLUMN unexpected_drift_col TEXT`);
await assertSqlBlocked(migration0706Sql, /PREEXISTING_OBJECT_DRIFT/, '0706 must abort on marked-but-drifted retained table shape');
await c.query(`ALTER TABLE private.wins_trim_config DROP COLUMN unexpected_drift_col`);

// Finding 5d: Marked-but-drifted retained function (altered body keeping 0706 comment) MUST abort 0706 on reapply.
const cleanSetCfg = await snapshotFn('private.set_wins_trim_config(boolean,boolean,boolean)');
await c.query(`
    CREATE OR REPLACE FUNCTION private.set_wins_trim_config(p_capture_enabled BOOLEAN, p_display_enabled BOOLEAN, p_mark_interrupted BOOLEAN DEFAULT false)
    RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN RETURN '{"drifted":true}'::jsonb; END $$;
    REVOKE ALL ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
    COMMENT ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN) IS 'veyrnox:migration:0706_your_wins_trim_provenance';
`);
await assertSqlBlocked(migration0706Sql, /PREEXISTING_OBJECT_DRIFT/, '0706 must abort on marked-but-drifted retained function body');
await c.query(cleanSetCfg.def);
await c.query(`
    REVOKE ALL ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
    COMMENT ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN) IS 'veyrnox:migration:0706_your_wins_trim_provenance';
`);

// Reapply 0706 cleanly and verify exact restored 0706 definitions + unchanged wrapper.
await c.query(migration0706Sql);
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), clean0706Priv);
assert.deepEqual(await snapshotFn('private.save_project_document(uuid,integer,jsonb,text,integer)'), clean0706Save);
assert.deepEqual(await snapshotFn('public.read_your_wins_detail(text)'), clean0704Pub);
console.log('Your wins trim (0706 B2b): hard-guard drift refusals, rollback-0706 equivalence, post-rollback cleanup, and reapply passed');

// 12. Pass 4 two-session concurrency proof: serialize receipt writes with held-source deletion,
//     actor tombstoning (0347 auth_id replacement), and concurrent hold release, including undo by
//     a collaborator other than the source owner.
{
    const sA = new pg.Client({ connectionString: url });
    const sB = new pg.Client({ connectionString: url });
    await sA.connect();
    await sB.connect();

    const pidA = (await sA.query('SELECT pg_backend_pid() AS p')).rows[0].p;
    const pidB = (await sB.query('SELECT pg_backend_pid() AS p')).rows[0].p;

    const waitForLock = async (targetPid, label) => {
        for (let i = 0; i < 200; i += 1) {
            const row = (await c.query(
                `SELECT wait_event_type, wait_event, state FROM pg_stat_activity WHERE pid = $1`,
                [targetPid]
            )).rows[0];
            if (row && row.wait_event_type === 'Lock') return row;
            await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error(`Timed out waiting for pid ${targetPid} to block on Lock (${label})`);
    };

    const placeHoldCommitted = async (userId, jobId, reason) => {
        const actId = await scalar(
            `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'csam_escalation', 'admin@example.invalid', $2, $3) RETURNING id AS r`,
            [userId, reason, jobId]
        );
        return scalar(
            `INSERT INTO public.evidence_holds(action_id, job_id, r2_key, mime_type, size_bytes) VALUES($1, $2, $3, 'video/mp4', 4096) RETURNING id AS r`,
            [actId, jobId, `held/${jobId}-${reason}.mp4`]
        );
    };

    const releaseHoldOnClient = async (client, userId, jobId, holdId) => {
        const relActId = (await client.query(
            `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'evidence_released', 'admin@example.invalid', 'conc release', $2) RETURNING id AS r`,
            [userId, jobId]
        )).rows[0].r;
        await client.query(`UPDATE public.evidence_holds SET released_at = now(), release_action_id = $1 WHERE id = $2`, [relActId, holdId]);
    };

    const setupCommittedScenario = async (tag) => {
        const owner = await createUser();
        const collab = await createUser();
        const { projId } = await createProjectWithBase(owner);
        await q(`INSERT INTO public.organisation_members(organisation_id, user_id, role) VALUES($1, $2::uuid, 'EDITOR')`, [owner.orgId, collab.auth]);
        const analysis = await createCompletedAnalysis(owner, 10);
        const docCommit = makeDoc(projId, 10, 9.5);
        await q(
            `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,$4,$5,$6,'occ-conc','smart_cut_v1','natural',$7,1000,'[{"start_tick":100,"end_tick":600}]'::jsonb,500)`,
            [owner.auth, projId, JSON.stringify(docCommit), `req-conc-c-${tag}`, randomUUID(), analysis.analysisId, sha256(`cc-${tag}`)]
        );
        return { owner, collab, projId, analysis };
    };

    try {
        await q(`UPDATE private.wins_trim_config SET capture_enabled = true, display_enabled = true, coverage_since = now() - interval '1 hour', coverage_interrupted_at = NULL WHERE singleton`);

        // 12a. Ordering 1: Held source deletion starts FIRST (Session B), then collaborator undo (Session A) runs concurrently.
        //      Session A blocks on assets FOR SHARE, wakes up after Session B commits, fails with SOURCE_UNAVAILABLE,
        //      and rolls back with zero receipt and unchanged project history.
        {
            const { owner, collab, projId, analysis } = await setupCommittedScenario('ord1');
            const docUndo = makeDoc(projId, 10, 9.7);

            await sB.query('BEGIN');
            const actIdB = (await sB.query(
                `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'csam_escalation', 'admin@example.invalid', 'conc-ord1', $2) RETURNING id AS r`,
                [owner.id, analysis.srcJobId]
            )).rows[0].r;
            const holdIdB = (await sB.query(
                `INSERT INTO public.evidence_holds(action_id, job_id, r2_key, mime_type, size_bytes) VALUES($1, $2, $3, 'video/mp4', 4096) RETURNING id AS r`,
                [actIdB, analysis.srcJobId, `held/${analysis.srcJobId}-ord1.mp4`]
            )).rows[0].r;
            await sB.query(`DELETE FROM public.assets WHERE id = $1`, [analysis.assetId]);

            await sA.query('BEGIN');
            const undoPromise = sA.query(
                `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,'req-conc-ord1-u','occ-conc',$4,1000,'[{"start_tick":200,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
                [collab.auth, projId, JSON.stringify(docUndo), sha256('conc-ord1-u')]
            );
            await waitForLock(pidA, 'ordering1-undo-waits-on-asset-delete');

            await sB.query('COMMIT');

            let undoFailedCode = '';
            try {
                await undoPromise;
            } catch (e) {
                undoFailedCode = e.message;
            }
            await sA.query('ROLLBACK');
            assert.match(undoFailedCode, /SOURCE_UNAVAILABLE|SOURCE_ON_HOLD|RESTORE_UNMATCHED/, 'ordering 1: concurrent collaborator undo must abort after held source deletion commits');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'ordering 1: zero identifying receipt written');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 2, 'ordering 1: losing edit rolled back with unchanged project history');

            await releaseHoldOnClient(c, owner.id, analysis.srcJobId, holdIdB);
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'ordering 1: final release purges deferred application');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'ordering 1: zero surviving identifying receipt after final release');
        }

        // 12b. Ordering 2: Collaborator undo starts FIRST (Session A, holding FOR SHARE on asset), then held source
        //      deletion (Session B) runs concurrently. Session B blocks on asset DELETE until Session A commits,
        //      then marks Session A's newly committed receipt deferred_purge_at IS NOT NULL + source_asset_id = NULL;
        //      final release deletes the receipt, preserves immutable history, and preserves ordinary-save conflict!
        {
            const { owner, collab, projId, analysis } = await setupCommittedScenario('ord2');
            const docUndo = makeDoc(projId, 10, 9.7);
            const recKey = 'req-conc-ord2-u';

            await sA.query('BEGIN');
            await sA.query(
                `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,$4,'occ-conc',$5,1000,'[{"start_tick":200,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
                [collab.auth, projId, JSON.stringify(docUndo), recKey, sha256('conc-ord2-u')]
            );

            await sB.query('BEGIN');
            const actIdB = (await sB.query(
                `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'csam_escalation', 'admin@example.invalid', 'conc-ord2', $2) RETURNING id AS r`,
                [owner.id, analysis.srcJobId]
            )).rows[0].r;
            const holdIdB = (await sB.query(
                `INSERT INTO public.evidence_holds(action_id, job_id, r2_key, mime_type, size_bytes) VALUES($1, $2, $3, 'video/mp4', 4096) RETURNING id AS r`,
                [actIdB, analysis.srcJobId, `held/${analysis.srcJobId}-ord2.mp4`]
            )).rows[0].r;
            const deletePromise = sB.query(`DELETE FROM public.assets WHERE id = $1`, [analysis.assetId]);
            await waitForLock(pidB, 'ordering2-delete-waits-on-undo-asset-share');

            await sA.query('COMMIT');
            await deletePromise;
            await sB.query('COMMIT');

            const deferredRec = (await q(`SELECT deferred_purge_at, source_asset_id FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]))[0];
            assert.ok(deferredRec && deferredRec.deferred_purge_at, 'ordering 2: committed collaborator receipt must be marked deferred_purge_at by serialized source deletion');
            assert.equal(deferredRec.source_asset_id, null, 'ordering 2: serialized held source deletion must clear source_asset_id on committed receipt');

            await releaseHoldOnClient(c, owner.id, analysis.srcJobId, holdIdB);
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'ordering 2: zero surviving identifying receipt after final release');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'ordering 2: zero surviving applications after final release');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'ordering 2: immutable project history unchanged');

            // Post-purge ordinary save reusing the purged collaborator reconciliation key MUST still raise IDEMPOTENCY_CONFLICT.
            let ordConflict = false;
            try {
                await sA.query('BEGIN');
                await sA.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [collab.auth]);
                await sA.query(`SET LOCAL ROLE authenticated`);
                await sA.query(`SELECT private.save_project_document($1, 2, $2::jsonb, $3, NULL)`, [projId, JSON.stringify(docUndo), recKey]);
            } catch (e) {
                ordConflict = /IDEMPOTENCY_CONFLICT/.test(e.message);
            } finally {
                await sA.query('ROLLBACK');
            }
            assert.equal(ordConflict, true, 'ordering 2: ordinary-save conflict protection must persist after receipt purge');
        }

        // 12c. Two-session actor tombstoning (0347 auth_id replacement) vs concurrent collaborator undo:
        //      Session A holds FOR SHARE on public.users(collab.id); Session B blocks on tombstoning UPDATE
        //      until Session A commits, then users_smart_cut_erased purges the committed receipt immediately.
        {
            const { collab, projId } = await setupCommittedScenario('tomb');
            const docUndo = makeDoc(projId, 10, 9.7);

            await sA.query('BEGIN');
            await sA.query(
                `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,'req-conc-tomb-u','occ-conc',$4,1000,'[{"start_tick":200,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
                [collab.auth, projId, JSON.stringify(docUndo), sha256('conc-tomb-u')]
            );

            await sB.query('BEGIN');
            const tombstonePromise = sB.query(
                `UPDATE public.users
                    SET email = 'deleted-' || id::text || '@erased.invalid',
                        auth_id = 'erased:' || id::text,
                        deleted_at = now(),
                        updated_at = now()
                  WHERE id = $1`,
                [collab.id]
            );
            await waitForLock(pidB, 'tombstone-waits-on-user-share');

            await sA.query('COMMIT');
            await tombstonePromise;
            await sB.query('COMMIT');

            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'actor tombstoning: serialized erasure must purge newly committed receipt');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'actor tombstoning: immutable project history unchanged');
        }

        // 12d. Two-session hold deferral vs concurrent hold release (advisory lock 706):
        //      Session B defers receipt under active hold while Session A concurrently releases the hold.
        //      Advisory lock 706 serializes them so zero deferred rows are stranded after both commit.
        {
            const { owner, collab, projId, analysis } = await setupCommittedScenario('hrel');
            const docUndo = makeDoc(projId, 10, 9.7);
            await q(
                `SELECT private.reconcile_smart_cut_survivors($1,$2,2,$3::jsonb,'req-conc-hrel-u','occ-conc',$4,1000,'[{"start_tick":200,"end_tick":400}]'::jsonb,'[]'::jsonb)`,
                [collab.auth, projId, JSON.stringify(docUndo), sha256('conc-hrel-u')]
            );
            const holdId = await placeHoldCommitted(owner.id, analysis.srcJobId, 'conc-hrel');

            await sB.query('BEGIN');
            await sB.query(`DELETE FROM public.assets WHERE id = $1`, [analysis.assetId]);

            await sA.query('BEGIN');
            const relActId = (await sA.query(
                `INSERT INTO public.account_actions(user_id, action, actor, reason, job_id) VALUES($1, 'evidence_released', 'admin@example.invalid', 'conc-hrel-rel', $2) RETURNING id AS r`,
                [owner.id, analysis.srcJobId]
            )).rows[0].r;
            const releasePromise = sA.query(
                `UPDATE public.evidence_holds SET released_at = now(), release_action_id = $1 WHERE id = $2`,
                [relActId, holdId]
            );
            await waitForLock(pidA, 'hold-release-waits-on-deferral-advisory-706');

            await sB.query('COMMIT');
            await releasePromise;
            await sA.query('COMMIT');

            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'hold-release race: zero stranded applications');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_reconciliations WHERE edit_scope_id = $1`, [projId]), 0, 'hold-release race: zero stranded identifying receipts');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 3, 'hold-release race: immutable project history unchanged');
        }

        // 12e. Pass 5 two-session initial commit vs cascading asset deletion — Ordering 1:
        //      Cascading asset deletion starts FIRST (Session B, locking public.assets then cascading to
        //      public.speech_analyses), then initial commit_smart_cut_document (Session A) runs concurrently.
        //      Because commit locks public.assets BEFORE public.speech_analyses, Session A blocks cleanly
        //      (no deadlock 40P01), wakes up after Session B commits, and aborts with SOURCE_UNAVAILABLE.
        {
            const owner = await createUser();
            const { projId } = await createProjectWithBase(owner);
            const analysis = await createCompletedAnalysis(owner, 10);
            const docCommit = makeDoc(projId, 10, 9.5);

            await sB.query('BEGIN');
            await sB.query(`DELETE FROM public.assets WHERE id = $1`, [analysis.assetId]);

            await sA.query('BEGIN');
            const commitPromise = sA.query(
                `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-p5-del-first',$4,$5,'occ-p5','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":600}]'::jsonb,500)`,
                [owner.auth, projId, JSON.stringify(docCommit), randomUUID(), analysis.analysisId, sha256('p5-del-first')]
            );
            await waitForLock(pidA, 'p5-ord1-commit-waits-on-asset-delete');

            await sB.query('COMMIT');

            let commitErr = null;
            try {
                await commitPromise;
            } catch (e) {
                commitErr = e;
            }
            await sA.query('ROLLBACK');
            assert.ok(commitErr, 'p5 ordering 1: concurrent initial commit must abort after asset deletion commits');
            assert.notEqual(commitErr.code, '40P01', 'p5 ordering 1: must not deadlock');
            assert.match(commitErr.message, /SOURCE_UNAVAILABLE|ANALYSIS_UNAVAILABLE/, 'p5 ordering 1: must fail cleanly with SOURCE_UNAVAILABLE/ANALYSIS_UNAVAILABLE');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'p5 ordering 1: zero applications written');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_surviving_segments WHERE edit_scope_id = $1`, [projId]), 0, 'p5 ordering 1: zero surviving segments written');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.speech_analyses WHERE id = $1`, [analysis.analysisId]), 0, 'p5 ordering 1: speech_analyses cascaded deleted');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 1, 'p5 ordering 1: project history unchanged');
        }

        // 12f. Pass 5 two-session initial commit vs cascading asset deletion — Ordering 2:
        //      Initial commit_smart_cut_document starts FIRST (Session A, locking public.assets FOR SHARE
        //      then public.speech_analyses FOR UPDATE), then cascading asset deletion (Session B) runs concurrently.
        //      Session B blocks cleanly on public.assets (no deadlock 40P01) until Session A commits,
        //      then deletes the asset, cascades to public.speech_analyses, and purges the newly committed application.
        {
            const owner = await createUser();
            const { projId } = await createProjectWithBase(owner);
            const analysis = await createCompletedAnalysis(owner, 10);
            const docCommit = makeDoc(projId, 10, 9.5);

            await sA.query('BEGIN');
            await sA.query(
                `SELECT private.commit_smart_cut_document($1,$2,1,$3::jsonb,'req-p5-commit-first',$4,$5,'occ-p5','smart_cut_v1','natural',$6,1000,'[{"start_tick":100,"end_tick":600}]'::jsonb,500)`,
                [owner.auth, projId, JSON.stringify(docCommit), randomUUID(), analysis.analysisId, sha256('p5-commit-first')]
            );

            await sB.query('BEGIN');
            const deletePromise = sB.query(`DELETE FROM public.assets WHERE id = $1`, [analysis.assetId]);
            await waitForLock(pidB, 'p5-ord2-asset-delete-waits-on-commit-asset-share');

            await sA.query('COMMIT');
            await deletePromise;
            await sB.query('COMMIT');

            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.assets WHERE id = $1`, [analysis.assetId]), 0, 'p5 ordering 2: source asset deleted');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.speech_analyses WHERE id = $1`, [analysis.analysisId]), 0, 'p5 ordering 2: speech_analyses cascaded deleted');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_applications WHERE edit_scope_id = $1`, [projId]), 0, 'p5 ordering 2: serialized source deletion must purge newly committed application');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.smart_cut_surviving_segments WHERE edit_scope_id = $1`, [projId]), 0, 'p5 ordering 2: zero surviving segments remain');
            assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.project_document_versions WHERE project_id = $1`, [projId]), 2, 'p5 ordering 2: immutable project history unchanged');
        }

        console.log('Your wins trim (0706 B2b): two-session concurrency serialization (erasure-first, undo-first, actor tombstoning, hold-release race, and initial commit vs cascading asset deletion in both orders) passed');
    } finally {
        await q(`UPDATE private.wins_trim_config SET capture_enabled = false, display_enabled = false, coverage_since = NULL, coverage_interrupted_at = NULL WHERE singleton`).catch(() => {});
        await sA.end().catch(() => {});
        await sB.end().catch(() => {});
    }
}

await c.end();
