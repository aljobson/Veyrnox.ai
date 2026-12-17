-- 0701 — Drop the withdrawn template-swap offer read from the aggregate telemetry allowlist (ADR-0351 amendment 24).
--
-- GET /api/v1/template-swaps/:id/offer was removed by KLING-V4-DEFAULT-01 (PR A). 0700 admitted that path to telemetry; this
-- migration takes it out again so the allowlist matches lib/adminRouteInventory.json. Nothing else changes.
--
-- ORDER: apply after 0700 (it needs telemetry_path_allowed_pre_0700, which 0700 creates). Database Architect reviews it before any run.
-- Idempotent. Rollback: re-apply 0700's telemetry block (the function body with the offer path OR-ed back in).

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT public.telemetry_path_allowed_pre_0700(p_path)
       AND p_path NOT IN ('/api/v1/template-swaps/:id/offer')
$$;

REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
    FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
