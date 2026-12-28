-- 0776: weekly AI Generation plans on the App Store (ADR-0108 amendment 13).
--
-- 0371 withdrew the weekly plans of 0338. The owner brings weekly back for the app paywall (2026-12-28), at new
-- prices and in the credit unit of 0641:
--
--   plan             price     credits a week   store worst case (15% fee, credits * 1796 * 157 / 1050 <= price * 350)
--   lite-weekly      $3.99     250              67,137   <= 139,650
--   starter-weekly   $6.99     460              123,531  <= 244,650
--   plus-weekly      $19.99    1,430            384,019  <= 699,650
--
-- Each week costs more per credit than the monthly plan of the same tier, so monthly and yearly stay the better value.
-- A paid week grants its credits once and ends with the week (0393). One case needed new settlement code: until now no
-- plan was shorter than a month, so a paid upgrade never ended before the credits it replaced. A weekly one can, and
-- subscription_grant refuses that (PERIOD_NOT_NEWER), so the customer would have paid for nothing. The store function
-- below closes the replaced plan's running credits first. Its signature is unchanged; the rest of the body is 0774's.
--
-- App Store only. The website does not sell weekly, and its plan reader refuses a list of more than ten rows: eight
-- plans are active, so three more would close the plans page. list_credit_subscription_plans therefore leaves weekly
-- plans out. The previous Worker release keeps working. ultra-weekly stays withdrawn (ADR-0346).
--
-- Nothing is on sale until the three products exist and are approved in App Store Connect. No weekly plan was ever
-- bought, so no running snapshot changes. Idempotent: a replay sets the same absolute values.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    IF EXISTS (SELECT 1 FROM public.credit_subscriptions
                WHERE plan_id IN ('starter-weekly', 'plus-weekly') AND store_channel IS NULL
                  AND status IN ('pending', 'active', 'past_due')) THEN
        RAISE EXCEPTION 'A running website subscription uses a weekly plan; review it before repricing';
    END IF;

    INSERT INTO public.credit_subscription_plans (id, billing_interval, price_usd_cents, credits, active)
    VALUES ('lite-weekly', 'week', 399, 250, true)
    ON CONFLICT (id) DO NOTHING;

    UPDATE public.credit_subscription_plans p
       SET price_usd_cents = v.price, credits = v.credits, active = true, updated_at = now()
      FROM (VALUES
          ('lite-weekly', 399, 250),
          ('starter-weekly', 699, 460),
          ('plus-weekly', 1999, 1430)
      ) AS v(id, price, credits)
     WHERE p.id = v.id AND p.billing_interval = 'week';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 3 THEN RAISE EXCEPTION 'Expected three weekly plans, updated %', affected; END IF;

    -- The 50% store floor of 0539, in the credit unit of 0641 (157 old credits are 1,050 new ones).
    IF EXISTS (SELECT 1 FROM public.credit_subscription_plans WHERE billing_interval = 'week' AND active
                  AND credits::bigint * 1796 * 157 > price_usd_cents::bigint * 350 * 1050) THEN
        RAISE EXCEPTION 'A weekly plan cannot keep a 50 percent margin in the worst case';
    END IF;
    IF EXISTS (SELECT 1 FROM public.credit_subscription_plans w
                 JOIN public.credit_subscription_plans m ON m.id = replace(w.id, '-weekly', '-monthly')
                WHERE w.billing_interval = 'week' AND w.active
                  AND w.price_usd_cents::bigint * m.credits <= m.price_usd_cents::bigint * w.credits) THEN
        RAISE EXCEPTION 'A weekly plan must cost more per credit than its monthly plan';
    END IF;
END $$;

DO $$
DECLARE affected BIGINT;
BEGIN
    INSERT INTO public.credit_subscription_store_products (channel, store_product_id, plan_id)
    VALUES
        ('ios', 'ai.veyrnox.generation.lite.weekly', 'lite-weekly'),
        ('ios', 'ai.veyrnox.generation.starter.weekly', 'starter-weekly'),
        ('ios', 'ai.veyrnox.generation.plus.weekly', 'plus-weekly')
    ON CONFLICT (channel, store_product_id) DO UPDATE SET plan_id = EXCLUDED.plan_id;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 3 THEN RAISE EXCEPTION 'Expected three weekly store products, mapped %', affected; END IF;
