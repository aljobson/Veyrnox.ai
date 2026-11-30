-- 0641 — Credit unit reprice. ADR-0386. PR 2814 must be deployed and verified first.
-- 0633_crun_template_price_markup is folded here. Numbered 0641 so it applies after 0640 (owner order);
-- internal names keep the 0637 it was written under.
-- One atomic forward migration. No age exemption for unsettled money.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Serialize against every balance/debit/settlement writer before inspecting work.
-- Take the strongest required locks up front, in the order live paths take their rows (a top-up locks its row before
-- the balance; a debit locks the balance before the user), so there is no later lock upgrade. A deadlock or busy
-- moment aborts this whole transaction or the one live request; apply at a quiet time.
LOCK TABLE public.top_ups IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.credit_balances, public.users, public.jobs, public.ledger_entries,
 public.credit_subscriptions, public.music_generation_requests, public.referrals,
 public.referral_rewards, public.model_routes IN EXCLUSIVE MODE;
LOCK TABLE public.model_catalog, public.credit_packs, public.credit_subscription_plans,
 public.music_target_stem_quotes, public.music_target_stem_requests,
 public.music_track_add_quotes, public.music_track_add_requests IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE reprice_0637_state(first_run BOOLEAN NOT NULL) ON COMMIT DROP;
DO $$
DECLARE units INTEGER; blockers UUID[];
BEGIN
 SELECT credits INTO units FROM public.credit_subscription_plans WHERE id='lite-monthly';
 IF units IS NULL OR units NOT IN (157,1050) THEN RAISE EXCEPTION '0637: unexpected lite-monthly credits %',units; END IF;
 INSERT INTO reprice_0637_state VALUES(units=157);
 IF units=157 THEN
  SELECT array_agg(j.id ORDER BY j.id) INTO blockers FROM public.jobs j
  WHERE j.state NOT IN ('STORED','REFUNDED')
   AND EXISTS(SELECT 1 FROM public.ledger_entries l WHERE l.job_id=j.id AND l.delta<0);
  IF cardinality(blockers)>0 THEN
   RAISE EXCEPTION '0637 drain required: % unsettled debited jobs: %',cardinality(blockers),blockers;
  END IF;
  -- Requests can lag the jobs' final state. Do not switch while a paid pair is unsettled.
  SELECT array_agg(r.id ORDER BY r.id) INTO blockers FROM public.music_generation_requests r
  WHERE r.status IN ('debited','running') AND r.credit_quote>0;
  IF cardinality(blockers)>0 THEN
   RAISE EXCEPTION '0637 drain required: % unsettled paid music requests: %',cardinality(blockers),blockers;
  END IF;
 END IF;
END $$;

-- The SQL source of the unit constants (JS counterpart: lib/creditUnit.js).
CREATE OR REPLACE FUNCTION private.credit_unit_constants() RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT '{"crun_per_usd":206,"markup":1.5,"supplier_per_usd":309,"floor_microusd":3245,"suno_revenue_per_credit":0.00649}'::jsonb;
$$;
REVOKE ALL ON FUNCTION private.credit_unit_constants() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.credit_unit_constants() TO service_role;

-- Latest definition: 0366_whole_credit_price_floor.sql
CREATE OR REPLACE FUNCTION public.model_catalog_margin_floor()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NEW.active THEN
        IF NEW.provider_cost_per_unit IS NULL OR NEW.provider_cost_per_unit < 0
           OR NEW.credits_5s IS NULL OR NEW.credits_5s <= 0 THEN
            RAISE EXCEPTION 'Active catalog row % needs a recorded cost and a positive credit price', NEW.id
                USING ERRCODE = 'check_violation';
        END IF;
        IF (CASE WHEN NEW.id = 'clip-edit' THEN NEW.provider_cost_per_unit * 5 ELSE NEW.provider_cost_per_unit END) * 1000000
           > NEW.credits_5s::numeric * (private.credit_unit_constants()->>'floor_microusd')::numeric THEN
            RAISE EXCEPTION 'Active catalog row % is priced below the 50 percent floor: cost % needs at least % credits, has %',
                NEW.id, NEW.provider_cost_per_unit,
                ceil((CASE WHEN NEW.id = 'clip-edit' THEN NEW.provider_cost_per_unit * 5 ELSE NEW.provider_cost_per_unit END) * 1000000 / (private.credit_unit_constants()->>'floor_microusd')::numeric),
                NEW.credits_5s
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.model_catalog_margin_floor() FROM PUBLIC,anon,authenticated,service_role;

-- Latest definition: 0456_nano_banana_pro_kie_standby_route.sql
CREATE OR REPLACE FUNCTION public.job_route_failover(
    p_job_id uuid, p_failed_route_id uuid, p_next_route_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    j public.jobs%ROWTYPE;
    m public.model_catalog%ROWTYPE;
    nxt public.model_routes%ROWTYPE;
    last_a public.job_attempts%ROWTYPE;
    n integer;
    units integer;
    cost numeric;
    spend jsonb;
    closed BIGINT;
    spent BIGINT;
BEGIN
    SELECT * INTO j FROM public.jobs WHERE id = p_job_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'job_not_found'); END IF;
    IF j.state::text <> 'DEBITED' THEN RETURN jsonb_build_object('ok', false, 'code', 'job_not_failable_over'); END IF;

    SELECT * INTO last_a FROM public.job_attempts WHERE job_id = p_job_id ORDER BY attempt_no DESC LIMIT 1;
    IF NOT FOUND THEN
        INSERT INTO public.job_attempts (job_id, attempt_no, route_id, outcome, cost_snapshot)
        VALUES (p_job_id, 1, p_failed_route_id, 'failed', 0)
        ON CONFLICT (job_id, attempt_no) DO NOTHING;
        GET DIAGNOSTICS closed = ROW_COUNT;
        IF closed = 1 THEN PERFORM private.route_breaker_record(p_failed_route_id, false); END IF;
        n := 1;
    ELSE
        IF last_a.supplier_job_id IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'attempt_was_accepted'); END IF;
        IF last_a.route_id <> p_failed_route_id THEN RETURN jsonb_build_object('ok', false, 'code', 'failed_route_mismatch'); END IF;
        UPDATE public.job_attempts SET outcome = 'failed', updated_at = now() WHERE id = last_a.id AND outcome IS DISTINCT FROM 'failed';
        GET DIAGNOSTICS closed = ROW_COUNT;
        IF closed = 1 THEN PERFORM private.route_breaker_record(p_failed_route_id, false); END IF;
        n := last_a.attempt_no;
    END IF;

    IF p_next_route_id IS NULL THEN RETURN jsonb_build_object('ok', true, 'attempt_no', NULL); END IF;
    IF n >= 3 THEN RETURN jsonb_build_object('ok', false, 'code', 'no_more_routes'); END IF;

    SELECT * INTO nxt FROM public.model_routes WHERE id = p_next_route_id FOR UPDATE;
    IF NOT FOUND OR nxt.model_id <> j.model_id THEN RETURN jsonb_build_object('ok', false, 'code', 'route_not_for_job'); END IF;
    -- An open breaker blocks a hop for ten minutes; after that the route is a probe.
    IF nxt.state <> 'active' OR nxt.parity_record IS NULL
       OR (nxt.breaker_opened_at IS NOT NULL AND nxt.breaker_opened_at > now() - interval '10 minutes') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'route_not_eligible');
    END IF;
    IF EXISTS (SELECT 1 FROM public.job_attempts WHERE job_id = p_job_id AND route_id = p_next_route_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'route_already_tried');
    END IF;

    SELECT * INTO m FROM public.model_catalog WHERE id = j.model_id;
    units := GREATEST(1, CEIL(GREATEST(1, j.credits)::numeric / m.credits_5s)::integer);
    -- The same arithmetic private.provider_spend_model_cost uses at the debit: unit cost x units.
    cost := nxt.cost_per_unit * units;
    IF nxt.margin_waiver_note IS NULL AND round(cost * 1000000) > j.credits::numeric * (private.credit_unit_constants()->>'floor_microusd')::numeric THEN
        RETURN jsonb_build_object('ok', false, 'code', 'route_below_margin_floor');
    END IF;

    -- A route's own daily cap (cents of wholesale spend, UTC day). Reservations are never released on refund, so the
    -- sum counts what the supplier may bill. The route row is locked above, so concurrent hops queue here.
    IF nxt.daily_spend_cap_cents IS NOT NULL THEN
        SELECT COALESCE(sum(r.estimated_cost_microusd), 0)::bigint INTO spent
          FROM public.provider_spend_reservations r
         WHERE r.provider = nxt.supplier AND r.model_id = j.model_id AND r.purpose = 'job'
           AND r.admitted_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
        IF spent + GREATEST(1, CEIL(cost * 1000000)::bigint) > nxt.daily_spend_cap_cents::bigint * 10000 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'route_daily_cap');
        END IF;
    END IF;

    spend := private.provider_spend_reserve(j.user_id, j.idempotency_key || ':a' || (n + 1), j.model_id,
        nxt.supplier, 'job', GREATEST(1, CEIL(cost * 1000000)::bigint));
    IF spend->>'ok' IS DISTINCT FROM 'true' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'spend_limit', 'scope', spend->>'scope');
    END IF;

    INSERT INTO public.job_attempts (job_id, attempt_no, route_id, cost_snapshot)
    VALUES (p_job_id, n + 1, p_next_route_id, nxt.cost_per_unit);
    RETURN jsonb_build_object('ok', true, 'attempt_no', n + 1,
        'route', jsonb_build_object('id', nxt.id, 'supplier', nxt.supplier, 'endpoint', nxt.endpoint));
END;
$$;

