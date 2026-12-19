-- Rollback for 0712_music_soundcloud_publishing.sql (SOUNDCLOUD-PUBLISH-01 v4).
--
-- Non-destructive provenance-guarded rollback:
--   1. Verifies exact ownership marker, function definitions (prosrc SHA-256 + attributes +
--      empty search_path), trigger binding, forced RLS, and zero direct table/sequence grants.
--   2. Acquires FOR UPDATE on private.music_soundcloud_runtime_state (serializing atomically
--      against in-flight starts and submission markers) and transitions phase -> 'rolled_back'
--      with starts_enabled = false, sends_enabled = false. Refuses double-rollback.
--   3. Drains unsent pending OAuth attempts (wiping PKCE ciphertext) and unsent queued publishes.
--   4. Revokes EXECUTE on start/commit/accept/begin-submission RPCs from service_role.
--   5. Preserves disconnect/wipe, failed-callback cleanup, account erasure, revocation resolution,
--      abandoned-submission recovery, unknown_outcome reconciliation, status projections,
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
    -- 1. Verify exact provenance, attributes, search_path, and prosrc SHA-256 on all 24 functions.
    FOR v_fn IN
        SELECT * FROM (VALUES
            ('public.accept_soundcloud_publish(uuid,uuid,uuid,uuid,text,text,uuid,text,text,text,bytea,text,text,text,text,timestamp with time zone,text)', 'plpgsql', 'jsonb', true, 'v', false, 'b92130f053e8bdfbf7382def1452565a55105863c13454f9e49f1d9d279d8381'),
            ('public.begin_soundcloud_publish_submission(uuid,uuid,text,uuid,text,integer)', 'plpgsql', 'jsonb', true, 'v', false, '18ce5946d683e21fbe7e237e586a7cd8f0b5d356c1660334a5f1d2b1231c885a'),
            ('public.claim_soundcloud_refresh_attempt(uuid,integer)', 'plpgsql', 'jsonb', true, 'v', false, 'fd6713a6d19871937371f200da8b578913dfb2c12274027b0fd83befaf96b2cf'),
            ('public.cleanup_failed_soundcloud_callback(uuid,bytea,text,boolean,integer)', 'plpgsql', 'jsonb', true, 'v', false, '2b5fb4adbdea6ca2e0a1ba490ec0ab62968a34350b6dedefa31e723d2b5d31b1'),
            ('public.commit_soundcloud_callback(uuid,uuid,text,text,text,bytea,text,text,text,text,bytea,bytea,smallint,timestamp with time zone,boolean,integer)', 'plpgsql', 'jsonb', true, 'v', false, '5c2b0cb067c00bad67b859cadab26a3a80e63a9591034a0641dffd94a2eab787'),
            ('public.commit_soundcloud_refresh_attempt(uuid,uuid,text,bigint,bigint,bytea,bytea,smallint,timestamp with time zone)', 'plpgsql', 'jsonb', true, 'v', false, '50b6e140c0f4f5cffdff325b17a16cdcc4d36e842cbdd6d25cfe29001d4b8677'),
            ('public.consume_soundcloud_oauth_attempt(uuid,uuid,text,text,text,bytea)', 'plpgsql', 'jsonb', true, 'v', false, '71b45e372a09d12e9fc6cae915ba517cc5b6eeb3befad8abee8e3de22538c0aa'),
            ('public.create_soundcloud_oauth_attempt(uuid,uuid,text,text,text,text,bytea,bytea,integer)', 'plpgsql', 'jsonb', true, 'v', false, '07accd5199bfbef8362d080693e9c2a4fdc8dc82f0db4fa79416891774768bb3'),
            ('public.disconnect_soundcloud_connection(uuid,boolean,integer)', 'plpgsql', 'jsonb', true, 'v', false, '63e42356a96ce5f3dcfc05d31e78a810eaddf241950782cec74684c8b4c09bc8'),
            ('public.fail_soundcloud_refresh_attempt(uuid,uuid,text,bigint,bigint)', 'plpgsql', 'jsonb', true, 'v', false, '5fcabedc004979a663d4dcf70cb5702a9ac686f490e6bf1cd1e0526ece700000'),
            ('public.finish_soundcloud_publish_submission(uuid,uuid,text,text,text,text)', 'plpgsql', 'jsonb', true, 'v', false, '46400af4d15c45ce60af267c1b814610a70263fed855e79a5cadc0e013cb9666'),
            ('public.get_soundcloud_connection_status(uuid)', 'sql', 'jsonb', true, 's', false, '28ebaf2cd12eacd89062341a7a447450e0ed0a8821eb977ceae1ab47f0a83767'),
            ('public.get_soundcloud_publish_status(uuid,uuid)', 'sql', 'jsonb', true, 's', false, 'ae73007abf6d43acc9595407c2590b057eddaaf3de11ec04654ecd5a2f3a5ce0'),
            ('public.mark_soundcloud_reconnect_required_on_401(uuid,text,bigint,bigint)', 'plpgsql', 'jsonb', true, 'v', false, '2dcd6be85f3a091793603b4a9776319eb09bc8cac866d44e721a50ca024a9118'),
            ('private.music_soundcloud_forget_erased()', 'plpgsql', 'trigger', true, 'v', false, '162477b7bdcc4cf8a8bc3be3880ac13d069aab5a4ff926a188205a7db96dabb9'),
            ('private.music_soundcloud_paid_subscription_active(uuid)', 'sql', 'boolean', true, 'v', false, '64f2d2a4e88a955e8bfea93ddcd9f6a8c067d785890a928f321f35289c829176'),
            ('private.music_soundcloud_resolve_expired_revocations_locked(text)', 'plpgsql', 'integer', true, 'v', false, 'e2c6252cc7432b5ece57d3420eb7f9dc10f6345bf4b707d0a584d18b1e54f16e'),
            ('private.normalize_soundcloud_subject(text)', 'plpgsql', 'text', true, 'i', true, '5a47b9fd94c8f2f9477a09cd2bd1139be17d7d88bc49c13745e563f1c32d6e02'),
            ('public.reconcile_soundcloud_publish_outcome(uuid,uuid,text,text,text,text)', 'plpgsql', 'jsonb', true, 'v', false, '081bbbcc402f6de0f4680ea734d1525499ca038f3a32f698edc7efb525189ea5'),
            ('public.recover_abandoned_soundcloud_publishes(integer)', 'plpgsql', 'integer', true, 'v', false, 'cccd95d7d5bb1cdd93b40c1ac6f4b2f0850e944a532877f03bbc893cd866b156'),
            ('public.recover_expired_soundcloud_refresh_attempts(integer)', 'plpgsql', 'integer', true, 'v', false, '2fdbdabda25614c94fcf58fb28b8136cda975f03b726e1b875409e7052807400'),
            ('public.recover_expired_soundcloud_revocations(integer)', 'plpgsql', 'integer', true, 'v', false, '1d25abcb984f51a421802a845d703ca21db9f3197c07fbe588a170d58c858075'),
            ('public.resolve_soundcloud_subject_revocation(uuid,text)', 'plpgsql', 'jsonb', true, 'v', false, 'ae36e65a6c685cc76b192b03ae9a481ca8c088006329c0983f8bd7ca5bf8e2a0'),
            ('public.set_music_soundcloud_runtime_enabled(boolean)', 'plpgsql', 'jsonb', true, 'v', false, 'b2afd51671ad719bbdf0b87060213fa97d338b8526a39be628e9657157682af9')
        ) AS t(sig, lan, rettype, secdef, vol, isstrict, sha)
    LOOP
        SELECT l.lanname,
               p.prorettype::regtype::text AS rettype,
               p.prosecdef,
               p.provolatile,
               p.proisstrict,
               p.proconfig,
               encode(pg_catalog.sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS sha,
               pg_catalog.obj_description(p.oid, 'pg_proc') AS marker
          INTO v_actual
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_fn.sig::regprocedure;

        IF NOT FOUND
           OR v_actual.marker IS DISTINCT FROM v_marker
           OR v_actual.lanname IS DISTINCT FROM v_fn.lan
           OR v_actual.rettype IS DISTINCT FROM v_fn.rettype
           OR v_actual.prosecdef IS DISTINCT FROM v_fn.secdef
           OR v_actual.provolatile IS DISTINCT FROM v_fn.vol
           OR v_actual.proisstrict IS DISTINCT FROM v_fn.isstrict
           OR v_actual.proconfig IS DISTINCT FROM ARRAY['search_path=""']
           OR v_actual.sha IS DISTINCT FROM v_fn.sha THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % drifted or lacks provenance', v_fn.sig;
        END IF;
    END LOOP;

    -- 2. Verify erasure trigger binding on public.users.
    SELECT t.tgfoid,
           t.tgtype,
           t.tgenabled,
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

    -- 4. Lock runtime state FOR UPDATE (atomically serialized with starts & submission markers).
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

    -- 5. Drain unsent work without dropping live/unresolved state or resetting sequence.
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'invalidated',
           pkce_verifier_enc = NULL,
           invalidated_at = v_now
     WHERE state = 'pending';

    UPDATE public.music_soundcloud_publishes
       SET state = 'cancelled',
           error_code = 'rolled_back',
           updated_at = v_now
     WHERE state = 'queued';
END;
$$;

-- 6. Defense-in-depth: revoke start/send RPCs from service_role while preserving disconnect,
--    failed-callback cleanup, revocation resolution, recovery, reconciliation, status, and erasure.
REVOKE EXECUTE ON FUNCTION public.create_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, INTEGER) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.consume_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, BYTEA) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.commit_soundcloud_callback(UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ, BOOLEAN, INTEGER) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.accept_soundcloud_publish(UUID, UUID, UUID, UUID, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.begin_soundcloud_publish_submission(UUID, UUID, TEXT, UUID, TEXT, INTEGER) FROM service_role;

COMMIT;
