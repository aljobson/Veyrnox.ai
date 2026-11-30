BEGIN;
CREATE TABLE IF NOT EXISTS public.music_video_quotes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES public.users(id),
 song_version_id UUID NOT NULL REFERENCES public.music_song_versions(id), song_duration_ms BIGINT NOT NULL,
 start_ms BIGINT NOT NULL CHECK(start_ms>=0), length_seconds INTEGER NOT NULL CHECK(length_seconds BETWEEN 5 AND 30),
 aspect TEXT NOT NULL CHECK(aspect IN ('9:16','16:9')), look TEXT NOT NULL,
 shot_prompts JSONB NOT NULL CHECK(jsonb_typeof(shot_prompts)='array' AND jsonb_array_length(shot_prompts)=(length_seconds+7)/8),
 shot_model_id TEXT NOT NULL REFERENCES public.model_catalog(id), shot_credits INTEGER NOT NULL CHECK(shot_credits>0),
 join_credits INTEGER NOT NULL CHECK(join_credits>0), total_credits INTEGER NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '5 minutes',
 CHECK(start_ms::numeric+length_seconds*1000<=song_duration_ms),
 CHECK(total_credits=shot_credits*((length_seconds+7)/8)+join_credits), CHECK(expires_at>created_at),
 CHECK(NOT jsonb_path_exists(shot_prompts,'$[*] ? (@.type() != "string")'))
);
CREATE INDEX IF NOT EXISTS music_video_quotes_user_created_idx ON public.music_video_quotes(user_id,created_at);
CREATE INDEX IF NOT EXISTS music_video_quotes_version_idx ON public.music_video_quotes(song_version_id);
CREATE INDEX IF NOT EXISTS music_video_quotes_model_idx ON public.music_video_quotes(shot_model_id);
CREATE TABLE IF NOT EXISTS public.music_video_requests (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES public.users(id),
 quote_id UUID NOT NULL UNIQUE REFERENCES public.music_video_quotes(id),
 idempotency_key TEXT NOT NULL CHECK(idempotency_key~'^[A-Za-z0-9._-]{8,128}$'),
 status TEXT NOT NULL DEFAULT 'debited' CHECK(status IN ('debited','joining','stored','failed','cancelled')),
 join_job_id UUID UNIQUE REFERENCES public.jobs(id), join_started_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(user_id,idempotency_key)
);
CREATE TABLE IF NOT EXISTS public.music_video_shots (
 request_id UUID NOT NULL REFERENCES public.music_video_requests(id), ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 4),
 job_id UUID NOT NULL UNIQUE REFERENCES public.jobs(id), PRIMARY KEY(request_id,ordinal)
);
CREATE TABLE IF NOT EXISTS public.music_video_dispatch (
 job_id UUID PRIMARY KEY REFERENCES public.jobs(id), endpoint TEXT NOT NULL CHECK(endpoint='crun:google/veo3-1-lite-t2v'),
 payload JSONB NOT NULL, state TEXT NOT NULL DEFAULT 'READY' CHECK(state IN ('READY','STARTED','ACCEPTED','REJECTED','UNKNOWN','CLOSED')),
 attempt_token UUID, started_at TIMESTAMPTZ, failure_code TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DO $$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY['music_video_quotes','music_video_requests','music_video_shots','music_video_dispatch'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.%I TO service_role',t);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION private.music_video_song(p_user_id UUID,p_version_id UUID)
RETURNS TABLE(job_id UUID,asset_id UUID,r2_key TEXT,mime_type TEXT,size_bytes BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT v.job_id,a.id,a.r2_key,a.mime_type,a.size_bytes FROM public.music_song_versions v
 JOIN public.music_songs s ON s.id=v.song_id AND s.user_id=p_user_id AND s.status='active'
 JOIN public.music_generation_candidates c ON c.job_id=v.job_id AND c.song_version_id=v.id
 JOIN public.music_generation_requests r ON r.id=c.generation_request_id
 JOIN public.music_generation_quotes q ON q.id=r.quote_id
 JOIN public.music_prompt_specs p ON p.id=q.prompt_spec_id
 JOIN public.jobs j ON j.id=v.job_id AND j.user_id=p_user_id
 JOIN public.assets a ON a.id=v.audio_asset_id AND a.job_id=v.job_id
 WHERE v.id=p_version_id AND v.user_id=p_user_id AND v.operation='generation' AND v.parent_version_id IS NULL
 AND p.mode IN ('simple','custom') AND p.model_id IN ('ace-step','ace-step-1.5')
 AND p.source_song_id IS NULL AND p.source_version_id IS NULL AND p.second_source_song_id IS NULL AND p.second_source_version_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.music_version_sources x WHERE x.output_version_id=v.id)
 AND NOT EXISTS(SELECT 1 FROM public.music_remix_sources x WHERE x.generation_request_id=r.id)
 AND j.state='STORED' AND j.deleted_at IS NULL AND j.model_id IN ('ace-step','ace-step-1.5') AND a.held_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.released_at IS NULL AND (h.r2_key=a.r2_key OR h.job_id=j.id));
$$;
REVOKE ALL ON FUNCTION private.music_video_song(UUID,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.music_video_song(UUID,UUID) TO service_role;
CREATE OR REPLACE FUNCTION public.music_video_song_source(p_auth_id TEXT,p_version_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('ok',true,'r2_key',s.r2_key,'mime_type',s.mime_type,
  'size_bytes',s.size_bytes,'lyrics',private.music_version_lyrics(p_version_id))
 FROM public.users u CROSS JOIN LATERAL private.music_video_song(u.id,p_version_id) s
 WHERE u.auth_id=p_auth_id AND u.deleted_at IS NULL),jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'));
$$;
REVOKE ALL ON FUNCTION public.music_video_song_source(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_song_source(TEXT,UUID) TO service_role;

CREATE OR REPLACE FUNCTION private.music_video_prices(p_seconds INTEGER)
RETURNS TABLE(shot INTEGER,joining INTEGER) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE m public.model_catalog%ROWTYPE; billing NUMERIC;
BEGIN
 SELECT s.credits_5s INTO shot FROM public.model_catalog s WHERE s.id='veo-3.1-lite-kie' AND s.active AND s.provider='crun'
 AND s.provider_endpoint='crun:google/veo3-1-lite-t2v' AND s.credits_5s>0;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO m FROM public.model_catalog WHERE id='editor-server-render' AND provider='concat-render';
 IF NOT FOUND OR NOT m.active OR jsonb_typeof(m.editor_render_rates->'720p'->'billing_seconds') IS DISTINCT FROM 'number' THEN RETURN; END IF;
 billing:=(m.editor_render_rates->'720p'->>'billing_seconds')::numeric;
 IF billing<=0 OR m.cost_unit IS DISTINCT FROM 'per_second' OR m.credits_5s<=0
 OR ceil(m.credits_5s*p_seconds/billing)>2147483647 THEN RETURN; END IF;
 joining:=private.editor_render_credits(m.credits_5s,p_seconds,billing);
 RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION private.music_video_prices(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.music_video_prices(INTEGER) TO service_role;
CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_look TEXT,p_shot_prompts JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u UUID; q public.music_video_quotes%ROWTYPE; shot INTEGER; joining INTEGER; n INTEGER;
 v_balance INTEGER; recent INTEGER; retry INTEGER; lines JSONB;
BEGIN
 SELECT id INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF u IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_song_duration_ms IS NULL OR p_start_ms IS NULL OR p_start_ms<0 OR p_length_seconds IS NULL
 OR p_length_seconds NOT BETWEEN 5 AND 30 OR p_start_ms::numeric+p_length_seconds*1000>p_song_duration_ms
 OR p_aspect IS NULL OR p_aspect NOT IN ('9:16','16:9') OR p_look IS NULL OR char_length(p_look) NOT BETWEEN 1 AND 200
 OR replace(p_look,E'\n','')~'[[:cntrl:]]' OR jsonb_typeof(p_shot_prompts) IS DISTINCT FROM 'array' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 n:=(p_length_seconds+7)/8;
 IF jsonb_array_length(p_shot_prompts)<>n OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_shot_prompts) x
  WHERE jsonb_typeof(x)<>'string' OR char_length(x#>>'{}') NOT BETWEEN 1 AND 800 OR replace(x#>>'{}',E'\n','')~'[[:cntrl:]]') THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u,p_version_id)) THEN
  RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 SELECT p.shot,p.joining INTO shot,joining FROM private.music_video_prices(p_length_seconds) p;
 IF shot IS NULL OR joining IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_ENABLED'); END IF;
 PERFORM pg_advisory_xact_lock(627,hashtext(u::text));
 DELETE FROM public.music_video_quotes expired WHERE expired.user_id=u AND expired.expires_at<=now() AND expired.created_at<=now()-interval '10 minutes'
 AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.quote_id=expired.id);
 SELECT count(*),greatest(1,ceil(extract(epoch FROM min(created_at)+interval '10 minutes'-now())))::integer INTO recent,retry
 FROM public.music_video_quotes WHERE user_id=u AND created_at>now()-interval '10 minutes';
 IF recent>=20 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',retry); END IF;
 INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
  shot_model_id,shot_credits,join_credits,total_credits)
 VALUES(u,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_look,p_shot_prompts,'veo-3.1-lite-kie',shot,joining,shot*n+joining)
 RETURNING * INTO q;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=u;
 SELECT jsonb_agg(jsonb_build_object('kind','shot','ordinal',i,'credits',shot) ORDER BY i) INTO lines FROM generate_series(1,n) i;
 RETURN jsonb_build_object('ok',true,'quote_id',q.id,'shots',n,'shot_credits',shot,'join_credits',joining,'total_credits',q.total_credits,
  'lines',lines||jsonb_build_array(jsonb_build_object('kind','join','credits',joining)),
  'balance',v_balance,'affordable',v_balance>=q.total_credits,'expires_at',q.expires_at);
END $$;
REVOKE ALL ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB) TO service_role;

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
 IF p_idempotency_key IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,128}$' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO amount FROM public.credit_balances WHERE user_id=u.id;
 SELECT * INTO r FROM public.music_video_requests WHERE user_id=u.id AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF r.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT jsonb_agg(job_id ORDER BY ordinal) INTO jobs FROM public.music_video_shots WHERE request_id=r.id;
  RETURN jsonb_build_object('ok',true,'idempotent',true,'request_id',r.id,'shot_job_ids',jobs,'join_job_id',r.join_job_id,
   'total_credits',(SELECT total_credits FROM public.music_video_quotes WHERE id=r.quote_id),'balance_after',amount);
 END IF;
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests WHERE quote_id=q.id) THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF u.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u.id,q.song_version_id)) THEN RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 SELECT p.shot,p.joining INTO shot,joining FROM private.music_video_prices(q.length_seconds) p;
 IF shot IS DISTINCT FROM q.shot_credits OR joining IS DISTINCT FROM q.join_credits THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 IF (SELECT count(*) FROM public.music_video_requests WHERE user_id=u.id AND status IN ('debited','joining'))>=2 THEN
  RETURN jsonb_build_object('ok',false,'code','TOO_MANY_OPEN'); END IF;
 IF NOT private.editor_render_capacity(u.id,p_auth_id::uuid,26214400) THEN RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 IF coalesce(amount,0)<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 BEGIN
  INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key) VALUES(u.id,q.id,p_idempotency_key) RETURNING * INTO r;
  key:='mv-'||replace(r.id::text,'-','');
  FOR n IN 1..jsonb_array_length(q.shot_prompts) LOOP
   debit:=public.ledger_debit(u.id,key||'-s'||n,shot,'debit:generation',q.shot_model_id,
    jsonb_build_object('prompt',q.shot_prompts->>(n-1),'aspect_ratio',q.aspect),10,60);
   IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN
    refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
    RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
   jid:=(debit->>'job_id')::uuid; jobs:=jobs||jsonb_build_array(jid);
   INSERT INTO public.music_video_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
   INSERT INTO public.music_video_dispatch(job_id,endpoint,payload) VALUES(jid,'crun:google/veo3-1-lite-t2v',
    jsonb_build_object('model','google/veo3-1-lite-t2v','input',jsonb_build_object('prompt',q.shot_prompts->>(n-1),'duration',8,'resolution','720p','aspect_ratio',q.aspect)));
  END LOOP;
  debit:=public.ledger_debit(u.id,key||'-join',joining,'debit:editor_render','editor-server-render',jsonb_build_object('kind','music-video-join','request_id',r.id),10,60);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN
   refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
   RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  UPDATE public.music_video_requests SET join_job_id=(debit->>'job_id')::uuid WHERE id=r.id;
 EXCEPTION WHEN OTHERS THEN
  IF refusal IS NOT NULL THEN RETURN refusal; END IF;
  IF starts_with(SQLERRM,'PROVIDER_SPEND_LIMIT:') THEN
   parts:=string_to_array(SQLERRM,':');
   RETURN jsonb_build_object('ok',false,'code','PROVIDER_SPEND_LIMIT','scope',parts[2],'retry_after_seconds',parts[3]::integer);
  END IF;
  RAISE;
 END;
 RETURN jsonb_build_object('ok',true,'idempotent',false,'request_id',r.id,'total_credits',q.total_credits,
  'balance_after',debit->'balance_after','shot_job_ids',jobs,'join_job_id',debit->'job_id');
