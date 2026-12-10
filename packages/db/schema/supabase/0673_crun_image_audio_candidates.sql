-- 0673 — Finish the no-new-spend part of CRUN-first image/audio routing.
--
-- * FLUX.2 Pro 1K (the no-seed kie alias) moves to the already-proved CRUN FLUX.2 Pro route. Migration 0581 paid for
--   and inspected that exact CRUN model at 1K; this alias is a strict subset of the proved request (same prompt,
--   aspect set and 1K output, without a seed). kie remains active second.
-- * Nano Banana Pro text and edit receive poll-only CRUN standby routes. CRUN documents both under
--   google/nano-banana-pro at 2K, with img_urls only on edit. They remain standby until paid output, copy and charge
--   evidence exists; this migration cannot make an unproved image route customer-facing.
-- * Qwen Voice Design receives a standby CRUN route beside its still-inactive fal catalog row. The Worker supports
--   the documented 600-character / textual-voice contract, but activation remains a separate paid proof decision.
--
-- Costs use the owner's actual top-up rate of 206 CRUN credits per US dollar (not the advertised largest tier):
-- Nano Banana Pro and Qwen Voice Design each billed 8 / 206 = $0.0388 in the paid 2026-12-10 proofs. That cost
-- requires 12 Veyrnox credits at the current 3,245-microusd ADR-0037 floor, so the activation migration must reprice
-- the live 9-credit Nano Pro offers to 12. The inactive Voice Design offer is already 28 credits and stays there.
-- No catalog price or active flag changes here.
--
-- Deploy the Worker adapter and capability records before applying. Idempotent. Rollback: a forward migration that
-- reorders FLUX 1K to kie first and disables the three standby candidates.

BEGIN;

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
SELECT 'flux-2-pro-1k-kie', 'crun', 'crun:flux-2-pro-no-seed', 0.0243, 'per_generation', NULL,
       (SELECT COALESCE(max(priority), 0) + 1 FROM public.model_routes WHERE model_id = 'flux-2-pro-1k-kie'),
       'standby', 'licensed_reseller'
 WHERE EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'flux-2-pro-1k-kie' AND active)
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE affected BIGINT; reordered JSONB;
BEGIN
    UPDATE public.model_routes
       SET state = 'active',
           parity_record = 'proof inherited from 0581: CRUN flux-2-pro, 1K PNG, task 60502ccf-d8a8-4000-925b-383d5e054994 success in 18 s, 5 CRUN credits, 1008x1008; this no-seed alias is a strict request subset',
           updated_at = statement_timestamp()
     WHERE model_id = 'flux-2-pro-1k-kie' AND supplier = 'crun' AND endpoint = 'crun:flux-2-pro-no-seed'
       AND cost_per_unit = 0.0243 AND cost_unit = 'per_generation' AND billing_seconds IS NULL
       AND state IN ('standby', 'active') AND provenance = 'licensed_reseller';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one CRUN FLUX 1K alias route to activate, updated %', affected;
    END IF;

    IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'flux-2-pro-1k-kie' AND provider <> 'crun') THEN
        SELECT public.model_route_reorder(
            'flux-2-pro-1k-kie',
            (SELECT array_agg(id ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority)
               FROM public.model_routes WHERE model_id = 'flux-2-pro-1k-kie' AND state = 'active'),
            'CRUN first for the proved FLUX.2 Pro 1K no-seed alias (0673)'
        ) INTO reordered;
        IF reordered->>'ok' IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'Could not put CRUN first for flux-2-pro-1k-kie: %', reordered;
        END IF;
    END IF;

    SELECT count(*) INTO affected FROM public.model_catalog
     WHERE id = 'flux-2-pro-1k-kie' AND active AND provider = 'crun' AND provider_endpoint = 'crun:flux-2-pro-no-seed'
       AND provider_cost_per_unit = 0.0243 AND cost_unit = 'per_generation' AND billing_seconds IS NULL
       AND credits_5s = 8 AND round(provider_cost_per_unit * 100000) <= credits_5s * 1796;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected active FLUX 1K alias on CRUN at 8 credits, found % rows', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE model_id = 'flux-2-pro-1k-kie' AND state = 'active'
       AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:flux-2-pro-no-seed')
         OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:flux-2/pro-text-to-image'));
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected CRUN first and kie second for FLUX 1K alias, found % routes', affected;
    END IF;
END $$;

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
SELECT v.model_id, 'crun', v.endpoint, v.cost, 'per_generation', NULL,
       (SELECT COALESCE(max(r.priority), 0) + 1 FROM public.model_routes r WHERE r.model_id = v.model_id),
       'standby', 'licensed_reseller'
  FROM (VALUES
        ('nano-banana-pro-grsai', 'crun:google/nano-banana-pro', 0.0388::numeric),
        ('nano-banana-pro-edit-grsai', 'crun:google/nano-banana-pro-edit', 0.0388::numeric),
        ('qwen-3-tts-voice-design', 'crun:qwen3-tts/voice-design', 0.0388::numeric)
       ) AS v(model_id, endpoint, cost)
  JOIN public.model_catalog c ON c.id = v.model_id
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE affected BIGINT;
BEGIN
    SELECT count(*) INTO affected
      FROM public.model_routes
     WHERE supplier = 'crun' AND state = 'standby' AND parity_record IS NULL
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_generation' AND billing_seconds IS NULL
       AND ((model_id = 'nano-banana-pro-grsai' AND endpoint = 'crun:google/nano-banana-pro' AND cost_per_unit = 0.0388)
         OR (model_id = 'nano-banana-pro-edit-grsai' AND endpoint = 'crun:google/nano-banana-pro-edit' AND cost_per_unit = 0.0388)
         OR (model_id = 'qwen-3-tts-voice-design' AND endpoint = 'crun:qwen3-tts/voice-design' AND cost_per_unit = 0.0388));
    IF affected <> 3 THEN
        RAISE EXCEPTION 'Expected three unproved CRUN image/audio standby candidates, found %', affected;
    END IF;

    IF EXISTS (SELECT 1 FROM public.model_catalog
                WHERE id IN ('nano-banana-pro-grsai', 'nano-banana-pro-edit-grsai') AND provider = 'crun') THEN
        RAISE EXCEPTION 'Nano Banana Pro cannot move to CRUN before paid parity evidence';
    END IF;
    IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'qwen-3-tts-voice-design' AND active) THEN
        RAISE EXCEPTION 'Qwen Voice Design must remain inactive pending paid output verification';
    END IF;
END $$;

COMMIT;
