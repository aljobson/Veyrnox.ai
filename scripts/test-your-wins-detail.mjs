#!/usr/bin/env node
// Isolated local Postgres acceptance test for 0704_your_wins_detail.sql + 0705_your_wins_detail_models.sql (PR B1 + B2a).
// Run against a throwaway database rebuilt by scripts/replay-migrations.mjs. All fixtures roll back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { clientModelId, isPrivateModelId } from '../lib/privateModelIds.js';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) {
    throw Error('isolated local DATABASE_URL required');
}
const c = new pg.Client({ connectionString: url });
await c.connect();

const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const scalar = async (sql, args = []) => (await q(sql, args))[0]?.r;
const wins = u => scalar('SELECT public.read_your_wins($1) AS r', [u.auth]);
const detail = u => scalar('SELECT public.read_your_wins_detail($1) AS r', [u.auth]);

async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const id = await scalar('SELECT id AS r FROM public.users WHERE auth_id=$1', [auth]);
    assert.notEqual(id, auth);
    return { auth, id };
}

async function model(id, modality, endpoint = 'wins:test', provider = 'fal') {
    await q(
        `INSERT INTO public.model_catalog(id,name,provider,provider_endpoint,modality,credits_5s,provider_cost_per_unit)
         VALUES($1,$1,$2,$3,$4,20,0.01) ON CONFLICT (id) DO NOTHING`,
        [id, provider, endpoint, modality]
    );
    return id;
}

async function job(u, modelId, { inputs = {}, state = 'STORED', created = null, provider = 'fal', deletedAt = null } = {}) {
    return scalar(
        `INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,state,inputs,created_at,provider,deleted_at)
         VALUES($1,$2,$3,1,$4,$5,COALESCE($6::timestamptz,now()),$7,$8::timestamptz) RETURNING id AS r`,
        [u.id, randomUUID(), modelId, state, inputs, created, provider, deletedAt]
    );
}

async function addAsset(jobId, { mime = 'video/mp4', label = null, durationMs = null, heldAt = null, createdAt = null, r2Key = null } = {}) {
    const key = r2Key ?? `wins-detail/${randomUUID()}.mp4`;
    const id = await scalar(
        `INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,sha256,output_label,duration_ms,held_at,created_at)
         VALUES($1,$2,$3,1024,$4,$5,$6,$7::timestamptz,COALESCE($8::timestamptz,now())) RETURNING id AS r`,
        [jobId, key, mime, randomUUID().replaceAll('-', '').padEnd(64, '0'), label, durationMs, heldAt, createdAt]
    );
    return { id, r2Key: key };
}

async function setupProject(owner, collaborators = []) {
    const orgId = await scalar(
        `INSERT INTO public.organisations(owner_id,name) VALUES($1,'Wins Org') RETURNING id AS r`,
        [owner.auth]
    );
    await q(`INSERT INTO public.organisation_members(organisation_id,user_id,role) VALUES($1,$2,'OWNER')`, [orgId, owner.auth]);
    for (const col of collaborators) {
        await q(`INSERT INTO public.organisation_members(organisation_id,user_id,role) VALUES($1,$2,$3)`, [orgId, col.user.auth, col.role ?? 'CREATOR']);
    }
    const wsId = await scalar(
        `INSERT INTO public.workspaces(organisation_id,name) VALUES($1,'Wins WS') RETURNING id AS r`,
        [orgId]
    );
    const projectId = await scalar(
        `INSERT INTO public.projects(workspace_id,owner_id,name) VALUES($1,$2,'Wins Project') RETURNING id AS r`,
        [wsId, owner.auth]
    );
    return { orgId, wsId, projectId };
}

async function addDocRev(projectId, revision, actorAuth, document, createdAt) {
    await q(
        `INSERT INTO public.project_document_versions(project_id,revision,document,actor_id,expected_revision,request_key,created_at)
         VALUES($1,$2,$3::jsonb,$4::uuid,$5,$6,$7::timestamptz)`,
        [projectId, revision, JSON.stringify(document), actorAuth, revision - 1, `rk_${randomUUID().replaceAll('-', '').slice(0, 20)}`, createdAt]
    );
}

const makeV2Doc = (projectId, { clips = [], mediaName = 'clip.mp4', brief = '', cover = null, editingSummary = null } = {}) => ({
    schema_version: 2,
    project_id: projectId,
    brief,
    canvas: { aspect_ratio: '16:9', frame_rate: 30 },
    ...(cover ? { cover } : {}),
    ...(editingSummary ? { editing_summary: editingSummary } : {}),
    timeline: clips === null ? null : {
        schemaVersion: 2,
        fps: 30,
        seq: 1,
        aspect: 'source',
        media: clips.length ? { m1: { id: 'm1', kind: 'video', frames: 300, name: mediaName, hasAudio: true, width: 1280, height: 720 } } : {},
        video: clips,
        audio: [],
        text: [],
    },
});

const makeV3Doc = (projectId, { clips = [], audio = [], media = null, mediaName = 'clip.mp4', tracks = null, markers = [] } = {}) => ({
    schema_version: 3,
    project_id: projectId,
    brief: '',
    canvas: { aspect_ratio: '16:9', frame_rate: 30 },
    timeline: {
        schemaVersion: 3,
        fps: 30,
        seq: 2,
        aspect: 'source',
        background: '#000000',
        media: media ?? (clips.length ? { m1: { id: 'm1', kind: 'video', frames: 300, name: mediaName, hasAudio: true, width: 1280, height: 720 } } : {}),
        video: clips,
        audio,
        text: [],
        tracks: tracks ?? [
            { id: 'video-0', kind: 'video', name: 'Video 1', locked: false, muted: false, hidden: false },
            { id: 'audio-0', kind: 'audio', name: 'Audio 1', locked: false, muted: false, hidden: false },
            { id: 'text-0', kind: 'text', name: 'Text 1', locked: false, muted: false, hidden: false },
        ],
        markers,
    },
});

async function assertDeniedRole(role, fnCall, auth) {
    await q('SAVEPOINT denied');
    await q(`SET LOCAL ROLE ${role}`);
    try {
        await scalar(`SELECT ${fnCall}($1) AS r`, [auth]);
        assert.fail(`${role} EXECUTE allowed on ${fnCall}`);
    } catch (e) {
        assert.equal(e.code, '42501', `${role} on ${fnCall}: expected 42501, got ${e.code} (${e.message})`);
    } finally {
        await q('ROLLBACK TO SAVEPOINT denied');
    }
}

const migration0704Sql = await readFile(new URL('../packages/db/schema/supabase/0704_your_wins_detail.sql', import.meta.url), 'utf8');
const rollback0704Sql = await readFile(new URL('../packages/db/schema/rollbacks/rollback-0704.sql', import.meta.url), 'utf8');
const migration0705Sql = await readFile(new URL('../packages/db/schema/supabase/0705_your_wins_detail_models.sql', import.meta.url), 'utf8');
const rollback0705Sql = await readFile(new URL('../packages/db/schema/rollbacks/rollback-0705.sql', import.meta.url), 'utf8');
const migration0706Sql = await readFile(new URL('../packages/db/schema/supabase/0706_your_wins_trim_provenance.sql', import.meta.url), 'utf8');
const rollback0706Sql = await readFile(new URL('../packages/db/schema/rollbacks/rollback-0706.sql', import.meta.url), 'utf8');

