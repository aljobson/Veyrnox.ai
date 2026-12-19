-- Rollback for 0712_music_soundcloud_publishing.sql (SOUNDCLOUD-PUBLISH-01 v4).
--
-- Non-destructive provenance-guarded rollback:
--   1. Verifies exact ownership marker, function definitions (prosrc SHA-256 + attributes +
--      empty search_path) on all 26 functions, trigger binding, forced RLS, and zero direct
--      table/sequence grants.
--   2. Acquires FOR UPDATE on private.music_soundcloud_runtime_state FIRST (matching the
--      canonical lock order of all runtime-gated writers so rollback and submission never
--      deadlock) and transitions phase -> 'rolled_back' with starts_enabled = false,
--      sends_enabled = false. Refuses double-rollback.
--   3. Drains unsent pending OAuth attempts (wiping PKCE ciphertext) and unsent queued publishes
--      in deterministic primary-key order without dropping live/unresolved state or resetting sequence.
--   4. Revokes EXECUTE on start/commit/refresh-claim/active-handoff/accept/begin-submission RPCs
--      from service_role.
--   5. Preserves disconnect/wipe (including pending_remote revocation handoff), failed-callback
--      cleanup, account erasure, revocation resolution/recovery, refresh failure/401/recovery,
--      publish finish/recovery/reconciliation, erased-row retention purge, status projections,
--      private.music_soundcloud_event_seq (never reset), and all unresolved/live records.

BEGIN;

DO $$
DECLARE
    v_marker CONSTANT TEXT := 'veyrnox:migration:0712_music_soundcloud_publishing';
    v_fn RECORD;
    v_actual RECORD;
    v_trg RECORD;
    v_tbl RECORD;
    v_state private.music_soundcloud_runtime_state%ROWTYPE;
    v_now TIMESTAMPTZ;
    v_role TEXT;
