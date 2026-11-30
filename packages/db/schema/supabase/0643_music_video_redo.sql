-- ADR-0381: explicit paid redo, with purchased and reused shots kept separate.
BEGIN;
ALTER TABLE public.music_video_quotes
 ADD COLUMN IF NOT EXISTS redo_of_request_id UUID REFERENCES public.music_video_requests(id) DEFERRABLE INITIALLY DEFERRED,
 ADD COLUMN IF NOT EXISTS redo_ordinals INTEGER[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS music_video_quotes_redo_source_idx ON public.music_video_quotes(redo_of_request_id);
-- The historical total check was unnamed. Discover only that check, including on replay.
DO $$ DECLARE c RECORD; BEGIN
 FOR c IN SELECT conname FROM pg_catalog.pg_constraint WHERE conrelid='public.music_video_quotes'::regclass
 AND contype='c' AND pg_get_constraintdef(oid) LIKE '%total_credits%' LOOP
  EXECUTE format('ALTER TABLE public.music_video_quotes DROP CONSTRAINT %I',c.conname);
 END LOOP;
END $$;
ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_total_check CHECK
 (total_credits=shot_credits*CASE WHEN redo_of_request_id IS NULL THEN (length_seconds+7)/8 ELSE cardinality(redo_ordinals) END+join_credits);
CREATE TABLE IF NOT EXISTS public.music_video_reused_shots (
 request_id UUID NOT NULL REFERENCES public.music_video_requests(id),
 ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 4), job_id UUID NOT NULL REFERENCES public.jobs(id),
 PRIMARY KEY(request_id,ordinal)
);
CREATE INDEX IF NOT EXISTS music_video_reused_shots_job_idx ON public.music_video_reused_shots(job_id);
ALTER TABLE public.music_video_reused_shots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.music_video_reused_shots FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.music_video_reused_shots FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.music_video_reused_shots TO service_role;

CREATE OR REPLACE FUNCTION private.music_video_request_shots(p_request_id UUID)
RETURNS TABLE(ordinal INTEGER,job_id UUID,reused BOOLEAN) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s.ordinal,s.job_id,false FROM public.music_video_shots s WHERE s.request_id=p_request_id
 UNION ALL SELECT s.ordinal,s.job_id,true FROM public.music_video_reused_shots s WHERE s.request_id=p_request_id;
$$;
CREATE OR REPLACE FUNCTION private.music_video_shot_usable(p_user UUID,p_job UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=p_job AND j.user_id=p_user AND j.state='STORED' AND j.deleted_at IS NULL
 AND (SELECT count(*) FROM public.assets WHERE job_id=j.id)=1
 AND EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=j.id AND a.held_at IS NULL AND (a.expires_at IS NULL OR a.expires_at>now()+interval '24 hours')
 AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h WHERE (h.job_id=j.id OR h.r2_key=a.r2_key) AND h.released_at IS NULL)));
