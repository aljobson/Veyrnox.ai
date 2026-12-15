-- Calendar only. One RPC per short READ COMMITTED transaction.
-- The gateway must arm a real statement deadline BEFORE the RPC starts.
-- Closed stage only. Gate and drain all callers before application.
BEGIN;

REVOKE EXECUTE ON FUNCTION public.list_social_calendar(text,uuid,timestamptz,timestamptz,text,text,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.reschedule_social_post(text,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.cancel_social_post(text,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
REVOKE EXECUTE ON FUNCTION public.restore_social_post(text,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- Private schema must never appear in the exposed schema set.
-- Install only under closure. No gateway configuration is changed here.
CREATE SCHEMA IF NOT EXISTS calendar_private;
REVOKE ALL ON SCHEMA calendar_private FROM PUBLIC, anon, authenticated, service_role;

-- The reviewed, deployment-specific calendar_private.incumbent() adapter
-- is mandatory before activation. It must preserve the existing hook exactly.
-- No SET clause here: the incumbent sees the original role and search_path.
-- Resolve every object and operator explicitly in this invoker.
CREATE OR REPLACE FUNCTION calendar_private.pre_request()
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER AS $$
DECLARE
  path pg_catalog.text := pg_catalog.current_setting('request.path',true);
  scoped pg_catalog.bool;
  dirty pg_catalog.bool;
  s0 pg_catalog.int4; l0 pg_catalog.int4;
  s1 pg_catalog.int4; l1 pg_catalog.int4;
  s pg_catalog.int4; l pg_catalog.int4;
BEGIN
  scoped := current_user OPERATOR(pg_catalog.=) 'service_role'
    AND pg_catalog.current_schema() OPERATOR(pg_catalog.=) 'public'
    AND pg_catalog.current_setting('request.method',true) OPERATOR(pg_catalog.=) 'POST'
    AND path OPERATOR(pg_catalog.=) ANY(ARRAY[
      '/rpc/list_social_calendar_v2','/rpc/reschedule_social_post_v2',
      '/rpc/cancel_social_post_v2','/rpc/restore_social_post_v2']::pg_catalog.text[]);
  IF scoped IS TRUE THEN
    dirty := COALESCE(pg_catalog.current_setting('calendar.receipt',true),'') OPERATOR(pg_catalog.<>) '';
    SELECT pg_catalog.max(setting::pg_catalog.int4) FILTER (WHERE name OPERATOR(pg_catalog.=) 'statement_timeout'),
           pg_catalog.max(setting::pg_catalog.int4) FILTER (WHERE name OPERATOR(pg_catalog.=) 'lock_timeout')
      INTO s0,l0 FROM pg_catalog.pg_settings
      WHERE name OPERATOR(pg_catalog.=) ANY(ARRAY['statement_timeout','lock_timeout']::pg_catalog.text[])
        AND unit OPERATOR(pg_catalog.=) 'ms' AND setting OPERATOR(pg_catalog.~) '^[0-9]+$';
  END IF;

  PERFORM calendar_private.incumbent();
  IF scoped IS NOT TRUE THEN RETURN; END IF;
  IF dirty OR COALESCE(pg_catalog.current_setting('calendar.receipt',true),'') OPERATOR(pg_catalog.<>) ''
    OR (current_user OPERATOR(pg_catalog.=) 'service_role'
      AND pg_catalog.current_schema() OPERATOR(pg_catalog.=) 'public'
      AND pg_catalog.current_setting('request.method',true) OPERATOR(pg_catalog.=) 'POST'
      AND pg_catalog.current_setting('request.path',true) OPERATOR(pg_catalog.=) path
      AND pg_catalog.current_setting('transaction_isolation') OPERATOR(pg_catalog.=) 'read committed') IS NOT TRUE
  THEN RAISE EXCEPTION USING ERRCODE='PT503', MESSAGE='DEADLINE_REQUIRED'; END IF;

  SELECT pg_catalog.max(setting::pg_catalog.int4) FILTER (WHERE name OPERATOR(pg_catalog.=) 'statement_timeout'),
         pg_catalog.max(setting::pg_catalog.int4) FILTER (WHERE name OPERATOR(pg_catalog.=) 'lock_timeout')
    INTO s1,l1 FROM pg_catalog.pg_settings
    WHERE name OPERATOR(pg_catalog.=) ANY(ARRAY['statement_timeout','lock_timeout']::pg_catalog.text[])
      AND unit OPERATOR(pg_catalog.=) 'ms' AND setting OPERATOR(pg_catalog.~) '^[0-9]+$';
  IF s0 IS NULL OR l0 IS NULL OR s1 IS NULL OR l1 IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT503', MESSAGE='DEADLINE_REQUIRED';
  END IF;
  s := LEAST(2000,CASE WHEN s0 OPERATOR(pg_catalog.>) 0 THEN s0 END,
                  CASE WHEN s1 OPERATOR(pg_catalog.>) 0 THEN s1 END);
  l := LEAST(250,CASE WHEN l0 OPERATOR(pg_catalog.>) 0 THEN l0 END,
                 CASE WHEN l1 OPERATOR(pg_catalog.>) 0 THEN l1 END);
  IF s OPERATOR(pg_catalog.<>) s1 THEN
    PERFORM pg_catalog.set_config('statement_timeout',pg_catalog.format('%sms',s),true);
  END IF;
  IF l OPERATOR(pg_catalog.<>) l1 THEN
    PERFORM pg_catalog.set_config('lock_timeout',pg_catalog.format('%sms',l),true);
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_settings
      WHERE unit OPERATOR(pg_catalog.=) 'ms' AND
        ((name OPERATOR(pg_catalog.=) 'statement_timeout' AND setting OPERATOR(pg_catalog.=) s::pg_catalog.text)
        OR (name OPERATOR(pg_catalog.=) 'lock_timeout' AND setting OPERATOR(pg_catalog.=) l::pg_catalog.text)))
        OPERATOR(pg_catalog.<>) 2 THEN
    RAISE EXCEPTION USING ERRCODE='PT503', MESSAGE='DEADLINE_REQUIRED';
  END IF;
  -- Full transaction ID deliberately allocated even for a list POST.
  PERFORM pg_catalog.set_config('calendar.receipt',pg_catalog.format(
    'cal1|public|%s|%s|%s|%s|%s|%s',path,s,l,pg_catalog.pg_backend_pid(),
    pg_catalog.pg_current_xact_id(),pg_catalog.to_char(pg_catalog.timezone('UTC',pg_catalog.statement_timestamp()),'YYYYMMDDHH24MISSUS')),true);
END $$;
REVOKE ALL ON FUNCTION calendar_private.pre_request() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public._calendar_authority_v2(
  p_auth_id text, p_brand_id uuid, p_expected_owner_auth_id text, p_operation text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  actor uuid;
  v_owner uuid;
  member_role text;
  budget integer;
  lock_ms integer;
  proof text := pg_catalog.current_setting('calendar.receipt',true);
  issued text := pg_catalog.split_part(proof,'|',8);
  path text := '/rpc/' || p_operation;
  xid_now xid8 := pg_catalog.pg_current_xact_id_if_assigned();
BEGIN
  -- Check canonical bytes before actor resolution, even for an idempotent write.
  -- This is a wiring check, not a credential or a substitute for gateway proof.
  SELECT max(setting::integer) FILTER (WHERE name='statement_timeout'),
         max(setting::integer) FILTER (WHERE name='lock_timeout')
    INTO budget,lock_ms FROM pg_catalog.pg_settings
    WHERE name IN ('statement_timeout','lock_timeout') AND unit='ms' AND setting ~ '^[0-9]+$';
  IF (pg_catalog.current_setting('request.method',true)='POST'
      AND pg_catalog.current_setting('request.path',true)=path
      AND pg_catalog.current_setting('transaction_isolation')='read committed'
      AND budget BETWEEN 1 AND 2000 AND lock_ms BETWEEN 1 AND 250
      AND xid_now IS NOT NULL AND issued ~ '^[0-9]{20}$'
      AND issued COLLATE "C" < pg_catalog.to_char(pg_catalog.statement_timestamp() AT TIME ZONE 'UTC','YYYYMMDDHH24MISSUS')
      AND proof COLLATE "C" = pg_catalog.format('cal1|public|%s|%s|%s|%s|%s|%s',
        path,budget,lock_ms,pg_catalog.pg_backend_pid(),xid_now,issued)) IS NOT TRUE THEN
    RETURN jsonb_build_object('ok',false,'code','DEADLINE_REQUIRED');
  END IF;
  PERFORM pg_catalog.set_config('calendar.receipt','consumed',true);
  IF p_auth_id IS NULL OR p_auth_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND');
  END IF;
  SELECT u.id INTO actor FROM public.users u JOIN auth.users a ON a.id=p_auth_id::uuid
    WHERE u.auth_id=p_auth_id;
  IF actor IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;

  SELECT b.owner_user_id INTO v_owner FROM public.social_brands b WHERE b.id=p_brand_id FOR SHARE;
  IF v_owner IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id=v_owner AND u.auth_id=p_expected_owner_auth_id
  ) THEN RETURN jsonb_build_object('ok',false,'code','BRAND_NOT_FOUND'); END IF;
  IF actor=v_owner THEN
    member_role:='owner';
  ELSE
    SELECT m.role INTO member_role FROM public.social_brand_members m
      WHERE m.brand_id=p_brand_id AND m.user_id=actor FOR SHARE;
    IF member_role IS NULL OR member_role NOT IN ('manager','editor','reviewer','analyst','viewer') THEN
      RETURN jsonb_build_object('ok',false,'code','BRAND_NOT_FOUND');
    END IF;
  END IF;
  IF p_operation <> 'list_social_calendar_v2' THEN
    IF member_role NOT IN ('owner','manager','editor') THEN
      RETURN jsonb_build_object('ok',false,'code','FORBIDDEN');
    END IF;
    IF member_role<>'owner' AND NOT EXISTS (
      SELECT 1 FROM public.social_publish_subscriptions s WHERE s.user_id=v_owner
        AND s.status IN ('active','past_due') AND s.current_period_end>now()
    ) THEN RETURN jsonb_build_object('ok',false,'code','PLAN_REQUIRED'); END IF;
  END IF;
  RETURN jsonb_build_object('ok',true,'actor_id',actor,'role',member_role);
END $$;
REVOKE ALL ON FUNCTION public._calendar_authority_v2(text,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.list_social_calendar_v2(
  p_auth_id TEXT, p_brand_id UUID, p_expected_owner_auth_id TEXT,  p_from TIMESTAMPTZ, p_to TIMESTAMPTZ,
    p_status TEXT, p_network TEXT,
    p_after_at TIMESTAMPTZ, p_after_id UUID
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_context jsonb;
  v_rows jsonb; v_more boolean;
BEGIN
  v_context:=public._calendar_authority_v2(p_auth_id,p_brand_id,p_expected_owner_auth_id,'list_social_calendar_v2');
  IF (v_context->>'ok')::boolean IS NOT TRUE THEN RETURN v_context; END IF;
    IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to)
        OR p_to <= p_from OR p_to-p_from > INTERVAL '43 days'
        OR (p_status IS NOT NULL AND p_status NOT IN ('scheduled','published','failed','canceled'))
        OR (p_network IS NOT NULL AND p_network NOT IN ('instagram','facebook','twitter','linkedin','tiktok','youtube','pinterest','threads','bluesky','twitch','gmb'))
        OR ((p_after_at IS NULL) <> (p_after_id IS NULL)) OR (p_after_at IS NOT NULL AND NOT isfinite(p_after_at)) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_RANGE');
    END IF;
    SELECT COALESCE(jsonb_agg(x.row ORDER BY x.scheduled_at,x.id), '[]'::JSONB), count(*) > 100
    INTO v_rows,v_more FROM (
        SELECT p.id,p.scheduled_at,jsonb_build_object('id',p.id,'status',p.status,'scheduled_at',p.scheduled_at,
            'global_text',p.global_text,'created_at',p.created_at,'updated_at',p.updated_at,
            'can_reschedule',p.status='scheduled' AND EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id)
                AND NOT EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id AND (publish_status<>'pending' OR attempts<>0 OR claimed_at IS NOT NULL)),
            'can_cancel',p.status='scheduled' AND EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id)
                AND NOT EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id AND (publish_status<>'pending' OR attempts<>0 OR claimed_at IS NOT NULL)),
            'can_restore',p.status='canceled' AND EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id)
                AND NOT EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id AND (publish_status<>'pending' OR attempts<>0 OR claimed_at IS NOT NULL)),
            'targets',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',t.id,'network',t.network,'publish_status',t.publish_status,
                'platform_post_url',t.platform_post_url) ORDER BY t.network) FROM public.social_post_targets t WHERE t.post_id=p.id),'[]'::JSONB)) row
        FROM public.social_posts p WHERE p.brand_id=p_brand_id AND p.status<>'draft'
            AND p.scheduled_at>=p_from AND p.scheduled_at<p_to
            AND (p_status IS NULL OR p.status=p_status)
            AND (p_network IS NULL OR EXISTS (SELECT 1 FROM public.social_post_targets WHERE post_id=p.id AND network=p_network))
            AND (p_after_at IS NULL OR (p.scheduled_at,p.id)>(p_after_at,p_after_id))
        ORDER BY p.scheduled_at,p.id LIMIT 101
    ) x;
    RETURN jsonb_build_object('ok',true,'brand_id',p_brand_id,'role',v_context->>'role','posts',v_rows - CASE WHEN v_more THEN 100 ELSE 101 END,
        'next',CASE WHEN v_more THEN jsonb_build_object('at',v_rows->99->>'scheduled_at','id',v_rows->99->>'id') ELSE NULL END);
