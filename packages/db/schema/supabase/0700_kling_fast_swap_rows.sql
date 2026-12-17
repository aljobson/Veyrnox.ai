-- 0700 — Faster Kling template swaps on Crun: private catalog rows (ADR-0351 amendment 24, ADR-0256).
--
-- What this adds: two server-only catalog rows, `kling-v3-omni-swap-crun` and `kling-v4-swap-crun`, each with its one Crun route.
-- Applying it changes nothing for customers: the rows are active but private, so no catalog lists them, no request may name them,
-- and they are dispatched only for the accounts named in the `templateSwapRoute` runtime setting, which is absent. The O1 rows
-- (0579, 0580) are not touched: they stay for replay and rollback.
--
-- The routes stay on standby. A swap is sent to its row's own endpoint, and the sweep and the callback read a route in any state, so a
-- job still runs, completes and refunds. Standby only means that no job_attempts line is written for it.
--
-- The names are the true models: a job's content record shows the catalog name.
--
-- v3 Omni price: 203 credits per 5 s, the same as O1. Cost: Crun publishes NO price for kling/v3-omni-r2v with a reference video. The
-- figure here is O1's, 100 / 206 Crun credits per $1 = $0.4854, and is an ASSUMPTION. Read the charge of the first paid run and
-- correct it before the row serves customers; above 135 Crun credits the test stops. The 0641 floor is 203 x $0.003245 = $0.6587,
-- or 135 Crun credits a job.
--
-- v4 price: 255 credits per 5 s, its own. Cost: 17 Crun credits a billed second with a reference video, and the clip's seconds
-- (rounded up) are billed as well as the output's: (5 + 5) x 17 = 170, / 206 per $1 = $0.8252. 170 x 1.5 = 255. The 0641 floor is
-- 255 x $0.003245 = $0.8275. A clip over 5.00 s would bill 11 seconds and break it, so the server refuses one on this route.
--
-- It also admits the new read, GET /api/v1/template-swaps/:id/offer, to the privacy-safe aggregate telemetry (0699 pattern). Only the
-- normalized path is kept.
--
-- ORDER: deploy the code before applying this. Older code does not know these ids are private, so it would list the active rows
-- in the public catalog and sell them directly. For the same reason, set the two rows inactive before rolling the code back.
--
-- Idempotent. Rollback: remove the runtime setting. The rows are kept, so jobs already at Crun still poll, complete or refund.

BEGIN;

SET LOCAL lock_timeout = '5s';

INSERT INTO public.model_catalog
    (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
    ('kling-v3-omni-swap-crun', 'Kling 3.0 Omni · Reference', 'crun', 'crun:kling/v3-omni-r2v', 'video-to-video', 203, 0.4854, 'per_second', 5, false, true),
    ('kling-v4-swap-crun', 'Kling 4.0 · Reference', 'crun', 'crun:kling/v4-r2v', 'video-to-video', 255, 0.8252, 'per_second', 5, false, true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT 'kling-v3-omni-swap-crun', 'crun', 'crun:kling/v3-omni-r2v', 0.4854, 'per_second', 5, 1, 'standby', 'licensed_reseller',
       'ASSUMPTION, not a probe: contract read from docs.crun.ai/models/kling/v3-omni-reference-to-video.json on 2026-12-17; no price is published with a reference video, so the cost is copied from Kling O1 (100 Crun credits per 5 s at 720p, 206 credits per $1). Replace with the charge of the first paid run before it serves customers.'
 WHERE NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = 'kling-v3-omni-swap-crun');

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT 'kling-v4-swap-crun', 'crun', 'crun:kling/v4-r2v', 0.8252, 'per_second', 5, 1, 'standby', 'licensed_reseller',
       'Documented price, not a probe: the Crun docs for kling/v4-r2v, read on 2026-12-17, give 17 Crun credits per billed second at 720p with a reference video, for the clip seconds (rounded up) plus the output seconds: 170 for a 5.00 s clip and a 5 s output, 206 credits per $1. Confirm against the charge of the first paid run before it serves customers.'
 WHERE NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = 'kling-v4-swap-crun');

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog
     WHERE id = 'kling-v3-omni-swap-crun' AND provider = 'crun' AND provider_endpoint = 'crun:kling/v3-omni-r2v'
       AND modality = 'video-to-video' AND credits_5s = 203 AND provider_cost_per_unit = 0.4854
       AND cost_unit = 'per_second' AND billing_seconds = 5 AND gated_flag = false;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected one private Kling v3 Omni swap row at 203 credits on Crun, found %', n;
    END IF;

    SELECT count(*) INTO n FROM public.model_routes
     WHERE model_id = 'kling-v3-omni-swap-crun' AND supplier = 'crun' AND endpoint = 'crun:kling/v3-omni-r2v'
       AND priority = 1 AND state = 'standby' AND provenance = 'licensed_reseller' AND cost_per_unit = 0.4854;
    IF n <> 1 OR (SELECT count(*) FROM public.model_routes WHERE model_id = 'kling-v3-omni-swap-crun') <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one standby Crun route on the private Kling v3 Omni swap row';
    END IF;

    SELECT count(*) INTO n FROM public.model_catalog
     WHERE id = 'kling-v4-swap-crun' AND provider = 'crun' AND provider_endpoint = 'crun:kling/v4-r2v'
       AND modality = 'video-to-video' AND credits_5s = 255 AND provider_cost_per_unit = 0.8252
       AND cost_unit = 'per_second' AND billing_seconds = 5 AND gated_flag = false;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected one private Kling v4 swap row at 255 credits on Crun, found %', n;
    END IF;

    SELECT count(*) INTO n FROM public.model_routes
     WHERE model_id = 'kling-v4-swap-crun' AND supplier = 'crun' AND endpoint = 'crun:kling/v4-r2v'
       AND priority = 1 AND state = 'standby' AND provenance = 'licensed_reseller' AND cost_per_unit = 0.8252;
    IF n <> 1 OR (SELECT count(*) FROM public.model_routes WHERE model_id = 'kling-v4-swap-crun') <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one standby Crun route on the private Kling v4 swap row';
    END IF;
END $$;

DO $$
BEGIN
    IF to_regprocedure('public.telemetry_path_allowed_pre_0700(text)') IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0700;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
    SELECT p_path = '/api/v1/template-swaps/:id/offer'
        OR public.telemetry_path_allowed_pre_0700(p_path)
$$;

REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
    FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
