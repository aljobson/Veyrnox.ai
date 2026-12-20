-- Prepared, unused installations only. Never remove withdrawal after activation.
-- After use, downgrade separately while keeping reads and withdrawal available.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog;

-- Serialize with the other direction and reject unexpected 0711 state.
SELECT pg_catalog.pg_advisory_xact_lock(711, 715);

DO $check$
DECLARE
    spec RECORD;
    fn pg_catalog.pg_proc%ROWTYPE;
    n INTEGER;
    installed INTEGER := 0;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user
                   AND (rolsuper OR rolbypassrls))
       OR current_user IN ('anon','authenticated','service_role') THEN
        RAISE EXCEPTION '0715 requires a trusted migration owner with FORCE RLS access';
    END IF;
    PERFORM 1 FROM private.handle_runtime_state
     WHERE id AND phase = 'prepared' AND NOT assignment_enabled AND NOT publication_enabled
     FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
        SELECT 1 FROM pg_trigger
         WHERE tgrelid = 'public.users'::regclass AND tgname = 'users_guard_prepared_handle_fields'
           AND tgfoid = 'private.guard_prepared_user_handle_fields()'::regprocedure
           AND tgenabled IN ('O','A') AND NOT tgisinternal
    ) THEN
        RAISE EXCEPTION '0715 requires the 0711 prepared boundary';
    END IF;

    -- Never take over an unrelated overload or silently repair drift on replay.
    FOR spec IN SELECT * FROM (VALUES
        ('public.read_own_handle_state(text)', ARRAY['p_auth_id'], 's',
         'e7b9f33517271793e5e8bd030e695968eb06937de6f08dd27acf47a4d9d7a8a6'),
        ('public.claim_own_generated_handle(text)', ARRAY['p_auth_id'], 'v',
         '91c0055e539e8d61b5b61514d12c69fb64ba4f1f5844c9b87768a0e75bdd49ef'),
        ('public.grant_handle_public_consent(text,text,text)', ARRAY['p_auth_id','p_surface','p_expected_handle'], 'v',
         '00f0fa1ebedee1d8d4713c2987827dee5b80c0a57c0725aaba03ec04b824166d'),
        ('public.revoke_handle_public_consent(text,text)', ARRAY['p_auth_id','p_surface'], 'v',
         '52a9ac4d75eb2800d5dc0bb235a1551f975136d56c5052d8fee5be86840ae76e')
    ) AS expected(sig, names, volatility, body_hash)
    LOOP
        SELECT count(*) INTO n FROM pg_proc
         WHERE pronamespace = 'public'::regnamespace
           AND proname = split_part(split_part(spec.sig, '.', 2), '(', 1);
        IF n = 0 THEN CONTINUE; END IF;
        installed := installed + 1;
        SELECT * INTO fn FROM pg_proc WHERE oid = to_regprocedure(spec.sig);
        IF NOT FOUND OR n <> 1 OR fn.proowner <> current_user::regrole
           OR obj_description(fn.oid, 'pg_proc') IS DISTINCT FROM 'veyrnox:migration:0715_account_handle_rpcs'
           OR fn.prokind <> 'f' OR fn.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
           OR fn.prorettype <> 'jsonb'::regtype OR fn.proretset OR fn.proisstrict OR NOT fn.prosecdef
           OR fn.provolatile::text <> spec.volatility OR fn.proleakproof OR fn.proparallel <> 'u'
           OR fn.proargnames IS DISTINCT FROM spec.names OR fn.pronargdefaults <> 0
           OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=""']
           OR encode(sha256(convert_to(fn.prosrc, 'UTF8')), 'hex') <> spec.body_hash
           OR EXISTS (SELECT 1 FROM aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) a
                       WHERE a.grantee NOT IN (fn.proowner, 'service_role'::regrole)
                          OR a.grantor <> fn.proowner OR a.is_grantable)
           OR NOT has_function_privilege('service_role', fn.oid, 'EXECUTE')
           OR has_function_privilege('anon', fn.oid, 'EXECUTE')
           OR has_function_privilege('authenticated', fn.oid, 'EXECUTE') THEN
            RAISE EXCEPTION '0715 ownership or definition drift: %', spec.sig;
        END IF;
    END LOOP;
    IF installed NOT IN (0, 4) THEN
        RAISE EXCEPTION '0715 partial installation';
    END IF;
    IF installed = 0 THEN RETURN; END IF;

    LOCK TABLE public.users, private.handle_registry, private.handle_legacy_bindings,
        private.handle_backfill_conflicts, private.handle_surface_consents,
        private.handle_erasure_authorizations, private.retired_handles IN SHARE MODE;
    IF EXISTS (SELECT 1 FROM public.users WHERE handle IS NOT NULL
               OR handle_set_at IS NOT NULL OR handle_public_consent_at IS NOT NULL)
       OR EXISTS (SELECT 1 FROM private.handle_registry)
       OR EXISTS (SELECT 1 FROM private.handle_legacy_bindings)
       OR EXISTS (SELECT 1 FROM private.handle_backfill_conflicts)
       OR EXISTS (SELECT 1 FROM private.handle_surface_consents)
       OR EXISTS (SELECT 1 FROM private.handle_erasure_authorizations)
       OR EXISTS (SELECT 1 FROM private.retired_handles) THEN
        RAISE EXCEPTION '0715 rollback refused after use';
    END IF;
END;
$check$;

-- RESTRICT checks dependencies. A failure restores every preceding drop.
DROP FUNCTION IF EXISTS public.read_own_handle_state(text) RESTRICT;
DROP FUNCTION IF EXISTS public.claim_own_generated_handle(text) RESTRICT;
DROP FUNCTION IF EXISTS public.grant_handle_public_consent(text,text,text) RESTRICT;
DROP FUNCTION IF EXISTS public.revoke_handle_public_consent(text,text) RESTRICT;
COMMIT;
