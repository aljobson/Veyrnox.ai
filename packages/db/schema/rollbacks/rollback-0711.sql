-- Rollback for packages/db/schema/supabase/0711_user_public_handles.sql
-- Non-destructive, privacy-preserving, and provenance-guarded:
-- 1. Verifies exact expected function bodies (SHA-256 of pg_proc.prosrc), execution attributes
--    (language, return type, SECURITY DEFINER, volatility, strictness, search_path), enabled trigger
--    bindings (target table, function OID, timing/event bitmask, enabled state, WHEN/column clauses),
--    0711 ownership markers, and active runtime state BEFORE any mutation.
-- 2. Disables new handle assignment (restores 0422 provision_user & 0659 auth triggers) and blocks new
--    public handle exposure (revokes consent RPCs & flips private.handle_runtime_state.publication_enabled = false).
-- 3. RETAINS ownership/immutability triggers, keyed-HMAC retirement, and 0711 handle-clearing erase_account /
--    music_erase_account so soft deletes during downgrade never retain plaintext handles/consents or skip retirement.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    v_self CONSTANT TEXT := 'veyrnox:migration:0711_user_public_handles';
    v_expected_config CONSTANT TEXT[] := ARRAY['search_path=""'];
    v_exp RECORD;
    v_oid OID;
    v_lang TEXT;
    v_rettype TEXT;
    v_secdef BOOLEAN;
    v_volatile CHAR(1);
    v_strict BOOLEAN;
    v_config TEXT[];
    v_body_sha TEXT;
    v_trig RECORD;
    v_trig_oid OID;
    v_tgfoid OID;
    v_tgtype SMALLINT;
    v_tgenabled CHAR(1);
    v_tgqual PG_NODE_TREE;
    v_tgattr TEXT;
    v_assign BOOLEAN;
    v_pub BOOLEAN;
