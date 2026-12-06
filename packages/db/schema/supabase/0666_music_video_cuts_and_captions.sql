-- Music Video beat-synced cuts and lyric captions (ADR-0381 amendment). A quote may carry the shot boundaries
-- (cuts_ms) and up to ten lyric lines (captions) with one placement (caption_style). They change only how the
-- join is laid out: price, total_credits, shot count, ledger rows, dispatch and refunds are unchanged. The bounds
-- equal app/veyrnox/_lib/music/video/cutsCaptions.mjs and the schema-v2 render document.
-- The eleven-argument quote writer and the nine-argument public quote stay as wrappers, so a Worker built before
-- this migration keeps quoting during deploy and after a rollback. No catalog UPDATE and no ledger write.
BEGIN;

ALTER TABLE public.music_video_quotes
 ADD COLUMN IF NOT EXISTS cuts_ms INTEGER[],
 ADD COLUMN IF NOT EXISTS captions JSONB,
 ADD COLUMN IF NOT EXISTS caption_style TEXT;

-- Every segment between cuts, first and last included, is 2..8 s; one cut per shot boundary. NULL is no cuts.
CREATE OR REPLACE FUNCTION private.music_video_cuts_valid(p_cuts INTEGER[],p_length_seconds INTEGER)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_cuts IS NULL OR (p_length_seconds IS NOT NULL AND (p_length_seconds+7)/8>=2
  AND coalesce(array_ndims(p_cuts),1)=1 AND cardinality(p_cuts)=(p_length_seconds+7)/8-1
  AND NOT EXISTS(SELECT 1 FROM unnest(p_cuts) c WHERE c IS NULL)
  AND NOT EXISTS(SELECT 1 FROM (SELECT e-lag(e) OVER (ORDER BY i) AS gap FROM unnest(ARRAY[0]||p_cuts||ARRAY[p_length_seconds*1000])
   WITH ORDINALITY x(e,i)) g WHERE g.gap IS NOT NULL AND g.gap NOT BETWEEN 2000 AND 8000));
$$;
REVOKE ALL ON FUNCTION private.music_video_cuts_valid(INTEGER[],INTEGER) FROM PUBLIC,anon,authenticated,service_role;

-- 1..10 lines {text,start_ms,end_ms}: text 1..120 characters inside the Basic Multilingual Plane (so characters
-- equal UTF-16 code units), not only spaces, no control character or line separator; each at least 500 ms,
-- inside the part, sorted and not overlapping. NULL is no captions.
CREATE OR REPLACE FUNCTION private.music_video_captions_valid(p_captions JSONB,p_length_seconds INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c JSONB; t TEXT; s NUMERIC; e NUMERIC; before NUMERIC;
BEGIN
 IF p_captions IS NULL THEN RETURN true; END IF;
 IF p_length_seconds IS NULL OR jsonb_typeof(p_captions)<>'array' OR jsonb_array_length(p_captions) NOT BETWEEN 1 AND 10 THEN RETURN false; END IF;
 FOR c IN SELECT x FROM jsonb_array_elements(p_captions) x LOOP
  IF jsonb_typeof(c)<>'object' THEN RETURN false; END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(c) k)<>ARRAY['end_ms','start_ms','text']
  OR jsonb_typeof(c->'text')<>'string' OR jsonb_typeof(c->'start_ms')<>'number' OR jsonb_typeof(c->'end_ms')<>'number' THEN RETURN false; END IF;
  t:=c->>'text'; s:=(c->>'start_ms')::numeric; e:=(c->>'end_ms')::numeric;
  IF char_length(t) NOT BETWEEN 1 AND 120 OR t !~ '[^ ]'
  OR t ~ '[\x01-\x1f\x7f-\x9f\u2028\u2029]' OR t ~ '[\U00010000-\U0010FFFF]'
  OR s<>trunc(s) OR e<>trunc(e) OR s<0 OR e>p_length_seconds*1000 OR e-s<500 OR s<before THEN RETURN false; END IF;
  before:=e;
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION private.music_video_captions_valid(JSONB,INTEGER) FROM PUBLIC,anon,authenticated,service_role;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='music_video_quotes_cuts_check') THEN
  ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_cuts_check
   CHECK(private.music_video_cuts_valid(cuts_ms,length_seconds));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='music_video_quotes_captions_check') THEN
  ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_captions_check
   CHECK(private.music_video_captions_valid(captions,length_seconds));
 END IF;
 -- Deleting a creation clears captions and keeps the style, so a style may stand alone; captions never may.
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='music_video_quotes_caption_style_check') THEN
  ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_caption_style_check
   CHECK((caption_style IS NULL OR caption_style IN ('bottom','middle','top')) AND (captions IS NULL OR caption_style IS NOT NULL));
 END IF;
