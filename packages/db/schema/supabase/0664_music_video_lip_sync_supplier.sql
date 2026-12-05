-- Music Video lip sync: Vidu Lip Sync on Crun looked better than fal's latentsync on the same shot and costs us
-- less (24 Crun credits, about $0.12, against about $0.20), so the finishing pass prefers Crun and keeps fal as
-- the fallback (ADR-0381 amendment). Two small changes, no price or refund change:
--   1. record_music_video_lip_sync takes the supplier that accepted the job ('fal' by default, so the previous
--      Worker keeps working; 'crun' for the new one). Everything else in it is 0658's body.
--   2. a standby route for the finishing model, so the Crun poll sweep (which reads Crun's routes) completes
--      those jobs. A standby route is never chosen for dispatch (0369).
-- Rollback: restore 0658's record function and DELETE the route row; jobs already with Crun finish through the sweep.
BEGIN;

DROP FUNCTION IF EXISTS public.record_music_video_lip_sync(UUID,UUID,TEXT,TEXT,TEXT);
CREATE OR REPLACE FUNCTION public.record_music_video_lip_sync(p_job_id UUID,p_attempt_token UUID,p_outcome TEXT,
 p_provider_job_id TEXT DEFAULT NULL,p_failure_code TEXT DEFAULT NULL,p_supplier TEXT DEFAULT 'fal')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.music_video_lip_sync_dispatch%ROWTYPE; j public.jobs%ROWTYPE; result JSONB;
BEGIN
 IF p_supplier IS NULL OR p_supplier NOT IN ('fal','crun') THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SUPPLIER'); END IF;
 SELECT * INTO d FROM public.music_video_lip_sync_dispatch WHERE job_id=p_job_id FOR UPDATE;
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 IF d.job_id IS NULL OR j.id IS NULL OR d.state NOT IN ('STARTED','UNKNOWN') OR d.attempt_token IS DISTINCT FROM p_attempt_token
 OR (d.state='UNKNOWN' AND p_outcome<>'ACCEPTED') THEN RETURN jsonb_build_object('ok',false,'code','STALE_ATTEMPT'); END IF;
 IF p_outcome='DEFERRED' THEN
  UPDATE public.music_video_lip_sync_dispatch SET state='WAITING',attempt_token=NULL,started_at=NULL,failure_code=p_failure_code,updated_at=now() WHERE job_id=p_job_id;
  RETURN jsonb_build_object('ok',true);
 ELSIF p_outcome='ACCEPTED' AND p_provider_job_id~'^[A-Za-z0-9._-]{1,128}$' THEN
  result:=public.job_submitted(p_job_id,p_supplier,p_provider_job_id);
  IF result->>'ok' IS DISTINCT FROM 'true' THEN RETURN result; END IF;
  UPDATE public.music_video_lip_sync_dispatch SET state='ACCEPTED',failure_code=NULL,updated_at=now() WHERE job_id=p_job_id;
  RETURN jsonb_build_object('ok',true);
 ELSIF p_outcome='REJECTED' THEN
  PERFORM public.job_submit_rejected(p_job_id,CASE WHEN p_failure_code~'^[a-z0-9_]{1,64}$' THEN p_failure_code ELSE 'provider_submit_failed' END);
  result:=public.ledger_refund(p_job_id,j.user_id,j.credits,'refund:submit_failed');
  UPDATE public.music_video_lip_sync_dispatch SET state='REJECTED',failure_code=coalesce(p_failure_code,'provider_submit_failed'),updated_at=now() WHERE job_id=p_job_id;
  RETURN result;
 ELSIF p_outcome='UNKNOWN' THEN
  PERFORM public.job_submit_rejected(p_job_id,'provider_outcome_unknown');
  UPDATE public.music_video_lip_sync_dispatch SET state='UNKNOWN',failure_code='provider_outcome_unknown',updated_at=now() WHERE job_id=p_job_id;
  RETURN jsonb_build_object('ok',true);
 END IF;
 RETURN jsonb_build_object('ok',false,'code','INVALID_OUTCOME');
END $$;
REVOKE ALL ON FUNCTION public.record_music_video_lip_sync(UUID,UUID,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_music_video_lip_sync(UUID,UUID,TEXT,TEXT,TEXT,TEXT) TO service_role;

-- Recorded cost: 24 Crun credits at about 206 credits per dollar (a paid probe, 2026-12-05), not an invoice.
INSERT INTO public.model_routes (model_id, supplier, endpoint, cost_per_unit, cost_unit, priority, state, provenance)
SELECT c.id, 'crun', 'crun:vidu/lip-sync', 0.1165, 'per_generation', 2, 'standby', 'unverified'
  FROM public.model_catalog c WHERE c.id = 'latentsync' AND c.provider = 'fal'
ON CONFLICT (model_id, priority) DO NOTHING;

DO $$
BEGIN
    -- A database without the catalog row (a fresh replay) has nothing to attach the route to; production has it.
    IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'latentsync' AND provider = 'fal')
       AND NOT EXISTS (SELECT 1 FROM public.model_routes WHERE model_id = 'latentsync' AND supplier = 'crun'
                    AND endpoint = 'crun:vidu/lip-sync' AND state = 'standby') THEN
        RAISE EXCEPTION 'Expected the standby Vidu Lip Sync route for latentsync';
    END IF;
END $$;

COMMIT;
