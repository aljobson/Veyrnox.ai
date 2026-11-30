-- ADR-0381 slice 3: one prepaid join, a waiting deadline and a fresh render clock.
BEGIN;
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS editor_render_started_at TIMESTAMPTZ;
ALTER TABLE public.music_video_requests ADD COLUMN IF NOT EXISTS join_retry_at TIMESTAMPTZ;
ALTER TABLE public.music_video_requests ADD COLUMN IF NOT EXISTS join_checked_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION private.music_video_join_job(p_job_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.music_video_requests WHERE join_job_id=p_job_id);
$$;
REVOKE ALL ON FUNCTION private.music_video_join_job(UUID) FROM PUBLIC,anon,authenticated,service_role;
-- Persist provenance on the render: its cap must survive request retention/account cleanup.
ALTER TABLE public.editor_library_renders ADD COLUMN IF NOT EXISTS music_video_join BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.editor_library_renders DROP CONSTRAINT IF EXISTS editor_library_renders_size_bytes_check;
ALTER TABLE public.editor_library_renders ADD CONSTRAINT editor_library_renders_size_bytes_check
 CHECK(size_bytes BETWEEN 1 AND CASE WHEN music_video_join THEN 52428800 ELSE 26214400 END
 AND (NOT music_video_join OR source_job_id IS NOT NULL));
CREATE OR REPLACE FUNCTION private.music_video_render_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.music_video_join AND NOT private.music_video_join_job(NEW.source_job_id) THEN RAISE EXCEPTION 'NOT_MUSIC_VIDEO_JOIN'; END IF;
 ELSIF NEW.music_video_join IS DISTINCT FROM OLD.music_video_join THEN RAISE EXCEPTION 'IMMUTABLE_RENDER_LINK'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_render_guard() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS music_video_render_guard ON public.editor_library_renders;
CREATE TRIGGER music_video_render_guard BEFORE INSERT OR UPDATE OF music_video_join ON public.editor_library_renders
 FOR EACH ROW EXECUTE FUNCTION private.music_video_render_guard();

CREATE OR REPLACE FUNCTION private.music_video_join_sources(p_join_job_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('request_id',r.id,'join_job_id',j.id,'auth_id',u.auth_id,
 'length_seconds',q.length_seconds,'start_ms',q.start_ms,'song_duration_ms',q.song_duration_ms,'aspect',q.aspect,
 'shots',(SELECT jsonb_agg(jsonb_build_object('job_id',s.job_id,'r2_key',a.r2_key,'size_bytes',a.size_bytes) ORDER BY s.ordinal)
 FROM public.music_video_shots s JOIN public.assets a ON a.job_id=s.job_id WHERE s.request_id=r.id),
 'song',jsonb_build_object('job_id',song.job_id,'r2_key',song.r2_key,'size_bytes',song.size_bytes))
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.jobs j ON j.id=r.join_job_id JOIN public.users u ON u.id=r.user_id
 CROSS JOIN LATERAL private.music_video_song(r.user_id,q.song_version_id) song
 WHERE j.id=p_join_job_id AND r.status='debited' AND j.state='DEBITED' AND j.provider IS NULL AND j.provider_job_id IS NULL
 AND j.deleted_at IS NULL AND u.frozen_at IS NULL AND u.deleted_at IS NULL
 AND (SELECT count(*) FROM public.music_video_shots WHERE request_id=r.id)=jsonb_array_length(q.shot_prompts)
 AND NOT EXISTS(SELECT 1 FROM public.music_video_shots s JOIN public.jobs shot ON shot.id=s.job_id WHERE s.request_id=r.id
 AND (shot.state<>'STORED' OR shot.deleted_at IS NOT NULL OR shot.user_id<>r.user_id
 OR (SELECT count(*) FROM public.assets WHERE job_id=shot.id)<>1
 OR NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=shot.id AND a.held_at IS NULL
 AND (a.expires_at IS NULL OR a.expires_at>now()) AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h
 WHERE (h.job_id=shot.id OR h.r2_key=a.r2_key) AND h.released_at IS NULL))));
$$;
REVOKE ALL ON FUNCTION private.music_video_join_sources(UUID) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_next_join()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate RECORD; result JSONB;
BEGIN
 -- Try the owner fence before any job lock; never wait behind another start/cancel.
 FOR candidate IN SELECT r.join_job_id,r.user_id FROM public.music_video_requests r JOIN public.jobs j ON j.id=r.join_job_id
 WHERE r.status='debited' AND r.created_at>clock_timestamp()-interval '90 minutes'
 AND (r.join_retry_at IS NULL OR r.join_retry_at<=clock_timestamp()) AND j.state='DEBITED' AND j.provider IS NULL
 AND private.music_video_join_sources(j.id) IS NOT NULL ORDER BY r.created_at,r.id LOOP
  IF NOT pg_try_advisory_xact_lock(261,hashtext(candidate.user_id::text)) THEN CONTINUE; END IF;
  PERFORM 1 FROM public.jobs WHERE id=candidate.join_job_id FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN CONTINUE; END IF;
  SELECT private.music_video_join_sources(r.join_job_id) INTO result FROM public.music_video_requests r
  WHERE r.join_job_id=candidate.join_job_id AND r.created_at>clock_timestamp()-interval '90 minutes'
  AND (r.join_retry_at IS NULL OR r.join_retry_at<=clock_timestamp());
  IF result IS NOT NULL THEN RETURN result; END IF;
 END LOOP;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.music_video_start_join(p_join_job_id UUID,p_document JSONB,p_seconds NUMERIC)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; source JSONB; output_id UUID; output_key TEXT;