BEGIN
    -- Verify runtime state table exists, carries 0711 marker, and is not already downgraded.
    IF to_regclass('private.handle_runtime_state') IS NULL
       OR obj_description('private.handle_runtime_state'::regclass, 'pg_class') IS DISTINCT FROM v_self THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: private.handle_runtime_state missing or unexpected marker';
    END IF;

    SELECT assignment_enabled, publication_enabled INTO v_assign, v_pub
      FROM private.handle_runtime_state
     WHERE id = true
     FOR UPDATE;
    IF NOT FOUND OR (NOT v_assign AND NOT v_pub) THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: 0711 runtime state already downgraded or missing';
    END IF;

    -- Guard ALL 0711-owned functions against body, execution-attribute, or marker drift.
    FOR v_exp IN
        SELECT * FROM (VALUES
            ('public.provision_user(text,text)',                  'plpgsql', 'uuid',    true, 'v', false, '01201d4e00e97c9177a9cd62277da1e49b3c1ea0ac88b62fe4879d3f46af6818'),
            ('public.erase_account(text,text)',                   'plpgsql', 'jsonb',   true, 'v', false, 'dacd5908efddb5672a82533d8df4a2a950250d9345e31b8544f67fcfe06aab25'),
            ('private.music_erase_account(uuid)',                 'plpgsql', 'void',    true, 'v', false, 'd9da8656a1d3dbae5bacee49c632b313d57c61e2db814a22a45c7af5c60d94bb'),
            ('public.grant_handle_public_consent(text,text,text)','plpgsql', 'jsonb',   true, 'v', false, '2ae5de5dfe39146b8e5a380b490da53fc5bcf40a0441d8a82d86a2be6a4850fe'),
            ('public.revoke_handle_public_consent(text,text)',    'plpgsql', 'jsonb',   true, 'v', false, 'adcfad6542032eed6f011f970b99eb35b178257ecf48f97549f07df7918c08e2'),
            ('private.enforce_users_handle_write()',              'plpgsql', 'trigger', true, 'v', false, 'b952e8b18e23b3307c02d1eef011cacb24f2148b8cfe7dd3d863ec9992e2ceda'),
            ('private.enforce_surface_handle_write()',            'plpgsql', 'trigger', true, 'v', false, '6dd108f7f869ea195cd6ed941fece8173238ac32632ea958fb9f15cc14fd75e3'),
            ('private.retire_user_handles_for_erasure(uuid,text)','plpgsql', 'void',    true, 'v', false, 'a20798cf6024b84c4e8ac8cb6b0f9075f5abbdacb9bef0f11495f6684196f8b0'),
            ('private.users_hard_delete_retire_handles()',        'plpgsql', 'trigger', true, 'v', false, '5df26376fd7ae7bd3de8f48314ea364647a8ae29c1ec70e66c2a39ac80362d9c'),
            ('private.provision_user_with_name(text,text,text)',  'plpgsql', 'uuid',    true, 'v', false, '50e5c8985f330f4fb76f7aff001af7a70f895e534b1569a9f13c6736067f1e4d'),
            ('private.claim_generated_handle(uuid,text)',         'plpgsql', 'text',    true, 'v', false, 'fc45da884b7738e915cb5c7336af3d4d76d19bcafdea716b474b4ebcdf805495'),
            ('private.is_handle_retired(text)',                   'plpgsql', 'boolean', true, 's', false, '836cb58de4f05667b6ad29612cbf39ad1d5b6bdfd49d269f4501cc3ee3563448')
        ) AS f(sig, lang, rettype, secdef, volatile, is_strict, body_sha256)
    LOOP
        v_oid := to_regprocedure(v_exp.sig);
        IF v_oid IS NULL OR obj_description(v_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % missing or unexpected marker %',
                v_exp.sig, coalesce(obj_description(v_oid, 'pg_proc'), '<none>');
        END IF;

        SELECT l.lanname, p.prorettype::regtype::text, p.prosecdef, p.provolatile, p.proisstrict,
               p.proconfig, encode(pg_catalog.sha256(convert_to(p.prosrc, 'UTF8')), 'hex')
          INTO v_lang, v_rettype, v_secdef, v_volatile, v_strict, v_config, v_body_sha
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_oid;

        IF v_lang IS DISTINCT FROM v_exp.lang
           OR v_rettype IS DISTINCT FROM v_exp.rettype
           OR v_secdef IS DISTINCT FROM v_exp.secdef
           OR v_volatile IS DISTINCT FROM v_exp.volatile
           OR v_strict IS DISTINCT FROM v_exp.is_strict
           OR v_config IS DISTINCT FROM v_expected_config
           OR v_body_sha IS DISTINCT FROM v_exp.body_sha256 THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % definition or attributes drifted (sha=%, secdef=%, config=%)',
                v_exp.sig, v_body_sha, v_secdef, coalesce(v_config::text, '<null>');
        END IF;
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_tables
        WHERE schemaname = 'auth' AND tablename = 'users'
    ) THEN
        FOR v_exp IN
            SELECT * FROM (VALUES
                ('public.handle_auth_user_created()',   'plpgsql', 'trigger', true, 'v', false, '6160dc88e1af3acaea3301e4464d3ae4b1b1bc4d6c9a3971f122f25cb05516bd'),
                ('public.handle_auth_user_confirmed()', 'plpgsql', 'trigger', true, 'v', false, '6160dc88e1af3acaea3301e4464d3ae4b1b1bc4d6c9a3971f122f25cb05516bd')
            ) AS f(sig, lang, rettype, secdef, volatile, is_strict, body_sha256)
        LOOP
            v_oid := to_regprocedure(v_exp.sig);
            IF v_oid IS NULL OR obj_description(v_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
                RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % missing or unexpected marker %',
                    v_exp.sig, coalesce(obj_description(v_oid, 'pg_proc'), '<none>');
            END IF;

            SELECT l.lanname, p.prorettype::regtype::text, p.prosecdef, p.provolatile, p.proisstrict,
                   p.proconfig, encode(pg_catalog.sha256(convert_to(p.prosrc, 'UTF8')), 'hex')
              INTO v_lang, v_rettype, v_secdef, v_volatile, v_strict, v_config, v_body_sha
              FROM pg_catalog.pg_proc p
              JOIN pg_catalog.pg_language l ON l.oid = p.prolang
             WHERE p.oid = v_oid;

            IF v_lang IS DISTINCT FROM v_exp.lang
               OR v_rettype IS DISTINCT FROM v_exp.rettype
               OR v_secdef IS DISTINCT FROM v_exp.secdef
               OR v_volatile IS DISTINCT FROM v_exp.volatile
               OR v_strict IS DISTINCT FROM v_exp.is_strict
               OR v_config IS DISTINCT FROM v_expected_config
               OR v_body_sha IS DISTINCT FROM v_exp.body_sha256 THEN
                RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % definition or attributes drifted (sha=%, secdef=%, config=%)',
                    v_exp.sig, v_body_sha, v_secdef, coalesce(v_config::text, '<null>');
            END IF;
        END LOOP;

        -- Verify auth.users trigger bindings are present and enabled.
        FOR v_trig IN
            SELECT * FROM (VALUES
                ('on_auth_user_created',   'public.handle_auth_user_created()',   5::smallint),
                ('on_auth_user_confirmed', 'public.handle_auth_user_confirmed()', 17::smallint)
            ) AS t(tgname, fn, tgtype)
        LOOP
            SELECT tg.oid, tg.tgfoid, tg.tgtype, tg.tgenabled
              INTO v_trig_oid, v_tgfoid, v_tgtype, v_tgenabled
              FROM pg_catalog.pg_trigger tg
             WHERE tg.tgrelid = 'auth.users'::regclass
               AND tg.tgname = v_trig.tgname
               AND NOT tg.tgisinternal;
            IF v_trig_oid IS NULL
               OR v_tgfoid IS DISTINCT FROM to_regprocedure(v_trig.fn)
               OR v_tgtype IS DISTINCT FROM v_trig.tgtype
               OR v_tgenabled IS DISTINCT FROM 'O' THEN
                RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: auth trigger % drifted (fn=%, tgtype=%, enabled=%)',
                    v_trig.tgname, coalesce(v_tgfoid::regprocedure::text, '<none>'), v_tgtype, v_tgenabled;
            END IF;
        END LOOP;
    END IF;

    -- Guard ALL 5 enforcement/erasure triggers against binding, event, WHEN/column, enabled-state, or marker drift.
    FOR v_trig IN
        SELECT * FROM (VALUES
            ('public.users',                        'users_enforce_handle_write',                        'private.enforce_users_handle_write()',      23::smallint),
            ('public.cinema_profiles',              'cinema_profiles_enforce_handle_write',              'private.enforce_surface_handle_write()',    23::smallint),
            ('public.music_creator_profiles',       'music_creator_profiles_enforce_handle_write',       'private.enforce_surface_handle_write()',    23::smallint),
            ('public.music_collaboration_profiles', 'music_collaboration_profiles_enforce_handle_write', 'private.enforce_surface_handle_write()',    23::smallint),
            ('public.users',                        'users_before_delete_retire_handles',                'private.users_hard_delete_retire_handles()',11::smallint)
        ) AS t(tbl, tgname, fn, tgtype)
    LOOP
        SELECT tg.oid, tg.tgfoid, tg.tgtype, tg.tgenabled, tg.tgqual, tg.tgattr::text
          INTO v_trig_oid, v_tgfoid, v_tgtype, v_tgenabled, v_tgqual, v_tgattr
          FROM pg_catalog.pg_trigger tg
         WHERE tg.tgrelid = v_trig.tbl::regclass
           AND tg.tgname = v_trig.tgname
           AND NOT tg.tgisinternal;
        IF v_trig_oid IS NULL
           OR obj_description(v_trig_oid, 'pg_trigger') IS DISTINCT FROM v_self
           OR v_tgfoid IS DISTINCT FROM to_regprocedure(v_trig.fn)
           OR v_tgtype IS DISTINCT FROM v_trig.tgtype
           OR v_tgenabled IS DISTINCT FROM 'O'
           OR v_tgqual IS NOT NULL
           OR v_tgattr IS DISTINCT FROM '' THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: trigger % on % drifted (fn=%, tgtype=%, enabled=%, qual_present=%, attr=%)',
                v_trig.tgname, v_trig.tbl, coalesce(v_tgfoid::regprocedure::text, '<none>'),
                v_tgtype, v_tgenabled, (v_tgqual IS NOT NULL), coalesce(v_tgattr, '<null>');
        END IF;
    END LOOP;
END $$;

-- 1. Disable new handle assignment and new public handle exposure (triggers, ownership, erasure & HMAC stay active).
UPDATE private.handle_runtime_state
   SET assignment_enabled = false,
       publication_enabled = false,
       updated_at = now()
 WHERE id = true;

-- 2. Revoke EXECUTE on 0711 consent RPCs.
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

-- 5. Intentionally RETAIN 0711 ownership/immutability triggers, keyed-HMAC retirement, and
--    0711 handle-clearing private.music_erase_account(UUID) + public.erase_account(TEXT, TEXT)
--    so soft/hard deletes during downgrade continue to clear handle, handle_set_at, consent rows
--    and retire every handle alias with HMAC tombstones.

COMMIT;
