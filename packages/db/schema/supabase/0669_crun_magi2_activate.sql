-- 0669 — MAGI-2 text to video goes live at 128 credits: catalog row on, one active Crun route (ADR-0256, ADR-0386).
-- A new Crun-only offer, so there is one route and nothing to fail over to; a job Crun refuses is refunded.
--
-- Evidence (owner's paid probe, 2026-12-06, Crun prod key, scripts/probe-crun.mjs magi-2, model sandai/magi-2-t2v,
--   5 s 1080p 16:9 generate_audio:true, prompt "a red paper boat drifting on calm water at dawn, soft light"):
--   task 1c294b4e-fe2d-4c60-bea8-428954777f0c: success after 95 s, 85.0 Crun credits (TaskInfo data.credits), output
--   static.mediaoss.bar (already on the R2 copy allowlist), video/mp4 4,360,555 bytes. ffprobe: 5.2 s, 1920x1080, 25 fps,
--   h264 + aac 44.1 kHz; quiet ambient sound (mean -59.7 dB, max -25.7 dB). Frames at 0.5 s and 4.5 s read by Claude Code:
--   a sharp red paper boat on still water with its reflection, coherent across the clip, no watermark or overlay.
-- Cost at the owner's top-up rate of 206 Crun credits per $1: 85 / 206 = $0.4126, as staged in 0668.
-- Price (ADR-0386, Crun rows): ceil(round(0.4126 x 206, 1) x 1.5) = ceil(85.0 x 1.5) = 128 credits. 0668 staged 23 credits by
--   the pre-0641 floor; this replaces it. Floor (cost x 1,000,000 <= credits x 3245): 412,600 <= 415,360.
-- NOT established: aspect ratios other than 16:9, real people, longer prompts, and that Crun fetches nothing of ours (text only).
-- Apply after 0668 and after the Worker with crun:sandai/magi-2-t2v is live (deployed with 95cbdb653).
-- Idempotent. Rollback: a forward migration setting active = false for 'magi-2'.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET credits_5s = 128, active = true, updated_at = now()
     WHERE id = 'magi-2' AND provider = 'crun' AND provider_endpoint = 'crun:sandai/magi-2-t2v'
       AND modality = 'text-to-video' AND cost_unit = 'per_generation' AND NOT gated_flag
       AND provider_cost_per_unit = 0.4126;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one magi-2/crun row at cost 0.4126, updated %', affected;
    END IF;
END $$;

INSERT INTO public.model_routes
  (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
SELECT c.id, 'crun', c.provider_endpoint, c.provider_cost_per_unit, 'per_generation', NULL, 1, 'active', 'licensed_reseller',
       'probe 2026-12-06 (owner): sandai/magi-2-t2v task 1c294b4e-fe2d-4c60-bea8-428954777f0c success after 95 s, 85.0 Crun credits, 5.2 s 1920x1080 h264 + aac, frames viewed by Claude (no watermark); new Crun-only offer (0669)'
  FROM public.model_catalog c
 WHERE c.id = 'magi-2' AND c.provider = 'crun'
   AND NOT EXISTS (SELECT 1 FROM public.model_routes r WHERE r.model_id = c.id)
ON CONFLICT (model_id, priority) DO NOTHING;

DO $$
DECLARE n BIGINT;
BEGIN
    SELECT count(*) INTO n FROM public.model_catalog c
     WHERE c.id = 'magi-2' AND c.active AND c.provider = 'crun' AND c.provider_endpoint = 'crun:sandai/magi-2-t2v'
       AND c.credits_5s = 128 AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected magi-2 active at 128 credits inside the floor, found % rows', n;
    END IF;
    SELECT count(*) INTO n FROM public.model_routes r
     WHERE r.model_id = 'magi-2' AND r.priority = 1 AND r.state = 'active' AND r.supplier = 'crun'
       AND r.endpoint = 'crun:sandai/magi-2-t2v' AND r.cost_per_unit = 0.4126 AND r.parity_record IS NOT NULL;
    IF n <> 1 THEN
        RAISE EXCEPTION 'Expected one active Crun route for magi-2, found %', n;
    END IF;
END $$;

COMMIT;