BEGIN
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(r.user_id::text));
 -- All participating jobs precede the request and balance locks (settlement trigger order).
 PERFORM id FROM public.jobs WHERE id=p_join_job_id OR id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=r.id)
 OR id IN (SELECT v.job_id FROM public.music_song_versions v JOIN public.music_video_quotes q ON q.song_version_id=v.id WHERE q.id=r.quote_id)
 ORDER BY id FOR UPDATE;
 SELECT * INTO j FROM public.jobs WHERE id=p_join_job_id;
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id FOR UPDATE;
 PERFORM 1 FROM public.credit_balances WHERE user_id=r.user_id FOR UPDATE;
 IF r.created_at<=clock_timestamp()-interval '90 minutes' THEN RETURN jsonb_build_object('ok',false,'code','JOIN_EXPIRED'); END IF;
 source:=private.music_video_join_sources(p_join_job_id);
 IF source IS NULL OR r.join_retry_at>clock_timestamp() THEN RETURN jsonb_build_object('ok',false,'code','JOIN_NOT_READY'); END IF;
 IF p_document IS NULL OR octet_length(p_document::text)>40000 OR p_seconds IS NULL
 OR p_seconds NOT BETWEEN (source->>'length_seconds')::numeric-1 AND (source->>'length_seconds')::numeric
 OR p_document#>>'{canvas,frame_rate}' IS DISTINCT FROM '30'
 OR p_document#>>'{canvas,aspect_ratio}' IS DISTINCT FROM source->>'aspect' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_RENDER'); END IF;
 IF NOT private.editor_render_capacity(r.user_id,(source->>'auth_id')::uuid,52428800,j.id) THEN
  RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 output_id:=coalesce((j.inputs->>'output_id')::uuid,gen_random_uuid());
 output_key:=coalesce(j.editor_render_output_key,'editor-renders/'||lower(source->>'auth_id')||'/'||output_id::text||'.mp4');
 -- clock_timestamp, not transaction start, closes expiry while waiting for locks/capacity.
 IF r.created_at<=clock_timestamp()-interval '90 minutes' THEN RETURN jsonb_build_object('ok',false,'code','JOIN_EXPIRED'); END IF;
 UPDATE public.jobs SET inputs=jsonb_build_object('kind','editor-render','music_video',true,'document',p_document,
 'resolution','720p','seconds',p_seconds,'prompt','Music video','output_id',output_id,'output_key',output_key),
 editor_render_output_key=output_key,editor_render_started_at=clock_timestamp(),editor_render_upload_grants=0,
 editor_render_upload_expires_at=NULL,editor_render_unknown_at=NULL,editor_render_last_callback_at=NULL WHERE id=j.id;
 IF public.job_submitted(j.id,'concat-render','er_'||j.id::text)->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EDITOR_SUBMIT_FAILED'; END IF;
 UPDATE public.music_video_requests SET status='joining',join_started_at=clock_timestamp(),join_retry_at=NULL,updated_at=now() WHERE id=r.id;
 RETURN jsonb_build_object('ok',true,'job_id',j.id);
END $$;

-- Caller holds owner -> job locks. No second debit; one compensating refund at most.
CREATE OR REPLACE FUNCTION private.music_video_refund_join(p_join_job_id UUID,p_code TEXT,p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE; result JSONB;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_join_job_id FOR UPDATE;
 IF NOT FOUND OR NOT private.music_video_join_job(j.id) THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF j.state='REFUNDED' THEN RETURN jsonb_build_object('ok',true,'idempotent',true); END IF;
 IF j.state<>'DEBITED' OR j.provider IS NOT NULL OR j.provider_job_id IS NOT NULL THEN
  RETURN jsonb_build_object('ok',false,'code','JOIN_STARTED'); END IF;
 UPDATE public.jobs SET error_code=p_code,updated_at=now() WHERE id=j.id;
 result:=public.ledger_refund(j.id,j.user_id,j.credits,p_reason);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MUSIC_VIDEO_JOIN_REFUND_FAILED'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.music_video_refund_join(UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_fail_waiting_join(p_join_job_id UUID,p_error_code TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid UUID;
BEGIN
 IF p_error_code IS NULL OR p_error_code !~ '^[a-z0-9_]{1,64}$' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_ERROR'); END IF;
 SELECT user_id INTO uid FROM public.music_video_requests WHERE join_job_id=p_join_job_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(uid::text));
 RETURN private.music_video_refund_join(p_join_job_id,p_error_code,'refund:music_video_join_unrenderable');
END $$;

