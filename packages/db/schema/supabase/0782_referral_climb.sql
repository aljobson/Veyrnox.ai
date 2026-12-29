-- 0782: the referral programme's share climbs with the referrer's paying friends (ADR-0411 amendment 1): 5% from the first, 10% from the
-- 3rd, 15% from the 10th. Changes nothing by itself: a period already running has no steps and keeps its flat share. The climb starts with
-- the next period, so going live is set_referral_program(false) then set_referral_program(true) in one transaction.
--
-- A paying friend is one with a payment that earned and still stands: refunded or disputed, even in part, does not count. The share is the
-- referrer's, for every friend. It is set when the reward is paid, from the friends whose holds had ended by then, and never changes after.

-- Steps start at the first friend, and both numbers rise. One bad step would stop the sweep for every referrer, so none can be stored.
CREATE OR REPLACE FUNCTION public.referral_steps_valid(p_steps JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s JSONB; v_friends INTEGER := 0; v_percent INTEGER := 0;
BEGIN
    IF jsonb_typeof(p_steps) IS DISTINCT FROM 'array' OR (p_steps->0->>'friends') IS DISTINCT FROM '1' THEN RETURN false; END IF;
    FOR s IN SELECT x.value FROM jsonb_array_elements(p_steps) WITH ORDINALITY x ORDER BY x.ordinality LOOP
        IF jsonb_typeof(s->'friends') IS DISTINCT FROM 'number' OR jsonb_typeof(s->'percent') IS DISTINCT FROM 'number'
           OR (s->>'friends') !~ '^[1-9][0-9]{0,5}$' OR (s->>'percent') !~ '^([1-9]|1[0-5])$' THEN RETURN false; END IF;
        IF (s->>'friends')::int <= v_friends OR (s->>'percent')::int <= v_percent THEN RETURN false; END IF;
        v_friends := (s->>'friends')::int; v_percent := (s->>'percent')::int;
    END LOOP;
    RETURN true;
END $$;

ALTER TABLE public.referral_program_periods ADD COLUMN IF NOT EXISTS steps JSONB NULL
    CHECK (steps IS NULL OR public.referral_steps_valid(steps));
ALTER TABLE public.referral_program_periods ALTER COLUMN steps
    SET DEFAULT '[{"friends": 1, "percent": 5}, {"friends": 3, "percent": 10}, {"friends": 10, "percent": 15}]'::jsonb;

ALTER TABLE public.referral_earnings ADD COLUMN IF NOT EXISTS percent INTEGER NULL CHECK (percent BETWEEN 1 AND 15);
UPDATE public.referral_earnings e SET percent = q.percent FROM public.referral_program_periods q WHERE q.id = e.period_id AND e.percent IS NULL;
ALTER TABLE public.referral_earnings ALTER COLUMN percent SET NOT NULL;

-- The share for this many paying friends. NULL without steps.
CREATE OR REPLACE FUNCTION public.referral_step_percent(p_steps JSONB, p_friends INTEGER)
RETURNS INTEGER LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT (s->>'percent')::int FROM jsonb_array_elements(p_steps) s
     WHERE (s->>'friends')::int <= GREATEST(p_friends, 1) ORDER BY (s->>'friends')::int DESC LIMIT 1;
$$;

-- Friends with a payment that still stands and whose hold ended by then ('infinity' counts the ones still on hold).
CREATE OR REPLACE FUNCTION public.referral_paying_friends(p_referrer UUID, p_by TIMESTAMPTZ)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT count(DISTINCT e.referee_user_id)::int FROM public.referral_earnings e
     WHERE e.referrer_user_id = p_referrer AND e.status <> 'cancelled' AND e.eligible_at <= p_by
       AND NOT EXISTS (SELECT 1 FROM public.referral_payment_reversal(e.top_up_id, e.paid_event_id));
$$;

-- The 0751 body. New: each payment is given its step when it qualifies, and again when it is paid.
CREATE OR REPLACE FUNCTION public.referral_earnings_sweep(p_limit INTEGER DEFAULT 200)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_qualified INTEGER := 0; v_released INTEGER := 0; v_cancelled INTEGER := 0; v_deferred INTEGER := 0;
    v_clawed INTEGER := 0; v_short INTEGER := 0;
    w public.referral_earnings%ROWTYPE; due RECORD; v_why TEXT; v_grant JSONB; v_new UUID[];
    v_take INTEGER; v_have INTEGER;
BEGIN
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN p_limit := 200; END IF;
    -- One referral sweep at a time: both programmes count against the same monthly limits.
    PERFORM pg_advisory_xact_lock(hashtextextended('referral-sweep', 0));

    -- 1. Qualify every payment made while the programme was on and inside the friend's window, at the first step.
    WITH added AS (
    INSERT INTO public.referral_earnings (period_id, referee_user_id, referrer_user_id, grant_entry_id, top_up_id, paid_event_id, percent, credits, eligible_at)
    SELECT q.id, r.referee_user_id, r.referrer_user_id, p.entry_id, p.top_up_id, p.event_id,
           f.percent, (p.credits::bigint * f.percent / 100)::integer, p.paid_at + interval '14 days'
      FROM public.referrals r
      CROSS JOIN LATERAL (
            SELECT t.grant_entry_id AS entry_id, t.id AS top_up_id, NULL::uuid AS event_id, t.credits, t.credited_at AS paid_at
              FROM public.top_ups t
             WHERE t.user_id = r.referee_user_id AND t.status = 'credited' AND t.credited_at IS NOT NULL AND t.grant_entry_id IS NOT NULL
            UNION ALL
            SELECT l.id, NULL, e.id, l.delta, l.created_at
              FROM public.ledger_entries l
              CROSS JOIN LATERAL (
                    SELECT ev.id FROM public.credit_subscriptions s
                      JOIN public.credit_subscription_events ev ON ev.subscription_id = s.id AND ev.status = 'granted' AND ev.detail IS NOT NULL
                     WHERE s.user_id = l.user_id
                       AND (l.reason = 'grant:subscription:' || ev.detail
                            -- Months 2 to 12 of a yearly plan carry the paid invoice's digest (0383).
                            OR starts_with(l.reason, 'grant:subscription:ysub_' || replace(s.id::text, '-', '') || '_' || substr(md5(ev.detail), 1, 12) || '_c'))
                     ORDER BY ev.occurred_at, ev.id LIMIT 1) e
             WHERE l.user_id = r.referee_user_id AND l.reason LIKE 'grant:subscription:%' AND l.delta > 0
      ) p
      JOIN public.referral_program_periods q ON p.paid_at >= q.started_at AND (q.ended_at IS NULL OR p.paid_at < q.ended_at)
      CROSS JOIN LATERAL (SELECT COALESCE(public.referral_step_percent(q.steps, 1), q.percent) AS percent) f
     WHERE r.created_at > now() - interval '13 months' -- the longest window, and a month for a late sweep
       AND p.paid_at < r.created_at + make_interval(months => q.window_months) AND p.credits::bigint * f.percent / 100 > 0
       AND NOT EXISTS (SELECT 1 FROM public.referral_earnings w0 WHERE w0.grant_entry_id = p.entry_id)
       AND NOT EXISTS (SELECT 1 FROM public.referral_rewards o WHERE o.top_up_id = p.top_up_id)
    ON CONFLICT DO NOTHING
    RETURNING id)
    SELECT array_agg(id), count(*) INTO v_new, v_qualified FROM added;

    -- What each new one is worth as things stand, now that every new payment can be counted. Step 2 works it out again before paying.
    UPDATE public.referral_earnings e
       SET percent = x.percent, credits = (l.delta::bigint * x.percent / 100)::integer
      FROM public.ledger_entries l, public.referral_program_periods q,
           LATERAL (SELECT public.referral_step_percent(q.steps, public.referral_paying_friends(n.referrer_user_id, n.eligible_at)) AS percent, n.id
                      FROM public.referral_earnings n WHERE n.id = ANY (v_new) AND n.period_id = q.id) x
     WHERE e.id = x.id AND l.id = e.grant_entry_id AND q.steps IS NOT NULL AND e.percent <> x.percent;

    -- 2. Release what is due. A deferred row is stamped and goes to the back, so it never starves the rest (0345).
    FOR w IN SELECT * FROM public.referral_earnings
              WHERE status = 'pending' AND eligible_at <= now()
              ORDER BY COALESCE(last_swept_at, eligible_at), id LIMIT p_limit FOR UPDATE SKIP LOCKED
    LOOP
        SELECT x.reason INTO v_why FROM public.referral_payment_reversal(w.top_up_id, w.paid_event_id) x;
        IF v_why IS NOT NULL THEN
            UPDATE public.referral_earnings SET status = 'cancelled', cancel_reason = v_why WHERE id = w.id;
            v_cancelled := v_cancelled + 1; CONTINUE;
        END IF;

        -- The step reached when this payment's hold ended. Payments refunded since no longer count, and a late sweep changes nothing.
        SELECT x.percent, (l.delta::bigint * x.percent / 100)::integer INTO w.percent, w.credits
          FROM public.referral_program_periods q
          JOIN public.ledger_entries l ON l.id = w.grant_entry_id
          CROSS JOIN LATERAL (SELECT COALESCE(public.referral_step_percent(q.steps, public.referral_paying_friends(w.referrer_user_id, w.eligible_at)), q.percent) AS percent) x
         WHERE q.id = w.period_id;

        v_grant := NULL;
        IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = w.referee_user_id AND u.frozen_at IS NOT NULL)
           AND public.referral_referrer_ready(w.referrer_user_id)
           AND public.referral_month_has_room(w.referrer_user_id, w.referee_user_id, w.credits) THEN
            v_grant := public.ledger_grant(w.referrer_user_id, w.credits, 'grant:referral', 'refearn-' || w.id::text);
        END IF;
        IF v_grant IS NULL OR (v_grant->>'ok')::boolean IS NOT TRUE THEN
            UPDATE public.referral_earnings SET last_swept_at = now() WHERE id = w.id;
            v_deferred := v_deferred + 1; CONTINUE;
        END IF;
        UPDATE public.referral_earnings
           SET status = 'released', released_at = now(), percent = w.percent, credits = w.credits,
               ledger_entry_id = COALESCE((v_grant->>'entry_id')::uuid,
                   (SELECT l.id FROM public.ledger_entries l WHERE l.user_id = w.referrer_user_id AND l.reason = 'grant:referral#refearn-' || w.id::text))
         WHERE id = w.id;
        v_released := v_released + 1;
    END LOOP;

    -- 3. Claw back what was released and then refunded or disputed: only Pack Credits the referrer still has, never below zero. What cannot
    -- be taken is recorded and not chased (0219).
    FOR due IN
        SELECT e.id, e.referrer_user_id, floor(e.credits * x.share)::integer - e.clawed_back_credits - e.clawback_shortfall AS owed
          FROM public.referral_earnings e
         CROSS JOIN LATERAL public.referral_payment_reversal(e.top_up_id, e.paid_event_id) x
         WHERE e.status = 'released' AND floor(e.credits * x.share) > e.clawed_back_credits + e.clawback_shortfall
         ORDER BY e.released_at, e.id LIMIT p_limit FOR UPDATE OF e SKIP LOCKED
    LOOP
        SELECT b.balance - b.free_balance - b.subscription_balance INTO v_have
          FROM public.credit_balances b WHERE b.user_id = due.referrer_user_id FOR UPDATE;
        v_take := GREATEST(0, LEAST(due.owed, COALESCE(v_have, 0)));
        IF v_take > 0 THEN
            INSERT INTO public.ledger_entries (user_id, delta, free_delta, reason, job_id)
            VALUES (due.referrer_user_id, -v_take, 0, 'reverse:referral', NULL);
            UPDATE public.credit_balances SET balance = balance - v_take, updated_at = now() WHERE user_id = due.referrer_user_id;
        END IF;
        UPDATE public.referral_earnings
           SET clawed_back_credits = clawed_back_credits + v_take, clawback_shortfall = clawback_shortfall + (due.owed - v_take), last_clawback_at = now()
         WHERE id = due.id;
        v_clawed := v_clawed + v_take; v_short := v_short + (due.owed - v_take);
    END LOOP;

    RETURN jsonb_build_object('ok', true, 'qualified', v_qualified, 'released', v_released, 'cancelled', v_cancelled, 'deferred', v_deferred,
                              'clawed_back', v_clawed, 'shortfall', v_short);