REVOKE ALL ON FUNCTION public.job_route_failover(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.job_route_failover(uuid,uuid,uuid) TO service_role;

-- Latest definition: 0327_supplier_spend_limits.sql
CREATE OR REPLACE FUNCTION private.provider_spend_model_cost_pre_0598(
    p_model_id TEXT, p_inputs JSONB, p_credits INTEGER
) RETURNS TABLE(provider TEXT, purpose TEXT, cost_microusd BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_model public.model_catalog%ROWTYPE;
    v_cost NUMERIC;
    v_units INTEGER;
    v_options JSONB := COALESCE(p_inputs->'options', '{}'::jsonb);
BEGIN
    SELECT * INTO v_model FROM public.model_catalog WHERE id = p_model_id;
    IF NOT FOUND THEN
        -- Older local acceptance tests use a synthetic model. Production
        -- routes require a live catalog row before reaching the ledger; keep
        -- the database backstop conservative if another service does not.
        provider := 'uncatalogued';
        purpose := 'job';
        cost_microusd := GREATEST(1, COALESCE(p_credits, 1))::bigint * (private.credit_unit_constants()->>'floor_microusd')::numeric;
        RETURN NEXT;
        RETURN;
    END IF;

    provider := v_model.provider;
    purpose := 'job';
    v_units := GREATEST(1, CEIL(GREATEST(1, COALESCE(p_credits, v_model.credits_5s))::numeric
        / v_model.credits_5s)::integer);
    v_cost := v_model.provider_cost_per_unit * v_units;
    -- The render reservation must not follow the retail credit unit: keep the ten units it had before 0637.
    IF p_model_id = 'editor-server-render' THEN
        v_units := 10;
        v_cost := v_model.provider_cost_per_unit * v_units;
    END IF;

    -- Text rows record a worst-case base reply plus explicit worst-case
    -- option costs. Research is exclusive; all other options may combine.
    IF v_model.modality = 'text' THEN
        v_cost := v_model.provider_cost_per_unit;
        IF v_options->>'research' = 'true' THEN
            v_cost := v_cost + COALESCE(v_model.chat_research_extra_cost, 0);
        ELSE
            IF v_options->>'thinking' = 'true' THEN
                v_cost := v_cost + COALESCE(v_model.chat_thinking_extra_cost, 0);
            END IF;
            IF v_options->>'web' = 'true' THEN
                v_cost := v_cost + COALESCE(v_model.chat_web_extra_cost, 0);
            END IF;
            IF v_options->>'images' = 'true' THEN
                v_cost := v_cost + COALESCE(v_model.chat_images_extra_cost, 0);
            END IF;
        END IF;
    END IF;

    cost_microusd := CEIL(v_cost * 1000000)::bigint;
    RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION private.provider_spend_model_cost_pre_0598(TEXT,JSONB,INTEGER) FROM PUBLIC,anon,authenticated,service_role;

-- Latest definition: 0591_crun_suno_music_foundation.sql
CREATE OR REPLACE FUNCTION private.crun_suno_margin_ok(p_credits INTEGER,p_cost_per_request NUMERIC)
RETURNS BOOLEAN LANGUAGE SQL IMMUTABLE SET search_path='' AS $$
 SELECT p_credits IS NOT NULL AND p_credits>0 AND p_cost_per_request IS NOT NULL
  AND p_credits*(private.credit_unit_constants()->>'suno_revenue_per_credit')::numeric >= 2*p_cost_per_request
$$;

REVOKE ALL ON FUNCTION private.crun_suno_margin_ok(INTEGER,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

ALTER TABLE public.model_catalog ADD COLUMN IF NOT EXISTS template_credit_markup NUMERIC(6,3);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                 WHERE conname='model_catalog_template_credit_markup_range' AND conrelid='public.model_catalog'::regclass) THEN
    ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_template_credit_markup_range
      CHECK (template_credit_markup IS NULL OR template_credit_markup BETWEEN 1 AND 10);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.provider_spend_model_cost(p_model_id TEXT,p_inputs JSONB,p_credits INTEGER)
RETURNS TABLE(provider TEXT,purpose TEXT,cost_microusd BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  b JSONB:=p_inputs->'catalog_template_billing';
  expected_provider TEXT;
  markup NUMERIC;
  upstream NUMERIC;
  expected_cost BIGINT;
  expected_credits INTEGER;
BEGIN
  expected_provider:=CASE p_model_id
    WHEN 'crun-catalog-kling-template' THEN 'kling'
    WHEN 'crun-catalog-seedance-template' THEN 'seedance'
    WHEN 'crun-catalog-vidu-template' THEN 'vidu'
    ELSE NULL END;
  IF expected_provider IS NULL THEN
    RETURN QUERY SELECT * FROM private.provider_spend_model_cost_pre_0622(p_model_id,p_inputs,p_credits);
    RETURN;
  END IF;
  IF b IS NULL OR jsonb_typeof(b)<>'object' OR b->>'version' IS NULL OR b->>'version' <> '2'
     OR b->>'provider' IS DISTINCT FROM expected_provider
     OR b->>'catalog_id' !~ ('^'||expected_provider||':[0-9]{1,4}:[0-9]{1,2}:[A-Za-z0-9._-]{1,120}$')
     OR b->>'template_id' !~ '^[A-Za-z0-9._-]{1,120}$'
     OR jsonb_typeof(b->'provider_credits')<>'number' OR jsonb_typeof(b->'cost_microusd')<>'number'
     OR jsonb_typeof(b->'credits')<>'number' THEN
    RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001';
  END IF;
  upstream:=(b->>'provider_credits')::NUMERIC;
  IF upstream<0 OR upstream>100000 THEN RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001'; END IF;
  expected_cost:=GREATEST(1,ceil(upstream*1000000/(private.credit_unit_constants()->>'crun_per_usd')::numeric)::BIGINT);
  SELECT c.template_credit_markup INTO markup FROM public.model_catalog c WHERE c.id=p_model_id;
  IF markup IS NULL THEN RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001'; END IF;
  expected_credits:=GREATEST(1,ceil(upstream*markup)::INTEGER);
  IF expected_credits>10000 OR (b->>'cost_microusd')::BIGINT IS DISTINCT FROM expected_cost
     OR (b->>'credits')::INTEGER IS DISTINCT FROM expected_credits OR p_credits IS DISTINCT FROM expected_credits THEN
    RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001';
  END IF;
  RETURN QUERY SELECT 'crun'::TEXT,'job'::TEXT,expected_cost;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  IF expected_provider IS NOT NULL THEN RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001'; END IF;
  RAISE;
END $$;

REVOKE ALL ON FUNCTION private.provider_spend_model_cost(TEXT,JSONB,INTEGER) FROM PUBLIC,anon,authenticated,service_role;



DO $$ DECLARE affected BIGINT; BEGIN
 UPDATE public.model_catalog c SET credits_5s=v.new_credits,
 provider_cost_per_unit=CASE WHEN c.id='ace-step' THEN 0.0583 ELSE v.cost END,updated_at=now()
 FROM (VALUES
 ('ace-step',0.0536,4,18),
 ('ace-step-add-section',0.0060,1,2),
 ('ace-step-extend',0.0060,1,2),
 ('ace-step-loop',0.0360,5,12),
 ('ace-step-replace-section',0.0120,1,4),
 ('auto-short-32s',0.7000,110,217),
 ('background-remove-fast',0.0025,1,1),
 ('bria-bg-remove',0.0400,3,13),
 ('bria-expand',0.0400,3,13),
 ('chat-claude-opus-5.5',0.1298,8,41),
 ('chat-claude-sonnet-5.5',0.0649,4,21),
 ('chat-deepseek-v4.1-flash',0.0115,2,4),
 ('chat-gemini-3.8-flash',0.0244,2,8),
 ('chat-gpt-6-luna',0.0033,2,2),
 ('chat-gpt-6.1-sol',0.0649,4,21),
 ('chat-grok-4.7',0.0497,3,16),
 ('chat-llama-4-maverick',0.0044,2,2),
 ('chat-ministral-14b',0.0023,2,2),
 ('chat-mistral-small',0.0022,2,2),
 ('clip-edit',0.0010,2,2),
 ('editor-ai-edit-gemini-3.8-flash',0.0244,10,10),
 ('editor-server-render',0.0100,1,4),
 ('elevenlabs-scribe-v2',0.0080,5,5),
 ('flux-2-pro',0.0243,2,8),
 ('flux-2-pro-1k-kie',0.0250,2,8),
 ('hailuo-02-kie',0.1500,9,47),
 ('kling-2.6-pro-kie',0.2670,18,83),
 ('kling-3.0-i2v',0.4369,32,135),
 ('kling-3.0-i2v-kie',0.4369,29,135),
 ('kling-3.0-standard-i2v',0.3398,24,105),
 ('kling-avatar-v2',0.3155,32,98),
 ('kling-o1-swap-crun',0.4854,47,203),
 ('kling-o1-swap-crun-1080',0.6553,47,203),
 ('mureka-audio-upload',0.0100,1,4),
 ('mureka-stems-v3',0.2000,13,62),
 ('mureka-track-add-v8',0.0900,6,28),
 ('nano-banana-kie',0.0146,2,5),
 ('nano-banana-pro-edit',0.1500,9,47),
 ('nano-banana-pro-edit-grsai',0.0271,2,9),
 ('nano-banana-pro-grsai',0.0271,2,9),
 ('qwen3-tts',0.0089,2,3),
 ('sam-audio-target-stem',0.2000,13,62),
 ('sana-1.5-4.8b',0.0100,2,4),
 ('seedance-2.0-fast',0.3246,19,101),
 ('seedance-2.0-photo-kie',1.0250,58,317),
 ('seedance-2.0-reference',0.9369,85,290),
 ('seedream-4',0.0146,2,5),
 ('stable-audio-3-cover',0.0248,2,8),
 ('stable-audio-3-mashup',0.0248,2,8),
 ('stable-audio-3-sample',0.0265,2,9),
 ('suno-sounds',0.0122,2,4),
 ('topaz-upscale',0.0800,5,25),
 ('upscale-2x-clean',0.0146,2,5),
 ('veo-3.1-fast-kie',0.1456,9,45),
 ('veo-3.1-kie',1.0922,70,338),
 ('veo-3.1-lite-kie',0.0728,5,23),
 ('video-agent',2.7200,165,841),
 ('wan-2.5-kie',0.3000,17,93),
 ('crun-catalog-kling-template',1.8268,102,565),
 ('crun-catalog-seedance-template',3.0355,170,938),
 ('crun-catalog-vidu-template',1.3399,75,414)) AS v(id,cost,old_credits,new_credits)
 WHERE c.id=v.id AND c.active AND (
  (c.id='ace-step' AND (c.credits_5s,c.provider_cost_per_unit) IN ((4,0.0536),(18,0.0583)))
  OR (c.id<>'ace-step' AND c.provider_cost_per_unit=v.cost AND c.credits_5s IN(v.old_credits,v.new_credits)));
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 61 THEN RAISE EXCEPTION '0637 active catalog drift: expected 61, updated %',affected; END IF;
END $$;

DO $$
DECLARE affected BIGINT;
BEGIN
  UPDATE public.model_catalog SET template_credit_markup=(private.credit_unit_constants()->>'markup')::numeric, updated_at=now()
   WHERE id IN ('crun-catalog-kling-template','crun-catalog-seedance-template','crun-catalog-vidu-template')
     AND provider='crun' AND (template_credit_markup IS NULL OR template_credit_markup=1.5);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 3 THEN RAISE EXCEPTION 'Expected three CRUN catalogue-template rows to carry the 1.5 markup, updated %', affected; END IF;
END $$;

-- Owner correction: Suno Generate is 12 CRUN credits per request (12/206, four dp).
-- Only Suno routes change; the fal standby stays at its existing recorded cost.
DO $$ DECLARE affected BIGINT; BEGIN
 UPDATE public.model_routes SET cost_per_unit=0.0583,updated_at=now()
 WHERE model_id IN('ace-step','ace-step-1.5') AND supplier='crun'
 AND endpoint='crun:suno/music-generate' AND cost_unit='per_generation'
 AND billing_seconds IS NULL AND cost_per_unit IN(0.0536,0.0583);
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 2 THEN RAISE EXCEPTION '0637 Suno route cost drift: expected 2, updated %',affected; END IF;
END $$;

DO $$ DECLARE affected BIGINT; target RECORD; BEGIN
 FOR target IN SELECT id FROM public.model_catalog WHERE NOT active AND credits_5s>0 ORDER BY id LOOP
 -- Production holds inactive ACE 1.5 on Suno; a fresh replay retains its fal cost.
 UPDATE public.model_catalog SET
 provider_cost_per_unit=CASE WHEN id='ace-step-1.5' AND provider_cost_per_unit=0.0536 THEN 0.0583 ELSE provider_cost_per_unit END,
 credits_5s=greatest(credits_5s,CASE WHEN id='ace-step-1.5' AND provider_cost_per_unit IN(0.0536,0.0583) THEN 18
 WHEN provider='crun'
  THEN ceil(round(provider_cost_per_unit*(private.credit_unit_constants()->>'crun_per_usd')::numeric,1)*(private.credit_unit_constants()->>'markup')::numeric)
  ELSE ceil(provider_cost_per_unit*(private.credit_unit_constants()->>'supplier_per_usd')::numeric) END),updated_at=now()
 WHERE id=target.id AND NOT active AND credits_5s>0;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 inactive catalog drift: %',target.id; END IF;
 END LOOP;
 UPDATE public.model_catalog SET credits_5s=203,updated_at=now()
 WHERE id='kling-o1-reference' AND credits_5s IN(47,135,203) AND provider_cost_per_unit=0.4369;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 swap offer drift: updated %',affected; END IF;
 IF EXISTS(SELECT 1 FROM public.model_catalog WHERE active AND
  (CASE WHEN id='clip-edit' THEN provider_cost_per_unit*5 ELSE provider_cost_per_unit END)*1000000
    >credits_5s::numeric*(private.credit_unit_constants()->>'floor_microusd')::numeric) THEN RAISE EXCEPTION '0637 active row below floor'; END IF;
END $$;

DO $$ DECLARE affected BIGINT; target RECORD; BEGIN
 FOR target IN SELECT id FROM public.model_catalog WHERE chat_thinking_extra_credits IS NOT NULL ORDER BY id LOOP
 UPDATE public.model_catalog SET chat_thinking_extra_credits=greatest(chat_thinking_extra_credits,
  ceil(chat_thinking_extra_cost*(private.credit_unit_constants()->>'supplier_per_usd')::numeric)),updated_at=now()
 WHERE id=target.id AND chat_thinking_extra_credits IS NOT NULL;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 thinking extras count drift'; END IF;
 END LOOP;
END $$;

ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_chat_thinking_check;
ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_chat_thinking_check CHECK (
    num_nonnulls(chat_thinking_effort, chat_thinking_max_reply_tokens, chat_thinking_extra_credits, chat_thinking_extra_cost) IN (0, 4)
    AND (chat_thinking_effort IS NULL OR chat_thinking_effort IN ('none', 'minimal', 'low', 'medium', 'high'))
    AND (chat_thinking_max_reply_tokens IS NULL OR chat_thinking_max_reply_tokens BETWEEN 256 AND 8192)
    AND (chat_thinking_max_reply_tokens IS NULL OR chat_thinking_max_reply_tokens >= COALESCE(chat_max_reply_tokens, 1024))
    AND (chat_thinking_extra_credits IS NULL OR (chat_thinking_extra_credits >= 1 AND chat_thinking_extra_cost > 0
         AND chat_thinking_extra_credits >= ceil(chat_thinking_extra_cost / ((private.credit_unit_constants()->>'floor_microusd')::numeric/1000000))))
);

DO $$ DECLARE affected BIGINT; target RECORD; BEGIN
 FOR target IN SELECT id FROM public.model_catalog WHERE chat_web_extra_credits IS NOT NULL ORDER BY id LOOP
 UPDATE public.model_catalog SET chat_web_extra_credits=greatest(chat_web_extra_credits,
  ceil(chat_web_extra_cost*(private.credit_unit_constants()->>'supplier_per_usd')::numeric)),updated_at=now()
 WHERE id=target.id AND chat_web_extra_credits IS NOT NULL;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 web extras count drift'; END IF;
 END LOOP;
END $$;

ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_chat_web_check;
ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_chat_web_check CHECK (
    num_nonnulls(chat_web_extra_credits, chat_web_extra_cost) IN (0, 2)
    AND (chat_web_extra_credits IS NULL OR (chat_web_extra_credits >= 1 AND chat_web_extra_cost > 0
         AND chat_web_extra_credits >= ceil(chat_web_extra_cost / ((private.credit_unit_constants()->>'floor_microusd')::numeric/1000000))))
);

DO $$ DECLARE affected BIGINT; target RECORD; BEGIN
 FOR target IN SELECT id FROM public.model_catalog WHERE chat_images_extra_credits IS NOT NULL ORDER BY id LOOP
 UPDATE public.model_catalog SET chat_images_extra_credits=greatest(chat_images_extra_credits,
  ceil(chat_images_extra_cost*(private.credit_unit_constants()->>'supplier_per_usd')::numeric)),updated_at=now()
 WHERE id=target.id AND chat_images_extra_credits IS NOT NULL;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 images extras count drift'; END IF;
 END LOOP;
END $$;

ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_chat_images_check;
ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_chat_images_check CHECK (
    num_nonnulls(chat_images_extra_credits, chat_images_extra_cost) IN (0, 2)
    AND (chat_images_extra_credits IS NULL OR (chat_images_extra_credits >= 1 AND chat_images_extra_cost > 0
         AND chat_images_extra_credits >= ceil(chat_images_extra_cost / ((private.credit_unit_constants()->>'floor_microusd')::numeric/1000000))))
);

DO $$ DECLARE affected BIGINT; target RECORD; BEGIN
 FOR target IN SELECT id FROM public.model_catalog WHERE chat_long_text_extra_credits IS NOT NULL ORDER BY id LOOP
 UPDATE public.model_catalog SET chat_long_text_extra_credits=greatest(chat_long_text_extra_credits,
  ceil(chat_long_text_extra_cost*(private.credit_unit_constants()->>'supplier_per_usd')::numeric)),updated_at=now()
 WHERE id=target.id AND chat_long_text_extra_credits IS NOT NULL;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 long_text extras count drift'; END IF;
 END LOOP;
END $$;

ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_chat_long_text_check;
ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_chat_long_text_check CHECK (
    num_nonnulls(chat_long_text_extra_credits, chat_long_text_extra_cost) IN (0, 2)
    AND (chat_long_text_extra_credits IS NULL OR (chat_long_text_extra_credits >= 1 AND chat_long_text_extra_cost > 0
         AND chat_long_text_extra_credits >= ceil(chat_long_text_extra_cost / ((private.credit_unit_constants()->>'floor_microusd')::numeric/1000000))))
);

DO $$ DECLARE affected BIGINT; target RECORD; BEGIN
 FOR target IN SELECT id FROM public.model_catalog WHERE chat_research_extra_credits IS NOT NULL ORDER BY id LOOP
 UPDATE public.model_catalog SET chat_research_extra_credits=greatest(chat_research_extra_credits,
  ceil(chat_research_extra_cost*(private.credit_unit_constants()->>'supplier_per_usd')::numeric)),updated_at=now()
 WHERE id=target.id AND chat_research_extra_credits IS NOT NULL;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637 research extras count drift'; END IF;
 END LOOP;
END $$;

ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_chat_research_check;
ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_chat_research_check CHECK (
    num_nonnulls(chat_research_extra_credits, chat_research_extra_cost, chat_research_write_max_tokens, chat_research_search_model) IN (0, 4)
    AND (chat_research_extra_credits IS NULL OR (
        chat_research_extra_credits >= 1
        AND chat_research_extra_cost > 0
        AND chat_research_extra_credits >= ceil(chat_research_extra_cost / ((private.credit_unit_constants()->>'floor_microusd')::numeric/1000000))
        AND chat_research_write_max_tokens BETWEEN 256 AND 8192
        AND chat_research_search_model ~ '^[a-z0-9][a-z0-9._:/-]{0,100}$'))
);

ALTER TABLE public.credit_packs DROP CONSTRAINT IF EXISTS credit_packs_sticker_floor;
ALTER TABLE public.credit_packs ADD CONSTRAINT credit_packs_sticker_floor CHECK(price_usd_cents::bigint*1000>=credits::bigint*643);
ALTER TABLE public.credit_packs DROP CONSTRAINT IF EXISTS credit_packs_net_floor;
ALTER TABLE public.credit_packs ADD CONSTRAINT credit_packs_net_floor CHECK(
 CASE sales_channel WHEN 'web' THEN price_usd_cents::bigint*91745-5000000>=credits::bigint*64900
 WHEN 'ios' THEN price_usd_cents::bigint*70000>=credits::bigint*64900
 WHEN 'android' THEN price_usd_cents::bigint*70000>=credits::bigint*64900 ELSE false END);
COMMENT ON CONSTRAINT credit_packs_net_floor ON public.credit_packs IS
 'Net >= $0.00649/credit: web 8.255% + 50c, stores 30%; cents times 100000.';
ALTER TABLE public.credit_subscription_plans DROP CONSTRAINT IF EXISTS credit_subscription_plans_price_floor;
ALTER TABLE public.credit_subscription_plans ADD CONSTRAINT credit_subscription_plans_price_floor CHECK(price_usd_cents::bigint*1000>=credits::bigint*649);
DO $$ DECLARE affected BIGINT; BEGIN
 INSERT INTO public.credit_packs(id,sales_channel,credits,price_usd_cents,active)
 VALUES('web-1050','web',1050,999,true),('web-2620','web',2620,2499,true),('web-7870','web',7870,7499,true)
 ON CONFLICT(id) DO NOTHING;
 IF (SELECT count(*) FROM public.credit_packs WHERE sales_channel='web' AND
  ((id='web-1050' AND credits=1050 AND price_usd_cents=999) OR
   (id='web-2620' AND credits=2620 AND price_usd_cents=2499) OR
   (id='web-7870' AND credits=7870 AND price_usd_cents=7499)))<>3 THEN RAISE EXCEPTION '0637 new pack drift'; END IF;
 UPDATE public.credit_packs SET active=false,updated_at=now() WHERE id IN('web-156','web-392','web-1177') AND sales_channel='web';
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 3 THEN RAISE EXCEPTION '0637 expected three old web packs'; END IF;
 UPDATE public.credit_packs p SET credits=v.new_credits,updated_at=now()
 FROM (VALUES('156',156,1050,999),('392',392,2620,2499),('1177',1177,7870,7499)) v(suffix,old_credits,new_credits,price)
 WHERE p.sales_channel IN('ios','android') AND p.id=p.sales_channel||'-'||v.suffix
 AND p.store_product_id='ai.veyrnox.credits.'||v.suffix AND p.price_usd_cents=v.price AND p.credits IN(v.old_credits,v.new_credits);
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 6 THEN RAISE EXCEPTION '0637 expected six store packs'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.admin_editable_pack_ids() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT ARRAY['web-1050','web-2620','web-7870']::text[]; $$;
REVOKE ALL ON FUNCTION public.admin_editable_pack_ids() FROM PUBLIC,anon,authenticated,service_role;

CREATE TEMP TABLE reprice_0637_plans(id TEXT,price INTEGER,old_credits INTEGER,new_credits INTEGER) ON COMMIT DROP;
INSERT INTO reprice_0637_plans VALUES
 ('lite-monthly',1000,157,1050),('starter-monthly',1900,297,2000),('plus-monthly',5900,924,6200),('ultra-monthly',12900,2011,13450),
 ('lite-yearly',9699,157,1050),('starter-yearly',18299,297,2000),('plus-yearly',56900,924,6200),('ultra-yearly',123840,2011,13450);
DO $$ DECLARE affected BIGINT; BEGIN
 IF (SELECT first_run FROM reprice_0637_state) THEN
  CREATE TEMP TABLE reprice_0637_snapshots ON COMMIT DROP AS
   SELECT s.id,COALESCE(p.new_credits,ceil(s.credits::numeric*67/10)::integer) credits
   FROM public.credit_subscriptions s LEFT JOIN reprice_0637_plans p ON p.id=s.plan_id AND p.price=s.price_usd_cents
   WHERE s.status IN('pending','active','past_due');
  UPDATE public.credit_subscriptions s SET credits=v.credits,updated_at=now() FROM reprice_0637_snapshots v WHERE s.id=v.id;
  IF EXISTS(SELECT 1 FROM reprice_0637_snapshots v JOIN public.credit_subscriptions s ON s.id=v.id WHERE s.credits<>v.credits)
   THEN RAISE EXCEPTION '0637 subscription snapshot still in old units'; END IF;
 END IF;
 UPDATE public.credit_subscription_plans p SET credits=v.new_credits,updated_at=now() FROM reprice_0637_plans v
 WHERE p.id=v.id AND p.price_usd_cents=v.price AND p.credits IN(v.old_credits,v.new_credits);
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 8 THEN RAISE EXCEPTION '0637 plan drift: expected eight plans, updated %',affected; END IF;
END $$;

-- Latest definition: 0127_signup_grant_ten_credits.sql
CREATE OR REPLACE FUNCTION public.signup_grant_base(p_auth_id TEXT, p_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
BEGIN
    v_user_id := public.provision_user(p_auth_id, p_email);

    -- Lock the balance row so two replays can't both pass the probe.
    PERFORM 1 FROM public.credit_balances WHERE user_id = v_user_id FOR UPDATE;

    IF NOT EXISTS (
        SELECT 1 FROM public.ledger_entries
        WHERE user_id = v_user_id AND reason = 'grant:signup'
    ) THEN
        INSERT INTO public.ledger_entries (user_id, delta, free_delta, reason, job_id)
        VALUES (v_user_id, 65, 65, 'grant:signup', NULL);
        UPDATE public.credit_balances
        SET balance = balance + 65, free_balance = free_balance + 65, updated_at = now()
        WHERE user_id = v_user_id;
    END IF;

    RETURN v_user_id;
END $$;

REVOKE ALL ON FUNCTION public.signup_grant_base(TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.signup_grant_base(TEXT,TEXT) TO service_role;

-- Latest definition: 0368_daily_checkin.sql
CREATE OR REPLACE FUNCTION public.daily_checkin(p_auth_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    u public.users%ROWTYPE;
    s public.checkin_streaks%ROWTYPE;
    today date := (now() AT TIME ZONE 'utc')::date;
    n integer; reward integer; balance integer; result jsonb;
BEGIN
    -- auth_id is text (erasure replaces it with a tombstone), NOT the internal UUID.
    -- Lock users first like erase_account. The exception block releases this lock
    -- on BUSY, allowing the balance-first dispute writer to acquire users next.
    SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id::text FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE'); END IF;
    SELECT b.balance INTO balance FROM public.credit_balances b WHERE b.user_id = u.id FOR UPDATE NOWAIT;
    IF NOT FOUND OR u.deleted_at IS NOT NULL OR u.frozen_at IS NOT NULL
       OR private.account_deletion_blockers(u.id, p_auth_id::text) && ARRAY['account_on_hold']::text[] THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;
    -- Like 0071, permit migration replay without Supabase Auth in bare Postgres.
    -- Where Auth exists, both a missing Auth row and an unconfirmed email refuse rewards.
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_tables WHERE schemaname = 'auth' AND tablename = 'users') THEN
        IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_auth_id AND email_confirmed_at IS NOT NULL) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
    END IF;
    SELECT * INTO s FROM public.checkin_streaks WHERE user_id = u.id;
    IF s.last_checkin_date = today THEN
        RETURN jsonb_build_object('ok', true, 'already_claimed', true, 'streak', s.streak,
            'day', least(s.streak, 6), 'credits', 0, 'balance_after', balance);
    END IF;
    n := CASE WHEN s.last_checkin_date = today - 1 THEN s.streak + 1 ELSE 1 END;
    reward := CASE least(n, 6) WHEN 1 THEN 7 WHEN 2 THEN 7 WHEN 3 THEN 13 WHEN 4 THEN 13 WHEN 5 THEN 13 ELSE 20 END;
    result := public.ledger_grant(u.id, reward, 'grant:checkin', to_char(today, 'YYYY-MM-DD'));
    IF result->>'ok' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'checkin grant failed'; -- atomic rollback; route never exposes this message
    END IF;
    IF (result->>'idempotent')::boolean THEN
        -- Repair a missing/stale cache row from the immutable daily grant history.
        WITH RECURSIVE days(d) AS (
            SELECT today
            UNION ALL
            SELECT d - 1 FROM days WHERE EXISTS (
                SELECT 1 FROM public.ledger_entries e WHERE e.user_id = u.id
                AND e.reason = 'grant:checkin#' || to_char(d - 1, 'YYYY-MM-DD')
            )
        ) SELECT count(*)::integer INTO n FROM days;
    END IF;
    INSERT INTO public.checkin_streaks(user_id, streak, last_checkin_date, updated_at)
    VALUES (u.id, n, today, now()) ON CONFLICT (user_id) DO UPDATE
        SET streak = EXCLUDED.streak, last_checkin_date = EXCLUDED.last_checkin_date, updated_at = EXCLUDED.updated_at;
    RETURN jsonb_build_object('ok', true, 'already_claimed', (result->>'idempotent')::boolean,
        'streak', n, 'day', least(n, 6), 'credits', CASE WHEN (result->>'idempotent')::boolean THEN 0 ELSE reward END,
        'balance_after', (result->>'balance_after')::integer);
EXCEPTION WHEN lock_not_available THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CHECKIN_BUSY');
END $$;

REVOKE ALL ON FUNCTION public.daily_checkin(uuid) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.daily_checkin(uuid) TO service_role;

-- Mark only credited purchases whose reward has not been settled at the switch.
-- The purchase snapshot and released rewards remain historical; this marker also
-- covers first purchases that the hourly sweep has not qualified yet.
ALTER TABLE public.top_ups ADD COLUMN IF NOT EXISTS referral_reprice_0637 BOOLEAN NOT NULL DEFAULT false;
DO $$
BEGIN
 IF (SELECT first_run FROM reprice_0637_state) THEN
  IF EXISTS (SELECT 1 FROM public.reconcile_referrals()) THEN
   RAISE EXCEPTION '0637: referral drift before conversion';
  END IF;
  UPDATE public.top_ups t SET referral_reprice_0637=true
   WHERE t.status='credited' AND t.credited_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w WHERE w.top_up_id=t.id AND w.status<>'pending');
  UPDATE public.referral_rewards SET credits=ceil(credits::numeric*67/10)::integer WHERE status='pending';
 END IF;
END $$;

DO $$ DECLARE affected BIGINT; BEGIN
 UPDATE public.model_catalog
 SET editor_render_rates=jsonb_set(editor_render_rates,'{flat_credits}','67'::jsonb),updated_at=now()
 WHERE id='editor-server-render' AND provider='concat-render'
  AND (editor_render_rates->>'flat_credits')::integer IN (10,67);
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION '0637: editor flat price drift, updated %',affected; END IF;
END $$;

-- Latest definition: 0345_referral_sweep_fairness.sql
CREATE OR REPLACE FUNCTION public.referral_sweep(p_limit INTEGER DEFAULT 200)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_qualified INTEGER := 0; v_released INTEGER := 0; v_cancelled INTEGER := 0; v_deferred INTEGER := 0;
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    w public.referral_rewards%ROWTYPE; t public.top_ups%ROWTYPE; v_grant JSONB; v_n INTEGER; v_sum INTEGER;
    v_frozen_friend BOOLEAN; v_ok_referrer BOOLEAN;
    v_clawed INTEGER := 0; v_short INTEGER := 0; v_target INTEGER; v_owed INTEGER; v_take INTEGER;
    v_bal INTEGER; v_free INTEGER; v_sub INTEGER; v_disputed BOOLEAN;
BEGIN
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN p_limit := 200; END IF;

    -- 1. Qualify: the friend's first credited Pack, once. Reward = 10% of its Credits, rounded down; a Pack too small to earn a whole Credit earns none.
    INSERT INTO public.referral_rewards (referee_user_id, referrer_user_id, top_up_id, credits, eligible_at)
    SELECT r.referee_user_id, r.referrer_user_id, t0.id, (CASE WHEN t0.referral_reprice_0637 THEN ceil((t0.credits::BIGINT * 10 / 100)::numeric * 67 / 10) ELSE (t0.credits::BIGINT * 10 / 100) END)::INTEGER, t0.credited_at + interval '14 days'
      FROM public.referrals r
      JOIN LATERAL (SELECT x.* FROM public.top_ups x
                     WHERE x.user_id = r.referee_user_id AND x.status = 'credited' AND x.credited_at IS NOT NULL
                     ORDER BY x.credited_at, x.id LIMIT 1) t0 ON true
     WHERE (t0.credits::BIGINT * 10 / 100) > 0
       AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w0 WHERE w0.referee_user_id = r.referee_user_id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_qualified = ROW_COUNT;

    -- 2. Release what is due. SKIP LOCKED so two overlapping runs never take the same row.
    FOR w IN SELECT * FROM public.referral_rewards
              WHERE status = 'pending' AND eligible_at <= now()
              ORDER BY COALESCE(last_swept_at, eligible_at), referee_user_id LIMIT p_limit FOR UPDATE SKIP LOCKED
    LOOP
        SELECT * INTO t FROM public.top_ups WHERE id = w.top_up_id;

        -- A refund (any amount) cancels it. A dispute is a Freeze tied to this Pack (account_actions), which also cancels.
        IF t.refunded_cents > 0 OR t.clawed_back_credits > 0 THEN
            UPDATE public.referral_rewards SET status = 'cancelled', cancel_reason = 'refunded' WHERE referee_user_id = w.referee_user_id;
            v_cancelled := v_cancelled + 1; CONTINUE;
        END IF;
        IF EXISTS (SELECT 1 FROM public.account_actions a WHERE a.user_id = w.referee_user_id AND a.action = 'freeze' AND a.top_up_id = w.top_up_id) THEN
            UPDATE public.referral_rewards SET status = 'cancelled', cancel_reason = 'disputed' WHERE referee_user_id = w.referee_user_id;
            v_cancelled := v_cancelled + 1; CONTINUE;
        END IF;

        -- Either account frozen (for any other reason), or the referrer not a signed-up account: wait, it may clear.
        SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = w.referee_user_id AND u.frozen_at IS NOT NULL) INTO v_frozen_friend;
        SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = w.referrer_user_id AND u.frozen_at IS NULL)
           AND EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.user_id = w.referrer_user_id AND l.reason = 'grant:signup') INTO v_ok_referrer;
        IF v_frozen_friend OR NOT v_ok_referrer THEN
            UPDATE public.referral_rewards SET last_swept_at = now() WHERE referee_user_id = w.referee_user_id;
            v_deferred := v_deferred + 1; CONTINUE;
        END IF;

        -- Monthly caps, counted under a per-referrer lock so two runs cannot both pass the check.
        PERFORM pg_advisory_xact_lock(hashtextextended('referral:' || w.referrer_user_id::text, 0));
        SELECT count(*)::int, COALESCE(sum(credits), 0)::int INTO v_n, v_sum FROM public.referral_rewards
         WHERE referrer_user_id = w.referrer_user_id AND status = 'released' AND released_at >= v_month_start;
        IF v_n >= 20 OR v_sum + w.credits > 13400 THEN
            UPDATE public.referral_rewards SET last_swept_at = now() WHERE referee_user_id = w.referee_user_id;
            v_deferred := v_deferred + 1; CONTINUE;
        END IF;

        v_grant := public.ledger_grant(w.referrer_user_id, w.credits, 'grant:referral', 'referral-' || w.referee_user_id::text);
        IF v_grant IS NULL OR (v_grant->>'ok')::boolean IS NOT TRUE THEN
            UPDATE public.referral_rewards SET last_swept_at = now() WHERE referee_user_id = w.referee_user_id;
            v_deferred := v_deferred + 1; CONTINUE;
        END IF;
        UPDATE public.referral_rewards
           SET status = 'released', released_at = now(),
               ledger_entry_id = COALESCE((v_grant->>'entry_id')::uuid,
                   (SELECT l.id FROM public.ledger_entries l WHERE l.user_id = w.referrer_user_id AND l.reason = 'grant:referral#referral-' || w.referee_user_id::text))
         WHERE referee_user_id = w.referee_user_id;
        v_released := v_released + 1;
    END LOOP;

    -- 3. Claw back what was released and then refunded or disputed. Refund: the share of the reward matching the share refunded (a later,
    -- larger refund takes the difference). Dispute (a Freeze tied to the Pack): the whole reward. It takes only Pack Credits the referrer still
    -- has (never Free or Subscription Credits, never below zero); what cannot be taken is recorded as a shortfall and not chased.
    FOR w IN SELECT rw.* FROM public.referral_rewards rw JOIN public.top_ups tt ON tt.id = rw.top_up_id
              WHERE rw.status = 'released' AND rw.clawed_back_credits + rw.clawback_shortfall < rw.credits
                AND (tt.refunded_cents > 0 OR EXISTS (SELECT 1 FROM public.account_actions a
                       WHERE a.user_id = rw.referee_user_id AND a.action = 'freeze' AND a.top_up_id = rw.top_up_id))
              ORDER BY rw.released_at, rw.referee_user_id LIMIT p_limit FOR UPDATE OF rw SKIP LOCKED
    LOOP
        SELECT * INTO t FROM public.top_ups WHERE id = w.top_up_id;
        SELECT EXISTS (SELECT 1 FROM public.account_actions a WHERE a.user_id = w.referee_user_id AND a.action = 'freeze' AND a.top_up_id = w.top_up_id) INTO v_disputed;
        v_target := CASE WHEN v_disputed THEN w.credits
                         ELSE LEAST(w.credits, (w.credits::BIGINT * t.refunded_cents / t.price_usd_cents)::INTEGER) END;
        v_owed := v_target - w.clawed_back_credits - w.clawback_shortfall;
        IF v_owed <= 0 THEN CONTINUE; END IF;

        SELECT b.balance, b.free_balance, b.subscription_balance INTO v_bal, v_free, v_sub
          FROM public.credit_balances b WHERE b.user_id = w.referrer_user_id FOR UPDATE;
        v_take := GREATEST(0, LEAST(v_owed, COALESCE(v_bal, 0) - COALESCE(v_free, 0) - COALESCE(v_sub, 0)));
        IF v_take > 0 THEN
            INSERT INTO public.ledger_entries (user_id, delta, free_delta, reason, job_id)
            VALUES (w.referrer_user_id, -v_take, 0, 'reverse:referral', NULL);
            UPDATE public.credit_balances SET balance = balance - v_take, updated_at = now() WHERE user_id = w.referrer_user_id;
        END IF;
        UPDATE public.referral_rewards
           SET clawed_back_credits = clawed_back_credits + v_take, clawback_shortfall = clawback_shortfall + (v_owed - v_take), last_clawback_at = now()
         WHERE referee_user_id = w.referee_user_id;
        v_clawed := v_clawed + v_take; v_short := v_short + (v_owed - v_take);
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'qualified', v_qualified, 'released', v_released, 'cancelled', v_cancelled, 'deferred', v_deferred,
                              'clawed_back', v_clawed, 'shortfall', v_short);
