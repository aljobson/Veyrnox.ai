-- 0745 (ADR-0111 amendment 5): a person who has cancelled their plan can delete their account at once.
-- Until now any live plan refused deletion, so a cancelled yearly plan could hold an account for months.
-- Ending the plan with the account matters: grant_due_yearly_cycles (0383) adds a month of credits to every
-- active yearly plan and would keep crediting the tombstone. No ledger row and no balance is written here.

-- The 0649 body with one condition changed: active_subscription.
CREATE OR REPLACE FUNCTION private.account_deletion_blockers(p_user_id UUID,p_auth_id TEXT)
RETURNS TEXT[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_blockers TEXT[]; v_auth UUID; v_ref RECORD; v_music_present BOOLEAN; BEGIN
  v_blockers:=ARRAY[]::TEXT[];
  BEGIN v_auth:=p_auth_id::UUID; EXCEPTION WHEN invalid_text_representation THEN v_auth:=NULL; END;
  IF EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_user_id AND u.frozen_at IS NOT NULL) THEN v_blockers:=array_append(v_blockers,'account_frozen'); END IF;
  IF EXISTS(SELECT 1 FROM public.evidence_holds h JOIN public.jobs j ON j.id=h.job_id WHERE j.user_id=p_user_id AND h.released_at IS NULL)
     OR EXISTS(SELECT 1 FROM public.assets a JOIN public.jobs j ON j.id=a.job_id WHERE j.user_id=p_user_id AND a.held_at IS NOT NULL) THEN v_blockers:=array_append(v_blockers,'account_on_hold'); END IF;
  -- A cancelled plan bills nobody again, so the time left on it does not hold the person here. Past due still does:
  -- a payment is being retried.
  IF EXISTS(SELECT 1 FROM public.credit_subscriptions s WHERE s.user_id=p_user_id
              AND (s.status='past_due' OR (s.status='active' AND NOT s.cancel_at_period_end)))
     OR EXISTS(SELECT 1 FROM public.social_publish_subscriptions s WHERE s.user_id=p_user_id
              AND (s.status='past_due' OR (s.status='active' AND NOT s.cancel_at_period_end))) THEN v_blockers:=array_append(v_blockers,'active_subscription'); END IF;
  IF EXISTS(SELECT 1 FROM public.jobs j WHERE j.user_id=p_user_id AND j.state IN('DEBITED','SUBMITTED','FAILOVER','SUCCEEDED')) THEN v_blockers:=array_append(v_blockers,'generation_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.top_ups t WHERE t.user_id=p_user_id AND t.status='pending' AND t.created_at>now()-interval '2 hours') THEN v_blockers:=array_append(v_blockers,'top_up_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.cinema_content c WHERE c.creator_id=p_user_id)
     OR EXISTS(SELECT 1 FROM public.cinema_uploads c WHERE c.creator_id=p_user_id AND c.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'cinema_content_present'); END IF;
  IF v_auth IS NOT NULL AND EXISTS(SELECT 1 FROM public.projects p WHERE p.owner_id=v_auth AND p.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'projects_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.social_brands b JOIN public.social_brand_members m ON m.brand_id=b.id WHERE b.owner_user_id=p_user_id AND m.user_id<>p_user_id) THEN v_blockers:=array_append(v_blockers,'publish_team_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.voice_profiles v WHERE v.user_id=p_user_id AND v.status<>'revoked') THEN v_blockers:=array_append(v_blockers,'voice_profile_present'); END IF;
  -- An open report on their song, album or comment stops deletion. It is its own code: other
  -- features (privacy export, check-in) refuse on account_on_hold and must not refuse on this.
  IF (
       EXISTS(SELECT 1 FROM public.music_song_reports r JOIN public.music_publications p ON p.id=r.publication_id
               WHERE p.user_id=p_user_id AND r.status='open')
    OR EXISTS(SELECT 1 FROM public.music_album_reports r JOIN public.music_albums a ON a.id=r.album_id
               WHERE a.user_id=p_user_id AND r.status='open')
    OR EXISTS(SELECT 1 FROM public.music_comment_reports r JOIN public.music_comments m ON m.id=r.comment_id
               WHERE m.author_id=p_user_id AND r.status='open')) THEN
    v_blockers:=array_append(v_blockers,'open_report');
  END IF;
  -- Fail closed: a Music table that private.music_erase_account does not know about refuses the account.
  -- A new one is added to this list only together with what the eraser does with it.
  FOR v_ref IN SELECT c.conrelid,a.attname FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class r ON r.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace
      JOIN LATERAL unnest(c.conkey) k(attnum) ON true JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
      WHERE c.contype='f' AND c.confrelid='public.users'::regclass AND n.nspname='public' AND r.relname LIKE 'music!_%' ESCAPE '!'
      AND r.relname NOT LIKE 'music!_video!_%' ESCAPE '!'
      AND r.relname NOT IN(
        'music_actors','music_album_items','music_album_mutations','music_album_reports','music_albums',
        'music_collaboration_profiles','music_comment_mutations','music_comment_reports','music_comments',
        'music_creator_follows','music_creator_profiles','music_daily_allowance_claims',
        'music_daily_allowance_reservations','music_download_claims','music_download_periods',
        'music_export_attempts','music_export_quotes','music_generation_candidates',
        'music_generation_quotes','music_generation_requests','music_hooks','music_inspiration_requests',
        'music_listen_history','music_lyric_drafts','music_mixdown_reservations','music_play_listens',
        'music_playlist_mutations','music_playlists','music_prompt_specs','music_publication_attestations',
        'music_publications','music_reference_links','music_remix_sources','music_replace_take_commits',
        'music_reuse_draft_receipts','music_rights_attestations','music_share_links',
        'music_social_mutations','music_song_covers','music_song_feedback','music_song_reactions',
        'music_song_reports','music_song_versions','music_songs','music_source_assets','music_stem_quotes',
        'music_stem_requests','music_supplier_tracks','music_target_stem_assets','music_target_stem_quotes',
        'music_target_stem_requests','music_track_add_quotes','music_track_add_requests','music_user_blocks',
        'music_version_operation_receipts','music_version_sources','music_voice_events',
        'music_voice_profiles','music_voice_receipts','music_workspace_invitations',
        'music_workspace_members','music_workspace_moves','music_workspaces')
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I=$1)',v_ref.conrelid::REGCLASS,v_ref.attname) INTO v_music_present USING p_user_id;
    IF v_music_present THEN v_blockers:=array_append(v_blockers,'music_content_present'); EXIT; END IF;
  END LOOP;
  RETURN v_blockers;
