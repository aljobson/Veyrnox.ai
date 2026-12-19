-- Admit the account handle routes to privacy-safe aggregate telemetry.
-- Only the normalized route patterns are retained; handles, consent payloads, and user IDs never enter telemetry.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF to_regprocedure('public.telemetry_path_allowed_pre_0713(text)') IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0713;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT p_path IN ('/api/v1/account/handle', '/api/v1/account/handle/consent')
        OR public.telemetry_path_allowed_pre_0713(p_path)
$$;

REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
    FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
