-- ADR-0051 (second factor, 0789). middleware.js refuses a token without a second
-- factor on /api/v1 once the account has a verified authenticator. PostgREST also
-- serves people's own tokens and never passes the middleware, so the same rule runs
-- here before every request, whichever table or function it names.
-- Requests with no signed-in person (service_role, anon) return at once.
-- To turn it off: ALTER ROLE authenticator RESET pgrst.db_pre_request;
--                 NOTIFY pgrst, 'reload config';
CREATE OR REPLACE FUNCTION public.rest_mfa_guard() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid();
BEGIN
  IF actor IS NOT NULL AND NOT private.editor_manual_mfa_satisfied(actor) THEN
    RAISE EXCEPTION 'MFA_REQUIRED' USING ERRCODE = 'PT403';
  END IF;
END $$;

-- PostgREST calls it as the request's own role, so every API role needs EXECUTE:
-- a role without it would have all its requests refused.
REVOKE ALL ON FUNCTION public.rest_mfa_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rest_mfa_guard() TO anon, authenticated, service_role;

DO $$ BEGIN
  -- Supabase owns this role; a bare replay database does not have it.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
    ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.rest_mfa_guard';
  END IF;
END $$;
NOTIFY pgrst, 'reload config';
