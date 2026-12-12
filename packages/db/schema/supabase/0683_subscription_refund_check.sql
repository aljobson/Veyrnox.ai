-- 0683: bind a cooling-off credit reversal to the invoice checked by the caller.
-- The two-argument legacy RPC remains untouched until the server deployment.
BEGIN;

CREATE OR REPLACE FUNCTION public.read_credit_subscription_cooling_off(
    p_auth_id TEXT,
    p_subscription_id UUID
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_sub       public.credit_subscriptions%ROWTYPE;
    v_balance   INTEGER;
    v_cycle     INTEGER;
    v_expires   TIMESTAMPTZ;
    v_granted   INTEGER;
    v_key       TEXT;
    v_period    TIMESTAMPTZ;
    v_period_max TIMESTAMPTZ;
    v_event_rows INTEGER;
    v_period_rows INTEGER;
    v_bad_events BOOLEAN;
    v_first     TIMESTAMPTZ;
    v_first_key TEXT;
    v_ties      INTEGER;
    v_grants    INTEGER;
    v_yearly    BOOLEAN;
    v_event     public.credit_subscription_events%ROWTYPE;
BEGIN
    SELECT s.* INTO v_sub
    FROM public.credit_subscriptions s
    JOIN public.users u ON u.id = s.user_id
    WHERE s.id = p_subscription_id AND u.auth_id = p_auth_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_FOUND');
    END IF;

    IF v_sub.status = 'ended' AND v_sub.end_reason = 'cancelled_cooling_off' THEN
        SELECT e.* INTO v_event
        FROM public.credit_subscription_events e
        WHERE e.subscription_id = v_sub.id AND e.type = 'subscription.cooling_off'
          AND e.status = 'ended' AND e.detail IS NOT NULL
          AND e.stripe_event_id = 'cs_cooling_off_' || e.detail
        ORDER BY e.occurred_at DESC, e.created_at DESC LIMIT 1;
        IF FOUND THEN
            RETURN jsonb_build_object('ok', true, 'state', 'already_taken',
                'subscription_id', v_sub.id, 'stripe_subscription_id', v_sub.stripe_subscription_id,
                'stripe_customer_id', v_sub.stripe_customer_id, 'invoice_id', v_event.detail);
        END IF;
        -- Compatibility for rows ended by 0187 before this migration.
        SELECT e.* INTO v_event
        FROM public.credit_subscription_events e
        WHERE e.subscription_id = v_sub.id AND e.status = 'granted'
        ORDER BY e.occurred_at DESC, e.created_at DESC LIMIT 1;
        RETURN jsonb_build_object('ok', true, 'state', 'already_taken',
            'subscription_id', v_sub.id, 'stripe_subscription_id', v_sub.stripe_subscription_id,
            'stripe_customer_id', v_sub.stripe_customer_id,
            'invoice_id', CASE WHEN FOUND THEN v_event.detail ELSE NULL END);
    END IF;

    IF v_sub.status NOT IN ('active', 'past_due') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_LIVE');
    END IF;
    IF v_sub.started_at IS NULL OR now() >= v_sub.started_at + interval '14 days' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'COOLING_OFF_OVER');
    END IF;

    SELECT b.subscription_balance, b.subscription_cycle, b.subscription_expires_at
      INTO v_balance, v_cycle, v_expires
    FROM public.credit_balances b WHERE b.user_id = v_sub.user_id;
    SELECT p.billing_interval = 'year' INTO v_yearly
    FROM public.credit_subscription_plans p WHERE p.id = v_sub.plan_id;

    -- The balance names the currently-held cycle; its positive ledger grant is
    -- the only candidate. Opaque store and yearly-slice keys are not invoices.
    SELECT count(*)::INTEGER INTO v_grants
    FROM public.ledger_entries l
    WHERE l.user_id = v_sub.user_id AND l.subscription_cycle = v_cycle
      AND l.subscription_delta > 0 AND l.reason LIKE 'grant:subscription:%';
    IF v_grants <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;
    SELECT l.subscription_delta, substring(l.reason FROM length('grant:subscription:') + 1)
      INTO v_granted, v_key
    FROM public.ledger_entries l
    WHERE l.user_id = v_sub.user_id AND l.subscription_cycle = v_cycle
      AND l.subscription_delta > 0 AND l.reason LIKE 'grant:subscription:%';
    IF v_key IS NULL OR v_key !~ '^in_[A-Za-z0-9_]{1,97}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    SELECT min(e.period_end), max(e.period_end), count(*)::INTEGER, count(e.period_end)::INTEGER
      INTO v_period, v_period_max, v_event_rows, v_period_rows
    FROM public.credit_subscription_events e
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.detail = v_key;
    IF v_event_rows = 0 OR v_event_rows <> v_period_rows OR v_period IS NULL
       OR v_period IS DISTINCT FROM v_period_max THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.credit_subscription_events e
        WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
          AND e.status = 'granted' AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$'
          AND EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.user_id = v_sub.user_id
              AND l.reason = 'grant:subscription:' || e.detail AND l.subscription_delta > 0)
        GROUP BY e.detail
        HAVING count(*) <> count(e.period_end) OR min(e.period_end) IS DISTINCT FROM max(e.period_end)
    ) INTO v_bad_events;
    IF v_bad_events THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    SELECT min(e.period_end) INTO v_first
    FROM public.credit_subscription_events e
    JOIN public.ledger_entries l ON l.user_id = v_sub.user_id
      AND l.reason = 'grant:subscription:' || e.detail
      AND l.subscription_delta > 0
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.period_end IS NOT NULL
      AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$';
    SELECT count(DISTINCT e.detail)::INTEGER INTO v_ties
    FROM public.credit_subscription_events e
    JOIN public.ledger_entries l ON l.user_id = v_sub.user_id
      AND l.reason = 'grant:subscription:' || e.detail
      AND l.subscription_delta > 0
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.period_end = v_first
      AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$';
    SELECT e.detail INTO v_first_key
    FROM public.credit_subscription_events e
    JOIN public.ledger_entries l ON l.user_id = v_sub.user_id
      AND l.reason = 'grant:subscription:' || e.detail
      AND l.subscription_delta > 0
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.period_end = v_first
      AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$'
    ORDER BY e.detail LIMIT 1;
    IF v_first IS NULL OR v_ties <> 1 OR v_first_key IS DISTINCT FROM v_key
       OR v_period IS DISTINCT FROM v_first THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    IF v_yearly THEN
        IF v_sub.cycles_granted <> 1
           OR v_sub.current_period_end IS DISTINCT FROM v_period
           OR v_expires IS NULL OR v_expires > v_period THEN
            RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
        END IF;
    ELSIF v_expires IS DISTINCT FROM v_period THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    IF v_expires IS NULL OR v_expires <= now() OR v_balance IS DISTINCT FROM v_granted THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CREDITS_SPENT');
    END IF;
    RETURN jsonb_build_object('ok', true, 'state', 'eligible',
        'subscription_id', v_sub.id, 'stripe_subscription_id', v_sub.stripe_subscription_id,
        'stripe_customer_id', v_sub.stripe_customer_id, 'invoice_id', v_key);
