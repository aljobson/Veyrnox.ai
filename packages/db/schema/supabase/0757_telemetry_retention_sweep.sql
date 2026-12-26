-- 0757_telemetry_retention_sweep.sql
-- ADR-0321 amendment 1: the Privacy Policy says hourly page counts are deleted
-- after about 90 days. Until now that ran only inside telemetry_ingest, so
-- turning collection off would have kept old rows. This runs daily either way.

CREATE OR REPLACE FUNCTION public.telemetry_retention_sweep()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_traffic INTEGER;
    v_routes  INTEGER;
BEGIN
    DELETE FROM public.traffic_hourly WHERE hour < now() - interval '90 days';
    GET DIAGNOSTICS v_traffic = ROW_COUNT;
    DELETE FROM public.route_usage_hourly WHERE hour < now() - interval '90 days';
    GET DIAGNOSTICS v_routes = ROW_COUNT;
    RETURN v_traffic + v_routes;
END $$;

-- Called by pg_cron as the owner; no API role needs it.
REVOKE ALL ON FUNCTION public.telemetry_retention_sweep() FROM PUBLIC, anon, authenticated, service_role;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
    PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'veyrnox-telemetry-retention';
    PERFORM cron.schedule('veyrnox-telemetry-retention', '17 3 * * *', 'SELECT public.telemetry_retention_sweep()');
END $$;