EXCEPTION WHEN lock_not_available THEN
  PERFORM pg_catalog.set_config('calendar.receipt','consumed',true);
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.list_social_calendar_v2(text,uuid,text,timestamptz,timestamptz,text,text,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.reschedule_social_post_v2(
  p_auth_id TEXT, p_brand_id UUID, p_expected_owner_auth_id TEXT, p_post_id UUID,p_expected_at TIMESTAMPTZ,p_scheduled_at TIMESTAMPTZ
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_context jsonb;
  v_actor uuid; v_post public.social_posts%ROWTYPE; v_updated timestamptz; v_locking_post boolean:=false;
BEGIN
  v_context:=public._calendar_authority_v2(p_auth_id,p_brand_id,p_expected_owner_auth_id,'reschedule_social_post_v2');
  IF (v_context->>'ok')::boolean IS NOT TRUE THEN RETURN v_context; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.social_posts WHERE id=p_post_id AND brand_id=p_brand_id) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_NOT_FOUND');
  END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_scheduled_at IS NULL OR NOT isfinite(p_scheduled_at) OR p_scheduled_at<=clock_timestamp()+interval '1 minute'
    OR p_expected_at IS NULL OR NOT isfinite(p_expected_at) THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SCHEDULE'); END IF;
  v_locking_post:=true;
  PERFORM id FROM public.social_post_targets WHERE post_id=p_post_id ORDER BY id FOR UPDATE NOWAIT;
  SELECT p.* INTO v_post FROM public.social_posts p WHERE p.id=p_post_id AND p.brand_id=p_brand_id FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','POST_NOT_FOUND'); END IF;
  IF v_post.status<>'scheduled' OR NOT EXISTS(SELECT 1 FROM public.social_post_targets WHERE post_id=p_post_id)
    OR EXISTS(SELECT 1 FROM public.social_post_targets WHERE post_id=p_post_id AND (publish_status<>'pending' OR attempts<>0 OR claimed_at IS NOT NULL)) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_STARTED'); END IF;
  IF p_scheduled_at<=clock_timestamp()+interval '1 minute' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SCHEDULE'); END IF;
  IF v_post.scheduled_at=p_scheduled_at THEN RETURN jsonb_build_object('ok',true,'idempotent',true,'scheduled_at',v_post.scheduled_at); END IF;
  IF v_post.scheduled_at<>p_expected_at THEN RETURN jsonb_build_object('ok',false,'code','SCHEDULE_CHANGED'); END IF;
  UPDATE public.social_post_targets SET next_attempt_at=p_scheduled_at WHERE post_id=p_post_id;
  UPDATE public.social_posts SET scheduled_at=p_scheduled_at,updated_at=clock_timestamp() WHERE id=p_post_id AND brand_id=p_brand_id;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail)
    VALUES(v_actor,v_post.brand_id,'rescheduled_post',p_post_id,jsonb_build_object('from',v_post.scheduled_at,'to',p_scheduled_at));
  RETURN jsonb_build_object('ok',true,'idempotent',false,'scheduled_at',p_scheduled_at);
