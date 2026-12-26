-- 0758: Publish reviews, feeds and shared brands behave as their screens say (ADR-0413).
-- A post waiting for its reviewers cannot be approved from the draft list, and discarding it closes the request.
-- Feeds post to networks that take words and a link, only while the brand's plan is live, and turning automatic posting on
-- leaves the items already waiting for review alone. Shared brands name their owner, and an invitation says when it has expired.
-- Argument lists are unchanged; the new fields and refusals are additions the previous release ignores or reports as a failure.
BEGIN;

CREATE OR REPLACE FUNCTION public.approve_social_post_batch(p_auth_id text, p_brand_id uuid, p_batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_context JSONB;v_actor UUID;v_post UUID;v_approved INTEGER:=0;v_failed INTEGER;
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,ARRAY['owner','manager','reviewer'],false);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_batch_id IS NULL THEN RETURN jsonb_build_object('ok',false,'code','INVALID_BATCH'); END IF;
  -- A post its reviewers have not answered yet is theirs to release (decide_social_approval), not the draft list's.
  FOR v_post IN UPDATE public.social_posts SET status='scheduled',scheduled_at=greatest(scheduled_at,now()),updated_at=now()
    WHERE brand_id=p_brand_id AND draft_batch_id=p_batch_id AND status='draft'
      AND NOT EXISTS(SELECT 1 FROM public.social_approval_requests r WHERE r.post_id=social_posts.id AND r.status='pending') RETURNING id
  LOOP PERFORM public.settle_social_post(v_post);v_approved:=v_approved+1;END LOOP;
  SELECT count(*) INTO v_failed FROM public.social_posts WHERE brand_id=p_brand_id AND draft_batch_id=p_batch_id AND status='failed';
  IF v_approved>0 THEN INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail)
    VALUES(v_actor,p_brand_id,'approve_drafts',p_batch_id,jsonb_build_object('posts',v_approved)); END IF;
  IF v_approved=0 AND EXISTS(SELECT 1 FROM public.social_posts p JOIN public.social_approval_requests r ON r.post_id=p.id AND r.status='pending'
    WHERE p.brand_id=p_brand_id AND p.draft_batch_id=p_batch_id AND p.status='draft') THEN
    RETURN jsonb_build_object('ok',false,'code','AWAITING_REVIEW'); END IF;
  RETURN jsonb_build_object('ok',true,'approved',v_approved,'failed',v_failed);
END $function$;
REVOKE ALL ON FUNCTION public.approve_social_post_batch(text,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_social_post_batch(text,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.list_social_post_drafts(p_auth_id text, p_brand_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_rows JSONB;
BEGIN
    IF public.social_brand_owner(p_auth_id, p_brand_id) IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BRAND_NOT_FOUND');
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id,
        'draft_batch_id', p.draft_batch_id,
        'scheduled_at', p.scheduled_at,
        'global_text', p.global_text,
        'created_at', p.created_at,
        'awaiting_review', EXISTS (SELECT 1 FROM public.social_approval_requests r WHERE r.post_id = p.id AND r.status = 'pending'),
        'media', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('media_type', m.media_type, 'job_id', m.source_job_id) ORDER BY m."position")
            FROM public.social_post_media m WHERE m.post_id = p.id
        ), '[]'::jsonb),
        'networks', COALESCE((
            SELECT jsonb_agg(t.network ORDER BY t.network)
            FROM public.social_post_targets t WHERE t.post_id = p.id
        ), '[]'::jsonb)
    ) ORDER BY p.created_at, p.scheduled_at, p.id), '[]'::jsonb)
    INTO v_rows
    FROM (
        SELECT * FROM public.social_posts
        WHERE brand_id = p_brand_id AND status = 'draft'
        ORDER BY created_at, scheduled_at, id
        LIMIT 200
    ) p;
    RETURN jsonb_build_object('ok', true, 'drafts', v_rows);
