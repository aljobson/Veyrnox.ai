-- 0739 — Seedance 2.6 Flash (ByteDance, via Crun) staged INACTIVE, text to video and photo to video: no route rows, so
-- nothing can buy either (ADR-0256). Both make one clip with sound, sold in 5 s units at 720p; 1080p is a capability tier.
--
-- List price, not a bill (crun.ai/pricing, read 2026-12-24): 13 Crun credits a second at 720p, 26 at 1080p, no video input.
-- Crun marks these as estimates: "final charges are based on actual official Token usage".
-- Cost at 206 Crun credits per $1: 65 / 206 = $0.3155 for 5 s at 720p (provider_cost_per_unit).
-- Price (ADR-0386, Crun credits x 1.5): ceil(65 x 1.5) = 98. 1080p: ceil(130 x 1.5) = 195, set by the capability tier.
--   Floor (cost x 1,000,000 <= credits x 3245): 315,500 <= 318,010.
-- NOT established: any billed charge, output host, output size (the sweep refuses a video over 60 MB), or quality.
-- Idempotent. Activation is a later migration (route rows and active = true) after the owner's paid probes.

BEGIN;

INSERT INTO public.model_catalog
  (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
  ('seedance-2.6-flash', 'Seedance 2.6 Flash', 'crun', 'crun:bytedance/seedance2-6-flash-t2v', 'text-to-video', 98, 0.3155, 'per_generation', NULL, false, false),
  ('seedance-2.6-flash-photo', 'Seedance 2.6 Flash · Photo', 'crun', 'crun:bytedance/seedance2-6-flash-i2v', 'image-to-video', 98, 0.3155, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;

-- Replay-safe after activation: this checks the contract and price, not the active flag.
DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.provider = 'crun' AND c.cost_unit = 'per_generation' AND NOT c.gated_flag
       AND c.credits_5s = 98 AND c.provider_cost_per_unit = 0.3155
       AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric
       AND ((c.id = 'seedance-2.6-flash' AND c.provider_endpoint = 'crun:bytedance/seedance2-6-flash-t2v' AND c.modality = 'text-to-video')
         OR (c.id = 'seedance-2.6-flash-photo' AND c.provider_endpoint = 'crun:bytedance/seedance2-6-flash-i2v' AND c.modality = 'image-to-video'));
    IF n <> 2 THEN
        RAISE EXCEPTION 'Expected both Seedance 2.6 Flash rows at 98 credits inside the floor, found %', n;
    END IF;
END $$;

COMMIT;
