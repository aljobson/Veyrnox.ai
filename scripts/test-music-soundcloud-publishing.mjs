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

async function newClient() {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    return client;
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
        [userId, quote.id, spec.id, modelId, `req_${randomUUID().replace(/-/g, '').slice(0, 24)}`],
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
         VALUES ($1, $2, 'SoundCloud Track', 'active')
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
    return { songId: song.id, versionId: ver.id, assetId: asset.id, r2Key: asset.r2_key };
}

async function connectUser(c, user, rawSubject, { purpose = 'connect', sessionGen = 'sess-1', redirectUri = 'https://veyrnox.ai/music/soundcloud/callback' } = {}) {
    const stateDigest = sha256Buf(`state-${randomUUID()}`);
    const pkceEnc = randomBytes(48);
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
        `SELECT public.commit_soundcloud_callback($1,$2,$3,'web',$4,$5,$6,$7,$8,$9,$10,$11,1::smallint,now() + interval '1 hour',true,60) AS res`,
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
            randomBytes(64),
            randomBytes(64),
        ],
    );
    assert.equal(committed.ok, true, `commit failed: ${JSON.stringify(committed)}`);
    return { stateDigest, committed };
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
    console.log('suite 1 (RLS, ACLs, normalization, default-off): ok');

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

        // Frozen user denied OAuth start, but disconnect still succeeds!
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
    // Suite 3: OAuth PKCE, Isolated Cleanup, Shared Subject, Concurrency Barrier
    // -------------------------------------------------------------------------
    {
        const alice = await seedUser(c, { paid: true });
        const bob = await seedUser(c, { paid: true });
        const song = await seedSong(c, { userId: alice.userId, workspaceId: alice.workspaceId });

        // First link to subject 9001
        const { stateDigest: d1, committed: c1 } = await connectUser(c, alice, '9001');
        assert.equal(c1.connection_generation, 1);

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
        const { rows: [{ res: noReplaceRes }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'s1','web','connect',$3,'9002','a2',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [alice.userId, alice.workspaceId, dBad, randomBytes(32), randomBytes(32)],
        );
        assert.equal(noReplaceRes.code, 'REPLACEMENT_CONFIRMATION_REQUIRED');

        // Security Pass 3 Finding 1: Two replacements from gen 1; winner commits (gen 2) and queues a song;
        // delayed loser fails commit and runs cleanup_failed_soundcloud_callback -> winner, tokens, and queued song survive!
        const dWin = sha256Buf(`win-replace-${randomUUID()}`);
        const dLose = sha256Buf(`lose-replace-${randomUUID()}`);
        await c.query(`SELECT public.create_soundcloud_oauth_attempt($1,$2,'s1','web','replace','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600)`, [alice.userId, alice.workspaceId, dWin, randomBytes(32)]);
        await c.query(`SELECT public.create_soundcloud_oauth_attempt($1,$2,'s1','web','replace','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600)`, [alice.userId, alice.workspaceId, dLose, randomBytes(32)]);
        await c.query(`SELECT public.consume_soundcloud_oauth_attempt($1,$2,'s1','web','https://veyrnox.ai/music/soundcloud/callback',$3)`, [alice.userId, alice.workspaceId, dWin]);
        await c.query(`SELECT public.consume_soundcloud_oauth_attempt($1,$2,'s1','web','https://veyrnox.ai/music/soundcloud/callback',$3)`, [alice.userId, alice.workspaceId, dLose]);

        // Winner commits to 9002
        const { rows: [{ res: winCommit }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'s1','web','replace',$3,'9002','alice_new',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [alice.userId, alice.workspaceId, dWin, randomBytes(32), randomBytes(32)],
        );
        assert.equal(winCommit.ok, true);
        assert.equal(winCommit.connection_generation, 2);

        // Winner queues a song
        const { rows: [{ res: queued }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9002',$6,$7,'private','My Track','desc','synth',now(),'v1') AS res`,
            [alice.userId, alice.workspaceId, song.songId, song.versionId, sha256Hex('audio'), 'idem-win-0001', sha256Buf('digest-win')],
        );
        assert.equal(queued.ok, true);

        // Delayed loser tries commit -> fails; runs isolated cleanup -> 0 rows changed, zero remote revoke, winner + job survive!
        const { rows: [{ res: loseCommit }] } = await c.query(
            `SELECT public.commit_soundcloud_callback($1,$2,'s1','web','replace',$3,'9002','alice_stale',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
            [alice.userId, alice.workspaceId, dLose, randomBytes(32), randomBytes(32)],
        );
        assert.equal(loseCommit.ok, false);
        const { rows: [{ res: loseClean }] } = await c.query(
            `SELECT public.cleanup_failed_soundcloud_callback($1,$2,'9002',true,60) AS res`,
            [alice.userId, dLose],
        );
        assert.equal(loseClean.should_revoke_remote, false);
        const { rows: [{ st: aliceSt }] } = await c.query(`SELECT public.get_soundcloud_connection_status($1) AS st`, [alice.userId]);
        assert.equal(aliceSt.connected, true);
        assert.equal(aliceSt.connection_generation, 2);
        const { rows: [{ ps: alicePs }] } = await c.query(`SELECT public.get_soundcloud_publish_status($1,$2) AS ps`, [alice.userId, song.songId]);
        assert.equal(alicePs[0].state, 'queued');

        // Two users sharing subject 9002: Bob connects 9002, Alice disconnects -> skipped_other_live_link
        await connectUser(c, bob, '9002');
        const { rows: [{ res: aliceDisc }] } = await c.query(`SELECT public.disconnect_soundcloud_connection($1, true, 60) AS res`, [alice.userId]);
        assert.equal(aliceDisc.ok, true);
        assert.equal(aliceDisc.should_revoke_remote, false);
        assert.equal(aliceDisc.revocation_state, 'skipped_other_live_link');

        // Security Pass 4 Ordering Barrier: Bob disconnects (pending_remote on 9002),
        // concurrent start happens BEFORE resolution commits -> callback MUST be rejected after resolution!
        const { rows: [{ res: bobDisc }] } = await c.query(`SELECT public.disconnect_soundcloud_connection($1, true, 60) AS res`, [bob.userId]);
        assert.equal(bobDisc.should_revoke_remote, true);
        const revId = bobDisc.revocation_id;

        const cRes = await newClient();
        const cStart = await newClient();
        try {
            // Start an attempt BEFORE resolution completes
            const dPre = sha256Buf(`pre-resolve-attempt-${randomUUID()}`);
            const { rows: [{ res: preStart }] } = await cStart.query(
                `SELECT public.create_soundcloud_oauth_attempt($1,$2,'s2','web','connect','https://veyrnox.ai/music/soundcloud/callback',$3,$4,600) AS res`,
                [bob.userId, bob.workspaceId, dPre, randomBytes(32)],
            );
            assert.equal(preStart.ok, true);
            await cStart.query(
                `SELECT public.consume_soundcloud_oauth_attempt($1,$2,'s2','web','https://veyrnox.ai/music/soundcloud/callback',$3)`,
                [bob.userId, bob.workspaceId, dPre],
            );

            // Resolve revocation now -> resolved_seq > preStart.started_seq
            const { rows: [{ res: resolved }] } = await cRes.query(
                `SELECT public.resolve_soundcloud_subject_revocation($1, 'completed') AS res`,
                [revId],
            );
            assert.equal(resolved.ok, true);
            assert.ok(Number(resolved.resolved_seq) > Number(preStart.started_seq));

            // Pre-resolution attempt MUST be rejected at commit
            const { rows: [{ res: staleCommit }] } = await cStart.query(
                `SELECT public.commit_soundcloud_callback($1,$2,'s2','web','connect',$3,'9002','bob_stale',null,null,$4,$5,1::smallint,now()+interval '1h',false,60) AS res`,
                [bob.userId, bob.workspaceId, dPre, randomBytes(32), randomBytes(32)],
            );
            assert.equal(staleCommit.code, 'OAUTH_ATTEMPT_PRECEDES_REVOCATION');

            // Fresh attempt started AFTER resolution succeeds!
            const { committed: freshCommit } = await connectUser(cStart, bob, '9002', { sessionGen: 's3' });
            assert.equal(freshCommit.ok, true);
        } finally {
            await cRes.end();
            await cStart.end();
        }
    }
    console.log('suite 3 (OAuth PKCE, isolated cleanup, shared subject, ordering barrier): ok');

    // -------------------------------------------------------------------------
    // Suite 4: Single-Flight Refresh & Conditional Failure/401 Wipes
    // -------------------------------------------------------------------------
    {
        const user = await seedUser(c, { paid: true });
        await connectUser(c, user, '9100');

        const { rows: [{ res: r1 }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(r1.ok, true);
        assert.equal(r1.expected_token_revision, 1);

        // Second concurrent claim refused
        const { rows: [{ res: r2 }] } = await c.query(`SELECT public.claim_soundcloud_refresh_attempt($1, 60) AS res`, [user.userId]);
        assert.equal(r2.code, 'REFRESH_IN_FLIGHT');

        // Commit rotation 1 -> 2
        const { rows: [{ res: rot }] } = await c.query(
            `SELECT public.commit_soundcloud_refresh_attempt($1,$2,'9100',1,1,$3,$4,1::smallint,now()+interval '1h') AS res`,
            [user.userId, r1.attempt_id, randomBytes(64), randomBytes(64)],
        );
        assert.equal(rot.ok, true);
        assert.equal(rot.token_revision, 2);

        // Stale 401 for revision 1 must NOT wipe revision 2
        const { rows: [{ res: stale401 }] } = await c.query(
            `SELECT public.mark_soundcloud_reconnect_required_on_401($1,'9100',1,1) AS res`,
            [user.userId],
        );
        assert.equal(stale401.wiped, false);

        // Matching 401 for revision 2 wipes tokens and marks reconnect_required
        const { rows: [{ res: live401 }] } = await c.query(
            `SELECT public.mark_soundcloud_reconnect_required_on_401($1,'9100',1,2) AS res`,
            [user.userId],
        );
        assert.equal(live401.wiped, true);
        const { rows: [{ st }] } = await c.query(`SELECT public.get_soundcloud_connection_status($1) AS st`, [user.userId]);
        assert.equal(st.status, 'reconnect_required');
        assert.equal(st.connected, false);
    }
    console.log('suite 4 (single-flight refresh & conditional 401 wipes): ok');

    // -------------------------------------------------------------------------
    // Suite 5: Publish Acceptance, Digest Replay, Atomic Marker, Kill Switch,
    //          Artwork Drift, Abandoned Lease -> unknown_outcome & Reconciliation
    // -------------------------------------------------------------------------
    {
        const user = await seedUser(c, { paid: true });
        await connectUser(c, user, '9200');
        const song = await seedSong(c, { userId: user.userId, workspaceId: user.workspaceId });
        const artVerId = randomUUID();
        const artKey = `music/${user.userId}/cover.png`;
        const artSha = sha256Hex('cover-v1');
        const digest = sha256Buf('canonical-payload-1');

        const { rows: [{ res: p1 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0001',$9,'private','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, sha256Hex('a1'), artKey, artVerId, artSha, digest],
        );
        assert.equal(p1.ok, true);
        assert.equal(p1.replayed, false);

        // Identical key + digest replays cleanly
        const { rows: [{ res: pReplay }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0001',$9,'private','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, sha256Hex('a1'), artKey, artVerId, artSha, digest],
        );
        assert.equal(pReplay.ok, true);
        assert.equal(pReplay.replayed, true);
        assert.equal(pReplay.publish_id, p1.publish_id);

        // Same key + changed digest conflicts
        const { rows: [{ res: pMismatch }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0001',$9,'public','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, sha256Hex('a1'), artKey, artVerId, artSha, sha256Buf('changed')],
        );
        assert.equal(pMismatch.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

        // Different key while unresolved conflicts
        const { rows: [{ res: pInFlight }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0002',$9,'private','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, sha256Hex('a1'), artKey, artVerId, artSha, sha256Buf('other')],
        );
        assert.equal(pInFlight.code, 'SOUNDCLOUD_PUBLISH_UNRESOLVED_IN_FLIGHT');

        // Artwork mismatch at begin_soundcloud_publish_submission cancels with zero send authority!
        const { rows: [{ res: artDrift }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`,
            [user.userId, p1.publish_id, artKey, artVerId, sha256Hex('cover-v2-changed')],
        );
        assert.equal(artDrift.code, 'ARTWORK_CHANGED');

        // Queue a fresh publish and test concurrent begin_soundcloud_publish_submission
        const { rows: [{ res: p2 }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,$6,$7,$8,'9200','idem-pub-0003',$9,'private','Track 1','d','t',now(),'v1') AS res`,
            [user.userId, user.workspaceId, song.songId, song.versionId, sha256Hex('a1'), artKey, artVerId, artSha, sha256Buf('d3')],
        );
        assert.equal(p2.ok, true);

        const cA = await newClient();
        const cB = await newClient();
        let winnerAttemptId;
        try {
            const [resA, resB] = await Promise.all([
                cA.query(`SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`, [user.userId, p2.publish_id, artKey, artVerId, artSha]),
                cB.query(`SELECT public.begin_soundcloud_publish_submission($1,$2,$3,$4,$5,300) AS res`, [user.userId, p2.publish_id, artKey, artVerId, artSha]),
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

        // Expire submitting lease -> recover_abandoned_soundcloud_publishes moves to unknown_outcome (never requeues)
        await c.query(
            `UPDATE public.music_soundcloud_publishes SET submitting_lease_expires_at = now() - interval '1 second', submission_marker_at = now() - interval '10 seconds' WHERE id = $1`,
            [p2.publish_id],
        );
        const { rows: [{ recovered }] } = await c.query(`SELECT public.recover_abandoned_soundcloud_publishes(50) AS recovered`);
        assert.equal(recovered, 1);

        // Late finish after unknown_outcome rejected
        const { rows: [{ res: lateFinish }] } = await c.query(
            `SELECT public.finish_soundcloud_publish_submission($1,$2,'published','sc-track-1','https://soundcloud.com/t1',null) AS res`,
            [p2.publish_id, winnerAttemptId],
        );
        assert.equal(lateFinish.code, 'STALE_SUBMISSION_ATTEMPT');

        // Status read does NOT clear unknown_outcome
        const { rows: [{ ps }] } = await c.query(`SELECT public.get_soundcloud_publish_status($1,$2) AS ps`, [user.userId, song.songId]);
        assert.equal(ps.find((x) => x.publish_id === p2.publish_id).state, 'unknown_outcome');

        // Kill switch disables new starts/sends, while reconciliation still works!
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(false)`);
        const { rows: [{ res: reconciled }] } = await c.query(
            `SELECT public.reconcile_soundcloud_publish_outcome($1,$2,'published','sc-track-99','https://soundcloud.com/t99',null) AS res`,
            [user.userId, p2.publish_id],
        );
        assert.equal(reconciled.ok, true);
        assert.equal(reconciled.state, 'published');
        await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true)`);
    }
    console.log('suite 5 (publish acceptance, replay, atomic marker, artwork drift, abandoned recovery, reconciliation): ok');

    // -------------------------------------------------------------------------
    // Suite 6: Soft-Deletion Erasure + Provenance-Guarded Rollback
    // -------------------------------------------------------------------------
    {
        const doomed = await seedUser(c, { paid: true });
        await connectUser(c, doomed, '9300');
        const song = await seedSong(c, { userId: doomed.userId, workspaceId: doomed.workspaceId });
        const { rows: [{ res: pQueued }] } = await c.query(
            `SELECT public.accept_soundcloud_publish($1,$2,$3,$4,$5,null,null,null,'9300','idem-erase-001',$6,'private','Private Title','Secret Desc','tags',now(),'v1') AS res`,
            [doomed.userId, doomed.workspaceId, song.songId, song.versionId, sha256Hex('a2'), sha256Buf('de1')],
        );
        const { rows: [{ res: pSub }] } = await c.query(
            `SELECT public.begin_soundcloud_publish_submission($1,$2,null,null,null,300) AS res`,
            [doomed.userId, pQueued.publish_id],
        );
        assert.equal(pSub.ok, true);

        // Soft-delete user -> trigger fires
        await c.query(`UPDATE public.users SET deleted_at = now() WHERE id = $1`, [doomed.userId]);

        const { rows: [connCnt] } = await c.query(`SELECT count(*)::int AS n FROM private.music_soundcloud_connections WHERE user_id = $1`, [doomed.userId]);
        assert.equal(connCnt.n, 0, 'connection row erased');
        const { rows: [pubRow] } = await c.query(`SELECT title, description, audio_r2_key, state, erased_at FROM public.music_soundcloud_publishes WHERE id = $1`, [pQueued.publish_id]);
        assert.equal(pubRow.state, 'submitting', 'opaque in-flight fence retained');
        assert.equal(pubRow.title, 'Deleted track');
        assert.equal(pubRow.description, null);
        assert.equal(pubRow.audio_r2_key, 'erased');
        assert.ok(pubRow.erased_at !== null);

        // Unchanged-marker drift test: alter a function body keeping marker -> rollback MUST abort!
        await c.query('BEGIN');
        await c.query(`CREATE OR REPLACE FUNCTION private.normalize_soundcloud_subject(p_raw TEXT) RETURNS TEXT LANGUAGE plpgsql IMMUTABLE STRICT SECURITY DEFINER SET search_path = '' AS $$ BEGIN RETURN p_raw; END; $$;`);
        await assert.rejects(c.query(rollbackSql.replace(/^(BEGIN|COMMIT);$/gm, '')), /ROLLBACK_OWNERSHIP_MISMATCH/);
        await c.query('ROLLBACK');

        // Clean rollback: record sequence value before rollback, run rollback, verify state & preserved paths
        const { rows: [{ seq_before }] } = await c.query(`SELECT last_value AS seq_before FROM private.music_soundcloud_event_seq`);
        await c.query(rollbackSql);

        const { rows: [rt] } = await c.query(`SELECT phase, starts_enabled, sends_enabled FROM private.music_soundcloud_runtime_state WHERE id = true`);
        assert.deepEqual(rt, { phase: 'rolled_back', starts_enabled: false, sends_enabled: false });

        const { rows: [{ seq_after }] } = await c.query(`SELECT last_value AS seq_after FROM private.music_soundcloud_event_seq`);
        assert.equal(seq_after, seq_before, 'sequence never reset on rollback');

        // Double rollback refused
        await assert.rejects(c.query(rollbackSql), /ROLLBACK_ALREADY_ROLLED_BACK/);
        await c.query('ROLLBACK');

        // Re-enabling runtime after rollback refused
        const { rows: [{ res: reEnable }] } = await c.query(`SELECT public.set_music_soundcloud_runtime_enabled(true) AS res`);
        assert.equal(reEnable.code, 'SOUNDCLOUD_ROLLED_BACK');
    }
    console.log('suite 6 (soft-deletion erasure, drift-refused rollback, clean rollback & double-rollback refusal): ok');
    console.log('ALL SOUNDCLOUD PUBLISHING DB SUITES PASSED');
} finally {
    await c.end();
}