EXCEPTION WHEN lock_not_available THEN
  PERFORM pg_catalog.set_config('calendar.receipt','consumed',true);
  IF v_locking_post THEN RETURN jsonb_build_object('ok',false,'code','POST_BUSY'); END IF;
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.reschedule_social_post_v2(text,uuid,text,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.cancel_social_post_v2(
  p_auth_id TEXT, p_brand_id UUID, p_expected_owner_auth_id TEXT, p_post_id UUID,p_expected_updated_at TIMESTAMPTZ
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_context jsonb;
  v_actor uuid; v_post public.social_posts%ROWTYPE; v_updated timestamptz; v_locking_post boolean:=false;
BEGIN
  v_context:=public._calendar_authority_v2(p_auth_id,p_brand_id,p_expected_owner_auth_id,'cancel_social_post_v2');
  IF (v_context->>'ok')::boolean IS NOT TRUE THEN RETURN v_context; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.social_posts WHERE id=p_post_id AND brand_id=p_brand_id) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_NOT_FOUND');
  END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_expected_updated_at IS NULL OR NOT isfinite(p_expected_updated_at) THEN RETURN jsonb_build_object('ok',false,'code','INVALID_POST_VERSION'); END IF;
  v_locking_post:=true;
  PERFORM id FROM public.social_post_targets WHERE post_id=p_post_id ORDER BY id FOR UPDATE NOWAIT;
  SELECT * INTO v_post FROM public.social_posts WHERE id=p_post_id AND brand_id=p_brand_id FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','POST_NOT_FOUND'); END IF;
  IF v_post.status='canceled' THEN RETURN jsonb_build_object('ok',true,'idempotent',true,'updated_at',v_post.updated_at); END IF;
  IF v_post.status<>'scheduled' OR NOT EXISTS(SELECT 1 FROM public.social_post_targets WHERE post_id=p_post_id)
    OR EXISTS(SELECT 1 FROM public.social_post_targets WHERE post_id=p_post_id AND (publish_status<>'pending' OR attempts<>0 OR claimed_at IS NOT NULL)) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_STARTED'); END IF;
  IF v_post.updated_at<>p_expected_updated_at THEN RETURN jsonb_build_object('ok',false,'code','POST_CHANGED'); END IF;
  UPDATE public.social_posts SET status='canceled',updated_at=clock_timestamp() WHERE id=p_post_id AND brand_id=p_brand_id RETURNING updated_at INTO v_updated;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id)
    VALUES(v_actor,p_brand_id,'canceled_post',p_post_id);
  RETURN jsonb_build_object('ok',true,'idempotent',false,'updated_at',v_updated);