CREATE OR REPLACE FUNCTION public.music_video_release_join(p_join_job_id UUID,p_retry_seconds INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid UUID; j public.jobs%ROWTYPE;
BEGIN
 SELECT user_id INTO uid FROM public.music_video_requests WHERE join_job_id=p_join_job_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(uid::text));
 SELECT * INTO j FROM public.jobs WHERE id=p_join_job_id FOR UPDATE;
 IF j.state<>'SUBMITTED' OR j.provider IS DISTINCT FROM 'concat-render' OR j.editor_render_upload_grants<>0
 OR j.inputs ? 'upload_size' OR p_retry_seconds IS NULL OR p_retry_seconds NOT BETWEEN 1 AND 600 THEN
  RETURN jsonb_build_object('ok',false,'code','JOIN_NOT_RELEASABLE'); END IF;
 UPDATE public.jobs SET state='DEBITED',provider=NULL,provider_job_id=NULL,updated_at=now() WHERE id=j.id;
 UPDATE public.music_video_requests SET status='debited',join_retry_at=clock_timestamp()+make_interval(secs=>p_retry_seconds),updated_at=now()
 WHERE join_job_id=j.id;
 RETURN jsonb_build_object('ok',true);
END $$;

-- A waiting failure must yield to younger requests without releasing an accepted render.
CREATE OR REPLACE FUNCTION public.music_video_defer_join(p_join_job_id UUID,p_retry_seconds INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(r.user_id::text));
 SELECT * INTO j FROM public.jobs WHERE id=p_join_job_id FOR UPDATE;
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id FOR UPDATE;
 IF j.state IS DISTINCT FROM 'DEBITED' OR j.provider IS NOT NULL OR j.provider_job_id IS NOT NULL
 OR j.deleted_at IS NOT NULL OR r.status NOT IN ('debited','joining') OR NOT FOUND
 OR p_retry_seconds IS NULL OR p_retry_seconds NOT BETWEEN 1 AND 600 THEN
  RETURN jsonb_build_object('ok',false,'code','JOIN_NOT_WAITING'); END IF;
 IF r.created_at<=clock_timestamp()-interval '90 minutes' THEN RETURN jsonb_build_object('ok',false,'code','JOIN_EXPIRED'); END IF;
 UPDATE public.music_video_requests SET join_retry_at=greatest(join_retry_at,clock_timestamp()+make_interval(secs=>p_retry_seconds)),updated_at=now()
 WHERE id=r.id;
 RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.music_video_defer_join(UUID,INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_defer_join(UUID,INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_settle_joins(p_limit INTEGER DEFAULT 25)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids UUID[]; item RECORD; jid UUID; code TEXT; failed INTEGER:=0; processed INTEGER:=0; row_failed BOOLEAN; refund_result JSONB;
BEGIN
 SELECT array_agg(id) INTO ids FROM (SELECT r.join_job_id id FROM public.music_video_requests r JOIN public.jobs j ON j.id=r.join_job_id
 WHERE r.status IN ('debited','joining') AND j.state='DEBITED' AND j.provider IS NULL AND j.provider_job_id IS NULL
 AND (r.join_checked_at IS NULL OR r.join_checked_at<=clock_timestamp())
 AND (r.created_at<=clock_timestamp()-interval '90 minutes' OR EXISTS(SELECT 1 FROM public.music_video_shots s
 JOIN public.jobs shot ON shot.id=s.job_id WHERE s.request_id=r.id AND shot.state='REFUNDED'))
 ORDER BY coalesce(r.join_checked_at,r.created_at),r.id LIMIT greatest(1,least(coalesce(p_limit,25),100))) candidates;
 -- Acquire batch owner fences and jobs before the first refund takes a balance/request lock.
 FOR item IN SELECT DISTINCT user_id FROM public.jobs WHERE id=ANY(ids) ORDER BY user_id LOOP
  PERFORM pg_advisory_xact_lock(261,hashtext(item.user_id::text));
 END LOOP;
 SELECT array_agg(id) INTO ids FROM (SELECT id FROM public.jobs WHERE id=ANY(ids) ORDER BY id FOR UPDATE SKIP LOCKED) locked;
 FOREACH jid IN ARRAY coalesce(ids,ARRAY[]::UUID[]) LOOP
  row_failed:=false;
  BEGIN
   SELECT CASE WHEN EXISTS(SELECT 1 FROM public.music_video_shots s JOIN public.jobs shot ON shot.id=s.job_id
    WHERE s.request_id=r.id AND shot.state='REFUNDED') THEN 'music_video_shot_failed'
    WHEN r.created_at<=clock_timestamp()-interval '90 minutes' THEN 'music_video_join_deadline' END INTO code
   FROM public.music_video_requests r JOIN public.jobs j ON j.id=r.join_job_id WHERE j.id=jid
   AND r.status IN ('debited','joining') AND j.state='DEBITED' AND j.provider IS NULL AND j.provider_job_id IS NULL;
   IF code IS NOT NULL THEN
    refund_result:=private.music_video_refund_join(jid,code,'refund:'||code);
    IF refund_result->>'ok'='true' AND refund_result->>'idempotent' IS DISTINCT FROM 'true' THEN processed:=processed+1; END IF;
   END IF;
  EXCEPTION WHEN OTHERS THEN failed:=failed+1; row_failed:=true; END;
  UPDATE public.music_video_requests SET join_checked_at=clock_timestamp()+CASE WHEN row_failed THEN interval '10 minutes' ELSE interval '30 seconds' END
  WHERE join_job_id=jid;
 END LOOP;
 RETURN jsonb_build_object('ok',failed=0,'processed',processed,'failed',failed);
END $$;
REVOKE ALL ON FUNCTION public.music_video_next_join(),public.music_video_start_join(UUID,JSONB,NUMERIC),public.music_video_fail_waiting_join(UUID,TEXT),public.music_video_release_join(UUID,INTEGER),public.music_video_settle_joins(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_next_join(),public.music_video_start_join(UUID,JSONB,NUMERIC),public.music_video_fail_waiting_join(UUID,TEXT),public.music_video_release_join(UUID,INTEGER),public.music_video_settle_joins(INTEGER) TO service_role;

-- Latest bodies: 0629 capacity/admission, 0396 observation/failure, 0617 upload/finalize, 0630 cancel/sweep/reconcile.
CREATE OR REPLACE FUNCTION private.editor_render_capacity(p_user UUID,p_actor UUID,p_bytes BIGINT,p_exclude UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT count(*) FROM public.editor_library_renders WHERE owner_id=p_actor)
       +(SELECT count(*) FROM public.jobs WHERE user_id=p_user AND model_id='editor-server-render' AND state IN ('DEBITED','SUBMITTED') AND id IS DISTINCT FROM p_exclude)<100
 AND (SELECT coalesce(sum(size_bytes),0) FROM public.editor_library_renders WHERE owner_id=p_actor)
       +(SELECT coalesce(sum(CASE WHEN inputs->>'resolution'='2160p' OR inputs->>'music_video'='true' OR inputs->>'kind'='music-video-join' THEN 52428800 ELSE 26214400 END),0)
         FROM public.jobs WHERE user_id=p_user AND model_id='editor-server-render' AND state IN ('DEBITED','SUBMITTED') AND id IS DISTINCT FROM p_exclude) +p_bytes<=209715200;
$$;
CREATE OR REPLACE FUNCTION public.music_video_submit(p_auth_id TEXT,p_quote_id UUID,p_idempotency_key TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; q public.music_video_quotes%ROWTYPE; r public.music_video_requests%ROWTYPE;
 amount INTEGER; shot INTEGER; joining INTEGER; debit JSONB; refusal JSONB; jobs JSONB:='[]'; jid UUID; n INTEGER; key TEXT; parts TEXT[];
BEGIN
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(u.id::text));
 PERFORM 1 FROM public.credit_balances WHERE user_id=u.id FOR UPDATE;
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_idempotency_key IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,128}$' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO amount FROM public.credit_balances WHERE user_id=u.id;
 SELECT * INTO r FROM public.music_video_requests WHERE user_id=u.id AND idempotency_key=p_idempotency_key;
 IF FOUND THEN IF r.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT jsonb_agg(job_id ORDER BY ordinal) INTO jobs FROM public.music_video_shots WHERE request_id=r.id;
  RETURN jsonb_build_object('ok',true,'idempotent',true,'request_id',r.id,'shot_job_ids',jobs,'join_job_id',r.join_job_id, 'total_credits',(SELECT total_credits FROM public.music_video_quotes WHERE id=r.quote_id),'balance_after',amount);
 END IF;
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests WHERE quote_id=q.id) THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF u.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u.id,q.song_version_id)) THEN RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 SELECT p.shot,p.joining INTO shot,joining FROM private.music_video_prices(q.length_seconds) p;
 IF shot IS DISTINCT FROM q.shot_credits OR joining IS DISTINCT FROM q.join_credits THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 IF (SELECT count(*) FROM public.music_video_requests WHERE user_id=u.id AND status IN ('debited','joining'))>=2 THEN RETURN jsonb_build_object('ok',false,'code','TOO_MANY_OPEN'); END IF;
 IF NOT private.editor_render_capacity(u.id,p_auth_id::uuid,52428800) THEN RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 IF coalesce(amount,0)<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 BEGIN
  INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key) VALUES(u.id,q.id,p_idempotency_key) RETURNING * INTO r;
  key:='mv-'||replace(r.id::text,'-','');
  FOR n IN 1..jsonb_array_length(q.shot_prompts) LOOP debit:=public.ledger_debit(u.id,key||'-s'||n,shot,'debit:generation',q.shot_model_id, jsonb_build_object('prompt',q.shot_prompts->>(n-1),'aspect_ratio',q.aspect),10,60);
   IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
    RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
   jid:=(debit->>'job_id')::uuid; jobs:=jobs||jsonb_build_array(jid);
   INSERT INTO public.music_video_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
   INSERT INTO public.music_video_dispatch(job_id,endpoint,payload) VALUES(jid,'crun:google/veo3-1-lite-t2v',
    jsonb_build_object('model','google/veo3-1-lite-t2v','input',jsonb_build_object('prompt',q.shot_prompts->>(n-1),'duration',8,'resolution','720p','aspect_ratio',q.aspect)));
  END LOOP;
  debit:=public.ledger_debit(u.id,key||'-join',joining,'debit:editor_render','editor-server-render',jsonb_build_object('kind','music-video-join','request_id',r.id),10,60);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
   RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  UPDATE public.music_video_requests SET join_job_id=(debit->>'job_id')::uuid WHERE id=r.id;
 EXCEPTION WHEN OTHERS THEN IF refusal IS NOT NULL THEN RETURN refusal; END IF;
  IF starts_with(SQLERRM,'PROVIDER_SPEND_LIMIT:') THEN parts:=string_to_array(SQLERRM,':');
   RETURN jsonb_build_object('ok',false,'code','PROVIDER_SPEND_LIMIT','scope',parts[2],'retry_after_seconds',parts[3]::integer);
  END IF;
  RAISE;
 END;
 RETURN jsonb_build_object('ok',true,'idempotent',false,'request_id',r.id,'total_credits',q.total_credits, 'balance_after',debit->'balance_after','shot_job_ids',jobs,'join_job_id',debit->'job_id');