END $$;

REVOKE ALL ON FUNCTION public.referral_sweep(INTEGER) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.referral_sweep(INTEGER) TO service_role;

-- Latest definition: 0219_referral_clawback.sql
CREATE OR REPLACE FUNCTION public.reconcile_referrals()
RETURNS TABLE (problem TEXT, referee_user_id UUID, detail TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT 'released_without_ledger_entry'::text, w.referee_user_id, 'no matching grant:referral row'::text
      FROM public.referral_rewards w
     WHERE w.status = 'released'
       AND NOT EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.id = w.ledger_entry_id AND l.user_id = w.referrer_user_id AND l.delta = w.credits
                          AND l.reason = 'grant:referral#referral-' || w.referee_user_id::text)
    UNION ALL
    SELECT 'ledger_entry_without_released_reward', NULL::uuid, l.reason
      FROM public.ledger_entries l
     WHERE l.reason LIKE 'grant:referral#referral-%'
       AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w WHERE w.ledger_entry_id = l.id AND w.status = 'released')
    UNION ALL
    SELECT 'reward_not_ten_percent_of_first_pack', w.referee_user_id, format('reward %s, pack %s', w.credits, t.credits)
      FROM public.referral_rewards w JOIN public.top_ups t ON t.id = w.top_up_id
     WHERE w.credits <> (CASE WHEN t.referral_reprice_0637 THEN ceil((t.credits::bigint * 10 / 100)::numeric * 67 / 10) ELSE (t.credits::bigint * 10 / 100) END)::int OR t.user_id <> w.referee_user_id OR t.status <> 'credited'
    UNION ALL
    SELECT 'referrer_over_monthly_cap', NULL::uuid, format('%s: %s rewards, %s credits', x.referrer_user_id, x.n, x.total)
      FROM (SELECT referrer_user_id, date_trunc('month', released_at AT TIME ZONE 'UTC') AS m, count(*) AS n, sum(credits) AS total
              FROM public.referral_rewards WHERE status = 'released' GROUP BY 1, 2) x
     WHERE x.n > 20 OR x.total > 13400
    UNION ALL
    SELECT 'clawback_ledger_mismatch', NULL::uuid, format('%s: ledger %s, rewards %s', COALESCE(l.user_id, c.referrer_user_id), COALESCE(l.taken, 0), COALESCE(c.recorded, 0))
      FROM (SELECT user_id, sum(-delta)::int AS taken FROM public.ledger_entries WHERE reason = 'reverse:referral' GROUP BY user_id) l
      FULL JOIN (SELECT referrer_user_id, sum(clawed_back_credits)::int AS recorded FROM public.referral_rewards GROUP BY referrer_user_id) c ON c.referrer_user_id = l.user_id
     WHERE COALESCE(l.taken, 0) <> COALESCE(c.recorded, 0)