// 1. Verify 0706 is active after replay, idempotent reapply works, and out-of-order rollback-0705/0704 are refused.
const summaryDefBefore = await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins(text)')) AS r");
assert.equal(
    await scalar("SELECT obj_description(to_regprocedure('private.read_your_wins_detail(text)'), 'pg_proc') AS r"),
    'veyrnox:migration:0706_your_wins_trim_provenance',
    '0706 marker must be installed after replay'
);
assert.equal(
    await scalar("SELECT obj_description(to_regprocedure('public.read_your_wins_detail(text)'), 'pg_proc') AS r"),
    'veyrnox:migration:0704_your_wins_detail',
    'public wrapper must remain 0704'
);
await c.query(migration0706Sql);
await c.query(migration0706Sql);

for (const [rbSql, label] of [[rollback0705Sql, 'rollback-0705'], [rollback0704Sql, 'rollback-0704']]) {
    let wrongOrderBlocked = false;
    try {
        await c.query(rbSql);
    } catch (e) {
        wrongOrderBlocked = /ROLLBACK_OWNERSHIP_MISMATCH/.test(e.message);
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.equal(wrongOrderBlocked, true, `${label} must refuse out-of-order removal while 0706 is active`);
}

try {
    await q('BEGIN');
    await q("SET LOCAL timezone = 'Pacific/Honolulu'");

    // 2. Verify SECURITY INVOKER wrapper + SECURITY DEFINER private helper + ACLs.
    const pubSecdef = await scalar("SELECT prosecdef AS r FROM pg_proc WHERE oid = to_regprocedure('public.read_your_wins_detail(text)')");
    const privSecdef = await scalar("SELECT prosecdef AS r FROM pg_proc WHERE oid = to_regprocedure('private.read_your_wins_detail(text)')");
    assert.equal(pubSecdef, false, 'public.read_your_wins_detail must be SECURITY INVOKER');
    assert.equal(privSecdef, true, 'private.read_your_wins_detail must be SECURITY DEFINER');

    for (const fn of ['public.read_your_wins_detail(text)', 'private.read_your_wins_detail(text)']) {
        assert.equal(await scalar("SELECT has_function_privilege('public', $1, 'EXECUTE') AS r", [fn]), false, `PUBLIC on ${fn}`);
        for (const role of ['anon', 'authenticated', 'service_role']) {
            assert.equal(
                await scalar('SELECT has_function_privilege($1, $2, \'EXECUTE\') AS r', [role, fn]),
                role === 'service_role',
                `${role} on ${fn}`
            );
        }
    }
    for (const role of ['public', 'anon', 'authenticated', 'service_role']) {
        assert.equal(
            await scalar("SELECT has_function_privilege($1, 'private.wins_canonical_timeline(jsonb)', 'EXECUTE') AS r", [role]),
            false,
            `${role} must not have EXECUTE on wins_canonical_timeline`
        );
    }

    const u = await user();
    const foreign = await user();

    for (const role of ['anon', 'authenticated']) {
        await assertDeniedRole(role, 'public.read_your_wins_detail', u.auth);
        await assertDeniedRole(role, 'private.read_your_wins_detail', u.auth);
    }

    // service_role executes public wrapper successfully.
    await q('SAVEPOINT sr_ok');
    await q('SET LOCAL ROLE service_role');
    const srRes = await detail(u);
    await q('ROLLBACK TO SAVEPOINT sr_ok');
    assert.equal(srRes.ok, true, 'service_role must succeed calling public.read_your_wins_detail');

    // Error propagation & invalid auth_id checks.
    assert.deepEqual(await detail({ auth: randomUUID() }), { ok: false, code: 'ACCOUNT_UNAVAILABLE' });
    assert.deepEqual(await detail({ auth: '' }), { ok: false, code: 'ACCOUNT_UNAVAILABLE' });
    assert.deepEqual(await detail({ auth: 'not-a-uuid' }), { ok: false, code: 'ACCOUNT_UNAVAILABLE' });

    const tomb = await user();
    const prep = await scalar('SELECT public.prepare_account_deletion($1) AS r', [tomb.auth]);
    assert.equal((await scalar('SELECT public.erase_account($1,$2) AS r', [tomb.auth, prep.confirmation_token])).ok, true);
    assert.deepEqual(await detail(tomb), { ok: false, code: 'ACCOUNT_UNAVAILABLE' });

    // 3. Safe non-future UTC timestamps (safe even right after 00:00:00 UTC).
    const imgModel = await model(`wins-img-${randomUUID().slice(0, 8)}`, 'text-to-image');
    await model('editor-server-render', 'video-to-video', 'concat-render:v1', 'concat-render');
    await model('clip-edit', 'video-to-video', 'clip-edit:v1', 'veyrnox');

    const nowUtc = await scalar("SELECT now() AS r");
    const todayStr = await scalar("SELECT to_char((now() AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS r");
    const todayMid = new Date(`${todayStr}T00:00:00.000Z`);
    const nowIso = nowUtc.toISOString();
    const yestEnd = new Date(todayMid.getTime() - 1); // 23:59:59.999Z yesterday
    const yestNoon = new Date(todayMid.getTime() - 12 * 3600_000);
    const dayAgo2 = new Date(todayMid.getTime() - 2 * 86400_000 + 3600_000);
    const daysAgo3 = new Date(todayMid.getTime() - 3 * 86400_000 + 3600_000);
    const daysAgo45 = new Date(todayMid.getTime() - 45 * 86400_000);

    // Creations on UTC midnight boundary: 23:59:59.999Z yesterday vs 00:00:00.000Z today.
    const jYest = await job(u, imgModel, { created: yestEnd.toISOString() });
    const jToday = await job(u, imgModel, { created: todayMid.toISOString() });
    // Excluded creations: deleted, chat, editor_ai_edit, speech_analysis, FAILED, foreign user.
    await job(u, imgModel, { created: todayMid.toISOString(), deletedAt: nowIso });
    await job(u, imgModel, { created: todayMid.toISOString(), inputs: { kind: 'chat' } });
    await job(u, imgModel, { created: todayMid.toISOString(), inputs: { kind: 'editor_ai_edit' } });
    await job(u, imgModel, { created: todayMid.toISOString(), inputs: { kind: 'speech_analysis' } });
    await job(u, imgModel, { created: todayMid.toISOString(), state: 'FAILED' });
    await job(foreign, imgModel, { created: todayMid.toISOString() });

    // Verify exact UTC midnight creation split BEFORE adding exports.
    const detMid = await detail(u);
    assert.equal(detMid.daily[28].creations, 1, 'yesterday 23:59:59.999Z falls in yesterday bucket');
    assert.equal(detMid.daily[29].creations, 1, 'today 00:00:00.000Z falls in today bucket');

    // Ledger: normal debit today (-10), refund-only day 2 days ago (+6 -> credits_net = -6),
    // and prior chat debit 45 days ago (-5) with late refund today (+5) -> both excluded!
    const chatJob = await job(u, imgModel, { created: daysAgo45.toISOString(), inputs: { kind: 'text' } });
    await q(`INSERT INTO public.ledger_entries(user_id,delta,reason,job_id,created_at) VALUES($1,-10,'debit:generation',$2,$3)`, [u.id, jToday, todayMid.toISOString()]);
    await q(`INSERT INTO public.ledger_entries(user_id,delta,reason,job_id,created_at) VALUES($1,6,'refund:generation',$2,$3)`, [u.id, jYest, dayAgo2.toISOString()]);
    await q(`INSERT INTO public.ledger_entries(user_id,delta,reason,job_id,created_at) VALUES($1,-5,'debit:chat:llm',$2,$3)`, [u.id, chatJob, daysAgo45.toISOString()]);
    await q(`INSERT INTO public.ledger_entries(user_id,delta,reason,job_id,created_at) VALUES($1,5,'refund:late',$2,$3)`, [u.id, chatJob, todayMid.toISOString()]);
    // Distinct named allowlisted model owned by a separate user so an incorrect global jobs join would leak veo-3.1-kie instead of Other.
    const foreignTargetOwner = await user();
    const foreignTargetJob = await job(foreignTargetOwner, 'veo-3.1-kie', { created: todayMid.toISOString() });
    await q(`INSERT INTO public.ledger_entries(user_id,delta,reason,job_id,created_at) VALUES($1,-99,'debit:generation',$2,$3)`, [foreign.id, foreignTargetJob, todayMid.toISOString()]);

    // 4. Editing exports:
    const esrJob = await job(u, 'editor-server-render', { provider: 'concat-render', created: daysAgo3.toISOString(), inputs: { seconds: 9.0 } });
    const esrKey = `editor-renders/${u.auth}/${randomUUID()}.mp4`;
    const esrAsset = await addAsset(esrJob, { r2Key: esrKey, durationMs: 8400, createdAt: yestNoon.toISOString() });
    await q(
        `INSERT INTO public.editor_library_renders(owner_id,label,r2_key,sha256,size_bytes,request_key,state,width,height,seconds,frame_rate,inspected_at,expires_at,source_job_id,asset_id)
         VALUES($1,'Server export',$2,$3,1024,$4,'stored',1280,720,8.1,30,$5,$6,$7,$8)`,
        [u.auth, esrKey, 'a'.repeat(64), `server-${esrJob}`, yestNoon.toISOString(), new Date(nowUtc.getTime() + 86400_000).toISOString(), esrJob, esrAsset.id]
    );
    // Local-only editor_library_renders (source_job_id IS NULL) -> MUST be excluded!
    await q(
        `INSERT INTO public.editor_library_renders(owner_id,label,r2_key,sha256,size_bytes,request_key,state,width,height,seconds,frame_rate,inspected_at,expires_at)
         VALUES($1,'Local export',$2,$3,1024,$4,'stored',1280,720,12.0,30,$5,$6)`,
        [u.auth, `editor-renders/${u.auth}/${randomUUID()}.mp4`, 'b'.repeat(64), `local-${randomUUID().slice(0, 12)}`, yestNoon.toISOString(), new Date(nowUtc.getTime() + 86400_000).toISOString()]
    );
    // clip-edit today with uniquely linked primary mp4 asset (duration_ms = 4200).
    const clipJob = await job(u, 'clip-edit', { provider: 'veyrnox', created: todayMid.toISOString(), inputs: { seconds: 99 } });
    await addAsset(clipJob, { durationMs: 4200, createdAt: todayMid.toISOString() });
    // Held clip-edit today -> MUST be excluded!
    const heldJob = await job(u, 'clip-edit', { provider: 'veyrnox', created: todayMid.toISOString() });
    await addAsset(heldJob, { durationMs: 5000, heldAt: todayMid.toISOString(), createdAt: todayMid.toISOString() });

    // 5. Pro Editor projects — ISOLATED assertions (no same-day masking!):
    const { orgId: org1, projectId: p1 } = await setupProject(u, [{ user: foreign, role: 'EDITOR' }]);
    const clipBase = [{ id: 'v1', mediaId: 'm1', in: 0, len: 120, volume: 1, transition: 0 }];
    const clipV3Same = [{ id: 'v9', mediaId: 'm1', start: 0, in: 0, len: 120, volume: 1, transition: 0, trackId: 'video-0' }];
    const clipV3Trim = [{ id: 'v9', mediaId: 'm1', start: 0, in: 10, len: 90, volume: 1, transition: 0, trackId: 'video-0' }];
    const clipV3Move = [{ id: 'v9', mediaId: 'm1', start: 15, in: 10, len: 90, volume: 1, transition: 0, trackId: 'video-0' }];

    // Rev 1 (45d ago, cross-window predecessor) by foreign;
    // Rev 2 (yesterday) by u: v2->v3 schema-only rewrite + media label rename + markers -> MUST be 0 BEFORE trim!
    await addDocRev(p1, 1, foreign.auth, makeV2Doc(p1, { clips: clipBase, mediaName: 'orig.mp4' }), daysAgo45.toISOString());
    await addDocRev(p1, 2, u.auth, makeV3Doc(p1, { clips: clipV3Same, mediaName: 'renamed.mp4', markers: [{ id: 'm1', frame: 5, label: 'note', color: '#ffffff' }] }), yestNoon.toISOString());
    assert.equal((await detail(u)).daily[28].editing.projects_edited, 0, 'v2->v3 upgrade + rename + markers must be 0 BEFORE any trim');

    // Now add material trim on yesterday (rev 3) and second material edit on today (rev 4) on SAME project P1.
    await addDocRev(p1, 3, u.auth, makeV3Doc(p1, { clips: clipV3Trim, mediaName: 'renamed.mp4' }), new Date(yestNoon.getTime() + 60_000).toISOString());
    await addDocRev(p1, 4, u.auth, makeV3Doc(p1, { clips: clipV3Move, mediaName: 'renamed.mp4' }), todayMid.toISOString());
    const detP1Only = await detail(u);
    assert.equal(detP1Only.daily[28].editing.projects_edited, 1, 'P1 rev 3 material trim counted yesterday');
    assert.equal(detP1Only.daily[29].editing.projects_edited, 1, 'P1 rev 4 material move counted today');
    assert.equal(detP1Only.week.editing.projects_edited, 1, 'weekly distinct counts P1 once even when edited on multiple days');

    // 5b. Dedicated Pass 2 regression cases on a fresh isolated user (no cross-contamination):
    const reg = await user();
    const { projectId: pReg } = await setupProject(reg);
    const twoVideoTracks = [
        { id: 'video-0', kind: 'video', name: 'Video 1', locked: false, muted: false, hidden: false },
        { id: 'video-1', kind: 'video', name: 'Video 2', locked: false, muted: false, hidden: true },
        { id: 'audio-0', kind: 'audio', name: 'Audio 1', locked: false, muted: false, hidden: false },
        { id: 'text-0', kind: 'text', name: 'Text 1', locked: false, muted: false, hidden: false },
    ];
    const mediaOne = { m1: { id: 'm1', kind: 'video', frames: 300, name: 'a.mp4', hasAudio: true, width: 1280, height: 720 } };
    const mediaWithUnused = {
        ...mediaOne,
        m_unused: { id: 'm_unused', kind: 'video', frames: 600, name: 'broll.mp4', hasAudio: false, width: 1920, height: 1080 },
    };

    // Baseline rev 1 (45 days ago, outside 30d window).
    await addDocRev(pReg, 1, reg.auth, makeV3Doc(pReg, {
        media: mediaOne,
        clips: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 120, volume: 1, transition: 0, trackId: 'video-0' }],
        tracks: twoVideoTracks,
    }), daysAgo45.toISOString());

    // (R1) Unused media import into nonempty sequence -> MUST NOT count (0)!
    await addDocRev(pReg, 2, reg.auth, makeV3Doc(pReg, {
        media: mediaWithUnused,
        clips: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 120, volume: 1, transition: 0, trackId: 'video-0' }],
        tracks: twoVideoTracks,
    }), dayAgo2.toISOString());
    assert.equal((await detail(reg)).daily[27].editing.projects_edited, 0, 'R1: importing unused media must not count as a material edit');

    // (R2) Equivalent lane rename (id video-0 -> video-9, name Video 1 -> Main) -> MUST NOT count (0)!
    const renamedTracks = [
        { id: 'video-9', kind: 'video', name: 'Main', locked: false, muted: false, hidden: false },
        { id: 'video-1', kind: 'video', name: 'Video 2', locked: false, muted: false, hidden: true },
        { id: 'audio-0', kind: 'audio', name: 'Audio 1', locked: false, muted: false, hidden: false },
        { id: 'text-0', kind: 'text', name: 'Text 1', locked: false, muted: false, hidden: false },
    ];
    await addDocRev(pReg, 3, reg.auth, makeV3Doc(pReg, {
        media: mediaWithUnused,
        clips: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 120, volume: 1, transition: 0, trackId: 'video-9' }],
        tracks: renamedTracks,
    }), new Date(dayAgo2.getTime() + 60_000).toISOString());
    assert.equal((await detail(reg)).daily[27].editing.projects_edited, 0, 'R2: equivalent lane rename must not count');

    // (R3) Move clip from visible track (video-9) to hidden track (video-1), both tracks unchanged -> MUST count (1)!
    await addDocRev(pReg, 4, reg.auth, makeV3Doc(pReg, {
        media: mediaWithUnused,
        clips: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 120, volume: 1, transition: 0, trackId: 'video-1' }],
        tracks: renamedTracks,
    }), yestNoon.toISOString());
    assert.equal((await detail(reg)).daily[28].editing.projects_edited, 1, 'R3: moving clip from visible track to hidden track MUST count');

    // (R4) Toggle solo on audio-0 (silences video clip) -> MUST count (1) on today!
    const soloTracks = [
        { id: 'video-9', kind: 'video', name: 'Main', locked: false, muted: false, hidden: false },
        { id: 'video-1', kind: 'video', name: 'Video 2', locked: false, muted: false, hidden: true },
        { id: 'audio-0', kind: 'audio', name: 'Audio 1', locked: false, muted: false, hidden: false, solo: true },
        { id: 'text-0', kind: 'text', name: 'Text 1', locked: false, muted: false, hidden: false },
    ];
    await addDocRev(pReg, 5, reg.auth, makeV3Doc(pReg, {
        media: mediaWithUnused,
        clips: [{ id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 120, volume: 1, transition: 0, trackId: 'video-1' }],
        tracks: soloTracks,
    }), todayMid.toISOString());
    assert.equal((await detail(reg)).daily[29].editing.projects_edited, 1, 'R4: toggling solo on audio track MUST count');

    // (R5) Visual stacking reorder on a second isolated project (swapping two visible video tracks) -> MUST count (1)!
    const regStack = await user();
    const { projectId: pStack } = await setupProject(regStack);
    const stackTracksA = [
        { id: 'video-0', kind: 'video', name: 'V1', locked: false, muted: false, hidden: false },
        { id: 'video-1', kind: 'video', name: 'V2', locked: false, muted: false, hidden: false },
        { id: 'audio-0', kind: 'audio', name: 'A1', locked: false, muted: false, hidden: false },
        { id: 'text-0', kind: 'text', name: 'T1', locked: false, muted: false, hidden: false },
    ];
    const stackTracksB = [stackTracksA[1], stackTracksA[0], stackTracksA[2], stackTracksA[3]];
    const twoClips = [
        { id: 'v1', mediaId: 'm1', start: 0, in: 0, len: 60, volume: 1, transition: 0, trackId: 'video-0' },
        { id: 'v2', mediaId: 'm1', start: 0, in: 60, len: 60, volume: 1, transition: 0, trackId: 'video-1' },
    ];
    await addDocRev(pStack, 1, regStack.auth, makeV3Doc(pStack, { media: mediaOne, clips: twoClips, tracks: stackTracksA }), daysAgo45.toISOString());
    await addDocRev(pStack, 2, regStack.auth, makeV3Doc(pStack, { media: mediaOne, clips: twoClips, tracks: stackTracksB }), todayMid.toISOString());
    assert.equal((await detail(regStack)).daily[29].editing.projects_edited, 1, 'R5: reordering visual tracks MUST count');

    // Second project P2 for u, then u loses membership!
    const { orgId: org2, projectId: p2 } = await setupProject(foreign, [{ user: u, role: 'EDITOR' }]);
    await addDocRev(p2, 1, u.auth, makeV2Doc(p2, { clips: clipBase }), nowIso);

    // Compare detail vs summary BEFORE membership loss.
    const sum1 = await wins(u);
    const det1 = await detail(u);
    assert.equal(det1.ok, true);
    assert.equal(det1.week_start, sum1.week_start);
    assert.deepEqual(det1.streak, sum1.streak);
    for (const k of ['creations', 'video_seconds', 'credits_used', 'posts', 'views']) {
        assert.deepEqual(det1.week[k], sum1.week[k], `week.${k} parity`);
        assert.deepEqual(det1.all[k], sum1.all[k], `all.${k} parity`);
    }
    assert.deepEqual(det1.milestones.slice(0, sum1.milestones.length), sum1.milestones, 'base milestones parity');
    assert.equal(det1.daily.length, 30);
    assert.equal(det1.daily[29].date, todayStr);
    assert.equal(det1.all.editing.projects_edited, null);
    assert.equal(det1.all.editing.pauses_trimmed_ms, null);
    // (R6 + B2b) Both week.editing.coverage and all.editing.coverage present with exports_since: null and pauses_since: null (disabled by default).
    assert.deepEqual(det1.week.editing.coverage, { exports_since: null, pauses_since: null }, 'week.editing.coverage required');
    assert.deepEqual(det1.all.editing.coverage, { exports_since: null, pauses_since: null }, 'all.editing.coverage required');
    assert.equal('projects_by_tool' in det1.all.editing, false);

    const dToday = det1.daily[29];
    const dYest = det1.daily[28];
    const dAgo2 = det1.daily[27];
    assert.equal(dToday.credits_net, 10, 'today credits_net excludes late chat refund');
    assert.equal(dAgo2.credits_net, -6, 'refund-only day has negative credits_net');
    assert.equal(dYest.editing.exports_rendered, 1, 'delayed server render dated by inspected_at');
    assert.equal(dYest.editing.exported_ms, 8400, 'prefers asset duration_ms over inspected seconds');
    assert.equal(dToday.editing.exports_rendered, 1, 'clip-edit counted once, held excluded');
    assert.equal(dToday.editing.exported_ms, 4200);
    assert.equal(dYest.editing.projects_edited, 1);
    assert.equal(dToday.editing.projects_edited, 2, 'P1 + P2 counted today');
    assert.equal(det1.all.editing.exports_rendered, 2);
    assert.equal(det1.all.editing.exported_ms, 12600);

    const expMs = det1.milestones.find(m => m.key === 'first_edited_export');
    assert.ok(expMs);
    assert.equal(expMs.progress, 1);
    assert.equal(expMs.target, 1);
    assert.equal(Date.parse(expMs.reached_at), yestNoon.getTime());

    assert.ok(det1.activity_streak);
    assert.equal(det1.activity_streak.window_days, 30);
    assert.equal('best' in det1.activity_streak, false, 'no misleading lifetime best');
    assert.ok(det1.activity_streak.current >= 2);

    // Two-tenant isolation: foreign sees own credits (99), 0 projects_edited, 0 exports.
    const fDet = await detail(foreign);
    assert.equal(fDet.daily[29].editing.projects_edited, 0);
    assert.equal(fDet.all.editing.exports_rendered, 0);
    assert.equal(fDet.daily[29].credits_net, 99);
    // Cross-owner job link (foreign ledger entry pointing to foreignTargetOwner's allowlisted veo-3.1-kie job):
    // must NOT attribute veo-3.1-kie in either range; preserves 99 credits in Other.
    assert.equal(fDet.week.by_model.some(r => r.model_id === 'veo-3.1-kie'), false, 'foreign week must not leak cross-owner allowlisted model');
    assert.equal(fDet.all.by_model.some(r => r.model_id === 'veo-3.1-kie'), false, 'foreign all must not leak cross-owner allowlisted model');
    assert.deepEqual(fDet.week.by_model, [{ model_id: 'other', name: 'Other models', kind: 'other', creations: 1, credits_net: 99 }]);
    assert.deepEqual(fDet.all.by_model, [{ model_id: 'other', name: 'Other models', kind: 'other', creations: 1, credits_net: 99 }]);

    // Lost membership: BILLING downgrade + member removal.
    await q(`UPDATE public.organisation_members SET role = 'BILLING' WHERE organisation_id = $1 AND user_id = $2`, [org2, u.auth]);
    assert.equal((await detail(u)).daily[29].editing.projects_edited, 1, 'BILLING role loses document read access');
    await q(`DELETE FROM public.organisation_members WHERE organisation_id = $1 AND user_id = $2`, [org1, u.auth]);
    const detAfterRemove = await detail(u);
    assert.equal(detAfterRemove.daily[29].editing.projects_edited, 0, 'removed member loses document read access');
    assert.equal(detAfterRemove.daily[28].editing.projects_edited, 0);

    // 6. Expired server asset (undated export) using non-future timestamp (nowIso):
    await job(u, 'editor-server-render', { provider: 'concat-render', created: nowIso });
    const detExpToday = await detail(u);
    assert.equal(detExpToday.daily[28].editing.exports_rendered, 1, 'earlier day excluded by request time');
    assert.equal(detExpToday.daily[29].editing.exports_rendered, null, 'affected day is null, not zero');
    assert.equal(detExpToday.daily[29].editing.exported_ms, null);
    assert.equal(detExpToday.week.editing.exports_rendered, null);
    assert.equal(detExpToday.all.editing.exports_rendered, 3);
    assert.equal(detExpToday.all.editing.exported_ms, null);
    assert.ok(detExpToday.milestones.find(m => m.key === 'first_edited_export'), 'later undated job cannot precede earliest export');

    await job(u, 'editor-server-render', { provider: 'concat-render', created: new Date(todayMid.getTime() - 5 * 86400_000).toISOString() });
    const detExpOld = await detail(u);
    assert.equal(detExpOld.milestones.find(m => m.key === 'first_edited_export'), undefined, 'earlier undated job omits first_edited_export');
    assert.equal(detExpOld.activity_streak, undefined, 'unknown + zero days omit activity_streak');

    // 7. No write side-effects.
    const beforeBalances = await q('SELECT * FROM public.credit_balances ORDER BY user_id');
    await detail(u);
    assert.deepEqual(await q('SELECT * FROM public.credit_balances ORDER BY user_id'), beforeBalances);

    // 7b. B2a per-model breakdown (0705): equations, aliases, hidden models, ties/top-10, refunds, chat, UTC week boundary, zero leaks.
    const assertModelContract = (res, label) => {
        for (const range of ['week', 'all']) {
            const rows = res[range].by_model;
            assert.ok(Array.isArray(rows), `${label}.${range}.by_model must be an array`);
            assert.ok(rows.length <= 11, `${label}.${range}.by_model max 11 rows (10 named + Other)`);
            const otherRows = rows.filter(r => r.model_id === 'other');
            assert.ok(otherRows.length <= 1, `${label}.${range}: at most one Other bucket`);
            if (otherRows.length === 1) {
                assert.equal(rows[rows.length - 1].model_id, 'other', `${label}.${range}: Other bucket must be last`);
                assert.equal(otherRows[0].name, 'Other models');
                assert.equal(otherRows[0].kind, 'other');
            }
            for (const row of rows) {
                assert.deepEqual(Object.keys(row).sort(), ['creations', 'credits_net', 'kind', 'model_id', 'name'], `${label}.${range}: exact 5 keys`);
                assert.ok(['image', 'video', 'audio', 'other'].includes(row.kind), `${label}.${range}: valid kind ${row.kind}`);
                assert.ok(row.creations !== 0 || row.credits_net !== 0, `${label}.${range}: omit zero/zero rows`);
                assert.equal(isPrivateModelId(row.model_id), false, `${label}.${range}: never expose private model id ${row.model_id}`);
                assert.doesNotMatch(row.name, /\b(kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\b/i, `${label}.${range}: strip wholesale supplier from name ${row.name}`);
            }
            const sumCreations = rows.reduce((s, r) => s + r.creations, 0);
            const sumNet = rows.reduce((s, r) => s + r.credits_net, 0);
            assert.equal(sumCreations, res[range].creations.total, `${label}.${range}: sum(creations) === creations.total`);
            assert.equal(Math.max(0, sumNet), res[range].credits_used, `${label}.${range}: greatest(0, sum(credits_net)) === credits_used`);
        }
        const serialized = JSON.stringify({ week: res.week.by_model, all: res.all.by_model });
        assert.doesNotMatch(serialized, /provider_cost_per_unit|provider_endpoint|kling-o1-swap-crun|kling-v3-omni-swap-crun|kling-v4-swap-crun|crun-catalog-|ace-step-loop|seedance-2\.0-photo-kie|seedance-2\.5-edit|internal-unmapped/i);
    };

    const ledger = async (usr, jobId, delta, reason, createdAt) => {
        await q(
            `INSERT INTO public.ledger_entries(user_id,job_id,delta,reason,created_at)
             VALUES($1,$2,$3,$4,$5::timestamptz)`,
            [usr.id, jobId, delta, reason, createdAt]
        );
    };

    // Zero-activity user -> empty arrays.
    const uEmpty = await user();
    const emptyDet = await detail(uEmpty);
    assert.deepEqual(emptyDet.week.by_model, []);
    assert.deepEqual(emptyDet.all.by_model, []);
    assertModelContract(emptyDet, 'empty');

    // Compute exact UTC week start (Monday 00:00:00.000Z) and 1 ms before it (Sunday 23:59:59.999Z).
    const weekStartIso = await scalar("SELECT (date_trunc('week', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS r");
    const weekStartMs = new Date(weekStartIso).getTime();
    const atWeekStart = new Date(weekStartMs).toISOString();
    const beforeWeekStart = new Date(weekStartMs - 1).toISOString();

    // Refund-only week user: debit before week start (-10), refund inside week (+4) => week credits_net = -4, week credits_used = 0.
    const uRef = await user();
    const refJob = await job(uRef, 'flux-2-pro', { created: beforeWeekStart });
    await ledger(uRef, refJob, -10, 'debit:flux-2-pro', beforeWeekStart);
    await ledger(uRef, refJob, 4, 'refund:flux-2-pro', atWeekStart);
    const refDet = await detail(uRef);
    assertModelContract(refDet, 'refund-only-week');
    assert.equal(refDet.week.credits_used, 0, 'refund-only week headline floored at 0');
    assert.deepEqual(refDet.week.by_model, [{ model_id: 'flux-2-pro', name: 'Flux.2 [pro]', kind: 'image', creations: 0, credits_net: -4 }]);
    assert.equal(refDet.all.credits_used, 6);
    assert.deepEqual(refDet.all.by_model, [{ model_id: 'flux-2-pro', name: 'Flux.2 [pro]', kind: 'image', creations: 1, credits_net: 6 }]);

    // Comprehensive B2a user: aliases, hidden/dark/unmapped, deleted spend-only, free count-only, zero/zero omitted,
    // mixed positive+refund week, prior-week chat debit + current-week chat refund, UTC week boundary, and top-10 ties + Other tail.
    const uB2 = await user();
    const unmappedId = await model('internal-unmapped-x', 'text-to-image');

    // Private swap aliases (all 4 -> 'kling-o1-reference') grouped BEFORE ranking => 4 creations, 40 credits_net.
    const swapIds = ['kling-o1-swap-crun', 'kling-o1-swap-crun-1080', 'kling-v3-omni-swap-crun', 'kling-v4-swap-crun'];
    for (const sid of swapIds) {
        assert.equal(clientModelId(sid), 'kling-o1-reference', `JS alias parity for ${sid}`);
        const jid = await job(uB2, sid, { created: atWeekStart });
        await ledger(uB2, jid, -10, `debit:${sid}`, atWeekStart);
    }
    // Private catalog-template aliases (all 3 -> 'catalog-template' / 'Template Effect') => 3 creations, 15 credits_net.
    const tplIds = ['crun-catalog-kling-template', 'crun-catalog-seedance-template', 'crun-catalog-vidu-template'];
    for (const tid of tplIds) {
        assert.equal(clientModelId(tid), 'catalog-template', `JS alias parity for ${tid}`);
        const jid = await job(uB2, tid, { created: atWeekStart });
        await ledger(uB2, jid, -5, `debit:${tid}`, atWeekStart);
    }
    // Wholesale supplier name stripping + mixed positive/refund week (+10 and -4 = 6).
    const kieImgJob = await job(uB2, 'flux-2-pro-1k-kie', { created: atWeekStart });
    await ledger(uB2, kieImgJob, -10, 'debit:flux-2-pro-1k-kie', atWeekStart);
    await ledger(uB2, kieImgJob, 4, 'refund:flux-2-pro-1k-kie', atWeekStart);
    // Prior-week chat debit + current-week chat refund => excluded from both week and all.
    const b2ChatJob = await job(uB2, 'chat-claude-sonnet-5.5', { inputs: { kind: 'chat' }, created: beforeWeekStart });
    await ledger(uB2, b2ChatJob, -20, 'debit:chat:claude', beforeWeekStart);
    await ledger(uB2, b2ChatJob, 5, 'refund:chat:claude', atWeekStart);
    // Deleted job spend-only (creations=0, credits_net=15) on veo-3.1-kie.
    const delJob = await job(uB2, 'veo-3.1-kie', { created: atWeekStart, deletedAt: atWeekStart });
    await ledger(uB2, delJob, -15, 'debit:veo-3.1-kie', atWeekStart);
    // Zero/zero omitted: deleted job with -10 debit and +10 refund on seedream-4.
    const zzJob = await job(uB2, 'seedream-4', { created: atWeekStart, deletedAt: atWeekStart });
    await ledger(uB2, zzJob, -10, 'debit:seedream-4', atWeekStart);
    await ledger(uB2, zzJob, 10, 'refund:seedream-4', atWeekStart);
    // Free count-only job (creations=1, credits_net=0) on qwen3-tts.
    await job(uB2, 'qwen3-tts', { created: atWeekStart });
    // Hidden/dark/unmapped models -> direct Other (3 creations, 21 credits_net).
    for (const hiddenId of ['ace-step-loop', 'seedance-2.0-photo-kie', unmappedId]) {
        const jid = await job(uB2, hiddenId, { created: atWeekStart });
        await ledger(uB2, jid, -7, `debit:${hiddenId}`, atWeekStart);
    }
    // Add 8 more named public models (total 12 non-zero named models) with explicit ties to verify top-10 + single Other tail.
    // Tie-breakers: creations DESC, abs(credits_net) DESC, model_id COLLATE "C" ASC.
    const extraNamed = [
        ['kling-2.6-pro-kie', 2, 12],
        ['magi-2', 2, 12],        // ties kling-2.6-pro-kie on creations & abs(net) -> 'kling-2.6-pro-kie' < 'magi-2'
        ['wan-2.5-kie', 2, 8],    // same creations, lower abs(net)
        ['hailuo-02-kie', 1, 25], // creations=1, net=25
        ['nano-banana-kie', 1, 20],
        ['suno-sounds', 1, 10],
        ['topaz-upscale', 1, 5],  // rank 10 (after flux-2-pro-1k-kie=6, ahead of qwen3-tts=0 and veo-3.1-kie=0/15)
        ['bria-expand', 1, 4],    // rank 11 -> spills into Other tail!
    ];
    for (const [mid, cnt, net] of extraNamed) {
        for (let k = 0; k < cnt; k++) {
            const jid = await job(uB2, mid, { created: atWeekStart });
            if (k === 0 && net > 0) await ledger(uB2, jid, -net, `debit:${mid}`, atWeekStart);
        }
    }
    // Prior-week creation on bria-bg-remove (appears in all only, NOT in week).
    const prevWeekJob = await job(uB2, 'bria-bg-remove', { created: beforeWeekStart });
    await ledger(uB2, prevWeekJob, -3, 'debit:bria-bg-remove', beforeWeekStart);

    const b2Det = await detail(uB2);
    assertModelContract(b2Det, 'b2-full');
    assert.equal(b2Det.week.by_model.length, 11, '10 named + 1 combined Other bucket');
    assert.equal(b2Det.week.by_model[0].model_id, 'kling-o1-reference', 'aliased swap group ranked #1');
    assert.equal(b2Det.week.by_model[0].creations, 4);
    assert.equal(b2Det.week.by_model[0].credits_net, 40);
    assert.equal(b2Det.week.by_model[1].model_id, 'catalog-template', 'aliased template group ranked #2');
    assert.equal(b2Det.week.by_model[1].name, 'Template Effect');
    assert.equal(b2Det.week.by_model[1].creations, 3);
    assert.equal(b2Det.week.by_model[1].credits_net, 15);
    assert.equal(b2Det.week.by_model[2].model_id, 'kling-2.6-pro-kie', 'tie-break by model_id C ASC');
    assert.equal(b2Det.week.by_model[3].model_id, 'magi-2');
    assert.equal(b2Det.week.by_model[4].model_id, 'wan-2.5-kie');
    const kieRow = b2Det.week.by_model.find(r => r.model_id === 'flux-2-pro-1k-kie');
    assert.ok(kieRow, 'flux-2-pro-1k-kie in top 10');
    assert.equal(kieRow.name, 'Flux.2 Pro 1K', 'wholesale suffix stripped');
    assert.equal(kieRow.credits_net, 6, 'mixed +10 and -4 => 6');
    assert.equal(b2Det.week.by_model.find(r => r.model_id === 'seedream-4'), undefined, 'zero/zero row omitted');
    assert.equal(b2Det.week.by_model.find(r => r.model_id === 'bria-bg-remove'), undefined, 'prior-week job excluded from week');
    // Other bucket in week combines direct Other (3 creations, 21 net) + tail (bria-expand 1/4, qwen3-tts 1/0, veo-3.1-kie 0/15) = 5 creations, 40 net.
    const weekOther = b2Det.week.by_model[10];
    assert.deepEqual(weekOther, { model_id: 'other', name: 'Other models', kind: 'other', creations: 5, credits_net: 40 });
    // All-time includes prior-week bria-bg-remove (1/3) in the Other tail -> Other all = 6 creations, 43 net.
    const allOther = b2Det.all.by_model[10];
    assert.deepEqual(allOther, { model_id: 'other', name: 'Other models', kind: 'other', creations: 6, credits_net: 43 });

    // Dedicated cross-owner allowlisted model + nonexistent job UUID isolation across both week and all ranges.
    const uIsoOwner = await user();
    const uIso = await user();
    const ownerKlingJob = await job(uIsoOwner, 'kling-3.0', { created: beforeWeekStart });
    const isoOwnJob = await job(uIso, 'flux-2-pro', { created: atWeekStart });
    await ledger(uIso, isoOwnJob, -10, 'debit:flux-2-pro', atWeekStart);
    await ledger(uIso, ownerKlingJob, -30, 'debit:foreign-week', atWeekStart);
    await ledger(uIso, ownerKlingJob, -25, 'debit:foreign-prior', beforeWeekStart);
    await ledger(uIso, randomUUID(), -17, 'debit:missing-job-week', atWeekStart);
    await ledger(uIso, randomUUID(), -13, 'debit:missing-job-prior', beforeWeekStart);
    const isoDet = await detail(uIso);
    assertModelContract(isoDet, 'foreign-and-missing-job');
    assert.equal(isoDet.week.by_model.some(r => r.model_id === 'kling-3.0'), false, 'week must not attribute foreign kling-3.0 job');
    assert.equal(isoDet.all.by_model.some(r => r.model_id === 'kling-3.0'), false, 'all must not attribute foreign kling-3.0 job');
    assert.equal(isoDet.week.credits_used, 57, 'week credits_used reconciles own + foreign-link + missing-job');
    assert.equal(isoDet.all.credits_used, 95, 'all credits_used reconciles own + foreign-link + missing-job across both ranges');
    assert.deepEqual(isoDet.week.by_model, [
        { model_id: 'flux-2-pro', name: 'Flux.2 [pro]', kind: 'image', creations: 1, credits_net: 10 },
        { model_id: 'other', name: 'Other models', kind: 'other', creations: 0, credits_net: 47 }
    ]);
    assert.deepEqual(isoDet.all.by_model, [
        { model_id: 'flux-2-pro', name: 'Flux.2 [pro]', kind: 'image', creations: 1, credits_net: 10 },
        { model_id: 'other', name: 'Other models', kind: 'other', creations: 0, credits_net: 85 }
    ]);

    console.log('Your wins detail (0704 + 0705 B2a): parity, ACL, isolation, lost membership, R1-R6, by_model, missing-job, exports, and milestones passed');
} finally {
    await q('ROLLBACK');
}