EXCEPTION WHEN lock_not_available THEN
  PERFORM pg_catalog.set_config('calendar.receipt','consumed',true);
  IF v_locking_post THEN RETURN jsonb_build_object('ok',false,'code','POST_BUSY'); END IF;
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.cancel_social_post_v2(text,uuid,text,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.restore_social_post_v2(
  p_auth_id TEXT, p_brand_id UUID, p_expected_owner_auth_id TEXT, p_post_id UUID,p_expected_updated_at TIMESTAMPTZ,p_scheduled_at TIMESTAMPTZ
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_context jsonb;
  v_actor uuid; v_post public.social_posts%ROWTYPE; v_updated timestamptz; v_locking_post boolean:=false;
BEGIN
  v_context:=public._calendar_authority_v2(p_auth_id,p_brand_id,p_expected_owner_auth_id,'restore_social_post_v2');
  IF (v_context->>'ok')::boolean IS NOT TRUE THEN RETURN v_context; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.social_posts WHERE id=p_post_id AND brand_id=p_brand_id) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_NOT_FOUND');
  END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_expected_updated_at IS NULL OR NOT isfinite(p_expected_updated_at) THEN RETURN jsonb_build_object('ok',false,'code','INVALID_POST_VERSION'); END IF;
  IF p_scheduled_at IS NULL OR NOT isfinite(p_scheduled_at) OR p_scheduled_at<=clock_timestamp()+interval '1 minute' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SCHEDULE'); END IF;
  v_locking_post:=true;
  PERFORM id FROM public.social_post_targets WHERE post_id=p_post_id ORDER BY id FOR UPDATE NOWAIT;
  SELECT * INTO v_post FROM public.social_posts WHERE id=p_post_id AND brand_id=p_brand_id FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','POST_NOT_FOUND'); END IF;
  IF v_post.status='scheduled' AND v_post.scheduled_at=p_scheduled_at THEN
    RETURN jsonb_build_object('ok',true,'idempotent',true,'scheduled_at',v_post.scheduled_at,'updated_at',v_post.updated_at); END IF;
  IF v_post.status<>'canceled' OR NOT EXISTS(SELECT 1 FROM public.social_post_targets WHERE post_id=p_post_id)
    OR EXISTS(SELECT 1 FROM public.social_post_targets WHERE post_id=p_post_id AND (publish_status<>'pending' OR attempts<>0 OR claimed_at IS NOT NULL)) THEN
    RETURN jsonb_build_object('ok',false,'code','RESTORE_UNAVAILABLE'); END IF;
  IF v_post.updated_at<>p_expected_updated_at THEN RETURN jsonb_build_object('ok',false,'code','POST_CHANGED'); END IF;
  IF p_scheduled_at<=clock_timestamp()+interval '1 minute' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SCHEDULE'); END IF;
  UPDATE public.social_post_targets SET next_attempt_at=p_scheduled_at WHERE post_id=p_post_id;
  UPDATE public.social_posts SET status='scheduled',scheduled_at=p_scheduled_at,updated_at=clock_timestamp()
    WHERE id=p_post_id AND brand_id=p_brand_id RETURNING updated_at INTO v_updated;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail)
    VALUES(v_actor,p_brand_id,'restored_post',p_post_id,jsonb_build_object('to',p_scheduled_at));
  RETURN jsonb_build_object('ok',true,'idempotent',false,'scheduled_at',p_scheduled_at,'updated_at',v_updated);
EXCEPTION WHEN lock_not_available THEN
  PERFORM pg_catalog.set_config('calendar.receipt','consumed',true);
  IF v_locking_post THEN RETURN jsonb_build_object('ok',false,'code','POST_BUSY'); END IF;
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.restore_social_post_v2(text,uuid,text,uuid,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