$$;

REVOKE ALL ON FUNCTION public.reconcile_referrals() FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.reconcile_referrals() TO service_role;

-- Latest definition: 0481_music_tail_extend.sql
CREATE OR REPLACE FUNCTION public.music_create_extend_quote(
    p_auth_id TEXT,p_song_id UUID,p_version_id UUID,p_prompt TEXT,
    p_rights_confirmed BOOLEAN,p_source_duration_seconds NUMERIC
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_user UUID; v_model public.model_catalog%ROWTYPE; v_title TEXT;
    v_prompt UUID; v_quote public.music_generation_quotes%ROWTYPE; v_balance INTEGER;
BEGIN
    IF p_song_id IS NULL OR p_version_id IS NULL OR p_rights_confirmed IS DISTINCT FROM true
       OR p_prompt IS NULL OR char_length(btrim(p_prompt)) NOT BETWEEN 1 AND 500
       OR p_source_duration_seconds NOT BETWEEN 1 AND 120 THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
    IF NOT private.music_paid_plan_active(v_user) THEN
        RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE');
    END IF;
    SELECT s.title INTO v_title FROM public.music_songs s
    JOIN public.music_song_versions v ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
    WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active'
      AND s.current_version_id=p_version_id FOR SHARE OF s,v;
    IF v_title IS NULL THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
    IF (SELECT count(*) FROM public.music_generation_quotes
        WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=20 THEN
        RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60);
    END IF;
    SELECT * INTO v_model FROM public.model_catalog WHERE id='ace-step-extend';
    IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
       OR v_model.modality<>'audio-to-audio'
       OR v_model.provider_endpoint<>'fal-ai/ace-step/audio-outpaint'
       OR v_model.credits_5s<=0 OR v_model.provider_cost_per_unit<>0.0060::numeric
       OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE');
    END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
    INSERT INTO public.music_prompt_specs(user_id,mode,model_id,title,prompt,instrumental,
        schema_version,source_song_id,source_version_id,source_duration_seconds,
        source_rights_version,extend_seconds_after)
    VALUES(v_user,'extend',v_model.id,v_title,btrim(p_prompt),true,'music-extend-v1',
        p_song_id,p_version_id,p_source_duration_seconds,'music-extend-source-rights-v1',30)
    RETURNING id INTO v_prompt;
    INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,
        unit_credits,total_credits,catalog_updated_at,expires_at)
    VALUES(v_user,v_prompt,v_model.id,v_model.provider_endpoint,v_model.credits_5s,
        v_model.credits_5s*2,v_model.updated_at,now()+interval '5 minutes')
    RETURNING * INTO v_quote;
    RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_quote.model_id,
        'unit_credits',v_quote.unit_credits,'total_credits',v_quote.total_credits,
        'balance',v_balance,'balance_after',v_balance-v_quote.total_credits,
        'affordable',v_balance>=v_quote.total_credits,'expires_at',v_quote.expires_at,
        'source_duration_seconds',p_source_duration_seconds,'extend_seconds_after',30);
END $$;

REVOKE ALL ON FUNCTION public.music_create_extend_quote(TEXT,UUID,UUID,TEXT,BOOLEAN,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_extend_quote(TEXT,UUID,UUID,TEXT,BOOLEAN,NUMERIC) TO service_role;

-- Latest definition: 0479_music_source_cover.sql
CREATE OR REPLACE FUNCTION public.music_create_cover_quote(
    p_auth_id TEXT,p_song_id UUID,p_version_id UUID,p_prompt TEXT,
    p_source_influence INTEGER,p_rights_confirmed BOOLEAN,p_source_duration_seconds NUMERIC
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_user UUID; v_model public.model_catalog%ROWTYPE; v_title TEXT;
    v_prompt UUID; v_quote public.music_generation_quotes%ROWTYPE; v_balance INTEGER;
BEGIN
    IF p_song_id IS NULL OR p_version_id IS NULL OR p_rights_confirmed IS DISTINCT FROM true
       OR p_prompt IS NULL OR char_length(btrim(p_prompt)) NOT BETWEEN 1 AND 500
       OR p_source_influence NOT BETWEEN 10 AND 90
       OR p_source_duration_seconds NOT BETWEEN 1 AND 120 THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
    IF NOT private.music_paid_plan_active(v_user) THEN
        RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE');
    END IF;
    SELECT s.title INTO v_title FROM public.music_songs s
    JOIN public.music_song_versions v ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
    WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active'
      AND s.current_version_id=p_version_id FOR SHARE OF s,v;
    IF v_title IS NULL THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
    IF (SELECT count(*) FROM public.music_generation_quotes
        WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=20 THEN
        RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60);
    END IF;
    SELECT * INTO v_model FROM public.model_catalog WHERE id='stable-audio-3-cover';
    IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
       OR v_model.modality<>'audio-to-audio'
       OR v_model.provider_endpoint<>'fal-ai/stable-audio-3/small/music/audio-to-audio'
       OR v_model.credits_5s<=0 OR v_model.provider_cost_per_unit<>0.0248::numeric
       OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE');
    END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
    INSERT INTO public.music_prompt_specs(user_id,mode,model_id,title,prompt,instrumental,
        schema_version,source_song_id,source_version_id,source_duration_seconds,
        source_influence,source_rights_version)
    VALUES(v_user,'cover',v_model.id,v_title,btrim(p_prompt),true,'music-cover-v1',
        p_song_id,p_version_id,p_source_duration_seconds,p_source_influence,
        'music-cover-source-rights-v1') RETURNING id INTO v_prompt;
    INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,
        unit_credits,total_credits,catalog_updated_at,expires_at)
    VALUES(v_user,v_prompt,v_model.id,v_model.provider_endpoint,v_model.credits_5s,
        v_model.credits_5s*2,v_model.updated_at,now()+interval '5 minutes')
    RETURNING * INTO v_quote;
    RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_quote.model_id,
        'unit_credits',v_quote.unit_credits,'total_credits',v_quote.total_credits,
        'balance',v_balance,'balance_after',v_balance-v_quote.total_credits,
        'affordable',v_balance>=v_quote.total_credits,'expires_at',v_quote.expires_at,
        'source_duration_seconds',p_source_duration_seconds,'source_influence',p_source_influence);
END $$;