$$;
CREATE OR REPLACE FUNCTION private.music_video_redo_source(p_user UUID,p_request UUID)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.music_video_requests WHERE id=p_request AND user_id=p_user;
 IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
 IF r.status NOT IN ('stored','failed','cancelled') THEN RETURN 'NOT_SETTLED'; END IF;
 IF EXISTS(SELECT 1 FROM private.music_video_request_shots(r.id) s JOIN public.jobs j ON j.id=s.job_id
 LEFT JOIN public.music_video_dispatch d ON d.job_id=j.id
 WHERE j.state NOT IN ('STORED','REFUNDED') OR d.state IN ('READY','STARTED','UNKNOWN','ACCEPTED')) THEN RETURN 'SOURCE_STILL_RUNNING'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.music_video_request_shots(UUID),private.music_video_shot_usable(UUID,UUID),private.music_video_redo_source(UUID,UUID) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_look TEXT,p_shot_prompts JSONB,p_source UUID,p_ordinals INTEGER[])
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
 IF jsonb_array_length(p_shot_prompts)<>n OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_shot_prompts) WITH ORDINALITY x(value,ordinal)
  WHERE jsonb_typeof(x.value)<>'string' OR ((p_source IS NULL OR x.ordinal=ANY(p_ordinals))
   AND (char_length(x.value#>>'{}') NOT BETWEEN 1 AND 800 OR replace(x.value#>>'{}',E'\n','')~'[[:cntrl:]]'))) THEN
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
  shot_model_id,shot_credits,join_credits,total_credits,redo_of_request_id,redo_ordinals)
 VALUES(u,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_look,p_shot_prompts,'veo-3.1-lite-kie',shot,joining,shot*CASE WHEN p_source IS NULL THEN n ELSE cardinality(p_ordinals) END+joining,p_source,p_ordinals)
 RETURNING * INTO q;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=u;
 SELECT jsonb_agg(jsonb_build_object('kind','shot','ordinal',i,'credits',shot) ORDER BY i) INTO lines FROM generate_series(1,n) i WHERE p_source IS NULL OR i=ANY(p_ordinals);
 RETURN jsonb_build_object('ok',true,'quote_id',q.id,'shots',n,'shot_credits',shot,'join_credits',joining,'total_credits',q.total_credits,
  'lines',coalesce(lines,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('kind','join','credits',joining)),
  'balance',v_balance,'affordable',v_balance>=q.total_credits,'expires_at',q.expires_at)
  ||CASE WHEN p_source IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reused',
   ARRAY(SELECT i FROM generate_series(1,n) i WHERE NOT i=ANY(p_ordinals))) END;
END $$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB,UUID,INTEGER[]) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_look TEXT,p_shot_prompts JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_look,p_shot_prompts,NULL,'{}');
$$;
REVOKE ALL ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_redo_quote(p_auth_id TEXT,p_request_id UUID,p_ordinals INTEGER[],p_prompts JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid UUID; source public.music_video_quotes%ROWTYPE; code TEXT; n INTEGER; ordinal_to_redo INTEGER;
 required INTEGER[]; prompts JSONB; look_text TEXT;
BEGIN
 SELECT id INTO uid FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(uid::text));
 code:=private.music_video_redo_source(uid,p_request_id);
 IF code IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',code); END IF;
 SELECT q.* INTO source FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE r.id=p_request_id;
 n:=(source.length_seconds+7)/8;
 IF p_ordinals IS NULL OR coalesce(array_ndims(p_ordinals),1)<>1
 OR cardinality(p_ordinals)<>(SELECT count(DISTINCT x) FROM unnest(p_ordinals) x)
 OR EXISTS(SELECT 1 FROM unnest(p_ordinals) x WHERE x IS NULL OR x NOT BETWEEN 1 AND n)
 OR jsonb_typeof(p_prompts) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_prompts) k WHERE k<>'look' AND NOT k=ANY(ARRAY(SELECT x::text FROM unnest(p_ordinals) x))) THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT array_agg(i ORDER BY i) INTO required FROM generate_series(1,n) i
 WHERE NOT i=ANY(p_ordinals) AND NOT EXISTS(SELECT 1 FROM private.music_video_request_shots(p_request_id) s
 WHERE s.ordinal=i AND private.music_video_shot_usable(uid,s.job_id));
 IF required IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','REDO_REQUIRED','ordinals',required); END IF;
 prompts:=source.shot_prompts; look_text:=source.look;
 IF p_prompts ? 'look' THEN
  IF jsonb_typeof(p_prompts->'look')<>'string' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  look_text:=p_prompts->>'look';
 END IF;
 IF look_text='' THEN RETURN jsonb_build_object('ok',false,'code','LOOK_REQUIRED'); END IF;
 FOREACH ordinal_to_redo IN ARRAY p_ordinals LOOP
  IF p_prompts ? ordinal_to_redo::text THEN prompts:=jsonb_set(prompts,ARRAY[(ordinal_to_redo-1)::text],p_prompts->ordinal_to_redo::text); END IF;
  IF prompts->>(ordinal_to_redo-1) IS NULL OR prompts->>(ordinal_to_redo-1)='' THEN RETURN jsonb_build_object('ok',false,'code','PROMPT_REQUIRED','ordinal',ordinal_to_redo); END IF;
 END LOOP;
 RETURN private.music_video_make_quote(p_auth_id,source.song_version_id,source.song_duration_ms,source.start_ms,
 source.length_seconds,source.aspect,look_text,prompts,p_request_id,ARRAY(SELECT x FROM unnest(p_ordinals) x ORDER BY x));
