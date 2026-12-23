-- 0731. A music video can use the person's own uploaded audio (ADR-0397, item 2; ADR-0381 amendment).
-- The audio is a ready music_source_assets row (0462): private, inspected by the server and tied to a rights statement.
-- A quote names either a Veyrnox song version or an owned source, never both. Prices, debits and refunds are unchanged.
-- private.music_video_song and music_video_song_source still answer for song versions only, so a Worker without the
-- musicVideoOwnAudio switch cannot make a new quote from an owned source. Safe with the previous Worker: no signature
-- changes. After a Worker rollback, a video already made from an upload can still be redone, at the normal price.
-- Rollback: switch musicVideoOwnAudio off. Paid videos keep finishing.
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_catalog.pg_advisory_xact_lock(716,716);

ALTER TABLE public.music_video_quotes ADD COLUMN IF NOT EXISTS owned_source_id UUID REFERENCES public.music_source_assets(id);
ALTER TABLE public.music_video_quotes ALTER COLUMN song_version_id DROP NOT NULL;
ALTER TABLE public.music_video_quotes DROP CONSTRAINT IF EXISTS music_video_quotes_one_audio;
ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_one_audio CHECK(num_nonnulls(song_version_id,owned_source_id)=1);
CREATE INDEX IF NOT EXISTS music_video_quotes_owned_source_idx ON public.music_video_quotes(owned_source_id) WHERE owned_source_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.music_video_owned_audio(p_user_id UUID,p_source_id UUID)
RETURNS TABLE(r2_key TEXT,mime_type TEXT,size_bytes BIGINT) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s.r2_key,s.mime_type,s.size_bytes FROM public.music_source_assets s
 JOIN public.music_rights_attestations a ON a.id=s.rights_attestation_id AND a.user_id=s.user_id AND a.revoked_at IS NULL
 WHERE s.id=p_source_id AND s.user_id=p_user_id AND s.status='ready'
 AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.released_at IS NULL AND h.r2_key=s.r2_key);