// 8. Hard-guard retained-marker drift tests (self-replay, rollback, wrapper, predecessor),
// exact 0704 restore equivalence, legacy 0704 collision proof, and clean upgrade back to 0705.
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

// Downgrade 0706 -> 0705 cleanly before running the 0705/0704 drift, rollback, and collision suite.
await c.query(rollback0706Sql);
const clean0705Priv = await snapshotFn('private.read_your_wins_detail(text)');
const clean0704Pub = await snapshotFn('public.read_your_wins_detail(text)');

// 8a. Retained-marker drift on 0705 private reader (body, grant, owner) -> BOTH 0705 self-replay and rollback-0705 MUST refuse and preserve state.
await c.query(`
    CREATE OR REPLACE FUNCTION private.read_your_wins_detail(p_auth_id TEXT)
    RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
    BEGIN RETURN '{"drifted_0705":true}'::jsonb; END $$;
    REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role;
    COMMENT ON FUNCTION private.read_your_wins_detail(TEXT) IS 'veyrnox:migration:0705_your_wins_detail_models';
`);
const drifted0705Priv = await snapshotFn('private.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 self-replay must abort on retained-marker body drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), drifted0705Priv, 'failed 0705 self-replay must leave drifted body & grants intact');
await assertSqlBlocked(rollback0705Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0705 must abort on retained-marker body drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), drifted0705Priv, 'failed rollback-0705 must leave drifted body & grants intact');

