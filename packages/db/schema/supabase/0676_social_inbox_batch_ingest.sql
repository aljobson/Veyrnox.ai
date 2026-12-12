-- 0676: batched, resend-safe Meta inbox ingest (ADR-0400).
-- Adds two service-role functions. 0299's ingest_social_inbox_event and 0320's
-- evaluate_social_inbox_workflows are not changed, so an older Worker keeps working.
-- Each call stops taking new events after p_budget_ms (at most 1.5 s) and commits what it has, so a slow
-- database still makes progress (ADR-0400 N4). Events not started come back DEFERRED.
-- A thread another transaction holds for 250 ms comes back BUSY (50 ms for later threads in the same call); the
-- other threads in the call go on.
BEGIN;

-- Staging ran an earlier draft of this file. Its one-argument versions would make a one-argument call ambiguous.
DROP FUNCTION IF EXISTS public.ingest_social_inbox_events(JSONB);
DROP FUNCTION IF EXISTS public.evaluate_social_inbox_workflows_many(JSONB);

-- Which stored messages already had their reply suggestions checked, so a resend skips them.
CREATE TABLE IF NOT EXISTS public.social_inbox_workflow_checks (
    message_id UUID PRIMARY KEY REFERENCES public.social_inbox_messages(id) ON DELETE CASCADE,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.social_inbox_workflow_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_inbox_workflow_checks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.social_inbox_workflow_checks FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ingest_social_inbox_events(p_events JSONB, p_budget_ms INTEGER DEFAULT 1200)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '250ms' AS $$
DECLARE
  e JSONB; v_results JSONB := '[]'::jsonb; v_result JSONB;
  v_account UUID; v_thread UUID; v_message UUID; v_key TEXT; v_busy TEXT[] := '{}';
  -- statement_timeout cannot do this: it starts with the client's statement, and SET in a function does not restart it.
  v_done INTEGER := 0;
  v_deadline TIMESTAMPTZ := clock_timestamp()
    + make_interval(secs => LEAST(GREATEST(COALESCE(p_budget_ms, 1200), 50), 1500) / 1000.0);
BEGIN
  IF jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR jsonb_array_length(p_events) NOT BETWEEN 1 AND 400 THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_BATCH');
  END IF;
  FOR e IN SELECT x.value FROM jsonb_array_elements(p_events) WITH ORDINALITY AS x(value, n) ORDER BY x.n LOOP
    IF v_done > 0 AND clock_timestamp() >= v_deadline THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('ok',false,'code','DEFERRED'));
      CONTINUE;
    END IF;
    v_done := v_done + 1;
    IF jsonb_typeof(e) IS DISTINCT FROM 'object' THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('ok',false,'code','INVALID_EVENT'));
      CONTINUE;
    END IF;
    -- Fast path for resends: a message that is already stored is reported, not rewritten, and takes no locks.
    v_account := NULL; v_thread := NULL; v_message := NULL;
    SELECT a.id INTO v_account FROM public.social_accounts a
      WHERE a.network = e->>'network' AND a.external_account_id = e->>'external_account_id' AND a.status = 'active'
      ORDER BY a.connected_at DESC LIMIT 1;
    IF v_account IS NOT NULL THEN
      SELECT t.id INTO v_thread FROM public.social_inbox_threads t
        WHERE t.account_id = v_account AND t.kind = e->>'kind' AND t.provider_thread_id = e->>'provider_thread_id';
      IF v_thread IS NOT NULL THEN
        SELECT m.id INTO v_message FROM public.social_inbox_messages m
          WHERE m.thread_id = v_thread AND m.provider_message_id = e->>'provider_message_id';
      END IF;
    END IF;
    IF v_message IS NOT NULL THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'ok',true,'thread_id',v_thread,'message_id',v_message,'idempotent',true,
        'checked',EXISTS(SELECT 1 FROM public.social_inbox_workflow_checks c WHERE c.message_id = v_message)));
      CONTINUE;
    END IF;
    -- Later events of a busy thread wait for the resend too, so a thread keeps its order.
    v_key := jsonb_build_array(e->'network',e->'external_account_id',e->'kind',e->'provider_thread_id')::TEXT;
    IF v_key = ANY(v_busy) THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('ok',false,'code','BUSY'));
      CONTINUE;
    END IF;
    BEGIN
      v_result := public.ingest_social_inbox_event(
        e->>'network', e->>'external_account_id', e->>'provider_thread_id', e->>'kind',
        e->>'provider_message_id', e->>'direction', e->>'body', e->'media',
        e->>'participant_external_id', e->>'participant_name', e->>'participant_avatar_url',
        e->>'subject', e->>'provider_url', (e->>'can_reply')::BOOLEAN, (e->>'sent_at')::TIMESTAMPTZ);
    EXCEPTION WHEN lock_not_available THEN
      v_busy := v_busy || v_key;
      -- One full wait shows that locks are held: later ones in this call wait less, so free threads still get time.
      PERFORM pg_catalog.set_config('lock_timeout', '50ms', true);
      v_results := v_results || jsonb_build_array(jsonb_build_object('ok',false,'code','BUSY'));
      CONTINUE;
    END;
    IF v_result->>'code' = 'ACCOUNT_NOT_FOUND' AND EXISTS (
      SELECT 1 FROM public.social_accounts a WHERE a.network = e->>'network'
        AND a.external_account_id = e->>'external_account_id' AND a.status IN ('expired','error')) THEN
      v_result := jsonb_build_object('ok',false,'code','ACCOUNT_INACTIVE');
    ELSIF (v_result->>'ok')::BOOLEAN AND v_result->>'message_id' IS NULL THEN
      -- A parallel delivery stored it first: report that message so suggestions still run once.
      SELECT m.id INTO v_message FROM public.social_inbox_messages m
        WHERE m.thread_id = (v_result->>'thread_id')::UUID AND m.provider_message_id = e->>'provider_message_id';
      v_result := v_result || jsonb_build_object('message_id', v_message);
    END IF;
    v_results := v_results || jsonb_build_array(v_result);
  END LOOP;
  RETURN jsonb_build_object('ok',true,'results',v_results);
