-- Music Video's final lip-sync pass is private orchestration, not a public tool.
-- The customer sees one prepaid "join" line; internally that price buys the
-- assembly render and the final fal pass, which becomes the only public asset.
BEGIN;

ALTER TABLE public.music_video_requests
 ADD COLUMN IF NOT EXISTS lip_sync_job_id UUID UNIQUE REFERENCES public.jobs(id);

CREATE TABLE IF NOT EXISTS public.music_video_lip_sync_dispatch (
 job_id UUID PRIMARY KEY REFERENCES public.jobs(id),
 state TEXT NOT NULL DEFAULT 'WAITING' CHECK(state IN ('WAITING','STARTED','ACCEPTED','REJECTED','UNKNOWN','CLOSED')),
 attempt_token UUID, started_at TIMESTAMPTZ, failure_code TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.music_video_lip_sync_dispatch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.music_video_lip_sync_dispatch FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.music_video_lip_sync_dispatch FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.music_video_lip_sync_dispatch TO service_role;

CREATE OR REPLACE FUNCTION private.music_video_lip_sync_price()
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT credits_5s FROM public.model_catalog WHERE id='latentsync' AND provider='fal'
 AND provider_endpoint='fal-ai/latentsync' AND cost_unit='per_generation' AND credits_5s>0
$$;
REVOKE ALL ON FUNCTION private.music_video_lip_sync_price() FROM PUBLIC,anon,authenticated,service_role;

-- The old public offer remains inactive after customer-flow QA. This private,
-- server-controlled path has fixed owned inputs and is priced from the same row.
CREATE OR REPLACE FUNCTION private.music_video_prices(p_seconds INTEGER)
RETURNS TABLE(shot INTEGER,joining INTEGER) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE m public.model_catalog%ROWTYPE; billing NUMERIC; finish INTEGER;
BEGIN
 SELECT s.credits_5s INTO shot FROM public.model_catalog s WHERE s.id='veo-3.1-lite-kie' AND s.active AND s.provider='crun'
 AND s.provider_endpoint='crun:google/veo3-1-lite-t2v' AND s.credits_5s>0;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO m FROM public.model_catalog WHERE id='editor-server-render' AND provider='concat-render';
 finish:=private.music_video_lip_sync_price();
 IF NOT FOUND OR finish IS NULL OR NOT m.active OR jsonb_typeof(m.editor_render_rates->'720p'->'billing_seconds') IS DISTINCT FROM 'number' THEN RETURN; END IF;
 billing:=(m.editor_render_rates->'720p'->>'billing_seconds')::numeric;
 IF billing<=0 OR m.cost_unit IS DISTINCT FROM 'per_second' OR m.credits_5s<=0
 OR ceil(m.credits_5s*p_seconds/billing)+finish>2147483647 THEN RETURN; END IF;
 joining:=private.editor_render_credits(m.credits_5s,p_seconds,billing)+finish;
 RETURN NEXT;
END $$;

-- 0644's admission body, with the single visible finishing line split into two
-- prepaid jobs. The returned join id is the final asset job, never the assembly.
CREATE OR REPLACE FUNCTION public.music_video_submit(p_auth_id TEXT,p_quote_id UUID,p_idempotency_key TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; q public.music_video_quotes%ROWTYPE; r public.music_video_requests%ROWTYPE;
 amount INTEGER; shot INTEGER; joining INTEGER; finish INTEGER; render_credits INTEGER; debit JSONB; refusal JSONB;
 jobs JSONB:='[]'; jid UUID; assembly UUID; final_job UUID; n INTEGER; key TEXT; parts TEXT[]; source_code TEXT;
 rate_limit INTEGER; used INTEGER; needed INTEGER; retry INTEGER; shot_prompt TEXT;
BEGIN
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(u.id::text));
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF q.redo_of_request_id IS NOT NULL THEN
  PERFORM id FROM public.jobs WHERE id IN (SELECT job_id FROM private.music_video_request_shots(q.redo_of_request_id)) ORDER BY id FOR UPDATE;
  PERFORM id FROM public.assets WHERE job_id IN (SELECT job_id FROM private.music_video_request_shots(q.redo_of_request_id)) ORDER BY id FOR UPDATE;
 END IF;
 PERFORM 1 FROM public.credit_balances WHERE user_id=u.id FOR UPDATE;
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_idempotency_key IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,128}$' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO amount FROM public.credit_balances WHERE user_id=u.id;
 SELECT * INTO r FROM public.music_video_requests WHERE user_id=u.id AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF r.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT jsonb_agg(job_id ORDER BY ordinal) INTO jobs FROM private.music_video_request_shots(r.id);
  RETURN jsonb_build_object('ok',true,'idempotent',true,'request_id',r.id,'shot_job_ids',jobs,
   'join_job_id',r.lip_sync_job_id,'total_credits',(SELECT total_credits FROM public.music_video_quotes WHERE id=r.quote_id),'balance_after',amount);
 END IF;
 IF EXISTS(SELECT 1 FROM public.runtime_switches sw WHERE sw.key='generation' AND sw.state='off') THEN RETURN jsonb_build_object('ok',false,'code','FEATURE_PAUSED'); END IF;
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests WHERE quote_id=q.id) THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF u.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 IF EXISTS(SELECT 1 FROM public.user_ai_controls c WHERE c.user_id=u.id AND c.ai_disabled) THEN RETURN jsonb_build_object('ok',false,'code','AI_DISABLED'); END IF;
 rate_limit:=LEAST(10,(SELECT c.gen_limit_per_window FROM public.user_ai_controls c WHERE c.user_id=u.id),(SELECT p.gen_limit_per_window FROM public.ai_limit_policy p));
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(q.shot_prompts) WITH ORDINALITY p(prompt,ordinal)
 WHERE (q.redo_of_request_id IS NULL OR p.ordinal=ANY(q.redo_ordinals)) AND (p.prompt IS NULL OR p.prompt !~ '[^[:space:]]')) THEN
  RETURN jsonb_build_object('ok',false,'code','PROMPT_REQUIRED'); END IF;
 IF q.look !~ '[^[:space:]]' THEN RETURN jsonb_build_object('ok',false,'code','LOOK_REQUIRED'); END IF;
 IF q.redo_of_request_id IS NOT NULL THEN
  source_code:=private.music_video_redo_source(u.id,q.redo_of_request_id);
  IF source_code IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',source_code); END IF;
  IF cardinality(q.redo_ordinals)<>(SELECT count(DISTINCT x) FROM unnest(q.redo_ordinals) x)
  OR EXISTS(SELECT 1 FROM unnest(q.redo_ordinals) x WHERE x IS NULL OR x NOT BETWEEN 1 AND (q.length_seconds+7)/8)
  OR EXISTS(SELECT 1 FROM generate_series(1,(q.length_seconds+7)/8) i WHERE NOT i=ANY(q.redo_ordinals)
   AND (SELECT count(*) FROM private.music_video_request_shots(q.redo_of_request_id) s
    WHERE s.ordinal=i AND private.music_video_shot_usable(u.id,s.job_id))<>1) THEN
   RETURN jsonb_build_object('ok',false,'code','NOT_REUSABLE'); END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u.id,q.song_version_id)) THEN RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 SELECT p.shot,p.joining INTO shot,joining FROM private.music_video_prices(q.length_seconds) p;
 finish:=private.music_video_lip_sync_price(); render_credits:=joining-finish;
 IF shot IS DISTINCT FROM q.shot_credits OR joining IS DISTINCT FROM q.join_credits OR finish IS NULL OR render_credits<=0 THEN
  RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 IF (SELECT count(*) FROM public.music_video_requests WHERE user_id=u.id AND status IN ('debited','joining'))>=2 THEN RETURN jsonb_build_object('ok',false,'code','TOO_MANY_OPEN'); END IF;
 IF NOT private.editor_render_capacity(u.id,p_auth_id::uuid,52428800) THEN RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 IF coalesce(amount,0)<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 needed:=2+CASE WHEN q.redo_of_request_id IS NULL THEN jsonb_array_length(q.shot_prompts) ELSE cardinality(q.redo_ordinals) END;
 IF needed>rate_limit THEN RETURN jsonb_build_object('ok',false,'code','LIMIT_TOO_LOW'); END IF;
 SELECT count(*),greatest(1,coalesce(ceil(extract(epoch FROM (min(created_at)+interval '60 seconds'-now()))),60))::integer INTO used,retry
 FROM public.jobs WHERE user_id=u.id AND model_id<>'editor-manual-commit' AND created_at>now()-interval '60 seconds';
 IF used+needed>rate_limit THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','count',used,'limit',rate_limit,'retry_after_seconds',retry); END IF;
 BEGIN
  INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key) VALUES(u.id,q.id,p_idempotency_key) RETURNING * INTO r;
  key:='mv-'||replace(r.id::text,'-','');
  FOR n IN 1..jsonb_array_length(q.shot_prompts) LOOP
   IF q.redo_of_request_id IS NOT NULL AND NOT n=ANY(q.redo_ordinals) THEN
    SELECT s.job_id INTO jid FROM private.music_video_request_shots(q.redo_of_request_id) s WHERE s.ordinal=n;
    INSERT INTO public.music_video_reused_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid); jobs:=jobs||jsonb_build_array(jid); CONTINUE;
   END IF;
   shot_prompt:=q.look||E'\n'||(q.shot_prompts->>(n-1));
   debit:=public.ledger_debit(u.id,key||'-s'||n,shot,'debit:generation',q.shot_model_id,
    jsonb_build_object('prompt',shot_prompt,'aspect_ratio',q.aspect),rate_limit,60);
   IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN
    refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
    RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
   jid:=(debit->>'job_id')::uuid; jobs:=jobs||jsonb_build_array(jid);
   INSERT INTO public.music_video_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
   INSERT INTO public.music_video_dispatch(job_id,endpoint,payload) VALUES(jid,'crun:google/veo3-1-lite-t2v',
    jsonb_build_object('model','google/veo3-1-lite-t2v','input',jsonb_build_object('prompt',shot_prompt,'duration',8,'resolution','720p','aspect_ratio',q.aspect)));
  END LOOP;
  debit:=public.ledger_debit(u.id,key||'-assembly',render_credits,'debit:editor_render','editor-server-render',
   jsonb_build_object('kind','music-video-join','request_id',r.id,'visibility','internal'),rate_limit,60);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=coalesce(debit,jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT')); RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  assembly:=(debit->>'job_id')::uuid;
  -- This is an owned composite stage, so it holds one of the bounded fal
  -- reservations even though the old standalone LatentSync offer stays off.
  debit:=private.ledger_debit_for_admission(u.id,key||'-finish',finish,'debit:generation','latentsync',
   jsonb_build_object('kind','music-video-finish','request_id',r.id),rate_limit,60,true);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=coalesce(debit,jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT')); RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  final_job:=(debit->>'job_id')::uuid;
  UPDATE public.music_video_requests SET join_job_id=assembly,lip_sync_job_id=final_job WHERE id=r.id;
  INSERT INTO public.music_video_lip_sync_dispatch(job_id) VALUES(final_job);
 EXCEPTION WHEN OTHERS THEN
  IF refusal IS NOT NULL THEN RETURN refusal; END IF;
  IF starts_with(SQLERRM,'PROVIDER_SPEND_LIMIT:') THEN parts:=string_to_array(SQLERRM,':');
   RETURN jsonb_build_object('ok',false,'code','PROVIDER_SPEND_LIMIT','scope',parts[2],'retry_after_seconds',parts[3]::integer); END IF;
  RAISE;
 END;
 RETURN jsonb_build_object('ok',true,'idempotent',false,'request_id',r.id,'total_credits',q.total_credits,
  'balance_after',debit->'balance_after','shot_job_ids',jobs,'join_job_id',final_job);
END $$;

CREATE OR REPLACE FUNCTION public.claim_music_video_lip_sync()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate RECORD; token UUID:=gen_random_uuid(); result JSONB;
BEGIN
 SELECT r.id,r.lip_sync_job_id,r.join_job_id,render.r2_key INTO candidate
 FROM public.music_video_requests r JOIN public.jobs assembly ON assembly.id=r.join_job_id AND assembly.state='STORED'
 JOIN public.editor_library_renders render ON render.source_job_id=assembly.id AND render.state='stored' AND render.expires_at>now()
 JOIN public.jobs finished ON finished.id=r.lip_sync_job_id AND finished.state='DEBITED' AND finished.provider IS NULL AND finished.provider_job_id IS NULL
 JOIN public.music_video_lip_sync_dispatch d ON d.job_id=finished.id AND d.state='WAITING'
 JOIN public.users u ON u.id=r.user_id AND u.frozen_at IS NULL AND u.deleted_at IS NULL
 WHERE r.status='joining' AND finished.deleted_at IS NULL AND render.r2_key IS NOT NULL
 ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF d,finished SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.music_video_lip_sync_dispatch SET state='STARTED',attempt_token=token,started_at=clock_timestamp(),updated_at=now()
 WHERE job_id=candidate.lip_sync_job_id;
 result:=jsonb_build_object('job_id',candidate.lip_sync_job_id,'attempt_token',token,
  'endpoint','fal-ai/latentsync','r2_key',candidate.r2_key);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.record_music_video_lip_sync(p_job_id UUID,p_attempt_token UUID,p_outcome TEXT,
 p_provider_job_id TEXT DEFAULT NULL,p_failure_code TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d public.music_video_lip_sync_dispatch%ROWTYPE; j public.jobs%ROWTYPE; result JSONB;
BEGIN
 SELECT * INTO d FROM public.music_video_lip_sync_dispatch WHERE job_id=p_job_id FOR UPDATE;
 SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
 IF d.job_id IS NULL OR j.id IS NULL OR d.state NOT IN ('STARTED','UNKNOWN') OR d.attempt_token IS DISTINCT FROM p_attempt_token
 OR (d.state='UNKNOWN' AND p_outcome<>'ACCEPTED') THEN RETURN jsonb_build_object('ok',false,'code','STALE_ATTEMPT'); END IF;
 IF p_outcome='DEFERRED' THEN
  UPDATE public.music_video_lip_sync_dispatch SET state='WAITING',attempt_token=NULL,started_at=NULL,failure_code=p_failure_code,updated_at=now() WHERE job_id=p_job_id;
  RETURN jsonb_build_object('ok',true);
 ELSIF p_outcome='ACCEPTED' AND p_provider_job_id~'^[A-Za-z0-9._-]{1,128}$' THEN
  result:=public.job_submitted(p_job_id,'fal',p_provider_job_id);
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

CREATE OR REPLACE FUNCTION public.music_video_settle_lip_sync(p_limit INTEGER DEFAULT 25)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item RECORD; processed INTEGER:=0; result JSONB;
BEGIN
 -- A claim is not a renewable lease: after two minutes it becomes UNKNOWN,
 -- never WAITING, so an interrupted Worker cannot submit the paid provider
 -- request twice. Late accepted-handle evidence for the same token can still
 -- resolve it. If no evidence arrives within thirty minutes, refund the final
 -- stage; the second loop below then refunds the hidden assembly too.
 FOR item IN SELECT d.job_id,j.user_id,j.credits FROM public.music_video_lip_sync_dispatch d
 JOIN public.jobs j ON j.id=d.job_id AND j.state='DEBITED' AND j.provider_job_id IS NULL
 WHERE d.state='STARTED' AND d.started_at<statement_timestamp()-interval '2 minutes'
 ORDER BY d.started_at,d.job_id LIMIT greatest(1,least(coalesce(p_limit,25),100)) FOR UPDATE OF j,d SKIP LOCKED LOOP
  UPDATE public.music_video_lip_sync_dispatch SET state='UNKNOWN',failure_code='provider_outcome_unknown',updated_at=statement_timestamp()
   WHERE job_id=item.job_id AND state='STARTED';
  UPDATE public.jobs SET error_code='provider_outcome_unknown'
   WHERE id=item.job_id AND state='DEBITED' AND provider_job_id IS NULL;
  processed:=processed+1;
 END LOOP;
 FOR item IN SELECT d.job_id,j.user_id,j.credits FROM public.music_video_lip_sync_dispatch d
 JOIN public.jobs j ON j.id=d.job_id AND j.state='DEBITED' AND j.provider_job_id IS NULL
 WHERE d.state='UNKNOWN' AND d.updated_at<statement_timestamp()-interval '30 minutes'
 ORDER BY d.updated_at,d.job_id LIMIT greatest(1,least(coalesce(p_limit,25),100)) FOR UPDATE OF j,d SKIP LOCKED LOOP
  PERFORM pg_advisory_xact_lock(261,hashtext(item.user_id::text));
  PERFORM public.job_submit_rejected(item.job_id,'provider_outcome_unknown');
  result:=public.ledger_refund(item.job_id,item.user_id,item.credits,'refund:provider_outcome_unknown');
  UPDATE public.music_video_lip_sync_dispatch SET state='REJECTED',failure_code='provider_outcome_unknown',updated_at=statement_timestamp()
   WHERE job_id=item.job_id;
  IF result->>'ok'='true' THEN processed:=processed+1; END IF;
 END LOOP;
 FOR item IN SELECT r.lip_sync_job_id job_id,j.user_id,j.credits FROM public.music_video_requests r
 JOIN public.jobs assembly ON assembly.id=r.join_job_id AND assembly.state='REFUNDED'
 JOIN public.jobs j ON j.id=r.lip_sync_job_id AND j.state='DEBITED'
 JOIN public.music_video_lip_sync_dispatch d ON d.job_id=j.id AND d.state='WAITING'
 ORDER BY r.updated_at LIMIT greatest(1,least(coalesce(p_limit,25),100)) FOR UPDATE OF j,d SKIP LOCKED LOOP
  PERFORM pg_advisory_xact_lock(261,hashtext(item.user_id::text));
  PERFORM public.job_submit_rejected(item.job_id,'music_video_assembly_failed');
  result:=public.ledger_refund(item.job_id,item.user_id,item.credits,'refund:music_video_assembly_failed');
  UPDATE public.music_video_lip_sync_dispatch SET state='REJECTED',failure_code='music_video_assembly_failed',updated_at=now() WHERE job_id=item.job_id;
  IF result->>'ok'='true' THEN processed:=processed+1; END IF;
 END LOOP;
 -- If the private finishing pass fails after a successful assembly, the
 -- customer receives the whole visible finishing price back. Never charge for
 -- an internal file that cannot become the promised Music Video.
 FOR item IN SELECT r.join_job_id job_id,j.user_id,j.credits FROM public.music_video_requests r
 JOIN public.jobs finished ON finished.id=r.lip_sync_job_id AND finished.state='REFUNDED'
 JOIN public.jobs j ON j.id=r.join_job_id AND j.state='STORED'
 ORDER BY r.updated_at LIMIT greatest(1,least(coalesce(p_limit,25),100)) FOR UPDATE OF j SKIP LOCKED LOOP
  PERFORM pg_advisory_xact_lock(261,hashtext(item.user_id::text));
  UPDATE public.jobs SET state='FAILED',error_code='music_video_finish_failed',updated_at=now()
   WHERE id=item.job_id AND state='STORED';
  result:=public.ledger_refund(item.job_id,item.user_id,item.credits,'refund:music_video_finish_failed');
  IF result->>'ok'='true' THEN processed:=processed+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'processed',processed);
END $$;

REVOKE ALL ON FUNCTION public.claim_music_video_lip_sync(),public.record_music_video_lip_sync(UUID,UUID,TEXT,TEXT,TEXT),
 public.music_video_settle_lip_sync(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_music_video_lip_sync(),public.record_music_video_lip_sync(UUID,UUID,TEXT,TEXT,TEXT),
 public.music_video_settle_lip_sync(INTEGER) TO service_role;

-- A request settles only when the private final job settles. The assembly may
-- be STORED for minutes without becoming a customer-visible finished video.
CREATE OR REPLACE FUNCTION private.music_video_job_settled()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; request UUID;
BEGIN
 IF NEW.state NOT IN ('STORED','REFUNDED') THEN RETURN NEW; END IF;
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

-- Preserve the public shape: "join" is the final asset and the two internal
-- finishing debits are collapsed into one receipt line.
CREATE OR REPLACE FUNCTION private.music_video_view(p_request UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH lines AS (
  SELECT own.kind,own.ordinal,own.place,own.job_id,l.delta,l.created_at
  FROM (SELECT 'shot' AS kind,s.ordinal,s.ordinal AS place,s.job_id FROM public.music_video_shots s WHERE s.request_id=p_request
   UNION ALL SELECT 'join',NULL,5,r.join_job_id FROM public.music_video_requests r WHERE r.id=p_request
   UNION ALL SELECT 'join',NULL,5,r.lip_sync_job_id FROM public.music_video_requests r WHERE r.id=p_request) own
  JOIN public.ledger_entries l ON l.job_id=own.job_id
  WHERE (l.delta<0 AND l.reason LIKE 'debit:%') OR l.delta>0
 ), receipt_lines AS (
  SELECT kind,ordinal,place,delta>0 refunded,sum(abs(delta)) credits,min(created_at) created_at
  FROM lines GROUP BY kind,ordinal,place,delta>0
 )
 SELECT jsonb_build_object('id',r.id,'idempotency_key',r.idempotency_key,'status',r.status,'aspect',q.aspect,
  'length_seconds',q.length_seconds,'song_title',private.music_video_song_title(r.id),'redo_of',q.redo_of_request_id,'created_at',r.created_at,
  'shots',(SELECT coalesce(jsonb_agg(jsonb_build_object('ordinal',s.ordinal,'job_id',s.job_id,'state',shot.state,
   'error_code',shot.error_code,'credits',coalesce((SELECT sum(-l.delta) FROM lines l WHERE l.job_id=s.job_id AND l.delta<0),0),
   'refunded',EXISTS(SELECT 1 FROM lines l WHERE l.job_id=s.job_id AND l.delta>0),'reused',s.reused) ORDER BY s.ordinal),'[]'::jsonb)
   FROM private.music_video_request_shots(r.id) s JOIN public.jobs shot ON shot.id=s.job_id),
  'join',jsonb_build_object('job_id',finished.id,'state',finished.state,
   'refunded',EXISTS(SELECT 1 FROM lines l WHERE l.kind='join' AND l.delta>0)),
  'receipt',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',l.kind,'ordinal',l.ordinal,
   'type',CASE WHEN l.refunded THEN 'refund' ELSE 'debit' END,'credits',l.credits,'created_at',l.created_at)
   ORDER BY l.place,l.refunded),'[]'::jsonb) FROM receipt_lines l),
  'charged_credits',(SELECT coalesce(sum(-l.delta) FILTER(WHERE l.delta<0),0) FROM lines l),
  'refunded_credits',(SELECT coalesce(sum(l.delta) FILTER(WHERE l.delta>0),0) FROM lines l),
  'can_cancel',r.status IN ('debited','joining') AND assembly.state<>'SUBMITTED' AND finished.state<>'SUBMITTED',
  'can_redo',private.music_video_redo_source(r.user_id,r.id) IS NULL)
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.jobs assembly ON assembly.id=r.join_job_id JOIN public.jobs finished ON finished.id=r.lip_sync_job_id WHERE r.id=p_request;
$$;
REVOKE ALL ON FUNCTION private.music_video_view(UUID) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_job_group(p_job UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',own.request_id,'part',own.part,'ordinal',own.ordinal,'song_title',private.music_video_song_title(own.request_id))
 FROM (SELECT s.request_id,'shot' AS part,s.ordinal FROM public.music_video_shots s WHERE s.job_id=p_job
  UNION ALL SELECT r.id,'join',NULL FROM public.music_video_requests r WHERE r.join_job_id=p_job
  UNION ALL SELECT r.id,'join',NULL FROM public.music_video_requests r WHERE r.lip_sync_job_id=p_job) own LIMIT 1
$$;
REVOKE ALL ON FUNCTION private.music_video_job_group(UUID) FROM PUBLIC,anon,authenticated,service_role;

-- 0650's wins reader, with private composite work excluded from creation
-- counts. Ledger spending still includes both prepaid internal stages and the
-- two lines remain collapsed only in the Music Video receipt.
CREATE OR REPLACE FUNCTION public.read_your_wins(p_auth_id TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE;
 today DATE:=(now() AT TIME ZONE 'UTC')::date;
 week_start TIMESTAMPTZ:=date_trunc('week',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'; result JSONB;
BEGIN
 SELECT * INTO u FROM public.users WHERE auth_id=p_auth_id;
 IF NOT FOUND OR u.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_UNAVAILABLE'); END IF;
 WITH completed_routes AS MATERIALIZED (
  SELECT DISTINCT ON(a.job_id) a.job_id,r.supplier,r.endpoint FROM public.job_attempts a
  JOIN public.jobs j ON j.id=a.job_id JOIN public.model_routes r ON r.id=a.route_id AND r.model_id=j.model_id
  WHERE j.user_id=u.id AND a.outcome='completed' ORDER BY a.job_id,a.attempt_no DESC
 ), owned_jobs AS MATERIALIZED (
  SELECT j.*,m.modality,coalesce(r.endpoint,m.provider_endpoint) duration_endpoint,
   coalesce(r.supplier,m.provider) duration_provider FROM public.jobs j
  LEFT JOIN public.model_catalog m ON m.id=j.model_id LEFT JOIN completed_routes r ON r.job_id=j.id WHERE j.user_id=u.id
 ), creations AS MATERIALIZED (
  SELECT j.id,j.created_at,
   CASE WHEN j.modality LIKE '%-image' THEN 'image' WHEN j.modality LIKE '%-video' THEN 'video'
    WHEN j.modality IN ('audio','text-to-speech','text-to-audio','audio-to-audio') THEN 'audio' ELSE 'other' END kind,
   CASE WHEN j.provider=j.duration_provider AND j.duration_endpoint IN (
    'fal-ai/kling-video/v2.6/pro/text-to-video','fal-ai/wan-25-preview/text-to-video',
    'fal-ai/kling-video/o1/video-to-video/reference','fal-ai/kling-video/v3/pro/image-to-video',
    'market:kling-3.0/video','market:wan/2-5-text-to-video','market:kling-2.6/text-to-video',
    'byteplus:seedance-2.0-fast','byteplus:seedance-2.0-mini','byteplus:seedance-2.0',
    'byteplus:seedance-2.5','byteplus:seedance-1.0-pro-fast','bytedance/seedance-2.0-fast')
    THEN coalesce(j.inputs->>'duration_seconds','5') END seconds,
   (SELECT max(a.duration_ms) FROM public.assets a WHERE a.job_id=j.id AND a.mime_type='video/mp4' AND a.output_label IS NULL) measured_ms
  FROM owned_jobs j WHERE j.deleted_at IS NULL AND j.state='STORED'
   AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r
    WHERE r.join_job_id=j.id AND r.lip_sync_job_id IS NOT NULL)
   AND j.inputs->>'kind' IS DISTINCT FROM 'chat' AND j.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit'
   AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis' AND j.created_at<=now()
   AND NOT EXISTS(SELECT 1 FROM public.music_video_shots s WHERE s.job_id=j.id)
 ), ranked AS (
  SELECT c.*,row_number() OVER(ORDER BY c.created_at,c.id) ordinal FROM creations c
 ), entries AS MATERIALIZED (
  SELECT e.* FROM public.ledger_entries e WHERE e.user_id=u.id
 ), chat_jobs AS (
  SELECT e.job_id FROM entries e WHERE e.reason LIKE 'debit:chat%' AND e.job_id IS NOT NULL
  UNION SELECT j.id FROM owned_jobs j WHERE j.inputs->>'kind'='chat'
 ), spending AS (
  SELECT e.* FROM entries e WHERE e.job_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM chat_jobs c WHERE c.job_id=e.job_id)
 ), targets AS MATERIALIZED (
  SELECT t.* FROM public.social_posts p JOIN public.social_post_targets t ON t.post_id=p.id
  WHERE p.created_by_user_id=u.id AND t.publish_status='published' AND t.published_at<=now()
 ), posts AS (
  SELECT t.post_id,min(t.published_at) published_at FROM targets t GROUP BY t.post_id
 ), views AS (
  SELECT a.account_id,a.platform_post_id,a.metrics,min(t.published_at) published_at,min(t.network) network
  FROM targets t JOIN public.social_analytics_posts a ON a.account_id=t.account_id AND a.platform_post_id=t.platform_post_id
  WHERE jsonb_typeof(a.metrics->'views')='number' GROUP BY a.account_id,a.platform_post_id,a.metrics
 ), days AS (
  SELECT DISTINCT substr(e.reason,15)::date d FROM entries e WHERE e.reason~'^grant:checkin#[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 ), runs AS (
  SELECT d,d-(row_number() OVER(ORDER BY d))::integer run FROM days WHERE d<=today
 ), streak_runs AS (
  SELECT min(d) start_date,count(*)::integer n FROM runs GROUP BY run
 ), stats AS (
  SELECT w.name,jsonb_build_object(
   'creations',(SELECT jsonb_build_object('total',count(*),'by_type',jsonb_build_object(
    'image',count(*) FILTER(WHERE c.kind='image'),'video',count(*) FILTER(WHERE c.kind='video'),
    'audio',count(*) FILTER(WHERE c.kind='audio'),'other',count(*) FILTER(WHERE c.kind='other'))) FROM creations c WHERE c.created_at>=w.since),
   'video_seconds',(SELECT coalesce(floor(sum(CASE WHEN c.measured_ms IS NOT NULL THEN c.measured_ms/1000.0
    WHEN c.seconds~'^[0-9]+([.][0-9]+)?$' THEN floor(c.seconds::numeric) ELSE 0 END)),0)::bigint
    FROM creations c WHERE c.kind='video' AND c.created_at>=w.since),
   'credits_used',(SELECT greatest(0,-coalesce(sum(e.delta),0)) FROM spending e WHERE e.created_at>=w.since AND e.created_at<=now()),
   'posts',(SELECT count(*) FROM posts p WHERE p.published_at>=w.since),
   'views',(SELECT CASE WHEN count(*)>0 THEN jsonb_build_object('total',sum((v.metrics->>'views')::numeric),
    'networks',jsonb_agg(DISTINCT v.network ORDER BY v.network)) END FROM views v WHERE v.published_at>=w.since)) data
  FROM (VALUES('week',week_start),('all','-infinity'::timestamptz)) w(name,since)
 ), achievements AS (
  SELECT 1 pos,'first_image' key,min(c.created_at) FILTER(WHERE c.kind='image') reached_at,
   least(1,count(*) FILTER(WHERE c.kind='image'))::integer progress,1 target FROM creations c
  UNION ALL SELECT 2,'first_video',min(c.created_at) FILTER(WHERE c.kind='video'),least(1,count(*) FILTER(WHERE c.kind='video'))::integer,1 FROM creations c
  UNION ALL SELECT 3,'creations_10',min(c.created_at) FILTER(WHERE c.ordinal=10),least(10,count(*))::integer,10 FROM ranked c
  UNION ALL SELECT 4,'creations_50',min(c.created_at) FILTER(WHERE c.ordinal=50),least(50,count(*))::integer,50 FROM ranked c
  UNION ALL SELECT 5,'first_post',min(p.published_at),least(1,count(*))::integer,1 FROM posts p
  UNION ALL SELECT 6,'first_cinema_upload',min(c.created_at),least(1,count(*))::integer,1 FROM public.cinema_uploads c
   WHERE c.creator_id=u.id AND c.state='ready' AND c.created_at<=now()
  UNION ALL SELECT 7,'streak_7',(min(s.start_date+6) FILTER(WHERE s.n>=7))::timestamp AT TIME ZONE 'UTC',
   least(7,coalesce(max(s.n),0)),7 FROM streak_runs s
 )
 SELECT jsonb_build_object('ok',true,'week_start',week_start,'week',(SELECT data FROM stats WHERE name='week'),
  'all',(SELECT data FROM stats WHERE name='all'),'streak',jsonb_build_object(
   'current',coalesce((SELECT CASE WHEN s.last_checkin_date>=today-1 THEN s.streak ELSE 0 END FROM public.checkin_streaks s WHERE s.user_id=u.id),0),
   'best',(SELECT coalesce(max(n),0) FROM streak_runs),
   'last7',(SELECT jsonb_agg(EXISTS(SELECT 1 FROM days d WHERE d.d=today-6+n) ORDER BY n) FROM generate_series(0,6) n)),
  'milestones',(SELECT jsonb_agg(jsonb_build_object('key',key,'reached_at',reached_at,'progress',progress,'target',target) ORDER BY pos) FROM achievements)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.read_your_wins(TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_your_wins(TEXT) TO service_role;

-- 0650's Library reader, with internal composite stages omitted while they are
-- still running. Shots remain grouped beneath their one Music Video as before.
CREATE OR REPLACE FUNCTION public.list_user_jobs(p_auth_id TEXT, p_limit INTEGER DEFAULT 24,
 p_before_created_at TIMESTAMPTZ DEFAULT NULL, p_before_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_rate JSONB; v_user_id UUID;
 v_limit INTEGER:=LEAST(GREATEST(COALESCE(p_limit,24),1),50); v_rows JSONB;
BEGIN
 SELECT id INTO v_user_id FROM public.users WHERE auth_id=p_auth_id;
 IF v_user_id IS NULL THEN RETURN jsonb_build_object('ok',true,'jobs','[]'::jsonb); END IF;
 v_rate:=public.consume_job_read_request(v_user_id);
 IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_rate; END IF;
 SELECT coalesce(jsonb_agg(j ORDER BY j.created_at DESC,j.id DESC),'[]'::jsonb) INTO v_rows FROM (
  SELECT jsonb_build_object(
   'output_type',CASE WHEN b.provider='concat-render' THEN 'editor-render' ELSE NULL END,
   'render_id',(SELECT e.id FROM public.editor_library_renders e WHERE e.source_job_id=b.id
    AND private.editor_render_available(e.asset_id,e.source_job_id,e.r2_key)),
   'music_video',private.music_video_job_group(b.id),'job_id',b.id,'state',b.state,'credits',b.credits,
   'model_id',b.model_id,'error_code',b.error_code,'created_at',b.created_at,
   'label',left(coalesce(b.inputs->>'prompt',b.inputs->>'topic',''),60),
   'asset_expires_at',(SELECT min(a.expires_at) FROM public.assets a WHERE a.job_id=b.id),
   'has_asset',EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=b.id AND a.held_at IS NULL),
   'shape_ambiguous',(SELECT count(*)>1 FROM public.assets a WHERE a.job_id=b.id),
   'video_width',(SELECT max(a.video_width) FROM public.assets a WHERE a.job_id=b.id AND b.state='STORED'
    AND a.mime_type='video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL
    AND (a.expires_at IS NULL OR a.expires_at>now()) AND (SELECT count(*) FROM public.assets x WHERE x.job_id=b.id)=1),
   'video_height',(SELECT max(a.video_height) FROM public.assets a WHERE a.job_id=b.id AND b.state='STORED'
    AND a.mime_type='video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL
    AND (a.expires_at IS NULL OR a.expires_at>now()) AND (SELECT count(*) FROM public.assets x WHERE x.job_id=b.id)=1),
   'held',EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=b.id AND a.held_at IS NOT NULL)) j,
   b.created_at,b.id FROM public.jobs b WHERE b.user_id=v_user_id AND b.deleted_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r
    WHERE r.join_job_id=b.id AND r.lip_sync_job_id IS NOT NULL)
   AND b.inputs->>'kind' IS DISTINCT FROM 'chat' AND b.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit'
   AND b.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
   AND (p_before_created_at IS NULL OR (b.created_at,b.id)<(p_before_created_at,
    coalesce(p_before_id,'00000000-0000-0000-0000-000000000000'::uuid)))
   ORDER BY b.created_at DESC,b.id DESC LIMIT v_limit
 ) j;
 RETURN jsonb_build_object('ok',true,'jobs',v_rows);
END $$;
REVOKE ALL ON FUNCTION public.list_user_jobs(TEXT,INTEGER,TIMESTAMPTZ,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_user_jobs(TEXT,INTEGER,TIMESTAMPTZ,UUID) TO service_role;

-- One notification belongs to the customer-facing final job. The stored
-- assembly is never allowed into the outbox.
CREATE OR REPLACE FUNCTION public.push_enqueue_job_events(p_limit INTEGER DEFAULT 200)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_n INTEGER;
BEGIN
 WITH people AS (
  SELECT DISTINCT t.user_id FROM public.push_tokens t WHERE t.disabled_at IS NULL AND t.notify_jobs
 ), due AS (
  SELECT j.user_id,j.id job_id,CASE WHEN j.state='STORED' THEN 'job_done' ELSE 'job_failed' END kind
  FROM people p JOIN public.jobs j ON j.user_id=p.user_id
  WHERE j.created_at>now()-interval '6 hours'
   AND CASE WHEN EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.lip_sync_job_id=j.id)
     THEN coalesce((SELECT a.editor_render_started_at FROM public.music_video_requests r
      JOIN public.jobs a ON a.id=r.join_job_id WHERE r.lip_sync_job_id=j.id),j.created_at)
    WHEN private.music_video_join_job(j.id) THEN coalesce(j.editor_render_started_at,j.created_at)
    ELSE j.created_at END>now()-interval '2 hours'
   AND j.updated_at>now()-interval '15 minutes' AND j.state IN ('STORED','FAILED','REFUNDED')
   AND j.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r
    WHERE r.join_job_id=j.id AND r.lip_sync_job_id IS NOT NULL)
   AND j.error_code IS DISTINCT FROM 'user_cancelled' AND coalesce(j.provider,'')<>'openrouter-chat'
   AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis' AND coalesce(j.provider,'')<>'local'
   AND NOT EXISTS(SELECT 1 FROM public.music_video_shots s WHERE s.job_id=j.id)
  ORDER BY j.updated_at LIMIT greatest(1,least(coalesce(p_limit,200),1000))
 ), ins AS (
  INSERT INTO public.push_outbox(user_id,job_id,kind) SELECT user_id,job_id,kind FROM due
  ON CONFLICT(job_id,kind) DO NOTHING RETURNING 1
 ) SELECT count(*) INTO v_n FROM ins;
 RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.push_enqueue_job_events(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.push_enqueue_job_events(INTEGER) TO service_role;

-- 0644's claimant, but the final job (not the hidden assembly) is identified as
-- the Music Video for failure copy and deep-link routing.
CREATE OR REPLACE FUNCTION public.push_claim_batch(p_limit INTEGER DEFAULT 50,p_lease_seconds INTEGER DEFAULT 120)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_ids UUID[]; v_out JSONB;
BEGIN
 WITH picked AS (
  SELECT o.id FROM public.push_outbox o WHERE o.state='pending' AND o.next_attempt_at<=now()
   AND (o.claimed_until IS NULL OR o.claimed_until<now()) ORDER BY o.created_at
   LIMIT greatest(1,least(coalesce(p_limit,50),200)) FOR UPDATE SKIP LOCKED
 ), claimed AS (
  UPDATE public.push_outbox o SET attempts=o.attempts+1,
   claimed_until=now()+make_interval(secs=>greatest(30,least(coalesce(p_lease_seconds,120),600)))
  FROM picked WHERE o.id=picked.id RETURNING o.id
 ) SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO v_ids FROM claimed;
 UPDATE public.push_outbox o SET state='dead',claimed_until=NULL,last_error='no_active_token'
 WHERE o.id=ANY(v_ids) AND NOT EXISTS(SELECT 1 FROM public.push_tokens t
  WHERE t.user_id=o.user_id AND t.disabled_at IS NULL AND t.notify_jobs);
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',o.id,'kind',o.kind,'job_id',o.job_id,'job_state',j.state::text,'modality',m.modality,
  'attempts',o.attempts,'music_path',o.music_path,
  'music_video',private.music_video_job_group(o.job_id) IS NOT NULL,
  'tokens',(SELECT jsonb_agg(jsonb_build_object('id',t.id,'token',t.token)) FROM public.push_tokens t
   WHERE t.user_id=o.user_id AND t.disabled_at IS NULL AND t.notify_jobs)) ORDER BY o.created_at),'[]'::jsonb)
 INTO v_out FROM public.push_outbox o LEFT JOIN public.jobs j ON j.id=o.job_id
 LEFT JOIN public.model_catalog m ON m.id=j.model_id WHERE o.id=ANY(v_ids) AND o.state='pending';
 RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.push_claim_batch(INTEGER,INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.push_claim_batch(INTEGER,INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_cancel(p_auth_id TEXT,p_request_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE req public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; d public.music_video_dispatch%ROWTYPE;
 finish public.music_video_lip_sync_dispatch%ROWTYPE; result JSONB; refunded INTEGER:=0; running INTEGER:=0;
BEGIN
 SELECT r.* INTO req FROM public.music_video_requests r JOIN public.users u ON u.id=r.user_id
 WHERE r.id=p_request_id AND u.auth_id=p_auth_id AND u.deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(req.user_id::text));
 PERFORM locked.id FROM public.jobs locked WHERE locked.id IN (req.join_job_id,req.lip_sync_job_id)
 OR locked.id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=req.id) ORDER BY locked.id FOR UPDATE;
 SELECT * INTO req FROM public.music_video_requests WHERE id=p_request_id FOR UPDATE;
 SELECT * INTO finish FROM public.music_video_lip_sync_dispatch WHERE job_id=req.lip_sync_job_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.jobs WHERE id IN (req.join_job_id,req.lip_sync_job_id) AND state='SUBMITTED')
 OR finish.state IN ('STARTED','ACCEPTED','UNKNOWN') THEN RETURN jsonb_build_object('ok',false,'code','NOT_CANCELLABLE'); END IF;
 IF req.status NOT IN ('debited','joining','cancelled') THEN RETURN jsonb_build_object('ok',false,'code','NOT_CANCELLABLE'); END IF;
 FOR j IN SELECT * FROM public.jobs WHERE id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=req.id) ORDER BY id LOOP
  SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=j.id FOR UPDATE;
  IF d.state='READY' THEN PERFORM private.refund_music_video_dispatch(j.id,'user_cancelled','refund:user_cancelled'); refunded:=refunded+1;
  ELSIF d.state IN ('STARTED','UNKNOWN','ACCEPTED') THEN running:=running+1; END IF;
 END LOOP;
 FOR j IN SELECT * FROM public.jobs WHERE id IN (req.join_job_id,req.lip_sync_job_id) ORDER BY id LOOP
  IF j.state='DEBITED' AND j.provider_job_id IS NULL THEN
   UPDATE public.jobs SET error_code='user_cancelled',updated_at=statement_timestamp() WHERE id=j.id;
   result:=public.ledger_refund(j.id,j.user_id,j.credits,'refund:user_cancelled');
   IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video finishing refund refused'; END IF;
   refunded:=refunded+1;
  END IF;
 END LOOP;
 UPDATE public.music_video_lip_sync_dispatch SET state='REJECTED',failure_code='user_cancelled',updated_at=now()
 WHERE job_id=req.lip_sync_job_id AND state='WAITING';
 UPDATE public.music_video_requests SET status='cancelled',updated_at=statement_timestamp() WHERE id=req.id;
 RETURN jsonb_build_object('ok',true,'idempotent',req.status='cancelled','refunded',refunded,'still_running',running);
END $$;
REVOKE ALL ON FUNCTION public.music_video_cancel(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_cancel(TEXT,UUID) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
