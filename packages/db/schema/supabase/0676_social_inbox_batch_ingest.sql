-- 0676: batched, resend-safe Meta inbox ingest (ADR-0400).
-- Adds two service-role functions. 0299's ingest_social_inbox_event and 0320's
-- evaluate_social_inbox_workflows are not changed, so an older Worker keeps working.
BEGIN;

-- Which stored messages already had their reply suggestions checked, so a resend skips them.
CREATE TABLE IF NOT EXISTS public.social_inbox_workflow_checks (
    message_id UUID PRIMARY KEY REFERENCES public.social_inbox_messages(id) ON DELETE CASCADE,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.social_inbox_workflow_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_inbox_workflow_checks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.social_inbox_workflow_checks FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ingest_social_inbox_events(p_events JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $$
DECLARE
  e JSONB; v_results JSONB := '[]'::jsonb; v_result JSONB;
  v_account UUID; v_thread UUID; v_message UUID;
BEGIN
  IF jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR jsonb_array_length(p_events) NOT BETWEEN 1 AND 100 THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_BATCH');
  END IF;
  FOR e IN SELECT x.value FROM jsonb_array_elements(p_events) WITH ORDINALITY AS x(value, n) ORDER BY x.n LOOP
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
    v_result := public.ingest_social_inbox_event(
      e->>'network', e->>'external_account_id', e->>'provider_thread_id', e->>'kind',
      e->>'provider_message_id', e->>'direction', e->>'body', e->'media',
      e->>'participant_external_id', e->>'participant_name', e->>'participant_avatar_url',
      e->>'subject', e->>'provider_url', (e->>'can_reply')::BOOLEAN, (e->>'sent_at')::TIMESTAMPTZ);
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

CREATE OR REPLACE FUNCTION public.evaluate_social_inbox_workflows_many(p_items JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $$
DECLARE i JSONB; v_results JSONB := '[]'::jsonb; v_result JSONB; v_message UUID;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
    RETURN jsonb_build_object('ok',false,'code','INVALID_BATCH');
  END IF;
  FOR i IN SELECT x.value FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(value, n) ORDER BY x.n LOOP
    v_message := (i->>'message_id')::UUID;
    IF EXISTS(SELECT 1 FROM public.social_inbox_workflow_checks c WHERE c.message_id = v_message) THEN
      v_result := jsonb_build_object('ok',true,'matched',0,'checked',true);
    ELSE
      v_result := public.evaluate_social_inbox_workflows((i->>'thread_id')::UUID, v_message);
      IF (v_result->>'ok')::BOOLEAN THEN
        INSERT INTO public.social_inbox_workflow_checks(message_id) VALUES (v_message) ON CONFLICT (message_id) DO NOTHING;
      END IF;
    END IF;
    v_results := v_results || jsonb_build_array(v_result);
  END LOOP;
  RETURN jsonb_build_object('ok',true,'results',v_results);
END $$;

DO $$ DECLARE fn TEXT; BEGIN FOREACH fn IN ARRAY ARRAY[
  'public.ingest_social_inbox_events(JSONB)',
  'public.evaluate_social_inbox_workflows_many(JSONB)'
] LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',fn); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',fn); END LOOP; END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
