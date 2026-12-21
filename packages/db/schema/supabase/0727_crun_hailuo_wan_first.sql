-- 0727 — MiniMax Hailuo 02 and Wan 2.5: Crun first, kie second (ADR-0256), Wan 2.5 at 180 credits per 5 s, and the
-- Music Video shot rows for both moved onto the Crun routes. Owner decision 2026-12-21, "Seedance now, rest next": this
-- is the "rest" after 0725 (Seedance 2.0 Photo). Hailuo stays at 47 credits. Wan rises from 93 to 180, which is
-- ceil(120 Crun credits x 1.5) (owner-approved). No paid run was made for this migration: it reuses the owner's probes.
--
-- Evidence (the owner's paid probes, 2026-12-21, one sample each, Crun task info read back after success):
--   minimax/hailuo-02: task 0a8eccfa-e695-42bb-adef-bcc2dc6056ae, success in 73 s, 30 credits = $0.1456,
--     768P 6 s, prompt_optimizer off; MP4 5.875 s, 1366x768, video only (kie's Hailuo has no sound either).
--   wan/2-5-preview-t2v: task e10f8672-7535-4dfe-a432-52cae13ef4ad, success in 94 s, 120 credits = $0.5825,
--     720P 16:9 5 s, prompt_extend off, single shot; MP4 5.042 s, 1280x720, video and audio tracks.
-- Cost at 206 Crun credits per $1 (0641). Floor at 3,245 micro-dollars a credit:
--   Hailuo  47 x 0.003245 = $0.1525 >= Crun $0.1456 and kie $0.1500.
--   Wan    180 x 0.003245 = $0.5841 >= Crun $0.5825 and kie $0.3000 (93 credits would be $0.3018, below Crun).
-- NOT established: what a 10 s Wan clip is charged (estimate-credits said 240; 2 x 180 still covers it), the charge in
-- Crun's own log, which model made each clip beyond Crun's model id and model_version, the frames (not viewed), and the
-- other aspect ratios. Hailuo and Wan are text only, so a Crun refusal can hop to the kie route (Failover canHop).
--
-- Music Video (0716, 0720): private.mv716_models() names the shot supplier and endpoint, and mv716_price() refuses a
-- quote unless the catalog row's first route matches it. So the two Music Video rows move to Crun here as well, with the
-- same lengths, sizes and prompt caps (Hailuo 6 s 768p 1500, landscape only; Wan 5 s 720p 800), and mv716_payload()
-- builds the Crun bodies that lib/crunVideoTwins.js builds. Orders already queued on kie keep going on kie ("keep", no
-- data deletion): their quote rows still carry supplier kie and the market endpoint, so
--   * private.mv727_kie_shots() lists the two retired kie rows, and the quote terms check (mv716_tuple) and the dispatch
--     endpoint check (mv716_endpoint) accept them, so those rows stay valid when they are updated;
--   * private.mv727_kie_payload() is the old kie body, and mv716_claim() compares a kie row against it, so a queued kie
--     shot is still claimed and sent by the Worker's kie lane (lib/musicVideoKie.js keeps both models);
--   * music_video_submit() refuses (PRICE_CHANGED) a quote whose terms are no longer sold, so an unsubmitted kie quote
--     (they expire after minutes) asks the customer to quote again instead of queueing a shot nobody claims.
-- A redo keeps its source order's shot price (0716 redo rule) only when the source was sold on today's supplier. A redo
-- of an order bought on kie before this migration runs on Crun, so mv716_price() charges at least today's price
-- (GREATEST of the two): Wan 180, not 93; Hailuo stays 47. The redo's quote stores Crun and that price, so a redo of a
-- redo cannot carry 93 either. The customer sees the price in the quote before paying.
--
-- ORDER: deploy the Worker with this PR FIRST, then apply this migration, and only after the landing film has been
-- rendered again on the Mac with Wan at 180 (app/veyrnox/_lib/film.js, RENDER PENDING). The Worker must know crun:minimax/hailuo-02 and
-- crun:wan/2-5-preview-t2v (packages/adapters/crun.js, lib/musicVideoDispatch.js) before the catalog and Music Video
-- rows point at them; the new Worker still serves the kie routes, so it is safe on the old schema. The margin-floor
-- trigger checks the catalog row when the reorder copies Crun's cost onto it, so the Wan price rises to 180 first.
-- Each statement names the exact rows and asserts the count. Idempotent. No DELETE. Existing jobs keep their debit.
-- Rollback: a forward migration with model_route_reorder (kie first) and 0720's mv716_models() rows (only once no open
-- Crun quote or queued Crun shot uses them); the Wan price is a separate owner decision.

BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_catalog.pg_advisory_xact_lock(716, 716);

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
SELECT v.model_id, 'crun', v.endpoint, v.cost, 'per_second', v.billing,
       (SELECT COALESCE(max(x.priority), 0) + 1 FROM public.model_routes x WHERE x.model_id = v.model_id),
       'standby', 'licensed_reseller'
  FROM (VALUES
        ('hailuo-02-kie', 'crun:minimax/hailuo-02', 0.1456, 6),
        ('wan-2.5-kie', 'crun:wan/2-5-preview-t2v', 0.5825, 5)) AS v(model_id, endpoint, cost, billing)
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE affected BIGINT; total BIGINT := 0;
BEGIN
    UPDATE public.model_routes
       SET parity_record = 'probe 2026-12-21 (owner): minimax/hailuo-02, task 0a8eccfa-e695-42bb-adef-bcc2dc6056ae success after 73 s, 30 credits ($0.1456); 768P 6 s; clip 5.875 s 1366x768, no audio; frames not viewed; one sample',
           state = 'active', updated_at = now()
     WHERE model_id = 'hailuo-02-kie' AND supplier = 'crun' AND endpoint = 'crun:minimax/hailuo-02'
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_second' AND billing_seconds = 6
       AND cost_per_unit = 0.1456 AND state IN ('standby', 'active');
    GET DIAGNOSTICS affected = ROW_COUNT; total := total + affected;
    UPDATE public.model_routes
       SET parity_record = 'probe 2026-12-21 (owner): wan/2-5-preview-t2v, task e10f8672-7535-4dfe-a432-52cae13ef4ad success after 94 s, 120 credits ($0.5825); 720P 16:9 5 s; clip 5.042 s 1280x720 with audio; frames not viewed; one sample',
           state = 'active', updated_at = now()
     WHERE model_id = 'wan-2.5-kie' AND supplier = 'crun' AND endpoint = 'crun:wan/2-5-preview-t2v'
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_second' AND billing_seconds = 5
       AND cost_per_unit = 0.5825 AND state IN ('standby', 'active');
    GET DIAGNOSTICS affected = ROW_COUNT; total := total + affected;
    IF total <> 2 THEN
        RAISE EXCEPTION 'Expected two Crun routes to prove and activate (Hailuo 02, Wan 2.5), updated %', total;
    END IF;
END $$;

-- Wan 2.5 at 180 credits per 5 s before Crun's $0.5825 reaches the catalog row.
DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog SET credits_5s = 180, updated_at = now()
     WHERE id = 'wan-2.5-kie' AND active AND credits_5s IN (93, 180)
       AND cost_unit = 'per_second' AND billing_seconds = 5
       AND ((provider = 'kie' AND provider_endpoint = 'market:wan/2-5-text-to-video' AND provider_cost_per_unit = 0.3000)
         OR (provider = 'crun' AND provider_endpoint = 'crun:wan/2-5-preview-t2v' AND provider_cost_per_unit = 0.5825));
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one active wan-2.5-kie row to price at 180 credits, updated %', affected;
    END IF;
END $$;

DO $$
DECLARE m text; res jsonb;
BEGIN
    FOREACH m IN ARRAY ARRAY['hailuo-02-kie', 'wan-2.5-kie'] LOOP
        IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = m AND provider <> 'crun') THEN
            SELECT public.model_route_reorder(
                m,
                (SELECT array_agg(id ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority)
                   FROM public.model_routes WHERE model_id = m AND state = 'active'),
                'Crun first, kie second, parity 2026-12-21 (0727)'
            ) INTO res;
            IF NOT COALESCE((res->>'ok')::boolean, false) THEN
                RAISE EXCEPTION 'Could not put Crun first for %: %', m, res;
            END IF;
        END IF;
    END LOOP;