END $$;
REVOKE ALL ON FUNCTION public.music_video_redo_quote(TEXT,UUID,INTEGER[],JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_redo_quote(TEXT,UUID,INTEGER[],JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_submit(p_auth_id TEXT,p_quote_id UUID,p_idempotency_key TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; q public.music_video_quotes%ROWTYPE; r public.music_video_requests%ROWTYPE;
 amount INTEGER; shot INTEGER; joining INTEGER; debit JSONB; refusal JSONB; jobs JSONB:='[]'; jid UUID; n INTEGER; key TEXT; parts TEXT[]; source_code TEXT;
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
 IF FOUND THEN IF r.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT jsonb_agg(job_id ORDER BY ordinal) INTO jobs FROM private.music_video_request_shots(r.id);
  RETURN jsonb_build_object('ok',true,'idempotent',true,'request_id',r.id,'shot_job_ids',jobs,'join_job_id',r.join_job_id, 'total_credits',(SELECT total_credits FROM public.music_video_quotes WHERE id=r.quote_id),'balance_after',amount);
 END IF;
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests WHERE quote_id=q.id) THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF u.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 -- Deletion may have scrubbed an unused quote since it was issued. No debit may precede this check.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(q.shot_prompts) WITH ORDINALITY p(prompt,ordinal)
 WHERE (q.redo_of_request_id IS NULL OR p.ordinal=ANY(q.redo_ordinals)) AND (p.prompt IS NULL OR p.prompt='')) THEN
  RETURN jsonb_build_object('ok',false,'code','PROMPT_REQUIRED'); END IF;
 IF q.look='' THEN RETURN jsonb_build_object('ok',false,'code','LOOK_REQUIRED'); END IF;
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
 IF shot IS DISTINCT FROM q.shot_credits OR joining IS DISTINCT FROM q.join_credits THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 IF (SELECT count(*) FROM public.music_video_requests WHERE user_id=u.id AND status IN ('debited','joining'))>=2 THEN RETURN jsonb_build_object('ok',false,'code','TOO_MANY_OPEN'); END IF;
 IF NOT private.editor_render_capacity(u.id,p_auth_id::uuid,52428800) THEN RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 IF coalesce(amount,0)<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 BEGIN
  INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key) VALUES(u.id,q.id,p_idempotency_key) RETURNING * INTO r;
  key:='mv-'||replace(r.id::text,'-','');
  FOR n IN 1..jsonb_array_length(q.shot_prompts) LOOP
   IF q.redo_of_request_id IS NOT NULL AND NOT n=ANY(q.redo_ordinals) THEN
    SELECT s.job_id INTO jid FROM private.music_video_request_shots(q.redo_of_request_id) s WHERE s.ordinal=n;
    INSERT INTO public.music_video_reused_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
    jobs:=jobs||jsonb_build_array(jid); CONTINUE;
   END IF;
   debit:=public.ledger_debit(u.id,key||'-s'||n,shot,'debit:generation',q.shot_model_id, jsonb_build_object('prompt',q.shot_prompts->>(n-1),'aspect_ratio',q.aspect),10,60);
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
REVOKE ALL ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_submit(TEXT,UUID,TEXT) TO service_role;

