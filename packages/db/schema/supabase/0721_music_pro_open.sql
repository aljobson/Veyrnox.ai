-- 0721 — Music Pro (ace-step-1.5) needs no paid plan.
--
-- Owner decision, 21 Dec 2026: every Create model, Song included, must be one a user can choose; nothing is
-- unavailable. Music Pro was the only listed Song model and every quote and submit for it refused an account without a
-- paid plan or Music plan pass with PLAN_UNAVAILABLE. This removes that refusal from the four functions that create a
-- Song with Music Pro:
--   public.music_create_quote(TEXT,TEXT,TEXT,TEXT)      latest body 0591: the plan check now names only ace-step-loop
--   public.music_create_custom_quote(7 args)            latest body 0620: the plan check is removed (Music Pro only)
--   private.music_submit_pair_unbounded(TEXT,UUID,TEXT) latest body 0697: the plan check now names only ace-step-loop
--   private.music_submit_pair_daily(TEXT,UUID,TEXT)     latest body 0697: the plan check is removed (Suno offers only)
-- Each body is copied verbatim from its latest migration with only that line changed. Prices, credits, the daily
-- allowance policy and caps, the catalog, and every other check are unchanged. Beat loops (ace-step-loop) and the
-- paid music edits (stems, cover, extend, remix, replace, add section, target stem, track add) keep their plan checks:
-- they are not Song models. private.music_paid_plan_active and the plan passes stay for those.
-- The music daily allowance stays off: 0659 set music_daily_allowance_policy.enabled=false and pinned it there with a
-- CHECK, so no free daily candidate can be reserved and this migration gives none, on Music Pro or anywhere else.
-- music_submit_pair_daily loses its Music Pro plan check only so the two submit paths stay the same.
--
-- Drift guard: before anything is replaced, each function's md5(prosrc) must be either its 0591/0620/0697 body (the
-- one this migration was written against) or its 0721 body (a re-run); anything else stops the migration.
-- Grants are restated with the full signatures, as before. Idempotent: CREATE OR REPLACE of the same bodies.
-- Rollback: a forward migration restoring the 0591/0620/0697 bodies.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- md5(pg_proc.prosrc): the exact stored body text of the previous migration and of 0721, for each function.
DO $guard$
DECLARE spec RECORD; v_md5 TEXT;
BEGIN
    FOR spec IN SELECT * FROM (VALUES
        ('public.music_create_quote(text,text,text,text)',
         '940131085a27cff093e40101a7de48d7', '71868ad93493649d7f046d2555591a19'),   -- 0591
        ('public.music_create_custom_quote(text,text,uuid,integer,boolean,boolean,integer)',
         'a881cbb2a44dd5f4156e3ab381a6e8e6', '6b602b49b06b5b48dc3bba2c3745de84'),   -- 0620
        ('private.music_submit_pair_unbounded(text,uuid,text)',
         '6d4d89fbd112d79b341168f87d5ad4b8', 'cce1f43dc18c694bc96f077cb33e20df'),   -- 0697
        ('private.music_submit_pair_daily(text,uuid,text)',
         'b1507043e05a39924814b54836b95cc1', 'ac58c3a19b25220904544258558f5ffb')    -- 0697
    ) AS expected(sig, previous_md5, current_md5) LOOP
        v_md5 := (SELECT pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p WHERE p.oid = pg_catalog.to_regprocedure(spec.sig));
        IF v_md5 IS NULL OR v_md5 NOT IN (spec.previous_md5, spec.current_md5) THEN
            RAISE EXCEPTION '0721 definition drift in %: body md5 %', spec.sig, coalesce(v_md5, 'missing');
        END IF;
    END LOOP;
END $guard$;