END $$;

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_resolution TEXT,p_look TEXT,p_shot_prompts JSONB,p_source UUID,p_ordinals INTEGER[],
 p_cuts_ms INTEGER[],p_captions JSONB,p_caption_style TEXT)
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
 OR jsonb_typeof(p_shot_prompts) IS DISTINCT FROM 'array'
 OR NOT private.music_video_cuts_valid(p_cuts_ms,p_length_seconds) OR NOT private.music_video_captions_valid(p_captions,p_length_seconds)
 OR (p_captions IS NULL)<>(p_caption_style IS NULL) OR p_caption_style NOT IN ('bottom','middle','top') THEN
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
  shot_model_id,shot_credits,join_credits,total_credits,redo_of_request_id,redo_ordinals,cuts_ms,captions,caption_style)
 VALUES(u,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,'veo-3.1-lite-kie',shot,joining,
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
END $$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB,UUID,INTEGER[],INTEGER[],JSONB,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_resolution TEXT,p_look TEXT,p_shot_prompts JSONB,p_source UUID,p_ordinals INTEGER[])
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,p_source,p_ordinals,NULL::INTEGER[],NULL::JSONB,NULL::TEXT);
$$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB,UUID,INTEGER[]) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id TEXT,p_version_id UUID,p_song_duration_ms BIGINT,
 p_start_ms BIGINT,p_length_seconds INTEGER,p_aspect TEXT,p_resolution TEXT,p_look TEXT,p_shot_prompts JSONB,
 p_cuts_ms INTEGER[],p_captions JSONB,p_caption_style TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,NULL,'{}',p_cuts_ms,p_captions,p_caption_style);
$$;
REVOKE ALL ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB,INTEGER[],JSONB,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_quote(TEXT,UUID,BIGINT,BIGINT,INTEGER,TEXT,TEXT,TEXT,JSONB,INTEGER[],JSONB,TEXT) TO service_role;

-- Redo keeps the source quote's cuts, captions and style, like its resolution.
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
  source.length_seconds,source.aspect,source.resolution,look_text,prompts,p_request_id,ARRAY(SELECT x FROM unnest(p_ordinals) x ORDER BY x),
  source.cuts_ms,source.captions,CASE WHEN source.captions IS NULL THEN NULL ELSE source.caption_style END);
END $$;
REVOKE ALL ON FUNCTION public.music_video_redo_quote(TEXT,UUID,INTEGER[],JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_video_redo_quote(TEXT,UUID,INTEGER[],JSONB) TO service_role;

CREATE OR REPLACE FUNCTION private.music_video_join_sources(p_join_job_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('request_id',r.id,'join_job_id',j.id,'auth_id',u.auth_id,
 'length_seconds',q.length_seconds,'start_ms',q.start_ms,'song_duration_ms',q.song_duration_ms,'aspect',q.aspect,'resolution',q.resolution,
 'cuts_ms',to_jsonb(q.cuts_ms),'captions',q.captions,'caption_style',q.caption_style,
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

-- Quotes stay immutable. Deleting a creation may blank its prompts and the look (0643); the same update now also
-- clears the captions, and captions may change only to NULL, only with that deletion provenance.
CREATE OR REPLACE FUNCTION private.music_video_quote_immutable()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i INTEGER;
BEGIN
 IF NEW.look='' AND (NEW.look IS DISTINCT FROM OLD.look OR NEW.shot_prompts IS DISTINCT FROM OLD.shot_prompts) THEN NEW.captions:=NULL; END IF;
 IF (to_jsonb(NEW)-'shot_prompts'-'look'-'captions') IS DISTINCT FROM (to_jsonb(OLD)-'shot_prompts'-'look'-'captions')
 OR jsonb_typeof(NEW.shot_prompts) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.shot_prompts)<>jsonb_array_length(OLD.shot_prompts)
 OR (NEW.look IS DISTINCT FROM OLD.look AND NEW.look<>'')
 OR (NEW.captions IS DISTINCT FROM OLD.captions AND NEW.captions IS NOT NULL) THEN RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 FOR i IN 0..jsonb_array_length(OLD.shot_prompts)-1 LOOP
  IF NEW.shot_prompts->i IS DISTINCT FROM OLD.shot_prompts->i AND (NEW.shot_prompts->i<>'""'::jsonb
   OR NOT private.music_video_erased_text(OLD.id,i+1,OLD.shot_prompts->>i)) THEN
   RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 END LOOP;
 IF (NEW.look IS DISTINCT FROM OLD.look OR NEW.captions IS DISTINCT FROM OLD.captions) AND NOT private.music_video_erased_text(OLD.id,NULL,NULL) THEN
  RAISE EXCEPTION 'MUSIC_VIDEO_QUOTE_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_video_quote_immutable() FROM PUBLIC,anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