-- ADR-0381 redo lifecycle: combined reads, lineage deletion fence, prompt erasure.
CREATE OR REPLACE FUNCTION private.music_video_join_sources(p_join_job_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('request_id',r.id,'join_job_id',j.id,'auth_id',u.auth_id,
 'length_seconds',q.length_seconds,'start_ms',q.start_ms,'song_duration_ms',q.song_duration_ms,'aspect',q.aspect,
 'shots',(SELECT jsonb_agg(jsonb_build_object('job_id',s.job_id,'r2_key',a.r2_key,'size_bytes',a.size_bytes) ORDER BY s.ordinal)
 FROM private.music_video_request_shots(r.id) s JOIN public.assets a ON a.job_id=s.job_id),
 'song',jsonb_build_object('job_id',song.job_id,'r2_key',song.r2_key,'size_bytes',song.size_bytes))
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.jobs j ON j.id=r.join_job_id JOIN public.users u ON u.id=r.user_id
 CROSS JOIN LATERAL private.music_video_song(r.user_id,q.song_version_id) song
 WHERE j.id=p_join_job_id AND r.status='debited' AND j.state='DEBITED' AND j.provider IS NULL AND j.provider_job_id IS NULL
 AND j.deleted_at IS NULL AND u.frozen_at IS NULL AND u.deleted_at IS NULL
 AND (SELECT count(*) FROM private.music_video_request_shots(r.id))=jsonb_array_length(q.shot_prompts)
 AND NOT EXISTS(SELECT 1 FROM private.music_video_request_shots(r.id) s JOIN public.jobs shot ON shot.id=s.job_id WHERE (shot.state<>'STORED' OR shot.deleted_at IS NOT NULL OR shot.user_id<>r.user_id
 OR (SELECT count(*) FROM public.assets WHERE job_id=shot.id)<>1
 OR NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=shot.id AND a.held_at IS NULL
 AND (a.expires_at IS NULL OR a.expires_at>now()) AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h
 WHERE (h.job_id=shot.id OR h.r2_key=a.r2_key) AND h.released_at IS NULL))));
$$;
CREATE OR REPLACE FUNCTION public.music_video_start_join(p_join_job_id UUID,p_document JSONB,p_seconds NUMERIC)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; source JSONB; output_id UUID; output_key TEXT;
BEGIN
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(r.user_id::text));
 -- All participating jobs precede the request and balance locks (settlement trigger order).
 PERFORM id FROM public.jobs WHERE id=p_join_job_id OR id IN (SELECT job_id FROM private.music_video_request_shots(r.id))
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
CREATE OR REPLACE FUNCTION public.music_video_settle_joins(p_limit INTEGER DEFAULT 25)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ids UUID[]; item RECORD; jid UUID; code TEXT; failed INTEGER:=0; processed INTEGER:=0; row_failed BOOLEAN; refund_result JSONB;
BEGIN
 SELECT array_agg(id) INTO ids FROM (SELECT r.join_job_id id FROM public.music_video_requests r JOIN public.jobs j ON j.id=r.join_job_id
 WHERE r.status IN ('debited','joining') AND j.state='DEBITED' AND j.provider IS NULL AND j.provider_job_id IS NULL
 AND (r.join_checked_at IS NULL OR r.join_checked_at<=clock_timestamp())
 AND (r.created_at<=clock_timestamp()-interval '90 minutes' OR EXISTS(SELECT 1 FROM private.music_video_request_shots(r.id) s
 JOIN public.jobs shot ON shot.id=s.job_id WHERE shot.state='REFUNDED'))
 ORDER BY coalesce(r.join_checked_at,r.created_at),r.id LIMIT greatest(1,least(coalesce(p_limit,25),100))) candidates;
 -- Acquire batch owner fences and jobs before the first refund takes a balance/request lock.
 FOR item IN SELECT DISTINCT user_id FROM public.jobs WHERE id=ANY(ids) ORDER BY user_id LOOP
  PERFORM pg_advisory_xact_lock(261,hashtext(item.user_id::text));
 END LOOP;
 SELECT array_agg(id) INTO ids FROM (SELECT id FROM public.jobs WHERE id=ANY(ids) ORDER BY id FOR UPDATE SKIP LOCKED) locked;
 FOREACH jid IN ARRAY coalesce(ids,ARRAY[]::UUID[]) LOOP
  row_failed:=false;
  BEGIN
   SELECT CASE WHEN EXISTS(SELECT 1 FROM private.music_video_request_shots(r.id) s JOIN public.jobs shot ON shot.id=s.job_id
    WHERE shot.state='REFUNDED') THEN 'music_video_shot_failed'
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
REVOKE ALL ON FUNCTION private.music_video_join_sources(UUID) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.music_video_start_join(UUID,JSONB,NUMERIC),public.music_video_settle_joins(INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_start_join(UUID,JSONB,NUMERIC),public.music_video_settle_joins(INTEGER) TO service_role;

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
  WHERE (j.id=r.join_job_id OR j.id IN (SELECT job_id FROM private.music_video_request_shots(r.id)))
  AND j.state NOT IN ('STORED','REFUNDED')) THEN
  UPDATE public.music_video_requests SET status=CASE WHEN (SELECT state FROM public.jobs WHERE id=r.join_job_id)='STORED' THEN 'stored' ELSE 'failed' END,
   updated_at=now() WHERE id=r.id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_job_settled() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_job_requests(p_job UUID)