END $$;
REVOKE ALL ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT) TO service_role;

CREATE OR REPLACE FUNCTION private.music_video_job_settled()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; request UUID;
BEGIN
 IF NEW.state NOT IN ('STORED','REFUNDED') THEN RETURN NEW; END IF;
 SELECT request_id INTO request FROM public.music_video_shots WHERE job_id=NEW.id;
 IF NOT FOUND THEN SELECT id INTO request FROM public.music_video_requests WHERE join_job_id=NEW.id; END IF;
 IF request IS NULL THEN RETURN NEW; END IF;
 SELECT * INTO r FROM public.music_video_requests WHERE id=request FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 UPDATE public.music_video_dispatch SET state='CLOSED',updated_at=now() WHERE job_id=NEW.id AND state<>'REJECTED';
 -- A separate statement sees sibling completions committed while the parent lock was awaited.
 IF r.status IN ('debited','joining') AND r.join_job_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.jobs j
  WHERE (j.id=r.join_job_id OR j.id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=r.id))
  AND j.state NOT IN ('STORED','REFUNDED')) THEN
  UPDATE public.music_video_requests SET status=CASE WHEN (SELECT state FROM public.jobs WHERE id=r.join_job_id)='STORED' THEN 'stored' ELSE 'failed' END,
   updated_at=now() WHERE id=r.id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_job_settled() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS jobs_music_video_settled ON public.jobs;