REVOKE ALL ON FUNCTION public.music_create_cover_quote(TEXT,UUID,UUID,TEXT,INTEGER,BOOLEAN,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_cover_quote(TEXT,UUID,UUID,TEXT,INTEGER,BOOLEAN,NUMERIC) TO service_role;

-- Latest definition: 0480_music_stem_archives.sql
CREATE OR REPLACE FUNCTION public.music_create_stem_quote(
    p_auth_id TEXT,p_song_id UUID,p_version_id UUID,p_rights_confirmed BOOLEAN
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_user UUID; v_model public.model_catalog%ROWTYPE; v_quote public.music_stem_quotes%ROWTYPE;
    v_balance INTEGER;
BEGIN
    IF p_song_id IS NULL OR p_version_id IS NULL OR p_rights_confirmed IS DISTINCT FROM true THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
    IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
    IF NOT EXISTS(SELECT 1 FROM public.music_songs s
        JOIN public.music_song_versions v ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
        JOIN public.assets a ON a.id=v.audio_asset_id
        WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active'
          AND s.current_version_id=p_version_id AND a.mime_type IN ('audio/mpeg','audio/mp3')
          AND a.size_bytes<=10485760 FOR SHARE OF s,v,a) THEN
        RETURN jsonb_build_object('ok',false,'code','FORMAT_UNAVAILABLE');
    END IF;
    IF (SELECT count(*) FROM public.music_stem_quotes
        WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=10 THEN
        RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60);
    END IF;
    SELECT * INTO v_model FROM public.model_catalog WHERE id='mureka-stems-v3';
    IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
       OR v_model.provider_endpoint<>'mureka/api/song/stem' OR v_model.modality<>'audio-to-audio'
       OR v_model.credits_5s<=0 OR v_model.provider_cost_per_unit<>0.2000::numeric
       OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE');
    END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
    INSERT INTO public.music_stem_quotes(user_id,song_id,source_version_id,model_id,
        provider_endpoint,unit_credits,catalog_updated_at,source_rights_version,expires_at)
    VALUES(v_user,p_song_id,p_version_id,v_model.id,v_model.provider_endpoint,v_model.credits_5s,
        v_model.updated_at,'music-stem-source-rights-v1',now()+interval '5 minutes')
    RETURNING * INTO v_quote;
    RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_quote.model_id,
        'total_credits',v_quote.unit_credits,'balance',v_balance,
        'balance_after',v_balance-v_quote.unit_credits,'affordable',v_balance>=v_quote.unit_credits,
        'expires_at',v_quote.expires_at,'outputs',jsonb_build_array('vocals','instrumental'));
END $$;

REVOKE ALL ON FUNCTION public.music_create_stem_quote(TEXT,UUID,UUID,BOOLEAN) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_stem_quote(TEXT,UUID,UUID,BOOLEAN) TO service_role;

-- Latest definition: 0531_music_mashup_sample.sql
CREATE OR REPLACE FUNCTION public.music_create_remix_quote(
    p_auth_id TEXT,p_kind TEXT,p_song_id UUID,p_version_id UUID,
    p_second_song_id UUID,p_second_version_id UUID,p_prompt TEXT,p_source_influence INTEGER,
    p_sample_start NUMERIC,p_sample_end NUMERIC,p_sample_extend INTEGER,
    p_rights_confirmed BOOLEAN,p_source_duration_seconds NUMERIC
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_user UUID; v_model public.model_catalog%ROWTYPE; v_title TEXT; v_second TEXT;
    v_prompt UUID; v_quote public.music_generation_quotes%ROWTYPE; v_balance INTEGER;
    v_model_id TEXT; v_endpoint TEXT; v_cost NUMERIC;
BEGIN
    IF p_kind NOT IN ('mashup','sample') OR p_song_id IS NULL OR p_version_id IS NULL
       OR p_rights_confirmed IS DISTINCT FROM true
       OR p_prompt IS NULL OR char_length(btrim(p_prompt)) NOT BETWEEN 1 AND 500 THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    IF p_kind='mashup' AND (p_second_song_id IS NULL OR p_second_version_id IS NULL
        OR p_second_song_id=p_song_id OR p_source_influence IS NULL
        OR p_source_influence NOT BETWEEN 10 AND 90
        OR p_source_duration_seconds IS NULL OR p_source_duration_seconds NOT BETWEEN 5 AND 120
        OR p_sample_start IS NOT NULL OR p_sample_end IS NOT NULL OR p_sample_extend IS NOT NULL) THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    IF p_kind='sample' AND (p_second_song_id IS NOT NULL OR p_second_version_id IS NOT NULL
        OR p_source_influence IS NOT NULL OR p_sample_start IS NULL OR p_sample_end IS NULL
        OR p_sample_start<0 OR p_sample_end-p_sample_start NOT BETWEEN 5 AND 30
        OR p_sample_end>p_source_duration_seconds+0.001
        OR p_sample_extend IS NULL OR p_sample_extend NOT BETWEEN 10 AND 90) THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id AND deleted_at IS NULL;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
    IF NOT private.music_paid_plan_active(v_user) THEN
        RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE');
    END IF;
    SELECT s.title INTO v_title FROM public.music_songs s
    JOIN public.music_song_versions v ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
    WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active'
      AND s.current_version_id=p_version_id FOR SHARE OF s,v;
    IF v_title IS NULL THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
    IF p_kind='mashup' THEN
        SELECT s.title INTO v_second FROM public.music_songs s
        JOIN public.music_song_versions v ON v.id=p_second_version_id AND v.user_id=v_user AND v.song_id=s.id
        WHERE s.id=p_second_song_id AND s.user_id=v_user AND s.status='active'
          AND s.current_version_id=p_second_version_id FOR SHARE OF s,v;
        IF v_second IS NULL THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
    END IF;
    IF (SELECT count(*) FROM public.music_generation_quotes
        WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=20 THEN
        RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60);
    END IF;
    v_model_id:=CASE p_kind WHEN 'mashup' THEN 'stable-audio-3-mashup' ELSE 'stable-audio-3-sample' END;
    v_endpoint:=CASE p_kind WHEN 'mashup' THEN 'fal-ai/stable-audio-3/small/music/audio-to-audio'
        ELSE 'fal-ai/stable-audio-3/small/music/audio-outpainting' END;
    v_cost:=CASE p_kind WHEN 'mashup' THEN 0.0248 ELSE 0.0265 END;
    SELECT * INTO v_model FROM public.model_catalog WHERE id=v_model_id;
    IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
       OR v_model.modality<>'audio-to-audio' OR v_model.provider_endpoint<>v_endpoint
       OR v_model.credits_5s<=0 OR v_model.provider_cost_per_unit<>v_cost
       OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE');
    END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
    INSERT INTO public.music_prompt_specs(user_id,mode,model_id,title,prompt,instrumental,
        schema_version,source_song_id,source_version_id,source_duration_seconds,source_influence,
        source_rights_version,second_source_song_id,second_source_version_id,
        sample_start_seconds,sample_end_seconds,sample_extend_seconds)
    VALUES(v_user,p_kind,v_model.id,
        left(CASE p_kind WHEN 'mashup' THEN v_title||' × '||v_second ELSE v_title||' (sampled)' END,80),
        btrim(p_prompt),true,'music-'||p_kind||'-v1',p_song_id,p_version_id,
        CASE p_kind WHEN 'mashup' THEN p_source_duration_seconds ELSE p_sample_end-p_sample_start END,
        CASE p_kind WHEN 'mashup' THEN p_source_influence END,
        'music-'||p_kind||'-source-rights-v1',
        CASE p_kind WHEN 'mashup' THEN p_second_song_id END,
        CASE p_kind WHEN 'mashup' THEN p_second_version_id END,
        CASE p_kind WHEN 'sample' THEN p_sample_start END,
        CASE p_kind WHEN 'sample' THEN p_sample_end END,
        CASE p_kind WHEN 'sample' THEN p_sample_extend END)
    RETURNING id INTO v_prompt;
    INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,
        unit_credits,total_credits,catalog_updated_at,expires_at)
    VALUES(v_user,v_prompt,v_model.id,v_model.provider_endpoint,v_model.credits_5s,
        v_model.credits_5s*2,v_model.updated_at,now()+interval '5 minutes')
    RETURNING * INTO v_quote;
    RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_quote.model_id,'kind',p_kind,
        'unit_credits',v_quote.unit_credits,'total_credits',v_quote.total_credits,
        'balance',v_balance,'balance_after',v_balance-v_quote.total_credits,
        'affordable',v_balance>=v_quote.total_credits,'expires_at',v_quote.expires_at,
        'source_duration_seconds',CASE p_kind WHEN 'mashup' THEN p_source_duration_seconds
            ELSE p_sample_end-p_sample_start END);
END $$;

REVOKE ALL ON FUNCTION public.music_create_remix_quote(TEXT,TEXT,UUID,UUID,UUID,UUID,TEXT,INTEGER,NUMERIC,NUMERIC,INTEGER,BOOLEAN,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_remix_quote(TEXT,TEXT,UUID,UUID,UUID,UUID,TEXT,INTEGER,NUMERIC,NUMERIC,INTEGER,BOOLEAN,NUMERIC) TO service_role;

-- Latest definition: 0487_music_add_section.sql
CREATE OR REPLACE FUNCTION public.music_create_add_section_quote(
    p_auth_id TEXT,p_song_id UUID,p_version_id UUID,p_position TEXT,p_duration_seconds INTEGER,
    p_lyrics TEXT,p_styles TEXT,p_rights_confirmed BOOLEAN,p_source_duration_seconds NUMERIC
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_model public.model_catalog%ROWTYPE; v_title TEXT; v_prompt UUID;
 v_quote public.music_generation_quotes%ROWTYPE; v_balance INTEGER; v_lyrics TEXT;
BEGIN
    v_lyrics:=NULLIF(btrim(COALESCE(p_lyrics,'')),'');
    IF p_rights_confirmed IS DISTINCT FROM true OR p_position NOT IN ('beginning','end')
       OR p_duration_seconds NOT IN (10,20,30) OR char_length(btrim(COALESCE(p_styles,''))) NOT BETWEEN 1 AND 500
       OR char_length(COALESCE(v_lyrics,''))>3000 OR p_source_duration_seconds NOT BETWEEN 1 AND 120 THEN
        RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
    IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
    SELECT s.title INTO v_title FROM public.music_songs s JOIN public.music_song_versions v
      ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
    WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active' AND s.current_version_id=p_version_id
    FOR SHARE OF s,v;
    IF v_title IS NULL THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
    IF (SELECT count(*) FROM public.music_generation_quotes WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=20 THEN
        RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60);
    END IF;
    SELECT * INTO v_model FROM public.model_catalog WHERE id='ace-step-add-section';
    IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
       OR v_model.modality<>'audio-to-audio' OR v_model.provider_endpoint<>'fal-ai/ace-step/audio-outpaint'
       OR v_model.credits_5s<=0 OR v_model.provider_cost_per_unit<>0.0060::numeric
       OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE');
    END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance
    FROM public.credit_balances WHERE user_id=v_user;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
    INSERT INTO public.music_prompt_specs(user_id,mode,model_id,title,prompt,instrumental,lyrics,styles,
      lyrics_rights_version,schema_version,source_song_id,source_version_id,source_duration_seconds,
      source_rights_version,section_position,section_duration_seconds)
    VALUES(v_user,'add_section',v_model.id,v_title,btrim(p_styles),v_lyrics IS NULL,v_lyrics,btrim(p_styles),
      CASE WHEN v_lyrics IS NULL THEN NULL ELSE 'music-lyrics-rights-v1' END,'music-add-section-v1',
      p_song_id,p_version_id,p_source_duration_seconds,'music-add-section-source-rights-v1',p_position,p_duration_seconds)
    RETURNING id INTO v_prompt;
    INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,
      unit_credits,total_credits,catalog_updated_at,expires_at)
    VALUES(v_user,v_prompt,v_model.id,v_model.provider_endpoint,v_model.credits_5s,v_model.credits_5s*2,v_model.updated_at,now()+interval '5 minutes')
    RETURNING * INTO v_quote;
    RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_model.id,'unit_credits',v_quote.unit_credits,
      'total_credits',v_quote.total_credits,'balance',v_balance,'balance_after',v_balance-v_quote.total_credits,'affordable',v_balance>=v_quote.total_credits,
      'expires_at',v_quote.expires_at,'source_duration_seconds',p_source_duration_seconds,
      'position',p_position,'duration_seconds',p_duration_seconds);
END $$;

REVOKE ALL ON FUNCTION public.music_create_add_section_quote(TEXT,UUID,UUID,TEXT,INTEGER,TEXT,TEXT,BOOLEAN,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_add_section_quote(TEXT,UUID,UUID,TEXT,INTEGER,TEXT,TEXT,BOOLEAN,NUMERIC) TO service_role;

-- Latest definition: 0482_music_replace_section.sql
CREATE OR REPLACE FUNCTION public.music_create_replace_quote(p_auth_id TEXT,p_song_id UUID,p_version_id UUID,
 p_prompt TEXT,p_start_seconds NUMERIC,p_end_seconds NUMERIC,p_rights_confirmed BOOLEAN,p_source_duration_seconds NUMERIC)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_model public.model_catalog%ROWTYPE; v_title TEXT; v_prompt UUID;
 v_quote public.music_generation_quotes%ROWTYPE; v_balance INTEGER;
BEGIN
 IF p_rights_confirmed IS DISTINCT FROM true OR char_length(btrim(COALESCE(p_prompt,''))) NOT BETWEEN 1 AND 500
 OR p_source_duration_seconds NOT BETWEEN 1 AND 60 OR p_start_seconds<0 OR p_end_seconds>p_source_duration_seconds
 OR p_end_seconds-p_start_seconds NOT BETWEEN 1 AND 30 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
 IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
 IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
 SELECT s.title INTO v_title FROM public.music_songs s JOIN public.music_song_versions v
 ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id WHERE s.id=p_song_id AND s.user_id=v_user
 AND s.status='active' AND s.current_version_id=p_version_id FOR SHARE OF s,v;
 IF v_title IS NULL THEN RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
 SELECT * INTO v_model FROM public.model_catalog WHERE id='ace-step-replace-section';
 IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
 OR v_model.provider_endpoint<>'fal-ai/ace-step/audio-inpaint' OR v_model.credits_5s<=0
 OR v_model.provider_cost_per_unit<>0.0120::numeric OR v_model.cost_unit<>'per_generation'
 OR v_model.billing_seconds IS NOT NULL OR v_model.modality<>'audio-to-audio' THEN
  RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE'); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance
 FROM public.credit_balances WHERE user_id=v_user;
 INSERT INTO public.music_prompt_specs(user_id,mode,model_id,title,prompt,instrumental,schema_version,
  source_song_id,source_version_id,source_duration_seconds,source_rights_version,replace_start_seconds,replace_end_seconds)
 VALUES(v_user,'replace_section',v_model.id,v_title,btrim(p_prompt),true,'music-replace-section-v1',p_song_id,
  p_version_id,p_source_duration_seconds,'music-replace-source-rights-v1',p_start_seconds,p_end_seconds) RETURNING id INTO v_prompt;
 INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,unit_credits,total_credits,catalog_updated_at,expires_at)
 VALUES(v_user,v_prompt,v_model.id,v_model.provider_endpoint,v_model.credits_5s,v_model.credits_5s*2,v_model.updated_at,now()+interval '5 minutes') RETURNING * INTO v_quote;
 RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_model.id,'unit_credits',v_quote.unit_credits,'total_credits',v_quote.total_credits,
  'balance',v_balance,'balance_after',v_balance-v_quote.total_credits,'affordable',v_balance>=v_quote.total_credits,'expires_at',v_quote.expires_at,
  'source_duration_seconds',p_source_duration_seconds,'start_seconds',p_start_seconds,'end_seconds',p_end_seconds);
