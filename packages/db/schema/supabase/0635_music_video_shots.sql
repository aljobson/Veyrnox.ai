BEGIN;
ALTER TABLE public.music_video_dispatch
 ADD COLUMN IF NOT EXISTS provider_job_id TEXT CHECK(provider_job_id IS NULL OR provider_job_id~'^[A-Za-z0-9._-]{1,128}$'),
 ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 ADD COLUMN IF NOT EXISTS retry_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS projected_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS recovery_checked_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS music_video_dispatch_claim_idx ON public.music_video_dispatch(created_at,job_id,retry_at) WHERE state='READY';
CREATE INDEX IF NOT EXISTS music_video_dispatch_recover_idx ON public.music_video_dispatch(recovery_checked_at,created_at,job_id)
 WHERE state IN ('READY','STARTED','ACCEPTED','REJECTED');
CREATE INDEX IF NOT EXISTS music_video_quotes_purge_idx ON public.music_video_quotes(created_at,expires_at,id);

CREATE OR REPLACE FUNCTION public.claim_music_video_dispatch()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE jid UUID; d public.music_video_dispatch%ROWTYPE;
BEGIN
 SELECT j.id INTO jid FROM public.jobs j JOIN public.music_video_dispatch pending ON pending.job_id=j.id
 JOIN public.music_video_shots s ON s.job_id=j.id JOIN public.music_video_requests r ON r.id=s.request_id
 WHERE j.state='DEBITED' AND j.provider_job_id IS NULL AND r.status IN ('debited','joining')
 AND pending.state='READY' AND (pending.retry_at IS NULL OR pending.retry_at<=statement_timestamp())
 AND pending.created_at>statement_timestamp()-interval '20 minutes' AND pending.attempt_count<5
 ORDER BY pending.created_at,pending.job_id LIMIT 1 FOR UPDATE OF j SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=jid FOR UPDATE;
 -- Recheck after the job lock: cancel and evidence writers use that same fence.
 IF d.state<>'READY' OR d.created_at<=statement_timestamp()-interval '20 minutes' OR d.attempt_count>=5
 OR d.retry_at>statement_timestamp() OR NOT EXISTS(SELECT 1 FROM public.music_video_shots s
 JOIN public.music_video_requests r ON r.id=s.request_id WHERE s.job_id=jid AND r.status IN ('debited','joining')) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.provider_spend_provider_policy WHERE provider='crun' AND admission_open)
 OR EXISTS(SELECT 1 FROM public.model_routes WHERE supplier='crun' AND endpoint=d.endpoint AND breaker_opened_at IS NOT NULL)
 THEN RETURN jsonb_build_object('held',true); END IF;
 UPDATE public.music_video_dispatch SET state='STARTED',attempt_token=gen_random_uuid(),started_at=statement_timestamp(),
 retry_at=NULL,resolved_at=NULL,failure_code=NULL,recovery_checked_at=NULL,updated_at=statement_timestamp()
 WHERE job_id=jid RETURNING * INTO d;
 RETURN jsonb_build_object('job_id',jid,'attempt_token',d.attempt_token,'endpoint',d.endpoint,'payload',d.payload,'attempt_count',d.attempt_count);
END $$;