END $$;

DO $$
DECLARE affected BIGINT;
BEGIN
    SELECT count(*) INTO affected FROM public.model_catalog
     WHERE active AND provider = 'crun' AND cost_unit = 'per_second'
       AND ((id = 'hailuo-02-kie' AND provider_endpoint = 'crun:minimax/hailuo-02'
             AND provider_cost_per_unit = 0.1456 AND billing_seconds = 6 AND credits_5s = 47)
         OR (id = 'wan-2.5-kie' AND provider_endpoint = 'crun:wan/2-5-preview-t2v'
             AND provider_cost_per_unit = 0.5825 AND billing_seconds = 5 AND credits_5s = 180));
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected Hailuo 02 (47) and Wan 2.5 (180) served by Crun, found % rows', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE state = 'active'
       AND ((model_id = 'hailuo-02-kie'
             AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:minimax/hailuo-02')
               OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:hailuo/02-text-to-video-standard' AND cost_per_unit = 0.1500)))
         OR (model_id = 'wan-2.5-kie'
             AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:wan/2-5-preview-t2v')
               OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:wan/2-5-text-to-video' AND cost_per_unit = 0.3000))));
    IF affected <> 4 THEN
        RAISE EXCEPTION 'Expected Crun first and kie second on Hailuo 02 and Wan 2.5, found % matching routes', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE model_id IN ('hailuo-02-kie', 'wan-2.5-kie') AND state = 'active';
    IF affected <> 4 THEN
        RAISE EXCEPTION 'Expected exactly two active routes on Hailuo 02 and on Wan 2.5, found %', affected;
    END IF;
END $$;

-- Music Video shot models. Function bodies below run with search_path='' and name every object.
SET LOCAL search_path = '';

DO $guard$
DECLARE listed text[]; row_list text := '';
BEGIN
    IF to_regprocedure('private.mv716_models()') IS NULL OR to_regprocedure('private.mv716_claim(text)') IS NULL
       OR to_regprocedure('public.music_video_submit(text,uuid,text)') IS NULL THEN
        RAISE EXCEPTION '0727 needs 0716 and 0720 (music video models) applied first';
    END IF;
    SELECT array_agg(m.model || '|' || m.supplier || '|' || m.endpoint || '|' || m.seconds || '|' || m.clip || '|'
                     || m.cap || '|' || m.mode || '|' || m.basis ORDER BY m.model COLLATE "C")
      INTO listed FROM private.mv716_models() m;
    IF listed IS DISTINCT FROM ARRAY[
        'hailuo-02-kie|kie|market:hailuo/02-text-to-video-standard|6|768p|1500|assembly|per_second',
        'kling-2.6-pro-kie|crun|crun:kling/v2-6|5|1080p|2500|assembly|per_second',
        'magi-2|crun|crun:sandai/magi-2-t2v|5|1080p|15000|assembly|per_generation',
        'seedance-2.0-fast|crun|crun:bytedance/seedance2-0-fast-t2v|5|720p|30000|assembly|per_generation',
        'veo-3.1-fast-kie|crun|crun:google/veo3-1-fast-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-kie|crun|crun:google/veo3-1-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-lite-kie|crun|crun:google/veo3-1-lite-t2v|8|720p|3500|lip_sync|per_generation',
        'wan-2.5-kie|kie|market:wan/2-5-text-to-video|5|720p|800|assembly|per_second']
       AND listed IS DISTINCT FROM ARRAY[
        'hailuo-02-kie|crun|crun:minimax/hailuo-02|6|768p|1500|assembly|per_second',
        'kling-2.6-pro-kie|crun|crun:kling/v2-6|5|1080p|2500|assembly|per_second',
        'magi-2|crun|crun:sandai/magi-2-t2v|5|1080p|15000|assembly|per_generation',
        'seedance-2.0-fast|crun|crun:bytedance/seedance2-0-fast-t2v|5|720p|30000|assembly|per_generation',
        'veo-3.1-fast-kie|crun|crun:google/veo3-1-fast-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-kie|crun|crun:google/veo3-1-t2v|8|720p|3500|lip_sync|per_generation',
        'veo-3.1-lite-kie|crun|crun:google/veo3-1-lite-t2v|8|720p|3500|lip_sync|per_generation',
        'wan-2.5-kie|crun|crun:wan/2-5-preview-t2v|5|720p|800|assembly|per_second'] THEN
        RAISE EXCEPTION '0727 music video model table drift: %', listed;
    END IF;
END $guard$;

CREATE OR REPLACE FUNCTION private.mv716_models()
RETURNS TABLE(model text,supplier text,endpoint text,seconds integer,clip text,cap integer,mode text,basis text) LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
 VALUES
 ('veo-3.1-lite-kie','crun','crun:google/veo3-1-lite-t2v',8,'720p',3500,'lip_sync','per_generation'),
 ('veo-3.1-fast-kie','crun','crun:google/veo3-1-fast-t2v',8,'720p',3500,'lip_sync','per_generation'),
 ('kling-2.6-pro-kie','crun','crun:kling/v2-6',5,'1080p',2500,'assembly','per_second'),
 ('seedance-2.0-fast','crun','crun:bytedance/seedance2-0-fast-t2v',5,'720p',30000,'assembly','per_generation'),
 ('magi-2','crun','crun:sandai/magi-2-t2v',5,'1080p',15000,'assembly','per_generation'),
 ('hailuo-02-kie','crun','crun:minimax/hailuo-02',6,'768p',1500,'assembly','per_second'),
 ('wan-2.5-kie','crun','crun:wan/2-5-preview-t2v',5,'720p',800,'assembly','per_second'),
 ('veo-3.1-kie','crun','crun:google/veo3-1-t2v',8,'720p',3500,'lip_sync','per_generation')
$fn$;
REVOKE ALL ON FUNCTION private.mv716_models() FROM PUBLIC,anon,authenticated,service_role;

-- The kie rows sold until this migration. Not sold any more; kept so queued orders and their history stay valid.
CREATE OR REPLACE FUNCTION private.mv727_kie_shots()
RETURNS TABLE(model text,supplier text,endpoint text,seconds integer,clip text,cap integer,mode text,basis text) LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
 VALUES
 ('hailuo-02-kie','kie','market:hailuo/02-text-to-video-standard',6,'768p',1500,'assembly','per_second'),
 ('wan-2.5-kie','kie','market:wan/2-5-text-to-video',5,'720p',800,'assembly','per_second')
$fn$;
REVOKE ALL ON FUNCTION private.mv727_kie_shots() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.mv716_tuple(m text,s text,e text,n integer,z text,f text,a text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT FROM (SELECT * FROM private.mv716_models() UNION ALL SELECT * FROM private.mv727_kie_shots()) x
 WHERE (model,supplier,endpoint,seconds,clip,mode)=(m,s,e,n,z,f) AND (model<>'hailuo-02-kie' OR a='16:9'))
$fn$;
REVOKE ALL ON FUNCTION private.mv716_tuple(text,text,text,integer,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.mv716_endpoint(e text)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
SELECT EXISTS(SELECT FROM private.mv716_models() WHERE endpoint=e) OR EXISTS(SELECT FROM private.mv727_kie_shots() WHERE endpoint=e)
$fn$;
REVOKE ALL ON FUNCTION private.mv716_endpoint(text) FROM PUBLIC,anon,authenticated,service_role;

-- The Crun bodies match lib/crunVideoTwins.js exactly (lib/musicVideoDispatch.js rebuilds them and refuses any drift).
-- That builder trims the prompt, so a prompt with outer spaces is refused here, as for Kling.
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
  IF a<>'16:9' OR btrim(p,ws)<>p THEN RETURN NULL; END IF;
  fields:=jsonb_build_object('duration',6,'resolution','768P','prompt_optimizer',false);
 ELSIF m='wan-2.5-kie' THEN
  IF btrim(p,ws)<>p THEN RETURN NULL; END IF;
  fields:=jsonb_build_object('duration',5,'resolution','720P','aspect_ratio',a,'prompt_extend',false,'shot_type','single');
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

-- The kie body exactly as 0716 built it, for shots queued on kie before this migration (mv716_claim compares against it).
CREATE OR REPLACE FUNCTION private.mv727_kie_payload(m text,a text,l text,t text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE spec record; p text:=l||E'\n'||t; fields jsonb;
 ws text:=U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
 SELECT * INTO spec FROM private.mv727_kie_shots() WHERE model=m;
 IF NOT FOUND OR p IS NULL OR a IS NULL OR a NOT IN ('16:9','9:16') OR btrim(l,ws)='' OR btrim(t,ws)=''
 OR length(l)>200 OR length(t)>800 OR p COLLATE "C" ~ U&'[\0001-\0009\000B-\001F\007F-\009F\2028\2029]'
 OR length(p)+length(regexp_replace(p COLLATE "C",U&'[\0001-\FFFF]','','g'))>spec.cap THEN RETURN NULL; END IF;
 IF m='hailuo-02-kie' THEN
  IF a<>'16:9' THEN RETURN NULL; END IF;
  fields:=jsonb_build_object('duration','6','nsfw_checker',true);
 ELSE
  fields:=jsonb_build_object('duration','5','aspect_ratio',a,'resolution',spec.clip,'nsfw_checker',true);
 END IF;
 RETURN jsonb_build_object('model',split_part(spec.endpoint,':',2),'input',fields||jsonb_build_object('prompt',p));
END
$fn$;
REVOKE ALL ON FUNCTION private.mv727_kie_payload(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- 0716 body, unchanged except the redo price when the source order was sold on another supplier.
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
  -- 0727: a redo keeps its source order's shot price only on the supplier that order was sold on. A source quote from
  -- another supplier (a kie Hailuo or Wan order from before 0727) pays at least today's price, and the redo's own quote
  -- then carries that price and today's supplier, so a redo of a redo cannot bring the old price back.
  unit:=CASE WHEN oldq.supplier IS DISTINCT FROM spec.supplier THEN GREATEST(oldq.shot_credits,unit) ELSE oldq.shot_credits END;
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

-- 0716 body, unchanged except the guard after the contract check.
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

-- 0716 body, unchanged except the payload compare for kie rows.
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
 AND q.supplier=p_supplier AND d.endpoint=q.shot_endpoint AND d.payload=CASE WHEN q.supplier='kie' THEN private.mv727_kie_payload(q.shot_model_id,q.aspect,q.look,q.shot_prompts->>(s.ordinal-1))
 ELSE private.mv716_payload(q.shot_model_id,q.aspect,q.look,q.shot_prompts->>(s.ordinal-1)) END)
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

DO $verify$
DECLARE fn text;
BEGIN
    IF (SELECT count(*) FROM private.mv716_models()) <> 8
       OR (SELECT count(*) FROM private.mv716_models() WHERE supplier <> 'crun') <> 0
       OR NOT EXISTS (SELECT 1 FROM private.mv716_models()
                       WHERE (model, supplier, endpoint, seconds, clip, cap, mode, basis)
                           = ('hailuo-02-kie', 'crun', 'crun:minimax/hailuo-02', 6, '768p', 1500, 'assembly', 'per_second'))
       OR NOT EXISTS (SELECT 1 FROM private.mv716_models()
                       WHERE (model, supplier, endpoint, seconds, clip, cap, mode, basis)
                           = ('wan-2.5-kie', 'crun', 'crun:wan/2-5-preview-t2v', 5, '720p', 800, 'assembly', 'per_second'))
       OR NOT private.mv716_tuple('wan-2.5-kie', 'kie', 'market:wan/2-5-text-to-video', 5, '720p', 'assembly', '9:16')
       OR NOT private.mv716_endpoint('market:hailuo/02-text-to-video-standard')
       OR private.mv716_payload('wan-2.5-kie', '9:16', 'look', 'shot')
          IS DISTINCT FROM '{"model":"wan/2-5-preview-t2v","input":{"duration":5,"resolution":"720P","aspect_ratio":"9:16","prompt_extend":false,"shot_type":"single","prompt":"look\nshot"}}'::jsonb
       OR private.mv716_payload('hailuo-02-kie', '16:9', 'look', 'shot')
          IS DISTINCT FROM '{"model":"minimax/hailuo-02","input":{"duration":6,"resolution":"768P","prompt_optimizer":false,"prompt":"look\nshot"}}'::jsonb
       OR private.mv727_kie_payload('wan-2.5-kie', '9:16', 'look', 'shot')
          IS DISTINCT FROM '{"model":"wan/2-5-text-to-video","input":{"duration":"5","aspect_ratio":"9:16","resolution":"720p","nsfw_checker":true,"prompt":"look\nshot"}}'::jsonb THEN
        RAISE EXCEPTION '0727 did not move the Hailuo 02 and Wan 2.5 music video shots to Crun';
    END IF;
    FOREACH fn IN ARRAY ARRAY['private.mv716_models()', 'private.mv727_kie_shots()',
        'private.mv716_tuple(text,text,text,integer,text,text,text)', 'private.mv716_endpoint(text)',
        'private.mv716_payload(text,text,text,text)', 'private.mv727_kie_payload(text,text,text,text)',
        'private.mv716_price(text,text,integer,uuid,uuid)', 'private.mv716_claim(text)',
        'public.music_video_submit(text,uuid,text)'] LOOP
        IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure(fn)
                   AND (NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
                        OR pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                           <> (fn = 'public.music_video_submit(text,uuid,text)')
                        OR pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')))
           OR to_regprocedure(fn) IS NULL THEN
            RAISE EXCEPTION '0727 music video function privilege drift: %', fn;
        END IF;
    END LOOP;
END $verify$;

NOTIFY pgrst, 'reload schema';
COMMIT;