CREATE OR REPLACE FUNCTION public.music_create_quote(
 p_auth_id TEXT,p_prompt TEXT,p_title TEXT DEFAULT NULL,p_model_id TEXT DEFAULT 'ace-step'
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; m public.model_catalog%ROWTYPE; spec UUID; q public.music_generation_quotes%ROWTYPE;
 v_balance INTEGER; v_contract TEXT; v_blocks INTEGER;
BEGIN
 IF p_prompt IS NULL OR char_length(btrim(p_prompt)) NOT BETWEEN 1 AND 500
 OR (p_title IS NOT NULL AND char_length(btrim(p_title)) NOT BETWEEN 1 AND 80)
 OR p_model_id NOT IN ('ace-step','ace-step-1.5','ace-step-loop') THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
 IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
 IF p_model_id='ace-step-loop' AND NOT private.music_paid_plan_active(v_user) THEN
  RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
 IF (SELECT count(*) FROM public.music_generation_quotes WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=20 THEN
  RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
 SELECT * INTO m FROM public.model_catalog WHERE id=p_model_id;
 v_contract:=private.music_active_provider_contract(p_model_id);
 IF NOT FOUND OR v_contract IS NULL OR NOT m.active OR m.gated_flag OR m.modality<>'text-to-audio'
  OR m.credits_5s IS NULL OR m.credits_5s<=0
  OR m.provider_endpoint IS DISTINCT FROM (CASE v_contract WHEN 'crun-suno-v1' THEN 'crun:suno/music-generate'
      ELSE (CASE p_model_id WHEN 'ace-step' THEN 'fal-ai/ace-step' ELSE 'fal-ai/ace-step-1.5' END) END)
  OR (v_contract='crun-suno-v1' AND p_model_id='ace-step-loop')
  THEN RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE'); END IF;
 IF v_contract='crun-suno-v1' AND NOT private.music_crun_quote_available(m.provider_endpoint,
   COALESCE(NULLIF(current_setting('veyrnox.crun_suno_model',true),''),'v6')) THEN
  RETURN jsonb_build_object('ok',false,'code','MUSIC_UNAVAILABLE','retry_after_seconds',60); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance
  FROM public.credit_balances WHERE user_id=v_user;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
 INSERT INTO public.music_prompt_specs(user_id,model_id,title,prompt,provider_contract,suno_model)
 VALUES(v_user,m.id,NULLIF(btrim(p_title),''),btrim(p_prompt),v_contract,
  CASE v_contract WHEN 'crun-suno-v1' THEN 'v6' ELSE NULL END) RETURNING id INTO spec;
 v_blocks:=private.music_duration_price_blocks(m.id,v_contract,60);
 INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,provider_contract,
  unit_credits,total_credits,catalog_updated_at,expires_at)
 VALUES(v_user,spec,m.id,m.provider_endpoint,v_contract,m.credits_5s*v_blocks,m.credits_5s*v_blocks*2,m.updated_at,now()+interval '5 minutes')
 RETURNING * INTO q;
 RETURN jsonb_build_object('ok',true,'quote_id',q.id,'model_id',q.model_id,'provider_contract',q.provider_contract,
  'unit_credits',q.unit_credits,'total_credits',q.total_credits,'balance',v_balance,
  'balance_after',v_balance-q.total_credits,'affordable',v_balance>=q.total_credits,'expires_at',q.expires_at);
END $$;
REVOKE ALL ON FUNCTION public.music_create_quote(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_create_quote(TEXT,TEXT,TEXT,TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.music_create_custom_quote(
 p_auth_id TEXT,p_provider_contract TEXT,p_draft_id UUID,p_draft_revision INTEGER,
 p_instrumental BOOLEAN,p_rights_confirmed BOOLEAN,p_duration_seconds INTEGER
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; d public.music_lyric_drafts%ROWTYPE; m public.model_catalog%ROWTYPE;
 spec UUID; q public.music_generation_quotes%ROWTYPE; v_balance INTEGER; v_active TEXT; v_blocks INTEGER;
BEGIN
 v_active:=private.music_active_provider_contract('ace-step-1.5');
 IF p_provider_contract IS DISTINCT FROM v_active THEN RETURN jsonb_build_object('ok',false,'code','CONTRACT_STALE'); END IF;
 IF p_draft_id IS NULL OR p_draft_revision IS NULL OR p_draft_revision<0 OR p_instrumental IS NULL
  OR (p_instrumental AND p_rights_confirmed IS DISTINCT FROM false)
  OR (NOT p_instrumental AND p_rights_confirmed IS DISTINCT FROM true)
  OR p_duration_seconds IS NULL
  OR p_duration_seconds<(CASE p_provider_contract WHEN 'crun-suno-v1' THEN 1 ELSE 10 END)
  OR p_duration_seconds>(CASE p_provider_contract WHEN 'crun-suno-v1' THEN 360 ELSE 135 END)
 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
 IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
 IF (SELECT count(*) FROM public.music_generation_quotes WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=20 THEN
  RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
 SELECT * INTO d FROM public.music_lyric_drafts WHERE id=p_draft_id AND user_id=v_user
  AND provider_contract=p_provider_contract AND revision=p_draft_revision FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
 IF d.model_id<>'ace-step-1.5' OR char_length(btrim(d.styles)) NOT BETWEEN 1 AND (CASE p_provider_contract WHEN 'crun-suno-v1' THEN 1000 ELSE 500 END)
  OR (NOT p_instrumental AND char_length(btrim(d.lyrics)) NOT BETWEEN 1 AND (CASE p_provider_contract WHEN 'crun-suno-v1' THEN 5000 ELSE 3000 END))
 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT * INTO m FROM public.model_catalog WHERE id='ace-step-1.5';
 IF NOT FOUND OR NOT m.active OR m.gated_flag OR m.credits_5s IS NULL OR m.credits_5s<=0
  OR private.music_active_provider_contract(m.id) IS DISTINCT FROM p_provider_contract
  OR m.provider_endpoint IS DISTINCT FROM (CASE p_provider_contract WHEN 'crun-suno-v1' THEN 'crun:suno/music-generate' ELSE 'fal-ai/ace-step-1.5' END)
 THEN RETURN jsonb_build_object('ok',false,'code','CONTRACT_STALE'); END IF;
 IF p_provider_contract='crun-suno-v1' AND NOT private.music_crun_quote_available(m.provider_endpoint,
   coalesce(nullif(current_setting('veyrnox.crun_suno_model',true),''),'v6')) THEN
  RETURN jsonb_build_object('ok',false,'code','MUSIC_UNAVAILABLE','retry_after_seconds',60); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance
  FROM public.credit_balances WHERE user_id=v_user;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
 INSERT INTO public.music_prompt_specs(user_id,mode,model_id,title,prompt,instrumental,schema_version,
  lyrics,styles,draft_revision,lyrics_rights_version,duration_seconds,provider_contract,suno_model)
 VALUES(v_user,'custom',m.id,nullif(btrim(d.title),''),left(btrim(d.styles),500),p_instrumental,'music-custom-v1',
  CASE WHEN p_instrumental THEN NULL ELSE d.lyrics END,d.styles,d.revision,
  CASE WHEN p_instrumental THEN NULL ELSE 'music-lyrics-rights-v1' END,p_duration_seconds,p_provider_contract,
  CASE p_provider_contract WHEN 'crun-suno-v1' THEN 'v6' ELSE NULL END) RETURNING id INTO spec;
 v_blocks:=private.music_duration_price_blocks(m.id,p_provider_contract,p_duration_seconds);
 INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,provider_contract,
  unit_credits,total_credits,catalog_updated_at,expires_at)
 VALUES(v_user,spec,m.id,m.provider_endpoint,p_provider_contract,m.credits_5s*v_blocks,m.credits_5s*v_blocks,m.updated_at,now()+interval '5 minutes')
 RETURNING * INTO q;
 RETURN jsonb_build_object('ok',true,'quote_id',q.id,'model_id',q.model_id,'provider_contract',q.provider_contract,
  'unit_credits',q.unit_credits,'total_credits',q.total_credits,'balance',v_balance,'balance_after',v_balance-q.total_credits,
  'affordable',v_balance>=q.total_credits,'expires_at',q.expires_at,'duration_seconds',p_duration_seconds,
  'mode','custom','draft_id',d.id,'draft_revision',d.revision,'instrumental',p_instrumental);
END $$;
REVOKE ALL ON FUNCTION public.music_create_custom_quote(TEXT,TEXT,UUID,INTEGER,BOOLEAN,BOOLEAN,INTEGER) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_create_custom_quote(TEXT,TEXT,UUID,INTEGER,BOOLEAN,BOOLEAN,INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION private.music_submit_pair_unbounded(
 p_auth_id TEXT,p_quote_id UUID,p_idempotency_key TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_balance INTEGER; v_recent INTEGER; q public.music_generation_quotes%ROWTYPE;
 p public.music_prompt_specs%ROWTYPE; m public.model_catalog%ROWTYPE; req public.music_generation_requests%ROWTYPE;
 existing public.music_generation_requests%ROWTYPE; one JSONB; job1 UUID; failure JSONB; jobs JSONB;
 payload JSONB; input JSONB; expected_contract TEXT; v_open BOOLEAN; display_only BOOLEAN := false;
BEGIN
 IF p_quote_id IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,120}$' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
 IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
 SELECT * INTO existing FROM public.music_generation_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT coalesce(jsonb_agg(c.job_id ORDER BY c.ordinal),'[]'::jsonb) INTO jobs FROM public.music_generation_candidates c WHERE c.generation_request_id=existing.id;
  SELECT * INTO q FROM public.music_generation_quotes WHERE id=existing.quote_id;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  RETURN jsonb_build_object('ok',true,'request_id',existing.id,'state',existing.status,'job_ids',jobs,
   'balance_after',v_balance,'idempotent',true,'provider_contract',q.provider_contract,
   'daily_free_candidates',q.daily_free_candidates,'charged_credits',q.charged_credits);
 END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
 -- Required second receipt lookup after the balance lock closes the race
 -- between an initial request and an idempotent replay.
 SELECT * INTO existing FROM public.music_generation_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT coalesce(jsonb_agg(c.job_id ORDER BY c.ordinal),'[]'::jsonb) INTO jobs FROM public.music_generation_candidates c WHERE c.generation_request_id=existing.id;
  RETURN jsonb_build_object('ok',true,'request_id',existing.id,'state',existing.status,'job_ids',jobs,'balance_after',v_balance,'idempotent',true);
 END IF;
 IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
 SELECT * INTO q FROM public.music_generation_quotes WHERE id=p_quote_id AND user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF q.output_count<>1 THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
 IF q.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_ALREADY_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 SELECT * INTO p FROM public.music_prompt_specs WHERE id=q.prompt_spec_id AND user_id=v_user FOR SHARE;
 SELECT * INTO m FROM public.model_catalog WHERE id=q.model_id FOR SHARE;
 expected_contract:=CASE m.provider_endpoint WHEN 'crun:suno/music-generate' THEN 'crun-suno-v1' WHEN 'fal-ai/ace-step' THEN 'fal-ace-v1' WHEN 'fal-ai/ace-step-1.5' THEN 'fal-ace-v1' END;
 IF NOT FOUND OR expected_contract IS NULL OR NOT m.active OR m.gated_flag OR m.modality<>'text-to-audio'
  OR m.provider_endpoint IS DISTINCT FROM q.provider_endpoint OR q.provider_contract IS DISTINCT FROM expected_contract
  OR (expected_contract='crun-suno-v1' AND (m.provider IS DISTINCT FROM 'crun' OR q.model_id NOT IN('ace-step','ace-step-1.5')))
  OR (expected_contract='fal-ace-v1' AND (m.provider IS DISTINCT FROM 'fal' OR m.provider_endpoint IS DISTINCT FROM CASE q.model_id
      WHEN 'ace-step' THEN 'fal-ai/ace-step' WHEN 'ace-step-1.5' THEN 'fal-ai/ace-step-1.5'
      WHEN 'ace-step-loop' THEN 'fal-ai/ace-step-1.5' END))
  OR p.provider_contract IS DISTINCT FROM q.provider_contract
  OR m.credits_5s*private.music_duration_price_blocks(q.model_id,q.provider_contract,p.duration_seconds)<>q.unit_credits
  OR q.total_credits<>q.unit_credits OR m.updated_at IS DISTINCT FROM q.catalog_updated_at
 THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
 IF q.provider_contract='crun-suno-v1' THEN
  SELECT NOT admission_open INTO v_open FROM public.provider_spend_provider_policy WHERE provider='crun';
  IF coalesce(v_open,true) OR EXISTS(SELECT 1 FROM public.model_routes r WHERE r.model_id=q.model_id AND r.supplier='crun' AND r.endpoint=q.provider_endpoint AND r.breaker_opened_at IS NOT NULL)
   OR EXISTS(SELECT 1 FROM public.crun_suno_model_breakers b WHERE b.endpoint=q.provider_endpoint AND b.suno_model=p.suno_model AND b.is_open)
  THEN RETURN jsonb_build_object('ok',false,'code','MUSIC_UNAVAILABLE','retry_after_seconds',60); END IF;
  IF p.bpm IS NOT NULL OR p.key_scale IS NOT NULL OR p.time_signature IS NOT NULL THEN
   RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  -- A title alone must not select custom mode or bypass its lyrics check.
  IF p.mode='simple' AND p.title IS NOT NULL AND NOT p.instrumental THEN
   display_only:=coalesce(q.model_id='ace-step-1.5' AND p.model_id=q.model_id
    AND p.provider_contract='crun-suno-v1' AND p.suno_model IN ('v6','v6_mini','v6_wild')
    AND p.vocal_gender='auto' AND p.duration_seconds=60 AND p.lyrics IS NULL
    AND p.styles IS NULL AND p.exclude_styles IS NULL AND p.style_influence IS NULL
    AND p.variety IS NULL AND p.weirdness IS NULL AND p.bpm IS NULL
    AND p.key_scale IS NULL AND p.time_signature IS NULL,false);
   IF NOT display_only THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  END IF;
  IF (p.mode='custom' OR (p.title IS NOT NULL AND NOT display_only) OR p.styles IS NOT NULL OR p.exclude_styles IS NOT NULL
      OR p.style_influence IS NOT NULL OR p.variety IS NOT NULL OR p.duration_seconds<>60)
     AND NOT p.instrumental AND nullif(btrim(coalesce(p.lyrics,'')),'') IS NULL THEN
   RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 END IF;
 IF q.model_id='ace-step-loop' AND NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
 IF v_balance<q.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 SELECT count(*) INTO v_recent FROM public.jobs WHERE user_id=v_user AND created_at>now()-interval '60 seconds';
 IF v_recent>8 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
 BEGIN
  INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote,output_count)
   VALUES(v_user,q.id,p.id,m.id,p_idempotency_key,q.total_credits,1) RETURNING * INTO req;
  one:=public.ledger_debit(v_user,p_idempotency_key||'.1',q.unit_credits,'debit:music_generation',m.id,
   jsonb_build_object('prompt',p.prompt,'music_request_id',req.id,'music_candidate_ordinal',1),0,60);
  IF one->>'ok' IS DISTINCT FROM 'true' THEN failure:=one; RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='track debit'; END IF;
  job1:=(one->>'job_id')::UUID;
  INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id) VALUES(v_user,req.id,1,job1);
  IF q.provider_contract='crun-suno-v1' THEN
   input:=CASE WHEN p.mode='simple' AND (p.title IS NULL OR display_only) AND p.styles IS NULL AND p.exclude_styles IS NULL AND p.style_influence IS NULL AND p.variety IS NULL AND p.duration_seconds=60
    THEN jsonb_build_object('mode','simple','prompt',p.prompt,'instrumental',p.instrumental,'suno_model',p.suno_model)
    ELSE jsonb_strip_nulls(jsonb_build_object('mode','custom','instrumental',p.instrumental,'suno_model',p.suno_model,
     'title',p.title,'tags',coalesce(nullif(p.styles,''),p.prompt),'lyrics',CASE WHEN p.instrumental THEN NULL ELSE p.lyrics END,
     'negative_tags',CASE WHEN p.exclude_styles IS NULL THEN NULL ELSE left(p.exclude_styles,200) END,
     'vocal_gender',CASE p.vocal_gender WHEN 'male' THEN 'm' WHEN 'female' THEN 'f' ELSE NULL END,
     'style_weight',CASE WHEN p.style_influence IS NULL THEN NULL ELSE round(p.style_influence::NUMERIC/100,2) END,
     'weirdness_constraint',p.weirdness,'duration',p.duration_seconds,
     'variety',CASE WHEN p.variety IS NULL THEN NULL ELSE round(p.variety::NUMERIC/25)::INTEGER END)) END;
   payload:=jsonb_build_object('model','suno/music-generate','input',input);
   INSERT INTO public.crun_dispatch(job_id,endpoint,payload) VALUES(job1,q.provider_endpoint,payload);
  ELSE
   payload:=CASE m.id WHEN 'ace-step' THEN jsonb_build_object('tags',p.prompt,'duration',60)
    ELSE jsonb_build_object('prompt',p.prompt,'duration',60,'thinking',true,'num_outputs',1) END;
   INSERT INTO public.fal_dispatch(job_id,endpoint,payload) VALUES(job1,q.provider_endpoint,payload);
  END IF;
  UPDATE public.music_generation_quotes SET consumed_at=now() WHERE id=q.id;
 EXCEPTION WHEN SQLSTATE 'P0001' THEN RETURN coalesce(failure,jsonb_build_object('ok',false,'code','TRACK_DEBIT_FAILED'));
 END;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
 RETURN jsonb_build_object('ok',true,'request_id',req.id,'state','debited','job_ids',jsonb_build_array(job1),
  'balance_after',v_balance,'idempotent',false,'provider_contract',q.provider_contract);
END $$;
REVOKE ALL ON FUNCTION private.music_submit_pair_unbounded(TEXT,UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.music_submit_pair_daily(
 p_auth_id TEXT,p_quote_id UUID,p_idempotency_key TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_balance INTEGER; v_recent INTEGER; q public.music_generation_quotes%ROWTYPE; p public.music_prompt_specs%ROWTYPE;
 m public.model_catalog%ROWTYPE; req public.music_generation_requests%ROWTYPE; reservation public.music_daily_allowance_reservations%ROWTYPE;
 existing public.music_generation_requests%ROWTYPE; one JSONB; failure JSONB; job1 UUID; jobs JSONB; payload JSONB; input JSONB;
 expected_contract TEXT; v_open BOOLEAN; display_only BOOLEAN := false; policy_enabled BOOLEAN;
BEGIN
 IF p_quote_id IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,120}$' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
 IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
 SELECT * INTO existing FROM public.music_generation_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT coalesce(jsonb_agg(c.job_id ORDER BY c.ordinal),'[]'::jsonb) INTO jobs FROM public.music_generation_candidates c WHERE c.generation_request_id=existing.id;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  RETURN jsonb_build_object('ok',true,'request_id',existing.id,'state',existing.status,'job_ids',jobs,'balance_after',v_balance,'idempotent',true);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('music-daily-allowance:'||(now() AT TIME ZONE 'UTC')::DATE::TEXT,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('music-daily-allowance:'||(now() AT TIME ZONE 'UTC')::DATE::TEXT||':'||v_user::TEXT,0));
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
 SELECT * INTO existing FROM public.music_generation_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT coalesce(jsonb_agg(c.job_id ORDER BY c.ordinal),'[]'::jsonb) INTO jobs FROM public.music_generation_candidates c WHERE c.generation_request_id=existing.id;
  SELECT * INTO q FROM public.music_generation_quotes WHERE id=existing.quote_id;
  RETURN jsonb_build_object('ok',true,'request_id',existing.id,'state',existing.status,'job_ids',jobs,
   'balance_after',v_balance,'idempotent',true,'provider_contract',q.provider_contract,
   'daily_free_candidates',q.daily_free_candidates,'charged_credits',q.charged_credits);
 END IF;
 IF NOT private.music_daily_allowance_eligible(v_user) THEN
  RETURN jsonb_build_object('ok',false,'code','DAILY_ALLOWANCE_STALE'); END IF;
 SELECT * INTO q FROM public.music_generation_quotes WHERE id=p_quote_id AND user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF q.output_count<>1 OR q.daily_free_candidates<>1 THEN RETURN jsonb_build_object('ok',false,'code','DAILY_ALLOWANCE_STALE'); END IF;
 IF q.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_ALREADY_USED'); END IF;
 IF q.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 SELECT * INTO reservation FROM public.music_daily_allowance_reservations WHERE quote_id=q.id FOR UPDATE;
 SELECT enabled INTO policy_enabled FROM public.music_daily_allowance_policy WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy_enabled IS DISTINCT FROM true OR reservation.quote_id IS NULL OR reservation.state<>'LIVE'
  OR reservation.user_id<>v_user OR reservation.day<>q.daily_allowance_date OR reservation.candidates<>1
  OR reservation.expires_at<=now() OR reservation.day<>(now() AT TIME ZONE 'UTC')::DATE
 THEN RETURN jsonb_build_object('ok',false,'code','DAILY_ALLOWANCE_STALE'); END IF;
 SELECT * INTO p FROM public.music_prompt_specs WHERE id=q.prompt_spec_id AND user_id=v_user FOR SHARE;
 SELECT * INTO m FROM public.model_catalog WHERE id=q.model_id FOR SHARE;
 expected_contract:=CASE m.provider_endpoint WHEN 'crun:suno/music-generate' THEN 'crun-suno-v1'
  WHEN 'fal-ai/ace-step' THEN 'fal-ace-v1' WHEN 'fal-ai/ace-step-1.5' THEN 'fal-ace-v1' END;
 IF NOT FOUND OR expected_contract IS NULL OR NOT m.active OR m.gated_flag OR m.modality<>'text-to-audio'
  OR q.provider_contract<>'crun-suno-v1' OR expected_contract<>'crun-suno-v1'
  OR m.provider IS DISTINCT FROM 'crun' OR q.model_id NOT IN('ace-step','ace-step-1.5')
  OR q.total_credits<>q.unit_credits OR q.charged_credits<>0
  OR m.provider_endpoint IS DISTINCT FROM q.provider_endpoint OR p.provider_contract IS DISTINCT FROM q.provider_contract
  OR m.credits_5s*private.music_duration_price_blocks(q.model_id,q.provider_contract,p.duration_seconds)<>q.unit_credits
  OR m.updated_at IS DISTINCT FROM q.catalog_updated_at
 THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
 SELECT NOT admission_open INTO v_open FROM public.provider_spend_provider_policy WHERE provider='crun';
 IF coalesce(v_open,true) OR EXISTS(SELECT 1 FROM public.model_routes r WHERE r.model_id=q.model_id AND r.supplier='crun'
   AND r.endpoint=q.provider_endpoint AND r.breaker_opened_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.crun_suno_model_breakers b WHERE b.endpoint=q.provider_endpoint AND b.suno_model=p.suno_model AND b.is_open)
 THEN RETURN jsonb_build_object('ok',false,'code','MUSIC_UNAVAILABLE','retry_after_seconds',60); END IF;
 IF p.bpm IS NOT NULL OR p.key_scale IS NOT NULL OR p.time_signature IS NOT NULL THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 -- A title alone must not select custom mode or bypass its lyrics check.
 IF p.mode='simple' AND p.title IS NOT NULL AND NOT p.instrumental THEN
  display_only:=coalesce(q.model_id='ace-step-1.5' AND p.model_id=q.model_id
   AND p.provider_contract='crun-suno-v1' AND p.suno_model IN ('v6','v6_mini','v6_wild')
   AND p.vocal_gender='auto' AND p.duration_seconds=60 AND p.lyrics IS NULL
   AND p.styles IS NULL AND p.exclude_styles IS NULL AND p.style_influence IS NULL
   AND p.variety IS NULL AND p.weirdness IS NULL AND p.bpm IS NULL
   AND p.key_scale IS NULL AND p.time_signature IS NULL,false);
  IF NOT display_only THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 END IF;
 IF (p.mode='custom' OR (p.title IS NOT NULL AND NOT display_only) OR p.styles IS NOT NULL OR p.exclude_styles IS NOT NULL
    OR p.style_influence IS NOT NULL OR p.variety IS NOT NULL OR p.duration_seconds<>60)
   AND NOT p.instrumental AND nullif(btrim(coalesce(p.lyrics,'')),'') IS NULL THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT count(*) INTO v_recent FROM public.jobs WHERE user_id=v_user AND created_at>now()-interval '60 seconds';
 IF v_recent>8 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
 BEGIN
  INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote,output_count)
   VALUES(v_user,q.id,p.id,m.id,p_idempotency_key,0,1) RETURNING * INTO req;
  one:=private.music_admit_daily_free_job(v_user,p_idempotency_key||'.1',m.id,
   jsonb_build_object('prompt',p.prompt,'music_request_id',req.id,'music_candidate_ordinal',1),q.id,reservation.day);
  IF one->>'ok' IS DISTINCT FROM 'true' THEN failure:=one; RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='track admission'; END IF;
  job1:=(one->>'job_id')::UUID;
  INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id) VALUES(v_user,req.id,1,job1);
  input:=CASE WHEN p.mode='simple' AND (p.title IS NULL OR display_only) AND p.styles IS NULL AND p.exclude_styles IS NULL AND p.style_influence IS NULL AND p.variety IS NULL AND p.duration_seconds=60
   THEN jsonb_build_object('mode','simple','prompt',p.prompt,'instrumental',p.instrumental,'suno_model',p.suno_model)
   ELSE jsonb_strip_nulls(jsonb_build_object('mode','custom','instrumental',p.instrumental,'suno_model',p.suno_model,
    'title',p.title,'tags',coalesce(nullif(p.styles,''),p.prompt),'lyrics',CASE WHEN p.instrumental THEN NULL ELSE p.lyrics END,
    'negative_tags',CASE WHEN p.exclude_styles IS NULL THEN NULL ELSE left(p.exclude_styles,200) END,
    'vocal_gender',CASE p.vocal_gender WHEN 'male' THEN 'm' WHEN 'female' THEN 'f' ELSE NULL END,
    'style_weight',CASE WHEN p.style_influence IS NULL THEN NULL ELSE round(p.style_influence::NUMERIC/100,2) END,
    'weirdness_constraint',p.weirdness,'duration',p.duration_seconds,
    'variety',CASE WHEN p.variety IS NULL THEN NULL ELSE round(p.variety::NUMERIC/25)::INTEGER END)) END;
  payload:=jsonb_build_object('model','suno/music-generate','input',input);
  INSERT INTO public.crun_dispatch(job_id,endpoint,payload) VALUES(job1,q.provider_endpoint,payload);
  UPDATE public.music_generation_quotes SET consumed_at=now() WHERE id=q.id;
  UPDATE public.music_daily_allowance_reservations SET state='CONSUMED',consumed_at=now() WHERE quote_id=q.id;
 EXCEPTION WHEN SQLSTATE 'P0001' THEN RETURN coalesce(failure,jsonb_build_object('ok',false,'code','TRACK_ADMISSION_FAILED'));
 END;
 RETURN jsonb_build_object('ok',true,'request_id',req.id,'state','debited','job_ids',jsonb_build_array(job1),
  'balance_after',v_balance,'idempotent',false,'provider_contract',q.provider_contract,
  'daily_free_candidates',1,'charged_credits',0);
END $$;
REVOKE ALL ON FUNCTION private.music_submit_pair_daily(TEXT,UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

DO $verify$
DECLARE spec RECORD;
BEGIN
    -- service_role keeps EXECUTE on the two public quotes and has none on the two private submits (0591/0620/0697 grants).
    FOR spec IN SELECT * FROM (VALUES
        ('public.music_create_quote(text,text,text,text)'::regprocedure, '71868ad93493649d7f046d2555591a19', true),
        ('public.music_create_custom_quote(text,text,uuid,integer,boolean,boolean,integer)'::regprocedure, '6b602b49b06b5b48dc3bba2c3745de84', true),
        ('private.music_submit_pair_unbounded(text,uuid,text)'::regprocedure, 'cce1f43dc18c694bc96f077cb33e20df', false),
        ('private.music_submit_pair_daily(text,uuid,text)'::regprocedure, 'ac58c3a19b25220904544258558f5ffb', false)
    ) AS expected(fn, current_md5, service_role_execute) LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = spec.fn
                   AND p.prosecdef AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=""']
                   AND pg_catalog.md5(p.prosrc) = spec.current_md5
                   AND p.prosrc !~ 'ace-step-1\.5''[^;]*music_paid_plan_active'
                   AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   AND pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') = spec.service_role_execute) THEN
            RAISE EXCEPTION '0721 did not open Music Pro cleanly in %', spec.fn;
        END IF;
    END LOOP;
    -- Beat loops (ace-step-loop) keep their paid-plan check at quote and at submit.
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = 'public.music_create_quote(text,text,text,text)'::regprocedure
                   AND strpos(p.prosrc, 'IF p_model_id=''ace-step-loop'' AND NOT private.music_paid_plan_active(v_user) THEN') > 0
                   AND strpos(p.prosrc, 'RETURN jsonb_build_object(''ok'',false,''code'',''PLAN_UNAVAILABLE'')') > 0)
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = 'private.music_submit_pair_unbounded(text,uuid,text)'::regprocedure
                   AND strpos(p.prosrc, 'IF q.model_id=''ace-step-loop'' AND NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object(''ok'',false,''code'',''PLAN_UNAVAILABLE''); END IF;') > 0) THEN
        RAISE EXCEPTION '0721 lost the beat loop plan check';
    END IF;
END $verify$;

NOTIFY pgrst, 'reload schema';
COMMIT;