-- Called only with the job and dispatch locks held. ledger_refund restores its original buckets.
CREATE OR REPLACE FUNCTION private.refund_music_video_dispatch(p_job_id UUID,p_code TEXT,p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE; r JSONB;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 PERFORM 1 FROM public.music_video_dispatch WHERE job_id=p_job_id FOR UPDATE;
 UPDATE public.music_video_dispatch SET state='REJECTED',failure_code=p_code,resolved_at=statement_timestamp() WHERE job_id=p_job_id;
 IF j.state='DEBITED' AND j.provider_job_id IS NULL THEN
  UPDATE public.jobs SET error_code=p_code,updated_at=statement_timestamp() WHERE id=p_job_id;
  r:=public.ledger_refund(j.id,j.user_id,j.credits,p_reason);
  IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video refund refused'; END IF;
 ELSIF j.state<>'REFUNDED' THEN RAISE EXCEPTION 'music video job not refundable'; END IF;
 UPDATE public.music_video_dispatch SET state='CLOSED',projected_at=statement_timestamp(),updated_at=statement_timestamp() WHERE job_id=p_job_id;
END $$;

CREATE OR REPLACE FUNCTION public.record_music_video_dispatch(
 p_job_id UUID,p_attempt_token UUID,p_outcome TEXT,p_provider_job_id TEXT DEFAULT NULL,
 p_failure_code TEXT DEFAULT NULL,p_retry_after_seconds INTEGER DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.music_video_dispatch%ROWTYPE; cancelled BOOLEAN; code TEXT;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('ACCEPTED','REJECTED','UNKNOWN','DEFERRED','READY') OR p_attempt_token IS NULL
 OR (p_failure_code IS NOT NULL AND p_failure_code !~ '^[a-z0-9_]{1,64}$')
 OR (p_outcome='ACCEPTED' AND (p_provider_job_id IS NULL OR p_provider_job_id !~ '^[A-Za-z0-9._-]{1,128}$'))
 OR (p_outcome<>'ACCEPTED' AND p_provider_job_id IS NOT NULL)
 OR (p_outcome='DEFERRED' AND coalesce(p_retry_after_seconds,0) NOT BETWEEN 1 AND 600)
 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_OUTCOME'); END IF;
 PERFORM 1 FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=p_job_id FOR UPDATE;
 IF NOT FOUND OR d.attempt_token IS DISTINCT FROM p_attempt_token THEN
  RETURN jsonb_build_object('ok',false,'code','ATTEMPT_MISMATCH'); END IF;
 code:=CASE WHEN p_outcome='DEFERRED' THEN coalesce(p_failure_code,'provider_rate_limited') ELSE p_failure_code END;
 -- Retain the token on a not-sent answer so a lost evidence acknowledgement can replay.
 IF d.provider_job_id IS NOT DISTINCT FROM p_provider_job_id AND (
  (d.state=p_outcome AND d.failure_code IS NOT DISTINCT FROM code AND p_outcome<>'READY')
  OR (d.state='READY' AND d.failure_code IS NOT DISTINCT FROM code AND
   ((p_outcome='READY' AND d.retry_at IS NULL) OR (p_outcome='DEFERRED' AND d.retry_at=d.resolved_at+make_interval(secs=>p_retry_after_seconds))))
  OR (d.state='CLOSED' AND p_outcome='ACCEPTED' AND d.provider_job_id=p_provider_job_id AND d.failure_code IS NOT DISTINCT FROM code)
  OR (d.state='CLOSED' AND p_outcome='REJECTED' AND d.failure_code IS NOT DISTINCT FROM coalesce(code,'provider_submit_failed'))
  OR (d.state='CLOSED' AND d.failure_code='user_cancelled' AND
   ((p_outcome='READY' AND d.retry_at IS NULL) OR (p_outcome='DEFERRED' AND d.retry_at IS NOT NULL)))) THEN
  RETURN jsonb_build_object('ok',true,'idempotent',true); END IF;
 IF d.state NOT IN ('STARTED','UNKNOWN') OR (d.state='UNKNOWN' AND p_outcome<>'ACCEPTED') THEN
  RETURN jsonb_build_object('ok',false,'code','OUTCOME_CONFLICT'); END IF;
 UPDATE public.music_video_dispatch SET state=CASE WHEN p_outcome='DEFERRED' THEN 'READY' ELSE p_outcome END,
 provider_job_id=p_provider_job_id,failure_code=code,attempt_count=attempt_count+CASE WHEN p_outcome='DEFERRED' THEN 1 ELSE 0 END,
 retry_at=CASE WHEN p_outcome='DEFERRED' THEN statement_timestamp()+make_interval(secs=>p_retry_after_seconds) END,
 resolved_at=statement_timestamp(),recovery_checked_at=NULL,updated_at=statement_timestamp() WHERE job_id=p_job_id;
 IF p_outcome='UNKNOWN' THEN
  UPDATE public.jobs SET error_code='provider_outcome_unknown',updated_at=statement_timestamp()
  WHERE id=p_job_id AND state='DEBITED' AND provider_job_id IS NULL;
 END IF;
 SELECT r.status='cancelled' INTO cancelled FROM public.music_video_shots s
 JOIN public.music_video_requests r ON r.id=s.request_id WHERE s.job_id=p_job_id;
 IF cancelled AND p_outcome IN ('DEFERRED','READY') THEN
  PERFORM private.refund_music_video_dispatch(p_job_id,'user_cancelled','refund:user_cancelled');
 END IF;
 RETURN jsonb_build_object('ok',true,'idempotent',false);
END $$;

CREATE OR REPLACE FUNCTION public.recover_music_video_dispatch(p_limit INTEGER DEFAULT 25)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids UUID[]; jid UUID; d public.music_video_dispatch%ROWTYPE; j public.jobs%ROWTYPE;
 r JSONB; cancelled BOOLEAN; code TEXT; row_failed BOOLEAN; processed INTEGER:=0; failed INTEGER:=0;
BEGIN
 -- Acquire the entire batch's job locks before a refund trigger can lock a request.
 SELECT array_agg(locked.id) INTO ids FROM (
  SELECT locked_job.id FROM public.jobs locked_job WHERE locked_job.id IN (
   SELECT pending.job_id FROM public.music_video_dispatch pending
   JOIN public.music_video_shots s ON s.job_id=pending.job_id JOIN public.music_video_requests request_row ON request_row.id=s.request_id
   WHERE (pending.recovery_checked_at IS NULL OR pending.recovery_checked_at<statement_timestamp()-interval '30 seconds'
    OR (pending.state='READY' AND request_row.status='cancelled' AND pending.recovery_checked_at<=statement_timestamp()))
   AND ((pending.state='STARTED' AND pending.started_at<statement_timestamp()-interval '2 minutes')
    OR (pending.state='ACCEPTED' AND pending.projected_at IS NULL) OR pending.state='REJECTED'
    OR (pending.state='READY' AND (request_row.status='cancelled' OR pending.attempt_count>=5 OR pending.created_at<=statement_timestamp()-interval '20 minutes')))
   ORDER BY coalesce(pending.recovery_checked_at,pending.created_at),pending.job_id LIMIT greatest(1,least(coalesce(p_limit,25),100))
  ) ORDER BY locked_job.id FOR UPDATE OF locked_job SKIP LOCKED
 ) locked;
 FOREACH jid IN ARRAY coalesce(ids,ARRAY[]::UUID[]) LOOP
  row_failed:=false;
  BEGIN
   SELECT * INTO j FROM public.jobs WHERE id=jid;
   SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=jid FOR UPDATE;
   SELECT request_row.status='cancelled' INTO cancelled FROM public.music_video_shots s
    JOIN public.music_video_requests request_row ON request_row.id=s.request_id WHERE s.job_id=jid;
   IF d.state='STARTED' AND d.started_at<statement_timestamp()-interval '2 minutes' THEN
    UPDATE public.music_video_dispatch SET state='UNKNOWN',resolved_at=statement_timestamp(),failure_code='provider_outcome_unknown' WHERE job_id=jid;
    UPDATE public.jobs SET error_code='provider_outcome_unknown',updated_at=statement_timestamp()
     WHERE id=jid AND state='DEBITED' AND provider_job_id IS NULL;
   ELSIF d.state='ACCEPTED' AND d.projected_at IS NULL THEN
    IF j.state='DEBITED' AND j.provider_job_id IS NULL THEN
     r:=public.job_submitted(jid,'crun',d.provider_job_id);
     IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video projection refused'; END IF;
     UPDATE public.jobs SET error_code=NULL WHERE id=jid AND error_code='provider_outcome_unknown';
    ELSIF j.provider_job_id IS DISTINCT FROM d.provider_job_id THEN RAISE EXCEPTION 'music video handle conflict'; END IF;
    UPDATE public.music_video_dispatch SET projected_at=statement_timestamp() WHERE job_id=jid;
   ELSIF d.state='REJECTED' OR (d.state='READY' AND (cancelled OR d.attempt_count>=5 OR d.created_at<=statement_timestamp()-interval '20 minutes')) THEN
    code:=CASE WHEN cancelled AND d.state='READY' THEN 'user_cancelled'
     WHEN d.state='REJECTED' THEN coalesce(d.failure_code,'provider_submit_failed')
     WHEN d.attempt_count>=5 THEN 'supplier_busy' ELSE 'supplier_unavailable' END;
    PERFORM private.refund_music_video_dispatch(jid,code,CASE WHEN code='user_cancelled' THEN 'refund:user_cancelled' ELSE 'refund:crun_submit_rejected' END);
   END IF;
  EXCEPTION WHEN OTHERS THEN failed:=failed+1; row_failed:=true; END;
  -- A broken row must not consume every minute's recovery batch, including cancelled READY rows.
  UPDATE public.music_video_dispatch SET recovery_checked_at=statement_timestamp()+CASE WHEN row_failed THEN interval '10 minutes' ELSE interval '0' END,
   updated_at=statement_timestamp() WHERE job_id=jid;
  processed:=processed+1;
 END LOOP;
 RETURN jsonb_build_object('ok',failed=0,'processed',processed,'failed',failed);
END $$;

CREATE OR REPLACE FUNCTION public.reconcile_music_video_dispatch_unknown(
 p_job_id UUID,p_attempt_token UUID,p_outcome TEXT,p_provider_job_id TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE; d public.music_video_dispatch%ROWTYPE; r JSONB;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('ACCEPTED','REJECTED') OR p_attempt_token IS NULL
 OR (p_outcome='ACCEPTED' AND (p_provider_job_id IS NULL OR p_provider_job_id !~ '^[A-Za-z0-9._-]{1,128}$'))
 OR (p_outcome='REJECTED' AND p_provider_job_id IS NOT NULL)
 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_OUTCOME'); END IF;
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=p_job_id FOR UPDATE;
 IF NOT FOUND OR d.attempt_token IS DISTINCT FROM p_attempt_token THEN
  RETURN jsonb_build_object('ok',false,'code','ATTEMPT_MISMATCH'); END IF;
 IF d.state='ACCEPTED' AND p_outcome='ACCEPTED' AND d.provider_job_id=p_provider_job_id THEN
  RETURN jsonb_build_object('ok',true,'idempotent',true); END IF;
 IF d.state='CLOSED' AND p_outcome='REJECTED' AND d.provider_job_id IS NULL
  AND d.failure_code='provider_submit_failed' THEN RETURN jsonb_build_object('ok',true,'idempotent',true); END IF;
 IF d.state<>'UNKNOWN' OR j.state<>'DEBITED' OR j.provider_job_id IS NOT NULL THEN
  RETURN jsonb_build_object('ok',false,'code','JOB_NOT_RECONCILABLE'); END IF;
 IF p_outcome='REJECTED' AND d.resolved_at>statement_timestamp()-interval '10 minutes' THEN
  RETURN jsonb_build_object('ok',false,'code','UNKNOWN_TOO_YOUNG'); END IF;
 IF p_outcome='ACCEPTED' THEN
  UPDATE public.music_video_dispatch SET state='ACCEPTED',provider_job_id=p_provider_job_id,resolved_at=statement_timestamp() WHERE job_id=p_job_id;
  r:=public.job_submitted(p_job_id,'crun',p_provider_job_id);
  IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'crun reconcile projection refused'; END IF;
  UPDATE public.jobs SET error_code=NULL WHERE id=p_job_id;
  UPDATE public.music_video_dispatch SET projected_at=statement_timestamp() WHERE job_id=p_job_id;
 ELSE
  UPDATE public.jobs SET error_code='provider_submit_failed',updated_at=statement_timestamp() WHERE id=p_job_id;
  r:=public.ledger_refund(p_job_id,j.user_id,j.credits,'refund:crun_unknown_reconciled');
  IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'crun reconcile refund refused'; END IF;
  UPDATE public.music_video_dispatch SET state='CLOSED',failure_code='provider_submit_failed',resolved_at=statement_timestamp(),projected_at=statement_timestamp()
   WHERE job_id=p_job_id;
 END IF;
 RETURN jsonb_build_object('ok',true,'idempotent',false);
END $$;
REVOKE ALL ON FUNCTION public.reconcile_music_video_dispatch_unknown(UUID,UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_music_video_dispatch_unknown(UUID,UUID,TEXT,TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_cancel(p_auth_id TEXT,p_request_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE req public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; d public.music_video_dispatch%ROWTYPE;
 result JSONB; refunded INTEGER:=0; running INTEGER:=0;
BEGIN
 SELECT r.* INTO req FROM public.music_video_requests r JOIN public.users u ON u.id=r.user_id
 WHERE r.id=p_request_id AND u.auth_id=p_auth_id AND u.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 -- Never hold the request while waiting for a job: settlement triggers take the opposite order.
 PERFORM locked_job.id FROM public.jobs locked_job WHERE locked_job.id=req.join_job_id OR locked_job.id IN
  (SELECT job_id FROM public.music_video_shots WHERE request_id=req.id) ORDER BY locked_job.id FOR UPDATE;
 SELECT * INTO req FROM public.music_video_requests WHERE id=p_request_id FOR UPDATE;
 IF req.status NOT IN ('debited','joining','cancelled') THEN RETURN jsonb_build_object('ok',false,'code','NOT_CANCELLABLE'); END IF;
 FOR j IN SELECT * FROM public.jobs WHERE id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=req.id) ORDER BY id LOOP
  SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=j.id FOR UPDATE;
  IF d.state='READY' THEN
   PERFORM private.refund_music_video_dispatch(j.id,'user_cancelled','refund:user_cancelled');
   refunded:=refunded+1;
  ELSIF d.state IN ('STARTED','UNKNOWN','ACCEPTED') THEN running:=running+1; END IF;
 END LOOP;
 SELECT * INTO j FROM public.jobs WHERE id=req.join_job_id;
 IF j.state='DEBITED' AND j.provider_job_id IS NULL THEN
  UPDATE public.jobs SET error_code='user_cancelled',updated_at=statement_timestamp() WHERE id=j.id;
  result:=public.ledger_refund(j.id,j.user_id,j.credits,'refund:user_cancelled');
  IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video join refund refused'; END IF;
  refunded:=refunded+1;
 END IF;
 UPDATE public.music_video_requests SET status='cancelled',updated_at=statement_timestamp() WHERE id=req.id;
 RETURN jsonb_build_object('ok',true,'idempotent',req.status='cancelled','refunded',refunded,'still_running',running);
END $$;

CREATE OR REPLACE FUNCTION public.purge_music_video_quotes(p_limit INTEGER DEFAULT 100)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n INTEGER;
BEGIN
 DELETE FROM public.music_video_quotes WHERE id IN (SELECT q.id FROM public.music_video_quotes q
 WHERE q.expires_at<=statement_timestamp() AND q.created_at<=statement_timestamp()-interval '10 minutes'
 AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.quote_id=q.id)
 ORDER BY q.created_at,q.id LIMIT greatest(1,least(coalesce(p_limit,100),1000)) FOR UPDATE OF q SKIP LOCKED);
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('ok',true,'purged',n);
END $$;

CREATE OR REPLACE FUNCTION public.sweep_stuck_jobs(
 p_debited_minutes INTEGER DEFAULT 15,p_submitted_minutes INTEGER DEFAULT 120,
 p_limit INTEGER DEFAULT 200,p_succeeded_minutes INTEGER DEFAULT 60
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_job RECORD; v_refunded INTEGER:=0; v_failed INTEGER:=0; v_unstored INTEGER:=0; v_unpaid INTEGER:=0; v_res JSONB;
BEGIN
 FOR v_job IN SELECT j.id,j.user_id,j.credits,j.state FROM public.jobs j
  WHERE j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
   AND NOT EXISTS(SELECT 1 FROM public.crun_dispatch d WHERE d.job_id=j.id
    AND d.state IN('READY','STARTED','ACCEPTED','UNKNOWN','DEFERRED'))
   AND NOT EXISTS(SELECT 1 FROM public.editor_manual_commit_operations o WHERE o.job_id=j.id
    AND o.state='DELIVERING')
   AND NOT (j.state='DEBITED' AND EXISTS(SELECT 1 FROM public.music_video_dispatch d WHERE d.job_id=j.id
    AND d.state IN ('READY','STARTED','UNKNOWN','ACCEPTED')))
   AND ((j.state='DEBITED' AND j.updated_at<now()-make_interval(mins=>p_debited_minutes)
      AND NOT(j.error_code IS NOT DISTINCT FROM 'provider_outcome_unknown' AND EXISTS(
       SELECT 1 FROM public.provider_spend_reservations r WHERE r.user_id=j.user_id
        AND (r.effect_key=j.idempotency_key OR starts_with(r.effect_key,j.idempotency_key||':a')))))
    OR (j.state IN('SUBMITTED','FAILOVER') AND j.updated_at<now()-make_interval(mins=>p_submitted_minutes))
    OR (j.state='SUCCEEDED' AND j.updated_at<now()-make_interval(mins=>p_succeeded_minutes)
      AND NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=j.id))
    OR (j.state='FAILED' AND (j.credits>0 OR j.free_allowance)
      AND j.updated_at<now()-make_interval(mins=>p_debited_minutes)
      AND NOT EXISTS(SELECT 1 FROM public.ledger_entries le WHERE le.job_id=j.id AND le.delta>0)))
  ORDER BY j.updated_at LIMIT p_limit FOR UPDATE OF j SKIP LOCKED
 LOOP
  IF v_job.state IN('SUBMITTED','FAILOVER') THEN
   UPDATE public.jobs SET state='FAILED',error_code='stuck_timeout',updated_at=now() WHERE id=v_job.id; v_failed:=v_failed+1;
  ELSIF v_job.state='SUCCEEDED' THEN
   UPDATE public.jobs SET state='FAILED',error_code='asset_store_failed',updated_at=now() WHERE id=v_job.id; v_unstored:=v_unstored+1;
  ELSIF v_job.state='FAILED' THEN v_unpaid:=v_unpaid+1; END IF;
  v_res:=public.ledger_refund(v_job.id,v_job.user_id,v_job.credits,CASE v_job.state
   WHEN 'DEBITED' THEN 'refund:stuck_debited' WHEN 'SUCCEEDED' THEN 'refund:asset_store_failed'
   WHEN 'FAILED' THEN 'refund:failed_unpaid' ELSE 'refund:stuck_submitted' END);
  IF (v_res->>'ok')::BOOLEAN AND NOT COALESCE((v_res->>'idempotent')::BOOLEAN,false) THEN v_refunded:=v_refunded+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'failed',v_failed,'unstored',v_unstored,'unpaid_failures',v_unpaid,'refunded',v_refunded);
END $$;
REVOKE ALL ON FUNCTION public.sweep_stuck_jobs(INTEGER,INTEGER,INTEGER,INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_stuck_jobs(INTEGER,INTEGER,INTEGER,INTEGER) TO service_role;


CREATE OR REPLACE FUNCTION public.reconcile_provider_submit_unknown(
    p_job_id UUID, p_outcome TEXT, p_provider_job_id TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_job public.jobs%ROWTYPE; v_provider TEXT; v_result JSONB;
BEGIN
    IF p_outcome NOT IN ('ACCEPTED','REJECTED')
       OR (p_outcome = 'ACCEPTED' AND (p_provider_job_id IS NULL OR p_provider_job_id !~ '^[A-Za-z0-9._-]{1,128}$'))
       OR (p_outcome = 'REJECTED' AND p_provider_job_id IS NOT NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_OUTCOME');
    END IF;
    SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.music_video_dispatch WHERE job_id=p_job_id) THEN
        RETURN jsonb_build_object('ok',false,'code','MUSIC_VIDEO_RECONCILE_REQUIRED');
    END IF;
    IF NOT FOUND OR v_job.state <> 'DEBITED' OR v_job.error_code IS DISTINCT FROM 'provider_outcome_unknown' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'JOB_NOT_RECONCILABLE');
    END IF;
    -- The supplier of the actual last attempt: the first attempt reserves under
    -- the job's own key, each failover attempt under `<key>:aN`. The newest
    -- reservation is the attempt whose answer was ambiguous. Any supplier,
    -- including Crun and Veyrnox.
    SELECT r.provider INTO v_provider
      FROM public.provider_spend_reservations r
     WHERE r.user_id = v_job.user_id
       AND (r.effect_key = v_job.idempotency_key OR starts_with(r.effect_key, v_job.idempotency_key || ':a'))
     ORDER BY r.admitted_at DESC
     LIMIT 1;
    IF v_provider IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'JOB_NOT_RECONCILABLE');
    END IF;
    IF p_outcome = 'ACCEPTED' THEN
        v_result := public.job_submitted(v_job.id, v_provider, p_provider_job_id);
        IF v_result->>'ok' = 'true' THEN
            UPDATE public.jobs SET error_code = NULL WHERE id = v_job.id;
        END IF;
        RETURN v_result;
    END IF;
    UPDATE public.jobs SET error_code = 'provider_submit_failed', updated_at = now() WHERE id = v_job.id;
    v_result := public.ledger_refund(v_job.id, v_job.user_id, v_job.credits, 'refund:submit_rejected_reconciled');
    RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION public.reconcile_provider_submit_unknown(UUID,TEXT,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_provider_submit_unknown(UUID,TEXT,TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.claim_music_video_dispatch() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_music_video_dispatch() TO service_role;
REVOKE ALL ON FUNCTION private.refund_music_video_dispatch(UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.record_music_video_dispatch(UUID,UUID,TEXT,TEXT,TEXT,INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_music_video_dispatch(UUID,UUID,TEXT,TEXT,TEXT,INTEGER) TO service_role;
REVOKE ALL ON FUNCTION public.recover_music_video_dispatch(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.recover_music_video_dispatch(INTEGER) TO service_role;
REVOKE ALL ON FUNCTION public.music_video_cancel(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_cancel(TEXT,UUID) TO service_role;
REVOKE ALL ON FUNCTION public.purge_music_video_quotes(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_music_video_quotes(INTEGER) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