END $function$;
REVOKE ALL ON FUNCTION public.list_social_post_drafts(text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_social_post_drafts(text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.discard_social_post_drafts(p_auth_id text, p_brand_id uuid, p_batch_id uuid, p_post_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_context JSONB;v_actor UUID;v_discarded INTEGER;
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,ARRAY['owner','manager','reviewer'],false);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_batch_id IS NULL THEN RETURN jsonb_build_object('ok',false,'code','INVALID_BATCH'); END IF;
  WITH discarded AS (
    UPDATE public.social_posts SET status='canceled',updated_at=now()
      WHERE brand_id=p_brand_id AND draft_batch_id=p_batch_id AND status='draft' AND (p_post_id IS NULL OR id=p_post_id) RETURNING id
  ),targets AS (
    UPDATE public.social_post_targets t SET publish_status='failed',last_error='draft_discarded',claim_key=NULL
      FROM discarded d WHERE t.post_id=d.id AND t.publish_status='pending' RETURNING t.id
  ),requests AS (
    UPDATE public.social_approval_requests r SET status='canceled',resolved_at=now(),updated_at=now()
      FROM discarded d WHERE r.post_id=d.id AND r.status='pending' RETURNING r.id
  ),events AS (
    INSERT INTO public.social_approval_events(request_id,actor_user_id,action,detail)
      SELECT r.id,v_actor,'canceled',jsonb_build_object('reason','draft_discarded') FROM requests r
  ) SELECT count(*) INTO v_discarded FROM discarded;
  IF v_discarded>0 THEN INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail)
    VALUES(v_actor,p_brand_id,'discard_drafts',p_batch_id,jsonb_build_object('posts',v_discarded,'post_id',p_post_id)); END IF;
  RETURN jsonb_build_object('ok',true,'discarded',v_discarded);
END $function$;
REVOKE ALL ON FUNCTION public.discard_social_post_drafts(text,uuid,uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discard_social_post_drafts(text,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_due_social_publish_autolists(p_limit integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_limit INTEGER;v_autolists JSONB;
BEGIN
  v_limit:=least(greatest(coalesce(p_limit,5),1),10);
  WITH claimed AS (
    SELECT a.id FROM public.social_publish_autolists a JOIN public.social_publish_queues q ON q.id=a.queue_id
    WHERE a.enabled AND q.enabled AND a.next_refresh_at<=now()
      AND EXISTS(SELECT 1 FROM public.social_brands b JOIN public.social_publish_subscriptions s ON s.user_id=b.owner_user_id
        WHERE b.id=a.brand_id AND s.status IN ('active','past_due') AND s.current_period_end>now()) ORDER BY a.next_refresh_at,a.id FOR UPDATE OF a SKIP LOCKED LIMIT v_limit
  ), updated AS (
    UPDATE public.social_publish_autolists a SET next_refresh_at=now()+make_interval(mins=>a.refresh_interval_minutes),updated_at=now()
    FROM claimed c WHERE a.id=c.id RETURNING a.*
  ) SELECT jsonb_agg(jsonb_build_object('id',u.id,'feed_url',u.feed_url,'etag',u.etag,'last_modified',u.last_modified,'auto_schedule',u.auto_schedule) ORDER BY u.id) INTO v_autolists FROM updated u;
  RETURN jsonb_build_object('ok',true,'autolists',coalesce(v_autolists,'[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.claim_due_social_publish_autolists(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_due_social_publish_autolists(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.save_social_publish_autolist(p_auth_id text, p_brand_id uuid, p_id uuid, p_queue_id uuid, p_name text, p_feed_url text, p_caption_template text, p_refresh_interval_minutes integer, p_enabled boolean, p_auto_schedule boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_context JSONB;v_actor UUID;v_id UUID;v_created BOOLEAN:=false;
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,ARRAY['owner','manager','editor'],true);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;v_actor:=(v_context->>'actor_id')::UUID;
  p_name:=btrim(coalesce(p_name,''));p_feed_url:=btrim(coalesce(p_feed_url,''));p_caption_template:=btrim(coalesce(p_caption_template,''));
  IF char_length(p_name) NOT BETWEEN 1 AND 80 OR p_feed_url !~ '^https://' OR char_length(p_feed_url)>2048
    OR char_length(p_caption_template) NOT BETWEEN 1 AND 4000
    OR replace(replace(replace(p_caption_template,'{{title}}',''),'{{link}}',''),'{{summary}}','') ~ '\{\{[^}]+\}\}'
    OR p_refresh_interval_minutes NOT IN (30,60,180,360,720,1440)
    OR NOT EXISTS(SELECT 1 FROM public.social_publish_queues q WHERE q.id=p_queue_id AND q.brand_id=p_brand_id)
  THEN RETURN jsonb_build_object('ok',false,'code','INVALID_AUTOLIST'); END IF;
  IF p_id IS NULL THEN
    IF (SELECT count(*) FROM public.social_publish_autolists a WHERE a.brand_id=p_brand_id)>=20 THEN RETURN jsonb_build_object('ok',false,'code','AUTOLIST_LIMIT'); END IF;
    INSERT INTO public.social_publish_autolists(brand_id,queue_id,created_by_user_id,name,feed_url,caption_template,refresh_interval_minutes,enabled,auto_schedule)
      VALUES(p_brand_id,p_queue_id,v_actor,p_name,p_feed_url,p_caption_template,p_refresh_interval_minutes,coalesce(p_enabled,true),coalesce(p_auto_schedule,false)) RETURNING id INTO v_id;v_created:=true;
  ELSE
    -- Turning automatic posting on covers what the feed publishes from now on, not what was left for review.
    IF coalesce(p_auto_schedule,false) THEN
      UPDATE public.social_publish_autolist_items i SET status='skipped' FROM public.social_publish_autolists a
        WHERE a.id=p_id AND a.brand_id=p_brand_id AND NOT a.auto_schedule AND i.autolist_id=a.id AND i.status='pending';
    END IF;
    UPDATE public.social_publish_autolists SET queue_id=p_queue_id,name=p_name,feed_url=p_feed_url,caption_template=p_caption_template,
      refresh_interval_minutes=p_refresh_interval_minutes,enabled=coalesce(p_enabled,true),auto_schedule=coalesce(p_auto_schedule,false),
      next_refresh_at=CASE WHEN coalesce(p_enabled,true) THEN least(next_refresh_at,now()) ELSE next_refresh_at END,updated_at=now()
      WHERE id=p_id AND brand_id=p_brand_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RETURN jsonb_build_object('ok',false,'code','AUTOLIST_NOT_FOUND'); END IF;
  END IF;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail) VALUES(v_actor,p_brand_id,'save_publish_autolist',v_id,jsonb_build_object('created',v_created,'auto_schedule',coalesce(p_auto_schedule,false)));
  RETURN jsonb_build_object('ok',true,'autolist_id',v_id,'created',v_created);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('ok',false,'code','AUTOLIST_NAME_TAKEN');
END $function$;
REVOKE ALL ON FUNCTION public.save_social_publish_autolist(text,uuid,uuid,uuid,text,text,text,integer,boolean,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_social_publish_autolist(text,uuid,uuid,uuid,text,text,text,integer,boolean,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.schedule_social_publish_autolist_items(p_id uuid, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_autolist public.social_publish_autolists%ROWTYPE;v_queue public.social_publish_queues%ROWTYPE;v_item public.social_publish_autolist_items%ROWTYPE;
  v_at TIMESTAMPTZ;v_post UUID;v_key TEXT;v_text TEXT;v_scheduled INTEGER:=0;v_limit INTEGER;v_accounts UUID[];
BEGIN
  v_limit:=least(greatest(coalesce(p_limit,10),1),20);SELECT * INTO v_autolist FROM public.social_publish_autolists WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','AUTOLIST_NOT_FOUND'); END IF;
  IF NOT v_autolist.enabled OR NOT v_autolist.auto_schedule THEN RETURN jsonb_build_object('ok',true,'scheduled',0); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.social_brands b JOIN public.social_publish_subscriptions s ON s.user_id=b.owner_user_id
        WHERE b.id=v_autolist.brand_id AND s.status IN ('active','past_due') AND s.current_period_end>now()) THEN RETURN jsonb_build_object('ok',true,'scheduled',0); END IF;
  SELECT * INTO v_queue FROM public.social_publish_queues WHERE id=v_autolist.queue_id AND brand_id=v_autolist.brand_id AND enabled;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','QUEUE_NOT_FOUND'); END IF;
  -- A feed item is words and a link, so it goes only to the networks that take a post with no picture (lib/social/textPost.js).
  SELECT array_agg(a.id) INTO v_accounts FROM public.social_accounts a WHERE a.id=ANY(v_queue.account_ids) AND a.brand_id=v_autolist.brand_id
    AND a.status='active' AND a.network IN ('facebook','twitter','linkedin','threads','bluesky','gmb');
  IF v_accounts IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NO_TEXT_ACCOUNTS'); END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('social-queue-slot:'||v_queue.id::TEXT,0));
  FOR v_item IN SELECT * FROM public.social_publish_autolist_items WHERE autolist_id=p_id AND status='pending' ORDER BY coalesce(published_at,created_at),id FOR UPDATE SKIP LOCKED LIMIT v_limit LOOP
    WITH candidates AS (
      SELECT ((d.day::DATE+make_interval(mins=>s.minute_of_day)) AT TIME ZONE v_queue.timezone) scheduled_at
      FROM public.social_publish_queue_slots s CROSS JOIN LATERAL generate_series((now() AT TIME ZONE v_queue.timezone)::DATE,((now() AT TIME ZONE v_queue.timezone)::DATE+56),interval '1 day') d(day)
      WHERE s.queue_id=v_queue.id AND extract(isodow FROM d.day)::INTEGER=s.iso_weekday
    ) SELECT c.scheduled_at INTO v_at FROM candidates c WHERE c.scheduled_at>now()+interval '5 minutes'
      AND NOT EXISTS(SELECT 1 FROM public.social_publish_queue_assignments a WHERE a.queue_id=v_queue.id AND a.scheduled_at=c.scheduled_at AND (a.post_id IS NOT NULL OR a.expires_at>now())) ORDER BY c.scheduled_at LIMIT 1;
    EXIT WHEN v_at IS NULL;v_key:='autolist_'||replace(v_item.id::TEXT,'-','');
    v_text:=left(replace(replace(replace(v_autolist.caption_template,'{{title}}',v_item.title),'{{link}}',v_item.link),'{{summary}}',coalesce(v_item.summary,'')),4000);
    INSERT INTO public.social_posts(brand_id,created_by_user_id,status,scheduled_at,global_text,idempotency_key) VALUES(v_autolist.brand_id,v_autolist.created_by_user_id,'scheduled',v_at,v_text,v_key) RETURNING id INTO v_post;
    -- Where the full text does not fit, the title is shortened and the link kept whole. X counts most non-Latin letters twice.
    INSERT INTO public.social_post_targets(post_id,account_id,network,text_override)
      SELECT v_post,a.id,a.network,CASE WHEN char_length(v_text)>m.most
        THEN left(v_item.title,greatest(m.most-char_length(v_item.link)-1,0))||E'\n'||v_item.link END
      FROM public.social_accounts a CROSS JOIN LATERAL (SELECT CASE a.network WHEN 'twitter' THEN CASE WHEN v_text ~ '[^\u0001-\u10FF]' THEN 140 ELSE 280 END
        WHEN 'bluesky' THEN 300 WHEN 'threads' THEN 500 WHEN 'gmb' THEN 1500 WHEN 'linkedin' THEN 3000 ELSE 4000 END most) m
      WHERE a.id=ANY(v_accounts);
    INSERT INTO public.social_publish_queue_assignments(queue_id,brand_id,idempotency_key,scheduled_at,post_id,expires_at) VALUES(v_queue.id,v_autolist.brand_id,v_key,v_at,v_post,now());
    UPDATE public.social_publish_autolist_items SET status='scheduled',post_id=v_post WHERE id=v_item.id;v_scheduled:=v_scheduled+1;
    INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail) VALUES(v_autolist.created_by_user_id,v_autolist.brand_id,'autolist_schedule',v_post,jsonb_build_object('autolist_id',p_id,'item_id',v_item.id));
  END LOOP;
  RETURN jsonb_build_object('ok',true,'scheduled',v_scheduled);
END $function$;
REVOKE ALL ON FUNCTION public.schedule_social_publish_autolist_items(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schedule_social_publish_autolist_items(uuid,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.list_social_brand_access(p_auth_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user UUID;
BEGIN
  IF p_auth_id IS NULL OR p_auth_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND');
  END IF;
  SELECT u.id INTO v_user FROM public.users u JOIN auth.users a ON a.id=p_auth_id::UUID WHERE u.auth_id=p_auth_id;
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok',false,'code','USER_NOT_FOUND'); END IF;

  RETURN jsonb_build_object('ok',true,'brands',COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id',access.id,'label',access.label,'timezone',access.timezone,'role',access.role,
      'owner_email',CASE WHEN access.role<>'owner' THEN (SELECT o.email FROM public.users o WHERE o.id=access.owner_user_id) END,
      'paid',EXISTS(SELECT 1 FROM public.social_publish_subscriptions s
        WHERE s.user_id=access.owner_user_id AND s.status IN ('active','past_due') AND s.current_period_end>now())
    ) ORDER BY CASE access.role WHEN 'owner' THEN 0 ELSE 1 END,access.label,access.id)
    FROM (
      SELECT b.id,b.label,b.timezone,b.owner_user_id,'owner'::TEXT role
      FROM public.social_brands b WHERE b.owner_user_id=v_user
      UNION ALL
      SELECT b.id,b.label,b.timezone,b.owner_user_id,m.role
      FROM public.social_brand_members m JOIN public.social_brands b ON b.id=m.brand_id
      WHERE m.user_id=v_user AND b.owner_user_id<>v_user
    ) access
  ),'[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.list_social_brand_access(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_social_brand_access(text) TO service_role;

CREATE OR REPLACE FUNCTION public.list_social_team(p_auth_id text, p_brand_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_role TEXT;
BEGIN
  v_role:=public.social_brand_role(p_auth_id,p_brand_id);
  IF v_role IS NULL THEN RETURN jsonb_build_object('ok',false,'code','BRAND_NOT_FOUND'); END IF;
  IF v_role NOT IN ('owner','manager') THEN RETURN jsonb_build_object('ok',false,'code','FORBIDDEN'); END IF;
  RETURN jsonb_build_object('ok',true,'brand_id',p_brand_id,'brand_name',(SELECT label FROM public.social_brands WHERE id=p_brand_id),'actor_role',v_role,
    'members',coalesce((SELECT jsonb_agg(x ORDER BY CASE x->>'role' WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END,x->>'email') FROM (
      SELECT jsonb_build_object('user_id',u.id,'email',u.email,'role','owner','joined_at',b.created_at) x FROM public.social_brands b JOIN public.users u ON u.id=b.owner_user_id WHERE b.id=p_brand_id
      UNION ALL
      SELECT jsonb_build_object('user_id',u.id,'email',u.email,'role',m.role,'joined_at',m.joined_at) x FROM public.social_brand_members m JOIN public.users u ON u.id=m.user_id WHERE m.brand_id=p_brand_id
    ) q),'[]'::jsonb),
    'invitations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'role',i.role,'status',i.status,'expires_at',i.expires_at,'expired',i.expires_at<=now(),'created_at',i.created_at) ORDER BY i.created_at DESC)
      FROM public.social_brand_invitations i WHERE i.brand_id=p_brand_id AND i.status='pending'),'[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.list_social_team(text,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_social_team(text,uuid) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
