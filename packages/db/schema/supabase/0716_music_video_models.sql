-- 0716. Install model-specific shot and finishing terms. No catalog or feature activation.
-- The two catalog fingerprints pin canonical functions, triggers, columns, checks and RLS.
-- Run as the original owner. ACL checks are separate so role OIDs need not match.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL search_path='';
SELECT pg_catalog.pg_advisory_xact_lock(716,716);
LOCK TABLE public.music_video_quotes,public.music_video_requests,public.music_video_shots,public.music_video_reused_shots,public.music_video_dispatch,public.music_video_lip_sync_dispatch IN ACCESS EXCLUSIVE MODE;
DO $verify$
DECLARE fingerprint text;
BEGIN
 IF to_regprocedure('private.mv716_models()') IS NULL THEN
IF current_user IN ('anon','authenticated','service_role') OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
 OR EXISTS(SELECT FROM pg_proc p WHERE pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (strpos(p.proname,'music_video')>0 OR starts_with(p.proname,'mv716_') OR p.proname='finalize_server_render')
 AND (proowner<>current_user::regrole OR NOT prosecdef OR proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR has_function_privilege('service_role',p.oid,'EXECUTE')<>(pronamespace='public'::regnamespace OR proname IN ('music_video_song','music_video_prices'))
 OR EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',proowner))) a WHERE a.grantee<>proowner AND
 (a.grantee<>'service_role'::regrole OR a.is_grantable))))
 THEN RAISE EXCEPTION '0716 owner or privilege drift'; END IF;
ELSE
IF current_user IN ('anon','authenticated','service_role') OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
 OR EXISTS(SELECT FROM pg_proc p WHERE pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (strpos(p.proname,'music_video')>0 OR starts_with(p.proname,'mv716_') OR p.proname='finalize_server_render')
 AND (proowner<>current_user::regrole OR NOT prosecdef OR proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR has_function_privilege('service_role',p.oid,'EXECUTE')<>(pronamespace='public'::regnamespace)
 OR EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',proowner))) a WHERE a.grantee<>proowner AND
 (a.grantee<>'service_role'::regrole OR a.is_grantable))))
 THEN RAISE EXCEPTION '0716 owner or privilege drift'; END IF;
END IF;
 SELECT (WITH rel AS (
 SELECT oid,relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace
 AND relname IN ('music_video_quotes','music_video_requests','music_video_shots','music_video_reused_shots','music_video_dispatch','music_video_lip_sync_dispatch')
), entries AS (
 -- Keep the original catalog encoding for this one expression. The second
 -- digest below binds the complete, unmodified submit body, including this edit.
 SELECT CASE WHEN p.oid=to_regprocedure('public.music_video_submit(text,uuid,text)')
 THEN replace(pg_get_functiondef(p.oid),
  'CASE WHEN original.captions IS NULL THEN NULL ELSE original.caption_style END','original.caption_style')
 ELSE pg_get_functiondef(p.oid) END AS item FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (strpos(p.proname,'music_video')>0 OR starts_with(p.proname,'mv716_') OR p.proname='finalize_server_render')
 UNION ALL SELECT relname||':'||relrowsecurity||':'||relforcerowsecurity FROM rel
 UNION ALL SELECT relname||':'||conname||':'||pg_get_constraintdef(t.oid)||':'||convalidated FROM rel JOIN pg_constraint t ON t.conrelid=rel.oid
 UNION ALL SELECT pg_get_triggerdef(t.oid)||':'||tgenabled::text FROM rel JOIN pg_trigger t ON t.tgrelid=rel.oid WHERE NOT tgisinternal
 UNION ALL SELECT relname||':'||attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull||':'||coalesce(pg_get_expr(adbin,adrelid),'')
 FROM rel JOIN pg_attribute a ON a.attrelid=rel.oid LEFT JOIN pg_attrdef x ON x.adrelid=rel.oid AND x.adnum=a.attnum WHERE attnum>0 AND NOT attisdropped
)
SELECT encode(sha256(convert_to(string_agg(item,E'\n' ORDER BY item COLLATE "C"),'UTF8')),'hex') FROM entries) INTO fingerprint;
 IF to_regprocedure('private.mv716_models()') IS NOT NULL THEN
  SELECT encode(sha256(convert_to(fingerprint||':'||encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),'UTF8')),'hex')
  INTO fingerprint FROM pg_proc p WHERE p.oid=to_regprocedure('public.music_video_submit(text,uuid,text)');
 END IF;
 IF fingerprint='77f15e20ce06226fef9dc554d53f78cf03b3239d23c6d27f0517e7fbe8013d2c' THEN RETURN; END IF;
 IF fingerprint IS DISTINCT FROM '12f8647393e5abd2558932403696d76e2433578e905b97e06d8937be2b7ad452' THEN RAISE EXCEPTION '0716 definition drift %', fingerprint; END IF;
END $verify$;
DO $install$
BEGIN
 IF to_regprocedure('private.mv716_models()') IS NOT NULL THEN RETURN; END IF;
 IF EXISTS(SELECT FROM public.music_video_dispatch WHERE endpoint<>'crun:google/veo3-1-lite-t2v')
 OR EXISTS(SELECT FROM public.music_video_requests WHERE lip_sync_job_id IS NULL OR join_job_id IS NULL) THEN RAISE EXCEPTION '0716 unexpected legacy request'; END IF;
ALTER TABLE public.music_video_quotes
 ADD COLUMN contract_version smallint NOT NULL DEFAULT 0,
 ADD COLUMN shot_seconds integer NOT NULL DEFAULT 8,
 ADD COLUMN supplier text NOT NULL DEFAULT 'crun',
 ADD COLUMN shot_endpoint text NOT NULL DEFAULT 'crun:google/veo3-1-lite-t2v',
 ADD COLUMN clip_size text NOT NULL DEFAULT '720p',
 ADD COLUMN finishing text NOT NULL DEFAULT 'lip_sync',
 ADD COLUMN assembly_price integer, ADD COLUMN finish_price integer;
