-- 0717 — HappyWan text to video (Alibaba, via Crun) staged INACTIVE: no route row, so nothing can buy it (ADR-0256).
-- `crun:happywan-t2v`, sold as one 5 s unit at 720P with sound (audio pinned on in the adapter).
--
-- Source (docs.crun.ai/models/happywan/text-to-video.json, read 2026-12-20; crun.ai/models, read 2026-12-20):
--   list price from $0.0625/s at 720P, so 5 s = $0.3125 supplier cost (the higher of the two quoted figures, so the
--   50% floor holds at list). Price set by the owner 2026-12-20: 97 credits, the 50% minimum on Crun list price.
-- Cost per credit: $0.3125 / 97 = $0.00322, under the $0.003245 floor (ADR-0386, ceil(round(cost x 206, 1) x 1.5)).
-- NOT established: a billed run (cost, length, audio, output host on the R2 copy allowlist), output quality.
-- Safe to apply before or after the Worker deploy while inactive. Idempotent; an existing row is never overwritten.
-- Activation is a later migration: the route row and active = true, after the owner's paid probe
--   (node scripts/probe-crun.mjs happywan).

BEGIN;

INSERT INTO public.model_catalog
  (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
  ('happywan', 'HappyWan', 'crun', 'crun:happywan-t2v', 'text-to-video', 97, 0.3125, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.id = 'happywan' AND c.provider = 'crun' AND c.provider_endpoint = 'crun:happywan-t2v'
       AND c.modality = 'text-to-video' AND c.cost_unit = 'per_generation' AND NOT c.gated_flag AND NOT c.active
       AND c.credits_5s = 97 AND c.provider_cost_per_unit = 0.3125
       AND round(c.provider_cost_per_unit * 100000) <= c.credits_5s * 3245;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected the staged, inactive HappyWan row at 97 credits inside the floor, found % rows', n;
    END IF;
END $$;

COMMIT;