END $$;

REVOKE ALL ON FUNCTION public.music_create_replace_quote(TEXT,UUID,UUID,TEXT,NUMERIC,NUMERIC,BOOLEAN,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_replace_quote(TEXT,UUID,UUID,TEXT,NUMERIC,NUMERIC,BOOLEAN,NUMERIC) TO service_role;

-- Latest definition: 0501_music_source_url_regex.sql
CREATE OR REPLACE FUNCTION public.music_submit_add_section_pair(
    p_auth_id TEXT,p_song_id UUID,p_quote_id UUID,p_idempotency_key TEXT,p_source_audio_url TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_balance INTEGER; v_active INTEGER; v_recent INTEGER;
 v_quote public.music_generation_quotes%ROWTYPE; v_prompt public.music_prompt_specs%ROWTYPE;
 v_model public.model_catalog%ROWTYPE; v_request public.music_generation_requests%ROWTYPE;
 v_existing public.music_generation_requests%ROWTYPE; v_one JSONB; v_two JSONB; v_failure JSONB;
 v_job_one UUID; v_job_two UUID; v_jobs JSONB; v_payload JSONB;
BEGIN
    IF p_song_id IS NULL OR p_quote_id IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,120}$'
       OR p_source_audio_url IS NULL OR (p_source_audio_url !~ '^https://[^[:space:]]+$' OR length(p_source_audio_url) > 2008) THEN
      RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id FOR UPDATE;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
    SELECT * INTO v_existing FROM public.music_generation_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
    IF FOUND THEN
      IF v_existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
      SELECT COALESCE(jsonb_agg(job_id ORDER BY ordinal),'[]'::jsonb) INTO v_jobs FROM public.music_generation_candidates WHERE generation_request_id=v_existing.id;
      SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
      RETURN jsonb_build_object('ok',true,'request_id',v_existing.id,'state',v_existing.status,'job_ids',v_jobs,'balance_after',v_balance,'idempotent',true);
    END IF;
    SELECT count(*) INTO v_active FROM public.music_generation_requests WHERE user_id=v_user AND status IN ('debited','running');
    IF v_active>=4 THEN RETURN jsonb_build_object('ok',false,'code','CONCURRENCY_LIMIT'); END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance
    FROM public.credit_balances WHERE user_id=v_user FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
    IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
    SELECT * INTO v_quote FROM public.music_generation_quotes WHERE id=p_quote_id AND user_id=v_user FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
    IF v_quote.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_ALREADY_USED'); END IF;
    IF v_quote.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
    IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
    SELECT * INTO v_prompt FROM public.music_prompt_specs WHERE id=v_quote.prompt_spec_id AND user_id=v_user
      AND mode='add_section' AND source_song_id=p_song_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
    IF NOT EXISTS(SELECT 1 FROM public.music_songs s WHERE s.id=p_song_id AND s.user_id=v_user
      AND s.status='active' AND s.current_version_id=v_prompt.source_version_id FOR SHARE) THEN
      RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
    SELECT * INTO v_model FROM public.model_catalog WHERE id=v_quote.model_id FOR SHARE;
    IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
       OR v_model.modality<>'audio-to-audio' OR v_model.id<>'ace-step-add-section'
       OR v_model.provider_endpoint<>'fal-ai/ace-step/audio-outpaint'
       OR v_model.provider_endpoint<>v_quote.provider_endpoint OR v_model.credits_5s<>v_quote.unit_credits
       OR v_model.provider_cost_per_unit<>0.0060::numeric OR v_model.cost_unit<>'per_generation'
       OR v_model.billing_seconds IS NOT NULL OR v_model.updated_at IS DISTINCT FROM v_quote.catalog_updated_at THEN
      RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
    IF v_quote.total_credits<>v_quote.unit_credits*2 OR v_balance<v_quote.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
    SELECT count(*) INTO v_recent FROM public.jobs WHERE user_id=v_user AND created_at>now()-interval '60 seconds';
    IF v_recent>8 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
    BEGIN
      INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote)
      VALUES(v_user,v_quote.id,v_prompt.id,v_model.id,p_idempotency_key,v_quote.total_credits) RETURNING * INTO v_request;
      v_one:=public.ledger_debit(v_user,p_idempotency_key||'.1',v_quote.unit_credits,'debit:music_generation',v_model.id,
        jsonb_build_object('music_request_id',v_request.id,'music_candidate_ordinal',1),0,120);
      IF v_one->>'ok' IS DISTINCT FROM 'true' THEN v_failure:=v_one; RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='add section debit one refused'; END IF;
      v_two:=public.ledger_debit(v_user,p_idempotency_key||'.2',v_quote.unit_credits,'debit:music_generation',v_model.id,
        jsonb_build_object('music_request_id',v_request.id,'music_candidate_ordinal',2),0,120);
      IF v_two->>'ok' IS DISTINCT FROM 'true' THEN v_failure:=v_two; RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='add section debit two refused'; END IF;
      v_job_one:=(v_one->>'job_id')::uuid; v_job_two:=(v_two->>'job_id')::uuid;
      INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id)
      VALUES(v_user,v_request.id,1,v_job_one),(v_user,v_request.id,2,v_job_two);
      v_payload:=jsonb_build_object('audio_url',p_source_audio_url,
        'extend_before_duration',CASE WHEN v_prompt.section_position='beginning' THEN v_prompt.section_duration_seconds ELSE 0 END,
        'extend_after_duration',CASE WHEN v_prompt.section_position='end' THEN v_prompt.section_duration_seconds ELSE 0 END,
        'tags',v_prompt.styles,'lyrics',COALESCE(v_prompt.lyrics,'[instrumental]'),
        'enable_safety_checker',true,'number_of_steps',27,'scheduler','euler','guidance_type','apg');
      INSERT INTO public.fal_dispatch(job_id,endpoint,payload)
      VALUES(v_job_one,v_quote.provider_endpoint,v_payload),(v_job_two,v_quote.provider_endpoint,v_payload);
      UPDATE public.music_generation_quotes SET consumed_at=now() WHERE id=v_quote.id;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN RETURN COALESCE(v_failure,jsonb_build_object('ok',false,'code','PAIR_DEBIT_FAILED')); END;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    RETURN jsonb_build_object('ok',true,'request_id',v_request.id,'state','debited','job_ids',jsonb_build_array(v_job_one,v_job_two),'balance_after',v_balance);
END $$;

REVOKE ALL ON FUNCTION public.music_submit_add_section_pair(TEXT,UUID,UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_submit_add_section_pair(TEXT,UUID,UUID,TEXT,TEXT) TO service_role;

-- Latest definition: 0552_music_beat_held_admission.sql
CREATE OR REPLACE FUNCTION public.music_submit_replace_pair(p_auth_id TEXT,p_song_id UUID,p_quote_id UUID,
 p_idempotency_key TEXT,p_source_audio_url TEXT) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_balance INTEGER; v_active INTEGER; v_recent INTEGER; v_quote public.music_generation_quotes%ROWTYPE;
 v_prompt public.music_prompt_specs%ROWTYPE; v_model public.model_catalog%ROWTYPE;
 v_request public.music_generation_requests%ROWTYPE; v_existing public.music_generation_requests%ROWTYPE;
 v_one JSONB; v_two JSONB; v_failure JSONB; v_job_one UUID; v_job_two UUID; v_jobs JSONB; v_payload JSONB;
BEGIN
 IF p_idempotency_key !~ '^[A-Za-z0-9._-]{8,120}$' OR p_source_audio_url IS NULL OR (p_source_audio_url !~ '^https://[^[:space:]]+$' OR length(p_source_audio_url) > 2008)
 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id FOR UPDATE;
 IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
 SELECT * INTO v_existing FROM public.music_generation_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF v_existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
  SELECT COALESCE(jsonb_agg(job_id ORDER BY ordinal),'[]'::jsonb) INTO v_jobs FROM public.music_generation_candidates WHERE generation_request_id=v_existing.id;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  RETURN jsonb_build_object('ok',true,'request_id',v_existing.id,'state',v_existing.status,'job_ids',v_jobs,'balance_after',v_balance,'idempotent',true);
 END IF;
    -- Phase 7: replay has returned above; lock before inspecting the marker.
    PERFORM 1 FROM public.assets a JOIN public.music_song_versions v ON v.audio_asset_id=a.id
      JOIN public.assets h ON h.job_id=a.job_id
      WHERE v.user_id=v_user AND v.id IN (SELECT ps.source_version_id FROM public.music_generation_quotes q JOIN public.music_prompt_specs ps ON ps.id=q.prompt_spec_id WHERE q.id=p_quote_id AND q.user_id=v_user AND ps.source_song_id=p_song_id) FOR SHARE OF a, h;
    IF EXISTS (SELECT 1 FROM public.assets a JOIN public.music_song_versions v ON v.audio_asset_id=a.id
      WHERE v.user_id=v_user AND v.id IN (SELECT ps.source_version_id FROM public.music_generation_quotes q JOIN public.music_prompt_specs ps ON ps.id=q.prompt_spec_id WHERE q.id=p_quote_id AND q.user_id=v_user AND ps.source_song_id=p_song_id) AND EXISTS (SELECT 1 FROM public.assets h WHERE h.job_id = a.job_id AND h.held_at IS NOT NULL)) THEN
      RETURN jsonb_build_object('ok',false,'code','HELD');
    END IF;

 SELECT count(*) INTO v_active FROM public.music_generation_requests WHERE user_id=v_user AND status IN ('debited','running');
 IF v_active>=4 THEN RETURN jsonb_build_object('ok',false,'code','CONCURRENCY_LIMIT'); END IF;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
 IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN
  RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN');
 END IF;
 SELECT * INTO v_quote FROM public.music_generation_quotes WHERE id=p_quote_id AND user_id=v_user FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF v_quote.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_ALREADY_USED'); END IF;
 IF v_quote.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
 IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
 SELECT * INTO v_prompt FROM public.music_prompt_specs WHERE id=v_quote.prompt_spec_id AND user_id=v_user
 AND mode='replace_section' AND source_song_id=p_song_id;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.music_songs WHERE id=p_song_id AND user_id=v_user
  AND status='active' AND current_version_id=v_prompt.source_version_id FOR SHARE)
 THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
 SELECT * INTO v_model FROM public.model_catalog WHERE id=v_quote.model_id FOR SHARE;
 IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
 OR v_model.modality<>'audio-to-audio' OR v_model.id<>'ace-step-replace-section'
 OR v_model.provider_endpoint<>'fal-ai/ace-step/audio-inpaint' OR v_model.provider_endpoint<>v_quote.provider_endpoint
 OR v_model.credits_5s<=0 OR v_quote.unit_credits<>v_model.credits_5s OR v_quote.total_credits<>v_quote.unit_credits*2
 OR v_model.provider_cost_per_unit<>0.0120::numeric
 OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL
 OR v_model.updated_at IS DISTINCT FROM v_quote.catalog_updated_at THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
 IF v_balance<v_quote.total_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
 SELECT count(*) INTO v_recent FROM public.jobs WHERE user_id=v_user AND created_at>now()-interval '60 seconds';
 IF v_recent>8 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
 BEGIN
  INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote)
  VALUES(v_user,v_quote.id,v_prompt.id,v_model.id,p_idempotency_key,v_quote.total_credits) RETURNING * INTO v_request;
  v_one:=public.ledger_debit(v_user,p_idempotency_key||'.1',v_quote.unit_credits,'debit:music_generation',v_model.id,
   jsonb_build_object('music_request_id',v_request.id,'music_candidate_ordinal',1),0,120);
  IF v_one->>'ok' IS DISTINCT FROM 'true' THEN v_failure:=v_one; RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='replace debit one refused'; END IF;
  v_two:=public.ledger_debit(v_user,p_idempotency_key||'.2',v_quote.unit_credits,'debit:music_generation',v_model.id,
   jsonb_build_object('music_request_id',v_request.id,'music_candidate_ordinal',2),0,120);
  IF v_two->>'ok' IS DISTINCT FROM 'true' THEN v_failure:=v_two; RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='replace debit two refused'; END IF;
  v_job_one:=(v_one->>'job_id')::uuid; v_job_two:=(v_two->>'job_id')::uuid;
  INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id)
  VALUES(v_user,v_request.id,1,v_job_one),(v_user,v_request.id,2,v_job_two);
  v_payload:=jsonb_build_object('audio_url',p_source_audio_url,'start_time_relative_to','start',
   'start_time',v_prompt.replace_start_seconds,'end_time_relative_to','start','end_time',v_prompt.replace_end_seconds,
   'tags',v_prompt.prompt,'lyrics','[instrumental]','variance',0.5,'enable_safety_checker',true,'number_of_steps',27);
  INSERT INTO public.fal_dispatch(job_id,endpoint,payload) VALUES(v_job_one,v_quote.provider_endpoint,v_payload),(v_job_two,v_quote.provider_endpoint,v_payload);
  UPDATE public.music_generation_quotes SET consumed_at=now() WHERE id=v_quote.id;
 EXCEPTION WHEN SQLSTATE 'P0001' THEN RETURN COALESCE(v_failure,jsonb_build_object('ok',false,'code','PAIR_DEBIT_FAILED')); END;
 SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
 RETURN jsonb_build_object('ok',true,'request_id',v_request.id,'state','debited','job_ids',jsonb_build_array(v_job_one,v_job_two),'balance_after',v_balance);
END $$;