END $$;
CREATE OR REPLACE FUNCTION public.observe_server_render(p_job_id UUID,p_state TEXT,p_observed_at TIMESTAMPTZ)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id AND provider='concat-render';
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(j.user_id::text));
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 IF j.state<>'SUBMITTED' THEN RETURN jsonb_build_object('ok',true,'lost',false); END IF;
 IF p_observed_at IS NULL OR p_observed_at>clock_timestamp() OR j.editor_render_last_callback_at>=p_observed_at THEN RETURN jsonb_build_object('ok',true,'lost',false); END IF;
 IF p_state='ended' AND coalesce(j.editor_render_started_at,j.created_at)<now()-interval '3 minutes' THEN RETURN public.fail_server_render(j.id,'run_lost')||jsonb_build_object('lost',true);
 END IF;
 IF p_state IS DISTINCT FROM 'unknown' THEN UPDATE public.jobs SET editor_render_unknown_at=NULL WHERE id=j.id;
 ELSE IF j.editor_render_unknown_at IS NOT NULL AND p_observed_at>=j.editor_render_unknown_at+interval '1 minute' AND coalesce(j.editor_render_started_at,j.created_at)<now()-interval '3 minutes' THEN
   RETURN public.fail_server_render(j.id,'run_lost')||jsonb_build_object('lost',true);
  END IF;
  UPDATE public.jobs SET editor_render_unknown_at=coalesce(editor_render_unknown_at,p_observed_at) WHERE id=j.id;
 END IF;
 RETURN jsonb_build_object('ok',true,'lost',false);
