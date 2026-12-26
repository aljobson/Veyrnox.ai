-- 0753: Publish inbox and contacts. Page past the first 50 conversations and 100 contacts, keep what a contact
-- re-import does not mention, take tags in any language, and store the brand's own comment as its reply.
-- The list functions of 0309 and 0319 stay, so the previous release keeps working. The replaced functions keep their
-- arguments and answers.
BEGIN;

CREATE INDEX IF NOT EXISTS social_inbox_messages_provider_id_idx
  ON public.social_inbox_messages(provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS social_inbox_messages_unconfirmed_idx
  ON public.social_inbox_messages(thread_id) WHERE direction='outbound' AND provider_message_id IS NULL;

-- A comment the connected account wrote itself. It belongs to the conversation it answers: never a new conversation,
-- contact or unread message. A reply sent from our inbox is already stored: matched by its provider id, or, when the
-- webhook is faster than the answer to our own request, by its text while it still has no provider id.
CREATE OR REPLACE FUNCTION public.ingest_social_inbox_own_comment(p_event JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_account UUID;v_thread UUID;v_message UUID;v_provider_id TEXT:=p_event->>'provider_message_id';
  v_body TEXT:=NULLIF(btrim(coalesce(p_event->>'body','')),'');v_sent TIMESTAMPTZ:=(p_event->>'sent_at')::TIMESTAMPTZ;
BEGIN
  IF char_length(coalesce(v_provider_id,'')) NOT BETWEEN 1 AND 256 OR char_length(coalesce(v_body,''))>8000
    OR v_sent IS NULL OR v_sent>now()+interval '10 minutes'
  THEN RETURN jsonb_build_object('ok',false,'code','INVALID_EVENT'); END IF;
  SELECT a.id INTO v_account FROM public.social_accounts a WHERE a.network=p_event->>'network'
    AND a.external_account_id=p_event->>'external_account_id' AND a.status='active' ORDER BY a.connected_at DESC LIMIT 1;
  IF v_account IS NULL THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_NOT_FOUND'); END IF;

  FOR attempt IN 1..2 LOOP
    SELECT m.id,m.thread_id INTO v_message,v_thread FROM public.social_inbox_messages m
      JOIN public.social_inbox_threads t ON t.id=m.thread_id
      WHERE m.provider_message_id=v_provider_id AND t.account_id=v_account AND t.kind='comment' LIMIT 1;
    IF v_message IS NOT NULL THEN
      RETURN jsonb_build_object('ok',true,'thread_id',v_thread,'message_id',v_message,'idempotent',true); END IF;
    EXIT WHEN attempt=2 OR v_body IS NULL;
    UPDATE public.social_inbox_messages SET provider_message_id=v_provider_id,delivery_status='sent',failure_code=NULL
      WHERE id=(SELECT m.id FROM public.social_inbox_messages m JOIN public.social_inbox_threads t ON t.id=m.thread_id
        WHERE t.account_id=v_account AND t.kind='comment' AND m.direction='outbound' AND m.provider_message_id IS NULL
          AND m.delivery_status IN ('sending','failed') AND m.body=v_body AND m.created_at>now()-interval '1 day'
          -- Two conversations can hold the same words. Another one is only right for a reply still on its way
          -- when the parent is not a conversation we hold.
          AND (t.provider_thread_id=p_event->>'provider_thread_id' OR (m.delivery_status='sending' AND NOT EXISTS(
            SELECT 1 FROM public.social_inbox_threads p WHERE p.account_id=v_account AND p.kind='comment'
              AND p.provider_thread_id=p_event->>'provider_thread_id')))
        ORDER BY (t.provider_thread_id=p_event->>'provider_thread_id') DESC,m.created_at LIMIT 1 FOR UPDATE OF m);
  END LOOP;

  UPDATE public.social_inbox_threads SET latest_message_at=greatest(latest_message_at,v_sent),updated_at=now()
    WHERE account_id=v_account AND kind='comment' AND provider_thread_id=p_event->>'provider_thread_id' RETURNING id INTO v_thread;
  IF v_thread IS NULL THEN RETURN jsonb_build_object('ok',false,'code','NO_CONVERSATION'); END IF;
  INSERT INTO public.social_inbox_messages(thread_id,provider_message_id,direction,body,delivery_status,sent_at)
    VALUES(v_thread,v_provider_id,'outbound',v_body,'sent',v_sent)
    ON CONFLICT(thread_id,provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING RETURNING id INTO v_message;
  RETURN jsonb_build_object('ok',true,'thread_id',v_thread,'message_id',v_message,'idempotent',v_message IS NULL);
END $$;

-- 0676 with one branch: an event the Worker marked as the account's own comment.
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
    -- The account's own comment belongs to the conversation it answers.
    IF e->>'own_comment' = 'true' AND e->>'parent_id' <> '' THEN
      e := e || jsonb_build_object('provider_thread_id', e->>'parent_id');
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
      IF e->>'own_comment' = 'true' THEN
        v_result := public.ingest_social_inbox_own_comment(e);
      ELSE
        v_result := public.ingest_social_inbox_event(
          e->>'network', e->>'external_account_id', e->>'provider_thread_id', e->>'kind',
          e->>'provider_message_id', e->>'direction', e->>'body', e->'media',
          e->>'participant_external_id', e->>'participant_name', e->>'participant_avatar_url',
          e->>'subject', e->>'provider_url', (e->>'can_reply')::BOOLEAN, (e->>'sent_at')::TIMESTAMPTZ);
      END IF;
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

CREATE OR REPLACE FUNCTION public.list_social_inbox_page(
  p_auth_id TEXT,p_brand_id UUID,p_account_id UUID DEFAULT NULL,p_state TEXT DEFAULT 'unresolved',
  p_kind TEXT DEFAULT NULL,p_search TEXT DEFAULT NULL,p_assignee TEXT DEFAULT NULL,
  p_priority TEXT DEFAULT NULL,p_tag TEXT DEFAULT NULL,
  p_before TIMESTAMPTZ DEFAULT NULL,p_before_id UUID DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_context JSONB;v_threads JSONB;v_more BOOLEAN;
  v_like TEXT:='%'||replace(replace(replace(p_search,'!','!!'),'%','!%'),'_','!_')||'%';
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,
    ARRAY['owner','manager','editor','reviewer','analyst','viewer'],true);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;
  IF p_account_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.social_accounts a WHERE a.id=p_account_id AND a.brand_id=p_brand_id) THEN
    RETURN jsonb_build_object('ok',false,'code','ACCOUNT_NOT_FOUND'); END IF;
  IF p_state NOT IN ('all','unread','unresolved','resolved')
    OR p_kind IS NOT NULL AND p_kind NOT IN ('message','comment','review')
    OR p_search IS NOT NULL AND char_length(p_search)>100
    OR p_assignee IS NOT NULL AND p_assignee<>'unassigned' AND p_assignee !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR p_priority IS NOT NULL AND p_priority NOT IN ('normal','high','urgent')
    OR p_tag IS NOT NULL AND char_length(p_tag) NOT BETWEEN 1 AND 32
    OR (p_before IS NULL)<>(p_before_id IS NULL)
  THEN RETURN jsonb_build_object('ok',false,'code','INVALID_FILTER'); END IF;

  SELECT coalesce(jsonb_agg(q.thread ORDER BY q.active_at DESC,q.thread_id DESC),'[]'::jsonb) INTO v_threads FROM (
      SELECT jsonb_build_object('id',t.id,'account_id',t.account_id,'network',a.network,'account_name',a.display_name,
        'kind',t.kind,'participant_name',t.participant_name,'participant_avatar_url',t.participant_avatar_url,
        'subject',t.subject,'provider_url',t.provider_url,'status',t.status,'unread_count',t.unread_count,
        'can_reply',t.can_reply,'latest_message_at',t.latest_message_at,'assigned_user_id',t.assigned_user_id,
        'assigned_email',assignee.email,'priority',t.priority,'tags',to_jsonb(t.tags),'preview',(
          SELECT left(coalesce(m.body,''),240) FROM public.social_inbox_messages m WHERE m.thread_id=t.id ORDER BY m.sent_at DESC,m.id DESC LIMIT 1)) thread,
        t.latest_message_at active_at,t.id thread_id
      FROM public.social_inbox_threads t JOIN public.social_accounts a ON a.id=t.account_id
      LEFT JOIN public.users assignee ON assignee.id=t.assigned_user_id
      WHERE t.brand_id=p_brand_id AND (p_account_id IS NULL OR t.account_id=p_account_id)
        AND (p_kind IS NULL OR t.kind=p_kind)
        AND (p_state='all' OR p_state='unread' AND t.unread_count>0 OR p_state='unresolved' AND t.status='open' OR p_state='resolved' AND t.status='resolved')
        AND (p_search IS NULL OR t.participant_name ILIKE v_like ESCAPE '!' OR t.subject ILIKE v_like ESCAPE '!'
          OR EXISTS(SELECT 1 FROM public.social_inbox_messages sm WHERE sm.thread_id=t.id AND sm.body ILIKE v_like ESCAPE '!'))
        AND (p_assignee IS NULL OR p_assignee='unassigned' AND t.assigned_user_id IS NULL OR p_assignee<>'unassigned' AND t.assigned_user_id::TEXT=p_assignee)
        AND (p_priority IS NULL OR t.priority=p_priority)
        AND (p_tag IS NULL OR lower(p_tag)=ANY(t.tags))
        AND (p_before IS NULL OR (t.latest_message_at,t.id)<(p_before,p_before_id))
      ORDER BY t.latest_message_at DESC,t.id DESC LIMIT 51
    ) q;
  v_more:=jsonb_array_length(v_threads)>50;
  IF v_more THEN v_threads:=v_threads-50; END IF;

  RETURN jsonb_build_object('ok',true,
    'counts',jsonb_build_object(
      'all',(SELECT count(*) FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id AND (p_account_id IS NULL OR t.account_id=p_account_id)),
      'unread',(SELECT count(*) FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id AND t.unread_count>0 AND (p_account_id IS NULL OR t.account_id=p_account_id)),
      'unresolved',(SELECT count(*) FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id AND t.status='open' AND (p_account_id IS NULL OR t.account_id=p_account_id)),
      'resolved',(SELECT count(*) FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id AND t.status='resolved' AND (p_account_id IS NULL OR t.account_id=p_account_id))),
    'members',coalesce((SELECT jsonb_agg(member ORDER BY CASE member->>'role' WHEN 'owner' THEN 0 ELSE 1 END,member->>'email') FROM (
      SELECT jsonb_build_object('user_id',u.id,'email',u.email,'role','owner') member
        FROM public.social_brands b JOIN public.users u ON u.id=b.owner_user_id WHERE b.id=p_brand_id
      UNION ALL
      SELECT jsonb_build_object('user_id',u.id,'email',u.email,'role',m.role) member
        FROM public.social_brand_members m JOIN public.users u ON u.id=m.user_id WHERE m.brand_id=p_brand_id
    ) q),'[]'::jsonb),
    'tags',coalesce((SELECT jsonb_agg(tag ORDER BY tag) FROM (
      SELECT DISTINCT unnest(t.tags) tag FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id
    ) q WHERE tag IS NOT NULL),'[]'::jsonb),
    'threads',v_threads,'has_more',v_more);
END $$;

CREATE OR REPLACE FUNCTION public.list_social_inbox_contacts_page(
  p_auth_id TEXT,p_brand_id UUID,p_account_id UUID DEFAULT NULL,p_network TEXT DEFAULT NULL,
  p_subscription_status TEXT DEFAULT NULL,p_search TEXT DEFAULT NULL,p_tag TEXT DEFAULT NULL,
  p_before TIMESTAMPTZ DEFAULT NULL,p_before_account_id UUID DEFAULT NULL,p_before_external_id TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_context JSONB;v_contacts JSONB;v_total BIGINT;v_more BOOLEAN;
  v_like TEXT:='%'||replace(replace(replace(p_search,'!','!!'),'%','!%'),'_','!_')||'%';
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,
    ARRAY['owner','manager','editor','reviewer','analyst','viewer'],true);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;
  IF p_account_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.social_accounts a WHERE a.id=p_account_id AND a.brand_id=p_brand_id)
    THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_NOT_FOUND'); END IF;
  IF p_network IS NOT NULL AND p_network NOT IN ('instagram','facebook','twitter','linkedin','tiktok','youtube','threads','bluesky','twitch','gmb')
    OR p_subscription_status IS NOT NULL AND p_subscription_status NOT IN ('unknown','subscribed','unsubscribed')
    OR p_search IS NOT NULL AND char_length(p_search)>100
    OR p_tag IS NOT NULL AND char_length(p_tag) NOT BETWEEN 1 AND 32
    OR num_nulls(p_before,p_before_account_id,p_before_external_id) NOT IN (0,3)
  THEN RETURN jsonb_build_object('ok',false,'code','INVALID_FILTER'); END IF;

  WITH matched AS (
    SELECT keys.account_id,keys.participant_external_id external_id,account.network,account.display_name account_name,
      coalesce(recent.participant_name,profile.display_name) name,recent.participant_avatar_url avatar_url,
      coalesce(profile.source,'conversation') source,coalesce(stats.first_seen_at,profile.created_at) first_seen_at,
      coalesce(stats.last_active_at,profile.updated_at) active_at,stats.thread_count,stats.unread_count,
      coalesce(profile.tags,'{}'::TEXT[]) tags,coalesce(profile.subscription_status,'unknown') subscription_status,profile.notes
    FROM (
      SELECT t.account_id,t.participant_external_id FROM public.social_inbox_threads t
        WHERE t.brand_id=p_brand_id AND t.participant_external_id IS NOT NULL
      UNION
      SELECT p.account_id,p.participant_external_id FROM public.social_inbox_contact_profiles p WHERE p.brand_id=p_brand_id
    ) keys
    JOIN public.social_accounts account ON account.id=keys.account_id AND account.brand_id=p_brand_id
    LEFT JOIN public.social_inbox_contact_profiles profile ON profile.account_id=keys.account_id
      AND profile.participant_external_id=keys.participant_external_id
    LEFT JOIN LATERAL (
      SELECT t.participant_name,t.participant_avatar_url FROM public.social_inbox_threads t
      WHERE t.brand_id=p_brand_id AND t.account_id=keys.account_id AND t.participant_external_id=keys.participant_external_id
      ORDER BY t.latest_message_at DESC,t.id DESC LIMIT 1
    ) recent ON true
    LEFT JOIN LATERAL (
      SELECT min(t.created_at) first_seen_at,max(t.latest_message_at) last_active_at,count(*) thread_count,
        coalesce(sum(t.unread_count),0) unread_count
      FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id AND t.account_id=keys.account_id
        AND t.participant_external_id=keys.participant_external_id
    ) stats ON true
    WHERE (p_account_id IS NULL OR keys.account_id=p_account_id) AND (p_network IS NULL OR account.network=p_network)
      AND (p_subscription_status IS NULL OR coalesce(profile.subscription_status,'unknown')=p_subscription_status)
      AND (p_search IS NULL OR coalesce(recent.participant_name,profile.display_name,'') ILIKE v_like ESCAPE '!'
        OR keys.participant_external_id ILIKE v_like ESCAPE '!')
      AND (p_tag IS NULL OR lower(p_tag)=ANY(coalesce(profile.tags,'{}'::TEXT[])))
  ), page AS (
    SELECT * FROM matched m WHERE p_before IS NULL OR m.active_at<p_before
      OR m.active_at=p_before AND (m.account_id,m.external_id COLLATE "C")>(p_before_account_id,p_before_external_id)
    ORDER BY m.active_at DESC,m.account_id,m.external_id COLLATE "C" LIMIT 101
  )
  SELECT (SELECT count(*) FROM matched),coalesce(jsonb_agg(jsonb_build_object('account_id',p.account_id,'network',p.network,
      'account_name',p.account_name,'external_id',p.external_id,'name',p.name,'avatar_url',p.avatar_url,'source',p.source,
      'first_seen_at',p.first_seen_at,'last_active_at',p.active_at,'thread_count',p.thread_count,'message_count',(
        SELECT count(*) FROM public.social_inbox_messages m JOIN public.social_inbox_threads t ON t.id=m.thread_id
        WHERE t.brand_id=p_brand_id AND t.account_id=p.account_id AND t.participant_external_id=p.external_id),
      'unread_count',p.unread_count,'tags',to_jsonb(p.tags),'subscription_status',p.subscription_status,'notes',p.notes)
    ORDER BY p.active_at DESC,p.account_id,p.external_id COLLATE "C"),'[]'::jsonb) INTO v_total,v_contacts FROM page p;
  v_more:=jsonb_array_length(v_contacts)>100;
  IF v_more THEN v_contacts:=v_contacts-100; END IF;
  RETURN jsonb_build_object('ok',true,'contacts',v_contacts,'total',v_total,'has_more',v_more);
END $$;

CREATE OR REPLACE FUNCTION public.import_social_inbox_contacts(
  p_auth_id TEXT,p_brand_id UUID,p_account_id UUID,p_source TEXT,p_contacts JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_context JSONB;v_actor UUID;v_count INTEGER;
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,ARRAY['owner','manager','editor'],true);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_source NOT IN ('manual','csv') OR coalesce(jsonb_typeof(p_contacts),'')<>'array'
    THEN RETURN jsonb_build_object('ok',false,'code','INVALID_CONTACTS'); END IF;
  v_count:=jsonb_array_length(p_contacts);
  IF v_count NOT BETWEEN 1 AND 250 THEN RETURN jsonb_build_object('ok',false,'code','INVALID_CONTACTS'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.social_accounts a WHERE a.id=p_account_id AND a.brand_id=p_brand_id AND a.status='active')
    THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_NOT_FOUND'); END IF;
  IF (SELECT count(*)<>count(DISTINCT btrim(item->>'external_id')) FROM jsonb_array_elements(p_contacts) item)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_contacts) item WHERE jsonb_typeof(item)<>'object'
      OR char_length(btrim(coalesce(item->>'external_id',''))) NOT BETWEEN 1 AND 256
      OR char_length(btrim(coalesce(item->>'name',''))) NOT BETWEEN 1 AND 120
      OR coalesce(item->>'subscription_status','unknown') NOT IN ('unknown','subscribed','unsubscribed')
      OR char_length(btrim(coalesce(item->>'notes','')))>2000
      OR coalesce(jsonb_typeof(item->'tags'),'array')<>'array'
      OR jsonb_array_length(coalesce(item->'tags','[]'::JSONB))>10
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(item->'tags','[]'::JSONB)) tag
        WHERE jsonb_typeof(tag)<>'string' OR char_length(btrim(tag#>>'{}')) NOT BETWEEN 1 AND 32
          OR tag#>>'{}' ~ '[,<>[:cntrl:]]'))
    THEN RETURN jsonb_build_object('ok',false,'code','INVALID_CONTACTS'); END IF;

  -- A key the file did not carry keeps what is stored; an empty one clears it. 'unknown' never replaces a
  -- known consent: it is what an empty cell and an untouched form send.
  PERFORM 1 FROM public.social_inbox_contact_profiles p WHERE p.account_id=p_account_id
    AND p.participant_external_id IN (SELECT btrim(item->>'external_id') FROM jsonb_array_elements(p_contacts) item)
    ORDER BY p.id FOR UPDATE;
  INSERT INTO public.social_inbox_contact_profiles AS stored(
    brand_id,account_id,participant_external_id,display_name,tags,subscription_status,notes,source,updated_by_user_id)
  SELECT p_brand_id,p_account_id,btrim(item->>'external_id'),btrim(item->>'name'),
    CASE WHEN item ? 'tags' THEN ARRAY(SELECT DISTINCT lower(btrim(tag#>>'{}')) FROM jsonb_array_elements(item->'tags') tag ORDER BY 1)
      ELSE coalesce(prior.tags,'{}'::TEXT[]) END,
    coalesce(item->>'subscription_status',prior.subscription_status,'unknown'),
    CASE WHEN item ? 'notes' THEN NULLIF(btrim(coalesce(item->>'notes','')),'') ELSE prior.notes END,p_source,v_actor
  FROM jsonb_array_elements(p_contacts) item
  LEFT JOIN public.social_inbox_contact_profiles prior ON prior.account_id=p_account_id
    AND prior.participant_external_id=btrim(item->>'external_id')
  ON CONFLICT(account_id,participant_external_id) DO UPDATE SET display_name=excluded.display_name,tags=excluded.tags,
    subscription_status=CASE WHEN excluded.subscription_status='unknown'
      THEN stored.subscription_status ELSE excluded.subscription_status END,
    notes=excluded.notes,source=excluded.source,
    updated_by_user_id=excluded.updated_by_user_id,updated_at=clock_timestamp();
  INSERT INTO public.social_inbox_actions(brand_id,actor_id,action,detail)
    VALUES(p_brand_id,v_actor,'contact_import',jsonb_build_object('account_id',p_account_id,'source',p_source,'count',v_count));
  RETURN jsonb_build_object('ok',true,'imported',v_count);
END $$;

CREATE OR REPLACE FUNCTION public.update_social_inbox_contact(
  p_auth_id TEXT,p_brand_id UUID,p_account_id UUID,p_external_id TEXT,p_tags JSONB,
  p_subscription_status TEXT,p_notes TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_context JSONB;v_actor UUID;v_tags TEXT[];
BEGIN
  v_context:=public.social_brand_role_context(p_auth_id,p_brand_id,ARRAY['owner','manager','editor','reviewer'],true);
  IF NOT coalesce((v_context->>'ok')::BOOLEAN,false) THEN RETURN v_context; END IF;
  v_actor:=(v_context->>'actor_id')::UUID;
  IF p_external_id IS NULL OR char_length(p_external_id) NOT BETWEEN 1 AND 256
    OR coalesce(p_subscription_status,'') NOT IN ('unknown','subscribed','unsubscribed')
    OR coalesce(jsonb_typeof(p_tags),'')<>'array' OR char_length(coalesce(p_notes,''))>2000
    THEN RETURN jsonb_build_object('ok',false,'code','INVALID_CONTACT'); END IF;
  IF jsonb_array_length(p_tags)>10 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_tags) x
    WHERE jsonb_typeof(x)<>'string' OR char_length(btrim(x#>>'{}')) NOT BETWEEN 1 AND 32
      OR x#>>'{}' ~ '[,<>[:cntrl:]]')
    THEN RETURN jsonb_build_object('ok',false,'code','INVALID_CONTACT'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.social_accounts a WHERE a.id=p_account_id AND a.brand_id=p_brand_id)
    THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_NOT_FOUND'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.social_inbox_contact_profiles p WHERE p.brand_id=p_brand_id AND p.account_id=p_account_id
      AND p.participant_external_id=p_external_id)
    AND NOT EXISTS(SELECT 1 FROM public.social_inbox_threads t WHERE t.brand_id=p_brand_id AND t.account_id=p_account_id
      AND t.participant_external_id=p_external_id)
    THEN RETURN jsonb_build_object('ok',false,'code','CONTACT_NOT_FOUND'); END IF;
  SELECT coalesce(array_agg(tag ORDER BY tag),'{}'::TEXT[]) INTO v_tags FROM (
    SELECT DISTINCT lower(btrim(x#>>'{}')) tag FROM jsonb_array_elements(p_tags) x
  ) q;
  INSERT INTO public.social_inbox_contact_profiles(brand_id,account_id,participant_external_id,tags,subscription_status,notes,updated_by_user_id)
    VALUES(p_brand_id,p_account_id,p_external_id,v_tags,p_subscription_status,NULLIF(btrim(coalesce(p_notes,'')),''),v_actor)
  ON CONFLICT(account_id,participant_external_id) DO UPDATE SET tags=excluded.tags,subscription_status=excluded.subscription_status,
    notes=excluded.notes,updated_by_user_id=excluded.updated_by_user_id,updated_at=clock_timestamp();
  INSERT INTO public.social_inbox_actions(brand_id,actor_id,action,detail)
    VALUES(p_brand_id,v_actor,'contact_update',jsonb_build_object('account_id',p_account_id,'subscription_status',p_subscription_status));
  RETURN jsonb_build_object('ok',true,'tags',to_jsonb(v_tags),'subscription_status',p_subscription_status);
END $$;

DO $$ DECLARE fn TEXT;BEGIN FOREACH fn IN ARRAY ARRAY[
  'public.ingest_social_inbox_own_comment(jsonb)',
  'public.ingest_social_inbox_events(jsonb,integer)',
  'public.list_social_inbox_page(text,uuid,uuid,text,text,text,text,text,text,timestamptz,uuid)',
  'public.list_social_inbox_contacts_page(text,uuid,uuid,text,text,text,text,timestamptz,uuid,text)',
  'public.import_social_inbox_contacts(text,uuid,uuid,text,jsonb)',
  'public.update_social_inbox_contact(text,uuid,uuid,text,jsonb,text,text)'
] LOOP EXECUTE 'REVOKE ALL ON FUNCTION '||fn||' FROM PUBLIC,anon,authenticated';EXECUTE 'GRANT EXECUTE ON FUNCTION '||fn||' TO service_role';END LOOP;END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
