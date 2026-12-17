-- Admit the read-only store purchase status route to privacy-safe aggregate telemetry.
-- Only the normalized route is retained; the transactionId query value never enters telemetry.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF to_regprocedure('public.telemetry_path_allowed_pre_0699(text)') IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0699;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT p_path = '/api/v1/store-purchases/status'
        OR public.telemetry_path_allowed_pre_0699(p_path)
$$;

REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
    FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
