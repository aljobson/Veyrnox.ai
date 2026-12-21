-- 0717 — HappyWan text to video (Alibaba, via Crun) staged INACTIVE: no route row, so nothing can buy it (ADR-0256).
-- `crun:happywan-t2v`, sold as one 5 s unit at 720P with sound (audio pinned on in the adapter).
--
-- Evidence (owner's paid probe, 2026-12-21, Crun prod key, scripts/probe-crun.mjs happywan, model happywan-t2v, 5 s 720P):
--   task 54306b7b-3ab1-4933-b16e-8b05a9a69bea: success after 172 s; Crun log (crun.ai/logs) Success, 70 Crun credits, 168 s.
--   Output static.mediaoss.bar (already on the R2 copy allowlist), video/mp4 4,748,482 bytes.
-- Cost at the owner's top-up rate of 206 Crun credits per $1: 70 / 206 = $0.3398 (provider_cost_per_unit).
-- Price: owner decision 2026-12-21, 105 credits = the 50% minimum on the measured charge: ceil(round(0.3398 x 206, 1) x 1.5)
--   = ceil(70.0 x 1.5) = 105. The 97 staged on 2026-12-20 was priced off list ($0.3125) and gave only a 39% margin on the
--   measured 70-credit charge; this replaces it. Floor (cost x 1,000,000 <= credits x 3245): 339,800 <= 340,725.
-- NOT established: a second charge (one sample), aspect ratios other than 16:9, output quality beyond the probe.
-- Idempotent. Activation is 0718 (route row and active = true).

BEGIN;

INSERT INTO public.model_catalog
  (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
  ('happywan', 'HappyWan', 'crun', 'crun:happywan-t2v', 'text-to-video', 105, 0.3398, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.id = 'happywan' AND c.provider = 'crun' AND c.provider_endpoint = 'crun:happywan-t2v'
       AND c.modality = 'text-to-video' AND c.cost_unit = 'per_generation' AND NOT c.gated_flag AND NOT c.active
       AND c.credits_5s = 105 AND c.provider_cost_per_unit = 0.3398
       AND round(c.provider_cost_per_unit * 1000000) <= c.credits_5s * 3245;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected the staged, inactive HappyWan row at 105 credits inside the floor, found % rows', n;
    END IF;
END $$;

COMMIT;
