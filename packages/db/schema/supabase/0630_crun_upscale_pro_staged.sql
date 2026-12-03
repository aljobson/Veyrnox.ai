-- 0630 — Upscale Pro (2 credits), staged INACTIVE: no route row, so nothing can buy it. ADR-0256 amendment 2026-11-30.
-- A new offer, not a route of Topaz (Crun's model is different). `crun:image-upscale-pro` with High clarity pinned in the Worker.
--
-- Evidence (owner's paid probes, 2026-11-29, Crun prod key; docs.crun.ai/ai-tools/image-upscale-pro.md):
--   tasks 04ae3880-b139-4e97-acd9-c67e4999977a and 1ffb64fc-b9fe-410b-9bc3-3fbdabbf076a: 540x720 JPEG -> 1536x2048 PNG,
--   High, 6 Crun credits each, 17 s and 23 s. Ultra cost 7.5 and looked no better.
-- Cost at the owner's top-up rate of 206 Crun credits per $1: 6 / 206 = $0.0292. Floor (credits x 0.01796):
--   2 credits = $0.0359 >= $0.0292 (ADR-0037).
-- NOT established: a real photograph (the probe source was anime art), a source longer than 720 px (the Worker refuses
--   above 1024 px), and that Crun fetches our signed R2 links.
-- Safe to apply before or after the Worker deploy while inactive. Idempotent; an existing row is never overwritten.
-- Activation is a later migration: the route row and active = true, after the Worker is live.

BEGIN;

INSERT INTO public.model_catalog
  (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
  ('upscale-pro', 'Upscale Pro', 'crun', 'crun:image-upscale-pro', 'image-to-image', 2, 0.0292, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.id = 'upscale-pro' AND c.provider = 'crun' AND c.provider_endpoint = 'crun:image-upscale-pro'
       AND c.modality = 'image-to-image' AND c.cost_unit = 'per_generation' AND NOT c.gated_flag
       AND c.credits_5s = 2 AND c.provider_cost_per_unit = 0.0292
       AND round(c.provider_cost_per_unit * 100000) <= c.credits_5s * 1796;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected the staged Upscale Pro row at 2 credits inside the floor, found % rows', n;
    END IF;
END $$;

COMMIT;
