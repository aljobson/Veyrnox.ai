-- Count Trends pages and the draft route by pattern only. No draft IDs or prompts.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Admin telemetry may count the page by name. Same guard as 0746: an unexpected head stops the migration.
DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0750(text)');
    v_0750_sha256 CONSTANT text := '781dc9b7cbeed3046c08ee596acffe5b4538841082f347e012b565093254195a';
    v_0746_sha256 CONSTANT text := 'c0657fb691cccdf52af37d38fac16457ec8e12cf9911e9ab3d64ff8efa0a5c14';
BEGIN
    -- Only accept the 0746 head (first run) or an already-rebuilt 0750 head (replay).
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0746(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_cur
           AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') =
               CASE WHEN v_pre IS NULL THEN v_0746_sha256 ELSE v_0750_sha256 END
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
            RENAME TO telemetry_path_allowed_pre_0750;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path IN ('/trends', '/app/trends', '/api/v1/trends/:id/draft')
        OR public.telemetry_path_allowed_pre_0750(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