END;
$$;

CREATE OR REPLACE FUNCTION public.take_credit_subscription_cooling_off(
    p_auth_id TEXT,
    p_subscription_id UUID,
    p_expected_invoice_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_sub       public.credit_subscriptions%ROWTYPE;
    v_balance   INTEGER;
    v_cycle     INTEGER;
    v_expires   TIMESTAMPTZ;
    v_granted   INTEGER;
    v_key       TEXT;
    v_period    TIMESTAMPTZ;
    v_period_max TIMESTAMPTZ;
    v_event_rows INTEGER;
    v_period_rows INTEGER;
    v_bad_events BOOLEAN;
    v_first     TIMESTAMPTZ;
    v_first_key TEXT;
    v_ties      INTEGER;
    v_grants    INTEGER;
    v_yearly    BOOLEAN;
    v_event     public.credit_subscription_events%ROWTYPE;
    v_reverse   JSONB;
    v_taken     INTEGER;
    v_event_key TEXT;
BEGIN
    SELECT s.* INTO v_sub
    FROM public.credit_subscriptions s
    JOIN public.users u ON u.id = s.user_id
    WHERE s.id = p_subscription_id AND u.auth_id = p_auth_id
    FOR UPDATE OF s;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_FOUND');
    END IF;

    IF p_expected_invoice_id IS NULL OR p_expected_invoice_id !~ '^in_[A-Za-z0-9_]{1,97}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;
    v_event_key := 'cs_cooling_off_' || p_expected_invoice_id;

    IF v_sub.status = 'ended' AND v_sub.end_reason = 'cancelled_cooling_off' THEN
        SELECT e.* INTO v_event FROM public.credit_subscription_events e
        WHERE e.subscription_id = v_sub.id AND e.type = 'subscription.cooling_off'
          AND e.status = 'ended' AND e.detail = p_expected_invoice_id
          AND e.stripe_event_id = v_event_key
        ORDER BY e.occurred_at DESC, e.created_at DESC LIMIT 1;
        IF FOUND THEN
            IF v_event.detail IS DISTINCT FROM p_expected_invoice_id THEN
                RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
            END IF;
            RETURN jsonb_build_object('ok', true, 'idempotent', true, 'status', 'ended',
                'subscription_id', v_sub.id, 'stripe_subscription_id', v_sub.stripe_subscription_id,
                'invoice_id', v_event.detail, 'taken', 0);
        END IF;
        -- An older server may have completed the database step before 0683.
        SELECT e.* INTO v_event FROM public.credit_subscription_events e
        WHERE e.subscription_id = v_sub.id AND e.status = 'granted'
        ORDER BY e.occurred_at DESC, e.created_at DESC LIMIT 1;
        IF FOUND AND v_event.detail = p_expected_invoice_id THEN
            RETURN jsonb_build_object('ok', true, 'idempotent', true, 'status', 'ended',
                'subscription_id', v_sub.id, 'stripe_subscription_id', v_sub.stripe_subscription_id,
                'invoice_id', v_event.detail, 'taken', 0);
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'INVOICE_CHANGED');
    END IF;

    IF v_sub.status NOT IN ('active', 'past_due') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBSCRIPTION_NOT_LIVE');
    END IF;
    IF v_sub.started_at IS NULL OR now() >= v_sub.started_at + interval '14 days' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'COOLING_OFF_OVER');
    END IF;

    -- Acquire the event-key mutex; the matching row is checked after fresh proof.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_event_key, 0));

    SELECT b.subscription_balance, b.subscription_cycle, b.subscription_expires_at
      INTO v_balance, v_cycle, v_expires
    FROM public.credit_balances b WHERE b.user_id = v_sub.user_id FOR UPDATE;
    SELECT p.billing_interval = 'year' INTO v_yearly
    FROM public.credit_subscription_plans p WHERE p.id = v_sub.plan_id;

    SELECT count(*)::INTEGER INTO v_grants
    FROM public.ledger_entries l
    WHERE l.user_id = v_sub.user_id AND l.subscription_cycle = v_cycle
      AND l.subscription_delta > 0 AND l.reason LIKE 'grant:subscription:%';
    IF v_grants <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;
    SELECT l.subscription_delta, substring(l.reason FROM length('grant:subscription:') + 1)
      INTO v_granted, v_key
    FROM public.ledger_entries l
    WHERE l.user_id = v_sub.user_id AND l.subscription_cycle = v_cycle
      AND l.subscription_delta > 0 AND l.reason LIKE 'grant:subscription:%';
    IF v_key IS NULL OR v_key !~ '^in_[A-Za-z0-9_]{1,97}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    SELECT min(e.period_end), max(e.period_end), count(*)::INTEGER, count(e.period_end)::INTEGER
      INTO v_period, v_period_max, v_event_rows, v_period_rows
    FROM public.credit_subscription_events e
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.detail = v_key;
    IF v_event_rows = 0 OR v_event_rows <> v_period_rows OR v_period IS NULL
       OR v_period IS DISTINCT FROM v_period_max THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;
    IF v_key IS DISTINCT FROM p_expected_invoice_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVOICE_CHANGED');
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.credit_subscription_events e
        WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
          AND e.status = 'granted' AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$'
          AND EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.user_id = v_sub.user_id
              AND l.reason = 'grant:subscription:' || e.detail AND l.subscription_delta > 0)
        GROUP BY e.detail
        HAVING count(*) <> count(e.period_end) OR min(e.period_end) IS DISTINCT FROM max(e.period_end)
    ) INTO v_bad_events;
    IF v_bad_events THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;
    SELECT min(e.period_end) INTO v_first
    FROM public.credit_subscription_events e
    JOIN public.ledger_entries l ON l.user_id = v_sub.user_id
      AND l.reason = 'grant:subscription:' || e.detail AND l.subscription_delta > 0
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.period_end IS NOT NULL
      AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$';
    SELECT count(DISTINCT e.detail)::INTEGER INTO v_ties
    FROM public.credit_subscription_events e
    JOIN public.ledger_entries l ON l.user_id = v_sub.user_id
      AND l.reason = 'grant:subscription:' || e.detail AND l.subscription_delta > 0
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.period_end = v_first
      AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$';
    SELECT e.detail INTO v_first_key
    FROM public.credit_subscription_events e
    JOIN public.ledger_entries l ON l.user_id = v_sub.user_id
      AND l.reason = 'grant:subscription:' || e.detail AND l.subscription_delta > 0
    WHERE e.subscription_id = v_sub.id AND e.type = 'invoice.paid'
      AND e.status = 'granted' AND e.period_end = v_first
      AND e.detail ~ '^in_[A-Za-z0-9_]{1,97}$'
    ORDER BY e.detail LIMIT 1;
    IF v_first IS NULL OR v_ties <> 1 OR v_first_key IS DISTINCT FROM v_key
       OR v_period IS DISTINCT FROM v_first THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    IF v_yearly THEN
        IF v_sub.cycles_granted <> 1
           OR v_sub.current_period_end IS DISTINCT FROM v_period
           OR v_expires IS NULL OR v_expires > v_period THEN
            RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
        END IF;
    ELSIF v_expires IS DISTINCT FROM v_period THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    IF v_expires IS NULL OR v_expires <= now() OR v_balance IS DISTINCT FROM v_granted THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CREDITS_SPENT');
    END IF;

    SELECT e.* INTO v_event FROM public.credit_subscription_events e
    WHERE e.stripe_event_id = v_event_key;
    IF FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NEEDS_REVIEW');
    END IF;

    v_reverse := public.reverse_subscription_grant(v_sub.user_id, v_key);
    IF (v_reverse->>'ok')::BOOLEAN IS NOT TRUE THEN
        RETURN jsonb_build_object('ok', false, 'code', COALESCE(v_reverse->>'code', 'GRANT_NOT_FOUND'));
    END IF;
    v_taken := COALESCE((v_reverse->>'taken')::INTEGER, 0);
    IF v_taken <> v_granted THEN
        RAISE EXCEPTION 'cooling-off reversal did not take the locked full grant';
    END IF;

    UPDATE public.credit_subscriptions SET status = 'ended', ended_at = now(),
        end_reason = 'cancelled_cooling_off', cancel_at_period_end = true, updated_at = now()
    WHERE id = v_sub.id;

    -- The event table is append-only and stripe_event_id is globally unique.
    -- The advisory lock and preflight above make a duplicate key explicit.
    INSERT INTO public.credit_subscription_events
        (subscription_id, stripe_event_id, type, status, detail, period_end, occurred_at)
    VALUES (v_sub.id, v_event_key, 'subscription.cooling_off', 'ended', v_key, v_expires, now());

    RETURN jsonb_build_object('ok', true, 'idempotent', false, 'status', 'ended',
        'subscription_id', v_sub.id, 'stripe_subscription_id', v_sub.stripe_subscription_id,
        'invoice_id', v_key, 'taken', v_taken, 'balance_after', (v_reverse->>'balance_after')::INTEGER);
END;
$$;

REVOKE ALL ON FUNCTION public.read_credit_subscription_cooling_off(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_credit_subscription_cooling_off(TEXT, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.take_credit_subscription_cooling_off(TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_credit_subscription_cooling_off(TEXT, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
