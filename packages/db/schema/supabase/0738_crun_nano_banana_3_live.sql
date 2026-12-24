-- 0738 — Nano Banana 3 and Nano Banana 3 Edit go live at 5 credits: both catalog rows on, one active Crun route each
-- (ADR-0256, ADR-0386). New Crun-only offers, so there is nothing to fail over to; a job Crun refuses is refunded.
--
-- Evidence (owner's paid probes, 2026-12-24, Crun prod key, scripts/probe-crun.mjs; charges read in crun.ai/logs):
--   nano-banana-3       task f2738334-58b1-49ed-8292-cb7180d5d74c: 2.8 Crun credits, 15 s, 2720x1530 JPEG, 1,985,238 bytes.
--   nano-banana-3-edit  task b5e2edf8-470d-47c1-bce4-6ea7b8b7b9a4: 2.8 Crun credits, 16 s, 2720x1530 JPEG, 1,870,034 bytes, one photo.
--   Both outputs on static.mediaoss.bar (on the R2 copy allowlist). The charge matches 0736: 2.8 / 206 = $0.0136, 5 credits.
-- NOT established: a second run of either, other aspect ratios, more than one photo, or people.
-- Apply after 0736 and after the Worker with crun:google/nano-banana-3 is live.
-- Idempotent. Rollback: a forward migration setting active = false for both rows.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = true, updated_at = now()
     WHERE provider = 'crun' AND cost_unit = 'per_generation' AND NOT gated_flag
       AND credits_5s = 5 AND provider_cost_per_unit = 0.0136
       AND ((id = 'nano-banana-3' AND provider_endpoint = 'crun:google/nano-banana-3' AND modality = 'text-to-image')
         OR (id = 'nano-banana-3-edit' AND provider_endpoint = 'crun:google/nano-banana-3-edit' AND modality = 'image-to-image'));
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected both Nano Banana 3 rows at 5 credits and cost 0.0136, updated %', affected;
    END IF;
END $$;

INSERT INTO public.model_routes
  (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT c.id, 'crun', c.provider_endpoint, c.provider_cost_per_unit, 'per_generation', NULL, 1, 'active', 'licensed_reseller', p.proof
  FROM (VALUES
        ('nano-banana-3', 'probe 2026-12-24 (owner): google/nano-banana-3 task f2738334-58b1-49ed-8292-cb7180d5d74c success, 2.8 Crun credits (Crun log 15 s), 2720x1530 JPEG on static.mediaoss.bar; new Crun-only offer (0738)'),
        ('nano-banana-3-edit', 'probe 2026-12-24 (owner): crun:google/nano-banana-3-edit (sends Crun model google/nano-banana-3) with one photo, task b5e2edf8-470d-47c1-bce4-6ea7b8b7b9a4 success, 2.8 Crun credits (Crun log 16 s), 2720x1530 JPEG on static.mediaoss.bar; new Crun-only offer (0738)')
       ) AS p(model_id, proof)
  JOIN public.model_catalog c ON c.id = p.model_id
 WHERE NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = c.id)
ON CONFLICT (model_id, priority) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id = c.id
     WHERE c.id IN ('nano-banana-3', 'nano-banana-3-edit') AND c.active
       AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric
       AND r.priority = 1 AND r.state = 'active' AND r.supplier = 'crun' AND r.endpoint = c.provider_endpoint
       AND r.cost_per_unit = c.provider_cost_per_unit AND r.parity_record IS NOT NULL;
    IF n <> 2 THEN
        RAISE EXCEPTION 'Expected both Nano Banana 3 offers active on one proved Crun route each, found %', n;
    END IF;
END $$;

COMMIT;