$$;
REVOKE ALL ON FUNCTION private.music_video_owned_audio(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Either kind of audio. An owned source has no job, so its own id names it in the join document.
CREATE OR REPLACE FUNCTION private.music_video_audio(p_user_id UUID,p_audio_id UUID)
RETURNS TABLE(job_id UUID,r2_key TEXT,mime_type TEXT,size_bytes BIGINT,owned BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT v.job_id,v.r2_key,v.mime_type,v.size_bytes,false FROM private.music_video_song(p_user_id,p_audio_id) v
 UNION ALL
 SELECT p_audio_id,o.r2_key,o.mime_type,o.size_bytes,true FROM private.music_video_owned_audio(p_user_id,p_audio_id) o;
$$;
REVOKE ALL ON FUNCTION private.music_video_audio(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_owned_source(p_auth_id TEXT,p_source_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('ok',true,'r2_key',o.r2_key,'mime_type',o.mime_type,'size_bytes',o.size_bytes)
 FROM public.users u CROSS JOIN LATERAL private.music_video_owned_audio(u.id,p_source_id) o
 WHERE u.auth_id=p_auth_id AND u.deleted_at IS NULL),jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'));
$$;
REVOKE ALL ON FUNCTION public.music_video_owned_source(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_owned_source(text,uuid) TO service_role;

-- 0650's body; an owned source is called by its file name.
CREATE OR REPLACE FUNCTION private.music_video_song_title(p_request UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(s.title,o.filename) FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 LEFT JOIN public.music_song_versions v ON v.id=q.song_version_id
 LEFT JOIN public.music_songs s ON s.id=v.song_id AND s.user_id=r.user_id
 LEFT JOIN public.music_source_assets o ON o.id=q.owned_source_id AND o.user_id=r.user_id AND o.status='ready' WHERE r.id=p_request
$$;
REVOKE ALL ON FUNCTION private.music_video_song_title(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- 0644's body; own_audio lets the Worker refuse a redo while the switch is off.
CREATE OR REPLACE FUNCTION public.music_video_redo_text(p_auth_id TEXT,p_request_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE uid UUID; code TEXT;
BEGIN
 SELECT id INTO uid FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 code:=private.music_video_redo_source(uid,p_request_id);
 IF code IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',code); END IF;
 RETURN (SELECT jsonb_build_object('ok',true,'look',q.look,'shots',q.shot_prompts)
  ||CASE WHEN q.owned_source_id IS NULL THEN '{}'::jsonb ELSE '{"own_audio":true}'::jsonb END
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE r.id=p_request_id AND r.user_id=uid);
END $$;
REVOKE ALL ON FUNCTION public.music_video_redo_text(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_redo_text(text,uuid) TO service_role;

-- 0716's body; the audio may be an owned source.
CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id text, p_version_id uuid, p_song_duration_ms bigint, p_start_ms bigint, p_length_seconds integer, p_aspect text, p_resolution text, p_look text, p_shot_prompts jsonb, p_source uuid, p_ordinals integer[], p_cuts_ms integer[], p_captions jsonb, p_caption_style text, p_model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE spec record; assembly integer; finish integer; u UUID; q public.music_video_quotes%ROWTYPE; shot INTEGER; joining INTEGER; n INTEGER;
 own BOOLEAN; v_balance INTEGER; recent INTEGER; retry INTEGER; lines JSONB;
BEGIN
 SELECT id INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF u IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 SELECT * INTO spec FROM private.mv716_models() WHERE model=p_model;
 IF NOT FOUND OR (p_model='hailuo-02-kie' AND p_aspect<>'16:9') OR p_song_duration_ms IS NULL OR p_start_ms IS NULL OR p_start_ms<0 OR p_length_seconds IS NULL
 OR p_length_seconds NOT BETWEEN 5 AND 30 OR p_start_ms::numeric+p_length_seconds*1000>p_song_duration_ms
 OR p_aspect IS NULL OR p_aspect NOT IN ('9:16','16:9') OR p_resolution IS NULL OR p_resolution NOT IN ('720p','1080p')
 OR p_look IS NULL OR char_length(p_look) NOT BETWEEN 1 AND 200 OR replace(p_look,E'\n','')~'[[:cntrl:]]'
 OR jsonb_typeof(p_shot_prompts) IS DISTINCT FROM 'array'
 OR NOT private.music_video_cuts_valid(p_cuts_ms,p_length_seconds,spec.seconds) OR NOT private.music_video_captions_valid(p_captions,p_length_seconds)
 OR (p_captions IS NULL)<>(p_caption_style IS NULL) OR p_caption_style NOT IN ('bottom','middle','top') THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 n:=(p_length_seconds+spec.seconds-1)/spec.seconds;
 IF jsonb_array_length(p_shot_prompts)<>n OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_shot_prompts) WITH ORDINALITY x(value,ordinal)
  WHERE jsonb_typeof(x.value)<>'string' OR ((p_source IS NULL OR x.ordinal=ANY(p_ordinals))
   AND (char_length(x.value#>>'{}') NOT BETWEEN 1 AND 800 OR replace(x.value#>>'{}',E'\n','')~'[[:cntrl:]]'))) THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT x.owned INTO own FROM private.music_video_audio(u,p_version_id) x;
 IF NOT FOUND THEN
  RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements_text(p_shot_prompts) WITH ORDINALITY x(t,i)
 WHERE (p_source IS NULL OR i=ANY(p_ordinals)) AND private.mv716_payload(p_model,p_aspect,p_look,t) IS NULL)
 OR btrim(p_look)='' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT p.unit,p.assembly,p.finish INTO shot,assembly,finish FROM private.mv716_price(p_model,p_resolution,p_length_seconds,u,p_source) p;
 IF NOT FOUND OR shot::bigint*(CASE WHEN p_source IS NULL THEN n ELSE cardinality(p_ordinals) END)+assembly+finish>2147483647 THEN
  RETURN jsonb_build_object('ok',false,'code','NOT_ENABLED'); END IF;
 joining:=assembly+finish;
 PERFORM pg_advisory_xact_lock(627,hashtext(u::text));
 DELETE FROM public.music_video_quotes expired WHERE expired.user_id=u AND expired.expires_at<=now() AND expired.created_at<=now()-interval '10 minutes'
 AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.quote_id=expired.id);
 SELECT count(*),greatest(1,ceil(extract(epoch FROM min(created_at)+interval '10 minutes'-now())))::integer INTO recent,retry
 FROM public.music_video_quotes WHERE user_id=u AND created_at>now()-interval '10 minutes';
 IF recent>=20 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',retry); END IF;
 INSERT INTO public.music_video_quotes(user_id,song_version_id,owned_source_id,song_duration_ms,start_ms,length_seconds,aspect,resolution,look,shot_prompts,
  contract_version,shot_seconds,supplier,shot_endpoint,clip_size,finishing,assembly_price,finish_price,shot_model_id,shot_credits,join_credits,total_credits,redo_of_request_id,redo_ordinals,cuts_ms,captions,caption_style)
 VALUES(u,CASE WHEN NOT own THEN p_version_id END,CASE WHEN own THEN p_version_id END,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,1,spec.seconds,spec.supplier,spec.endpoint,spec.clip,spec.mode,assembly,finish,p_model,shot,joining,
  shot*CASE WHEN p_source IS NULL THEN n ELSE cardinality(p_ordinals) END+joining,p_source,p_ordinals,p_cuts_ms,p_captions,p_caption_style)
 RETURNING * INTO q;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=u;
 SELECT jsonb_agg(jsonb_build_object('kind','shot','ordinal',i,'credits',shot) ORDER BY i) INTO lines FROM generate_series(1,n) i WHERE p_source IS NULL OR i=ANY(p_ordinals);
 RETURN jsonb_build_object('ok',true,'quote_id',q.id,'shots',n,'shot_credits',shot,'join_credits',joining,'total_credits',q.total_credits,
  'aspect',q.aspect,'resolution',q.resolution,
  'lines',coalesce(lines,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('kind','join','credits',joining)),
  'balance',v_balance,'affordable',v_balance>=q.total_credits,'expires_at',q.expires_at)
  ||CASE WHEN p_source IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reused',
   ARRAY(SELECT i FROM generate_series(1,n) i WHERE NOT i=ANY(p_ordinals))) END;
END $function$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,uuid,integer[],integer[],jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- 0716's body; a redo keeps its source's audio of either kind.
CREATE OR REPLACE FUNCTION public.music_video_redo_quote(p_auth_id text, p_request_id uuid, p_ordinals integer[], p_prompts jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE uid UUID; source public.music_video_quotes%ROWTYPE; code TEXT; n INTEGER; ordinal_to_redo INTEGER;
 required INTEGER[]; prompts JSONB; look_text TEXT;
BEGIN
 SELECT id INTO uid FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF uid IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(uid::text));
 code:=private.music_video_redo_source(uid,p_request_id);
 IF code IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code',code); END IF;
 SELECT q.* INTO source FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE r.id=p_request_id AND q.user_id=uid FOR SHARE OF q;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 n:=jsonb_array_length(source.shot_prompts);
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
 RETURN private.music_video_make_quote(p_auth_id,coalesce(source.song_version_id,source.owned_source_id),source.song_duration_ms,source.start_ms,
  source.length_seconds,source.aspect,source.resolution,look_text,prompts,p_request_id,ARRAY(SELECT x FROM unnest(p_ordinals) x ORDER BY x),
  source.cuts_ms,source.captions,CASE WHEN source.captions IS NULL THEN NULL ELSE source.caption_style END);
END $function$;
REVOKE ALL ON FUNCTION public.music_video_redo_quote(text,uuid,integer[],jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_redo_quote(text,uuid,integer[],jsonb) TO service_role;

-- 0727's body; the audio may be an owned source, locked against removal.
CREATE OR REPLACE FUNCTION public.music_video_submit(p_auth_id text, p_quote_id uuid, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE payloads jsonb[]; u public.users%ROWTYPE; q public.music_video_quotes%ROWTYPE; r public.music_video_requests%ROWTYPE;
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
   'join_job_id',private.mv716_final(r),'total_credits',(SELECT total_credits FROM public.music_video_quotes WHERE id=r.quote_id),'balance_after',amount);
 END IF;
 IF EXISTS(SELECT 1 FROM public.runtime_switches sw WHERE sw.key='generation' AND sw.state='off') THEN RETURN jsonb_build_object('ok',false,'code','FEATURE_PAUSED'); END IF;
 SELECT * INTO q FROM public.music_video_quotes WHERE id=p_quote_id AND user_id=u.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.music_video_requests WHERE quote_id=q.id) THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF q.contract_version<>1 THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 -- 0727: a quote for terms no longer sold (a kie Hailuo or Wan quote from before 0727) must be quoted again.
 IF NOT EXISTS(SELECT FROM private.mv716_models() m WHERE (m.model,m.supplier,m.endpoint)=(q.shot_model_id,q.supplier,q.shot_endpoint)) THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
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
  OR EXISTS(SELECT 1 FROM unnest(q.redo_ordinals) x WHERE x IS NULL OR x NOT BETWEEN 1 AND jsonb_array_length(q.shot_prompts))
  OR EXISTS(SELECT 1 FROM generate_series(1,jsonb_array_length(q.shot_prompts)) i WHERE NOT i=ANY(q.redo_ordinals)
   AND (SELECT count(*) FROM private.music_video_request_shots(q.redo_of_request_id) s
    WHERE s.ordinal=i AND private.music_video_shot_usable(u.id,s.job_id))<>1) THEN
   RETURN jsonb_build_object('ok',false,'code','NOT_REUSABLE'); END IF;
 END IF;
 -- Holds off music_remove_source until this order is visible to it.
 PERFORM 1 FROM public.music_source_assets WHERE id=q.owned_source_id FOR SHARE;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_audio(u.id,coalesce(q.song_version_id,q.owned_source_id))) THEN RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 IF q.redo_of_request_id IS NOT NULL AND NOT EXISTS(
 SELECT FROM public.music_video_requests src JOIN public.music_video_quotes original ON original.id=src.quote_id
 WHERE src.id=q.redo_of_request_id AND src.user_id=u.id AND original.user_id=u.id
 AND (original.song_version_id,original.owned_source_id,original.song_duration_ms,CASE WHEN original.captions IS NULL THEN NULL ELSE original.caption_style END,original.start_ms,original.length_seconds,original.aspect,original.resolution,original.cuts_ms,original.captions,original.shot_model_id)
 IS NOT DISTINCT FROM (q.song_version_id,q.owned_source_id,q.song_duration_ms,q.caption_style,q.start_ms,q.length_seconds,q.aspect,q.resolution,q.cuts_ms,q.captions,q.shot_model_id)
 FOR SHARE OF src,original) THEN RETURN jsonb_build_object('ok',false,'code','NOT_REUSABLE'); END IF;
 SELECT p.unit,p.assembly,p.finish INTO shot,render_credits,finish
 FROM private.mv716_price(q.shot_model_id,q.resolution,q.length_seconds,u.id,q.redo_of_request_id) p;
 IF NOT FOUND OR (shot,render_credits,finish) IS DISTINCT FROM (q.shot_credits,q.assembly_price,q.finish_price)
 THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;
 FOR n IN 1..jsonb_array_length(q.shot_prompts) LOOP
  IF q.redo_of_request_id IS NULL OR n=ANY(q.redo_ordinals) THEN
   payloads[n]:=private.mv716_payload(q.shot_model_id,q.aspect,q.look,q.shot_prompts->>(n-1));
   IF payloads[n] IS NULL THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.music_video_requests WHERE user_id=u.id AND status IN ('debited','joining'))>=2 THEN RETURN jsonb_build_object('ok',false,'code','TOO_MANY_OPEN'); END IF;
 IF NOT private.editor_render_capacity(u.id,p_auth_id::uuid,52428800) THEN RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 IF coalesce(amount,0)<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 needed:=1+(finish>0)::integer+CASE WHEN q.redo_of_request_id IS NULL THEN jsonb_array_length(q.shot_prompts) ELSE cardinality(q.redo_ordinals) END;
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
    jsonb_build_object('prompt',shot_prompt)||CASE WHEN q.shot_model_id='hailuo-02-kie' THEN '{}'::jsonb ELSE jsonb_build_object('aspect_ratio',q.aspect) END,rate_limit,60);
   IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN
    refusal:=CASE WHEN debit->>'ok' IS DISTINCT FROM 'true' THEN debit ELSE jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT') END;
    RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
   jid:=(debit->>'job_id')::uuid; jobs:=jobs||jsonb_build_array(jid);
   INSERT INTO public.music_video_shots(request_id,ordinal,job_id) VALUES(r.id,n,jid);
   INSERT INTO public.music_video_dispatch(job_id,endpoint,payload) VALUES(jid,q.shot_endpoint,payloads[n]);
  END LOOP;
  debit:=public.ledger_debit(u.id,key||'-assembly',render_credits,'debit:editor_render','editor-server-render',
   jsonb_build_object('kind','music-video-join','request_id',r.id)||CASE WHEN finish>0 THEN '{"visibility":"internal"}'::jsonb ELSE '{}'::jsonb END,rate_limit,60);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=coalesce(debit,jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT')); RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  assembly:=(debit->>'job_id')::uuid;
  IF finish>0 THEN
  -- This is an owned composite stage, so it holds one of the bounded fal
  -- reservations even though the old standalone LatentSync offer stays off.
  debit:=private.ledger_debit_for_admission(u.id,key||'-finish',finish,'debit:generation','latentsync',
   jsonb_build_object('kind','music-video-finish','request_id',r.id),rate_limit,60,true);
  IF debit->>'ok' IS DISTINCT FROM 'true' OR debit->>'idempotent'='true' THEN refusal:=coalesce(debit,jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT')); RAISE EXCEPTION 'MUSIC_VIDEO_DEBIT_REFUSED'; END IF;
  final_job:=(debit->>'job_id')::uuid;
  UPDATE public.music_video_requests SET join_job_id=assembly,lip_sync_job_id=final_job WHERE id=r.id;
  INSERT INTO public.music_video_lip_sync_dispatch(job_id) VALUES(final_job);
  ELSE
   final_job:=assembly;
   UPDATE public.music_video_requests SET join_job_id=assembly WHERE id=r.id;
  END IF;
 EXCEPTION WHEN OTHERS THEN
  IF refusal IS NOT NULL THEN RETURN refusal; END IF;
  IF starts_with(SQLERRM,'PROVIDER_SPEND_LIMIT:') THEN parts:=string_to_array(SQLERRM,':');
   RETURN jsonb_build_object('ok',false,'code','PROVIDER_SPEND_LIMIT','scope',parts[2],'retry_after_seconds',parts[3]::integer); END IF;
  RAISE;
 END;
 RETURN jsonb_build_object('ok',true,'idempotent',false,'request_id',r.id,'total_credits',q.total_credits,
  'balance_after',debit->'balance_after','shot_job_ids',jobs,'join_job_id',final_job);
END $function$;
REVOKE ALL ON FUNCTION public.music_video_submit(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_submit(text,uuid,text) TO service_role;

-- 0716's body; the audio may be an owned source.
CREATE OR REPLACE FUNCTION private.music_video_join_sources(p_join_job_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = ''
AS $function$
 SELECT CASE WHEN q.contract_version=1 THEN jsonb_build_object('shot_seconds',q.shot_seconds) ELSE '{}'::jsonb END
 ||jsonb_build_object('request_id',r.id,'join_job_id',j.id,'auth_id',u.auth_id,
 'length_seconds',q.length_seconds,'start_ms',q.start_ms,'song_duration_ms',q.song_duration_ms,'aspect',q.aspect,'resolution',q.resolution,
 'cuts_ms',to_jsonb(q.cuts_ms),'captions',q.captions,'caption_style',q.caption_style,
 'shots',(SELECT jsonb_agg(jsonb_build_object('job_id',s.job_id,'r2_key',a.r2_key,'size_bytes',a.size_bytes) ORDER BY s.ordinal)
 FROM private.music_video_request_shots(r.id) s JOIN public.assets a ON a.job_id=s.job_id),
 'song',jsonb_build_object('job_id',song.job_id,'r2_key',song.r2_key,'size_bytes',song.size_bytes))
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.jobs j ON j.id=r.join_job_id JOIN public.users u ON u.id=r.user_id
 CROSS JOIN LATERAL private.music_video_audio(r.user_id,coalesce(q.song_version_id,q.owned_source_id)) song
 WHERE q.user_id=r.user_id AND j.user_id=r.user_id AND j.id=p_join_job_id AND r.status='debited' AND j.state='DEBITED' AND j.provider IS NULL AND j.provider_job_id IS NULL
 AND j.deleted_at IS NULL AND u.frozen_at IS NULL AND u.deleted_at IS NULL
 AND (SELECT count(*) FROM private.music_video_request_shots(r.id))=jsonb_array_length(q.shot_prompts)
 AND NOT EXISTS(SELECT 1 FROM private.music_video_request_shots(r.id) s JOIN public.jobs shot ON shot.id=s.job_id WHERE (shot.state<>'STORED' OR shot.deleted_at IS NOT NULL OR shot.user_id<>r.user_id
 OR (SELECT count(*) FROM public.assets WHERE job_id=shot.id)<>1
 OR NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=shot.id AND a.held_at IS NULL
 AND (a.expires_at IS NULL OR a.expires_at>now()) AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h
 WHERE (h.job_id=shot.id OR h.r2_key=a.r2_key) AND h.released_at IS NULL))));
$function$;
REVOKE ALL ON FUNCTION private.music_video_join_sources(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- 0662's body; the audio may be an owned source.
CREATE OR REPLACE FUNCTION public.claim_music_video_lip_sync()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate RECORD; token UUID:=gen_random_uuid(); result JSONB;
BEGIN
 SELECT r.id,r.lip_sync_job_id,r.join_job_id,render.r2_key,
  song.r2_key AS song_key,song.mime_type AS song_mime,song.size_bytes AS song_size,q.start_ms,
  coalesce(NULLIF(assembly.inputs->>'seconds','')::numeric,q.length_seconds) AS seconds INTO candidate
 FROM public.music_video_requests r JOIN public.jobs assembly ON assembly.id=r.join_job_id AND assembly.state='STORED'
 JOIN public.editor_library_renders render ON render.source_job_id=assembly.id AND render.state='stored' AND render.expires_at>now()
 JOIN public.jobs finished ON finished.id=r.lip_sync_job_id AND finished.state='DEBITED' AND finished.provider IS NULL AND finished.provider_job_id IS NULL
 JOIN public.music_video_lip_sync_dispatch d ON d.job_id=finished.id AND d.state='WAITING'
 JOIN public.users u ON u.id=r.user_id AND u.frozen_at IS NULL AND u.deleted_at IS NULL
 JOIN public.music_video_quotes q ON q.id=r.quote_id
 LEFT JOIN LATERAL private.music_video_audio(r.user_id,coalesce(q.song_version_id,q.owned_source_id)) song ON true
 WHERE r.status='joining' AND finished.deleted_at IS NULL AND render.r2_key IS NOT NULL
 ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF d,finished SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.music_video_lip_sync_dispatch SET state='STARTED',attempt_token=token,started_at=clock_timestamp(),updated_at=now()
 WHERE job_id=candidate.lip_sync_job_id;
 result:=jsonb_build_object('job_id',candidate.lip_sync_job_id,'attempt_token',token,
  'endpoint','fal-ai/latentsync','r2_key',candidate.r2_key);
 -- 'song' is always present from here on. An explicit null means the song is gone (a takedown after admission):
 -- the Worker refunds the finishing line. Only a claim with no 'song' key at all (0658's body) keeps the old inputs.
 result:=result||jsonb_build_object('song',CASE WHEN candidate.song_key IS NULL THEN NULL
  ELSE jsonb_build_object('r2_key',candidate.song_key,'mime_type',candidate.song_mime,
   'size_bytes',candidate.song_size,'start_ms',candidate.start_ms,'seconds',candidate.seconds) END);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.claim_music_video_lip_sync() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.claim_music_video_lip_sync() TO service_role;

-- 0462's body; audio that an unfinished video still needs cannot be removed.
CREATE OR REPLACE FUNCTION public.music_remove_source(p_auth_id TEXT, p_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_source public.music_source_assets%ROWTYPE;
BEGIN
    SELECT s.* INTO v_source FROM public.music_source_assets s
    JOIN public.users u ON u.id = s.user_id
    WHERE u.auth_id = p_auth_id AND s.id = p_id FOR UPDATE OF s;
    IF NOT FOUND OR v_source.status = 'deleted' THEN
        RETURN jsonb_build_object('ok',false,'code','SOURCE_NOT_FOUND');
    END IF;
    IF v_source.status = 'ready' AND EXISTS(SELECT 1 FROM public.music_video_quotes q
        JOIN public.music_video_requests r ON r.quote_id = q.id
        WHERE q.owned_source_id = v_source.id AND r.status IN ('debited','joining')) THEN
        RETURN jsonb_build_object('ok',false,'code','SOURCE_IN_USE');
    END IF;
    IF v_source.status <> 'deleting' THEN
        UPDATE public.music_source_assets SET status='deleting', updated_at=now()
        WHERE id=v_source.id;
    END IF;
    RETURN jsonb_build_object('ok',true,'r2_key',v_source.r2_key,
        'idempotent',v_source.status = 'deleting');
END $$;
REVOKE ALL ON FUNCTION public.music_remove_source(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_remove_source(text,uuid) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