END $$;

CREATE OR REPLACE FUNCTION public.evaluate_social_inbox_workflows_many(p_items JSONB, p_budget_ms INTEGER DEFAULT 1200)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '250ms' AS $$
DECLARE i JSONB; v_results JSONB := '[]'::jsonb; v_result JSONB; v_message UUID;
  v_done INTEGER := 0;
  v_deadline TIMESTAMPTZ := clock_timestamp()
    + make_interval(secs => LEAST(GREATEST(COALESCE(p_budget_ms, 1200), 50), 1500) / 1000.0);
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_BATCH');
  END IF;
  FOR i IN SELECT x.value FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(value, n) ORDER BY x.n LOOP
    IF v_done > 0 AND clock_timestamp() >= v_deadline THEN
      v_results := v_results || jsonb_build_array(jsonb_build_object('ok',false,'code','DEFERRED'));
      CONTINUE;
    END IF;
    v_done := v_done + 1;
    v_message := (i->>'message_id')::UUID;
    IF EXISTS(SELECT 1 FROM public.social_inbox_workflow_checks c WHERE c.message_id = v_message) THEN
      v_result := jsonb_build_object('ok',true,'matched',0,'checked',true);
    ELSE
      BEGIN
        v_result := public.evaluate_social_inbox_workflows((i->>'thread_id')::UUID, v_message);
        IF (v_result->>'ok')::BOOLEAN THEN
          INSERT INTO public.social_inbox_workflow_checks(message_id) VALUES (v_message) ON CONFLICT (message_id) DO NOTHING;
        END IF;
      EXCEPTION WHEN lock_not_available THEN
        v_result := jsonb_build_object('ok',false,'code','BUSY');
      END;
    END IF;
    v_results := v_results || jsonb_build_array(v_result);
  END LOOP;
  RETURN jsonb_build_object('ok',true,'results',v_results);
END $$;

DO $$ DECLARE fn TEXT; BEGIN FOREACH fn IN ARRAY ARRAY[
  'public.ingest_social_inbox_events(JSONB, INTEGER)',
  'public.evaluate_social_inbox_workflows_many(JSONB, INTEGER)'
] LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',fn); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',fn); END LOOP; END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
