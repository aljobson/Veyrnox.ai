#!/usr/bin/env node
// Isolated local Postgres acceptance test for 0702_your_wins_detail.sql (PR B1, Pass 2).
// Run against a throwaway database rebuilt by scripts/replay-migrations.mjs. All fixtures roll back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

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

const migrationSql = await readFile(new URL('../packages/db/schema/supabase/0702_your_wins_detail.sql', import.meta.url), 'utf8');
const rollbackSql = await readFile(new URL('../packages/db/schema/rollbacks/rollback-0702.sql', import.meta.url), 'utf8');

// 1. Idempotent reapply of 0702 outside fixture transaction (it has its own BEGIN/COMMIT).
await c.query(migrationSql);
await c.query(migrationSql);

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
    await q(`INSERT INTO public.ledger_entries(user_id,delta,reason,job_id,created_at) VALUES($1,-99,'debit:generation',$2,$3)`, [foreign.id, jToday, todayMid.toISOString()]);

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
    // (R6) Both week.editing.coverage and all.editing.coverage present with exports_since: null.
    assert.deepEqual(det1.week.editing.coverage, { exports_since: null }, 'week.editing.coverage required');
    assert.deepEqual(det1.all.editing.coverage, { exports_since: null }, 'all.editing.coverage required');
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

    console.log('Your wins detail (0702 Pass 2): parity, ACL, isolation, lost membership, R1-R6 regressions, exports, and milestones passed');
} finally {
    await q('ROLLBACK');
}

// 8. Clean rollback -> pre-existing object collision proof (before/after) -> clean reapply!
await c.query(rollbackSql);
assert.equal(await scalar("SELECT to_regprocedure('public.read_your_wins_detail(text)') AS r"), null, 'public detail dropped');
assert.equal(await scalar("SELECT to_regprocedure('private.read_your_wins_detail(text)') AS r"), null, 'private detail dropped');
assert.equal(await scalar("SELECT to_regprocedure('private.wins_canonical_timeline(jsonb)') AS r"), null, 'canonical helper dropped');
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx') AS r"), null, '0702 index dropped');
assert.ok(await scalar("SELECT to_regprocedure('public.read_your_wins(text)') AS r"), 'read_your_wins preserved');
assert.equal(await scalar("SELECT has_function_privilege('service_role','public.read_your_wins(text)','EXECUTE') AS r"), true);
assert.equal(await scalar("SELECT has_function_privilege('authenticated','public.read_your_wins(text)','EXECUTE') AS r"), false);

// 8b. Pre-existing object survival proof: create same-named index & function WITHOUT 0702 ownership marker.
await c.query(`CREATE INDEX project_document_versions_actor_created_wins_idx ON public.project_document_versions (actor_id)`);
await c.query(`CREATE FUNCTION public.read_your_wins_detail(p_auth_id TEXT) RETURNS JSONB LANGUAGE sql STABLE AS $$ SELECT '{"preexisting":true}'::jsonb $$`);
const preIdxOid = await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx')::oid AS r");
const preFnDef = await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins_detail(text)')) AS r");

// Forward 0702 MUST refuse to overwrite/adopt pre-existing objects.
let applyBlocked = false;
try {
    await c.query(migrationSql);
} catch (e) {
    applyBlocked = /PREEXISTING_OBJECT_COLLISION/.test(e.message);
    await c.query('ROLLBACK').catch(() => {});
}
assert.equal(applyBlocked, true, '0702 must abort on pre-existing same-name object collision');
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx')::oid AS r"), preIdxOid, 'pre-existing index untouched after failed 0702');
assert.equal(await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins_detail(text)')) AS r"), preFnDef, 'pre-existing function untouched after failed 0702');

// Rollback 0702 MUST refuse to drop pre-existing objects not owned by 0702.
let rollbackBlocked = false;
try {
    await c.query(rollbackSql);
} catch (e) {
    rollbackBlocked = /ROLLBACK_OWNERSHIP_MISMATCH/.test(e.message);
    await c.query('ROLLBACK').catch(() => {});
}
assert.equal(rollbackBlocked, true, 'rollback-0702 must abort on pre-existing non-0702 objects');
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx')::oid AS r"), preIdxOid, 'pre-existing index survived rollback attempt');
assert.equal(await scalar("SELECT pg_get_functiondef(to_regprocedure('public.read_your_wins_detail(text)')) AS r"), preFnDef, 'pre-existing function survived rollback attempt');

// Clean up pre-existing dummies, then prove clean apply -> idempotent reapply -> rollback -> clean reapply.
await c.query(`DROP INDEX public.project_document_versions_actor_created_wins_idx`);
await c.query(`DROP FUNCTION public.read_your_wins_detail(TEXT)`);
await c.query(migrationSql);
await c.query(migrationSql);
await c.query(rollbackSql);
assert.equal(await scalar("SELECT to_regprocedure('public.read_your_wins_detail(text)') AS r"), null);
assert.equal(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx') AS r"), null);
await c.query(migrationSql);
assert.ok(await scalar("SELECT to_regprocedure('public.read_your_wins_detail(text)') AS r"), 'reapply restored public detail');
assert.ok(await scalar("SELECT to_regclass('public.project_document_versions_actor_created_wins_idx') AS r"), 'reapply restored index');
console.log('Your wins detail (0702 Pass 2): pre-existing collision survival, clean rollback, and reapply verification passed');

await c.end();
