-- A failed assembly refunds the finishing pass in the same transaction (ADR-0381 amendment, 2026-12-06).
-- Before this, the finishing pass waited for the next music_video_settle_lip_sync sweep (up to a minute), so the
-- page showed "Joining 83%" beside "the join was refunded" and the receipt still showed the finishing part charged.
-- The refund is the same one the sweep makes: job_submit_rejected, then ledger_refund (idempotent per job), one
-- compensating row per debit. The sweep stays as the backstop for a finishing job this trigger could not lock.
BEGIN;

CREATE OR REPLACE FUNCTION private.music_video_job_settled()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; request UUID; item RECORD;
BEGIN
 IF NEW.state NOT IN ('STORED','REFUNDED') THEN RETURN NEW; END IF;
 IF NEW.state='REFUNDED' THEN
  -- Refunding the finishing job fires this trigger again for that job, which settles the request below.
  FOR item IN SELECT j.id job_id,j.user_id,j.credits FROM public.music_video_requests mv
   JOIN public.jobs j ON j.id=mv.lip_sync_job_id AND j.state='DEBITED' AND j.provider_job_id IS NULL
   JOIN public.music_video_lip_sync_dispatch d ON d.job_id=j.id AND d.state='WAITING'
   WHERE mv.join_job_id=NEW.id FOR UPDATE OF j,d SKIP LOCKED LOOP
   PERFORM public.job_submit_rejected(item.job_id,'music_video_assembly_failed');
   PERFORM public.ledger_refund(item.job_id,item.user_id,item.credits,'refund:music_video_assembly_failed');
   UPDATE public.music_video_lip_sync_dispatch SET state='REJECTED',failure_code='music_video_assembly_failed',updated_at=now()
    WHERE job_id=item.job_id AND state IN ('WAITING','CLOSED');
  END LOOP;
 END IF;
 SELECT request_id INTO request FROM public.music_video_shots WHERE job_id=NEW.id;
 IF NOT FOUND THEN SELECT id INTO request FROM public.music_video_requests WHERE join_job_id=NEW.id OR lip_sync_job_id=NEW.id; END IF;
 IF request IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO r FROM public.music_video_requests WHERE id=request FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 UPDATE public.music_video_dispatch SET state='CLOSED',updated_at=now() WHERE job_id=NEW.id AND state<>'REJECTED';
 UPDATE public.music_video_lip_sync_dispatch SET state='CLOSED',updated_at=now() WHERE job_id=NEW.id AND state<>'REJECTED';
 IF r.status IN ('debited','joining') AND r.join_job_id IS NOT NULL AND r.lip_sync_job_id IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.jobs j WHERE
  (j.id IN (r.join_job_id,r.lip_sync_job_id) OR j.id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=r.id))
  AND j.state NOT IN ('STORED','REFUNDED')) THEN
  UPDATE public.music_video_requests SET status=CASE WHEN (SELECT state FROM public.jobs WHERE id=r.lip_sync_job_id)='STORED' THEN 'stored' ELSE 'failed' END,
   updated_at=now() WHERE id=r.id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_job_settled() FROM PUBLIC,anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