CREATE TRIGGER jobs_music_video_settled AFTER UPDATE OF state ON public.jobs FOR EACH ROW EXECUTE FUNCTION private.music_video_job_settled();

CREATE OR REPLACE FUNCTION private.music_video_quote_immutable()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i INTEGER;
BEGIN
 IF (to_jsonb(NEW)-'shot_prompts'-'look') IS DISTINCT FROM (to_jsonb(OLD)-'shot_prompts'-'look')
 OR jsonb_typeof(NEW.shot_prompts) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.shot_prompts)<>jsonb_array_length(OLD.shot_prompts)
 OR (NEW.look IS DISTINCT FROM OLD.look AND NEW.look<>'') THEN RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 FOR i IN 0..jsonb_array_length(OLD.shot_prompts)-1 LOOP
  IF NEW.shot_prompts->i IS DISTINCT FROM OLD.shot_prompts->i AND (NEW.shot_prompts->i<>'""'::jsonb
   OR NOT EXISTS(SELECT 1 FROM public.music_video_requests r JOIN public.music_video_shots s ON s.request_id=r.id
    JOIN public.jobs j ON j.id=s.job_id WHERE r.quote_id=OLD.id AND s.ordinal=i+1 AND j.deleted_at IS NOT NULL)) THEN
   RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 END LOOP;
 IF NEW.look IS DISTINCT FROM OLD.look AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r
  JOIN public.music_video_shots s ON s.request_id=r.id JOIN public.jobs j ON j.id=s.job_id WHERE r.quote_id=OLD.id AND j.deleted_at IS NOT NULL) THEN
  RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_quote_immutable() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS music_video_quote_immutable ON public.music_video_quotes;
