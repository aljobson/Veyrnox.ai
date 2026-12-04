-- Music Video output controls: keep the verified Veo shot tier at 720p, while
-- letting the customer choose the final assembly render at 720p or 1080p.
-- The chosen resolution is quote-bound and survives redo. Current editor export
-- pricing is flat, so both qualities use the same prepaid render line.
BEGIN;

ALTER TABLE public.music_video_quotes
 ADD COLUMN IF NOT EXISTS resolution TEXT NOT NULL DEFAULT '720p';

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='music_video_quotes_resolution_check') THEN
  ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_resolution_check
   CHECK(resolution IN ('720p','1080p'));
 END IF;
END $$;

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_resolution TEXT,p_look TEXT,p_shot_prompts JSONB,p_source UUID,p_ordinals INTEGER[])
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u UUID; q public.music_video_quotes%ROWTYPE; shot INTEGER; joining INTEGER; n INTEGER;
 v_balance INTEGER; recent INTEGER; retry INTEGER; lines JSONB;
BEGIN
 SELECT id INTO u FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
 IF u IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF p_song_duration_ms IS NULL OR p_start_ms IS NULL OR p_start_ms<0 OR p_length_seconds IS NULL
 OR p_length_seconds NOT BETWEEN 5 AND 30 OR p_start_ms::numeric+p_length_seconds*1000>p_song_duration_ms
 OR p_aspect IS NULL OR p_aspect NOT IN ('9:16','16:9') OR p_resolution IS NULL OR p_resolution NOT IN ('720p','1080p')
 OR p_look IS NULL OR char_length(p_look) NOT BETWEEN 1 AND 200 OR replace(p_look,E'\n','')~'[[:cntrl:]]'
 OR jsonb_typeof(p_shot_prompts) IS DISTINCT FROM 'array' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 n:=(p_length_seconds+7)/8;
 IF jsonb_array_length(p_shot_prompts)<>n OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_shot_prompts) WITH ORDINALITY x(value,ordinal)
  WHERE jsonb_typeof(x.value)<>'string' OR ((p_source IS NULL OR x.ordinal=ANY(p_ordinals))
   AND (char_length(x.value#>>'{}') NOT BETWEEN 1 AND 800 OR replace(x.value#>>'{}',E'\n','')~'[[:cntrl:]]'))) THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u,p_version_id)) THEN
  RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.model_catalog m WHERE m.id='editor-server-render' AND m.provider='concat-render' AND m.active
  AND jsonb_typeof(m.editor_render_rates->p_resolution->'billing_seconds')='number') THEN
  RETURN jsonb_build_object('ok',false,'code','NOT_ENABLED'); END IF;
 SELECT p.shot,p.joining INTO shot,joining FROM private.music_video_prices(p_length_seconds) p;
 IF shot IS NULL OR joining IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NOT_ENABLED'); END IF;
 PERFORM pg_advisory_xact_lock(627,hashtext(u::text));
 DELETE FROM public.music_video_quotes expired WHERE expired.user_id=u AND expired.expires_at<=now() AND expired.created_at<=now()-interval '10 minutes'
 AND NOT EXISTS(SELECT 1 FROM public.music_video_requests r WHERE r.quote_id=expired.id);
 SELECT count(*),greatest(1,ceil(extract(epoch FROM min(created_at)+interval '10 minutes'-now())))::integer INTO recent,retry
 FROM public.music_video_quotes WHERE user_id=u AND created_at>now()-interval '10 minutes';
 IF recent>=20 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',retry); END IF;
 INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,resolution,look,shot_prompts,
  shot_model_id,shot_credits,join_credits,total_credits,redo_of_request_id,redo_ordinals)
 VALUES(u,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,'veo-3.1-lite-kie',shot,joining,
  shot*CASE WHEN p_source IS NULL THEN n ELSE cardinality(p_ordinals) END+joining,p_source,p_ordinals)
 RETURNING * INTO q;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=u;
 SELECT jsonb_agg(jsonb_build_object('kind','shot','ordinal',i,'credits',shot) ORDER BY i) INTO lines FROM generate_series(1,n) i WHERE p_source IS NULL OR i=ANY(p_ordinals);
 RETURN jsonb_build_object('ok',true,'quote_id',q.id,'shots',n,'shot_credits',shot,'join_credits',joining,'total_credits',q.total_credits,
  'aspect',q.aspect,'resolution',q.resolution,
  'lines',coalesce(lines,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('kind','join','credits',joining)),
  'balance',v_balance,'affordable',v_balance>=q.total_credits,'expires_at',q.expires_at)
  ||CASE WHEN p_source IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reused',
   ARRAY(SELECT i FROM generate_series(1,n) i WHERE NOT i=ANY(p_ordinals))) END;