END $$;
REVOKE ALL ON FUNCTION private.account_deletion_blockers(UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.end_erased_user_plans()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        UPDATE public.credit_subscriptions
           SET status = 'ended', ended_at = now(), end_reason = 'subscription_ended', updated_at = now()
         WHERE user_id = NEW.id AND status IN ('active', 'past_due');
        UPDATE public.social_publish_subscriptions
           SET status = 'ended', ended_at = now(), end_reason = 'subscription_ended', updated_at = now()
         WHERE user_id = NEW.id AND status IN ('active', 'past_due');
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.end_erased_user_plans() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS users_end_erased_plans ON public.users;
CREATE TRIGGER users_end_erased_plans
    AFTER UPDATE OF deleted_at ON public.users
    FOR EACH ROW EXECUTE FUNCTION private.end_erased_user_plans();

-- The 0734 body with the erased-account check added.
CREATE OR REPLACE FUNCTION public.apply_store_generation_event(
    p_rc_customer_id TEXT,
    p_channel TEXT,
    p_store_product_id TEXT,
    p_original_transaction_id TEXT,
    p_event_id TEXT,
    p_action TEXT,
    p_type TEXT,
    p_period_end TIMESTAMPTZ,
    p_occurred_at TIMESTAMPTZ,
    p_purchased_at TIMESTAMPTZ DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_event_key TEXT;
    v_sub public.credit_subscriptions%ROWTYPE;
    v_plan public.credit_subscription_plans%ROWTYPE;
    v_event public.credit_subscription_events%ROWTYPE;
    v_new TEXT;
    v_flagged BOOLEAN := false;
    v_grant JSONB;
    v_reverse JSONB;
    v_grant_key TEXT;
    v_grant_end TIMESTAMPTZ;
    v_yearly BOOLEAN := false;
    v_granted INTEGER := 0;
    v_starter JSONB;
    v_starter_n INTEGER := 0;
BEGIN
    IF p_channel IS NULL OR p_channel NOT IN ('ios', 'android')
       OR p_event_id IS NULL OR p_event_id !~ '^[A-Za-z0-9._-]{8,128}$'
       OR p_action IS NULL OR p_action NOT IN ('activate', 'cancel_at_period_end', 'past_due', 'expire', 'refund')
       OR p_type IS NULL OR p_type !~ '^[a-z_.]{1,64}$'
       OR p_original_transaction_id IS NULL OR char_length(p_original_transaction_id) NOT BETWEEN 1 AND 200
       OR p_store_product_id IS NULL OR p_store_product_id !~ '^ai\.veyrnox\.generation\.[A-Za-z0-9._:-]{1,170}$'
       OR p_occurred_at IS NULL OR p_occurred_at > now() + interval '5 minutes'
       OR (p_action = 'activate' AND p_period_end IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_EVENT');
    END IF;
    IF p_rc_customer_id IS NULL OR p_rc_customer_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;
    SELECT sc.user_id INTO v_user_id FROM public.store_customers sc WHERE sc.rc_customer_id = p_rc_customer_id::uuid;
    IF v_user_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND'); END IF;
    -- 0745: an erased account takes no plan. Turning renewal back on in the store, or a renewal, would otherwise
    -- revive the ended plan and credit the tombstone. The user row is locked before the plan and the balance, so
    -- an erasure running at the same moment is seen, never half seen. Refunds and expiry still go through.
    PERFORM 1 FROM public.users u WHERE u.id = v_user_id AND u.deleted_at IS NULL FOR KEY SHARE;
    IF NOT FOUND AND p_action = 'activate' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;

    v_event_key := 'rc_' || regexp_replace(p_event_id, '[^A-Za-z0-9_]', '_', 'g');
    PERFORM pg_advisory_xact_lock(hashtextextended('generation:' || p_channel || ':' || p_original_transaction_id, 0));
    SELECT * INTO v_event FROM public.credit_subscription_events e WHERE e.stripe_event_id = v_event_key;
    IF FOUND THEN
        SELECT s.* INTO v_sub FROM public.credit_subscriptions s WHERE s.id = v_event.subscription_id;
        RETURN jsonb_build_object('ok', true, 'idempotent', true, 'subscription_id', v_sub.id,
            'status', v_sub.status, 'flagged', v_sub.status = 'flagged', 'granted', 0);
    END IF;

    SELECT * INTO v_sub FROM public.credit_subscriptions s
     WHERE s.store_channel = p_channel AND s.store_original_transaction_id = p_original_transaction_id FOR UPDATE;
    IF v_sub.id IS NOT NULL AND v_sub.user_id <> v_user_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_OWNED_BY_OTHER');
    END IF;
    IF p_action = 'activate' THEN
        SELECT p.* INTO v_plan FROM public.credit_subscription_store_products sp
        JOIN public.credit_subscription_plans p ON p.id = sp.plan_id
        WHERE sp.channel = p_channel AND sp.store_product_id = p_store_product_id;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND'); END IF;
        -- Resolve the event's target, not just the stored plan: inactive targets cannot be bought.
        -- PRODUCT_CHANGE can describe a scheduled change. Only its effective purchase/renewal
        -- is evidence for the cutoff exception (ADR-0346). Only a still-live (active/past_due) subscription
        -- on its own retired plan continues without it: a lapsed one that resubscribes is a new purchase. occurred_at is ordering, not purchase time.
        IF NOT v_plan.active
           AND NOT (v_sub.id IS NOT NULL AND v_plan.id = v_sub.plan_id AND v_sub.status IN ('active', 'past_due'))
           AND NOT (v_plan.retired_at IS NOT NULL AND p_purchased_at IS NOT NULL
                    AND p_purchased_at < v_plan.retired_at
                    AND p_type IN ('initial_purchase', 'initial_purchase_trial', 'renewal')) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND');
        END IF;
        -- A retired same-product renewal/uncancel keeps its own historical price and credits.
        -- Active plans retain the original behavior; a real product change takes the new snapshot.
        IF NOT v_plan.active AND v_sub.id IS NOT NULL AND v_plan.id = v_sub.plan_id THEN
            v_plan.price_usd_cents := v_sub.price_usd_cents;
            v_plan.credits := v_sub.credits;
        END IF;
    END IF;
    IF v_sub.id IS NULL THEN
        IF p_action <> 'activate' THEN RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_FOUND'); END IF;
        INSERT INTO public.credit_subscriptions
            (user_id, plan_id, idempotency_key, price_usd_cents, credits, consent_version, status,
             store_channel, store_original_transaction_id)
        VALUES (v_user_id, v_plan.id, 'rcgen_' || md5(p_channel || ':' || p_original_transaction_id),
                v_plan.price_usd_cents, v_plan.credits, 'store-subscription-v1', 'pending', p_channel, p_original_transaction_id)
        RETURNING * INTO v_sub;
    END IF;

    PERFORM 1 FROM public.credit_balances b WHERE b.user_id = v_sub.user_id FOR UPDATE;
    IF (v_sub.last_event_at IS NOT NULL AND p_occurred_at < v_sub.last_event_at)
       OR v_sub.status = 'flagged'
       OR (v_sub.status IN ('ended', 'pending') AND p_action <> 'activate') THEN
        INSERT INTO public.credit_subscription_events (subscription_id, stripe_event_id, type, status, period_end, occurred_at)
        VALUES (v_sub.id, v_event_key, p_type, v_sub.status, p_period_end, p_occurred_at);
        RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', true,
            'subscription_id', v_sub.id, 'status', v_sub.status, 'flagged', v_sub.status = 'flagged', 'granted', 0);
    END IF;

    v_new := CASE p_action WHEN 'activate' THEN 'active' WHEN 'past_due' THEN 'past_due'
        WHEN 'expire' THEN 'ended' WHEN 'refund' THEN 'ended' ELSE v_sub.status END;
    IF v_new IN ('active', 'past_due') AND v_sub.status NOT IN ('active', 'past_due') AND EXISTS (
        SELECT 1 FROM public.credit_subscriptions other WHERE other.user_id = v_sub.user_id
          AND other.id <> v_sub.id AND other.status IN ('active', 'past_due')) THEN
        v_new := 'flagged'; v_flagged := true;
    END IF;

    UPDATE public.credit_subscriptions SET
        status = v_new,
        plan_id = CASE WHEN p_action = 'activate' THEN v_plan.id ELSE plan_id END,
        price_usd_cents = CASE WHEN p_action = 'activate' THEN v_plan.price_usd_cents ELSE price_usd_cents END,
        credits = CASE WHEN p_action = 'activate' THEN v_plan.credits ELSE credits END,
        current_period_end = CASE WHEN p_action = 'activate' THEN p_period_end ELSE COALESCE(p_period_end, current_period_end) END,
        cancel_at_period_end = CASE WHEN p_action = 'activate' THEN false WHEN p_action = 'cancel_at_period_end' THEN true ELSE cancel_at_period_end END,
        started_at = CASE WHEN v_new IN ('active','past_due') THEN COALESCE(started_at, p_occurred_at) ELSE started_at END,
        ended_at = CASE WHEN v_new = 'ended' THEN COALESCE(ended_at, p_occurred_at) WHEN v_new IN ('active','past_due') THEN NULL ELSE ended_at END,
        end_reason = CASE WHEN v_new = 'ended' THEN 'subscription_ended' WHEN v_new = 'flagged' THEN 'superseded'
                          WHEN v_new IN ('active','past_due') THEN NULL ELSE end_reason END,
        last_event_at = p_occurred_at, updated_at = now()
    WHERE id = v_sub.id RETURNING * INTO v_sub;

    IF p_action = 'activate' AND p_type = 'initial_purchase_trial' AND v_new = 'active' THEN
        -- 0422 amendment: a store free trial entitles the account but mints no plan credits (nothing was paid);
        -- it carries the one-time trial credits (0734), when the owner has set an amount. The paid RENEWAL that ends the trial grants the plan.
        v_starter := public.grant_store_trial_credits(v_sub.user_id);
        v_starter_n := COALESCE((v_starter->>'granted')::INTEGER, 0);
    ELSIF p_action = 'activate' AND p_type IN ('initial_purchase', 'renewal') AND v_new = 'active' THEN
        SELECT p.billing_interval = 'year' INTO v_yearly FROM public.credit_subscription_plans p WHERE p.id = v_sub.plan_id;
        v_grant_key := 'rcg_' || md5(p_event_id || ':' || p_original_transaction_id);
        v_grant_end := CASE WHEN v_yearly THEN LEAST(p_period_end, p_occurred_at + interval '1 month') ELSE p_period_end END;
        v_grant := public.subscription_grant(v_sub.user_id, v_sub.credits, v_grant_end, v_grant_key);
        IF (v_grant->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'store generation grant refused: %', v_grant->>'code'; END IF;
        v_granted := CASE WHEN (v_grant->>'idempotent')::boolean THEN 0 ELSE v_sub.credits END;
        IF v_yearly THEN
            UPDATE public.credit_subscriptions SET cycles_granted = 1, cycle_anchor = p_occurred_at,
                cycle_key_base = 'ysub_' || replace(id::text, '-', '') || '_' || substr(md5(v_grant_key), 1, 12), updated_at = now()
            WHERE id = v_sub.id;
        END IF;
    ELSIF p_action = 'refund' THEN
        SELECT e.detail INTO v_grant_key FROM public.credit_subscription_events e
         WHERE e.subscription_id = v_sub.id AND e.status = 'granted' AND e.detail IS NOT NULL
         ORDER BY e.occurred_at DESC LIMIT 1;
        IF v_grant_key IS NOT NULL THEN
            v_reverse := public.reverse_subscription_grant(v_sub.user_id, v_grant_key);
            IF (v_reverse->>'ok')::boolean IS NOT TRUE AND v_reverse->>'code' <> 'GRANT_NOT_FOUND' THEN
                RAISE EXCEPTION 'store generation reversal refused: %', v_reverse->>'code';
            END IF;
        END IF;
    END IF;

    INSERT INTO public.credit_subscription_events (subscription_id, stripe_event_id, type, status, detail, period_end, occurred_at)
    VALUES (v_sub.id, v_event_key, p_type, CASE WHEN v_granted > 0 THEN 'granted' ELSE v_new END,
            CASE WHEN v_granted > 0 THEN v_grant_key ELSE NULL END, p_period_end, p_occurred_at);
    RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', false, 'flagged', v_flagged,
        'subscription_id', v_sub.id, 'user_id', v_sub.user_id, 'status', v_new, 'granted', v_granted,
        'starter_granted', v_starter_n);
END $$;

REVOKE ALL ON FUNCTION public.apply_store_generation_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_store_generation_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

-- The 0424 body with the same check added.
CREATE OR REPLACE FUNCTION public.apply_store_publish_event(
    p_rc_customer_id TEXT,
    p_channel TEXT,
    p_store_product_id TEXT,
    p_original_transaction_id TEXT,
    p_event_id TEXT,
    p_action TEXT,
    p_type TEXT,
    p_period_end TIMESTAMPTZ,
    p_occurred_at TIMESTAMPTZ
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_event_key TEXT;
    v_sub public.social_publish_subscriptions%ROWTYPE;
    v_plan public.social_publish_plans%ROWTYPE;
    v_event public.social_publish_subscription_events%ROWTYPE;
    v_new TEXT;
    v_flagged BOOLEAN := false;
BEGIN
    IF p_channel IS NULL OR p_channel NOT IN ('ios', 'android')
       OR p_event_id IS NULL OR p_event_id !~ '^[A-Za-z0-9._-]{8,128}$'
       OR p_action IS NULL OR p_action NOT IN ('activate', 'cancel_at_period_end', 'past_due', 'expire', 'refund')
       OR p_type IS NULL OR p_type !~ '^[a-z_.]{1,64}$'
       OR p_original_transaction_id IS NULL OR char_length(p_original_transaction_id) NOT BETWEEN 1 AND 200
       OR p_store_product_id IS NULL OR p_store_product_id !~ '^[A-Za-z0-9._:-]{1,200}$'
       OR p_occurred_at IS NULL
       OR (p_action = 'activate' AND p_period_end IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_EVENT');
    END IF;

    IF p_rc_customer_id IS NULL OR p_rc_customer_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;
    SELECT sc.user_id INTO v_user_id FROM public.store_customers sc WHERE sc.rc_customer_id = p_rc_customer_id::uuid;
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;
    -- 0745: an erased account takes no plan. Turning renewal back on in the store, or a renewal, would otherwise
    -- revive the ended plan and credit the tombstone. The user row is locked before the plan and the balance, so
    -- an erasure running at the same moment is seen, never half seen. Refunds and expiry still go through.
    PERFORM 1 FROM public.users u WHERE u.id = v_user_id AND u.deleted_at IS NULL FOR KEY SHARE;
    IF NOT FOUND AND p_action = 'activate' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
    END IF;

    v_event_key := 'rc_' || regexp_replace(p_event_id, '[^A-Za-z0-9_]', '_', 'g');
    PERFORM pg_advisory_xact_lock(hashtextextended(p_channel || ':' || p_original_transaction_id, 0));

    SELECT * INTO v_event FROM public.social_publish_subscription_events e WHERE e.stripe_event_id = v_event_key;
    IF FOUND THEN
        SELECT s.status INTO v_new FROM public.social_publish_subscriptions s WHERE s.id = v_event.subscription_id;
        RETURN jsonb_build_object('ok', true, 'idempotent', true, 'subscription_id', v_event.subscription_id,
                                  'status', v_new, 'flagged', v_new = 'flagged');
    END IF;

    SELECT * INTO v_sub FROM public.social_publish_subscriptions s
    WHERE s.store_channel = p_channel AND s.store_original_transaction_id = p_original_transaction_id FOR UPDATE;
    IF v_sub.id IS NOT NULL AND v_sub.user_id <> v_user_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_OWNED_BY_OTHER');
    END IF;

    IF p_action = 'activate' THEN
        SELECT p.* INTO v_plan FROM public.social_publish_store_products sp
        JOIN public.social_publish_plans p ON p.id = sp.plan_id
        WHERE sp.channel = p_channel AND sp.store_product_id = p_store_product_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND');
        END IF;
    END IF;

    IF v_sub.id IS NULL THEN
        IF p_action <> 'activate' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_FOUND');
        END IF;
        INSERT INTO public.social_publish_subscriptions
            (user_id, plan_id, idempotency_key, price_usd_cents, consent_version, status,
             store_channel, store_original_transaction_id)
        VALUES (v_user_id, v_plan.id, public.store_order_id(p_channel, p_original_transaction_id), v_plan.price_usd_cents,
                'store-subscription-v1', 'pending', p_channel, p_original_transaction_id)
        RETURNING * INTO v_sub;
    END IF;

    -- An older event than the last one applied, a flagged row, or an event that cannot move an
    -- ended or pending row is recorded and changes nothing. Only a newer activation reopens an ended row
    -- (the store keeps one original transaction id across a re-subscription).
    IF (v_sub.last_event_at IS NOT NULL AND p_occurred_at < v_sub.last_event_at)
       OR v_sub.status = 'flagged'
       OR (v_sub.status IN ('ended', 'pending') AND p_action <> 'activate') THEN
        INSERT INTO public.social_publish_subscription_events (subscription_id, stripe_event_id, type, status, period_end, occurred_at)
        VALUES (v_sub.id, v_event_key, p_type, v_sub.status, p_period_end, p_occurred_at);
        RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', true,
                                  'subscription_id', v_sub.id, 'user_id', v_sub.user_id, 'status', v_sub.status,
                                  'flagged', v_sub.status = 'flagged');
    END IF;

    PERFORM public.end_lapsed_social_publish_comps(v_sub.user_id);
    v_new := CASE p_action
        WHEN 'activate' THEN 'active'
        WHEN 'past_due' THEN 'past_due'
        WHEN 'expire' THEN 'ended'
        WHEN 'refund' THEN 'ended'
        ELSE v_sub.status
    END;
    IF v_new IN ('active', 'past_due') AND v_sub.status NOT IN ('active', 'past_due') AND EXISTS (
        SELECT 1 FROM public.social_publish_subscriptions other
        WHERE other.user_id = v_sub.user_id AND other.id <> v_sub.id AND other.status IN ('active', 'past_due')) THEN
        v_new := 'flagged';
        v_flagged := true;
    END IF;

    UPDATE public.social_publish_subscriptions SET
        status = v_new,
        plan_id = CASE WHEN p_action = 'activate' THEN v_plan.id ELSE plan_id END,
        price_usd_cents = CASE WHEN p_action = 'activate' THEN v_plan.price_usd_cents ELSE price_usd_cents END,
        current_period_end = CASE WHEN p_action = 'activate' THEN p_period_end ELSE COALESCE(p_period_end, current_period_end) END,
        cancel_at_period_end = CASE WHEN p_action = 'activate' THEN false
                                    WHEN p_action = 'cancel_at_period_end' THEN true
                                    ELSE cancel_at_period_end END,
        started_at = CASE WHEN v_new IN ('active', 'past_due') THEN COALESCE(started_at, p_occurred_at) ELSE started_at END,
        ended_at = CASE WHEN v_new = 'ended' THEN COALESCE(ended_at, p_occurred_at)
                        WHEN v_new IN ('active', 'past_due') THEN NULL
                        ELSE ended_at END,
        end_reason = CASE WHEN v_new = 'ended' THEN CASE WHEN p_action = 'refund' THEN 'refunded' ELSE 'subscription_ended' END
                          WHEN v_new = 'flagged' THEN 'superseded'
                          WHEN v_new IN ('active', 'past_due') THEN NULL
                          ELSE end_reason END,
        last_event_at = p_occurred_at,
        updated_at = now()
    WHERE id = v_sub.id;

    INSERT INTO public.social_publish_subscription_events (subscription_id, stripe_event_id, type, status, period_end, occurred_at)
    VALUES (v_sub.id, v_event_key, p_type, v_new, p_period_end, p_occurred_at);

    RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', false, 'flagged', v_flagged,
                              'subscription_id', v_sub.id, 'user_id', v_sub.user_id, 'status', v_new);
END $$;

REVOKE ALL ON FUNCTION public.apply_store_publish_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_store_publish_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

NOTIFY pgrst, 'reload schema';