END $$;
CREATE OR REPLACE FUNCTION public.fail_server_render(p_job_id UUID,p_error TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE; result JSONB;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id AND provider='concat-render';
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(j.user_id::text));
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id AND provider='concat-render' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_error='user_cancelled' AND private.music_video_join_job(j.id) THEN RETURN jsonb_build_object('ok',false,'code','NOT_CANCELLABLE'); END IF;
 IF j.state IN ('STORED','REFUNDED') THEN RETURN jsonb_build_object('ok',true,'idempotent',true,'state',j.state); END IF;
 IF j.state NOT IN ('DEBITED','SUBMITTED','FAILED') THEN RETURN jsonb_build_object('ok',false,'code','BAD_STATE'); END IF;
 UPDATE public.jobs SET state='FAILED',error_code=CASE WHEN p_error ~ '^[a-z0-9_]{1,64}$' THEN p_error ELSE 'runner_failed' END,updated_at=now() WHERE id=j.id;
 result:=public.ledger_refund(j.id,j.user_id,j.credits,'refund:editor_render');
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EDITOR_REFUND_FAILED'; END IF;
 RETURN result||jsonb_build_object('state','REFUNDED');
END $$;
CREATE OR REPLACE FUNCTION public.server_render_upload_grant(p_job_id UUID,p_size BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE; maximum BIGINT;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id AND provider='concat-render' FOR UPDATE;
 IF NOT FOUND OR j.state<>'SUBMITTED' OR j.deleted_at IS NOT NULL OR coalesce(j.editor_render_started_at,j.created_at)<now()-interval '45 minutes'
 OR EXISTS(SELECT 1 FROM public.users WHERE id=j.user_id AND (frozen_at IS NOT NULL OR deleted_at IS NOT NULL)) OR EXISTS(SELECT 1 FROM public.evidence_holds WHERE r2_key=j.inputs->>'output_key' AND released_at IS NULL) THEN
  RETURN jsonb_build_object('ok',false,'code','UPLOAD_CLOSED'); END IF;
 IF j.editor_render_upload_grants>=4 THEN RETURN jsonb_build_object('ok',false,'code','UPLOAD_CLOSED'); END IF;
 maximum:=CASE WHEN j.inputs->>'resolution'='2160p' OR j.inputs->>'music_video'='true' OR j.inputs->>'kind'='music-video-join' THEN 52428800 ELSE 26214400 END;
 IF p_size IS NULL OR p_size NOT BETWEEN 1 AND maximum THEN RETURN jsonb_build_object('ok',false,'code','RENDER_TOO_LARGE'); END IF;
 IF j.inputs ? 'upload_size' AND (j.inputs->>'upload_size')::bigint<>p_size THEN RETURN jsonb_build_object('ok',false,'code','UPLOAD_SIZE_CONFLICT'); END IF;
 UPDATE public.jobs SET inputs=inputs||jsonb_build_object('upload_size',p_size,'upload_granted_at',now()), editor_render_upload_expires_at=now()+interval '16 minutes',editor_render_upload_grants=editor_render_upload_grants+1 WHERE id=j.id;
 RETURN jsonb_build_object('ok',true,'r2_key',j.inputs->>'output_key','size_bytes',p_size);
END $$;
CREATE OR REPLACE FUNCTION public.finalize_server_render(p_job_id UUID,p_size BIGINT,p_sha256 TEXT,p_width INTEGER,p_height INTEGER,p_seconds NUMERIC,p_frame_rate INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j public.jobs%ROWTYPE; u public.users%ROWTYPE; a UUID; rid UUID; saved public.editor_library_renders%ROWTYPE; result JSONB;
 maximum BIGINT; edge INTEGER; expected_width INTEGER; expected_height INTEGER; expected_rate INTEGER; aspect TEXT;
 ratio NUMERIC; base_width INTEGER; base_height INTEGER; scale NUMERIC; source_media_id TEXT; source_width TEXT; source_height TEXT;
BEGIN
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id AND provider='concat-render';
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(j.user_id::text));
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id AND provider='concat-render' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM 1 FROM public.credit_balances WHERE user_id=j.user_id FOR UPDATE;
 SELECT * INTO u FROM public.users WHERE id=j.user_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF j.state='STORED' THEN SELECT * INTO saved FROM public.editor_library_renders WHERE source_job_id=j.id;
  RETURN jsonb_build_object('ok',true,'idempotent',true,'state','STORED','render_id',saved.id);
 END IF;
 IF j.state<>'SUBMITTED' OR j.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','JOB_CLOSED'); END IF;
 IF u.frozen_at IS NOT NULL OR u.deleted_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.evidence_holds WHERE r2_key=j.inputs->>'output_key' AND released_at IS NULL) THEN RETURN public.fail_server_render(j.id,'render_unavailable'); END IF;
 maximum:=CASE WHEN j.inputs->>'resolution'='2160p' OR j.inputs->>'music_video'='true' OR j.inputs->>'kind'='music-video-join' THEN 52428800 ELSE 26214400 END;
 edge:=CASE j.inputs->>'resolution' WHEN '2160p' THEN 2160 WHEN '1080p' THEN 1080 WHEN '720p' THEN 720 END;
 aspect:=j.inputs#>>'{document,canvas,aspect_ratio}'; expected_rate:=(j.inputs#>>'{document,canvas,frame_rate}')::integer;
 CASE aspect WHEN '16:9' THEN ratio := 16.0 / 9.0;
  WHEN '9:16' THEN ratio := 9.0 / 16.0;
  WHEN '1:1' THEN ratio := 1.0;
  WHEN '4:5' THEN ratio := 4.0 / 5.0;
  WHEN 'source' THEN source_media_id:=j.inputs#>>'{document,timeline,video,0,mediaId}';
   source_width:=(j.inputs#>'{document,timeline,media}'->source_media_id->>'width');
   source_height:=(j.inputs#>'{document,timeline,media}'->source_media_id->>'height');
   IF source_width ~ '^[1-9][0-9]*$' AND source_height ~ '^[1-9][0-9]*$' THEN ratio:=source_width::numeric/source_height::numeric;
   END IF;
  ELSE IF aspect ~ '^custom:[1-9][0-9]{0,2}x[1-9][0-9]{0,2}$' THEN ratio:=split_part(substring(aspect from 8),'x',1)::numeric/split_part(aspect,'x',2)::numeric;
   END IF;
 END CASE;
 IF edge IS NOT NULL AND ratio IS NOT NULL AND ratio>0 THEN IF ratio>=1 THEN base_width:=greatest(2,round(edge * ratio / 2.0) * 2)::integer; base_height:=edge;
  ELSE base_width:=edge; base_height:=greatest(2,round(edge / ratio / 2.0) * 2)::integer;
  END IF;
  IF greatest(base_width,base_height) > 4096 THEN scale:=4096.0/greatest(base_width,base_height);
   expected_width:=greatest(2,floor(base_width * scale / 2.0) * 2)::integer;
   expected_height:=greatest(2,floor(base_height * scale / 2.0) * 2)::integer;
  ELSE expected_width:=base_width; expected_height:=base_height;
  END IF;
 END IF;
 IF edge IS NULL OR ratio IS NULL OR ratio<=0 OR expected_rate NOT IN (24,25,30,60) OR p_size IS NULL OR p_size NOT BETWEEN 1 AND maximum OR p_size IS DISTINCT FROM (j.inputs->>'upload_size')::bigint
 OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_width IS DISTINCT FROM expected_width OR p_height IS DISTINCT FROM expected_height
 OR p_seconds IS NULL OR abs(p_seconds-(j.inputs->>'seconds')::numeric)>greatest(2.0/nullif(p_frame_rate,0),0.1) OR p_frame_rate IS DISTINCT FROM expected_rate THEN RETURN public.fail_server_render(j.id,'render_invalid'); END IF;
 IF NOT private.editor_render_capacity(u.id,u.auth_id::uuid,p_size,j.id) THEN RETURN public.fail_server_render(j.id,'render_limit'); END IF;
 rid:=(j.inputs->>'output_id')::uuid;
 result:=public.job_stored(j.provider_job_id,'concat-render',j.inputs->>'output_key','video/mp4',p_size,p_sha256);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EDITOR_SETTLEMENT_FAILED'; END IF;
 a:=(result->>'asset_id')::uuid;
 INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key,state,width,height,seconds,frame_rate,inspected_at,expires_at,source_job_id,asset_id,music_video_join)
 VALUES(rid,u.auth_id::uuid,j.inputs->>'prompt',j.inputs->>'output_key',p_sha256,p_size,'server-'||j.id::text,'stored',p_width,p_height,p_seconds,p_frame_rate,now(),now()+interval '90 days',j.id,a,private.music_video_join_job(j.id));
 UPDATE public.assets SET expires_at=(SELECT expires_at FROM public.editor_library_renders WHERE id=rid) WHERE id=a;
 RETURN jsonb_build_object('ok',true,'state','STORED','render_id',rid,'idempotent',false);
END $$;
CREATE OR REPLACE FUNCTION public.music_video_cancel(p_auth_id TEXT,p_request_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE req public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; d public.music_video_dispatch%ROWTYPE;
 result JSONB; refunded INTEGER:=0; running INTEGER:=0;
BEGIN
 SELECT r.* INTO req FROM public.music_video_requests r JOIN public.users u ON u.id=r.user_id WHERE r.id=p_request_id AND u.auth_id=p_auth_id AND u.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(req.user_id::text));
 PERFORM locked_job.id FROM public.jobs locked_job WHERE locked_job.id=req.join_job_id OR locked_job.id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=req.id) ORDER BY locked_job.id FOR UPDATE;
 SELECT * INTO req FROM public.music_video_requests WHERE id=p_request_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.jobs WHERE id=req.join_job_id AND state='SUBMITTED') THEN RETURN jsonb_build_object('ok',false,'code','NOT_CANCELLABLE'); END IF;
 IF req.status NOT IN ('debited','joining','cancelled') THEN RETURN jsonb_build_object('ok',false,'code','NOT_CANCELLABLE'); END IF;
 FOR j IN SELECT * FROM public.jobs WHERE id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=req.id) ORDER BY id LOOP SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=j.id FOR UPDATE;
  IF d.state='READY' THEN PERFORM private.refund_music_video_dispatch(j.id,'user_cancelled','refund:user_cancelled');
   refunded:=refunded+1;
  ELSIF d.state IN ('STARTED','UNKNOWN','ACCEPTED') THEN running:=running+1; END IF;
 END LOOP;
 SELECT * INTO j FROM public.jobs WHERE id=req.join_job_id;
 IF j.state='DEBITED' AND j.provider_job_id IS NULL THEN UPDATE public.jobs SET error_code='user_cancelled',updated_at=statement_timestamp() WHERE id=j.id;
  result:=public.ledger_refund(j.id,j.user_id,j.credits,'refund:user_cancelled');
  IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video join refund refused'; END IF;
  refunded:=refunded+1;
 END IF;
 UPDATE public.music_video_requests SET status='cancelled',updated_at=statement_timestamp() WHERE id=req.id;
 RETURN jsonb_build_object('ok',true,'idempotent',req.status='cancelled','refunded',refunded,'still_running',running);