// Restore clean 0705 private reader before grant/owner drift checks.
await c.query(clean0705Priv.def);
await c.query(`
    REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role;
    COMMENT ON FUNCTION private.read_your_wins_detail(TEXT) IS 'veyrnox:migration:0705_your_wins_detail_models';
`);
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), clean0705Priv);

// Grant drift on 0705 private reader (extra EXECUTE to authenticated, marker retained).
await c.query(`GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO authenticated`);
const grantDrifted0705 = await snapshotFn('private.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 self-replay must abort on private grant drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), grantDrifted0705, 'failed 0705 self-replay must leave drifted grants intact');
await assertSqlBlocked(rollback0705Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0705 must abort on private grant drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), grantDrifted0705, 'failed rollback-0705 must leave drifted grants intact');
await c.query(`REVOKE EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) FROM authenticated`);

// Owner drift on 0705 private reader (marker retained).
await c.query(`ALTER FUNCTION private.read_your_wins_detail(TEXT) OWNER TO service_role`);
const ownerDrifted0705 = await snapshotFn('private.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 self-replay must abort on private owner drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), ownerDrifted0705, 'failed 0705 self-replay must leave drifted owner intact');
await assertSqlBlocked(rollback0705Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0705 must abort on private owner drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), ownerDrifted0705, 'failed rollback-0705 must leave drifted owner intact');
await c.query(`ALTER FUNCTION private.read_your_wins_detail(TEXT) OWNER TO CURRENT_USER`);
await c.query(`GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role`);