CREATE TRIGGER music_video_quote_immutable BEFORE UPDATE ON public.music_video_quotes FOR EACH ROW EXECUTE FUNCTION private.music_video_quote_immutable();

CREATE OR REPLACE FUNCTION private.music_video_forget_erased_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
  DELETE FROM public.music_video_dispatch WHERE job_id IN (SELECT j.id FROM public.jobs j WHERE j.user_id=NEW.id);
  DELETE FROM public.music_video_shots WHERE request_id IN (SELECT id FROM public.music_video_requests WHERE user_id=NEW.id);
  DELETE FROM public.music_video_requests WHERE user_id=NEW.id;
  DELETE FROM public.music_video_quotes WHERE user_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_forget_erased_user() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS users_music_video_forget_erased ON public.users;
CREATE TRIGGER users_music_video_forget_erased AFTER UPDATE OF deleted_at ON public.users FOR EACH ROW EXECUTE FUNCTION private.music_video_forget_erased_user();

CREATE OR REPLACE FUNCTION private.editor_render_capacity(p_user UUID,p_actor UUID,p_bytes BIGINT,p_exclude UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT count(*) FROM public.editor_library_renders WHERE owner_id=p_actor)
       +(SELECT count(*) FROM public.jobs WHERE user_id=p_user AND model_id='editor-server-render' AND state IN ('DEBITED','SUBMITTED') AND id IS DISTINCT FROM p_exclude)<100
 AND (SELECT coalesce(sum(size_bytes),0) FROM public.editor_library_renders WHERE owner_id=p_actor)
       +(SELECT coalesce(sum(CASE WHEN inputs->>'resolution'='2160p' THEN 52428800 ELSE 26214400 END),0)
         FROM public.jobs WHERE user_id=p_user AND model_id='editor-server-render' AND state IN ('DEBITED','SUBMITTED') AND id IS DISTINCT FROM p_exclude)
       +p_bytes<=209715200;