END $$;
CREATE OR REPLACE FUNCTION public.sweep_stuck_jobs( p_debited_minutes INTEGER DEFAULT 15,p_submitted_minutes INTEGER DEFAULT 120, p_limit INTEGER DEFAULT 200,p_succeeded_minutes INTEGER DEFAULT 60
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_job RECORD; v_refunded INTEGER:=0; v_failed INTEGER:=0; v_unstored INTEGER:=0; v_unpaid INTEGER:=0; v_res JSONB;
BEGIN
 FOR v_job IN SELECT j.id,j.user_id,j.credits,j.state FROM public.jobs j WHERE NOT (j.state='DEBITED' AND j.provider IS NULL AND private.music_video_join_job(j.id)) AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
   AND NOT EXISTS(SELECT 1 FROM public.crun_dispatch d WHERE d.job_id=j.id AND d.state IN('READY','STARTED','ACCEPTED','UNKNOWN','DEFERRED')) AND NOT EXISTS(SELECT 1 FROM public.editor_manual_commit_operations o WHERE o.job_id=j.id
    AND o.state='DELIVERING') AND NOT (j.state='DEBITED' AND EXISTS(SELECT 1 FROM public.music_video_dispatch d WHERE d.job_id=j.id AND d.state IN ('READY','STARTED','UNKNOWN','ACCEPTED')))
   AND ((j.state='DEBITED' AND j.updated_at<now()-make_interval(mins=>p_debited_minutes) AND NOT(j.error_code IS NOT DISTINCT FROM 'provider_outcome_unknown' AND EXISTS(
       SELECT 1 FROM public.provider_spend_reservations r WHERE r.user_id=j.user_id AND (r.effect_key=j.idempotency_key OR starts_with(r.effect_key,j.idempotency_key||':a')))))
    OR (j.state IN('SUBMITTED','FAILOVER') AND j.updated_at<now()-make_interval(mins=>p_submitted_minutes)) OR (j.state='SUCCEEDED' AND j.updated_at<now()-make_interval(mins=>p_succeeded_minutes)
      AND NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=j.id)) OR (j.state='FAILED' AND (j.credits>0 OR j.free_allowance) AND j.updated_at<now()-make_interval(mins=>p_debited_minutes)
      AND NOT EXISTS(SELECT 1 FROM public.ledger_entries le WHERE le.job_id=j.id AND le.delta>0))) ORDER BY j.updated_at LIMIT p_limit FOR UPDATE OF j SKIP LOCKED LOOP IF v_job.state IN('SUBMITTED','FAILOVER') THEN
   UPDATE public.jobs SET state='FAILED',error_code='stuck_timeout',updated_at=now() WHERE id=v_job.id; v_failed:=v_failed+1;
  ELSIF v_job.state='SUCCEEDED' THEN UPDATE public.jobs SET state='FAILED',error_code='asset_store_failed',updated_at=now() WHERE id=v_job.id; v_unstored:=v_unstored+1;
  ELSIF v_job.state='FAILED' THEN v_unpaid:=v_unpaid+1; END IF;
  v_res:=public.ledger_refund(v_job.id,v_job.user_id,v_job.credits,CASE v_job.state WHEN 'DEBITED' THEN 'refund:stuck_debited' WHEN 'SUCCEEDED' THEN 'refund:asset_store_failed'
   WHEN 'FAILED' THEN 'refund:failed_unpaid' ELSE 'refund:stuck_submitted' END);
  IF (v_res->>'ok')::BOOLEAN AND NOT COALESCE((v_res->>'idempotent')::BOOLEAN,false) THEN v_refunded:=v_refunded+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'failed',v_failed,'unstored',v_unstored,'unpaid_failures',v_unpaid,'refunded',v_refunded);