END $$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB,UUID,INTEGER[]) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_look TEXT,p_shot_prompts JSONB,p_source UUID,p_ordinals INTEGER[])
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,'720p',p_look,p_shot_prompts,p_source,p_ordinals);
$$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB,UUID,INTEGER[]) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_look TEXT,p_shot_prompts JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,'720p',p_look,p_shot_prompts,NULL,'{}');
$$;
REVOKE ALL ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_resolution TEXT,p_look TEXT,p_shot_prompts JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,NULL,'{}');
$$;
REVOKE ALL ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB) TO service_role;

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
  source.length_seconds,source.aspect,source.resolution,look_text,prompts,p_request_id,ARRAY(SELECT x FROM unnest(p_ordinals) x ORDER BY x));
END $$;
REVOKE ALL ON FUNCTION public.music_video_redo_quote(TEXT,UUID,INTEGER[],JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_redo_quote(TEXT,UUID,INTEGER[],JSONB) TO service_role;

DROP FUNCTION IF EXISTS private.music_video_make_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,JSONB,UUID,INTEGER[]);

CREATE OR REPLACE FUNCTION private.music_video_join_sources(p_join_job_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('request_id',r.id,'join_job_id',j.id,'auth_id',u.auth_id,
 'length_seconds',q.length_seconds,'start_ms',q.start_ms,'song_duration_ms',q.song_duration_ms,'aspect',q.aspect,'resolution',q.resolution,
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
REVOKE ALL ON FUNCTION private.music_video_join_sources(UUID) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_start_join(p_join_job_id UUID,p_document JSONB,p_seconds NUMERIC)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; source JSONB; output_id UUID; output_key TEXT;
BEGIN
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(r.user_id::text));
 PERFORM id FROM public.jobs WHERE id=p_join_job_id OR id IN (SELECT job_id FROM private.music_video_request_shots(r.id))
 OR id IN (SELECT v.job_id FROM public.music_song_versions v JOIN public.music_video_quotes q ON q.song_version_id=v.id WHERE q.id=r.quote_id)
 ORDER BY id FOR UPDATE;
 SELECT * INTO j FROM public.jobs WHERE id=p_join_job_id;
 SELECT * INTO r FROM public.music_video_requests WHERE join_job_id=p_join_job_id FOR UPDATE;
 PERFORM 1 FROM public.credit_balances WHERE user_id=r.user_id FOR UPDATE;
 IF r.created_at<=clock_timestamp()-interval '90 minutes' THEN RETURN jsonb_build_object('ok',false,'code','JOIN_EXPIRED'); END IF;
 source:=private.music_video_join_sources(p_join_job_id);
 IF source IS NULL OR r.join_retry_at>clock_timestamp() THEN RETURN jsonb_build_object('ok',false,'code','JOIN_NOT_READY'); END IF;
 IF source->>'resolution' NOT IN ('720p','1080p') OR p_document IS NULL OR octet_length(p_document::text)>40000 OR p_seconds IS NULL
 OR p_seconds NOT BETWEEN (source->>'length_seconds')::numeric-1 AND (source->>'length_seconds')::numeric
 OR p_document#>>'{canvas,frame_rate}' IS DISTINCT FROM '30'
 OR p_document#>>'{canvas,aspect_ratio}' IS DISTINCT FROM source->>'aspect' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_RENDER'); END IF;
 IF NOT private.editor_render_capacity(r.user_id,(source->>'auth_id')::uuid,52428800,j.id) THEN
  RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 output_id:=coalesce((j.inputs->>'output_id')::uuid,gen_random_uuid());
 output_key:=coalesce(j.editor_render_output_key,'editor-renders/'||lower(source->>'auth_id')||'/'||output_id::text||'.mp4');
 IF r.created_at<=clock_timestamp()-interval '90 minutes' THEN RETURN jsonb_build_object('ok',false,'code','JOIN_EXPIRED'); END IF;
 UPDATE public.jobs SET inputs=jsonb_build_object('kind','editor-render','music_video',true,'document',p_document,
  'resolution',source->>'resolution','seconds',p_seconds,'prompt','Music video','output_id',output_id,'output_key',output_key),
  editor_render_output_key=output_key,editor_render_started_at=clock_timestamp(),editor_render_upload_grants=0,
  editor_render_upload_expires_at=NULL,editor_render_unknown_at=NULL,editor_render_last_callback_at=NULL WHERE id=j.id;
 IF public.job_submitted(j.id,'concat-render','er_'||j.id::text)->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EDITOR_SUBMIT_FAILED'; END IF;
 UPDATE public.music_video_requests SET status='joining',join_started_at=clock_timestamp(),join_retry_at=NULL,updated_at=now() WHERE id=r.id;
 RETURN jsonb_build_object('ok',true,'job_id',j.id);
END $$;
REVOKE ALL ON FUNCTION public.music_video_start_join(UUID,JSONB,NUMERIC) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_start_join(UUID,JSONB,NUMERIC) TO service_role;

COMMIT;
