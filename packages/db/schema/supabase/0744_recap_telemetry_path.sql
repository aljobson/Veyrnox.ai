-- ADR-0407: the recap page and its route. The figures themselves are 0743.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Admin telemetry may count the page and the route by name. Same guard as 0741: an unexpected head stops the migration.
DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0744(text)');
    v_0741_sha256 CONSTANT text := '734d61f01fedc0b0fa0d08126f82ce06683eb96a7b1e4fba421249b8e7560b6c';
BEGIN
    -- Only accept the 0741 head (first run) or an already-rebuilt 0744 head (replay).
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0741(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    IF v_pre IS NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
             WHERE p.oid = v_cur
               AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') = v_0741_sha256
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

        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0744;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path IN ('/api/v1/recap', '/app/account/recap')
        OR public.telemetry_path_allowed_pre_0744(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
