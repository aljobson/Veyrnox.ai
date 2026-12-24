-- 0736 — Nano Banana 3 (Google, via Crun) staged INACTIVE: no route row, so nothing can buy it (ADR-0256).
-- Two offers on Crun's one model, google/nano-banana-3: text to image, and photo edit with one to eight photos.
-- The adapter pins 2K, the size Nano Banana Pro sells.
--
-- Cost: Crun's price list, read 2026-12-24, shows 2.8 credits for a 2K image: 2.8 / 206 = $0.0136 at the owner's
-- top-up rate. Price: ceil(2.8 x 1.5) = 5 credits (ADR-0386). Floor: 13,600 <= 5 x 3,245 = 16,225.
-- NOT established: what Crun bills, the output size, format and host, or picture quality. No paid run was made.
-- Idempotent. Activation is a later migration, after a paid proof of each offer.

BEGIN;

INSERT INTO public.model_catalog
  (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES
  ('nano-banana-3', 'Nano Banana 3', 'crun', 'crun:google/nano-banana-3', 'text-to-image', 5, 0.0136, 'per_generation', NULL, false, false),
  ('nano-banana-3-edit', 'Nano Banana 3 Edit', 'crun', 'crun:google/nano-banana-3-edit', 'image-to-image', 5, 0.0136, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;

-- Checks identity and price only, so a replay after activation still passes.
DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE ((c.id = 'nano-banana-3' AND c.provider_endpoint = 'crun:google/nano-banana-3' AND c.modality = 'text-to-image')
         OR (c.id = 'nano-banana-3-edit' AND c.provider_endpoint = 'crun:google/nano-banana-3-edit' AND c.modality = 'image-to-image'))
       AND c.provider = 'crun' AND c.cost_unit = 'per_generation' AND NOT c.gated_flag
       AND c.credits_5s = 5 AND c.provider_cost_per_unit = 0.0136
       AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric;
    IF n <> 2 THEN
        RAISE EXCEPTION 'Expected two Nano Banana 3 offers at 5 credits inside the floor, found %', n;
    END IF;
END $$;

COMMIT;
