-- 0700 — Faster Kling template swaps on Crun: private catalog rows, switched OFF (ADR-0351 amendment 24, ADR-0256).
--
-- What this adds: one server-only catalog row, `kling-v3-omni-swap-crun`, and its one Crun route. Applying it changes nothing
-- for customers: the row is inactive, its route is on standby, and it is dispatched only for the account ids named in the
-- `templateSwapRoute` runtime setting, which is absent. The O1 rows (0579, 0580) are not touched: they stay for replay and rollback.
--
-- Price: 203 credits per 5 s, the same as O1. Cost: Crun publishes NO price for kling/v3-omni-r2v with a reference video. The
-- figure here is O1's, 100 / 206 Crun credits per $1 = $0.4854, and is an ASSUMPTION. Read the charge of the first paid run and
-- correct it before the row is switched on for customers. The 0641 floor is 203 x $0.003245 = $0.6587, or 135 Crun credits a job.
--
-- Switching it on is a separate, guarded forward migration that sets active = true and the route's state.
-- Idempotent. Rollback: remove the runtime setting. The rows are kept, so jobs already at Crun still poll, complete or refund.

BEGIN;

INSERT INTO public.model_catalog
    (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
    ('kling-v3-omni-swap-crun', 'Kling O1 · Reference', 'crun', 'crun:kling/v3-omni-r2v', 'video-to-video', 203, 0.4854, 'per_second', 5, false, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT 'kling-v3-omni-swap-crun', 'crun', 'crun:kling/v3-omni-r2v', 0.4854, 'per_second', 5, 1, 'standby', 'licensed_reseller',
       'ASSUMPTION, not a probe: contract read from docs.crun.ai/models/kling/v3-omni-reference-to-video.json on 2026-12-17; no price is published with a reference video, so the cost is copied from Kling O1 (100 Crun credits per 5 s at 720p, 206 credits per $1). Replace with the charge of the first paid run before activation.'
 WHERE NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = 'kling-v3-omni-swap-crun');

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
       AND priority = 1 AND provenance = 'licensed_reseller' AND cost_per_unit = 0.4854;
    IF n <> 1 OR (SELECT count(*) FROM public.model_routes WHERE model_id = 'kling-v3-omni-swap-crun') <> 1 THEN
        RAISE EXCEPTION 'Expected exactly one Crun route on the private Kling v3 Omni swap row';
    END IF;
END $$;

COMMIT;