BEGIN
    -- 1. Verify exact provenance, attributes, search_path, and prosrc SHA-256 on all 26 functions.
    FOR v_fn IN
        SELECT * FROM (VALUES
            ('public.accept_soundcloud_publish(uuid,uuid,uuid,uuid,text,uuid,uuid,text,text,text,bytea,text,text,text,text,timestamp with time zone,text)', 'plpgsql', 'jsonb', true, 'v', false, '50182f27cd61028cd4da70162162d3cddd611b1335fb312e425fa1a7a3b6f35c'),
            ('public.begin_soundcloud_publish_submission(uuid,uuid,uuid,uuid,text,integer)', 'plpgsql', 'jsonb', true, 'v', false, 'b9f164e71c779ce689a6250785d5fa8873dabf43a94fba4a87508fabff8c3ba0'),
            ('public.claim_soundcloud_refresh_attempt(uuid,integer)', 'plpgsql', 'jsonb', true, 'v', false, 'a847e2249c0efa866bdc985d4f459b9e6018f821d575a7cbd4392210c0b6e05d'),
            ('public.cleanup_failed_soundcloud_callback(uuid,bytea,text,boolean,integer)', 'plpgsql', 'jsonb', true, 'v', false, '2b5fb4adbdea6ca2e0a1ba490ec0ab62968a34350b6dedefa31e723d2b5d31b1'),
            ('public.commit_soundcloud_callback(uuid,uuid,text,text,text,bytea,text,text,text,text,bytea,bytea,smallint,timestamp with time zone,boolean,integer)', 'plpgsql', 'jsonb', true, 'v', false, '36e36658ed8c404badc7316122673d672b0ce259be46715f290d880fe548a098'),
            ('public.commit_soundcloud_refresh_attempt(uuid,uuid,text,bigint,bigint,bytea,bytea,smallint,timestamp with time zone)', 'plpgsql', 'jsonb', true, 'v', false, '140b6af385098319e8cc52b4ea887a914cdff5ed35369289cebd1c0e01bececa'),
            ('public.consume_soundcloud_oauth_attempt(uuid,uuid,text,text,text,bytea)', 'plpgsql', 'jsonb', true, 'v', false, '43fa66bffeb4d6b0e405744a3f9c8a5b2e295fce4301aa16732c3afaff220b48'),
            ('public.create_soundcloud_oauth_attempt(uuid,uuid,text,text,text,text,bytea,bytea,integer)', 'plpgsql', 'jsonb', true, 'v', false, 'a956b0a093d050962889d20065e92bd64a2ddd9f33220e1a3bc3b7f3042899e0'),
            ('public.disconnect_soundcloud_connection(uuid,boolean,integer)', 'plpgsql', 'jsonb', true, 'v', false, '4cdaf2d6fdd119ccef9250cfd83c2f4f25bed83c20fe7b68b080a39407a885c1'),
            ('public.fail_soundcloud_refresh_attempt(uuid,uuid,text,bigint,bigint)', 'plpgsql', 'jsonb', true, 'v', false, '5fcabedc004979a663d4dcf70cb5702a9ac686f490e6bf1cd1e0526ece700000'),
            ('public.finish_soundcloud_publish_submission(uuid,uuid,text,text,text,text)', 'plpgsql', 'jsonb', true, 'v', false, '13b561265fe2bb85dfd73385b92b06b2f1d87949f90f47c888e87c14d4a07674'),
            ('public.get_soundcloud_access_token_handoff(uuid,text,uuid,uuid)', 'plpgsql', 'jsonb', true, 'v', false, '11eb4151d293392443550af21927f21230b620633e2a802fcf9b3b524288954e'),
            ('public.get_soundcloud_connection_status(uuid)', 'sql', 'jsonb', true, 's', false, '28ebaf2cd12eacd89062341a7a447450e0ed0a8821eb977ceae1ab47f0a83767'),
            ('public.get_soundcloud_publish_status(uuid,uuid)', 'sql', 'jsonb', true, 's', false, 'ae73007abf6d43acc9595407c2590b057eddaaf3de11ec04654ecd5a2f3a5ce0'),
            ('public.mark_soundcloud_reconnect_required_on_401(uuid,text,bigint,bigint)', 'plpgsql', 'jsonb', true, 'v', false, '2dcd6be85f3a091793603b4a9776319eb09bc8cac866d44e721a50ca024a9118'),
            ('private.music_soundcloud_forget_erased()', 'plpgsql', 'trigger', true, 'v', false, 'bf81c434f7f1fc02efe55237b6e5fecc4788bedf2db8fafdf2bbad031df5a32f'),
            ('private.music_soundcloud_paid_subscription_active(uuid)', 'sql', 'boolean', true, 'v', false, '64f2d2a4e88a955e8bfea93ddcd9f6a8c067d785890a928f321f35289c829176'),
            ('private.music_soundcloud_resolve_expired_revocations_locked(text)', 'plpgsql', 'integer', true, 'v', false, 'e2c6252cc7432b5ece57d3420eb7f9dc10f6345bf4b707d0a584d18b1e54f16e'),
            ('private.normalize_soundcloud_subject(text)', 'plpgsql', 'text', true, 'i', true, '5a47b9fd94c8f2f9477a09cd2bd1139be17d7d88bc49c13745e563f1c32d6e02'),
            ('public.purge_expired_erased_soundcloud_publishes(integer,integer)', 'plpgsql', 'integer', true, 'v', false, '1a60f3122006094dfa683b05bbe18f0db2d895a143bd9fdbc79d396adf67124c'),
            ('public.reconcile_soundcloud_publish_outcome(uuid,uuid,text,text,text,text)', 'plpgsql', 'jsonb', true, 'v', false, 'f7e72d4323e0879ee011367ee6b30bdd9682d23eb35102e93c9a38af89b5720f'),
            ('public.recover_abandoned_soundcloud_publishes(integer)', 'plpgsql', 'integer', true, 'v', false, '3c4442f48d5f629e9dc1192a3ab2360c4616121594ee4283cc1567664822d42b'),
            ('public.recover_expired_soundcloud_refresh_attempts(integer)', 'plpgsql', 'integer', true, 'v', false, '2fdbdabda25614c94fcf58fb28b8136cda975f03b726e1b875409e7052807400'),
            ('public.recover_expired_soundcloud_revocations(integer)', 'plpgsql', 'integer', true, 'v', false, '1d25abcb984f51a421802a845d703ca21db9f3197c07fbe588a170d58c858075'),
            ('public.resolve_soundcloud_subject_revocation(uuid,text)', 'plpgsql', 'jsonb', true, 'v', false, 'ae36e65a6c685cc76b192b03ae9a481ca8c088006329c0983f8bd7ca5bf8e2a0'),
            ('public.set_music_soundcloud_runtime_enabled(boolean)', 'plpgsql', 'jsonb', true, 'v', false, 'de3a4da25ec95a10e10ac8b8035f50f45e171c908cd1d009f15f5f80078fb9d2')
        ) AS t(sig, lanname, rettype, secdef, provolatile, proisstrict, expected_sha256)
    LOOP
        SELECT l.lanname,
               pg_catalog.format_type(p.prorettype, NULL) AS rettype,
               p.prosecdef,
               p.provolatile::text AS provolatile,
               p.proisstrict,
               p.proconfig,
               pg_catalog.obj_description(p.oid, 'pg_proc') AS marker,
               pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc, 'UTF8')), 'hex') AS actual_sha256
          INTO v_actual
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_fn.sig::regprocedure;

        IF NOT FOUND
           OR v_actual.marker IS DISTINCT FROM v_marker
           OR v_actual.lanname <> v_fn.lanname
           OR v_actual.rettype <> v_fn.rettype
           OR v_actual.prosecdef <> v_fn.secdef
           OR v_actual.provolatile <> v_fn.provolatile
           OR v_actual.proisstrict <> v_fn.proisstrict
           OR v_actual.proconfig IS DISTINCT FROM ARRAY['search_path=""']
           OR v_actual.actual_sha256 <> v_fn.expected_sha256 THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % drifted from 0712 provenance', v_fn.sig;
        END IF;
    END LOOP;

    -- 2. Verify exact erasure trigger binding on public.users.
    SELECT t.tgfoid,
           t.tgtype,
           t.tgenabled::text AS tgenabled,
           t.tgqual IS NOT NULL AS has_qual,
           pg_catalog.obj_description(t.oid, 'pg_trigger') AS marker
      INTO v_trg
      FROM pg_catalog.pg_trigger t
     WHERE t.tgrelid = 'public.users'::regclass
       AND t.tgname = 'users_music_soundcloud_forget_erased'
       AND NOT t.tgisinternal;

    IF NOT FOUND
       OR v_trg.marker IS DISTINCT FROM v_marker
       OR v_trg.tgfoid <> 'private.music_soundcloud_forget_erased()'::regprocedure
       OR v_trg.tgtype <> 17
       OR v_trg.tgenabled <> 'O'
       OR NOT v_trg.has_qual THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: trigger users_music_soundcloud_forget_erased drifted';
    END IF;

    -- 3. Verify forced RLS and zero direct table/sequence privileges for anon/authenticated/service_role.
    FOR v_tbl IN
        SELECT * FROM (VALUES
            ('private.music_soundcloud_runtime_state'),
            ('private.music_soundcloud_user_generations'),
            ('private.music_soundcloud_subjects'),
            ('private.music_soundcloud_oauth_attempts'),
            ('private.music_soundcloud_connections'),
            ('private.music_soundcloud_refresh_attempts'),
            ('private.music_soundcloud_subject_revocations'),
            ('public.music_soundcloud_publishes')
        ) AS t(relname)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_class c
             WHERE c.oid = v_tbl.relname::regclass
               AND c.relrowsecurity
               AND c.relforcerowsecurity
               AND pg_catalog.obj_description(c.oid, 'pg_class') = v_marker
        ) THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: table % missing forced RLS or marker', v_tbl.relname;
        END IF;

        FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
            IF pg_catalog.has_table_privilege(v_role, v_tbl.relname, 'SELECT,INSERT,UPDATE,DELETE') THEN
                RAISE EXCEPTION 'ROLLBACK_PRIVILEGE_MISMATCH: role % has direct privilege on %', v_role, v_tbl.relname;
            END IF;
        END LOOP;
    END LOOP;

    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
        IF pg_catalog.has_sequence_privilege(v_role, 'private.music_soundcloud_event_seq', 'USAGE,SELECT,UPDATE') THEN
            RAISE EXCEPTION 'ROLLBACK_PRIVILEGE_MISMATCH: role % has direct privilege on music_soundcloud_event_seq', v_role;
        END IF;
    END LOOP;

    -- 4. Lock runtime state FOR UPDATE FIRST (canonical lock order shared with all runtime-gated writers).
    SELECT * INTO v_state
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'ROLLBACK_RUNTIME_STATE_MISSING';
    END IF;

    IF v_state.phase = 'rolled_back' THEN
        RAISE EXCEPTION 'ROLLBACK_ALREADY_ROLLED_BACK';
    END IF;

    v_now := pg_catalog.clock_timestamp();

    UPDATE private.music_soundcloud_runtime_state
       SET phase = 'rolled_back',
           starts_enabled = false,
           sends_enabled = false,
           updated_at = v_now
     WHERE id = true;

    -- 5. Drain unsent work in deterministic order without dropping live/unresolved state or resetting sequence.
    WITH pending_attempts AS (
        SELECT state_digest
          FROM private.music_soundcloud_oauth_attempts
         WHERE state = 'pending'
         ORDER BY state_digest ASC
         FOR UPDATE
    )
    UPDATE private.music_soundcloud_oauth_attempts a
       SET state = 'invalidated',
           pkce_verifier_enc = NULL,
           invalidated_at = v_now
      FROM pending_attempts pa
     WHERE a.state_digest = pa.state_digest
       AND a.state = 'pending';

    WITH queued_publishes AS (
        SELECT id
          FROM public.music_soundcloud_publishes
         WHERE state = 'queued'
         ORDER BY id ASC
         FOR UPDATE
    )
    UPDATE public.music_soundcloud_publishes p
       SET state = 'cancelled',
           error_code = 'rolled_back',
           updated_at = v_now
      FROM queued_publishes qp
     WHERE p.id = qp.id
       AND p.state = 'queued';
END;
$$;

-- 6. Defense-in-depth: revoke start/commit/refresh-claim/active-handoff/accept/send RPCs from service_role
--    while preserving disconnect (with pending_remote revocation handoff), failed-callback cleanup,
--    revocation resolution/recovery, refresh failure/401/recovery, publish finish/recovery/reconciliation,
--    erased-row retention purge, status projections, and erasure.
REVOKE EXECUTE ON FUNCTION public.create_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, INTEGER) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.consume_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, BYTEA) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.commit_soundcloud_callback(UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ, BOOLEAN, INTEGER) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.claim_soundcloud_refresh_attempt(UUID, INTEGER) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.get_soundcloud_access_token_handoff(UUID, TEXT, UUID, UUID) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.accept_soundcloud_publish(UUID, UUID, UUID, UUID, TEXT, UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.begin_soundcloud_publish_submission(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM service_role;

COMMIT;