END $$;

-- The 0751 body. New: an earning is checked against its own share, which must be one the period offers.
CREATE OR REPLACE FUNCTION public.reconcile_referrals()
RETURNS TABLE (problem TEXT, referee_user_id UUID, detail TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH paid AS (
        SELECT referrer_user_id, referee_user_id, credits, clawed_back_credits, status, released_at FROM public.referral_rewards
        UNION ALL
        SELECT referrer_user_id, referee_user_id, credits, clawed_back_credits, status, released_at FROM public.referral_earnings
    )
    SELECT 'released_without_ledger_entry'::text, w.referee_user_id, 'no matching grant:referral row'::text
      FROM public.referral_rewards w
     WHERE w.status = 'released'
       AND NOT EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.id = w.ledger_entry_id AND l.user_id = w.referrer_user_id AND l.delta = w.credits
                          AND l.reason = 'grant:referral#referral-' || w.referee_user_id::text)
    UNION ALL
    SELECT 'ledger_entry_without_released_reward', NULL::uuid, l.reason
      FROM public.ledger_entries l
     WHERE l.reason LIKE 'grant:referral#referral-%'
       AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w WHERE w.ledger_entry_id = l.id AND w.status = 'released')
    UNION ALL
    SELECT 'reward_not_ten_percent_of_first_pack', w.referee_user_id, format('reward %s, pack %s', w.credits, t.credits)
      FROM public.referral_rewards w JOIN public.top_ups t ON t.id = w.top_up_id
     WHERE w.credits <> (CASE WHEN t.referral_reprice_0637 THEN ceil((t.credits::bigint * 10 / 100)::numeric * 67 / 10) ELSE (t.credits::bigint * 10 / 100) END)::int OR t.user_id <> w.referee_user_id OR t.status <> 'credited'
    UNION ALL
    SELECT 'earning_released_without_ledger_entry', w.referee_user_id, w.id::text
      FROM public.referral_earnings w
     WHERE w.status = 'released'
       AND NOT EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.id = w.ledger_entry_id AND l.user_id = w.referrer_user_id AND l.delta = w.credits
                          AND l.reason = 'grant:referral#refearn-' || w.id::text)
    UNION ALL
    SELECT 'ledger_entry_without_released_earning', NULL::uuid, l.reason
      FROM public.ledger_entries l
     WHERE l.reason LIKE 'grant:referral#refearn-%'
       AND NOT EXISTS (SELECT 1 FROM public.referral_earnings w WHERE w.ledger_entry_id = l.id AND w.status = 'released')
    UNION ALL
    SELECT 'earning_not_its_share_of_the_payment', w.referee_user_id, format('earning %s at %s%%, payment %s', w.credits, w.percent, l.delta)
      FROM public.referral_earnings w
      JOIN public.ledger_entries l ON l.id = w.grant_entry_id
      JOIN public.referral_program_periods q ON q.id = w.period_id
     WHERE w.credits <> (l.delta::bigint * w.percent / 100)::int OR l.user_id <> w.referee_user_id
        OR (q.steps IS NULL AND w.percent <> q.percent)
        OR (q.steps IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(q.steps) s WHERE (s->>'percent')::int = w.percent))
        OR l.created_at < q.started_at OR l.created_at >= COALESCE(q.ended_at, 'infinity'::timestamptz)
    UNION ALL
    SELECT 'first_pack_paid_twice', w.referee_user_id, w.top_up_id::text
      FROM public.referral_rewards w JOIN public.referral_earnings e ON e.top_up_id = w.top_up_id
    UNION ALL
    SELECT 'referrer_over_monthly_cap', NULL::uuid, format('%s: %s friends, %s credits', x.referrer_user_id, x.n, x.total)
      FROM (SELECT p.referrer_user_id, date_trunc('month', p.released_at AT TIME ZONE 'UTC') AS m, count(DISTINCT p.referee_user_id) AS n, sum(p.credits) AS total
              FROM paid p WHERE p.status = 'released' GROUP BY 1, 2) x
     WHERE x.n > 20 OR x.total > 13400
    UNION ALL
    SELECT 'clawback_ledger_mismatch', NULL::uuid, format('%s: ledger %s, rewards %s', COALESCE(l.user_id, c.referrer_user_id), COALESCE(l.taken, 0), COALESCE(c.recorded, 0))
      FROM (SELECT user_id, sum(-delta)::int AS taken FROM public.ledger_entries WHERE reason = 'reverse:referral' GROUP BY user_id) l
      FULL JOIN (SELECT p.referrer_user_id, sum(p.clawed_back_credits)::int AS recorded FROM paid p GROUP BY p.referrer_user_id) c ON c.referrer_user_id = l.user_id
     WHERE COALESCE(l.taken, 0) <> COALESCE(c.recorded, 0)
