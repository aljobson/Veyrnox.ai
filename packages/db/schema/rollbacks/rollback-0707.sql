-- Rollback for packages/db/schema/supabase/0707_user_public_handles.sql
-- Non-destructive, privacy-preserving, and provenance-guarded:
-- 1. Verifies 0707 ownership markers on ALL replaced/created functions and triggers, plus active runtime state.
-- 2. Disables new handle assignment (restores 0422 provision_user & 0659 auth triggers) and blocks new
--    public handle exposure (revokes consent RPCs & flips private.handle_runtime_state.publication_enabled = false).
-- 3. RETAINS ownership/immutability triggers, keyed-HMAC retirement, and 0707 handle-clearing erase_account /
--    music_erase_account so soft deletes during downgrade never retain plaintext handles/consents or skip retirement.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    v_self CONSTANT TEXT := 'veyrnox:migration:0707_user_public_handles';
    v_fn TEXT;
    v_oid OID;
    v_trig RECORD;
    v_trig_oid OID;
    v_assign BOOLEAN;
    v_pub BOOLEAN;
BEGIN
    -- Verify runtime state table exists, carries 0707 marker, and is not already downgraded.
    IF to_regclass('private.handle_runtime_state') IS NULL
       OR obj_description('private.handle_runtime_state'::regclass, 'pg_class') IS DISTINCT FROM v_self THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: private.handle_runtime_state missing or unexpected marker';
    END IF;

    SELECT assignment_enabled, publication_enabled INTO v_assign, v_pub
      FROM private.handle_runtime_state
     WHERE id = true
     FOR UPDATE;
    IF NOT FOUND OR (NOT v_assign AND NOT v_pub) THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: 0707 runtime state already downgraded or missing';
    END IF;

    -- Guard ALL 0707-owned functions against retained-marker drift.
    FOREACH v_fn IN ARRAY ARRAY[
        'public.provision_user(text,text)',
        'public.erase_account(text,text)',
        'private.music_erase_account(uuid)',
        'public.grant_handle_public_consent(text,text,text)',
        'public.revoke_handle_public_consent(text,text)',
        'private.enforce_users_handle_write()',
        'private.enforce_surface_handle_write()',
        'private.retire_user_handles_for_erasure(uuid,text)',
        'private.users_hard_delete_retire_handles()',
        'private.provision_user_with_name(text,text,text)',
        'private.claim_generated_handle(uuid,text)',
        'private.is_handle_retired(text)'
    ] LOOP
        v_oid := to_regprocedure(v_fn);
        IF v_oid IS NULL OR obj_description(v_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: % missing or unexpected marker %',
                v_fn, coalesce(obj_description(v_oid, 'pg_proc'), '<none>');
        END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_tables
        WHERE schemaname = 'auth' AND tablename = 'users'
    ) THEN
        FOREACH v_fn IN ARRAY ARRAY[
            'public.handle_auth_user_created()',
            'public.handle_auth_user_confirmed()'
        ] LOOP
            v_oid := to_regprocedure(v_fn);
            IF v_oid IS NULL OR obj_description(v_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
                RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: % missing or unexpected marker %',
                    v_fn, coalesce(obj_description(v_oid, 'pg_proc'), '<none>');
            END IF;
        END LOOP;
    END IF;

    -- Guard ALL 5 enforcement/erasure triggers against retained-marker drift.
    FOR v_trig IN
        SELECT * FROM (VALUES
            ('public.users', 'users_enforce_handle_write'),
            ('public.cinema_profiles', 'cinema_profiles_enforce_handle_write'),
            ('public.music_creator_profiles', 'music_creator_profiles_enforce_handle_write'),
            ('public.music_collaboration_profiles', 'music_collaboration_profiles_enforce_handle_write'),
            ('public.users', 'users_before_delete_retire_handles')
        ) AS t(tbl, tgname)
    LOOP
        SELECT tg.oid INTO v_trig_oid
          FROM pg_catalog.pg_trigger tg
         WHERE tg.tgrelid = v_trig.tbl::regclass
           AND tg.tgname = v_trig.tgname
           AND NOT tg.tgisinternal;
        IF v_trig_oid IS NULL OR obj_description(v_trig_oid, 'pg_trigger') IS DISTINCT FROM v_self THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: trigger % on % missing or unexpected marker %',
                v_trig.tgname, v_trig.tbl, coalesce(obj_description(v_trig_oid, 'pg_trigger'), '<none>');
        END IF;
    END LOOP;
END $$;

-- 1. Disable new handle assignment and new public handle exposure (triggers, ownership, erasure & HMAC stay active).
UPDATE private.handle_runtime_state
   SET assignment_enabled = false,
       publication_enabled = false,
       updated_at = now()
 WHERE id = true;

-- 2. Revoke EXECUTE on 0707 consent RPCs.
REVOKE ALL ON FUNCTION public.grant_handle_public_consent(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.revoke_handle_public_consent(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- 3. Restore exact 0422 public.provision_user(TEXT, TEXT) so new signups during downgrade do not assign handles.
CREATE OR REPLACE FUNCTION public.provision_user(p_auth_id TEXT, p_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_email TEXT;
BEGIN
    SELECT u.id, u.email INTO v_user_id, v_email FROM public.users u WHERE u.auth_id = p_auth_id;
    IF NOT FOUND OR v_email IS DISTINCT FROM p_email THEN
        INSERT INTO public.users (auth_id, email)
        VALUES (p_auth_id, p_email)
        ON CONFLICT (auth_id) DO UPDATE SET email = EXCLUDED.email
        RETURNING id INTO v_user_id;
    END IF;

    INSERT INTO public.credit_balances (user_id, balance)
    VALUES (v_user_id, 0)
    ON CONFLICT (user_id) DO NOTHING;

    RETURN v_user_id;
END $$;
REVOKE ALL ON FUNCTION public.provision_user(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_user(TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.provision_user(TEXT, TEXT) IS NULL;

-- 4. Restore exact 0659 auth triggers so new signups route through 0422 provision_user.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_tables
        WHERE schemaname = 'auth' AND tablename = 'users'
    ) THEN
        RETURN;
    END IF;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_created()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            PERFORM public.provision_user(NEW.id::text, NEW.email);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_confirmed()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            PERFORM public.provision_user(NEW.id::text, NEW.email);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_created() FROM PUBLIC, anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_confirmed() FROM PUBLIC, anon, authenticated';
    EXECUTE 'COMMENT ON FUNCTION public.handle_auth_user_created() IS NULL';
    EXECUTE 'COMMENT ON FUNCTION public.handle_auth_user_confirmed() IS NULL';
END $$;

-- 5. Intentionally RETAIN 0707 ownership/immutability triggers, keyed-HMAC retirement, and
--    0707 handle-clearing private.music_erase_account(UUID) + public.erase_account(TEXT, TEXT)
--    so soft/hard deletes during downgrade continue to clear handle, handle_set_at, consent rows
--    and retire every handle alias with HMAC tombstones.

COMMIT;