RETURNS TABLE(request_id UUID) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT request_id FROM public.music_video_shots WHERE job_id=p_job
 UNION SELECT request_id FROM public.music_video_reused_shots WHERE job_id=p_job
 UNION SELECT id FROM public.music_video_requests WHERE join_job_id=p_job;
$$;
CREATE OR REPLACE FUNCTION private.music_video_request_live(p_request UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.id=p_request AND
 (r.status IN ('debited','joining') OR EXISTS(SELECT 1 FROM public.jobs j
 WHERE (j.id=r.join_job_id OR j.id IN (SELECT job_id FROM private.music_video_request_shots(r.id))) AND j.state NOT IN ('STORED','REFUNDED'))
 OR EXISTS(SELECT 1 FROM public.music_video_dispatch d JOIN public.music_video_shots s ON s.job_id=d.job_id
 WHERE s.request_id=r.id AND d.state IN ('READY','STARTED','UNKNOWN','ACCEPTED'))));
$$;
CREATE OR REPLACE FUNCTION private.music_video_job_live(p_job UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH RECURSIVE descendants(id) AS (
  SELECT request_id FROM private.music_video_job_requests(p_job)
  UNION SELECT r.id FROM descendants d JOIN public.music_video_quotes q ON q.redo_of_request_id=d.id
  JOIN public.music_video_requests r ON r.quote_id=q.id
 ) SELECT EXISTS(SELECT 1 FROM descendants WHERE private.music_video_request_live(id));
$$;
-- Ancestor text remains intact until its descendants have been scrubbed (deepest first).
CREATE OR REPLACE FUNCTION private.music_video_erased_text(p_quote UUID,p_ordinal INTEGER,p_text TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH RECURSIVE ancestors(id,source,prompts) AS (
  SELECT id,redo_of_request_id,shot_prompts FROM public.music_video_quotes WHERE id=p_quote
  UNION ALL SELECT q.id,q.redo_of_request_id,q.shot_prompts FROM ancestors a
  JOIN public.music_video_requests r ON r.id=a.source JOIN public.music_video_quotes q ON q.id=r.quote_id
 ) SELECT EXISTS(SELECT 1 FROM ancestors a JOIN public.music_video_requests r ON r.quote_id=a.id
 JOIN public.music_video_shots s ON s.request_id=r.id JOIN public.jobs j ON j.id=s.job_id
 WHERE j.deleted_at IS NOT NULL AND (p_ordinal IS NULL OR (s.ordinal=p_ordinal AND a.prompts->>(p_ordinal-1)=p_text)));
$$;
REVOKE ALL ON FUNCTION private.music_video_job_requests(UUID),private.music_video_request_live(UUID),private.music_video_job_live(UUID),private.music_video_erased_text(UUID,INTEGER,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_quote_immutable()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i INTEGER;
BEGIN
 IF (to_jsonb(NEW)-'shot_prompts'-'look') IS DISTINCT FROM (to_jsonb(OLD)-'shot_prompts'-'look')
 OR jsonb_typeof(NEW.shot_prompts) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.shot_prompts)<>jsonb_array_length(OLD.shot_prompts)
 OR (NEW.look IS DISTINCT FROM OLD.look AND NEW.look<>'') THEN RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 FOR i IN 0..jsonb_array_length(OLD.shot_prompts)-1 LOOP
  IF NEW.shot_prompts->i IS DISTINCT FROM OLD.shot_prompts->i AND (NEW.shot_prompts->i<>'""'::jsonb
   OR NOT private.music_video_erased_text(OLD.id,i+1,OLD.shot_prompts->>i)) THEN
   RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 END LOOP;
 IF NEW.look IS DISTINCT FROM OLD.look AND NOT private.music_video_erased_text(OLD.id,NULL,NULL) THEN
  RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_quote_immutable() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.delete_user_job(p_auth_id TEXT,p_job_id UUID)
RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user public.users%ROWTYPE; v_job public.jobs%ROWTYPE; v_rate JSONB; scrub RECORD;
BEGIN
 SELECT * INTO v_user FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 v_rate:=public.consume_job_read_request(v_user.id);
 IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_rate; END IF;
 -- Manual editor callers already hold their job lock. Those jobs have no music membership:
 -- do not introduce an owner fence on that path. Submission/deletion share owner -> job ordering.
 IF EXISTS(SELECT 1 FROM private.music_video_job_requests(p_job_id)) THEN
  PERFORM pg_advisory_xact_lock(261,hashtext(v_user.id::text));
 END IF;
 SELECT * INTO v_job FROM public.jobs WHERE id=p_job_id AND user_id=v_user.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_job.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
 IF v_job.inputs->>'kind' IN ('chat','editor_ai_edit','speech_analysis') THEN
  RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_user.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 IF private.music_video_job_live(v_job.id) THEN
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
 -- Follow every quote branch, including unused quotes. Scrub only copies of the deleted text.
 FOR scrub IN WITH RECURSIVE copies(id,ordinal,prompt,depth) AS (
  SELECT q.id,s.ordinal,q.shot_prompts->>(s.ordinal-1),0 FROM public.music_video_shots s
  JOIN public.music_video_requests r ON r.id=s.request_id JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE s.job_id=v_job.id
  UNION ALL SELECT q.id,c.ordinal,c.prompt,c.depth+1 FROM copies c
  JOIN public.music_video_requests r ON r.quote_id=c.id JOIN public.music_video_quotes q ON q.redo_of_request_id=r.id
 ) SELECT c.* FROM copies c JOIN public.music_video_quotes q ON q.id=c.id
 WHERE q.shot_prompts->>(c.ordinal-1)=c.prompt ORDER BY c.depth DESC,c.id LOOP
  UPDATE public.music_video_quotes SET look='',shot_prompts=jsonb_set(shot_prompts,ARRAY[(scrub.ordinal-1)::text],'""'::jsonb) WHERE id=scrub.id;
  UPDATE public.music_video_dispatch SET payload='{}'::jsonb WHERE job_id IN
   (SELECT s.job_id FROM public.music_video_requests r JOIN public.music_video_shots s ON s.request_id=r.id
    WHERE r.quote_id=scrub.id AND s.ordinal=scrub.ordinal);
 END LOOP;
 RETURN jsonb_build_object('ok',true,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.delete_user_job(TEXT,UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_job(TEXT,UUID) TO service_role;

CREATE OR REPLACE FUNCTION private.music_video_forget_erased_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
  DELETE FROM public.music_video_dispatch WHERE job_id IN (SELECT j.id FROM public.jobs j WHERE j.user_id=NEW.id);
  DELETE FROM public.music_video_reused_shots WHERE request_id IN (SELECT id FROM public.music_video_requests WHERE user_id=NEW.id);
  DELETE FROM public.music_video_shots WHERE request_id IN (SELECT id FROM public.music_video_requests WHERE user_id=NEW.id);
  DELETE FROM public.music_video_requests WHERE user_id=NEW.id;
  DELETE FROM public.music_video_quotes WHERE user_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_forget_erased_user() FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
