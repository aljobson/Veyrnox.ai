-- 0796: the daily check-in is back, for paying members (ADR-0257 amendment 2, owner 2027-01-01).
--
-- 0659 replaced daily_checkin with a stub that granted nothing, as part of ending free Credits. The claim and the status
-- read below are 0641's, unchanged but for one line each: a person without a paid plan is refused before anything is
-- read or written. New accounts, free trials and complimentary plans still get nothing, so 0659 keeps its promise.
--
-- Rewards are as 0641 left them: 1 ordinary Pack Credit a day, through ledger_grant only, keyed by the UTC date.
--
-- The release before this one answers 404 on the check-in route, so it never reads these. The release after it treats a
-- status without "eligible" as not eligible, so either order of deploy and migration is safe. Idempotent.
BEGIN;

-- Paying now: a live plan, inside its period, that money has been paid for. A free trial is live too, but has no granted
-- payment since it began (0186, 0793): a store reuses the row, so a payment from before the trial does not count.
-- A Publish plan grants no Credits, so its store events say it: a trial counts once a paid period has followed it.
-- A complimentary one carries comp_reason (0423).
CREATE OR REPLACE FUNCTION private.paying_member(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.credit_subscriptions s
        WHERE s.user_id = p_user_id AND s.status = 'active' AND s.current_period_end > now()
          AND EXISTS (
            SELECT 1 FROM public.credit_subscription_events e WHERE e.subscription_id = s.id AND e.status = 'granted'
               AND NOT EXISTS (SELECT 1 FROM public.credit_subscription_events t
                    WHERE t.subscription_id = s.id AND t.type = 'initial_purchase_trial' AND t.occurred_at > e.occurred_at))
    ) OR EXISTS (
        SELECT 1 FROM public.social_publish_subscriptions p
        WHERE p.user_id = p_user_id AND p.status = 'active' AND p.current_period_end > now() AND p.comp_reason IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM public.social_publish_subscription_events t WHERE t.subscription_id = p.id
               AND t.type = 'initial_purchase_trial'
               AND NOT EXISTS (SELECT 1 FROM public.social_publish_subscription_events e
                    WHERE e.subscription_id = p.id AND e.type IN ('initial_purchase', 'renewal') AND e.occurred_at > t.occurred_at))
    );
