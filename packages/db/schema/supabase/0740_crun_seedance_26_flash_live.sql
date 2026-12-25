-- 0740 — Seedance 2.6 Flash and its photo version go live at 99 credits per 5 s, 720p only: both catalog rows on at the billed
-- cost, one active Crun route each (ADR-0256, ADR-0386). New Crun-only offers: nothing to fail over to, a refused job is refunded.
--
-- Evidence (owner's paid probes, 2026-12-25, Crun prod key, scripts/probe-crun.mjs; charges read in crun.ai/logs):
--   text   task e5f715f8-d3ad-4299-8a8b-b1cf165e50ea: 65.73 Crun credits, 82 s, 5.06 s 1280x720 H.264 with sound, 4,198,505 bytes.
--   photo  task 92c18957-dda5-48ad-93e3-0b45a01bf729: 65.73 Crun credits, 87 s, 5.06 s 1280x720 H.264 with sound, 5,515,992 bytes.
--   long   task ea784d77-4a5a-486e-bdca-fa565636034a: 391.69 Crun credits, 152 s, 30.08 s 1280x720 H.264 with sound, 24,684,848
--          bytes (the copy limit is 60 MB). Six units cover it: 391.69 x 1.5 = 588 <= 594.
--   All outputs on static.mediaoss.bar (on the R2 copy allowlist).
-- Price: 0739 staged the list price (65 Crun credits, 98 ours). Crun billed 65.73, so 65.73 / 206 = $0.3191 and
--   ceil(65.73 x 1.5) = 99. Floor (cost x 1,000,000 <= credits x 3245): 319,100 <= 321,255. Longer clips cost whole 5 s units.
-- 1080p is not sold: a 30 s 1080p probe (task 44349123-52d1-44b7-8d68-dc2d5f4aeef9, 786.88 Crun credits, 24,988,774 bytes) came back
--   as 10-bit HEVC, which some browsers cannot play. The Worker of this change refuses the choice.
-- NOT established: a photo clip longer than 5 s, people, or aspect ratios other than 16:9.
-- Apply after 0739 and after the Worker without the 1080p choice is live.
-- Idempotent. Rollback: a forward migration setting active = false for both rows.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = true, credits_5s = 99, provider_cost_per_unit = 0.3191, updated_at = now()
     WHERE provider = 'crun' AND cost_unit = 'per_generation' AND NOT gated_flag
       AND ((credits_5s = 98 AND provider_cost_per_unit = 0.3155) OR (credits_5s = 99 AND provider_cost_per_unit = 0.3191))
       AND ((id = 'seedance-2.6-flash' AND provider_endpoint = 'crun:bytedance/seedance2-6-flash-t2v' AND modality = 'text-to-video')
         OR (id = 'seedance-2.6-flash-photo' AND provider_endpoint = 'crun:bytedance/seedance2-6-flash-i2v' AND modality = 'image-to-video'));
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected both Seedance 2.6 Flash rows at 98 (staged) or 99 credits, updated %', affected;
    END IF;
END $$;

INSERT INTO public.model_routes
  (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT c.id, 'crun', c.provider_endpoint, c.provider_cost_per_unit, 'per_generation', NULL, 1, 'active', 'licensed_reseller', p.proof
  FROM (VALUES
        ('seedance-2.6-flash', 'probe 2026-12-25 (owner): bytedance/seedance2-6-flash-t2v task e5f715f8-d3ad-4299-8a8b-b1cf165e50ea success, 65.73 Crun credits (Crun log 82 s), 5.06 s 1280x720 H.264 with sound on static.mediaoss.bar; new Crun-only offer (0740)'),
        ('seedance-2.6-flash-photo', 'probe 2026-12-25 (owner): bytedance/seedance2-6-flash-i2v with one photo, task 92c18957-dda5-48ad-93e3-0b45a01bf729 success, 65.73 Crun credits (Crun log 87 s), 5.06 s 1280x720 H.264 with sound on static.mediaoss.bar; new Crun-only offer (0740)')
       ) AS p(model_id, proof)
  JOIN public.model_catalog c ON c.id = p.model_id
 WHERE NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = c.id)
ON CONFLICT (model_id, priority) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id = c.id
     WHERE c.id IN ('seedance-2.6-flash', 'seedance-2.6-flash-photo') AND c.active AND c.credits_5s = 99
       AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric
       AND r.priority = 1 AND r.state = 'active' AND r.supplier = 'crun' AND r.endpoint = c.provider_endpoint
       AND r.cost_per_unit = c.provider_cost_per_unit AND r.parity_record IS NOT NULL;
    IF n <> 2 THEN
        RAISE EXCEPTION 'Expected both Seedance 2.6 Flash offers active on one proved Crun route each, found %', n;
    END IF;
END $$;

COMMIT;
