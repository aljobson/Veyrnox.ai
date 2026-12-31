-- 0792: a team member's feeds stop when they lose the right to schedule posts (ADR-0413 amendment 1).
-- A feed goes on posting what its address serves, inside its caption, and the person who set either may mean harm once they are
-- out. Removing them, or giving them a role that cannot schedule, changed only their membership. Now it also pauses those feeds
-- and moves the posts they had waiting to drafts, where a teammate approves or discards them. Deleting their account does the same.
-- Argument lists are unchanged. The previous release saves every feed as the brand's owner, which still works.
BEGIN;

ALTER TABLE public.social_publish_autolists ADD COLUMN IF NOT EXISTS caption_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS social_publish_autolists_caption_by_idx ON public.social_publish_autolists(caption_by_user_id);
COMMENT ON COLUMN public.social_publish_autolists.created_by_user_id IS
  'Who set the feed address. Its posts carry their name.';
COMMENT ON COLUMN public.social_publish_autolists.caption_by_user_id IS
  'Who wrote the caption. Null when it is the person who set the address.';

CREATE OR REPLACE FUNCTION private.social_can_schedule(p_brand_id UUID,p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.users u JOIN public.social_brands b ON b.id=p_brand_id
    LEFT JOIN public.social_brand_members m ON m.brand_id=b.id AND m.user_id=u.id
    WHERE u.id=p_user_id AND u.deleted_at IS NULL AND (b.owner_user_id=u.id OR m.role IN ('manager','editor')))