REVOKE ALL ON FUNCTION public.music_submit_replace_pair(TEXT,UUID,UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_submit_replace_pair(TEXT,UUID,UUID,TEXT,TEXT) TO service_role;

-- Latest definition: 0510_music_editing_small_fixes.sql
CREATE OR REPLACE FUNCTION public.music_create_target_stem_quote(
  p_auth_id TEXT,p_song_id UUID,p_version_id UUID,p_instrument TEXT,
  p_rights_confirmed BOOLEAN,p_source_duration_seconds NUMERIC
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_model public.model_catalog%ROWTYPE; v_quote public.music_target_stem_quotes%ROWTYPE;
 v_balance INTEGER; v_credits INTEGER; v_prompt TEXT;
BEGIN
  IF p_song_id IS NULL OR p_version_id IS NULL OR p_rights_confirmed IS DISTINCT FROM true
    OR p_instrument NOT IN ('vocals','drums','bass','guitar','piano','strings','synthesizer','brass','woodwinds')
    OR p_source_duration_seconds NOT BETWEEN 0.001 AND 120 THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
  IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.music_songs s
    JOIN public.music_song_versions v ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
    JOIN public.assets a ON a.id=v.audio_asset_id
    WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active' AND s.current_version_id=p_version_id
      AND a.mime_type IN ('audio/mpeg','audio/wav') FOR SHARE OF s,v,a) THEN
    RETURN jsonb_build_object('ok',false,'code','FORMAT_UNAVAILABLE'); END IF;
  IF (SELECT count(*) FROM public.music_target_stem_quotes
    WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=10 THEN
    RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
  SELECT * INTO v_model FROM public.model_catalog WHERE id='sam-audio-target-stem';
  IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
    OR v_model.provider_endpoint<>'fal-ai/sam-audio/separate' OR v_model.modality<>'audio-to-audio'
    OR v_model.credits_5s<=0 OR v_model.provider_cost_per_unit<>0.2000::numeric
    OR v_model.cost_unit<>'per_generation' OR v_model.billing_seconds IS NOT NULL THEN
    RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE'); END IF;
  -- The tier is taken from the value that is stored (NUMERIC(9,3)), the same value submit
  -- recomputes it from, so a source a hair over 30, 60 or 90 s is not QUOTE_STALE for ever.
  v_credits:=ceil(v_model.credits_5s*ceil(round(p_source_duration_seconds,3)/30)/4)::integer;
  v_prompt:=CASE p_instrument WHEN 'vocals' THEN 'singing vocals' WHEN 'drums' THEN 'drum kit and percussion'
    WHEN 'bass' THEN 'bass instrument' WHEN 'guitar' THEN 'guitar playing' WHEN 'piano' THEN 'piano playing'
    WHEN 'strings' THEN 'string instruments' WHEN 'synthesizer' THEN 'synthesizer'
    WHEN 'brass' THEN 'brass instruments' ELSE 'woodwind instruments' END;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
  INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
  INSERT INTO public.music_target_stem_quotes(user_id,song_id,source_version_id,model_id,
    provider_endpoint,instrument,provider_prompt,source_duration_seconds,unit_credits,
    catalog_updated_at,source_rights_version,expires_at)
  VALUES(v_user,p_song_id,p_version_id,v_model.id,v_model.provider_endpoint,p_instrument,v_prompt,
    round(p_source_duration_seconds,3),v_credits,v_model.updated_at,'music-target-stem-rights-v1',now()+interval '5 minutes')
  RETURNING * INTO v_quote;
  RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'model_id',v_quote.model_id,
    'instrument',v_quote.instrument,'source_duration_seconds',v_quote.source_duration_seconds,
    'total_credits',v_quote.unit_credits,'balance',v_balance,'balance_after',v_balance-v_quote.unit_credits,
    'affordable',v_balance>=v_quote.unit_credits,'expires_at',v_quote.expires_at);
END $$;

REVOKE ALL ON FUNCTION public.music_create_target_stem_quote(TEXT,UUID,UUID,TEXT,BOOLEAN,NUMERIC) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_target_stem_quote(TEXT,UUID,UUID,TEXT,BOOLEAN,NUMERIC) TO service_role;

-- Latest definition: 0552_music_beat_held_admission.sql
CREATE OR REPLACE FUNCTION public.music_submit_target_stem_request(
  p_auth_id TEXT,p_song_id UUID,p_quote_id UUID,p_idempotency_key TEXT,p_source_audio_url TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_balance INTEGER; v_active INTEGER; v_recent INTEGER;
 v_quote public.music_target_stem_quotes%ROWTYPE; v_model public.model_catalog%ROWTYPE;
 v_existing public.music_target_stem_requests%ROWTYPE; v_request public.music_target_stem_requests%ROWTYPE;
 v_debit JSONB; v_job UUID;
BEGIN
  IF p_song_id IS NULL OR p_quote_id IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,120}$'
    OR p_source_audio_url IS NULL OR (p_source_audio_url !~ '^https://[^[:space:]]+$' OR length(p_source_audio_url) > 2008) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id FOR UPDATE;
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
  SELECT * INTO v_existing FROM public.music_target_stem_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    RETURN jsonb_build_object('ok',true,'request_id',v_existing.id,'job_id',v_existing.job_id,
      'state','queued','balance_after',v_balance,'idempotent',true);
  END IF;
    -- Phase 7: replay has returned above; lock before inspecting the marker.
    PERFORM 1 FROM public.assets a JOIN public.music_song_versions v ON v.audio_asset_id=a.id
      JOIN public.assets h ON h.job_id=a.job_id
      WHERE v.user_id=v_user AND v.id IN (SELECT q.source_version_id FROM public.music_target_stem_quotes q WHERE q.id=p_quote_id AND q.user_id=v_user AND q.song_id=p_song_id) FOR SHARE OF a, h;
    IF EXISTS (SELECT 1 FROM public.assets a JOIN public.music_song_versions v ON v.audio_asset_id=a.id
      WHERE v.user_id=v_user AND v.id IN (SELECT q.source_version_id FROM public.music_target_stem_quotes q WHERE q.id=p_quote_id AND q.user_id=v_user AND q.song_id=p_song_id) AND EXISTS (SELECT 1 FROM public.assets h WHERE h.job_id = a.job_id AND h.held_at IS NOT NULL)) THEN
      RETURN jsonb_build_object('ok',false,'code','HELD');
    END IF;

  SELECT (SELECT count(*) FROM public.music_target_stem_requests r JOIN public.jobs j ON j.id=r.job_id
      WHERE r.user_id=v_user AND j.state IN ('DEBITED','SUBMITTED','SUCCEEDED'))
    +(SELECT count(*) FROM public.music_stem_requests r JOIN public.jobs j ON j.id=r.job_id
      WHERE r.user_id=v_user AND j.state IN ('DEBITED','SUBMITTED','SUCCEEDED')) INTO v_active;
  IF v_active>=2 THEN RETURN jsonb_build_object('ok',false,'code','CONCURRENCY_LIMIT'); END IF;
  SELECT count(*) INTO v_recent FROM public.jobs WHERE user_id=v_user AND created_at>now()-interval '60 seconds';
  IF v_recent>8 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
  SELECT * INTO v_quote FROM public.music_target_stem_quotes WHERE id=p_quote_id AND user_id=v_user AND song_id=p_song_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
  IF v_quote.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_ALREADY_USED'); END IF;
  IF v_quote.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
  IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.music_songs WHERE id=p_song_id AND user_id=v_user
    AND status='active' AND current_version_id=v_quote.source_version_id FOR SHARE) THEN
    RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
  SELECT * INTO v_model FROM public.model_catalog WHERE id=v_quote.model_id FOR SHARE;
  IF NOT FOUND OR NOT v_model.active OR v_model.gated_flag OR v_model.provider<>'fal'
    OR v_model.id<>'sam-audio-target-stem' OR v_model.provider_endpoint<>'fal-ai/sam-audio/separate'
    OR v_model.modality<>'audio-to-audio' OR v_model.credits_5s<=0
    OR v_model.provider_cost_per_unit<>0.2000::numeric OR v_model.cost_unit<>'per_generation'
    OR v_model.billing_seconds IS NOT NULL OR v_model.updated_at IS DISTINCT FROM v_quote.catalog_updated_at
    OR v_quote.unit_credits<>(ceil(v_model.credits_5s*ceil(v_quote.source_duration_seconds/30)/4)::integer) THEN
    RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
  IF v_balance<v_quote.unit_credits THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
  BEGIN
    v_debit:=public.ledger_debit(v_user,p_idempotency_key,v_quote.unit_credits,'debit:music_target_stem',
      v_model.id,jsonb_build_object('music_target_stem_quote_id',v_quote.id,
      'source_version_id',v_quote.source_version_id,'instrument',v_quote.instrument),0,120);
    IF v_debit->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='target stem debit refused'; END IF;
    v_job:=(v_debit->>'job_id')::uuid;
    INSERT INTO public.music_target_stem_requests(user_id,quote_id,song_id,source_version_id,
      job_id,model_id,instrument,credit_quote,idempotency_key)
    VALUES(v_user,v_quote.id,p_song_id,v_quote.source_version_id,v_job,v_model.id,v_quote.instrument,
      v_quote.unit_credits,p_idempotency_key) RETURNING * INTO v_request;
    INSERT INTO public.fal_dispatch(job_id,endpoint,payload) VALUES(v_job,v_quote.provider_endpoint,
      jsonb_build_object('audio_url',p_source_audio_url,'prompt',v_quote.provider_prompt,
      'predict_spans',true,'reranking_candidates',1,'acceleration','balanced',
      'max_chunk_duration',60,'chunk_overlap',5,'output_format','wav'));
    UPDATE public.music_target_stem_quotes SET consumed_at=now() WHERE id=v_quote.id;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN RETURN COALESCE(v_debit,jsonb_build_object('ok',false,'code','DEBIT_FAILED')); END;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  RETURN jsonb_build_object('ok',true,'request_id',v_request.id,'job_id',v_job,
    'state','queued','balance_after',v_balance,'idempotent',false);
END $$;