ALTER TABLE public.music_video_quotes ALTER COLUMN contract_version DROP DEFAULT;

CREATE OR REPLACE FUNCTION private.mv716_models()
RETURNS TABLE(model text,supplier text,endpoint text,seconds integer,clip text,cap integer,mode text,basis text) LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
 VALUES
 ('veo-3.1-lite-kie','crun','crun:google/veo3-1-lite-t2v',8,'720p',3500,'lip_sync','per_generation'),
 ('veo-3.1-fast-kie','crun','crun:google/veo3-1-fast-t2v',8,'720p',3500,'lip_sync','per_generation'),
 ('kling-2.6-pro-kie','crun','crun:kling/v2-6',5,'1080p',2500,'assembly','per_second'),
 ('seedance-2.0-fast','crun','crun:bytedance/seedance2-0-fast-t2v',5,'720p',30000,'assembly','per_generation'),
 ('magi-2','crun','crun:sandai/magi-2-t2v',5,'1080p',15000,'assembly','per_generation'),
 ('hailuo-02-kie','kie','market:hailuo/02-text-to-video-standard',6,'768p',1500,'assembly','per_second'),
 ('wan-2.5-kie','kie','market:wan/2-5-text-to-video',5,'720p',800,'assembly','per_second')
$fn$;
REVOKE ALL ON FUNCTION private.mv716_models() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.mv716_tuple(m text,s text,e text,n integer,z text,f text,a text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT FROM private.mv716_models() WHERE (model,supplier,endpoint,seconds,clip,mode)=(m,s,e,n,z,f)
 AND (model<>'hailuo-02-kie' OR a='16:9'))