// 8b. Retained-marker drift on public wrapper (body and grant) -> BOTH 0705 and rollback-0705 MUST refuse and preserve state.
await c.query(`
    CREATE OR REPLACE FUNCTION public.read_your_wins_detail(p_auth_id TEXT)
    RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
    SELECT '{"drifted_wrapper":true}'::jsonb;
    $$;
    REVOKE ALL ON FUNCTION public.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.read_your_wins_detail(TEXT) TO service_role;
    COMMENT ON FUNCTION public.read_your_wins_detail(TEXT) IS 'veyrnox:migration:0704_your_wins_detail';
`);
const driftedPub = await snapshotFn('public.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 must abort on retained-marker wrapper body drift');
assert.deepEqual(await snapshotFn('public.read_your_wins_detail(text)'), driftedPub, 'failed 0705 must leave drifted wrapper intact');
await assertSqlBlocked(rollback0705Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0705 must abort on retained-marker wrapper body drift');
assert.deepEqual(await snapshotFn('public.read_your_wins_detail(text)'), driftedPub, 'failed rollback-0705 must leave drifted wrapper intact');

// Restore clean wrapper, then test wrapper grant drift.
await c.query(clean0704Pub.def);
await c.query(`
    REVOKE ALL ON FUNCTION public.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.read_your_wins_detail(TEXT) TO service_role;
    COMMENT ON FUNCTION public.read_your_wins_detail(TEXT) IS 'veyrnox:migration:0704_your_wins_detail';
`);
await c.query(`GRANT EXECUTE ON FUNCTION public.read_your_wins_detail(TEXT) TO authenticated`);
const grantDriftedPub = await snapshotFn('public.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 must abort on wrapper grant drift');
assert.deepEqual(await snapshotFn('public.read_your_wins_detail(text)'), grantDriftedPub, 'failed 0705 must leave drifted wrapper grants intact');
await assertSqlBlocked(rollback0705Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0705 must abort on wrapper grant drift');
assert.deepEqual(await snapshotFn('public.read_your_wins_detail(text)'), grantDriftedPub, 'failed rollback-0705 must leave drifted wrapper grants intact');
await c.query(`REVOKE EXECUTE ON FUNCTION public.read_your_wins_detail(TEXT) FROM authenticated`);

// 8c. Clean guarded downgrade 0705 -> 0704 + runtime check + idempotent second rollback refusal.
await c.query(rollback0705Sql);
const restored0704Priv = await snapshotFn('private.read_your_wins_detail(text)');
const restored0704Pub = await snapshotFn('public.read_your_wins_detail(text)');
assert.equal(restored0704Priv.desc, 'veyrnox:migration:0704_your_wins_detail', 'rollback-0705 must restore 0704 ownership marker');
assert.ok(restored0704Pub, 'rollback-0705 must keep public wrapper');
assert.equal(await scalar("SELECT has_function_privilege('service_role','private.read_your_wins_detail(text)','EXECUTE') AS r"), true);
assert.equal(await scalar("SELECT has_function_privilege('authenticated','private.read_your_wins_detail(text)','EXECUTE') AS r"), false);

// Verify downgrade runtime equivalence: 0704 returns no week.by_model / all.by_model.
try {
    await q('BEGIN');
    const uDown = await user();
    const downDet = await detail(uDown);
    assert.equal(downDet.ok, true);
    assert.equal('by_model' in downDet.week, false, '0704 downgrade omits week.by_model');
    assert.equal('by_model' in downDet.all, false, '0704 downgrade omits all.by_model');
} finally {
    await q('ROLLBACK');
}

// Second rollback-0705 MUST refuse because 0704 is now installed.
await assertSqlBlocked(rollback0705Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'second rollback-0705 must abort on 0704 marker');

// Now unwind 0704 for missing-predecessor and legacy collision tests.
await c.query(rollback0704Sql);
assert.equal(await scalar("SELECT to_regprocedure('public.read_your_wins_detail(text)') AS r"), null, 'public detail dropped');
assert.equal(await scalar("SELECT to_regprocedure('private.read_your_wins_detail(text)') AS r"), null, 'private detail dropped');
assert.equal(await scalar("SELECT to_regprocedure('private.wins_canonical_timeline(jsonb)') AS r"), null, 'canonical helper dropped');
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx') AS r"), null, '0704 index dropped');
assert.ok(await scalar("SELECT to_regprocedure('public.read_your_wins(text)') AS r"), 'read_your_wins preserved');
assert.equal(await scalar("SELECT has_function_privilege('service_role','public.read_your_wins(text)','EXECUTE') AS r"), true);
assert.equal(await scalar("SELECT has_function_privilege('authenticated','public.read_your_wins(text)','EXECUTE') AS r"), false);

// 0705 MUST refuse when predecessor 0704 is missing.
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 must abort when predecessor 0704 is missing');

// 8d. Pre-existing object survival proof: create same-named index & function WITHOUT 0704 ownership marker.
await c.query(`CREATE INDEX project_document_versions_actor_created_wins_idx ON public.project_document_versions (actor_id)`);
await c.query(`CREATE FUNCTION public.read_your_wins_detail(p_auth_id TEXT) RETURNS JSONB LANGUAGE sql STABLE AS $$ SELECT '{"preexisting":true}'::jsonb $$`);
const preIdxOid = await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx')::oid AS r");
const preFnDef = await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins_detail(text)')) AS r");

// Forward 0704 MUST refuse to overwrite/adopt pre-existing objects.
await assertSqlBlocked(migration0704Sql, /PREEXISTING_OBJECT_COLLISION/, '0704 must abort on pre-existing same-name object collision');
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx')::oid AS r"), preIdxOid, 'pre-existing index untouched after failed 0704');
assert.equal(await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins_detail(text)')) AS r"), preFnDef, 'pre-existing function untouched after failed 0704');

// Rollback 0704 MUST refuse to drop pre-existing objects not owned by 0704.
await assertSqlBlocked(rollback0704Sql, /ROLLBACK_OWNERSHIP_MISMATCH/, 'rollback-0704 must abort on pre-existing non-0704 objects');
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx')::oid AS r"), preIdxOid, 'pre-existing index survived rollback attempt');
assert.equal(await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins_detail(text)')) AS r"), preFnDef, 'pre-existing function survived rollback attempt');

// Clean up pre-existing dummies, install fresh 0704, and prove restored 0704 from rollback-0705 matches fresh 0704 byte-for-byte.
await c.query(`DROP INDEX public.project_document_versions_actor_created_wins_idx`);
await c.query(`DROP FUNCTION public.read_your_wins_detail(TEXT)`);
await c.query(migration0704Sql);
const fresh0704Priv = await snapshotFn('private.read_your_wins_detail(text)');
const fresh0704Pub = await snapshotFn('public.read_your_wins_detail(text)');
assert.deepEqual(restored0704Priv, fresh0704Priv, 'rollback-0705 restored private.read_your_wins_detail must match fresh 0704 def, owner, acl, and comment');
assert.deepEqual(restored0704Pub, fresh0704Pub, 'rollback-0705 public.read_your_wins_detail must match fresh 0704 def, owner, acl, and comment');

// 8e. Retained-marker drift on 0704 predecessor (body, execution attribute, grant) -> 0705 forward MUST refuse and preserve state.
await c.query(`
    CREATE OR REPLACE FUNCTION private.read_your_wins_detail(p_auth_id TEXT)
    RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
    BEGIN RETURN '{"drifted_0704":true}'::jsonb; END $$;
    REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role;
    COMMENT ON FUNCTION private.read_your_wins_detail(TEXT) IS 'veyrnox:migration:0704_your_wins_detail';
`);
const drifted0704Priv = await snapshotFn('private.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 must abort on retained-marker 0704 predecessor body drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), drifted0704Priv, 'failed 0705 must leave drifted 0704 body & grants intact');

// Restore clean 0704, then test execution-attribute drift (VOLATILE) and grant drift with retained 0704 marker.
await c.query(fresh0704Priv.def);
await c.query(`
    REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role;
    COMMENT ON FUNCTION private.read_your_wins_detail(TEXT) IS 'veyrnox:migration:0704_your_wins_detail';
`);
await c.query(`ALTER FUNCTION private.read_your_wins_detail(TEXT) VOLATILE`);
const volatile0704Priv = await snapshotFn('private.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 must abort on 0704 execution attribute drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), volatile0704Priv, 'failed 0705 must leave drifted attribute intact');
await c.query(`ALTER FUNCTION private.read_your_wins_detail(TEXT) STABLE`);

await c.query(`GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO authenticated`);
const grantDrifted0704Priv = await snapshotFn('private.read_your_wins_detail(text)');
await assertSqlBlocked(migration0705Sql, /MIGRATION_PREDECESSOR_MISMATCH/, '0705 must abort on 0704 grant drift');
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), grantDrifted0704Priv, 'failed 0705 must leave drifted 0704 grants intact');
await c.query(`REVOKE EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) FROM authenticated`);

// Clean 0704 -> 0705 upgrade -> 0705 self-replay -> verify active 0705 and unchanged public.read_your_wins.
await c.query(migration0705Sql);
await c.query(migration0705Sql);
assert.deepEqual(await snapshotFn('private.read_your_wins_detail(text)'), clean0705Priv, 'reapply restored exact 0705 definition, owner, acl, and marker');
await c.query(migration0706Sql);
assert.equal(
    await scalar("SELECT obj_description(to_regprocedure('private.read_your_wins_detail(text)'), 'pg_proc') AS r"),
    'veyrnox:migration:0706_your_wins_trim_provenance',
    'reapply restored 0706 active at end of detail suite'
);
assert.equal(
    await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins(text)')) AS r"),
    summaryDefBefore,
    'public.read_your_wins definition unchanged'
);
console.log('Your wins detail (0704 + 0705 B2a): retained-marker drift refusals, exact 0704 restore equivalence, wrong-order refusal, collision survival, and upgrade verification passed');

await c.end();
