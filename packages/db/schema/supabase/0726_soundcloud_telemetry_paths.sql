-- Admit only normalized SoundCloud routes, never song IDs or callback parameters.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0726(text)');
    v_0713_sha256 CONSTANT text := '8c5c77eac750584e37de326150ef70cf0885ff54fb66be2d0b3fd831ea5c801a';
    v_0726_sha256 CONSTANT text := 'd2f1e0aca098cd6bea15c766ca433263da3cd0a058acf26912156365d369bab1';
    v_oid oid;
BEGIN
    -- Only accept the 0713 head or an intact 0726 replay. Never replace a later wrapper.
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0713(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    FOREACH v_oid IN ARRAY array_remove(ARRAY[v_cur, v_pre], NULL) LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
             WHERE p.oid = v_oid
               AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') =
                   CASE WHEN v_pre IS NOT NULL AND v_oid = v_cur
                        THEN v_0726_sha256 ELSE v_0713_sha256 END
               AND p.proowner = current_user::regrole
               AND l.lanname = 'sql' AND p.prokind = 'f'
               AND p.prorettype = 'boolean'::regtype AND NOT p.proretset
               AND p.provolatile = 'i' AND NOT p.prosecdef AND NOT p.proisstrict
               AND NOT p.proleakproof AND p.proparallel = 'u'
               AND p.proargnames = ARRAY['p_path'] AND p.pronargdefaults = 0
               AND p.proconfig = ARRAY['search_path=""']
               AND p.proacl IS NOT NULL
               AND NOT EXISTS (
                   SELECT 1 FROM aclexplode(p.proacl)
                    WHERE grantee <> p.proowner OR privilege_type <> 'EXECUTE' OR is_grantable
               )
        ) THEN
            RAISE EXCEPTION 'Telemetry allowlist drift or later wrapper at %', v_oid::regprocedure;
        END IF;
    END LOOP;

    IF v_pre IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0726;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT p_path IN (
        '/api/v1/music/songs/:id/soundcloud-publish',
        '/api/v1/music/soundcloud/callback',
        '/api/v1/music/soundcloud/connect',
        '/api/v1/music/soundcloud/connection',
        '/music/soundcloud/callback'
    )
        OR public.telemetry_path_allowed_pre_0726(p_path)
$$;

REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
    FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