END $$;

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
    v_owner_id UUID;
    v_moved BOOLEAN := false;
    v_refund BOOLEAN;
    v_event_key TEXT;
    v_sub public.credit_subscriptions%ROWTYPE;
    v_plan public.credit_subscription_plans%ROWTYPE;
    v_event public.credit_subscription_events%ROWTYPE;
    v_new TEXT;
    v_old_plan TEXT;
    v_flagged BOOLEAN := false;
    v_grant JSONB;
    v_reverse JSONB;
    v_grant_key TEXT;
    v_old_key TEXT;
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
    v_event_key := 'rc_' || regexp_replace(p_event_id, '[^A-Za-z0-9_]', '_', 'g');
    PERFORM pg_advisory_xact_lock(hashtextextended('generation:' || p_channel || ':' || p_original_transaction_id, 0));
    SELECT * INTO v_event FROM public.credit_subscription_events e WHERE e.stripe_event_id = v_event_key;
    IF FOUND THEN
        SELECT s.* INTO v_sub FROM public.credit_subscriptions s WHERE s.id = v_event.subscription_id;
        RETURN jsonb_build_object('ok', true, 'idempotent', true, 'subscription_id', v_sub.id,
            'status', v_sub.status, 'flagged', v_sub.status = 'flagged', 'granted', 0);
    END IF;

    -- 0745: the user rows are locked before the plan and the balance, so an erasure running at the same moment is
    -- seen, never half seen. The plan's owner changes only under the advisory lock above.
    SELECT s.user_id INTO v_owner_id FROM public.credit_subscriptions s
     WHERE s.store_channel = p_channel AND s.store_original_transaction_id = p_original_transaction_id;
    PERFORM 1 FROM public.users u WHERE u.id IN (v_user_id, v_owner_id) ORDER BY u.id FOR KEY SHARE;
    SELECT * INTO v_sub FROM public.credit_subscriptions s
     WHERE s.store_channel = p_channel AND s.store_original_transaction_id = p_original_transaction_id FOR UPDATE;

    -- 0772: RevenueCat names the account that last restored the purchase, not the one that holds the plan here.
    IF v_sub.id IS NOT NULL AND v_sub.user_id <> v_user_id THEN
        -- A trial is never carried to a second account (ADR-0313).
        IF p_type = 'initial_purchase_trial' THEN
            RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_OWNED_BY_OTHER');
        END IF;
        -- Only a new paid period moves the plan, so each payment is credited once, to the account in use when it was
        -- made. It stays where it is when the named account is erased, or already has another live plan. If the holder is
        -- erased too, nobody else can take it: it moves to the named account and is flagged below, for an operator refund.
        v_moved := p_action = 'activate' AND p_type IN ('initial_purchase', 'renewal')
            AND v_sub.status <> 'flagged'
            AND (v_sub.last_event_at IS NULL OR p_occurred_at >= v_sub.last_event_at)
            AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_user_id AND u.deleted_at IS NULL)
            AND (NOT EXISTS (SELECT 1 FROM public.credit_subscriptions other
                    WHERE other.user_id = v_user_id AND other.status IN ('active', 'past_due'))
                 OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_sub.user_id AND u.deleted_at IS NOT NULL));
        -- Everything else (refund, expiry, renewal turned off or on, billing issue) settles on the plan's own account.
        IF NOT v_moved THEN v_user_id := v_sub.user_id; END IF;
    END IF;
    -- 0745: an erased account takes no plan. Refunds and expiry still go through.
    IF p_action = 'activate' AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_user_id AND u.deleted_at IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CUSTOMER_NOT_FOUND');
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
    -- 0774: a change of product is a notice, sent when the change is made. It never creates, revives, replaces or extends
    -- a plan: the renewal or purchase that follows does. It is recorded, and a live plan it finds will renew again.
    IF p_type = 'product_change' THEN
        IF v_sub.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_FOUND'); END IF;
        UPDATE public.credit_subscriptions SET cancel_at_period_end = false, updated_at = now()
        WHERE id = v_sub.id AND status IN ('active', 'past_due') AND (last_event_at IS NULL OR p_occurred_at >= last_event_at);
        INSERT INTO public.credit_subscription_events (subscription_id, stripe_event_id, type, status, period_end, occurred_at)
        VALUES (v_sub.id, v_event_key, p_type, v_sub.status, p_period_end, p_occurred_at);
        RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', false, 'flagged', v_sub.status = 'flagged',
            'subscription_id', v_sub.id, 'user_id', v_sub.user_id, 'status', v_sub.status, 'granted', 0, 'starter_granted', 0, 'moved', false);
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

    IF v_moved THEN v_sub.user_id := v_user_id; END IF;
    -- A move touches two balances: always locked in the same order.
    PERFORM 1 FROM public.credit_balances b
     WHERE b.user_id IN (v_sub.user_id, CASE WHEN v_moved THEN v_owner_id END) ORDER BY b.user_id FOR UPDATE;
    -- 0773: a refund counts however late it arrives: the expiry it causes, or any later unpaid event, can get here first.
    -- It is out of date only when a newer payment has been credited since, which is not the payment it refunds.
    v_refund := p_action = 'refund' AND v_sub.status IN ('active', 'past_due', 'ended')
        AND NOT EXISTS (SELECT 1 FROM public.credit_subscription_events e
             WHERE e.subscription_id = v_sub.id AND e.status = 'granted' AND e.occurred_at > p_occurred_at);
    IF NOT v_refund AND ((v_sub.last_event_at IS NOT NULL AND p_occurred_at < v_sub.last_event_at)
       -- 0774: the notice leaves last_event_at alone, so an older "renewal off" is checked against it here.
       OR (p_action = 'cancel_at_period_end' AND EXISTS (SELECT 1 FROM public.credit_subscription_events e
             WHERE e.subscription_id = v_sub.id AND e.type = 'product_change' AND e.occurred_at > p_occurred_at))
       OR v_sub.status = 'flagged'
       OR (v_sub.status IN ('ended', 'pending') AND p_action <> 'activate')) THEN
        INSERT INTO public.credit_subscription_events (subscription_id, stripe_event_id, type, status, period_end, occurred_at)
        VALUES (v_sub.id, v_event_key, CASE WHEN p_action = 'refund' THEN 'refund' ELSE p_type END, v_sub.status, p_period_end, p_occurred_at);
        RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', true,
            'subscription_id', v_sub.id, 'status', v_sub.status, 'flagged', v_sub.status = 'flagged', 'granted', 0);
    END IF;

    v_new := CASE p_action WHEN 'activate' THEN 'active' WHEN 'past_due' THEN 'past_due'
        WHEN 'expire' THEN 'ended' WHEN 'refund' THEN 'ended' ELSE v_sub.status END;
    IF v_new IN ('active', 'past_due') AND (v_moved OR v_sub.status NOT IN ('active', 'past_due')) AND EXISTS (
        SELECT 1 FROM public.credit_subscriptions other WHERE other.user_id = v_sub.user_id
          AND other.id <> v_sub.id AND other.status IN ('active', 'past_due')) THEN
        -- The named account's own plan went live while this waited: fail, so the store's retry credits the holder.
        IF v_moved AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_owner_id AND u.deleted_at IS NULL) THEN
            RAISE EXCEPTION 'store subscription move raced another plan, retry';
        END IF;
        v_new := 'flagged'; v_flagged := true;
    END IF;

    v_old_plan := v_sub.plan_id;
    UPDATE public.credit_subscriptions SET
        user_id = v_sub.user_id,
        status = v_new,
        plan_id = CASE WHEN p_action = 'activate' THEN v_plan.id ELSE plan_id END,
        price_usd_cents = CASE WHEN p_action = 'activate' THEN v_plan.price_usd_cents ELSE price_usd_cents END,
        credits = CASE WHEN p_action = 'activate' THEN v_plan.credits ELSE credits END,
        current_period_end = CASE WHEN p_action = 'activate' THEN p_period_end ELSE COALESCE(p_period_end, current_period_end) END,
        cancel_at_period_end = CASE WHEN p_action = 'activate' THEN false WHEN p_action = 'cancel_at_period_end' THEN true ELSE cancel_at_period_end END,
        started_at = CASE WHEN v_new IN ('active','past_due') THEN COALESCE(started_at, p_occurred_at) ELSE started_at END,
        ended_at = CASE WHEN v_new = 'ended' THEN COALESCE(ended_at, p_occurred_at) WHEN v_new IN ('active','past_due','flagged') THEN NULL ELSE ended_at END,
        end_reason = CASE WHEN v_new = 'ended' THEN 'subscription_ended' WHEN v_new = 'flagged' THEN 'superseded'
                          WHEN v_new IN ('active','past_due') THEN NULL ELSE end_reason END,
        last_event_at = GREATEST(last_event_at, p_occurred_at), updated_at = now()
    WHERE id = v_sub.id RETURNING * INTO v_sub;

    IF p_action = 'activate' AND p_type = 'initial_purchase_trial' AND v_new = 'active' THEN
        -- 0422 amendment: a store free trial entitles the account but mints no plan credits (nothing was paid);
        -- it carries the one-time trial credits (0734), when the owner has set an amount. The paid RENEWAL that ends the trial grants the plan.
        v_starter := public.grant_store_trial_credits(v_sub.user_id);
        v_starter_n := COALESCE((v_starter->>'granted')::INTEGER, 0);
    ELSIF p_action = 'activate' AND p_type IN ('initial_purchase', 'renewal') AND v_new = 'active' THEN
        IF v_moved THEN
            -- What is left of this plan's last period goes from the account it leaves: the paid grant, or the month a
            -- yearly plan is in (0383). A later cycle of another plan has its own number and is not touched.
            FOR v_grant_key IN
                (SELECT e.detail FROM public.credit_subscription_events e
                  WHERE e.subscription_id = v_sub.id AND e.status = 'granted' AND e.detail IS NOT NULL
                  ORDER BY e.occurred_at DESC LIMIT 1)
                UNION ALL SELECT v_sub.cycle_key_base || '_c' || v_sub.cycles_granted
                  WHERE v_sub.cycle_key_base IS NOT NULL AND v_sub.cycles_granted > 1
            LOOP
                v_reverse := public.reverse_subscription_grant(v_owner_id, v_grant_key);
                IF (v_reverse->>'ok')::boolean IS NOT TRUE AND v_reverse->>'code' <> 'GRANT_NOT_FOUND' THEN
                    RAISE EXCEPTION 'store generation move refused: %', v_reverse->>'code';
                END IF;
            END LOOP;
        END IF;
        SELECT p.billing_interval = 'year' INTO v_yearly FROM public.credit_subscription_plans p WHERE p.id = v_sub.plan_id;
        v_grant_key := 'rcg_' || md5(p_event_id || ':' || p_original_transaction_id);
        v_grant_end := CASE WHEN v_yearly THEN LEAST(p_period_end, p_occurred_at + interval '1 month') ELSE p_period_end END;
        -- 0776: an upgrade is applied and paid for at once, and its week can end before the credits of the month it replaces.
        -- Those go first, as in any plan change: the grant below refuses a period that ends sooner than the running one.
        IF v_old_plan <> v_sub.plan_id AND EXISTS (SELECT 1 FROM public.credit_balances b
             WHERE b.user_id = v_sub.user_id AND b.subscription_expires_at >= v_grant_end) THEN
            FOR v_old_key IN
                (SELECT e.detail FROM public.credit_subscription_events e
                  WHERE e.subscription_id = v_sub.id AND e.status = 'granted' AND e.detail IS NOT NULL
                  ORDER BY e.occurred_at DESC LIMIT 1)
                UNION ALL SELECT v_sub.cycle_key_base || '_c' || v_sub.cycles_granted
                  WHERE v_sub.cycle_key_base IS NOT NULL AND v_sub.cycles_granted > 1
            LOOP
                v_reverse := public.reverse_subscription_grant(v_sub.user_id, v_old_key);
                IF (v_reverse->>'ok')::boolean IS NOT TRUE AND v_reverse->>'code' <> 'GRANT_NOT_FOUND' THEN
                    RAISE EXCEPTION 'store generation plan change refused: %', v_reverse->>'code';
                END IF;
            END LOOP;
        END IF;
        v_grant := public.subscription_grant(v_sub.user_id, v_sub.credits, v_grant_end, v_grant_key);
        IF (v_grant->>'ok')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'store generation grant refused: %', v_grant->>'code'; END IF;
        v_granted := CASE WHEN (v_grant->>'idempotent')::boolean THEN 0 ELSE v_sub.credits END;
        IF v_yearly THEN
            UPDATE public.credit_subscriptions SET cycles_granted = 1, cycle_anchor = p_occurred_at,
                cycle_key_base = 'ysub_' || replace(id::text, '-', '') || '_' || substr(md5(v_grant_key), 1, 12), updated_at = now()
            WHERE id = v_sub.id;
        ELSE
            -- 0773: this payment replaces a paid year, so the months that year still had are not granted beside it.
            UPDATE public.credit_subscriptions SET cycles_granted = 0, cycle_anchor = NULL, cycle_key_base = NULL, updated_at = now()
            WHERE id = v_sub.id AND cycle_anchor IS NOT NULL;
        END IF;
    ELSIF p_action = 'refund' THEN
        -- 0773: the paid grant, and the month a yearly plan is in (0383). Only the one that is the current cycle has credits left.
        FOR v_grant_key IN
            (SELECT e.detail FROM public.credit_subscription_events e
              WHERE e.subscription_id = v_sub.id AND e.status = 'granted' AND e.detail IS NOT NULL
              ORDER BY e.occurred_at DESC LIMIT 1)
            UNION ALL SELECT v_sub.cycle_key_base || '_c' || v_sub.cycles_granted
              WHERE v_sub.cycle_key_base IS NOT NULL AND v_sub.cycles_granted > 1
        LOOP
            v_reverse := public.reverse_subscription_grant(v_sub.user_id, v_grant_key);
            IF (v_reverse->>'ok')::boolean IS NOT TRUE AND v_reverse->>'code' <> 'GRANT_NOT_FOUND' THEN
                RAISE EXCEPTION 'store generation reversal refused: %', v_reverse->>'code';
            END IF;
        END LOOP;
        -- The refunded year is over, also if a later event makes the plan active again.
        UPDATE public.credit_subscriptions SET cycles_granted = 0, cycle_anchor = NULL, cycle_key_base = NULL, updated_at = now()
        WHERE id = v_sub.id AND cycle_anchor IS NOT NULL;
    END IF;

    INSERT INTO public.credit_subscription_events (subscription_id, stripe_event_id, type, status, detail, period_end, occurred_at)
    VALUES (v_sub.id, v_event_key, CASE WHEN p_action = 'refund' THEN 'refund' ELSE p_type END, CASE WHEN v_granted > 0 THEN 'granted' ELSE v_new END,
            CASE WHEN v_granted > 0 THEN v_grant_key ELSE NULL END, p_period_end, p_occurred_at);
    RETURN jsonb_build_object('ok', true, 'idempotent', false, 'stale', false, 'flagged', v_flagged,
        'subscription_id', v_sub.id, 'user_id', v_sub.user_id, 'status', v_new, 'granted', v_granted,
        'starter_granted', v_starter_n, 'moved', v_moved);
END $$;

REVOKE ALL ON FUNCTION public.apply_store_generation_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_store_generation_event(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;

-- Same as 0186, without the weekly plans.
CREATE OR REPLACE FUNCTION public.list_credit_subscription_plans()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id, 'billing_interval', p.billing_interval,
        'price_usd_cents', p.price_usd_cents, 'credits', p.credits)
        ORDER BY p.price_usd_cents), '[]'::jsonb)
    FROM public.credit_subscription_plans p WHERE p.active AND p.billing_interval <> 'week';
$$;
REVOKE ALL ON FUNCTION public.list_credit_subscription_plans() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_credit_subscription_plans() TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
