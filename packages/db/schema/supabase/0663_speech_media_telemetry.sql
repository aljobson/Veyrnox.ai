-- Admit the public speech-media link route to privacy-safe aggregate telemetry.
-- Only the normalized route is retained; the token in the path is not.
BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.telemetry_path_allowed_pre_0663(text)') IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0663;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT p_path = '/media/speech/:id'
        OR public.telemetry_path_allowed_pre_0663(p_path)
$$;

REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
    FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
