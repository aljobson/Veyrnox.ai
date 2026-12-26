-- 0749: people can cancel, move and restore scheduled posts again (ADR-0412).
-- 0694 closed both generations of the Calendar functions until a gateway hook was installed. The hook never was, while the
-- Calendar itself stayed on, so every post in it was read only. The v2 functions keep their brand, owner, role, plan and
-- version checks; only the hook's receipt goes, replaced by a lock timeout they set themselves. The old functions stay closed.
-- A network that has already failed no longer stops the ones still waiting from being cancelled or moved.
BEGIN;

CREATE OR REPLACE FUNCTION public._social_post_unsent(p_post_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT COALESCE(bool_or(t.publish_status='pending'),false)
     AND COALESCE(bool_and(t.publish_status='failed' OR (t.publish_status='pending' AND t.attempts=0 AND t.claimed_at IS NULL)),false)
    FROM public.social_post_targets t WHERE t.post_id=p_post_id
$$;
REVOKE ALL ON FUNCTION public._social_post_unsent(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public._calendar_authority_v2(
  p_auth_id text, p_brand_id uuid, p_expected_owner_auth_id text, p_operation text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  actor uuid;
  v_owner uuid;
  member_role text;
BEGIN
  -- Waiting on another change gives up after a quarter of a second; the role's statement_timeout bounds the rest.
  PERFORM pg_catalog.set_config('lock_timeout','250ms',true);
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
REVOKE ALL ON FUNCTION public._calendar_authority_v2(text,uuid,text,text) FROM PUBLIC, anon, authenticated, service_role;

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
            'can_reschedule',p.status='scheduled' AND public._social_post_unsent(p.id),
            'can_cancel',p.status='scheduled' AND public._social_post_unsent(p.id),
            'can_restore',p.status='canceled' AND public._social_post_unsent(p.id),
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
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.list_social_calendar_v2(text,uuid,text,timestamptz,timestamptz,text,text,timestamptz,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_social_calendar_v2(text,uuid,text,timestamptz,timestamptz,text,text,timestamptz,uuid) TO service_role;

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
  IF v_post.status<>'scheduled' OR NOT public._social_post_unsent(p_post_id) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_STARTED'); END IF;
  IF p_scheduled_at<=clock_timestamp()+interval '1 minute' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SCHEDULE'); END IF;
  IF v_post.scheduled_at=p_scheduled_at THEN RETURN jsonb_build_object('ok',true,'idempotent',true,'scheduled_at',v_post.scheduled_at); END IF;
  IF v_post.scheduled_at<>p_expected_at THEN RETURN jsonb_build_object('ok',false,'code','SCHEDULE_CHANGED'); END IF;
  UPDATE public.social_post_targets SET next_attempt_at=p_scheduled_at WHERE post_id=p_post_id AND publish_status='pending';
  UPDATE public.social_posts SET scheduled_at=p_scheduled_at,updated_at=clock_timestamp() WHERE id=p_post_id AND brand_id=p_brand_id;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail)
    VALUES(v_actor,v_post.brand_id,'rescheduled_post',p_post_id,jsonb_build_object('from',v_post.scheduled_at,'to',p_scheduled_at));
  RETURN jsonb_build_object('ok',true,'idempotent',false,'scheduled_at',p_scheduled_at);
EXCEPTION WHEN lock_not_available THEN
  IF v_locking_post THEN RETURN jsonb_build_object('ok',false,'code','POST_BUSY'); END IF;
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.reschedule_social_post_v2(text,uuid,text,uuid,timestamptz,timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reschedule_social_post_v2(text,uuid,text,uuid,timestamptz,timestamptz) TO service_role;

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
  IF v_post.status<>'scheduled' OR NOT public._social_post_unsent(p_post_id) THEN
    RETURN jsonb_build_object('ok',false,'code','POST_STARTED'); END IF;
  IF v_post.updated_at<>p_expected_updated_at THEN RETURN jsonb_build_object('ok',false,'code','POST_CHANGED'); END IF;
  UPDATE public.social_posts SET status='canceled',updated_at=clock_timestamp() WHERE id=p_post_id AND brand_id=p_brand_id RETURNING updated_at INTO v_updated;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id)
    VALUES(v_actor,p_brand_id,'canceled_post',p_post_id);
  RETURN jsonb_build_object('ok',true,'idempotent',false,'updated_at',v_updated);
EXCEPTION WHEN lock_not_available THEN
  IF v_locking_post THEN RETURN jsonb_build_object('ok',false,'code','POST_BUSY'); END IF;
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.cancel_social_post_v2(text,uuid,text,uuid,timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_social_post_v2(text,uuid,text,uuid,timestamptz) TO service_role;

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
  IF v_post.status<>'canceled' OR NOT public._social_post_unsent(p_post_id) THEN
    RETURN jsonb_build_object('ok',false,'code','RESTORE_UNAVAILABLE'); END IF;
  IF v_post.updated_at<>p_expected_updated_at THEN RETURN jsonb_build_object('ok',false,'code','POST_CHANGED'); END IF;
  IF p_scheduled_at<=clock_timestamp()+interval '1 minute' THEN RETURN jsonb_build_object('ok',false,'code','INVALID_SCHEDULE'); END IF;
  UPDATE public.social_post_targets SET next_attempt_at=p_scheduled_at WHERE post_id=p_post_id AND publish_status='pending';
  UPDATE public.social_posts SET status='scheduled',scheduled_at=p_scheduled_at,updated_at=clock_timestamp()
    WHERE id=p_post_id AND brand_id=p_brand_id RETURNING updated_at INTO v_updated;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail)
    VALUES(v_actor,p_brand_id,'restored_post',p_post_id,jsonb_build_object('to',p_scheduled_at));
  RETURN jsonb_build_object('ok',true,'idempotent',false,'scheduled_at',p_scheduled_at,'updated_at',v_updated);
EXCEPTION WHEN lock_not_available THEN
  IF v_locking_post THEN RETURN jsonb_build_object('ok',false,'code','POST_BUSY'); END IF;
  RETURN jsonb_build_object('ok',false,'code','AUTHORITY_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.restore_social_post_v2(text,uuid,text,uuid,timestamptz,timestamptz) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restore_social_post_v2(text,uuid,text,uuid,timestamptz,timestamptz) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
