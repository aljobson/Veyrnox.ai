-- Simple vocal titles belong to the saved song, never the Suno input.
-- Replace quote, both consumers and both placeholder paths together.
BEGIN;

CREATE OR REPLACE FUNCTION public.music_create_quote(
 p_auth_id TEXT,p_prompt TEXT,p_title TEXT,p_model_id TEXT,p_variety INTEGER,
 p_style_influence INTEGER,p_exclude_styles TEXT,p_duration_seconds INTEGER,
 p_provider_contract TEXT,p_instrumental BOOLEAN,p_suno_model TEXT,
 p_vocal_gender TEXT,p_weirdness NUMERIC
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result JSONB; v_spec UUID; v_quote UUID; v_custom BOOLEAN; v_active TEXT;
BEGIN
 -- Trim the same Unicode whitespace as the web contract.
 p_title:=nullif(btrim(p_title,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'');
 IF char_length(p_title)>80 OR p_title ~ U&'[\0001-\0008\000B\000C\000E-\001F\007F]' THEN
  RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF p_provider_contract<>'crun-suno-v1'
  OR p_model_id NOT IN('ace-step','ace-step-1.5') OR p_instrumental IS NULL
  OR (p_model_id='ace-step' AND NOT p_instrumental)
  OR p_suno_model NOT IN('v6','v6_mini','v6_wild')
  OR p_vocal_gender NOT IN('auto','male','female')
  OR (p_variety IS NOT NULL AND p_variety NOT BETWEEN 0 AND 100)
  OR (p_style_influence IS NOT NULL AND p_style_influence NOT BETWEEN 0 AND 100)
  OR (p_weirdness IS NOT NULL AND p_weirdness NOT BETWEEN 0 AND 1)
  OR (p_exclude_styles IS NOT NULL AND char_length(btrim(p_exclude_styles)) NOT BETWEEN 1 AND 1000)
  OR p_duration_seconds NOT BETWEEN 1 AND 360
 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF NOT private.music_crun_quote_available('crun:suno/music-generate',p_suno_model) THEN
  RETURN jsonb_build_object('ok',false,'code','MUSIC_UNAVAILABLE','retry_after_seconds',60); END IF;
 SELECT CASE provider_endpoint WHEN 'fal-ai/ace-step' THEN 'fal-ace-v1'
  WHEN 'fal-ai/ace-step-1.5' THEN 'fal-ace-v1'
  WHEN 'crun:suno/music-generate' THEN 'crun-suno-v1' END INTO v_active
 FROM public.model_catalog WHERE id=p_model_id AND active FOR SHARE;
 IF v_active IS DISTINCT FROM p_provider_contract THEN RETURN jsonb_build_object('ok',false,'code','CONTRACT_STALE'); END IF;
 v_custom:=(p_instrumental AND p_title IS NOT NULL) OR p_variety IS NOT NULL
  OR p_style_influence IS NOT NULL OR p_exclude_styles IS NOT NULL OR p_weirdness IS NOT NULL
  OR p_vocal_gender<>'auto' OR p_duration_seconds<>60;
 IF p_model_id='ace-step' AND v_custom THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 IF v_custom AND NOT p_instrumental THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 PERFORM set_config('veyrnox.crun_suno_model',p_suno_model,true);
 v_result:=public.music_create_quote(p_auth_id,p_prompt,p_title,p_model_id);
 PERFORM set_config('veyrnox.crun_suno_model','',true);
 IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_result; END IF;
 v_quote:=(v_result->>'quote_id')::UUID;
 SELECT q.prompt_spec_id INTO v_spec FROM public.music_generation_quotes q JOIN public.users u ON u.id=q.user_id
  WHERE q.id=v_quote AND u.auth_id=p_auth_id FOR UPDATE OF q;
 UPDATE public.music_prompt_specs SET instrumental=p_instrumental,suno_model=p_suno_model,
  vocal_gender=p_vocal_gender,weirdness=p_weirdness,variety=p_variety,style_influence=p_style_influence,
  exclude_styles=nullif(btrim(p_exclude_styles),''),duration_seconds=p_duration_seconds
  WHERE id=v_spec AND provider_contract=p_provider_contract;
 IF NOT FOUND THEN RAISE EXCEPTION 'music quote prompt contract changed'; END IF;
 -- Re-run quote triggers after the duration snapshot changes; CRUN pricing is
 -- one provider request, independent of duration.
 UPDATE public.music_generation_quotes SET unit_credits=unit_credits WHERE id=v_quote;
 SELECT jsonb_build_object('ok',true,'quote_id',q.id,'model_id',q.model_id,'provider_contract',q.provider_contract,
  'unit_credits',q.unit_credits,'total_credits',q.total_credits,'balance',cb.balance-CASE WHEN cb.subscription_expires_at>now() THEN 0 ELSE cb.subscription_balance END,
  'balance_after',(cb.balance-CASE WHEN cb.subscription_expires_at>now() THEN 0 ELSE cb.subscription_balance END)-q.total_credits,
  'affordable',(cb.balance-CASE WHEN cb.subscription_expires_at>now() THEN 0 ELSE cb.subscription_balance END)>=q.total_credits,
  'expires_at',q.expires_at) INTO v_result
 FROM public.music_generation_quotes q JOIN public.credit_balances cb ON cb.user_id=q.user_id WHERE q.id=v_quote;
 RETURN v_result||jsonb_build_object('mode',CASE WHEN v_custom THEN 'custom' ELSE 'simple' END,
  'instrumental',p_instrumental,'suno_model',p_suno_model,'vocal_gender',p_vocal_gender,
  'style_weight',CASE WHEN p_style_influence IS NULL THEN NULL ELSE p_style_influence::NUMERIC/100 END,
  'weirdness',p_weirdness,'variety',CASE WHEN p_variety IS NULL THEN NULL ELSE round(p_variety::NUMERIC/25)::INTEGER END,
  'duration_seconds',p_duration_seconds,
  'exclude_styles_applied_chars',CASE WHEN p_exclude_styles IS NULL THEN 0 ELSE least(200,char_length(btrim(p_exclude_styles))) END);
END $$;
REVOKE ALL ON FUNCTION public.music_create_quote(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER,TEXT,INTEGER,TEXT,BOOLEAN,TEXT,TEXT,NUMERIC) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.music_create_quote(TEXT,TEXT,TEXT,TEXT,INTEGER,INTEGER,TEXT,INTEGER,TEXT,BOOLEAN,TEXT,TEXT,NUMERIC) TO service_role;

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
 IF q.model_id IN('ace-step-1.5','ace-step-loop') AND NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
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
 IF q.model_id='ace-step-1.5' AND NOT private.music_paid_plan_active(v_user) THEN
  RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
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

-- A song being given the placeholder takes the best title available at that moment instead.
CREATE OR REPLACE FUNCTION private.music_song_title_placeholder()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v TEXT;
BEGIN
 IF NEW.title IS DISTINCT FROM 'Music draft' THEN RETURN NEW; END IF;
 -- Version one exists before the candidate link is populated.
 IF EXISTS (
   SELECT 1 FROM public.music_song_versions origin
   JOIN public.music_generation_requests r ON r.id=origin.generation_request_id AND r.user_id=origin.user_id
   JOIN public.music_prompt_specs ps ON ps.id=r.prompt_spec_id AND ps.user_id=r.user_id
   WHERE origin.song_id=NEW.id AND origin.user_id=NEW.user_id
    AND origin.version_number=1 AND ps.title='Music draft'
  ) THEN RETURN NEW; END IF;
 v := private.music_song_best_title(NEW.id);
 IF v IS NOT NULL THEN NEW.title := v; END IF;
 RETURN NEW;
END $$;

-- A supplier title that arrives after the song was saved still replaces the placeholder.
CREATE OR REPLACE FUNCTION private.music_supplier_track_titles_song()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF nullif(btrim(coalesce(NEW.title, '')), '') IS NULL THEN RETURN NEW; END IF;
 UPDATE public.music_songs s SET title = left(btrim(NEW.title), 80), updated_at = now()
  FROM public.music_song_versions sv
  WHERE sv.job_id = NEW.job_id AND s.id = sv.song_id AND s.user_id = NEW.user_id AND s.title = 'Music draft'
  AND sv.user_id=s.user_id AND NOT EXISTS (
   SELECT 1 FROM public.music_song_versions origin
   JOIN public.music_generation_requests r ON r.id=origin.generation_request_id AND r.user_id=origin.user_id
   JOIN public.music_prompt_specs ps ON ps.id=r.prompt_spec_id AND ps.user_id=r.user_id
   WHERE origin.song_id=s.id AND origin.user_id=s.user_id
    AND origin.version_number=1 AND ps.title='Music draft'
  );
 RETURN NEW;
END $$;

COMMIT;