REVOKE ALL ON FUNCTION public.music_submit_target_stem_request(TEXT,UUID,UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_submit_target_stem_request(TEXT,UUID,UUID,TEXT,TEXT) TO service_role;

-- Latest definition: 0489_music_track_add.sql
CREATE OR REPLACE FUNCTION public.music_create_track_add_quote(
  p_auth_id TEXT,p_song_id UUID,p_version_id UUID,p_mode TEXT,p_prompt TEXT,p_lyrics TEXT,p_vocal_gender TEXT,
  p_rights_confirmed BOOLEAN,p_lyrics_rights_confirmed BOOLEAN,
  p_source_duration_seconds NUMERIC,p_source_size_bytes BIGINT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_upload public.model_catalog%ROWTYPE; v_track public.model_catalog%ROWTYPE;
 v_quote public.music_track_add_quotes%ROWTYPE; v_balance INTEGER;
BEGIN
  p_prompt:=btrim(COALESCE(p_prompt,'')); p_lyrics:=NULLIF(btrim(COALESCE(p_lyrics,'')),'');
  IF p_song_id IS NULL OR p_version_id IS NULL OR p_mode NOT IN ('vocals','instrumental')
    OR char_length(p_prompt) NOT BETWEEN 1 AND 500 OR p_vocal_gender NOT IN ('auto','female','male')
    OR p_rights_confirmed IS DISTINCT FROM true
    OR p_source_duration_seconds NOT BETWEEN 0.001 AND 120 OR p_source_size_bytes NOT BETWEEN 1 AND 10485760
    OR (p_mode='vocals' AND (p_lyrics IS NULL OR char_length(p_lyrics)>3000 OR p_lyrics_rights_confirmed IS DISTINCT FROM true))
    OR (p_mode='instrumental' AND (p_lyrics IS NOT NULL OR p_vocal_gender<>'auto' OR p_lyrics_rights_confirmed IS DISTINCT FROM false)) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id;
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
  IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.music_songs s
    JOIN public.music_song_versions v ON v.id=p_version_id AND v.user_id=v_user AND v.song_id=s.id
    JOIN public.assets a ON a.id=v.audio_asset_id
    WHERE s.id=p_song_id AND s.user_id=v_user AND s.status='active' AND s.current_version_id=p_version_id
      AND a.mime_type='audio/mpeg' AND a.size_bytes<=10485760 FOR SHARE OF s,v,a) THEN
    RETURN jsonb_build_object('ok',false,'code','FORMAT_UNAVAILABLE'); END IF;
  IF (SELECT count(*) FROM public.music_track_add_quotes WHERE user_id=v_user AND created_at>now()-interval '60 seconds')>=10 THEN
    RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
  SELECT * INTO v_upload FROM public.model_catalog WHERE id='mureka-audio-upload';
  SELECT * INTO v_track FROM public.model_catalog WHERE id='mureka-track-add-v8';
  IF v_upload.id IS NULL OR NOT v_upload.active OR v_upload.gated_flag OR v_upload.provider<>'fal'
    OR v_upload.provider_endpoint<>'mureka/api/files/upload' OR v_upload.modality<>'audio-to-audio'
    OR v_upload.credits_5s<=0 OR v_upload.provider_cost_per_unit<>0.0100::numeric
    OR v_upload.cost_unit<>'per_generation' OR v_upload.billing_seconds IS NOT NULL
    OR v_track.id IS NULL OR NOT v_track.active OR v_track.gated_flag OR v_track.provider<>'fal'
    OR v_track.provider_endpoint<>'mureka/v8/generate/track' OR v_track.modality<>'audio-to-audio'
    OR v_track.credits_5s<=0 OR v_track.provider_cost_per_unit<>0.0900::numeric
    OR v_track.cost_unit<>'per_generation' OR v_track.billing_seconds IS NOT NULL THEN
    RETURN jsonb_build_object('ok',false,'code','MODEL_UNAVAILABLE'); END IF;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
  INSERT INTO public.music_track_add_quotes(user_id,song_id,source_version_id,mode,prompt,lyrics,vocal_gender,
    source_duration_seconds,source_size_bytes,upload_model_id,upload_endpoint,upload_credits,
    upload_catalog_updated_at,track_model_id,track_endpoint,track_credits,track_catalog_updated_at,
    source_rights_version,lyrics_rights_version,expires_at)
  VALUES(v_user,p_song_id,p_version_id,p_mode,p_prompt,CASE WHEN p_mode='vocals' THEN p_lyrics END,p_vocal_gender,
    p_source_duration_seconds,p_source_size_bytes,v_upload.id,v_upload.provider_endpoint,v_upload.credits_5s,v_upload.updated_at,
    v_track.id,v_track.provider_endpoint,v_track.credits_5s,v_track.updated_at,'music-track-add-source-rights-v1',
    CASE WHEN p_mode='vocals' THEN 'music-track-add-lyrics-rights-v1' END,now()+interval '5 minutes')
  RETURNING * INTO v_quote;
  RETURN jsonb_build_object('ok',true,'quote_id',v_quote.id,'mode',v_quote.mode,
    'source_duration_seconds',v_quote.source_duration_seconds,'upload_credits',v_quote.upload_credits,'track_credits',v_quote.track_credits,
    'total_credits',v_quote.upload_credits+v_quote.track_credits,'balance',v_balance,'balance_after',v_balance-(v_quote.upload_credits+v_quote.track_credits),'affordable',v_balance>=(v_quote.upload_credits+v_quote.track_credits),
    'expires_at',v_quote.expires_at);
END $$;

REVOKE ALL ON FUNCTION public.music_create_track_add_quote(TEXT,UUID,UUID,TEXT,TEXT,TEXT,TEXT,BOOLEAN,BOOLEAN,NUMERIC,BIGINT) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_create_track_add_quote(TEXT,UUID,UUID,TEXT,TEXT,TEXT,TEXT,BOOLEAN,BOOLEAN,NUMERIC,BIGINT) TO service_role;

-- Latest definition: 0510_music_editing_small_fixes.sql
CREATE OR REPLACE FUNCTION public.music_submit_track_add_request(
  p_auth_id TEXT,p_song_id UUID,p_quote_id UUID,p_idempotency_key TEXT,p_source_audio_url TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user UUID; v_balance INTEGER; v_active INTEGER; v_recent INTEGER;
 v_quote public.music_track_add_quotes%ROWTYPE; v_upload_model public.model_catalog%ROWTYPE; v_track_model public.model_catalog%ROWTYPE;
 v_existing public.music_track_add_requests%ROWTYPE; v_request public.music_track_add_requests%ROWTYPE;
 v_upload_debit JSONB; v_track_debit JSONB; v_upload_job UUID; v_track_job UUID;
BEGIN
  IF p_song_id IS NULL OR p_quote_id IS NULL OR p_idempotency_key!~'^[A-Za-z0-9._-]{8,120}$'
    OR p_source_audio_url IS NULL OR (p_source_audio_url !~ '^https://[^[:space:]]+$' OR length(p_source_audio_url) > 2008) THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_INPUTS'); END IF;
  SELECT id INTO v_user FROM public.users WHERE auth_id=p_auth_id FOR UPDATE;
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;
  SELECT * INTO v_existing FROM public.music_track_add_requests WHERE user_id=v_user AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_existing.quote_id IS DISTINCT FROM p_quote_id THEN RETURN jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); END IF;
    SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
    RETURN jsonb_build_object('ok',true,'request_id',v_existing.id,'upload_job_id',v_existing.upload_job_id,
      'track_job_id',v_existing.track_job_id,'state','queued','balance_after',v_balance,'idempotent',true);
  END IF;
  SELECT count(*) INTO v_active FROM public.music_track_add_requests r
    JOIN public.jobs u ON u.id=r.upload_job_id JOIN public.jobs t ON t.id=r.track_job_id
    WHERE r.user_id=v_user AND (u.state IN ('DEBITED','SUBMITTED','SUCCEEDED') OR t.state IN ('DEBITED','SUBMITTED','SUCCEEDED'));
  IF v_active>=2 THEN RETURN jsonb_build_object('ok',false,'code','CONCURRENCY_LIMIT'); END IF;
  SELECT count(*) INTO v_recent FROM public.jobs WHERE user_id=v_user AND created_at>now()-interval '60 seconds';
  IF v_recent>7 THEN RETURN jsonb_build_object('ok',false,'code','RATE_LIMITED','retry_after_seconds',60); END IF;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END
    INTO v_balance FROM public.credit_balances WHERE user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NO_BALANCE_ROW'); END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
  SELECT * INTO v_quote FROM public.music_track_add_quotes WHERE id=p_quote_id AND user_id=v_user AND song_id=p_song_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
  IF v_quote.consumed_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_ALREADY_USED'); END IF;
  IF v_quote.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'code','QUOTE_EXPIRED'); END IF;
  IF NOT private.music_paid_plan_active(v_user) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_UNAVAILABLE'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.music_songs WHERE id=p_song_id AND user_id=v_user
    AND status='active' AND current_version_id=v_quote.source_version_id FOR SHARE) THEN
    RETURN jsonb_build_object('ok',false,'code','REVISION_CONFLICT'); END IF;
  SELECT * INTO v_upload_model FROM public.model_catalog WHERE id=v_quote.upload_model_id FOR SHARE;
  SELECT * INTO v_track_model FROM public.model_catalog WHERE id=v_quote.track_model_id FOR SHARE;
  IF v_upload_model.id IS NULL OR NOT v_upload_model.active OR v_upload_model.gated_flag
    OR v_upload_model.provider<>'fal' OR v_upload_model.provider_endpoint<>'mureka/api/files/upload'
    OR v_upload_model.credits_5s<=0 OR v_upload_model.provider_cost_per_unit<>0.0100::numeric
    OR v_upload_model.cost_unit<>'per_generation' OR v_upload_model.billing_seconds IS NOT NULL
    OR v_upload_model.updated_at IS DISTINCT FROM v_quote.upload_catalog_updated_at
    OR v_track_model.id IS NULL OR NOT v_track_model.active OR v_track_model.gated_flag
    OR v_track_model.provider<>'fal' OR v_track_model.provider_endpoint<>'mureka/v8/generate/track'
    OR v_track_model.credits_5s<=0 OR v_track_model.provider_cost_per_unit<>0.0900::numeric
    OR v_track_model.cost_unit<>'per_generation' OR v_track_model.billing_seconds IS NOT NULL
    OR v_track_model.updated_at IS DISTINCT FROM v_quote.track_catalog_updated_at
    OR v_quote.upload_credits<>v_upload_model.credits_5s OR v_quote.track_credits<>v_track_model.credits_5s THEN
    RETURN jsonb_build_object('ok',false,'code','QUOTE_STALE'); END IF;
  IF v_balance<(v_quote.upload_credits+v_quote.track_credits) THEN RETURN jsonb_build_object('ok',false,'code','INSUFFICIENT_BALANCE'); END IF;
  BEGIN
    v_upload_debit:=public.ledger_debit(v_user,p_idempotency_key||'.upload',v_quote.upload_credits,'debit:music_track_upload',
      v_upload_model.id,jsonb_build_object('music_track_add_quote_id',v_quote.id,'source_version_id',v_quote.source_version_id),0,120);
    IF v_upload_debit->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='track upload debit refused'; END IF;
    v_upload_job:=(v_upload_debit->>'job_id')::uuid;
    v_track_debit:=public.ledger_debit(v_user,p_idempotency_key||'.track',v_quote.track_credits,'debit:music_track_add',
      v_track_model.id,jsonb_build_object('music_track_add_quote_id',v_quote.id,'source_version_id',v_quote.source_version_id,'mode',v_quote.mode),0,120);
    IF v_track_debit->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='track generation debit refused'; END IF;
    v_track_job:=(v_track_debit->>'job_id')::uuid;
    INSERT INTO public.music_track_add_requests(user_id,quote_id,song_id,source_version_id,mode,
      upload_job_id,track_job_id,upload_model_id,track_model_id,upload_credits,track_credits,idempotency_key)
    VALUES(v_user,v_quote.id,p_song_id,v_quote.source_version_id,v_quote.mode,v_upload_job,v_track_job,
      v_upload_model.id,v_track_model.id,v_quote.upload_credits,v_quote.track_credits,p_idempotency_key) RETURNING * INTO v_request;
    INSERT INTO public.fal_dispatch(job_id,endpoint,payload) VALUES(v_upload_job,v_quote.upload_endpoint,
      jsonb_build_object('file_url',p_source_audio_url,'purpose','audio'));
    UPDATE public.music_track_add_quotes SET consumed_at=now() WHERE id=v_quote.id;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    -- The block rolled both debits back. Report the refusal, never the upload's ok:true.
    RETURN CASE
      WHEN v_track_debit IS NOT NULL AND v_track_debit->>'ok' IS DISTINCT FROM 'true' THEN v_track_debit
      WHEN v_upload_debit IS NOT NULL AND v_upload_debit->>'ok' IS DISTINCT FROM 'true' THEN v_upload_debit
      ELSE jsonb_build_object('ok',false,'code','DEBIT_FAILED') END;
  END;
  SELECT balance-CASE WHEN subscription_expires_at>now() THEN 0 ELSE subscription_balance END INTO v_balance FROM public.credit_balances WHERE user_id=v_user;
  RETURN jsonb_build_object('ok',true,'request_id',v_request.id,'upload_job_id',v_upload_job,
    'track_job_id',v_track_job,'state','queued','balance_after',v_balance,'idempotent',false);
END $$;

REVOKE ALL ON FUNCTION public.music_submit_track_add_request(TEXT,UUID,UUID,TEXT,TEXT) FROM PUBLIC,anon,authenticated,service_role;

GRANT EXECUTE ON FUNCTION public.music_submit_track_add_request(TEXT,UUID,UUID,TEXT,TEXT) TO service_role;

ALTER TABLE public.music_target_stem_quotes DROP CONSTRAINT IF EXISTS music_target_stem_quotes_unit_credits_check;
ALTER TABLE public.music_target_stem_quotes ADD CONSTRAINT music_target_stem_quotes_unit_credits_check CHECK(unit_credits>0);

ALTER TABLE public.music_target_stem_requests DROP CONSTRAINT IF EXISTS music_target_stem_requests_credit_quote_check;
ALTER TABLE public.music_target_stem_requests ADD CONSTRAINT music_target_stem_requests_credit_quote_check CHECK(credit_quote>0);

ALTER TABLE public.music_track_add_quotes DROP CONSTRAINT IF EXISTS music_track_add_quotes_upload_credits_check;
ALTER TABLE public.music_track_add_quotes ADD CONSTRAINT music_track_add_quotes_upload_credits_check CHECK(upload_credits>0);

ALTER TABLE public.music_track_add_quotes DROP CONSTRAINT IF EXISTS music_track_add_quotes_track_credits_check;
ALTER TABLE public.music_track_add_quotes ADD CONSTRAINT music_track_add_quotes_track_credits_check CHECK(track_credits>0);

ALTER TABLE public.music_track_add_requests DROP CONSTRAINT IF EXISTS music_track_add_requests_upload_credits_check;
ALTER TABLE public.music_track_add_requests ADD CONSTRAINT music_track_add_requests_upload_credits_check CHECK(upload_credits>0);

ALTER TABLE public.music_track_add_requests DROP CONSTRAINT IF EXISTS music_track_add_requests_track_credits_check;
ALTER TABLE public.music_track_add_requests ADD CONSTRAINT music_track_add_requests_track_credits_check CHECK(track_credits>0);

-- Temporary free-credit writer. ledger_grant intentionally mints only Pack credits.
CREATE OR REPLACE FUNCTION private.reprice_0637_free(p_user UUID,p_credits INTEGER) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_credits<=0 THEN RAISE EXCEPTION '0637 positive free grant required'; END IF;
 PERFORM 1 FROM public.credit_balances WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '0637 missing balance'; END IF;
 IF EXISTS(SELECT 1 FROM public.ledger_entries WHERE user_id=p_user AND reason='grant:reprice-free#reprice-0637') THEN RETURN; END IF;
 INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason)
 VALUES(p_user,p_credits,p_credits,'grant:reprice-free#reprice-0637');
 UPDATE public.credit_balances SET balance=balance+p_credits,free_balance=free_balance+p_credits,updated_at=now() WHERE user_id=p_user;
END $$;
REVOKE ALL ON FUNCTION private.reprice_0637_free(UUID,INTEGER) FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE b RECORD; free_add INTEGER; pack_add INTEGER; result JSONB; reconciler TEXT; failures BIGINT; BEGIN
 IF (SELECT first_run FROM reprice_0637_state) THEN
  FOR b IN SELECT c.* FROM public.credit_balances c JOIN public.users u ON u.id=c.user_id
   WHERE c.balance>0 AND u.deleted_at IS NULL ORDER BY c.user_id FOR UPDATE OF c
  LOOP
   IF b.subscription_balance>0 THEN RAISE EXCEPTION '0637 subscription balance must drain: %',b.user_id; END IF;
   free_add:=ceil(b.free_balance::numeric*57/10)::integer;
   pack_add:=ceil((b.balance-b.free_balance)::numeric*57/10)::integer;
   IF pack_add>0 THEN
    result:=public.ledger_grant(b.user_id,pack_add,'grant:reprice','reprice-0637');
    IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION '0637 pack top-up refused: %',b.user_id; END IF;
   END IF;
   IF free_add>0 THEN PERFORM private.reprice_0637_free(b.user_id,free_add); END IF;
  END LOOP;
 END IF;
 FOREACH reconciler IN ARRAY ARRAY['reconcile_balances','reconcile_free_credits','reconcile_subscription_credits','reconcile_top_ups','reconcile_referrals'] LOOP
  EXECUTE format('SELECT count(*) FROM public.%I()',reconciler) INTO failures;
  IF failures>0 THEN RAISE EXCEPTION '0637 reconciliation failed: % returned % rows',reconciler,failures; END IF;
 END LOOP;
END $$;
DROP FUNCTION private.reprice_0637_free(UUID,INTEGER);
CREATE OR REPLACE FUNCTION public.read_checkin_status(p_auth_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    u public.users%ROWTYPE; s public.checkin_streaks%ROWTYPE;
    today date := (now() AT TIME ZONE 'utc')::date;
    n integer; day integer; claimed boolean;
BEGIN
    SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id::text;
    IF NOT FOUND OR u.deleted_at IS NOT NULL OR u.frozen_at IS NOT NULL
       OR private.account_deletion_blockers(u.id, p_auth_id::text) && ARRAY['account_on_hold']::text[] THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;
    SELECT * INTO s FROM public.checkin_streaks WHERE user_id = u.id;
    claimed := COALESCE(s.last_checkin_date = today, false);
    n := CASE WHEN s.last_checkin_date >= today - 1 THEN s.streak ELSE 0 END;
    day := least(n + 1, 6);
    RETURN jsonb_build_object('ok', true, 'claimed_today', claimed, 'streak', n, 'next_day', day,
        'next_credits', CASE day WHEN 1 THEN 7 WHEN 2 THEN 7 WHEN 3 THEN 13 WHEN 4 THEN 13 WHEN 5 THEN 13 ELSE 20 END,
        'rewards', jsonb_build_array(7,7,13,13,13,20));
END $$;
REVOKE ALL ON FUNCTION public.read_checkin_status(UUID) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_checkin_status(UUID) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
