-- Allow only the fixed public benchmark path in aggregate route telemetry.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the existing owner, replay and drift checks. Do not include search terms or selections.
DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0787(text)');
    v_0775_sha256 CONSTANT text := '66cf361bf9a81f785a9622f6e28064c23dce7d9e69deb3e8912170d1d766b05d';
    v_0787_sha256 CONSTANT text := '2bc8ee54731a56442b27e223245b25688642dcb55beac75adfbe14da4aa4c760';
BEGIN
    -- Only accept the 0775 head (first run) or an already-rebuilt 0787 head (replay).
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0775(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_cur
           AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') =
               CASE WHEN v_pre IS NULL THEN v_0775_sha256 ELSE v_0787_sha256 END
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
        RAISE EXCEPTION 'Telemetry allowlist drift or later wrapper at %', v_cur::regprocedure;
    END IF;

    IF v_pre IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0787;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path = '/benchmark'
        OR public.telemetry_path_allowed_pre_0787(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
