-- 0668 — MAGI-2 text to video (Sand AI) on Crun, staged INACTIVE: no route row, so nothing can buy it (ADR-0256).
-- `crun:sandai/magi-2-t2v`, sold as one 5 s unit at 1080p with sound (generate_audio pinned on in the Worker).
--
-- Source (docs.crun.ai/models/sandai/magi-2-text-to-video and crun.ai/models/magi-2, read 2026-12-06):
--   durations 4-30 s, 1080p only, aspects 16:9 9:16 1:1 4:3 3:4 21:9, native audio, 17 Crun credits per second.
-- Cost at the owner's top-up rate of 206 Crun credits per $1: 5 s x 17 = 85 Crun credits = $0.4126. Floor (credits x
--   0.01796, ADR-0037): 23 credits = $0.4131 >= $0.4126. A published price, NOT an invoice: no billed probe yet.
-- NOT established: a billed run (cost, length, audio, output host on the R2 copy allowlist), output quality, and
--   whether generate_audio changes the price.
-- Safe to apply before or after the Worker deploy while inactive. Idempotent; an existing row is never overwritten.
-- Activation is a later migration: the route row and active = true, after the owner's paid probe
--   (node scripts/probe-crun.mjs magi-2).

BEGIN;

INSERT INTO public.model_catalog
  (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
  ('magi-2', 'MAGI-2', 'crun', 'crun:sandai/magi-2-t2v', 'text-to-video', 23, 0.4126, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.id = 'magi-2' AND c.provider = 'crun' AND c.provider_endpoint = 'crun:sandai/magi-2-t2v'
       AND c.modality = 'text-to-video' AND c.cost_unit = 'per_generation' AND NOT c.gated_flag AND NOT c.active
       AND c.credits_5s = 23 AND c.provider_cost_per_unit = 0.4126
       AND round(c.provider_cost_per_unit * 100000) <= c.credits_5s * 1796;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected the staged, inactive MAGI-2 row at 23 credits inside the floor, found % rows', n;
    END IF;
END $$;

COMMIT;