$$;

-- The 0751 body. New: with steps, "percent" is the caller's share now, and "steps" and "paying" say where it comes from.
CREATE OR REPLACE FUNCTION public.referral_summary(p_auth_id TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user UUID; v_pending BIGINT; v_earned BIGINT; v_paying INTEGER;
BEGIN
    SELECT id INTO v_user FROM public.users WHERE auth_id = p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    SELECT COALESCE(sum(x.credits) FILTER (WHERE x.status = 'pending'), 0),
           COALESCE(sum(x.credits - x.clawed_back_credits) FILTER (WHERE x.status = 'released'), 0)
      INTO v_pending, v_earned
      FROM (SELECT credits, clawed_back_credits, status FROM public.referral_rewards  WHERE referrer_user_id = v_user
            UNION ALL
            SELECT credits, clawed_back_credits, status FROM public.referral_earnings WHERE referrer_user_id = v_user) x;
    v_paying := public.referral_paying_friends(v_user, 'infinity');
    RETURN jsonb_build_object('ok', true,
        'referred', (SELECT count(*)::int FROM public.referrals WHERE referrer_user_id = v_user),
        'pending_credits', v_pending, 'earned_credits', v_earned,
        'program', (SELECT CASE WHEN q.steps IS NULL THEN jsonb_build_object('percent', q.percent, 'months', q.window_months)
                                 ELSE jsonb_build_object('percent', public.referral_step_percent(q.steps, v_paying), 'months', q.window_months,
                                                         'steps', q.steps, 'paying', v_paying) END
                      FROM public.referral_program_periods q WHERE q.ended_at IS NULL));
END $$;

REVOKE ALL ON FUNCTION public.referral_steps_valid(JSONB)                    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.referral_step_percent(JSONB, INTEGER)          FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.referral_paying_friends(UUID, TIMESTAMPTZ)     FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.referral_earnings_sweep(INTEGER)               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reconcile_referrals()                          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.referral_summary(TEXT)                         FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_earnings_sweep(INTEGER)            TO service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_referrals()                       TO service_role;
GRANT EXECUTE ON FUNCTION public.referral_summary(TEXT)                      TO service_role;

NOTIFY pgrst, 'reload schema';