END $$;
CREATE OR REPLACE FUNCTION public.reconcile_provider_submit_unknown( p_job_id UUID, p_outcome TEXT, p_provider_job_id TEXT DEFAULT NULL ) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_job public.jobs%ROWTYPE; v_provider TEXT; v_result JSONB;
BEGIN
    IF p_outcome NOT IN ('ACCEPTED','REJECTED') OR (p_outcome = 'ACCEPTED' AND (p_provider_job_id IS NULL OR p_provider_job_id !~ '^[A-Za-z0-9._-]{1,128}$')) OR (p_outcome = 'REJECTED' AND p_provider_job_id IS NOT NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_OUTCOME');
    END IF;
    SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
    IF EXISTS(SELECT 1 FROM public.music_video_dispatch WHERE job_id=p_job_id) OR private.music_video_join_job(p_job_id) THEN RETURN jsonb_build_object('ok',false,'code','MUSIC_VIDEO_RECONCILE_REQUIRED');
    END IF;
    IF NOT FOUND OR v_job.state <> 'DEBITED' OR v_job.error_code IS DISTINCT FROM 'provider_outcome_unknown' THEN RETURN jsonb_build_object('ok', false, 'code', 'JOB_NOT_RECONCILABLE');
    END IF;
    SELECT r.provider INTO v_provider FROM public.provider_spend_reservations r WHERE r.user_id = v_job.user_id AND (r.effect_key = v_job.idempotency_key OR starts_with(r.effect_key, v_job.idempotency_key || ':a'))
     ORDER BY r.admitted_at DESC LIMIT 1;
    IF v_provider IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'JOB_NOT_RECONCILABLE');
    END IF;
    IF p_outcome = 'ACCEPTED' THEN v_result := public.job_submitted(v_job.id, v_provider, p_provider_job_id);
        IF v_result->>'ok' = 'true' THEN UPDATE public.jobs SET error_code = NULL WHERE id = v_job.id;
        END IF;
        RETURN v_result;
    END IF;
    UPDATE public.jobs SET error_code = 'provider_submit_failed', updated_at = now() WHERE id = v_job.id;
    v_result := public.ledger_refund(v_job.id, v_job.user_id, v_job.credits, 'refund:submit_rejected_reconciled');
    RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION private.editor_render_capacity(UUID,UUID,BIGINT,UUID) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT),public.observe_server_render(UUID,TEXT,TIMESTAMPTZ),public.fail_server_render(UUID,TEXT),public.server_render_upload_grant(UUID,BIGINT),public.finalize_server_render(UUID,BIGINT,TEXT,INTEGER,INTEGER,NUMERIC,INTEGER),public.music_video_cancel(TEXT,UUID),public.sweep_stuck_jobs(INTEGER,INTEGER,INTEGER,INTEGER),public.reconcile_provider_submit_unknown(UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT),public.observe_server_render(UUID,TEXT,TIMESTAMPTZ),public.fail_server_render(UUID,TEXT),public.server_render_upload_grant(UUID,BIGINT),public.finalize_server_render(UUID,BIGINT,TEXT,INTEGER,INTEGER,NUMERIC,INTEGER),public.music_video_cancel(TEXT,UUID),public.sweep_stuck_jobs(INTEGER,INTEGER,INTEGER,INTEGER),public.reconcile_provider_submit_unknown(UUID,TEXT,TEXT) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