$$;
REVOKE ALL ON FUNCTION private.social_can_schedule(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.social_stop_member_feeds(p_brand_id UUID,p_user_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_feeds UUID[];v_posts UUID[];v_paused INTEGER;v_held INTEGER;v_batch UUID:=gen_random_uuid();
BEGIN
  -- Feeds first: a run that is adding posts holds its feed's row, so by the next statement its posts can be seen.
  SELECT array_agg(f.id) INTO v_feeds FROM (SELECT a.id FROM public.social_publish_autolists a WHERE a.brand_id=p_brand_id
    AND (a.created_by_user_id=p_user_id OR a.caption_by_user_id=p_user_id) ORDER BY a.id FOR UPDATE) f;
  UPDATE public.social_publish_autolists SET enabled=false,auto_schedule=false,updated_at=now() WHERE id=ANY(v_feeds) AND (enabled OR auto_schedule);
  GET DIAGNOSTICS v_paused=ROW_COUNT;
  -- Then what they had waiting: posts from their address, or in their words, whatever has happened to the feed since. A post with a
  -- batch has been a draft and was approved, so it stays.
  SELECT array_agg(p.id) INTO v_posts FROM public.social_posts p
    WHERE p.brand_id=p_brand_id AND p.status='scheduled' AND p.draft_batch_id IS NULL AND p.idempotency_key ~ '^autolist_[0-9a-f]{32}$'
      AND (p.created_by_user_id=p_user_id OR EXISTS(SELECT 1 FROM public.social_account_actions l
        WHERE l.brand_id=p_brand_id AND l.action='autolist_schedule' AND l.target_id=p.id AND l.detail->>'caption_by'=p_user_id::TEXT));
  -- The publisher skips a locked target, and a post it has started on is left to finish.
  PERFORM t.id FROM public.social_post_targets t WHERE t.post_id=ANY(v_posts) ORDER BY t.id FOR UPDATE;
  UPDATE public.social_posts p SET status='draft',draft_batch_id=v_batch,updated_at=now()
    WHERE p.id=ANY(v_posts) AND p.status='scheduled' AND p.draft_batch_id IS NULL AND public._social_post_unsent(p.id);
  GET DIAGNOSTICS v_held=ROW_COUNT;
  RETURN jsonb_build_object('feeds_paused',v_paused,'posts_held',v_held);
END $$;
REVOKE ALL ON FUNCTION private.social_stop_member_feeds(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

-- A teammate may delete their account while on someone else's team. Their own brands are cleared by erase_account.
CREATE OR REPLACE FUNCTION private.social_feeds_stop_erased_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM private.social_stop_member_feeds(m.brand_id,m.user_id) FROM public.social_brand_members m WHERE m.user_id=NEW.id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.social_feeds_stop_erased_user() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS users_social_feeds_stop_erased ON public.users;
CREATE TRIGGER users_social_feeds_stop_erased AFTER UPDATE OF deleted_at ON public.users
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION private.social_feeds_stop_erased_user();

CREATE OR REPLACE FUNCTION public.save_social_publish_autolist(p_auth_id text, p_brand_id uuid, p_id uuid, p_queue_id uuid, p_name text, p_feed_url text, p_caption_template text, p_refresh_interval_minutes integer, p_enabled boolean, p_auto_schedule boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_context JSONB;v_actor UUID;v_id UUID;v_created BOOLEAN:=false;v_old public.social_publish_autolists%ROWTYPE;v_author UUID;v_writer UUID;
BEGIN
  -- Held to the end, so a removal or an account deletion at the same moment waits and then stops this feed, or goes first and
  -- this save is refused.
  PERFORM 1 FROM public.social_brand_members m JOIN public.users u ON u.id=m.user_id
    WHERE m.brand_id=p_brand_id AND u.auth_id=p_auth_id FOR SHARE OF m FOR KEY SHARE OF u;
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
    SELECT * INTO v_old FROM public.social_publish_autolists WHERE id=p_id AND brand_id=p_brand_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','AUTOLIST_NOT_FOUND'); END IF;
    -- Whoever changes the address or the caption answers for it, and whoever saves the feed of someone who has left takes over their part.
    v_author:=CASE WHEN v_old.feed_url<>p_feed_url OR NOT private.social_can_schedule(p_brand_id,v_old.created_by_user_id) THEN v_actor ELSE v_old.created_by_user_id END;
    v_writer:=coalesce(v_old.caption_by_user_id,v_old.created_by_user_id);
    IF v_old.caption_template<>p_caption_template OR NOT private.social_can_schedule(p_brand_id,v_writer) THEN v_writer:=v_actor; END IF;
    -- Turning automatic posting on covers what the feed publishes from now on, not what was left for review or came from the address
    -- of the person before.
    IF coalesce(p_auto_schedule,false) AND (NOT v_old.auto_schedule OR v_author<>v_old.created_by_user_id) THEN
      UPDATE public.social_publish_autolist_items SET status='skipped' WHERE autolist_id=p_id AND status='pending';
    END IF;
    UPDATE public.social_publish_autolists SET queue_id=p_queue_id,name=p_name,feed_url=p_feed_url,caption_template=p_caption_template,
      refresh_interval_minutes=p_refresh_interval_minutes,enabled=coalesce(p_enabled,true),auto_schedule=coalesce(p_auto_schedule,false),
      created_by_user_id=v_author,caption_by_user_id=nullif(v_writer,v_author),
      next_refresh_at=CASE WHEN coalesce(p_enabled,true) THEN least(next_refresh_at,now()) ELSE next_refresh_at END,updated_at=now()
      WHERE id=p_id RETURNING id INTO v_id;
  END IF;
  INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail) VALUES(v_actor,p_brand_id,'save_publish_autolist',v_id,jsonb_build_object('created',v_created,'auto_schedule',coalesce(p_auto_schedule,false)));
  RETURN jsonb_build_object('ok',true,'autolist_id',v_id,'created',v_created);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('ok',false,'code','AUTOLIST_NAME_TAKEN');
END $function$;
REVOKE ALL ON FUNCTION public.save_social_publish_autolist(text,uuid,uuid,uuid,text,text,text,integer,boolean,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_social_publish_autolist(text,uuid,uuid,uuid,text,text,text,integer,boolean,boolean) TO service_role;

-- As in 0763, and each post's log entry now says who wrote its caption.
CREATE OR REPLACE FUNCTION public.schedule_social_publish_autolist_items(p_id uuid, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_autolist public.social_publish_autolists%ROWTYPE;v_queue public.social_publish_queues%ROWTYPE;v_item public.social_publish_autolist_items%ROWTYPE;
  v_at TIMESTAMPTZ;v_post UUID;v_key TEXT;v_text TEXT;v_scheduled INTEGER:=0;v_limit INTEGER;v_accounts UUID[];
BEGIN
  v_limit:=least(greatest(coalesce(p_limit,10),1),20);
  -- Same order as erase_account: the person, then their feeds.
  PERFORM 1 FROM public.users u JOIN public.social_publish_autolists a ON a.created_by_user_id=u.id WHERE a.id=p_id FOR KEY SHARE OF u;
  SELECT * INTO v_autolist FROM public.social_publish_autolists WHERE id=p_id FOR UPDATE;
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
    INSERT INTO public.social_account_actions(actor_id,brand_id,action,target_id,detail) VALUES(v_autolist.created_by_user_id,v_autolist.brand_id,'autolist_schedule',v_post,jsonb_build_object('autolist_id',p_id,'item_id',v_item.id,
      'caption_by',coalesce(v_autolist.caption_by_user_id,v_autolist.created_by_user_id)));
  END LOOP;
  RETURN jsonb_build_object('ok',true,'scheduled',v_scheduled);
END $function$;
REVOKE ALL ON FUNCTION public.schedule_social_publish_autolist_items(uuid,integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schedule_social_publish_autolist_items(uuid,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.change_social_team_member(p_auth_id TEXT,p_brand_id UUID,p_member_user_id UUID,p_action TEXT,p_role TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_actor UUID;v_actor_role TEXT;v_member public.social_brand_members%ROWTYPE;
  v_stopped JSONB:='{}'::jsonb;
BEGIN
  SELECT id INTO v_actor FROM public.users WHERE auth_id=p_auth_id;
  v_actor_role:=public.social_brand_role(p_auth_id,p_brand_id);
  IF v_actor_role IS NULL THEN RETURN jsonb_build_object('ok',false,'code','BRAND_NOT_FOUND'); END IF;
  IF v_actor_role NOT IN ('owner','manager') THEN RETURN jsonb_build_object('ok',false,'code','FORBIDDEN'); END IF;
  SELECT * INTO v_member FROM public.social_brand_members WHERE brand_id=p_brand_id AND user_id=p_member_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','MEMBER_NOT_FOUND'); END IF;
  IF v_actor_role='manager' AND (v_member.role='manager' OR p_role='manager') THEN RETURN jsonb_build_object('ok',false,'code','FORBIDDEN'); END IF;
  IF p_action='role' AND (p_role IS NULL OR p_role NOT IN ('manager','editor','reviewer','analyst','viewer')) THEN RETURN jsonb_build_object('ok',false,'code','INVALID_ROLE'); END IF;
  IF p_action IS NULL OR p_action NOT IN ('role','remove') THEN RETURN jsonb_build_object('ok',false,'code','INVALID_ACTION'); END IF;

  IF p_action='remove' OR p_role NOT IN ('manager','editor') THEN
    -- Same order as erase_account: the person, then their feeds.
    PERFORM 1 FROM public.users WHERE id=p_member_user_id FOR KEY SHARE;
    v_stopped:=private.social_stop_member_feeds(p_brand_id,p_member_user_id);
  END IF;

  IF p_action='role' THEN
    UPDATE public.social_brand_members SET role=p_role,updated_at=now() WHERE brand_id=p_brand_id AND user_id=p_member_user_id;
    INSERT INTO public.social_team_events(brand_id,actor_user_id,member_user_id,action,detail) VALUES(p_brand_id,v_actor,p_member_user_id,'role_changed',jsonb_build_object('from',v_member.role,'to',p_role)||v_stopped);
  ELSE
    DELETE FROM public.social_brand_members WHERE brand_id=p_brand_id AND user_id=p_member_user_id;
    INSERT INTO public.social_team_events(brand_id,actor_user_id,member_user_id,action,detail) VALUES(p_brand_id,v_actor,p_member_user_id,'removed',jsonb_build_object('role',v_member.role)||v_stopped);
  END IF;
  RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.change_social_team_member(text,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.change_social_team_member(text,uuid,uuid,text,text) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