$fn$;
REVOKE ALL ON FUNCTION private.mv716_tuple(text,text,text,integer,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.mv716_payload(m text,a text,l text,t text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE spec record; p text:=l||E'\n'||t; fields jsonb;
 ws text:=U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
 SELECT * INTO spec FROM private.mv716_models() WHERE model=m;
 IF NOT FOUND OR p IS NULL OR a IS NULL OR a NOT IN ('16:9','9:16') OR btrim(l,ws)='' OR btrim(t,ws)=''
 OR length(l)>200 OR length(t)>800 OR p COLLATE "C" ~ U&'[\0001-\0009\000B-\001F\007F-\009F\2028\2029]'
 OR length(p)+length(regexp_replace(p COLLATE "C",U&'[\0001-\FFFF]','','g'))>spec.cap THEN RETURN NULL; END IF;
 IF m='hailuo-02-kie' THEN
  IF a<>'16:9' THEN RETURN NULL; END IF;
  fields:=jsonb_build_object('duration','6','nsfw_checker',true);
 ELSIF m='wan-2.5-kie' THEN
  fields:=jsonb_build_object('duration','5','aspect_ratio',a,'resolution',spec.clip,'nsfw_checker',true);
 ELSIF m='kling-2.6-pro-kie' THEN
  IF btrim(p,ws)<>p THEN RETURN NULL; END IF;
  fields:=jsonb_build_object('mode','pro','duration',spec.seconds,'aspect_ratio',a,'audio',false);
 ELSE
  fields:=jsonb_build_object('duration',spec.seconds,'resolution',spec.clip,'aspect_ratio',a)
    ||CASE m WHEN 'seedance-2.0-fast' THEN '{"audio":true}'::jsonb WHEN 'magi-2' THEN '{"generate_audio":true}'::jsonb ELSE '{}'::jsonb END;
 END IF;
 RETURN jsonb_build_object('model',split_part(spec.endpoint,':',2),'input',fields||jsonb_build_object('prompt',p));
END
$fn$;
REVOKE ALL ON FUNCTION private.mv716_payload(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_cuts_valid(p_cuts integer[], p_length_seconds integer, p_span integer)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE SECURITY DEFINER
 SET search_path = ''
AS $function$
 SELECT p_cuts IS NULL OR (p_length_seconds IS NOT NULL AND (p_length_seconds+p_span-1)/p_span>=2
  AND coalesce(array_ndims(p_cuts),1)=1 AND cardinality(p_cuts)=(p_length_seconds+p_span-1)/p_span-1
  AND NOT EXISTS(SELECT 1 FROM unnest(p_cuts) c WHERE c IS NULL)
  AND NOT EXISTS(SELECT 1 FROM (SELECT e::bigint-lag(e) OVER (ORDER BY i) AS gap FROM unnest(ARRAY[0]||p_cuts||ARRAY[p_length_seconds*1000])
   WITH ORDINALITY x(e,i)) g WHERE g.gap IS NOT NULL AND g.gap NOT BETWEEN 2000 AND 1000*p_span));
$function$;
REVOKE ALL ON FUNCTION private.music_video_cuts_valid(integer[],integer,integer) FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.music_video_quotes DROP CONSTRAINT music_video_quotes_check;
ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_check CHECK (jsonb_typeof(shot_prompts)='array' AND jsonb_array_length(shot_prompts)=(length_seconds+shot_seconds-1)/shot_seconds);

ALTER TABLE public.music_video_quotes DROP CONSTRAINT music_video_quotes_cuts_check;
ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_cuts_check CHECK (private.music_video_cuts_valid(cuts_ms,length_seconds,shot_seconds));

ALTER TABLE public.music_video_quotes DROP CONSTRAINT music_video_quotes_total_check;
ALTER TABLE public.music_video_quotes ADD CONSTRAINT music_video_quotes_total_check CHECK (total_credits=shot_credits::bigint*CASE WHEN redo_of_request_id IS NULL THEN jsonb_array_length(shot_prompts) ELSE cardinality(redo_ordinals) END+join_credits);

ALTER TABLE public.music_video_quotes ADD CONSTRAINT mv716_terms CHECK (private.mv716_tuple(shot_model_id,supplier,shot_endpoint,shot_seconds,clip_size,finishing,aspect)
 AND ((contract_version=0 AND shot_model_id='veo-3.1-lite-kie' AND assembly_price IS NULL AND finish_price IS NULL)
 OR (contract_version=1 AND assembly_price IS NOT NULL AND finish_price IS NOT NULL AND assembly_price>0
 AND CASE WHEN finishing='assembly' THEN finish_price=0 ELSE finish_price>0 END AND assembly_price::bigint+finish_price=join_credits)));

ALTER TABLE public.music_video_shots DROP CONSTRAINT music_video_shots_ordinal_check;
ALTER TABLE public.music_video_shots ADD CONSTRAINT music_video_shots_ordinal_check CHECK (ordinal BETWEEN 1 AND 6);

ALTER TABLE public.music_video_reused_shots DROP CONSTRAINT music_video_reused_shots_ordinal_check;
ALTER TABLE public.music_video_reused_shots ADD CONSTRAINT music_video_reused_shots_ordinal_check CHECK (ordinal BETWEEN 1 AND 6);

CREATE OR REPLACE FUNCTION private.mv716_endpoint(e text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
SELECT EXISTS(SELECT FROM private.mv716_models() WHERE endpoint=e)
$fn$;
REVOKE ALL ON FUNCTION private.mv716_endpoint(text) FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.music_video_dispatch DROP CONSTRAINT music_video_dispatch_endpoint_check;
ALTER TABLE public.music_video_dispatch ADD CONSTRAINT music_video_dispatch_endpoint_check CHECK (private.mv716_endpoint(endpoint));

CREATE OR REPLACE FUNCTION private.mv716_price(m text,res text,span integer,owner_id uuid,src uuid)
RETURNS TABLE(unit integer,assembly integer,finish integer) LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE spec record; render public.model_catalog%ROWTYPE; billing numeric; oldq public.music_video_quotes%ROWTYPE; req public.music_video_requests%ROWTYPE;
BEGIN
 SELECT * INTO spec FROM private.mv716_models() WHERE model=m;
 IF NOT FOUND THEN RETURN; END IF;
 PERFORM id FROM public.model_catalog WHERE id IN (m,'editor-server-render',CASE WHEN spec.mode='lip_sync' THEN 'latentsync' END) ORDER BY id FOR SHARE;
 SELECT credits_5s INTO unit FROM public.model_catalog WHERE id=m AND active AND provider=spec.supplier AND provider_endpoint=spec.endpoint AND cost_unit=spec.basis AND credits_5s>0;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO render FROM public.model_catalog WHERE id='editor-server-render' AND active AND provider='concat-render' AND provider_endpoint='concat-render:v1' AND cost_unit='per_second' AND credits_5s>0;
 IF NOT FOUND OR jsonb_typeof(render.editor_render_rates->res->'billing_seconds') IS DISTINCT FROM 'number'
 OR (render.editor_render_rates->res->>'billing_seconds')::numeric<=0 THEN RETURN; END IF;
 IF jsonb_typeof(render.editor_render_rates->(CASE WHEN spec.mode='lip_sync' THEN '720p' ELSE res END)->'billing_seconds') IS DISTINCT FROM 'number' THEN RETURN; END IF;
 billing:=(render.editor_render_rates->(CASE WHEN spec.mode='lip_sync' THEN '720p' ELSE res END)->>'billing_seconds')::numeric;
 IF billing IS NULL OR billing<=0 OR ceil(render.credits_5s::numeric*span/billing)>2147483647 THEN RETURN; END IF;
 assembly:=private.editor_render_credits(render.credits_5s,span,billing);
 finish:=CASE WHEN spec.mode='lip_sync' THEN private.music_video_lip_sync_price() ELSE 0 END;
 IF assembly IS NULL OR assembly<=0 OR finish IS NULL THEN RETURN; END IF;
 IF src IS NOT NULL THEN
  SELECT * INTO req FROM public.music_video_requests WHERE id=src AND user_id=owner_id FOR SHARE;
  SELECT * INTO oldq FROM public.music_video_quotes WHERE id=req.quote_id AND user_id=owner_id AND shot_model_id=m AND resolution=res AND length_seconds=span FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;
  unit:=oldq.shot_credits;
  SELECT j.credits INTO assembly FROM public.jobs j WHERE j.id=req.join_job_id AND j.user_id=owner_id AND j.model_id='editor-server-render'
   AND j.credits=(SELECT -sum(delta) FROM public.ledger_entries WHERE job_id=j.id AND user_id=owner_id AND delta<0);
  IF spec.mode='lip_sync' THEN
   SELECT j.credits INTO finish FROM public.jobs j WHERE j.id=req.lip_sync_job_id AND j.user_id=owner_id AND j.model_id='latentsync'
    AND j.credits=(SELECT -sum(delta) FROM public.ledger_entries WHERE job_id=j.id AND user_id=owner_id AND delta<0);
  END IF;
  IF assembly IS NULL OR finish IS NULL OR assembly::bigint+finish<>oldq.join_credits
   OR (oldq.contract_version=1 AND (assembly,finish) IS DISTINCT FROM (oldq.assembly_price,oldq.finish_price)) THEN RETURN; END IF;
 END IF;
 IF assembly::bigint+finish<=2147483647 THEN RETURN NEXT; END IF;
END
$fn$;
REVOKE ALL ON FUNCTION private.mv716_price(text,text,integer,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id text, p_version_id uuid, p_song_duration_ms bigint, p_start_ms bigint, p_length_seconds integer, p_aspect text, p_resolution text, p_look text, p_shot_prompts jsonb, p_source uuid, p_ordinals integer[], p_cuts_ms integer[], p_captions jsonb, p_caption_style text, p_model text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE spec record; assembly integer; finish integer; u UUID; q public.music_video_quotes%ROWTYPE; shot INTEGER; joining INTEGER; n INTEGER;
 v_balance INTEGER; recent INTEGER; retry INTEGER; lines JSONB;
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
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u,p_version_id)) THEN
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
 INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,resolution,look,shot_prompts,
  contract_version,shot_seconds,supplier,shot_endpoint,clip_size,finishing,assembly_price,finish_price,shot_model_id,shot_credits,join_credits,total_credits,redo_of_request_id,redo_ordinals,cuts_ms,captions,caption_style)
 VALUES(u,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,1,spec.seconds,spec.supplier,spec.endpoint,spec.clip,spec.mode,assembly,finish,p_model,shot,joining,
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

CREATE OR REPLACE FUNCTION private.music_video_make_quote(p_auth_id text, p_version_id uuid, p_song_duration_ms bigint, p_start_ms bigint, p_length_seconds integer, p_aspect text, p_resolution text, p_look text, p_shot_prompts jsonb, p_source uuid, p_ordinals integer[], p_cuts_ms integer[], p_captions jsonb, p_caption_style text)
 RETURNS jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,p_source,p_ordinals,p_cuts_ms,p_captions,p_caption_style,coalesce((SELECT q.shot_model_id FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id WHERE r.id=p_source),'veo-3.1-lite-kie'))
$fn$;
REVOKE ALL ON FUNCTION private.music_video_make_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,uuid,integer[],integer[],jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id text, p_version_id uuid, p_song_duration_ms bigint, p_start_ms bigint, p_length_seconds integer, p_aspect text, p_resolution text, p_look text, p_shot_prompts jsonb, p_shot_model_id text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,NULL,'{}',NULL,NULL,NULL,p_shot_model_id);
$function$;
REVOKE ALL ON FUNCTION public.music_video_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,text) TO service_role;

