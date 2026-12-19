#!/usr/bin/env node
/**
 * Integration, concurrency, security-invariant, erasure, and rollback tests
 * for 0712_music_soundcloud_publishing.sql and rollback-0712.sql.
 *
 * Usage: DATABASE_URL=postgres://... node scripts/test-music-soundcloud-publishing.mjs
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
    console.error('DATABASE_URL is required (throwaway database, never production)');
    process.exit(2);
}
if (/supabase\.(co|com)/.test(url)) {
    console.error('refusing to run against a Supabase host');
    process.exit(2);
}

const migrationSql = await readFile(
    new URL('../packages/db/schema/supabase/0712_music_soundcloud_publishing.sql', import.meta.url),
    'utf8',
);
const rollbackSql = await readFile(
    new URL('../packages/db/schema/rollbacks/rollback-0712.sql', import.meta.url),
    'utf8',
);

const sha256Buf = (s) => createHash('sha256').update(s).digest();
const sha256Hex = (s) => createHash('sha256').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newClient() {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    return client;
}

// Compare fingerprints only, so an assertion failure cannot dump credential fields.
async function soundcloudSnapshot(c) {
    const tables = ['private.music_soundcloud_user_generations', 'private.music_soundcloud_subjects',
        'private.music_soundcloud_oauth_attempts', 'private.music_soundcloud_subject_revocations',
        'private.music_soundcloud_connections', 'public.music_soundcloud_publishes'];
    const hashes = [];
    for (const table of tables) {
        const { rows } = await c.query(`SELECT to_jsonb(t)::text AS body FROM ${table} t ORDER BY 1`);
        hashes.push(sha256Hex(JSON.stringify(rows)));
    }
    return hashes;
}

async function rejectEmptyEnum(c, call, args) {
    const before = await soundcloudSnapshot(c);
    for (const value of [null, '']) {
        const { rows: [{ res }] } = await c.query(`SELECT public.${call} AS res`, [...args, value]);
        assert.equal(res.code, 'INVALID_ARGUMENT', call);
        assert.equal(res.ok, false);
        assert.deepEqual(await soundcloudSnapshot(c), before, call);
    }
}

async function assertCleanupNoop(c, userId, digest, subject) {
    const before = await soundcloudSnapshot(c);
    const { rows: [{ res }] } = await c.query(
        'SELECT public.cleanup_failed_soundcloud_callback($1,$2,$3,true,60) AS res', [userId, digest, subject]);
    assert.equal(res.changed, 0);
    assert.equal(res.should_revoke_remote, false);
    assert.deepEqual(await soundcloudSnapshot(c), before);
}

async function seedUser(c, { paid = true, frozen = false, hold = false, passOnly = false } = {}) {
    const authId = randomUUID();
    const email = `sc-${authId}@example.invalid`;
    const { rows: [u] } = await c.query(
        `INSERT INTO public.users (auth_id, email, frozen_at, hold_until)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [
            authId,
            email,
            frozen ? new Date() : null,
            hold ? new Date(Date.now() + 3600_000) : null,
        ],
    );
    const userId = u.id;
    const { rows: [ws] } = await c.query(
        `INSERT INTO public.music_workspaces (user_id, name, is_default, status)
         VALUES ($1, 'Default', true, 'active')
         RETURNING id`,
        [userId],
    );
    if (paid) {
        await c.query(
            `INSERT INTO public.credit_subscriptions (
                user_id, plan_id, idempotency_key, price_usd_cents, credits,
                consent_version, status, started_at, current_period_end
             ) VALUES ($1, 'starter-monthly', $2, 1900, 270, 'v1', 'active', now() - interval '1 day', now() + interval '29 days')`,
            [userId, `sub-${randomUUID()}`],
        );
    }
    if (passOnly) {
        await c.query(
            `INSERT INTO public.paid_music_passes (user_id, idempotency_key, reason, days, expires_at)
             VALUES ($1, $2, 'Complimentary test pass without paid subscription', 7, now() + interval '7 days')`,
            [userId, `pass_${randomUUID().replace(/-/g, '').slice(0, 24)}`],
        );
    }
    return { userId, authId, workspaceId: ws.id };
}

async function seedSong(c, { userId, workspaceId, held = false } = {}) {
    const modelRes = await c.query(`SELECT id FROM public.model_catalog LIMIT 1`);
    const modelId = modelRes.rows[0].id;
    const { rows: [spec] } = await c.query(
        `INSERT INTO public.music_prompt_specs (user_id, model_id, title, prompt, provider_contract)
         VALUES ($1, $2, 'Test Song', 'Upbeat synthwave track for SoundCloud publish test', 'crun-suno-v1')
         RETURNING id`,
        [userId, modelId],
    );
    const { rows: [quote] } = await c.query(
        `INSERT INTO public.music_generation_quotes (
            user_id, prompt_spec_id, model_id, provider_endpoint, unit_credits, output_count,
            total_credits, catalog_updated_at, expires_at
         ) VALUES ($1, $2, $3, 'fal-ai/ace-step', 5, 2, 10, now(), now() + interval '10 minutes')
         RETURNING id`,
        [userId, spec.id, modelId],
    );
    const { rows: [req] } = await c.query(
        `INSERT INTO public.music_generation_requests (
            user_id, quote_id, prompt_spec_id, model_id, idempotency_key, status, credit_quote, output_count
         ) VALUES ($1, $2, $3, $4, $5, 'succeeded', 10, 2)
         RETURNING id`,
        [userId, quote.id, spec.id, modelId, `mreq-${randomUUID()}`],
    );
    const { rows: [job] } = await c.query(
        `INSERT INTO public.jobs (user_id, idempotency_key, model_id, credits, state, inputs)
         VALUES ($1, $2, $3, 5, 'STORED'::job_state, '{}'::jsonb)
         RETURNING id`,
        [userId, randomUUID(), modelId],
    );
    const r2Key = `music/${userId}/${randomUUID()}.wav`;
    const { rows: [asset] } = await c.query(
        `INSERT INTO public.assets (job_id, r2_key, mime_type, size_bytes, sha256, held_at)
         VALUES ($1, $2, 'audio/wav', 1048576, $3, $4)
         RETURNING id, r2_key`,
        [job.id, r2Key, sha256Hex(r2Key), held ? new Date() : null],
    );
    const { rows: [song] } = await c.query(
        `INSERT INTO public.music_songs (user_id, workspace_id, title, status)
         VALUES ($1, $2, 'Test Song', 'active')
         RETURNING id`,
        [userId, workspaceId],
    );
    const { rows: [ver] } = await c.query(
        `INSERT INTO public.music_song_versions (user_id, song_id, generation_request_id, job_id, audio_asset_id, version_number)
         VALUES ($1, $2, $3, $4, $5, 1)
         RETURNING id`,
        [userId, song.id, req.id, job.id, asset.id],
    );
    await c.query(`UPDATE public.music_songs SET current_version_id = $1 WHERE id = $2`, [ver.id, song.id]);
    return { songId: song.id, versionId: ver.id, audioAssetId: asset.id, audioR2Key: asset.r2_key };
}

async function seedArtwork(c, { userId, held = false, clean = true, sha256 = sha256Hex(`art-${randomUUID()}`), mimeType = 'image/png' } = {}) {
    const modelRes = await c.query(`SELECT id FROM public.model_catalog LIMIT 1`);
    const modelId = modelRes.rows[0].id;
    const { rows: [job] } = await c.query(
        `INSERT INTO public.jobs (user_id, idempotency_key, model_id, credits, state, inputs)
         VALUES ($1, $2, $3, 1, 'STORED'::job_state, '{}'::jsonb)
         RETURNING id`,
        [userId, randomUUID(), modelId],
    );
    const r2Key = `music/${userId}/artwork-${randomUUID()}.png`;
    const { rows: [asset] } = await c.query(
        `INSERT INTO public.assets (job_id, r2_key, mime_type, size_bytes, held_at, sha256)
         VALUES ($1, $2, $3, 65536, $4, $5)
         RETURNING id, r2_key, sha256`,
        [job.id, r2Key, mimeType, held ? new Date() : null, sha256],
    );
    if (clean) {
        await c.query(
            `INSERT INTO public.content_scans (job_id, asset_id, r2_key, status)
             VALUES ($1, $2, $3, 'clean')
             ON CONFLICT (asset_id) DO UPDATE SET status = 'clean'`,
            [job.id, asset.id, r2Key],
        );
    }
    return { artworkAssetId: asset.id, artworkR2Key: asset.r2_key, artworkSha256: sha256, artworkVersionId: randomUUID() };
}

async function connectUser(c, user, rawSubject, { purpose = 'connect', sessionGen = 'sess-1', hasOldRemoteToken = true } = {}) {
    const stateDigest = sha256Buf(`state-${randomUUID()}`);
    const pkceEnc = randomBytes(48);
    const redirectUri = 'https://veyrnox.ai/music/soundcloud/callback';
    const accessTokenEnc = randomBytes(64);
    const refreshTokenEnc = randomBytes(64);

    const { rows: [{ res: created }] } = await c.query(
        `SELECT public.create_soundcloud_oauth_attempt($1,$2,$3,'web',$4,$5,$6,$7,600) AS res`,
        [user.userId, user.workspaceId, sessionGen, purpose, redirectUri, stateDigest, pkceEnc],
    );
    assert.equal(created.ok, true, `create_soundcloud_oauth_attempt failed: ${JSON.stringify(created)}`);

    const { rows: [{ res: consumed }] } = await c.query(
        `SELECT public.consume_soundcloud_oauth_attempt($1,$2,$3,'web',$4,$5) AS res`,
        [user.userId, user.workspaceId, sessionGen, redirectUri, stateDigest],
    );
    assert.equal(consumed.ok, true, `consume failed: ${JSON.stringify(consumed)}`);
    assert.equal(consumed.pkce_verifier_enc_hex, pkceEnc.toString('hex'));

    const { rows: [{ res: committed }] } = await c.query(
        `SELECT public.commit_soundcloud_callback($1,$2,$3,'web',$4,$5,$6,$7,$8,$9,$10,$11,1::smallint,now() + interval '1 hour',$12,60) AS res`,
        [
            user.userId,
            user.workspaceId,
            sessionGen,
            purpose,
            stateDigest,
            rawSubject,
            `artist_${rawSubject}`,
            `https://soundcloud.com/artist_${rawSubject}`,
            'https://i1.sndcdn.com/avatar.jpg',
            accessTokenEnc,
            refreshTokenEnc,
            hasOldRemoteToken,
        ],
    );
    assert.equal(committed.ok, true, `commit failed: ${JSON.stringify(committed)}`);
    return { stateDigest, committed, accessTokenHex: accessTokenEnc.toString('hex'), refreshTokenHex: refreshTokenEnc.toString('hex') };
}

const c = await newClient();
try {
    // Idempotent self-replay check
    await c.query(migrationSql);
    await c.query(migrationSql);

    // -------------------------------------------------------------------------
    // Suite 1: Schema, Forced RLS, ACLs, Subject Normalization & Default-Off
    // -------------------------------------------------------------------------
    {
        const tables = [
            'private.music_soundcloud_runtime_state',
            'private.music_soundcloud_user_generations',
            'private.music_soundcloud_subjects',
            'private.music_soundcloud_oauth_attempts',
            'private.music_soundcloud_connections',
            'private.music_soundcloud_refresh_attempts',
            'private.music_soundcloud_subject_revocations',
            'public.music_soundcloud_publishes',
        ];
        for (const t of tables) {
            const { rows: [r] } = await c.query(
                `SELECT c.relrowsecurity, c.relforcerowsecurity,
                        has_table_privilege('anon', $1, 'SELECT,INSERT,UPDATE,DELETE') AS anon_priv,
                        has_table_privilege('authenticated', $1, 'SELECT,INSERT,UPDATE,DELETE') AS auth_priv,
                        has_table_privilege('service_role', $1, 'SELECT,INSERT,UPDATE,DELETE') AS svc_priv
                   FROM pg_class c WHERE c.oid = $1::regclass`,
                [t],
            );
            assert.equal(r.relrowsecurity, true, `${t} RLS enabled`);
            assert.equal(r.relforcerowsecurity, true, `${t} FORCE RLS`);
            assert.equal(r.anon_priv, false, `${t} no anon privilege`);
            assert.equal(r.auth_priv, false, `${t} no authenticated privilege`);
            assert.equal(r.svc_priv, false, `${t} no direct service_role privilege`);
        }
        const { rows: [seqPriv] } = await c.query(
            `SELECT has_sequence_privilege('anon', 'private.music_soundcloud_event_seq', 'USAGE,SELECT,UPDATE') AS a,
                    has_sequence_privilege('authenticated', 'private.music_soundcloud_event_seq', 'USAGE,SELECT,UPDATE') AS u,
                    has_sequence_privilege('service_role', 'private.music_soundcloud_event_seq', 'USAGE,SELECT,UPDATE') AS s`,
        );
        assert.deepEqual(seqPriv, { a: false, u: false, s: false });

        // Verify all 26 functions are SECURITY DEFINER with empty search_path and zero anon/auth grants
        const { rows: fnRows } = await c.query(
            `SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.proconfig,
                    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
                    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
               FROM pg_proc p
              WHERE obj_description(p.oid, 'pg_proc') = 'veyrnox:migration:0712_music_soundcloud_publishing'`,
        );
        assert.equal(fnRows.length, 26, 'expected 26 pinned 0712 functions');
        for (const fn of fnRows) {
            assert.equal(fn.prosecdef, true, `${fn.sig} SECURITY DEFINER`);
            assert.deepEqual(fn.proconfig, ['search_path=""'], `${fn.sig} empty search_path`);
            assert.equal(fn.anon_exec, false, `${fn.sig} no anon execute`);
            assert.equal(fn.auth_exec, false, `${fn.sig} no authenticated execute`);
        }

        // Subject normalization
        const { rows: [n1] } = await c.query(`SELECT private.normalize_soundcloud_subject('123456') AS a, private.normalize_soundcloud_subject('soundcloud:users:123456') AS b`);
        assert.equal(n1.a, 'soundcloud:users:123456');
        assert.equal(n1.b, 'soundcloud:users:123456');
        await assert.rejects(c.query(`SELECT private.normalize_soundcloud_subject('invalid-subject')`), /SOUNDCLOUD_SUBJECT_INVALID/);

        // Default-off check
        const paidUser = await seedUser(c, { paid: true });
        const { rows: [{ res: disabledRes }] } = await c.query(
            `SELECT public.create_soundcloud_oauth_attempt($1,$2,'s1','web','connect','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600) AS res`,
            [paidUser.userId, paidUser.workspaceId, sha256Buf(`d1-${randomUUID()}`), randomBytes(32)],
        );
        assert.equal(disabledRes.ok, false);
        assert.equal(disabledRes.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    }
    console.log('suite 1 (RLS, ACLs, 26 DEFINER fns, normalization, default-off): ok');

    // Enable runtime for functional suites
    const { rows: [{ res: enabledRes }] } = await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true) AS res`);
    assert.equal(enabledRes.ok, true);
    assert.equal(enabledRes.phase, 'enabled');

    // -------------------------------------------------------------------------
    // Suite 2: Paid Gate (0652:43-49 + 0652:34-35 + frozen_at IS NULL)
    // -------------------------------------------------------------------------
    {
        const freeUser = await seedUser(c, { paid: false });
        const passUser = await seedUser(c, { paid: false, passOnly: true });
        const frozenUser = await seedUser(c, { paid: true, frozen: true, hold: false });
        const paidUser = await seedUser(c, { paid: true });

        const checkPaid = async (uid) => (await c.query(`SELECT private.music_soundcloud_paid_subscription_active($1) AS ok`, [uid])).rows[0].ok;
        assert.equal(await checkPaid(freeUser.userId), false, 'free user denied');
        assert.equal(await checkPaid(passUser.userId), false, 'music pass-only user denied (excludes 0652:50)');
        assert.equal(await checkPaid(frozenUser.userId), false, 'frozen paid user with no hold denied');
        assert.equal(await checkPaid(paidUser.userId), true, 'active paid user allowed');

        const { rows: [{ res: frozenStart }] } = await c.query(
            `SELECT public.create_soundcloud_oauth_attempt($1,$2,'s1','web','connect','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600) AS res`,
            [frozenUser.userId, frozenUser.workspaceId, sha256Buf(`f1-${randomUUID()}`), randomBytes(32)],
        );
        assert.equal(frozenStart.code, 'ACCOUNT_UNAVAILABLE');

        const { rows: [{ res: frozenDisc }] } = await c.query(
            `SELECT public.disconnect_soundcloud_connection($1, false, 60) AS res`,
            [frozenUser.userId],
        );
        assert.equal(frozenDisc.ok, true);
        assert.equal(frozenDisc.connection_generation, 1, 'disconnect bumps generation even before first link');
    }
    console.log('suite 2 (paid gate, pass-only denied, frozen denied, always-on disconnect): ok');

    // -------------------------------------------------------------------------
    // Suite 3: OAuth PKCE, Missing/Stale Callback Refusal, Token Handoff,
    //          Isolated Cleanup, Shared Subject, Concurrency Barrier
    // -------------------------------------------------------------------------
    {
        const alice = await seedUser(c, { paid: true });
        const bob = await seedUser(c, { paid: true });
        const charlie = await seedUser(c, { paid: true });

        // Security Architect #1: missing OAuth attempt with initialized generation, enabled runtime, eligible owner
        await c.query(
            `INSERT INTO private.music_soundcloud_user_generations (user_id, connection_generation) VALUES ($1, 5)`,
            [charlie.userId],
        );
        const { rows: [{ res: missingAttemptCommit }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'s1','web','connect',$3,'9099','ghost',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [charlie.userId, charlie.workspaceId, sha256Buf(`nonexistent-${randomUUID()}`), randomBytes(64), randomBytes(64)],
        );
        assert.equal(missingAttemptCommit.ok, false);
        assert.equal(missingAttemptCommit.code, 'OAUTH_ATTEMPT_NOT_FOUND');
        const { rows: [cGenAfter] } = await c.query(`SELECT connection_generation FROM private.music_soundcloud_user_generations WHERE user_id = $1`, [charlie.userId]);
        assert.equal(Number(cGenAfter.connection_generation), 5, 'generation unchanged on missing attempt');
        const { rows: [cConnAfter] } = await c.query(`SELECT count(*)::int AS n FROM private.music_soundcloud_connections WHERE user_id = $1`, [charlie.userId]);
        assert.equal(cConnAfter.n, 0, 'no connection created on missing attempt');

        // Stale pending (unconsumed) attempt also refused with zero durable change
        const dPending = sha256Buf(`pending-only-${randomUUID()}`);
        await c.query(
            `SELECT public.create_soundcloud_oauth_attempt($1,$2,'s1','web','connect','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600)`,
            [charlie.userId, charlie.workspaceId, dPending, randomBytes(32)],
        );
        const { rows: [{ res: unconsumedCommit }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'s1','web','connect',$3,'9099','ghost',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [charlie.userId, charlie.workspaceId, dPending, randomBytes(64), randomBytes(64)],
        );
        assert.equal(unconsumedCommit.ok, false);
        assert.equal(unconsumedCommit.code, 'OAUTH_ATTEMPT_NOT_CONSUMED');
        const { rows: [cGenAfter2] } = await c.query(`SELECT connection_generation FROM private.music_soundcloud_user_generations WHERE user_id = $1`, [charlie.userId]);
        assert.equal(Number(cGenAfter2.connection_generation), 5, 'generation unchanged on unconsumed attempt');

        // First link to subject 9001
        const { stateDigest: d1, committed: c1, accessTokenHex: aliceTok1 } = await connectUser(c, alice, '9001');
        assert.equal(c1.connection_generation, 1);

        // Security Architect #3: cold-worker access-token handoff (eligibility_check) + status free of credentials
        const { rows: [{ res: handoffElig }] } = await c.query(
            `SELECT public.get_soundcloud_access_token_handoff($1, 'eligibility_check', null, null) AS res`,
            [alice.userId],
        );
        assert.equal(handoffElig.ok, true);
        assert.equal(handoffElig.access_token_enc_hex, aliceTok1);
        assert.equal(handoffElig.soundcloud_subject, 'soundcloud:users:9001');
        assert.equal(handoffElig.connection_generation, 1);
        assert.equal(handoffElig.token_revision, 1);
        assert.equal(handoffElig.refresh_token_enc_hex, undefined, 'never expose refresh token in access handoff');

        // Security Architect Pass 2 blocker (CWE-863): NULL purpose MUST fail closed with INVALID_ARGUMENT
        // and zero credential fields in BOTH enabled and disabled runtime states (with and without submission IDs).
        const assertNoCredFields = (res, label) => {
            assert.equal(res.ok, false, label);
            for (const k of ['access_token_enc_hex', 'refresh_token_enc_hex', 'soundcloud_subject', 'connection_generation', 'token_revision', 'key_version', 'token_expires_at']) {
                assert.equal(res[k], undefined, `${label}: must not leak ${k}`);
            }
        };
        for (const [pubId, attId, tag] of [[null, null, 'no-ids'], [randomUUID(), randomUUID(), 'with-ids']]) {
            const { rows: [{ res: nullEn }] } = await c.query(
                `SELECT public.get_soundcloud_access_token_handoff($1, null, $2, $3) AS res`,
                [alice.userId, pubId, attId],
            );
            assert.equal(nullEn.code, 'INVALID_ARGUMENT', `NULL purpose enabled (${tag})`);
            assertNoCredFields(nullEn, `NULL purpose enabled (${tag})`);
        }
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(false)`);
        try {
            for (const [pubId, attId, tag] of [[null, null, 'no-ids'], [randomUUID(), randomUUID(), 'with-ids']]) {
                const { rows: [{ res: nullDis }] } = await c.query(
                    `SELECT public.get_soundcloud_access_token_handoff($1, null, $2, $3) AS res`,
                    [alice.userId, pubId, attId],
                );
                assert.equal(nullDis.code, 'INVALID_ARGUMENT', `NULL purpose disabled (${tag})`);
                assertNoCredFields(nullDis, `NULL purpose disabled (${tag})`);
            }
            const { rows: [{ res: eligDis }] } = await c.query(
                `SELECT public.get_soundcloud_access_token_handoff($1, 'eligibility_check', null, null) AS res`,
                [alice.userId],
            );
            assert.equal(eligDis.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
            assertNoCredFields(eligDis, 'eligibility_check disabled');
            const { rows: [{ res: upDis }] } = await c.query(
                `SELECT public.get_soundcloud_access_token_handoff($1, 'publish_upload', $2, $3) AS res`,
                [alice.userId, randomUUID(), randomUUID()],
            );
            assert.equal(upDis.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
            assertNoCredFields(upDis, 'publish_upload disabled');
        } finally {
            await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true)`);
        }

        const { rows: [{ st: aliceStatus }] } = await c.query(`SELECT public.get_soundcloud_connection_status($1) AS st`, [alice.userId]);
        assert.equal(aliceStatus.access_token_enc, undefined);
        assert.equal(aliceStatus.access_token_enc_hex, undefined);
        assert.equal(aliceStatus.refresh_token_enc, undefined);

        // Already-committed attempt replay refused with zero generation bump
        const { rows: [{ res: replayCommit }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'sess-1','web','connect',$3,'9001','a',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [alice.userId, alice.workspaceId, d1, randomBytes(64), randomBytes(64)],
        );
        assert.equal(replayCommit.code, 'OAUTH_ATTEMPT_NOT_CONSUMED');

        await assertCleanupNoop(c, randomUUID(), d1, '9890');
        await assertCleanupNoop(c, alice.userId, d1, '9891');
        await assertCleanupNoop(c, charlie.userId, sha256Buf('missing'), '9892');

        // Hold a deletion open until cleanup is provably waiting for that user.
        const retiring = await seedUser(c);
        const digest = sha256Buf(randomUUID());
        const args = [retiring.userId, retiring.workspaceId, digest];
        const uri = 'https://veyrnox.ai/music/soundcloud/callback';
        const created = await c.query(`SELECT public.create_soundcloud_oauth_attempt(
            $1,$2,'race','web','connect',$4,$3,$5,600) AS res`, [...args, uri, randomBytes(48)]);
        assert.equal(created.rows[0].res.ok, true);
        const consumed = await c.query(`SELECT public.consume_soundcloud_oauth_attempt(
            $1,$2,'race','web',$4,$3) AS res`, [...args, uri]);
        assert.equal(consumed.rows[0].res.ok, true);
        // A superseded generation must not create a subject. Restore the
        // generation, check valid cleanup once, then reuse the attempt for the race.
        await c.query('BEGIN');
        await c.query(`UPDATE private.music_soundcloud_user_generations
            SET connection_generation = connection_generation + 1 WHERE user_id = $1`, [retiring.userId]);
        await assertCleanupNoop(c, retiring.userId, digest, '9896');
        await c.query('ROLLBACK');
        await c.query('BEGIN');
        const valid = await c.query(
            "SELECT public.cleanup_failed_soundcloud_callback($1,$2,'9896',true,60) AS res",
            [retiring.userId, digest]);
        assert.equal(valid.rows[0].res.changed, 1);
        assert.equal(valid.rows[0].res.should_revoke_remote, true);
        await assertCleanupNoop(c, retiring.userId, digest, '9897');
        await c.query('ROLLBACK');
        const waiter = await newClient();
        try {
            await c.query('BEGIN');
            await c.query('UPDATE public.users SET deleted_at = now() WHERE id = $1', [retiring.userId]);
            const before = await soundcloudSnapshot(c);
            const pending = waiter.query(
                "SELECT public.cleanup_failed_soundcloud_callback($1,$2,'9893',true,60) AS res",
                [retiring.userId, digest]);
            const deadline = Date.now() + 5000;
            while (!(await c.query('SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked',
                [waiter.processID])).rows[0].blocked) {
                assert.ok(Date.now() < deadline, 'cleanup did not wait on deletion');
                await sleep(10);
            }
            await c.query('COMMIT');
            const { rows: [{ res }] } = await pending;
            assert.equal(res.changed, 0);
            assert.equal(res.should_revoke_remote, false);
            assert.deepEqual(await soundcloudSnapshot(c), before);
        } finally {
            await c.query('ROLLBACK');
            await waiter.end();
        }
        await assertCleanupNoop(c, retiring.userId, digest, '9894');

        // Lost commit reply: cleanup_failed_soundcloud_callback on already-committed attempt must do NOTHING
        const { rows: [{ res: lostReplyCleanup }] } = await c.query(
            `SELECT public.cleanup_failed_soundcloud_callback($1,$2,'9001',true,60) AS res`,
            [alice.userId, d1],
        );
        assert.equal(lostReplyCleanup.changed, 0);
        assert.equal(lostReplyCleanup.should_revoke_remote, false);

        // Replacement without purpose='replace' refused
        const dBad = sha256Buf(`bad-replace-${randomUUID()}`);
        await c.query(
            `SELECT public.create_soundcloud_oauth_attempt($1,$2,'s1','web','connect','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600)`,
            [alice.userId, alice.workspaceId, dBad, randomBytes(32)],
        );
        await c.query(
            `SELECT public.consume_soundcloud_oauth_attempt($1,$2,'s1','web','https://veyrnox.ai/music/soundcloud/callback',$3)`,
            [alice.userId, alice.workspaceId, dBad],
        );
        const { rows: [{ res: badRepl }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'s1','web','connect',$3,'9002','a2',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [alice.userId, alice.workspaceId, dBad, randomBytes(64), randomBytes(64)],
        );
        assert.equal(badRepl.code, 'REPLACEMENT_CONFIRMATION_REQUIRED');

        // Shared subject 9001: Bob connects too; Alice disconnects -> skipped_other_live_link + NULL revocation_handoff!
        await connectUser(c, bob, '9001');
        const { rows: [{ res: aliceDiscShared }] } = await c.query(
            `SELECT public.disconnect_soundcloud_connection($1, true, 60) AS res`,
            [alice.userId],
        );
        assert.equal(aliceDiscShared.ok, true);
        assert.equal(aliceDiscShared.revocation_state, 'skipped_other_live_link');
        assert.equal(aliceDiscShared.should_revoke_remote, false);
        assert.equal(aliceDiscShared.revocation_handoff, null, 'shared-link suppression returns no ciphertext');

        // Local wipe without remote token/keys (p_has_remote_token = false): wipes DB tokens, returns null handoff
        await connectUser(c, alice, '9003');
        const { rows: [{ res: aliceDiscLocal }] } = await c.query(
            `SELECT public.disconnect_soundcloud_connection($1, false, 60) AS res`,
            [alice.userId],
        );
        assert.equal(aliceDiscLocal.ok, true);
        assert.equal(aliceDiscLocal.revocation_state, 'skipped_local_only');
        assert.equal(aliceDiscLocal.revocation_handoff, null);
        const { rows: [wipedLocal] } = await c.query(
            `SELECT status, access_token_enc, refresh_token_enc FROM private.music_soundcloud_connections WHERE user_id = $1`,
            [alice.userId],
        );
        assert.equal(wipedLocal.status, 'revoked');
        assert.equal(wipedLocal.access_token_enc, null);
        assert.equal(wipedLocal.refresh_token_enc, null);

        // Sole live link disconnect with p_has_remote_token = true: wipes DB tokens AND returns revocation_handoff with deadline!
        const { accessTokenHex: aliceTok4 } = await connectUser(c, alice, '9004');
        const { rows: [{ res: aliceDiscRemote }] } = await c.query(
            `SELECT public.disconnect_soundcloud_connection($1, true, 60) AS res`,
            [alice.userId],
        );
        assert.equal(aliceDiscRemote.ok, true);
        assert.equal(aliceDiscRemote.revocation_state, 'pending_remote');
        assert.equal(aliceDiscRemote.should_revoke_remote, true);
        assert.ok(aliceDiscRemote.revocation_handoff !== null);
        assert.equal(aliceDiscRemote.revocation_handoff.access_token_enc_hex, aliceTok4);
        assert.equal(aliceDiscRemote.revocation_handoff.revocation_id, aliceDiscRemote.revocation_id);
        assert.ok(aliceDiscRemote.revocation_handoff.lease_expires_at);
        assert.equal(aliceDiscRemote.revocation_handoff.soundcloud_subject, 'soundcloud:users:9004');
        const { rows: [wipedRemote] } = await c.query(
            `SELECT status, access_token_enc, refresh_token_enc FROM private.music_soundcloud_connections WHERE user_id = $1`,
            [alice.userId],
        );
        assert.equal(wipedRemote.status, 'revoked');
        assert.equal(wipedRemote.access_token_enc, null);
        assert.equal(wipedRemote.refresh_token_enc, null);
        await rejectEmptyEnum(c, 'resolve_soundcloud_subject_revocation($1,$2)', [aliceDiscRemote.revocation_id]);
        await c.query('BEGIN');
        await c.query(`UPDATE private.music_soundcloud_subject_revocations
            SET created_at = now() - interval '1 minute', lease_expires_at = now() - interval '1 second'
            WHERE revocation_id = $1`, [aliceDiscRemote.revocation_id]);
        await rejectEmptyEnum(c, 'resolve_soundcloud_subject_revocation($1,$2)', [aliceDiscRemote.revocation_id]);
        await assertCleanupNoop(c, alice.userId, d1, '9004');
        await c.query('ROLLBACK');
        await c.query(`SELECT public.resolve_soundcloud_subject_revocation($1, 'completed')`, [aliceDiscRemote.revocation_id]);

        // Replacement of sole live link returns replaced_revocation_handoff when pending_remote
        const { accessTokenHex: aliceTok5 } = await connectUser(c, alice, '9005');
        const { committed: replCommit } = await connectUser(c, alice, '9006', { purpose: 'replace', hasOldRemoteToken: true });
        assert.equal(replCommit.replaced_revocation_state, 'pending_remote');
        assert.ok(replCommit.replaced_revocation_handoff !== null);
        assert.equal(replCommit.replaced_revocation_handoff.access_token_enc_hex, aliceTok5);
        assert.equal(replCommit.replaced_revocation_handoff.soundcloud_subject, 'soundcloud:users:9005');
        await c.query(`SELECT public.resolve_soundcloud_subject_revocation($1, 'completed')`, [replCommit.replaced_revocation_id]);

        // Subject revocation ordering barrier: resolve_soundcloud_subject_revocation vs create_soundcloud_oauth_attempt
        await connectUser(c, alice, '9002', { purpose: 'replace', hasOldRemoteToken: false });
        const { rows: [{ res: disc9002 }] } = await c.query(
            `SELECT public.disconnect_soundcloud_connection($1, true, 60) AS res`,
            [alice.userId],
        );
        assert.equal(disc9002.revocation_state, 'pending_remote');
        const dPre = sha256Buf(`pre-rev-${randomUUID()}`);
        await c.query(
            `SELECT public.create_soundcloud_oauth_attempt($1,$2,'s2','web','connect','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600)`,
            [bob.userId, bob.workspaceId, dPre, randomBytes(32)],
        );
        await c.query(
            `SELECT public.consume_soundcloud_oauth_attempt($1,$2,'s2','web','https://veyrnox.ai/music/soundcloud/callback',$3)`,
            [bob.userId, bob.workspaceId, dPre],
        );
        const cRes = await newClient();
        const cStart = await newClient();
        try {
            await cRes.query(`SELECT public.resolve_soundcloud_subject_revocation($1, 'completed')`, [disc9002.revocation_id]);
            const { rows: [{ res: staleCommit }] } = await cStart.query(
                `SELECT public.commit_soundcloud_callback($1,$2,'s2','web','connect',$3,'9002','bob',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
                [bob.userId, bob.workspaceId, dPre, randomBytes(64), randomBytes(64)],
            );
            assert.equal(staleCommit.code, 'OAUTH_ATTEMPT_PRECEDES_REVOCATION');
            const { committed: freshCommit } = await connectUser(cStart, bob, '9002', { purpose: 'replace', sessionGen: 's3', hasOldRemoteToken: false });
            assert.equal(freshCommit.ok, true);
        } finally {
            await cRes.end();
            await cStart.end();
        }
    }
    console.log('suite 3 (OAuth PKCE, missing/stale callback refusal, token handoff, shared-link suppression, barrier): ok');

    // -------------------------------------------------------------------------
    // Suite 4: Single-Flight Refresh, Eligibility/Runtime Denials, Expired Commit
    //          Refusal, Cleanup When Stopped, & Conditional 401 Wipes
    // -------------------------------------------------------------------------
    {
        const user = await seedUser(c, { paid: true });
        await connectUser(c, user, '9100');

        // Runtime disabled -> claim_soundcloud_refresh_attempt denied with zero ciphertext
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(false)`);
        const { rows: [{ res: claimDisabled }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(claimDisabled.ok, false);
        assert.equal(claimDisabled.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
        assert.equal(claimDisabled.refresh_token_enc_hex, undefined);
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true)`);

        // Frozen user -> claim_soundcloud_refresh_attempt denied with zero ciphertext
        await c.query(`UPDATE public.users SET frozen_at = now() WHERE id = $1`, [user.userId]);
        const { rows: [{ res: claimFrozen }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(claimFrozen.ok, false);
        assert.equal(claimFrozen.code, 'ACCOUNT_UNAVAILABLE');
        assert.equal(claimFrozen.refresh_token_enc_hex, undefined);
        await c.query(`UPDATE public.users SET frozen_at = NULL WHERE id = $1`, [user.userId]);

        // Unpaid / expired subscription -> claim_soundcloud_refresh_attempt denied with zero ciphertext
        await c.query(`UPDATE public.credit_subscriptions SET current_period_end = now() - interval '1 minute' WHERE user_id = $1`, [user.userId]);
        const { rows: [{ res: claimUnpaid }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(claimUnpaid.ok, false);
        assert.equal(claimUnpaid.code, 'PAID_PLAN_REQUIRED');
        assert.equal(claimUnpaid.refresh_token_enc_hex, undefined);
        await c.query(`UPDATE public.credit_subscriptions SET current_period_end = now() + interval '29 days' WHERE user_id = $1`, [user.userId]);

        // Normal single-flight claim & rotation 1 -> 2
        const { rows: [{ res: r1 }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(r1.ok, true);
        assert.equal(r1.expected_token_revision, 1);

        const { rows: [{ res: r2 }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(r2.code, 'REFRESH_IN_FLIGHT');

        const { rows: [{ res: rot }] } = await c.query(
            `SELECT public.commit_soundcloud_refresh_attempt($1,$2,'9100',1,1,$3,$4,1::smallint,now()+interval '1h') AS res`,
            [user.userId, r1.attempt_id, randomBytes(64), randomBytes(64)],
        );
        assert.equal(rot.ok, true);
        assert.equal(rot.token_revision, 2);

        // Security Architect #2: expired claim rejected by commit_soundcloud_refresh_attempt BEFORE recovery runs
        const { rows: [{ res: r3 }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(r3.ok, true);
        await c.query(
            `UPDATE private.music_soundcloud_refresh_attempts SET claimed_at = clock_timestamp() - interval '10 seconds', lease_expires_at = clock_timestamp() - interval '1 second' WHERE attempt_id = $1`,
            [r3.attempt_id],
        );
        const { rows: [{ res: expiredCommit }] } = await c.query(
            `SELECT public.commit_soundcloud_refresh_attempt($1,$2,'9100',1,2,$3,$4,1::smallint,now()+interval '1h') AS res`,
            [user.userId, r3.attempt_id, randomBytes(64), randomBytes(64)],
        );
        assert.equal(expiredCommit.ok, false);
        assert.equal(expiredCommit.code, 'RECONNECT_REQUIRED_EXPIRED_REFRESH');
        const { rows: [{ st: afterExpired }] } = await c.query(`SELECT public.get_soundcloud_connection_status($1) AS st`, [user.userId]);
        assert.equal(afterExpired.status, 'reconnect_required');

        // Reconnect and verify cleanup of outstanding refresh attempt STILL works while disabled
        await connectUser(c, user, '9100', { purpose: 'connect', sessionGen: 's-re' });
        const { rows: [{ res: r4 }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(r4.ok, true);
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(false)`);
        const { rows: [{ res: failWhileDisabled }] } = await c.query(
            `SELECT public.fail_soundcloud_refresh_attempt($1,$2,'9100',$3,1) AS res`,
            [user.userId, r4.attempt_id, r4.connection_generation],
        );
        assert.equal(failWhileDisabled.ok, true);
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true)`);

        // Reconnect & verify stale vs matching 401 wipes
        const { committed: cFresh } = await connectUser(c, user, '9100', { purpose: 'connect', sessionGen: 's-401' });
        const { rows: [{ res: stale401 }] } = await c.query(
            `SELECT public.mark_soundcloud_reconnect_required_on_401($1,'9100',$2,99) AS res`,
            [user.userId, cFresh.connection_generation],
        );
        assert.equal(stale401.wiped, false);

        const { rows: [{ res: live401 }] } = await c.query(
            `SELECT public.mark_soundcloud_reconnect_required_on_401($1,'9100',$2,1) AS res`,
            [user.userId, cFresh.connection_generation],
        );
        assert.equal(live401.wiped, true);
    }
    console.log('suite 4 (single-flight refresh, eligibility/runtime denials, expired commit refusal, cleanup while stopped, 401 wipes): ok');

    // -------------------------------------------------------------------------
    // Suite 5: Artwork Authorization & NULL-SHA Guard, Stale Eligibility/Clock
    //          During Lock Wait, Workspace Closure, Both Expired-Finish Orders
    // -------------------------------------------------------------------------
    {
        const user = await seedUser(c, { paid: true });
        const other = await seedUser(c, { paid: true });
        const oauthArgs = [user.userId, user.workspaceId, sha256Buf(randomUUID()), randomBytes(48)];
        for (const fields of ["$5,'connect'", "'web',$5"]) {
            await rejectEmptyEnum(c,
                `create_soundcloud_oauth_attempt($1,$2,'sess',${fields},'https://veyrnox.ai/music/soundcloud/callback',$3,$4,600)`,
                oauthArgs);
        }
        await connectUser(c, user, '9200');
        const song = await seedSong(c, { userId: user.userId, workspaceId: user.workspaceId });
        const ownArt = await seedArtwork(c, { userId: user.userId, held: false, clean: true });
        const heldArt = await seedArtwork(c, { userId: user.userId, held: true, clean: true });
        const unscannedArt = await seedArtwork(c, { userId: user.userId, held: false, clean: false });
        const foreignArt = await seedArtwork(c, { userId: other.userId, held: false, clean: true });
        const audioSha = sha256Hex(song.audioR2Key);

        // Database Architect #4 & Security Architect #4: EVERY partial artwork combination rejected by RPC
        const partialCombos = [
            [ownArt.artworkAssetId, ownArt.artworkVersionId, null], // NULL SHA!
            [ownArt.artworkAssetId, null, ownArt.artworkSha256],
            [null, ownArt.artworkVersionId, ownArt.artworkSha256],
            [ownArt.artworkAssetId, null, null],
            [null, ownArt.artworkVersionId, null],
            [null, null, ownArt.artworkSha256],
            [ownArt.artworkAssetId, ownArt.artworkVersionId, 'not-a-sha256'],
        ];
        for (let i = 0; i < partialCombos.length; i += 1) {
            const [aid, avid, asha] = partialCombos[i];
            const { rows: [{ res }] } = await c.query(
                `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200',$9,$10,'private','T','d','t',now(),'v1') AS res`,
                [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, aid, avid, asha, `idem-partial-${i}`, sha256Buf(`p-${i}`)],
            );
            assert.equal(res.ok, false, `partial artwork combo ${i} must fail`);
            assert.equal(res.code, 'INVALID_ARTWORK_BINDING', `partial artwork combo ${i} code`);
        }

        // Table CHECK constraint also rejects NULL SHA and partial combinations directly!
        const tablePartials = [
            [ownArt.artworkAssetId, ownArt.artworkR2Key, ownArt.artworkVersionId, null],
            [null, ownArt.artworkR2Key, ownArt.artworkVersionId, ownArt.artworkSha256],
            [ownArt.artworkAssetId, null, ownArt.artworkVersionId, ownArt.artworkSha256],
            [ownArt.artworkAssetId, ownArt.artworkR2Key, null, ownArt.artworkSha256],
        ];
        for (let i = 0; i < tablePartials.length; i += 1) {
            const [aid, akey, avid, asha] = tablePartials[i];
            await assert.rejects(
                c.query(
                    `INSERT INTO public.music_soundcloud_publishes (
                        user_id, workspace_id, song_id, version_id, audio_asset_id, audio_r2_key, audio_sha256,
                        artwork_asset_id, artwork_r2_key, artwork_version_id, artwork_sha256,
                        destination_soundcloud_subject, connection_generation, idempotency_key, request_digest,
                        sharing, title, rights_attested_at, disclosure_version, state
                    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'soundcloud:users:9200',1,$12,$13,'private','T',now(),'v1','queued')`,
                    [user.userId, user.workspaceId, song.songId, song.versionId, song.audioAssetId, song.audioR2Key, audioSha, aid, akey, avid, asha, `tbl-partial-${i}`, sha256Buf(`tp-${i}`)],
                ),
                /sc_publishes_artwork_all_or_none/,
                `table CHECK must reject partial artwork combo ${i}`,
            );
        }

        // Foreign, held, and unscanned artwork rejected at acceptance
        for (const [label, art] of [['foreign', foreignArt], ['held', heldArt], ['unscanned', unscannedArt]]) {
            const { rows: [{ res }] } = await c.query(
                `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200',$9,$10,'private','T','d','t',now(),'v1') AS res`,
                [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, art.artworkAssetId, art.artworkVersionId, art.artworkSha256, `idem-bad-${label}`, sha256Buf(`bad-${label}`)],
            );
            assert.equal(res.ok, false, `${label} artwork must be rejected`);
            assert.equal(res.code, 'ARTWORK_UNAUTHORIZED_OR_HELD');
        }

        await rejectEmptyEnum(c,
            "accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9200','enum-test',$6,$7,'Test',null,null,now(),'v1')",
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, sha256Buf('enum')]);
        // Legacy missing checksums and changed media both deny send authority.
        for (const saved of [null, sha256Hex('different bytes')]) {
            const media = await seedSong(c, user);
            const setHash = hash => c.query('UPDATE public.assets SET sha256 = $1 WHERE id = $2', [hash, media.audioAssetId]);
            const accept = async () => (await c.query(
                `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9200',$6,$7,
                    'private','Checksum',null,null,now(),'v1') AS res`,
                [user.userId, user.workspaceId, media.songId, media.versionId, sha256Hex(media.audioR2Key),
                    randomUUID(), sha256Buf('checksum')],
            )).rows[0].res;
            await setHash(saved);
            const before = await soundcloudSnapshot(c);
            assert.equal((await accept()).code, 'ASSET_HELD_OR_MISSING');
            assert.deepEqual(await soundcloudSnapshot(c), before);
            await setHash(sha256Hex(media.audioR2Key));
            const queued = await accept();
            assert.equal(queued.ok, true);
            await setHash(saved);
            const { rows: [{ res }] } = await c.query(
                'SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res',
                [user.userId, queued.publish_id]);
            assert.deepEqual(res, { ok: false, code: 'ASSET_HELD_OR_CHANGED' });
            const { rows } = await c.query(`SELECT state, submission_marker_at, submission_attempt_id
                FROM public.music_soundcloud_publishes WHERE id = $1`, [queued.publish_id]);
            assert.deepEqual(rows, [{ state: 'cancelled', submission_marker_at: null, submission_attempt_id: null }]);
        }

        // Valid owned clean artwork accepted; idempotency replay + digest conflict + artwork drift
        const digest = sha256Buf('canonical-payload-1');
        const { rows: [{ res: p1 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0001',$9,'private','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, digest],
        );
        assert.equal(p1.ok, true);
        assert.equal(p1.artwork_r2_key, ownArt.artworkR2Key);

        const { rows: [{ res: pReplay }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0001',$9,'private','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, digest],
        );
        assert.equal(pReplay.replayed, true);
        assert.equal(pReplay.publish_id, p1.publish_id);

        const { rows: [{ res: pMismatch }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0001',$9,'public','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, sha256Buf('changed')],
        );
        assert.equal(pMismatch.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

        // Artwork held AFTER queueing -> begin_soundcloud_publish_submission cancels with zero marker
        await c.query(`UPDATE public.assets SET held_at = now() WHERE id = $1`, [ownArt.artworkAssetId]);
        const { rows: [{ res: artHeldAfterQueue }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`,
            [user.userId, p1.publish_id, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256],
        );
        assert.equal(artHeldAfterQueue.ok, false);
        assert.equal(artHeldAfterQueue.code, 'ARTWORK_HELD_OR_CHANGED');
        await c.query(`UPDATE public.assets SET held_at = NULL WHERE id = $1`, [ownArt.artworkAssetId]);

        // Workspace closed AFTER queueing -> begin_soundcloud_publish_submission cancels with zero marker
        const { rows: [{ res: pWs }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-ws01',$9,'private','Track WS','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, sha256Buf('ws1')],
        );
        assert.equal(pWs.ok, true);
        await c.query(`UPDATE public.music_workspaces SET status = 'archived' WHERE id = $1`, [user.workspaceId]);
        const { rows: [{ res: wsClosedRes }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`,
            [user.userId, pWs.publish_id, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256],
        );
        assert.equal(wsClosedRes.ok, false);
        assert.equal(wsClosedRes.code, 'WORKSPACE_UNAVAILABLE');
        await c.query(`UPDATE public.music_workspaces SET status = 'active' WHERE id = $1`, [user.workspaceId]);

        // Database Architect #3 & Security Architect #4:
        // Block audio asset through subscription period_end -> verify NO send authority!
        const { rows: [{ res: pExpWait }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-expw',$9,'private','Track ExpW','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, sha256Buf('expw')],
        );
        assert.equal(pExpWait.ok, true);
        const cBlocker = await newClient();
        const cSubmitter = await newClient();
        try {
            await c.query(
                `UPDATE public.credit_subscriptions SET current_period_end = clock_timestamp() + interval '350 milliseconds' WHERE user_id = $1`,
                [user.userId],
            );
            await cBlocker.query('BEGIN');
            await cBlocker.query(`SELECT id FROM public.assets WHERE id = $1 FOR UPDATE`, [song.audioAssetId]);
            const submitPromise = cSubmitter.query(
                `SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`,
                [user.userId, pExpWait.publish_id, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256],
            );
            await sleep(550);
            await cBlocker.query('COMMIT');
            const { rows: [{ res: expWaitRes }] } = await submitPromise;
            assert.equal(expWaitRes.ok, false, 'expired account during asset lock wait must get zero send authority');
            assert.equal(expWaitRes.code, 'PAID_PLAN_REQUIRED');
            const { rows: [expRow] } = await c.query(
                `SELECT state, submission_marker_at, submission_attempt_id FROM public.music_soundcloud_publishes WHERE id = $1`,
                [pExpWait.publish_id],
            );
            assert.equal(expRow.state, 'cancelled');
            assert.equal(expRow.submission_marker_at, null);
            assert.equal(expRow.submission_attempt_id, null);

            // Repeat with still-paid user blocked on asset -> must receive a FRESH FULL lease!
            await c.query(
                `UPDATE public.credit_subscriptions SET current_period_end = now() + interval '29 days' WHERE user_id = $1`,
                [user.userId],
            );
            const { rows: [{ res: pFreshLease }] } = await c.query(
                `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-lease',$9,'private','Track Lease','d','t',now(),'v1') AS res`,
                [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, sha256Buf('lease')],
            );
            assert.equal(pFreshLease.ok, true);

            await cBlocker.query('BEGIN');
            await cBlocker.query(`SELECT id FROM public.assets WHERE id = $1 FOR UPDATE`, [song.audioAssetId]);
            const freshPromise = cSubmitter.query(
                `SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`,
                [user.userId, pFreshLease.publish_id, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256],
            );
            await sleep(450);
            const { rows: [{ t_release: releaseTime }] } = await c.query(`SELECT clock_timestamp() AS t_release`);
            await cBlocker.query('COMMIT');
            const { rows: [{ res: freshRes }] } = await freshPromise;
            assert.equal(freshRes.ok, true);
            const markerMs = new Date(freshRes.submission_marker_at).getTime();
            const leaseMs = new Date(freshRes.submitting_lease_expires_at).getTime();
            const releaseMs = new Date(releaseTime).getTime();
            assert.ok(markerMs >= releaseMs - 50, 'marker timestamp must be sampled AFTER lock wait');
            assert.equal(Math.round((leaseMs - markerMs) / 1000), 300, 'full 300s lease from post-wait clock');

            // Security Architect #3: publish_upload access-token handoff works for exact active submitting marker
            const { rows: [{ res: uploadHandoff }] } = await c.query(
                `SELECT public.get_soundcloud_access_token_handoff($1, 'publish_upload', $2, $3) AS res`,
                [user.userId, pFreshLease.publish_id, freshRes.submission_attempt_id],
            );
            assert.equal(uploadHandoff.ok, true);
            assert.ok(uploadHandoff.access_token_enc_hex);
            const { rows: [{ res: wrongAttemptHandoff }] } = await c.query(
                `SELECT public.get_soundcloud_access_token_handoff($1, 'publish_upload', $2, $3) AS res`,
                [user.userId, pFreshLease.publish_id, randomUUID()],
            );
            assert.equal(wrongAttemptHandoff.code, 'SUBMISSION_AUTHORITY_INVALID');

            // Database Architect #3: BOTH expired-lease recovery orders keep unresolved guard locked!
            // Order 2 (late finish('failed') BEFORE recover_abandoned_soundcloud_publishes):
            await c.query(
                `UPDATE public.music_soundcloud_publishes SET submitting_lease_expires_at = clock_timestamp() - interval '1 second', submission_marker_at = clock_timestamp() - interval '10 seconds' WHERE id = $1`,
                [pFreshLease.publish_id],
            );
            await rejectEmptyEnum(c, 'finish_soundcloud_publish_submission($1,$2,$3,null,null,null)', [pFreshLease.publish_id, freshRes.submission_attempt_id]);
            const { rows: [{ res: lateFailBeforeRecover }] } = await c.query(
                `SELECT public.finish_soundcloud_publish_submission($1,$2,'failed',null,null,'timeout') AS res`,
                [pFreshLease.publish_id, freshRes.submission_attempt_id],
            );
            assert.equal(lateFailBeforeRecover.ok, false);
            assert.equal(lateFailBeforeRecover.code, 'SUBMISSION_LEASE_EXPIRED');
            assert.equal(lateFailBeforeRecover.state, 'unknown_outcome');

            // Unresolved guard is STILL held -> new publish for same song/version/subject is refused!
            const { rows: [{ res: blockedDup }] } = await c.query(
                `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9200','idem-pub-dup1',$6,'private','Dup','d','t',now(),'v1') AS res`,
                [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, sha256Buf('dup1')],
            );
            assert.equal(blockedDup.code, 'SOUNDCLOUD_PUBLISH_UNRESOLVED_IN_FLIGHT');

            // Reconcile Order 2 row to failed so we can test Order 1 cleanly
            const { rows: [{ res: recFail }] } = await c.query(
                `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'failed',null,null,'confirmed_not_created') AS res`,
                [user.userId, pFreshLease.publish_id],
            );
            assert.equal(recFail.ok, true);
        } finally {
            await cBlocker.end();
            await cSubmitter.end();
        }

        // Order 1 (concurrent begin winner -> lease expires -> recover_abandoned first -> late finish refused)
        const { rows: [{ res: p2 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0003',$9,'private','Track 2','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, audioSha, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256, sha256Buf('d3')],
        );
        assert.equal(p2.ok, true);

        const cA = await newClient();
        const cB = await newClient();
        let winnerAttemptId;
        try {
            const [resA, resB] = await Promise.all([
                cA.query(`SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`, [user.userId, p2.publish_id, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256]),
                cB.query(`SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`, [user.userId, p2.publish_id, ownArt.artworkAssetId, ownArt.artworkVersionId, ownArt.artworkSha256]),
            ]);
            const winners = [resA.rows[0].res, resB.rows[0].res].filter((r) => r.ok);
            const losers = [resA.rows[0].res, resB.rows[0].res].filter((r) => !r.ok);
            assert.equal(winners.length, 1, 'exactly one concurrent marker winner');
            assert.equal(losers.length, 1);
            assert.equal(losers[0].code, 'PUBLISH_NOT_QUEUED');
            winnerAttemptId = winners[0].submission_attempt_id;
        } finally {
            await cA.end();
            await cB.end();
        }

        await c.query(
            `UPDATE public.music_soundcloud_publishes SET submitting_lease_expires_at = clock_timestamp() - interval '1 second', submission_marker_at = clock_timestamp() - interval '10 seconds' WHERE id = $1`,
            [p2.publish_id],
        );
        const { rows: [{ recovered }] } = await c.query(`SELECT public.recover_abandoned_soundcloud_publishes(50) AS recovered`);
        assert.equal(recovered, 1);

        const { rows: [{ res: lateFinish }] } = await c.query(
            `SELECT public.finish_soundcloud_publish_submission($1,$2,'failed',null,null,'late-fail') AS res`,
            [p2.publish_id, winnerAttemptId],
        );
        assert.equal(lateFinish.code, 'STALE_SUBMISSION_ATTEMPT');

        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(false)`);
        await rejectEmptyEnum(c, 'reconcile_soundcloud_publish_outcome($1,$2,$3,null,null,null)', [user.userId, p2.publish_id]);
        const { rows: [{ res: reconciled }] } = await c.query(
            `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'published','sc-track-99','https://soundcloud.com/t99',null) AS res`,
            [user.userId, p2.publish_id],
        );
        assert.equal(reconciled.ok, true);
        assert.equal(reconciled.state, 'published');
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true)`);
    }
    console.log('suite 5 (artwork NULL-SHA/ownership/hold, lock-wait eligibility & fresh lease, workspace closure, both recovery orders): ok');

    // -------------------------------------------------------------------------
    // Suite 6: Post-Erasure Minimization & Late Writes, Rollback vs Submission
    //          Lock-Order Concurrency (Both Orders), Rollback Terminal Guard,
    //          and Bounded Retention Purge
    // -------------------------------------------------------------------------
    {
        // 6a. Erasure minimization + late finish('published'), late finish('failed'), and bounded retention purge
        const doomed1 = await seedUser(c, { paid: true });
        await connectUser(c, doomed1, '9301');
        const song1 = await seedSong(c, { userId: doomed1.userId, workspaceId: doomed1.workspaceId });
        const { rows: [{ res: q1 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9301','caller-secret-idem-1',$6,'private','Private Title 1','Secret Desc','tags',now(),'v1') AS res`,
            [doomed1.userId, doomed1.workspaceId, song1.songId, song1.versionId, sha256Hex(song1.audioR2Key), sha256Buf('de1')],
        );
        const { rows: [{ res: s1 }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomed1.userId, q1.publish_id],
        );
        assert.equal(s1.ok, true);

        await c.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [doomed1.userId]);

        const { rows: [erasedRow1] } = await c.query(
            `SELECT title, description, audio_r2_key, audio_sha256, idempotency_key, disclosure_version, soundcloud_permalink_url, state, erased_at
               FROM public.music_soundcloud_publishes WHERE id = $1`,
            [q1.publish_id],
        );
        assert.equal(erasedRow1.state, 'submitting');
        assert.equal(erasedRow1.title, 'Deleted track');
        assert.equal(erasedRow1.description, null);
        assert.equal(erasedRow1.audio_r2_key, 'erased');
        assert.equal(erasedRow1.audio_sha256, '0'.repeat(64));
        assert.equal(erasedRow1.idempotency_key, `erased:${q1.publish_id}`, 'caller idempotency key replaced with disjoint erased:<uuid> namespace');
        assert.equal(erasedRow1.disclosure_version, 'erased');
        assert.equal(erasedRow1.soundcloud_permalink_url, null);
        assert.ok(erasedRow1.erased_at !== null);

        // Late finish('published') after erasure -> purges resolved erased row, never restores permalink URL!
        const { rows: [{ res: latePubErased }] } = await c.query(
            `SELECT public.finish_soundcloud_publish_submission($1,$2,'published','sc-erased-1','https://soundcloud.com/alice/should-never-persist',null) AS res`,
            [q1.publish_id, s1.submission_attempt_id],
        );
        assert.equal(latePubErased.ok, true);
        assert.equal(latePubErased.purged_erased_row, true);
        const { rows: [afterLatePub] } = await c.query(`SELECT count(*)::int AS n FROM public.music_soundcloud_publishes WHERE id = $1`, [q1.publish_id]);
        assert.equal(afterLatePub.n, 0, 'resolved erased publish row purged immediately');

        // 6b. Erase -> late finish('failed') with free-form error -> purges resolved erased row
        const doomed2 = await seedUser(c, { paid: true });
        await connectUser(c, doomed2, '9302');
        const song2 = await seedSong(c, { userId: doomed2.userId, workspaceId: doomed2.workspaceId });
        const { rows: [{ res: q2 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9302','caller-secret-idem-2',$6,'private','Private Title 2','Secret','tags',now(),'v1') AS res`,
            [doomed2.userId, doomed2.workspaceId, song2.songId, song2.versionId, sha256Hex(song2.audioR2Key), sha256Buf('de2')],
        );
        const { rows: [{ res: s2 }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomed2.userId, q2.publish_id],
        );
        await c.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [doomed2.userId]);
        const { rows: [{ res: lateFailErased }] } = await c.query(
            `SELECT public.finish_soundcloud_publish_submission($1,$2,'failed',null,null,'free-form-pii-error') AS res`,
            [q2.publish_id, s2.submission_attempt_id],
        );
        assert.equal(lateFailErased.ok, true);
        assert.equal(lateFailErased.purged_erased_row, true);
        const { rows: [afterLateFail] } = await c.query(`SELECT count(*)::int AS n FROM public.music_soundcloud_publishes WHERE id = $1`, [q2.publish_id]);
        assert.equal(afterLateFail.n, 0);

        // 6c. Erase -> unknown_outcome -> stays opaque (no permalink/free-form error), then reconcile AFTER rollback purges!
        const doomed3 = await seedUser(c, { paid: true });
        await connectUser(c, doomed3, '9303');
        const song3 = await seedSong(c, { userId: doomed3.userId, workspaceId: doomed3.workspaceId });
        const { rows: [{ res: q3 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9303','caller-secret-idem-3',$6,'private','Private Title 3','Secret','tags',now(),'v1') AS res`,
            [doomed3.userId, doomed3.workspaceId, song3.songId, song3.versionId, sha256Hex(song3.audioR2Key), sha256Buf('de3')],
        );
        const { rows: [{ res: s3 }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomed3.userId, q3.publish_id],
        );
        await c.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [doomed3.userId]);
        await rejectEmptyEnum(c, 'finish_soundcloud_publish_submission($1,$2,$3,null,null,null)', [q3.publish_id, s3.submission_attempt_id]);
        const { rows: [{ res: lateUnkErased }] } = await c.query(
            `SELECT public.finish_soundcloud_publish_submission($1,$2,'unknown_outcome',null,'https://soundcloud.com/should-not-stick','caller-error-text') AS res`,
            [q3.publish_id, s3.submission_attempt_id],
        );
        assert.equal(lateUnkErased.ok, true);
        assert.equal(lateUnkErased.purged_erased_row, false);
        const { rows: [unkErasedRow] } = await c.query(
            `SELECT state, soundcloud_permalink_url, error_code FROM public.music_soundcloud_publishes WHERE id = $1`,
            [q3.publish_id],
        );
        assert.deepEqual(unkErasedRow, { state: 'unknown_outcome', soundcloud_permalink_url: null, error_code: 'erased_unresolved' });

        // 6d. Bounded retention purge test on a second unresolved erased fence
        const doomed4 = await seedUser(c, { paid: true });
        await connectUser(c, doomed4, '9304');
        const song4 = await seedSong(c, { userId: doomed4.userId, workspaceId: doomed4.workspaceId });
        const { rows: [{ res: q4 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9304','caller-secret-idem-4',$6,'private','Private Title 4','Secret','tags',now(),'v1') AS res`,
            [doomed4.userId, doomed4.workspaceId, song4.songId, song4.versionId, sha256Hex(song4.audioR2Key), sha256Buf('de4')],
        );
        const { rows: [{ res: s4 }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomed4.userId, q4.publish_id],
        );
        await c.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [doomed4.userId]);
        await c.query(`SELECT public.finish_soundcloud_publish_submission($1,$2,'unknown_outcome',null,null,'err')`, [q4.publish_id, s4.submission_attempt_id]);
        await c.query(`UPDATE public.music_soundcloud_publishes SET erased_at = clock_timestamp() - interval '31 days' WHERE id = $1`, [q4.publish_id]);
        const { rows: [{ purged }] } = await c.query(`SELECT public.purge_expired_erased_soundcloud_publishes(30, 50) AS purged`);
        assert.equal(purged, 1);

        // 6d2. Database Architect Pass 2 Finding 5b: disjoint erased:<uuid> namespace prevents caller idempotency-key collision
        const doomedClash = await seedUser(c, { paid: true });
        await connectUser(c, doomedClash, '9305');
        const songClashA = await seedSong(c, { userId: doomedClash.userId, workspaceId: doomedClash.workspaceId });
        const songClashB = await seedSong(c, { userId: doomedClash.userId, workspaceId: doomedClash.workspaceId });
        // Caller cannot submit a reserved 'erased:<uuid>' key
        const { rows: [{ res: reservedKeyRefused }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9305',$6,$7,'private','Reserved','d','t',now(),'v1') AS res`,
            [doomedClash.userId, doomedClash.workspaceId, songClashA.songId, songClashA.versionId, sha256Hex(songClashA.audioR2Key), `erased:${randomUUID()}`, sha256Buf('clash-r')],
        );
        assert.equal(reservedKeyRefused.ok, false);
        assert.equal(reservedKeyRefused.code, 'INVALID_ARGUMENT', 'caller cannot use reserved erased: namespace');
        // Two unresolved songs where song B intentionally uses 'erased-' + song A publish id
        const { rows: [{ res: qClashA }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9305','caller-clash-a1',$6,'private','Clash A','Secret A','tags',now(),'v1') AS res`,
            [doomedClash.userId, doomedClash.workspaceId, songClashA.songId, songClashA.versionId, sha256Hex(songClashA.audioR2Key), sha256Buf('clash-a')],
        );
        assert.equal(qClashA.ok, true);
        const { rows: [{ res: sClashA }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomedClash.userId, qClashA.publish_id],
        );
        assert.equal(sClashA.ok, true);
        const { rows: [{ res: qClashB }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9305',$6,$7,'private','Clash B','Secret B','tags',now(),'v1') AS res`,
            [doomedClash.userId, doomedClash.workspaceId, songClashB.songId, songClashB.versionId, sha256Hex(songClashB.audioR2Key), `erased-${qClashA.publish_id}`, sha256Buf('clash-b')],
        );
        assert.equal(qClashB.ok, true);
        const { rows: [{ res: sClashB }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomedClash.userId, qClashB.publish_id],
        );
        assert.equal(sClashB.ok, true);
        await c.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [doomedClash.userId]);
        const { rows: clashRows } = await c.query(
            `SELECT id, idempotency_key, title, audio_r2_key, erased_at FROM public.music_soundcloud_publishes WHERE user_id = $1 ORDER BY id`,
            [doomedClash.userId],
        );
        assert.equal(clashRows.length, 2, 'both unresolved rows scrubbed without unique key violation');
        for (const row of clashRows) {
            assert.equal(row.idempotency_key, `erased:${row.id}`);
            assert.equal(row.title, 'Deleted track');
            assert.equal(row.audio_r2_key, 'erased');
            assert.ok(row.erased_at !== null);
        }

        // 6d3. Database Architect Pass 2 Finding 5a: concurrent finish & reconcile vs erasure in BOTH orders
        const runConcurrentCompletionVsErasure = async (mode, order, subjectNum) => {
            const u = await seedUser(c, { paid: true });
            await connectUser(c, u, subjectNum);
            const sng = await seedSong(c, { userId: u.userId, workspaceId: u.workspaceId });
            const { rows: [{ res: q }] } = await c.query(
                `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,$6,$7,$8,'private','Race Title','Race Secret','tags',now(),'v1') AS res`,
                [u.userId, u.workspaceId, sng.songId, sng.versionId, sha256Hex(sng.audioR2Key), subjectNum, `race-idem-${subjectNum}`, sha256Buf(`race-${subjectNum}`)],
            );
            const { rows: [{ res: sub }] } = await c.query(
                `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
                [u.userId, q.publish_id],
            );
            if (mode === 'reconcile') {
                await c.query(
                    `SELECT public.finish_soundcloud_publish_submission($1,$2,'unknown_outcome',null,null,'ambiguous')`,
                    [q.publish_id, sub.submission_attempt_id],
                );
            }
            const c1 = await newClient();
            const c2 = await newClient();
            try {
                if (order === 'completion_first') {
                    // Completion locks publish row first, erasure starts & blocks on publish row lock, completion commits -> erasure deletes terminal row!
                    await c1.query('BEGIN');
                    await c1.query(`SELECT 1 FROM public.music_soundcloud_publishes WHERE id = $1 FOR UPDATE`, [q.publish_id]);
                    const erasePromise = c2.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [u.userId]);
                    await sleep(150);
                    if (mode === 'finish') {
                        await c1.query(
                            `SELECT public.finish_soundcloud_publish_submission($1,$2,'published',$3,$4,null)`,
                            [q.publish_id, sub.submission_attempt_id, `sc-race-${subjectNum}`, `https://soundcloud.com/race/${subjectNum}`],
                        );
                    } else {
                        await c1.query(
                            `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'published',$3,$4,null)`,
                            [u.userId, q.publish_id, `sc-race-${subjectNum}`, `https://soundcloud.com/race/${subjectNum}`],
                        );
                    }
                    await c1.query('COMMIT');
                    await erasePromise;
                } else {
                    // Erasure locks user + publish row first, completion starts & blocks on publish row lock, erasure commits -> completion sees erased_at IS NOT NULL and purges row!
                    await c1.query('BEGIN');
                    await c1.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [u.userId]);
                    const compPromise = mode === 'finish'
                        ? c2.query(
                            `SELECT public.finish_soundcloud_publish_submission($1,$2,'published',$3,$4,null) AS res`,
                            [q.publish_id, sub.submission_attempt_id, `sc-race-${subjectNum}`, `https://soundcloud.com/race/${subjectNum}`],
                        )
                        : c2.query(
                            `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'published',$3,$4,null) AS res`,
                            [u.userId, q.publish_id, `sc-race-${subjectNum}`, `https://soundcloud.com/race/${subjectNum}`],
                        );
                    await sleep(150);
                    await c1.query('COMMIT');
                    const { rows: [{ res: compRes }] } = await compPromise;
                    assert.equal(compRes.ok, true, `${mode}/${order}: completion after erasure succeeds cleanly`);
                    assert.equal(compRes.purged_erased_row, true, `${mode}/${order}: completion after erasure purges erased row`);
                }
                const { rows: survivors } = await c.query(
                    `SELECT id, state, title, soundcloud_permalink_url, erased_at FROM public.music_soundcloud_publishes WHERE user_id = $1`,
                    [u.userId],
                );
                assert.equal(survivors.length, 0, `${mode}/${order}: zero unsanitized or surviving publish rows`);
            } finally {
                await c1.end();
                await c2.end();
            }
        };
        await runConcurrentCompletionVsErasure('finish', 'completion_first', '9311');
        await runConcurrentCompletionVsErasure('finish', 'erasure_first', '9312');
        await runConcurrentCompletionVsErasure('reconcile', 'completion_first', '9313');
        await runConcurrentCompletionVsErasure('reconcile', 'erasure_first', '9314');

        // Prepare an unknown_outcome row before rollback to also test concurrent reconcile vs erasure AFTER rollback
        const postRbRaceUser = await seedUser(c, { paid: true });
        await connectUser(c, postRbRaceUser, '9315');
        const postRbSong = await seedSong(c, { userId: postRbRaceUser.userId, workspaceId: postRbRaceUser.workspaceId });
        const { rows: [{ res: qPostRbRace }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9315','race-idem-9315',$6,'private','Post-RB Race','Secret','tags',now(),'v1') AS res`,
            [postRbRaceUser.userId, postRbRaceUser.workspaceId, postRbSong.songId, postRbSong.versionId, sha256Hex(postRbSong.audioR2Key), sha256Buf('race-9315')],
        );
        const { rows: [{ res: sPostRbRace }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [postRbRaceUser.userId, qPostRbRace.publish_id],
        );
        await c.query(
            `SELECT public.finish_soundcloud_publish_submission($1,$2,'unknown_outcome',null,null,'ambiguous')`,
            [qPostRbRace.publish_id, sPostRbRace.submission_attempt_id],
        );

        // 6e. Unchanged-marker drift test: alter a function body keeping marker -> rollback MUST abort!
        await c.query('BEGIN');
        await c.query(`CREATE OR REPLACE FUNCTION private.normalize_soundcloud_subject(p_raw TEXT) RETURNS TEXT LANGUAGE plpgsql IMMUTABLE STRICT SECURITY DEFINER SET search_path = '' AS $$ BEGIN RETURN p_raw; END; $$;`);
        await assert.rejects(c.query(rollbackSql.replace(/^(BEGIN|COMMIT);$/gm, '')), /ROLLBACK_OWNERSHIP_MISMATCH/);
        await c.query('ROLLBACK');

        // 6f. Database Architect #2: Rollback vs Submission lock-order concurrency (BOTH orders, zero deadlocks!)
        const liveUser = await seedUser(c, { paid: true });
        await connectUser(c, liveUser, '9400');
        const liveSongA = await seedSong(c, { userId: liveUser.userId, workspaceId: liveUser.workspaceId });
        const liveSongB = await seedSong(c, { userId: liveUser.userId, workspaceId: liveUser.workspaceId });
        const { rows: [{ res: qOrderA }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9400','idem-order-a',$6,'private','Order A','d','t',now(),'v1') AS res`,
            [liveUser.userId, liveUser.workspaceId, liveSongA.songId, liveSongA.versionId, sha256Hex(liveSongA.audioR2Key), sha256Buf('oa')],
        );
        const { rows: [{ res: qOrderB }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9400','idem-order-b',$6,'private','Order B','d','t',now(),'v1') AS res`,
            [liveUser.userId, liveUser.workspaceId, liveSongB.songId, liveSongB.versionId, sha256Hex(liveSongB.audioR2Key), sha256Buf('ob')],
        );
        assert.equal(qOrderA.ok, true);
        assert.equal(qOrderB.ok, true);

        // Order A: Writer acquires runtime_state FOR KEY SHARE first (held via asset lock),
        // Rollback runs in Transaction (rolled back afterwards so we can also test Order B),
        // verifying ZERO deadlock!
        const cAssetLock = await newClient();
        const cWriter = await newClient();
        const cRollback = await newClient();
        try {
            await cAssetLock.query('BEGIN');
            await cAssetLock.query(`SELECT id FROM public.assets WHERE id = $1 FOR UPDATE`, [liveSongA.audioAssetId]);

            const writerP = cWriter.query(
                `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
                [liveUser.userId, qOrderA.publish_id],
            );
            await sleep(150);

            // Start rollback (without COMMIT, wrapped in a transaction we ROLLBACK so Order B can run the real rollback)
            const rbNoTx = rollbackSql.replace(/^(BEGIN|COMMIT);$/gm, '');
            await cRollback.query('BEGIN');
            const rbP = cRollback.query(rbNoTx).then(() => cRollback.query('ROLLBACK'));
            await sleep(150);

            await cAssetLock.query('COMMIT');
            const [writerOut] = await Promise.all([writerP, rbP]);
            assert.equal(writerOut.rows[0].res.ok, true, 'Order A: writer completed cleanly without deadlock');
        } finally {
            await cAssetLock.end();
            await cWriter.end();
            await cRollback.end();
        }

        // Order B: Real rollback acquires runtime_state FOR UPDATE first while writer tries begin_soundcloud_publish_submission;
        // ZERO deadlock, and writer sees rolled_back with ZERO post-stop marker!
        const { rows: [{ seq_before }] } = await c.query(`SELECT last_value AS seq_before FROM private.music_soundcloud_event_seq`);
        const cRbReal = await newClient();
        const cWriterB = await newClient();
        try {
            const rbNoTx = rollbackSql.replace(/^(BEGIN|COMMIT);$/gm, '');
            await cRbReal.query('BEGIN');
            await cRbReal.query(rbNoTx);

            const writerBP = cWriterB.query(
                `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
                [liveUser.userId, qOrderB.publish_id],
            );
            await sleep(150);
            await cRbReal.query('COMMIT');

            const { rows: [{ res: writerBRes }] } = await writerBP;
            assert.equal(writerBRes.ok, false, 'Order B: writer refused after rollback');
            assert.equal(writerBRes.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
            const { rows: [rowB] } = await c.query(
                `SELECT state, submission_marker_at, submission_attempt_id FROM public.music_soundcloud_publishes WHERE id = $1`,
                [qOrderB.publish_id],
            );
            assert.equal(rowB.state, 'cancelled');
            assert.equal(rowB.submission_marker_at, null, 'no post-stop marker');
            assert.equal(rowB.submission_attempt_id, null);
        } finally {
            await cRbReal.end();
            await cWriterB.end();
        }

        const { rows: [rt] } = await c.query(`SELECT phase, starts_enabled, sends_enabled FROM private.music_soundcloud_runtime_state WHERE id = true`);
        assert.deepEqual(rt, { phase: 'rolled_back', starts_enabled: false, sends_enabled: false });

        const { rows: [{ seq_after }] } = await c.query(`SELECT last_value AS seq_after FROM private.music_soundcloud_event_seq`);
        assert.equal(seq_after, seq_before, 'sequence never reset on rollback');

        // Double rollback refused
        await assert.rejects(c.query(rollbackSql), /ROLLBACK_ALREADY_ROLLED_BACK/);
        await c.query('ROLLBACK');

        // Database Architect #1 & Security Architect #2: rollback -> false -> true MUST preserve rolled_back!
        const { rows: [{ res: setFalseAfterRb }] } = await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(false) AS res`);
        assert.equal(setFalseAfterRb.ok, false);
        assert.equal(setFalseAfterRb.code, 'SOUNDCLOUD_ROLLED_BACK');
        const { rows: [{ res: setTrueAfterRb }] } = await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true) AS res`);
        assert.equal(setTrueAfterRb.ok, false);
        assert.equal(setTrueAfterRb.code, 'SOUNDCLOUD_ROLLED_BACK');
        const { rows: [rtStill] } = await c.query(`SELECT phase, starts_enabled, sends_enabled FROM private.music_soundcloud_runtime_state WHERE id = true`);
        assert.deepEqual(rtStill, { phase: 'rolled_back', starts_enabled: false, sends_enabled: false });

        // Live user cannot claim refresh or active access-token handoff after rollback (both runtime guard & service_role revoke)
        const { rows: [{ res: claimAfterRb }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [liveUser.userId]);
        assert.equal(claimAfterRb.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
        const { rows: [{ res: handoffAfterRb }] } = await c.query(`SELECT public.get_soundcloud_access_token_handoff($1, 'eligibility_check', null, null) AS res`, [liveUser.userId]);
        assert.equal(handoffAfterRb.code, 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
        const { rows: [svcRevoked] } = await c.query(
            `SELECT has_function_privilege('service_role', 'public.claim_soundcloud_refresh_attempt(uuid,integer)', 'EXECUTE') AS claim_exec,
                    has_function_privilege('service_role', 'public.get_soundcloud_access_token_handoff(uuid,text,uuid,uuid)', 'EXECUTE') AS handoff_exec,
                    has_function_privilege('service_role', 'public.disconnect_soundcloud_connection(uuid,boolean,integer)', 'EXECUTE') AS disc_exec,
                    has_function_privilege('service_role', 'public.reconcile_soundcloud_publish_outcome(uuid,uuid,text,text,text,text)', 'EXECUTE') AS rec_exec,
                    has_function_privilege('service_role', 'public.purge_expired_erased_soundcloud_publishes(integer,integer)', 'EXECUTE') AS purge_exec`,
        );
        assert.deepEqual(svcRevoked, { claim_exec: false, handoff_exec: false, disc_exec: true, rec_exec: true, purge_exec: true });

        await assertCleanupNoop(c, doomed3.userId, sha256Buf('after-rollback'), '9895');
        // Erase -> rollback -> reconcile still works and purges resolved erased row without restoring permalink!
        await rejectEmptyEnum(c, 'reconcile_soundcloud_publish_outcome($1,$2,$3,null,null,null)', [doomed3.userId, q3.publish_id]);
        const { rows: [{ res: recErasedAfterRb }] } = await c.query(
            `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'published','sc-erased-rb','https://soundcloud.com/alice/should-never-persist-rb',null) AS res`,
            [doomed3.userId, q3.publish_id],
        );
        assert.equal(recErasedAfterRb.ok, true);
        assert.equal(recErasedAfterRb.purged_erased_row, true);
        const { rows: [afterRecErased] } = await c.query(`SELECT count(*)::int AS n FROM public.music_soundcloud_publishes WHERE id = $1`, [q3.publish_id]);
        assert.equal(afterRecErased.n, 0, 'erased row reconciled after rollback is purged with zero personal data');

        // Post-rollback concurrent reconcile (locks first) vs erasure -> zero unsanitized survivors!
        const cRbRec1 = await newClient();
        const cRbRec2 = await newClient();
        try {
            await cRbRec1.query('BEGIN');
            await cRbRec1.query(`SELECT 1 FROM public.music_soundcloud_publishes WHERE id = $1 FOR UPDATE`, [qPostRbRace.publish_id]);
            const eraseAfterRbPromise = cRbRec2.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [postRbRaceUser.userId]);
            await sleep(150);
            await cRbRec1.query(
                `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'published','sc-race-9315','https://soundcloud.com/race/9315',null)`,
                [postRbRaceUser.userId, qPostRbRace.publish_id],
            );
            await cRbRec1.query('COMMIT');
            await eraseAfterRbPromise;
            const { rows: [afterRbRace] } = await c.query(`SELECT count(*)::int AS n FROM public.music_soundcloud_publishes WHERE user_id = $1`, [postRbRaceUser.userId]);
            assert.equal(afterRbRace.n, 0, 'post-rollback concurrent reconcile vs erasure leaves zero survivors');
        } finally {
            await cRbRec1.end();
            await cRbRec2.end();
        }
    }
    console.log('suite 6 (erasure minimization & late-write purge, rollback/submission both lock orders, rollback terminal guard, post-rollback reconcile): ok');
    console.log('ALL SOUNDCLOUD PUBLISHING DB SUITES PASSED');
} finally {
    await c.end();
}
