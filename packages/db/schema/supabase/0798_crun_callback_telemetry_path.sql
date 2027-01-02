-- Allow Crun's callback address (ADR-0382 amendment 1) in aggregate route telemetry, as its pattern only.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep the existing owner, replay and drift checks. The job token in the address is never included.
DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0798(text)');
    v_0790_sha256 CONSTANT text := 'ed6d85551eef703434923e4ce8f3ed987447e8f0f1c6385f434cafd3e72c80e4';
    v_0798_sha256 CONSTANT text := '1d493503ce3ceae04728a99fa2b70de745034aea0120a7fae5bc77e30b69f0be';
BEGIN
    -- Only accept the 0790 head (first run) or an already-rebuilt 0798 head (replay).
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0790(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_cur
           AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') =
               CASE WHEN v_pre IS NULL THEN v_0790_sha256 ELSE v_0798_sha256 END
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
            RENAME TO telemetry_path_allowed_pre_0798;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path = '/api/webhook/crun/:id'
        OR public.telemetry_path_allowed_pre_0798(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
