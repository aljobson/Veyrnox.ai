-- 0718 — HappyWan text to video goes live at 105 credits: catalog row on, one active Crun route (ADR-0256, ADR-0386).
-- A new Crun-only offer, so there is one route and nothing to fail over to; a job Crun refuses is refunded.
--
-- Evidence (owner's paid probe, 2026-12-21, Crun prod key, scripts/probe-crun.mjs happywan):
--   task 54306b7b-3ab1-4933-b16e-8b05a9a69bea: success after 172 s, 70 Crun credits (Crun log: 168 s), output
--   static.mediaoss.bar (on the R2 copy allowlist), video/mp4 4,748,482 bytes. Price 105 credits per 0717.
-- Apply after 0717 and after the Worker with crun:happywan-t2v is live.
-- Idempotent. Rollback: a forward migration setting active = false for 'happywan'.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = true, updated_at = now()
     WHERE id = 'happywan' AND provider = 'crun' AND provider_endpoint = 'crun:happywan-t2v'
       AND modality = 'text-to-video' AND cost_unit = 'per_generation' AND NOT gated_flag
       AND credits_5s = 105 AND provider_cost_per_unit = 0.3398;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one happywan/crun row at 105 credits and cost 0.3398, updated %', affected;
    END IF;
END $$;

INSERT INTO public.model_routes
  (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT c.id, 'crun', c.provider_endpoint, c.provider_cost_per_unit, 'per_generation', NULL, 1, 'active', 'licensed_reseller',
       'probe 2026-12-21 (owner): happywan-t2v task 54306b7b-3ab1-4933-b16e-8b05a9a69bea success after 172 s, 70 Crun credits (Crun log 168 s), output static.mediaoss.bar video/mp4 4,748,482 bytes; new Crun-only offer (0718)'
  FROM public.model_catalog c
 WHERE c.id = 'happywan' AND c.provider = 'crun'
   AND NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = c.id)
ON CONFLICT (model_id, priority) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.id = 'happywan' AND c.active AND c.provider = 'crun' AND c.provider_endpoint = 'crun:happywan-t2v'
       AND c.credits_5s = 105 AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected happywan active at 105 credits inside the floor, found % rows', n;
    END IF;
    SELECT count(*) INTO n FROM public.model_routes r
     WHERE r.model_id = 'happywan' AND r.priority = 1 AND r.state = 'active' AND r.supplier = 'crun'
       AND r.endpoint = 'crun:happywan-t2v' AND r.cost_per_unit = 0.3398 AND r.parity_record IS NOT NULL;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected one active Crun route for happywan, found %', n;
    END IF;
END $$;

COMMIT;