CREATE OR REPLACE FUNCTION public.music_video_quote(p_auth_id text, p_version_id uuid, p_song_duration_ms bigint, p_start_ms bigint, p_length_seconds integer, p_aspect text, p_resolution text, p_look text, p_shot_prompts jsonb, p_cuts_ms integer[], p_captions jsonb, p_caption_style text, p_shot_model_id text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
 SELECT private.music_video_make_quote(p_auth_id,p_version_id,p_song_duration_ms,p_start_ms,p_length_seconds,p_aspect,p_resolution,p_look,p_shot_prompts,NULL,'{}',p_cuts_ms,p_captions,p_caption_style,p_shot_model_id);
$function$;
REVOKE ALL ON FUNCTION public.music_video_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,integer[],jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,integer[],jsonb,text,text) TO service_role;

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
 RETURN private.music_video_make_quote(p_auth_id,source.song_version_id,source.song_duration_ms,source.start_ms,
  source.length_seconds,source.aspect,source.resolution,look_text,prompts,p_request_id,ARRAY(SELECT x FROM unnest(p_ordinals) x ORDER BY x),
  source.cuts_ms,source.captions,CASE WHEN source.captions IS NULL THEN NULL ELSE source.caption_style END);
END $function$;
REVOKE ALL ON FUNCTION public.music_video_redo_quote(text,uuid,integer[],jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_redo_quote(text,uuid,integer[],jsonb) TO service_role;

CREATE OR REPLACE FUNCTION private.mv716_final(r public.music_video_requests)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT CASE WHEN q.finishing='assembly' THEN r.join_job_id ELSE r.lip_sync_job_id END
 FROM public.music_video_quotes q WHERE q.id=r.quote_id AND q.user_id=r.user_id
$fn$;
REVOKE ALL ON FUNCTION private.mv716_final(public.music_video_requests) FROM PUBLIC,anon,authenticated,service_role;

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
 IF NOT EXISTS(SELECT 1 FROM private.music_video_song(u.id,q.song_version_id)) THEN RETURN jsonb_build_object('ok',false,'code','SONG_NOT_ELIGIBLE'); END IF;
 IF q.redo_of_request_id IS NOT NULL AND NOT EXISTS(
 SELECT FROM public.music_video_requests src JOIN public.music_video_quotes original ON original.id=src.quote_id
 WHERE src.id=q.redo_of_request_id AND src.user_id=u.id AND original.user_id=u.id
 AND (original.song_version_id,original.song_duration_ms,CASE WHEN original.captions IS NULL THEN NULL ELSE original.caption_style END,original.start_ms,original.length_seconds,original.aspect,original.resolution,original.cuts_ms,original.captions,original.shot_model_id)
 IS NOT DISTINCT FROM (q.song_version_id,q.song_duration_ms,q.caption_style,q.start_ms,q.length_seconds,q.aspect,q.resolution,q.cuts_ms,q.captions,q.shot_model_id)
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

CREATE OR REPLACE FUNCTION private.music_video_job_settled()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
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
 IF r.status IN ('debited','joining') AND r.join_job_id IS NOT NULL AND private.mv716_final(r) IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.jobs j WHERE
  (j.id IN (r.join_job_id,r.lip_sync_job_id) OR j.id IN (SELECT job_id FROM public.music_video_shots WHERE request_id=r.id))
  AND j.state NOT IN ('STORED','REFUNDED')) THEN
  UPDATE public.music_video_requests SET status=CASE WHEN (SELECT state FROM public.jobs WHERE id=private.mv716_final(r))='STORED' THEN 'stored' ELSE 'failed' END,
   updated_at=now() WHERE id=r.id;
 END IF;
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION private.music_video_job_settled() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_video_view(p_request uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path = ''
AS $function$
 WITH lines AS (
  SELECT own.kind,own.ordinal,own.place,own.job_id,l.delta,l.created_at
  FROM (SELECT 'shot' AS kind,s.ordinal,s.ordinal AS place,s.job_id FROM public.music_video_shots s WHERE s.request_id=p_request
   UNION ALL SELECT 'join',NULL,(SELECT jsonb_array_length(m.shot_prompts)+1 FROM public.music_video_quotes m WHERE m.id=r.quote_id),r.join_job_id FROM public.music_video_requests r WHERE r.id=p_request
   UNION ALL SELECT 'join',NULL,(SELECT jsonb_array_length(m.shot_prompts)+1 FROM public.music_video_quotes m WHERE m.id=r.quote_id),r.lip_sync_job_id FROM public.music_video_requests r WHERE r.id=p_request) own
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
 JOIN public.jobs assembly ON assembly.id=r.join_job_id JOIN public.jobs finished ON finished.id=private.mv716_final(r) WHERE r.id=p_request;
$function$;
REVOKE ALL ON FUNCTION private.music_video_view(uuid) FROM PUBLIC,anon,authenticated,service_role;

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
 CROSS JOIN LATERAL private.music_video_song(r.user_id,q.song_version_id) song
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

CREATE OR REPLACE FUNCTION public.music_video_start_join(p_join_job_id uuid, p_document jsonb, p_seconds numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE target integer; span bigint; song bigint; answer jsonb; r public.music_video_requests%ROWTYPE; j public.jobs%ROWTYPE; source JSONB; output_id UUID; output_key TEXT;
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
 OR p_seconds<=0 OR p_seconds>(source->>'length_seconds')::numeric OR (NOT source?'shot_seconds' AND p_seconds<(source->>'length_seconds')::numeric-1)
 OR p_document#>>'{canvas,frame_rate}' IS DISTINCT FROM '30'
 OR p_document#>>'{canvas,aspect_ratio}' IS DISTINCT FROM source->>'aspect' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_RENDER'); END IF;
 IF source?'shot_seconds' THEN
  target:=(source->>'length_seconds')::integer*30;
  IF p_document#>'{timeline,fps}' IS DISTINCT FROM '30'::jsonb OR jsonb_typeof(p_document#>'{timeline,video}') IS DISTINCT FROM 'array'
   OR jsonb_typeof(p_document#>'{timeline,audio}') IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_RENDER'); END IF;
  IF jsonb_array_length(p_document#>'{timeline,audio}')<>1
   OR jsonb_array_length(p_document#>'{timeline,video}')>jsonb_array_length(source->'shots')
   OR p_document#>'{timeline,audio,0,start}' IS DISTINCT FROM '0'::jsonb
   OR p_document#>'{timeline,audio,0,volume}' IS DISTINCT FROM '1'::jsonb
   OR p_document#>'{timeline,audio,0,in}' IS DISTINCT FROM to_jsonb(floor((source->>'start_ms')::numeric*30/1000))
   OR p_document#>>'{timeline,audio,0,mediaId}' IS DISTINCT FROM 'j-'||(source#>>'{song,job_id}')
   OR EXISTS(SELECT FROM jsonb_array_elements((p_document#>'{timeline,video}')||(p_document#>'{timeline,audio}')) x
     WHERE jsonb_typeof(x->'len') IS DISTINCT FROM 'number' OR x->>'len' !~ '^[1-9][0-9]{0,3}$')
   OR EXISTS(SELECT FROM jsonb_array_elements(p_document#>'{timeline,video}') WITH ORDINALITY v(x,i)
     WHERE x->'transition' IS DISTINCT FROM '0'::jsonb OR x->'in' IS DISTINCT FROM '0'::jsonb OR x->'volume' IS DISTINCT FROM '0'::jsonb OR x->>'mediaId' IS DISTINCT FROM 'j-'||(source->'shots'->(i::int-1)->>'job_id')
      OR (x->>'len')::numeric>(source->>'shot_seconds')::integer*30)
  THEN RETURN jsonb_build_object('ok',false,'code','INVALID_RENDER'); END IF;
  SELECT sum((v->>'len')::integer) INTO span FROM jsonb_array_elements(p_document#>'{timeline,video}') v;
  song:=(p_document#>>'{timeline,audio,0,len}')::integer;
  IF span IS NULL OR span>target OR song>target THEN RETURN jsonb_build_object('ok',false,'code','INVALID_RENDER'); END IF;
  IF span<target OR song<target OR p_seconds*30<target THEN
   answer:=private.music_video_refund_join(j.id,'music_video_shots_too_short','refund:music_video_join_unrenderable');
   IF answer->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MUSIC_VIDEO_JOIN_REFUND_FAILED'; END IF;
   RETURN jsonb_build_object('ok',false,'code','JOIN_TOO_SHORT','terminal',true);
  END IF;
 END IF;
 IF NOT private.editor_render_capacity(r.user_id,(source->>'auth_id')::uuid,52428800,j.id) THEN
  RETURN jsonb_build_object('ok',false,'code','RENDER_LIMIT'); END IF;
 output_id:=coalesce((j.inputs->>'output_id')::uuid,gen_random_uuid());
 output_key:=coalesce(j.editor_render_output_key,'editor-renders/'||lower(source->>'auth_id')||'/'||output_id::text||'.mp4');
 IF r.created_at<=clock_timestamp()-interval '90 minutes' THEN RETURN jsonb_build_object('ok',false,'code','JOIN_EXPIRED'); END IF;
 UPDATE public.jobs SET inputs=jsonb_build_object('kind','editor-render','music_video',true,'document',p_document,
  'resolution',source->>'resolution','seconds',p_seconds,'prompt','Music video','output_id',output_id,'output_key',output_key)
  ||CASE WHEN r.lip_sync_job_id IS NULL THEN '{}'::jsonb ELSE '{"visibility":"internal"}'::jsonb END,
  editor_render_output_key=output_key,editor_render_started_at=clock_timestamp(),editor_render_upload_grants=0,
  editor_render_upload_expires_at=NULL,editor_render_unknown_at=NULL,editor_render_last_callback_at=NULL WHERE id=j.id;
 IF public.job_submitted(j.id,'concat-render','er_'||j.id::text)->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EDITOR_SUBMIT_FAILED'; END IF;
 UPDATE public.music_video_requests SET status='joining',join_started_at=clock_timestamp(),join_retry_at=NULL,updated_at=now() WHERE id=r.id;
 RETURN jsonb_build_object('ok',true,'job_id',j.id);
END $function$;
REVOKE ALL ON FUNCTION public.music_video_start_join(uuid,jsonb,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.music_video_start_join(uuid,jsonb,numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_server_render(p_job_id uuid, p_size bigint, p_sha256 text, p_width integer, p_height integer, p_seconds numeric, p_frame_rate integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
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
 IF EXISTS(SELECT FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 WHERE r.join_job_id=j.id AND q.contract_version=1 AND (p_seconds IS DISTINCT FROM q.length_seconds::numeric OR p_frame_rate<>30))
 THEN RETURN public.fail_server_render(j.id,'render_invalid'); END IF;
 IF NOT private.editor_render_capacity(u.id,u.auth_id::uuid,p_size,j.id) THEN RETURN public.fail_server_render(j.id,'render_limit'); END IF;
 rid:=(j.inputs->>'output_id')::uuid;
 result:=public.job_stored(j.provider_job_id,'concat-render',j.inputs->>'output_key','video/mp4',p_size,p_sha256);
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EDITOR_SETTLEMENT_FAILED'; END IF;
 a:=(result->>'asset_id')::uuid;
 INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key,state,width,height,seconds,frame_rate,inspected_at,expires_at,source_job_id,asset_id,music_video_join)
 VALUES(rid,u.auth_id::uuid,j.inputs->>'prompt',j.inputs->>'output_key',p_sha256,p_size,'server-'||j.id::text,'stored',p_width,p_height,p_seconds,p_frame_rate,now(),now()+interval '90 days',j.id,a,private.music_video_join_job(j.id));
 UPDATE public.assets SET expires_at=(SELECT expires_at FROM public.editor_library_renders WHERE id=rid) WHERE id=a;
 RETURN jsonb_build_object('ok',true,'state','STORED','render_id',rid,'idempotent',false);
END $function$;
REVOKE ALL ON FUNCTION public.finalize_server_render(uuid,bigint,text,integer,integer,numeric,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.finalize_server_render(uuid,bigint,text,integer,integer,numeric,integer) TO service_role;

CREATE OR REPLACE FUNCTION private.mv716_claim(p_supplier text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE jid UUID; d public.music_video_dispatch%ROWTYPE;
BEGIN
 SELECT j.id INTO jid FROM public.jobs j JOIN public.music_video_dispatch pending ON pending.job_id=j.id
 JOIN public.music_video_shots s ON s.job_id=j.id JOIN public.music_video_requests r ON r.id=s.request_id
 WHERE j.state='DEBITED' AND j.provider_job_id IS NULL AND r.status IN ('debited','joining')
 AND split_part(pending.endpoint,':',1)=CASE p_supplier WHEN 'kie' THEN 'market' ELSE 'crun' END AND pending.state='READY' AND (pending.retry_at IS NULL OR pending.retry_at<=statement_timestamp())
 AND pending.created_at>statement_timestamp()-interval '20 minutes' AND pending.attempt_count<5
 ORDER BY pending.created_at,pending.job_id LIMIT 1 FOR UPDATE OF j SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO d FROM public.music_video_dispatch WHERE job_id=jid FOR UPDATE;
 -- Recheck after the job lock: cancel and evidence writers use that same fence.
 IF d.state<>'READY' OR d.created_at<=statement_timestamp()-interval '20 minutes' OR d.attempt_count>=5
 OR d.retry_at>statement_timestamp() OR NOT EXISTS(SELECT 1 FROM public.music_video_shots s
 JOIN public.music_video_requests r ON r.id=s.request_id WHERE s.job_id=jid AND r.status IN ('debited','joining')) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT FROM public.music_video_shots s JOIN public.music_video_requests r ON r.id=s.request_id
 JOIN public.music_video_quotes q ON q.id=r.quote_id JOIN public.jobs j ON j.id=s.job_id
 JOIN public.provider_spend_reservations v ON v.user_id=j.user_id AND v.effect_key=j.idempotency_key AND v.provider=q.supplier AND v.model_id=j.model_id
 WHERE j.id=jid AND j.user_id=r.user_id AND q.user_id=r.user_id AND j.model_id=q.shot_model_id
 AND q.supplier=p_supplier AND d.endpoint=q.shot_endpoint AND d.payload=private.mv716_payload(q.shot_model_id,q.aspect,q.look,q.shot_prompts->>(s.ordinal-1)))
 THEN RETURN jsonb_build_object('held',true); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.provider_spend_provider_policy WHERE provider=p_supplier AND admission_open)
 OR EXISTS(SELECT 1 FROM public.model_routes WHERE supplier=p_supplier AND endpoint=d.endpoint AND breaker_opened_at IS NOT NULL)
 THEN RETURN jsonb_build_object('held',true); END IF;
 UPDATE public.music_video_dispatch SET state='STARTED',attempt_token=gen_random_uuid(),started_at=statement_timestamp(),
 retry_at=NULL,resolved_at=NULL,failure_code=NULL,recovery_checked_at=NULL,updated_at=statement_timestamp()
 WHERE job_id=jid RETURNING * INTO d;
 RETURN jsonb_build_object('job_id',jid,'attempt_token',d.attempt_token,'endpoint',d.endpoint,'payload',d.payload,'attempt_count',d.attempt_count);
END $function$;
REVOKE ALL ON FUNCTION private.mv716_claim(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.claim_music_video_dispatch()
 RETURNS jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT private.mv716_claim('crun')
$fn$;
REVOKE ALL ON FUNCTION public.claim_music_video_dispatch() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.claim_music_video_dispatch() TO service_role;

CREATE OR REPLACE FUNCTION public.claim_music_video_kie_dispatch()
 RETURNS jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT private.mv716_claim('kie')
$fn$;
REVOKE ALL ON FUNCTION public.claim_music_video_kie_dispatch() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.claim_music_video_kie_dispatch() TO service_role;

CREATE OR REPLACE FUNCTION public.recover_music_video_dispatch(p_limit integer DEFAULT 25)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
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
     r:=public.job_submitted(jid,CASE WHEN d.endpoint LIKE 'market:%' THEN 'kie' ELSE 'crun' END,d.provider_job_id);
     IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video projection refused'; END IF;
     UPDATE public.jobs SET error_code=NULL WHERE id=jid AND error_code='provider_outcome_unknown';
    ELSIF j.provider_job_id IS DISTINCT FROM d.provider_job_id THEN RAISE EXCEPTION 'music video handle conflict'; END IF;
    UPDATE public.music_video_dispatch SET projected_at=statement_timestamp() WHERE job_id=jid;
   ELSIF d.state='REJECTED' OR (d.state='READY' AND (cancelled OR d.attempt_count>=5 OR d.created_at<=statement_timestamp()-interval '20 minutes')) THEN
    code:=CASE WHEN cancelled AND d.state='READY' THEN 'user_cancelled'
     WHEN d.state='REJECTED' THEN coalesce(d.failure_code,'provider_submit_failed')
     WHEN d.attempt_count>=5 THEN 'supplier_busy' ELSE 'supplier_unavailable' END;
    PERFORM private.refund_music_video_dispatch(jid,code,CASE WHEN code='user_cancelled' THEN 'refund:user_cancelled' ELSE CASE WHEN d.endpoint LIKE 'market:%' THEN 'refund:kie_submit_rejected' ELSE 'refund:crun_submit_rejected' END END);
   END IF;
  EXCEPTION WHEN OTHERS THEN failed:=failed+1; row_failed:=true; END;
  -- A broken row must not consume every minute's recovery batch, including cancelled READY rows.
  UPDATE public.music_video_dispatch SET recovery_checked_at=statement_timestamp()+CASE WHEN row_failed THEN interval '10 minutes' ELSE interval '0' END,
   updated_at=statement_timestamp() WHERE job_id=jid;
  processed:=processed+1;
 END LOOP;
 RETURN jsonb_build_object('ok',failed=0,'processed',processed,'failed',failed);
END $function$;
REVOKE ALL ON FUNCTION public.recover_music_video_dispatch(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.recover_music_video_dispatch(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.reconcile_music_video_dispatch_unknown(p_job_id uuid, p_attempt_token uuid, p_outcome text, p_provider_job_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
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
  r:=public.job_submitted(p_job_id,CASE WHEN d.endpoint LIKE 'market:%' THEN 'kie' ELSE 'crun' END,p_provider_job_id);
  IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video reconcile projection refused'; END IF;
  UPDATE public.jobs SET error_code=NULL WHERE id=p_job_id;
  UPDATE public.music_video_dispatch SET projected_at=statement_timestamp() WHERE job_id=p_job_id;
 ELSE
  UPDATE public.jobs SET error_code='provider_submit_failed',updated_at=statement_timestamp() WHERE id=p_job_id;
  r:=public.ledger_refund(p_job_id,j.user_id,j.credits,CASE WHEN d.endpoint LIKE 'market:%' THEN 'refund:kie_unknown_reconciled' ELSE 'refund:crun_unknown_reconciled' END);
  IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'music video reconcile refund refused'; END IF;
  UPDATE public.music_video_dispatch SET state='CLOSED',failure_code='provider_submit_failed',resolved_at=statement_timestamp(),projected_at=statement_timestamp()
   WHERE job_id=p_job_id;
 END IF;
 RETURN jsonb_build_object('ok',true,'idempotent',false);
END $function$;
REVOKE ALL ON FUNCTION public.reconcile_music_video_dispatch_unknown(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_music_video_dispatch_unknown(uuid,uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION private.mv716_integrity()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rid uuid; req public.music_video_requests%ROWTYPE; q public.music_video_quotes%ROWTYPE;
BEGIN
 FOR rid IN SELECT DISTINCT x FROM unnest(ARRAY[
 coalesce(to_jsonb(NEW)->>'request_id',to_jsonb(NEW)->>'id')::uuid,
 coalesce(to_jsonb(OLD)->>'request_id',to_jsonb(OLD)->>'id')::uuid]) x WHERE x IS NOT NULL LOOP
  SELECT * INTO req FROM public.music_video_requests WHERE id=rid FOR UPDATE;
  IF NOT FOUND THEN CONTINUE; END IF;
  SELECT * INTO STRICT q FROM public.music_video_quotes WHERE id=req.quote_id AND user_id=req.user_id;
  IF q.contract_version=0 THEN CONTINUE; END IF;
  IF req.join_job_id IS NULL OR NOT EXISTS(SELECT FROM public.jobs WHERE id=req.join_job_id AND user_id=req.user_id AND model_id='editor-server-render')
   OR (req.lip_sync_job_id IS NOT NULL AND NOT EXISTS(SELECT FROM public.jobs WHERE id=req.lip_sync_job_id AND user_id=req.user_id AND model_id='latentsync'))
   OR (req.lip_sync_job_id IS NULL)<>(q.finishing='assembly')
   OR (SELECT array_agg(ordinal ORDER BY ordinal) FROM private.music_video_request_shots(rid))
    IS DISTINCT FROM ARRAY(SELECT generate_series(1,jsonb_array_length(q.shot_prompts)))
   OR EXISTS(SELECT FROM private.music_video_request_shots(rid) s JOIN public.jobs j ON j.id=s.job_id
    WHERE j.user_id<>req.user_id OR j.model_id<>q.shot_model_id OR s.reused<>(q.redo_of_request_id IS NOT NULL AND NOT s.ordinal=ANY(q.redo_ordinals))
    OR (s.reused AND NOT EXISTS(SELECT FROM private.music_video_request_shots(q.redo_of_request_id) orig WHERE orig.ordinal=s.ordinal AND orig.job_id=s.job_id)))
  THEN RAISE EXCEPTION 'MV716_INCOMPLETE_ORDER'; END IF;
 END LOOP;
 RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION private.mv716_integrity() FROM PUBLIC,anon,authenticated,service_role;

CREATE CONSTRAINT TRIGGER mv716_positions AFTER INSERT OR UPDATE OR DELETE ON public.music_video_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.mv716_integrity();

CREATE CONSTRAINT TRIGGER mv716_positions AFTER INSERT OR UPDATE OR DELETE ON public.music_video_shots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.mv716_integrity();

CREATE CONSTRAINT TRIGGER mv716_positions AFTER INSERT OR UPDATE OR DELETE ON public.music_video_reused_shots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.mv716_integrity();

CREATE OR REPLACE FUNCTION private.mv716_new_quote()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF NEW.contract_version IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'MV716_VERSION_REQUIRED'; END IF;
 RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION private.mv716_new_quote() FROM PUBLIC,anon,authenticated,service_role;

CREATE TRIGGER mv716_version BEFORE INSERT ON public.music_video_quotes FOR EACH ROW EXECUTE FUNCTION private.mv716_new_quote();
REVOKE EXECUTE ON FUNCTION private.music_video_song(uuid,uuid),private.music_video_prices(integer) FROM service_role;
END $install$;
DO $verify$
DECLARE fingerprint text;
BEGIN
 IF current_user IN ('anon','authenticated','service_role') OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
 OR EXISTS(SELECT FROM pg_proc p WHERE pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (strpos(p.proname,'music_video')>0 OR starts_with(p.proname,'mv716_') OR p.proname='finalize_server_render')
 AND (proowner<>current_user::regrole OR NOT prosecdef OR proconfig IS DISTINCT FROM ARRAY['search_path=""']
 OR has_function_privilege('service_role',p.oid,'EXECUTE')<>(pronamespace='public'::regnamespace)
 OR EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',proowner))) a WHERE a.grantee<>proowner AND
 (a.grantee<>'service_role'::regrole OR a.is_grantable))))
 THEN RAISE EXCEPTION '0716 owner or privilege drift'; END IF;
 SELECT (WITH rel AS (
 SELECT oid,relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace
 AND relname IN ('music_video_quotes','music_video_requests','music_video_shots','music_video_reused_shots','music_video_dispatch','music_video_lip_sync_dispatch')
), entries AS (
 -- Keep the original catalog encoding for this one expression. The second
 -- digest below binds the complete, unmodified submit body, including this edit.
 SELECT CASE WHEN p.oid=to_regprocedure('public.music_video_submit(text,uuid,text)')
 THEN replace(pg_get_functiondef(p.oid),
  'CASE WHEN original.captions IS NULL THEN NULL ELSE original.caption_style END','original.caption_style')
 ELSE pg_get_functiondef(p.oid) END AS item FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (strpos(p.proname,'music_video')>0 OR starts_with(p.proname,'mv716_') OR p.proname='finalize_server_render')
 UNION ALL SELECT relname||':'||relrowsecurity||':'||relforcerowsecurity FROM rel
 UNION ALL SELECT relname||':'||conname||':'||pg_get_constraintdef(t.oid)||':'||convalidated FROM rel JOIN pg_constraint t ON t.conrelid=rel.oid
 UNION ALL SELECT pg_get_triggerdef(t.oid)||':'||tgenabled::text FROM rel JOIN pg_trigger t ON t.tgrelid=rel.oid WHERE NOT tgisinternal
 UNION ALL SELECT relname||':'||attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull||':'||coalesce(pg_get_expr(adbin,adrelid),'')
 FROM rel JOIN pg_attribute a ON a.attrelid=rel.oid LEFT JOIN pg_attrdef x ON x.adrelid=rel.oid AND x.adnum=a.attnum WHERE attnum>0 AND NOT attisdropped
)
SELECT encode(sha256(convert_to(string_agg(item,E'\n' ORDER BY item COLLATE "C"),'UTF8')),'hex') FROM entries) INTO fingerprint;
 IF to_regprocedure('private.mv716_models()') IS NOT NULL THEN
  SELECT encode(sha256(convert_to(fingerprint||':'||encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),'UTF8')),'hex')
  INTO fingerprint FROM pg_proc p WHERE p.oid=to_regprocedure('public.music_video_submit(text,uuid,text)');
 END IF;
 IF fingerprint IS DISTINCT FROM '77f15e20ce06226fef9dc554d53f78cf03b3239d23c6d27f0517e7fbe8013d2c' THEN RAISE EXCEPTION '0716 definition drift %', fingerprint; END IF;
END $verify$;

NOTIFY pgrst,'reload schema';
COMMIT;