$$;
REVOKE ALL ON FUNCTION private.editor_render_capacity(UUID,UUID,BIGINT,UUID) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.delete_user_job(p_auth_id TEXT,p_job_id UUID)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user public.users%ROWTYPE; v_job public.jobs%ROWTYPE; v_rate JSONB;
BEGIN
 SELECT * INTO v_user FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 v_rate:=public.consume_job_read_request(v_user.id);
 IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_rate; END IF;
 SELECT * INTO v_job FROM public.jobs WHERE id=p_job_id AND user_id=v_user.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_job.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
 IF v_job.inputs->>'kind' IN ('chat','editor_ai_edit','speech_analysis') THEN
  RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_user.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.status IN ('debited','joining')
  AND (r.join_job_id=v_job.id OR EXISTS(SELECT 1 FROM public.music_video_shots s WHERE s.request_id=r.id AND s.job_id=v_job.id))) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_MUSIC_VIDEO'); END IF;
 IF v_job.state NOT IN ('STORED','FAILED','REFUNDED')
    OR EXISTS(SELECT 1 FROM public.fal_dispatch d WHERE d.job_id=v_job.id
      AND d.state NOT IN ('CLOSED','ACCEPTED','REJECTED'))
    OR EXISTS(SELECT 1 FROM public.crun_dispatch d WHERE d.job_id=v_job.id
      AND d.state NOT IN ('CLOSED','REJECTED')) THEN
  RETURN jsonb_build_object('ok',false,'code','IN_PROGRESS');
 END IF;
 IF EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.job_id=v_job.id AND h.released_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=v_job.id AND a.held_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.content_reports r WHERE r.subject_kind='job' AND r.subject_id=v_job.id AND r.status='open') THEN
  RETURN jsonb_build_object('ok',false,'code','ON_HOLD');
 END IF;
 IF EXISTS(SELECT 1 FROM public.social_post_media m JOIN public.social_posts p ON p.id=m.post_id
    WHERE m.source_job_id=v_job.id AND p.status IN ('draft','scheduled','published')) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_POST'); END IF;
 IF EXISTS(SELECT 1 FROM public.cinema_uploads u WHERE u.source_job_id=v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_CINEMA'); END IF;
 IF EXISTS(SELECT 1 FROM public.film_library_masters m WHERE m.source_job_id=v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_LIBRARY'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_song_versions v WHERE v.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_generation_candidates c WHERE c.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_stem_requests r WHERE r.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_target_stem_requests r WHERE r.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.music_track_add_requests r WHERE r.track_job_id=v_job.id OR r.upload_job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.assets a JOIN public.music_song_versions v ON v.audio_asset_id=a.id WHERE a.job_id=v_job.id)
    OR EXISTS(SELECT 1 FROM public.assets a JOIN public.music_target_stem_assets t
      ON a.id IN (t.target_asset_id,t.residual_asset_id) WHERE a.job_id=v_job.id) THEN
  RETURN jsonb_build_object('ok',false,'code','USED_BY_MUSIC');
 END IF;
 PERFORM 1 FROM public.assets WHERE job_id=v_job.id ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.job_id=v_job.id AND h.released_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=v_job.id AND a.held_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.content_reports r WHERE r.subject_kind='job' AND r.subject_id=v_job.id AND r.status='open') THEN
  RETURN jsonb_build_object('ok',false,'code','ON_HOLD');
 END IF;
 WITH gone AS (DELETE FROM public.assets WHERE job_id=v_job.id AND held_at IS NULL RETURNING r2_key)
 INSERT INTO public.asset_reap_queue(r2_key) SELECT r2_key FROM gone ON CONFLICT(r2_key) DO NOTHING;
 INSERT INTO public.asset_reap_queue(r2_key)
  SELECT output_r2_key FROM public.job_steps WHERE job_id=v_job.id AND output_r2_key IS NOT NULL
  ON CONFLICT(r2_key) DO NOTHING;
 UPDATE public.job_steps SET output_r2_key=NULL,output_text=NULL WHERE job_id=v_job.id;
 UPDATE public.fal_dispatch SET payload='{}'::jsonb WHERE job_id=v_job.id;
 UPDATE public.crun_dispatch SET payload='{}'::jsonb WHERE job_id=v_job.id;
 UPDATE public.jobs SET inputs='{}'::jsonb,deleted_at=now(),updated_at=now() WHERE id=v_job.id;
 UPDATE public.music_video_dispatch SET payload='{}'::jsonb WHERE job_id=v_job.id;
 UPDATE public.music_video_quotes q SET look='',shot_prompts=jsonb_set(q.shot_prompts,ARRAY[(s.ordinal-1)::text],'""'::jsonb)
 FROM public.music_video_requests r JOIN public.music_video_shots s ON s.request_id=r.id WHERE q.id=r.quote_id AND s.job_id=v_job.id;
 RETURN jsonb_build_object('ok',true,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.delete_user_job(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_job(TEXT,UUID) TO service_role;

CREATE OR REPLACE FUNCTION private.account_deletion_blockers(p_user_id UUID,p_auth_id TEXT)
RETURNS TEXT[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_blockers TEXT[]; v_auth UUID; v_ref RECORD; v_music_present BOOLEAN; BEGIN
  v_blockers:=ARRAY[]::TEXT[];
  BEGIN v_auth:=p_auth_id::UUID; EXCEPTION WHEN invalid_text_representation THEN v_auth:=NULL; END;
  IF EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_user_id AND u.frozen_at IS NOT NULL) THEN v_blockers:=array_append(v_blockers,'account_frozen'); END IF;
  IF EXISTS(SELECT 1 FROM public.evidence_holds h JOIN public.jobs j ON j.id=h.job_id WHERE j.user_id=p_user_id AND h.released_at IS NULL)
     OR EXISTS(SELECT 1 FROM public.assets a JOIN public.jobs j ON j.id=a.job_id WHERE j.user_id=p_user_id AND a.held_at IS NOT NULL) THEN v_blockers:=array_append(v_blockers,'account_on_hold'); END IF;
  IF EXISTS(SELECT 1 FROM public.credit_subscriptions s WHERE s.user_id=p_user_id AND s.status IN('active','past_due'))
     OR EXISTS(SELECT 1 FROM public.social_publish_subscriptions s WHERE s.user_id=p_user_id AND s.status IN('active','past_due')) THEN v_blockers:=array_append(v_blockers,'active_subscription'); END IF;
  IF EXISTS(SELECT 1 FROM public.jobs j WHERE j.user_id=p_user_id AND j.state IN('DEBITED','SUBMITTED','FAILOVER')) THEN v_blockers:=array_append(v_blockers,'generation_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.top_ups t WHERE t.user_id=p_user_id AND t.status='pending' AND t.created_at>now()-interval '2 hours') THEN v_blockers:=array_append(v_blockers,'top_up_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.cinema_content c WHERE c.creator_id=p_user_id)
     OR EXISTS(SELECT 1 FROM public.cinema_uploads c WHERE c.creator_id=p_user_id AND c.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'cinema_content_present'); END IF;
  IF v_auth IS NOT NULL AND EXISTS(SELECT 1 FROM public.projects p WHERE p.owner_id=v_auth AND p.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'projects_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.social_brands b JOIN public.social_brand_members m ON m.brand_id=b.id WHERE b.owner_user_id=p_user_id AND m.user_id<>p_user_id) THEN v_blockers:=array_append(v_blockers,'publish_team_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.voice_profiles v WHERE v.user_id=p_user_id AND v.status<>'revoked') THEN v_blockers:=array_append(v_blockers,'voice_profile_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.music_albums a WHERE a.user_id=p_user_id AND a.status<>'deleted') THEN
      v_blockers:=array_append(v_blockers,'music_content_present');
  END IF;
  FOR v_ref IN SELECT c.conrelid,a.attname FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class r ON r.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace
      JOIN LATERAL unnest(c.conkey) k(attnum) ON true JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
      WHERE c.contype='f' AND c.confrelid='public.users'::regclass AND n.nspname='public' AND r.relname LIKE 'music!_%' ESCAPE '!'
      AND r.relname NOT LIKE 'music!_video!_%' ESCAPE '!'
      AND r.relname NOT IN('music_reference_links','music_song_reactions','music_creator_follows','music_social_mutations',
          'music_comments','music_comment_reports','music_comment_mutations','music_play_listens','music_song_reports',
          'music_mixdown_reservations','music_actors','music_user_blocks','music_albums','music_album_items','music_album_reports','music_album_mutations',
          'music_daily_allowance_reservations','music_daily_allowance_claims')
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I=$1)',v_ref.conrelid::REGCLASS,v_ref.attname) INTO v_music_present USING p_user_id;
    IF v_music_present THEN v_blockers:=array_append(v_blockers,'music_content_present'); EXIT; END IF;
  END LOOP;
  RETURN v_blockers;
END $$;
REVOKE ALL ON FUNCTION private.account_deletion_blockers(UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
