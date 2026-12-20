-- 0715: service-only preparation. No activation or allocation by phase flip.
-- Replace the read/claim/grant activation barriers together only after the
-- erasure, publication and withdrawal visibility safeguards are approved.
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
END;
$check$;

CREATE OR REPLACE FUNCTION public.read_own_handle_state(p_auth_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_result JSONB;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- STABLE keeps all reads on the calling statement's snapshot.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    -- Do not infer activation from a phase flip or a missing guard.
    -- A separate activation must retire the prepared trigger and explicitly
    -- replace this fail-closed check as part of its publication safeguards.
    IF v_state.phase = 'enforced' THEN
        RAISE EXCEPTION 'HANDLE_ACTIVATION_REQUIRED' USING ERRCODE = '55000';
    END IF;
    SELECT jsonb_build_object(
        'ok', true, 'phase', v_state.phase,
        'handle', CASE WHEN v_state.phase <> 'prepared' THEN u.handle END,
        'surfaces', (
            SELECT jsonb_object_agg(s.key, jsonb_build_object(
                'profile_handle', CASE WHEN v_state.phase <> 'prepared' THEN s.spelling END,
                'consented', v_state.phase <> 'prepared' AND u.handle IS NOT NULL AND EXISTS (
                    SELECT 1 FROM private.handle_surface_consents c
                    JOIN private.handle_registry r ON r.handle = c.handle
                     AND r.kind = 'canonical' AND r.owner_user_id = c.user_id
                    WHERE c.user_id = u.id AND c.surface = s.key || '_profiles'
                      AND c.handle = u.handle AND c.revoked_at IS NULL
                )
            ))
            FROM (VALUES ('cinema', cp.username), ('music_creator', mp.handle),
                         ('music_collaboration', mc.handle)) AS s(key, spelling)
        )
    ) INTO v_result
    FROM public.users u
    LEFT JOIN public.cinema_profiles cp ON cp.user_id = u.id
    LEFT JOIN public.music_creator_profiles mp ON mp.user_id = u.id
    LEFT JOIN public.music_collaboration_profiles mc ON mc.user_id = u.id
    WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.read_own_handle_state(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_own_handle_state(text) TO service_role;
COMMENT ON FUNCTION public.read_own_handle_state(text) IS 'veyrnox:migration:0715_account_handle_rpcs';

CREATE OR REPLACE FUNCTION public.claim_own_generated_handle(p_auth_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_user UUID;
    v_handle TEXT;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- Global order: runtime, live account, canonical registry, surface consent.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id FOR SHARE;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    SELECT id, handle INTO v_user, v_handle FROM public.users
     WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_state.phase <> 'enforced' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLICATION_DISABLED');
    END IF;
    -- No allocator in 0711. Activation must replace this branch atomically
    -- with registry reservation, retirement checks and erasure safeguards.
    RAISE EXCEPTION 'HANDLE_ACTIVATION_REQUIRED' USING ERRCODE = '55000';
END;
$$;
REVOKE ALL ON FUNCTION public.claim_own_generated_handle(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_own_generated_handle(text) TO service_role;
COMMENT ON FUNCTION public.claim_own_generated_handle(text) IS 'veyrnox:migration:0715_account_handle_rpcs';

CREATE OR REPLACE FUNCTION public.grant_handle_public_consent(p_auth_id TEXT, p_surface TEXT, p_expected_handle TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_user UUID;
    v_handle TEXT;
    v_time TIMESTAMPTZ;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR p_surface IS NULL OR p_surface NOT IN ('cinema', 'music_creator', 'music_collaboration')
       OR p_expected_handle IS NULL OR p_expected_handle !~ '^[a-z][a-z0-9_]{2,29}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- Global order: runtime, live account, canonical registry, surface consent.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id FOR SHARE;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    SELECT id, handle INTO v_user, v_handle FROM public.users
     WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_state.phase <> 'enforced' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLICATION_DISABLED');
    END IF;
    -- Do not infer activation from a phase flip or a missing guard.
    -- A separate activation must retire the prepared trigger and explicitly
    -- replace this fail-closed check as part of its publication safeguards.
    IF v_state.phase = 'enforced' THEN
        RAISE EXCEPTION 'HANDLE_ACTIVATION_REQUIRED' USING ERRCODE = '55000';
    END IF;

    -- Dormant until the activation review removes the barrier above.
    IF v_handle IS DISTINCT FROM p_expected_handle THEN
        RETURN jsonb_build_object('ok', false, 'code', 'HANDLE_MISMATCH');
    END IF;
    PERFORM 1 FROM private.handle_registry
     WHERE handle = v_handle AND owner_user_id = v_user AND kind = 'canonical' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'HANDLE_REGISTRY_INVALID' USING ERRCODE = '55000';
    END IF;
    INSERT INTO private.handle_surface_consents AS prior
        (user_id, surface, handle, consented_at, revoked_at)
    VALUES (v_user, p_surface || '_profiles', v_handle, clock_timestamp(), NULL)
    ON CONFLICT (user_id, surface) DO UPDATE
        SET handle = EXCLUDED.handle, revoked_at = NULL,
            consented_at = CASE WHEN prior.handle = EXCLUDED.handle AND prior.revoked_at IS NULL
                                THEN prior.consented_at ELSE EXCLUDED.consented_at END
    RETURNING consented_at INTO v_time;
    RETURN jsonb_build_object('ok', true, 'surface', p_surface, 'handle', v_handle,
                              'consented_at', to_char(v_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
END;
$$;
REVOKE ALL ON FUNCTION public.grant_handle_public_consent(text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.grant_handle_public_consent(text,text,text) TO service_role;
COMMENT ON FUNCTION public.grant_handle_public_consent(text,text,text) IS 'veyrnox:migration:0715_account_handle_rpcs';

CREATE OR REPLACE FUNCTION public.revoke_handle_public_consent(p_auth_id TEXT, p_surface TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_user UUID;
    v_handle TEXT;
    v_time TIMESTAMPTZ;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR p_surface IS NULL OR p_surface NOT IN ('cinema', 'music_creator', 'music_collaboration') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- Global order: runtime, live account, canonical registry, surface consent.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id FOR SHARE;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    SELECT id, handle INTO v_user, v_handle FROM public.users
     WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_state.phase = 'prepared' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLICATION_DISABLED');
    END IF;
    -- Withdrawal requires neither an active assignment nor publication permission.
    SELECT revoked_at INTO v_time FROM private.handle_surface_consents
     WHERE user_id = v_user AND surface = p_surface || '_profiles' FOR UPDATE;
    IF FOUND AND v_time IS NULL THEN
        UPDATE private.handle_surface_consents SET revoked_at = clock_timestamp()
         WHERE user_id = v_user AND surface = p_surface || '_profiles' AND revoked_at IS NULL
         RETURNING revoked_at INTO STRICT v_time;
    END IF;
    RETURN jsonb_build_object('ok', true, 'surface', p_surface, 'revoked_at', to_char(v_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_handle_public_consent(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_handle_public_consent(text,text) TO service_role;
COMMENT ON FUNCTION public.revoke_handle_public_consent(text,text) IS 'veyrnox:migration:0715_account_handle_rpcs';

-- Default privileges can differ across installations. Reject unexpected roles.
DO $acl$
DECLARE
    f RECORD;
BEGIN
    FOR f IN SELECT oid, proacl, proowner FROM pg_proc
        WHERE pronamespace = 'public'::regnamespace AND proname IN (
            'read_own_handle_state', 'claim_own_generated_handle',
            'grant_handle_public_consent', 'revoke_handle_public_consent')
    LOOP
        IF EXISTS (SELECT 1 FROM aclexplode(f.proacl) a
                    WHERE a.grantee NOT IN (f.proowner, 'service_role'::regrole)
                       OR a.grantor <> f.proowner OR a.is_grantable)
           OR has_function_privilege('anon', f.oid, 'EXECUTE')
           OR has_function_privilege('authenticated', f.oid, 'EXECUTE')
           OR NOT has_function_privilege('service_role', f.oid, 'EXECUTE') THEN
            RAISE EXCEPTION '0715 unexpected execute privileges';
        END IF;
    END LOOP;
END;
$acl$;

COMMIT;