$$;
REVOKE ALL ON FUNCTION private.paying_member(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- A Publish trial used to be recorded as 'initial_purchase', and as that it opened on the account that took it even where
-- the store's row belonged to another (0772). It keeps that under its own name. Patched in place, as in 0748 and 0751, so
-- nothing else in the 0774 body changes.
DO $patch$
DECLARE
    v_def TEXT := pg_get_functiondef('public.apply_store_publish_event(text,text,text,text,text,text,text,timestamptz,timestamptz)'::regprocedure);
    c_old CONSTANT TEXT := 'v_moved := p_action = ''activate'' AND p_type IN (''initial_purchase'', ''renewal'')';
    c_new CONSTANT TEXT := 'v_moved := p_action = ''activate'' AND p_type IN (''initial_purchase'', ''initial_purchase_trial'', ''renewal'')';
BEGIN
    IF position(c_new IN v_def) > 0 THEN RETURN; END IF;
    IF length(v_def) - length(replace(v_def, c_old, '')) <> length(c_old) THEN
        RAISE EXCEPTION '0796: expected one plan move rule in apply_store_publish_event';
    END IF;
    EXECUTE replace(v_def, c_old, c_new);
END $patch$;

CREATE OR REPLACE FUNCTION public.daily_checkin(p_auth_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    u public.users%ROWTYPE;
    s public.checkin_streaks%ROWTYPE;
    today date := (now() AT TIME ZONE 'utc')::date;
    n integer; reward integer; balance integer; result jsonb;
BEGIN
    -- auth_id is text (erasure replaces it with a tombstone), NOT the internal UUID.
    -- Lock users first like erase_account. The exception block releases this lock
    -- on BUSY, allowing the balance-first dispute writer to acquire users next.
    SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id::text FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE'); END IF;
    SELECT b.balance INTO balance FROM public.credit_balances b WHERE b.user_id = u.id FOR UPDATE NOWAIT;
    IF NOT FOUND OR u.deleted_at IS NOT NULL OR u.frozen_at IS NOT NULL
       OR private.account_deletion_blockers(u.id, p_auth_id::text) && ARRAY['account_on_hold']::text[] THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;
    -- Like 0071, permit migration replay without Supabase Auth in bare Postgres.
    -- Where Auth exists, both a missing Auth row and an unconfirmed email refuse rewards.
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_tables WHERE schemaname = 'auth' AND tablename = 'users') THEN
        IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_auth_id AND email_confirmed_at IS NOT NULL) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
    END IF;
    IF NOT private.paying_member(u.id) THEN RETURN jsonb_build_object('ok', false, 'code', 'MEMBERSHIP_REQUIRED'); END IF;
    SELECT * INTO s FROM public.checkin_streaks WHERE user_id = u.id;
    IF s.last_checkin_date = today THEN
        RETURN jsonb_build_object('ok', true, 'already_claimed', true, 'streak', s.streak,
            'day', least(s.streak, 6), 'credits', 0, 'balance_after', balance);
    END IF;
    n := CASE WHEN s.last_checkin_date = today - 1 THEN s.streak + 1 ELSE 1 END;
    reward := 1;
    result := public.ledger_grant(u.id, reward, 'grant:checkin', to_char(today, 'YYYY-MM-DD'));
    IF result->>'ok' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'checkin grant failed'; -- atomic rollback; route never exposes this message
    END IF;
    IF (result->>'idempotent')::boolean THEN
        -- Repair a missing/stale cache row from the immutable daily grant history.
        WITH RECURSIVE days(d) AS (
            SELECT today
            UNION ALL
            SELECT d - 1 FROM days WHERE EXISTS (
                SELECT 1 FROM public.ledger_entries e WHERE e.user_id = u.id
                AND e.reason = 'grant:checkin#' || to_char(d - 1, 'YYYY-MM-DD')
            )
        ) SELECT count(*)::integer INTO n FROM days;
    END IF;
    INSERT INTO public.checkin_streaks(user_id, streak, last_checkin_date, updated_at)
    VALUES (u.id, n, today, now()) ON CONFLICT (user_id) DO UPDATE
        SET streak = EXCLUDED.streak, last_checkin_date = EXCLUDED.last_checkin_date, updated_at = EXCLUDED.updated_at;
    RETURN jsonb_build_object('ok', true, 'already_claimed', (result->>'idempotent')::boolean,
        'streak', n, 'day', least(n, 6), 'credits', CASE WHEN (result->>'idempotent')::boolean THEN 0 ELSE reward END,
        'balance_after', (result->>'balance_after')::integer);
EXCEPTION WHEN lock_not_available THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CHECKIN_BUSY');
END $$;
REVOKE ALL ON FUNCTION public.daily_checkin(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.daily_checkin(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.read_checkin_status(p_auth_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    u public.users%ROWTYPE; s public.checkin_streaks%ROWTYPE;
    today date := (now() AT TIME ZONE 'utc')::date;
    n integer; day integer; claimed boolean;
BEGIN
    SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id::text;
    IF NOT FOUND OR u.deleted_at IS NOT NULL OR u.frozen_at IS NOT NULL
       OR private.account_deletion_blockers(u.id, p_auth_id::text) && ARRAY['account_on_hold']::text[] THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;
    IF NOT private.paying_member(u.id) THEN RETURN jsonb_build_object('ok', true, 'eligible', false); END IF;
    SELECT * INTO s FROM public.checkin_streaks WHERE user_id = u.id;
    claimed := COALESCE(s.last_checkin_date = today, false);
    n := CASE WHEN s.last_checkin_date >= today - 1 THEN s.streak ELSE 0 END;
    day := least(n + 1, 6);
    RETURN jsonb_build_object('ok', true, 'eligible', true, 'claimed_today', claimed, 'streak', n, 'next_day', day,
        'next_credits', 1,
        'rewards', jsonb_build_array(1,1,1,1,1,1));
END $$;
REVOKE ALL ON FUNCTION public.read_checkin_status(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_checkin_status(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
