-- 0751: referral programme v2 (ADR-0411). A referrer earns 15% in Credits on every Credit Pack, subscription payment and renewal a
-- friend makes in the 12 months after joining. Ships OFF: with no row in referral_program_periods the new sweep does nothing and
-- the first-Pack programme (ADR-0071) runs exactly as before.
--
--   referral_program_periods   when v2 was on, and at what rate. Append-only in practice: switching off closes the open row.
--   referral_earnings          one row per payment of a friend (the ledger entry that credited it is unique): pending -> released | cancelled
--   referral_earnings_sweep()  hourly: qualify, release after 14 days, claw back after a refund or dispute. The only writer of the table.
--   set_referral_program(b)    the switch (service_role)
--
-- What counts as a payment: a credited Pack, or a 'grant:subscription:*' ledger entry that belongs to a PAID subscription event (Stripe
-- invoice, App Store or Google Play purchase or renewal). A yearly plan earns month by month, as its Credits arrive, so a refund half way
-- through leaves nothing unearned to chase. Trials, comps, Publish plans and the Cinema Pass grant no plan Credits and earn nothing.
--
-- A payment belongs to exactly one programme: a first Pack credited while v2 is on earns under v2, any other first Pack under ADR-0071.
-- The monthly limits are shared by both: 20 friends and 13,400 Credits per referrer per UTC month. The rest waits for the next month.
--
-- Also fixes the release check, for both programmes. It asked for a grant:signup row, which accounts made since 0659 never get, so their
-- rewards waited for ever. It now asks for a confirmed email.

CREATE TABLE IF NOT EXISTS public.referral_program_periods (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    percent       INTEGER     NOT NULL DEFAULT 15 CHECK (percent BETWEEN 1 AND 15),
    window_months INTEGER     NOT NULL DEFAULT 12 CHECK (window_months BETWEEN 1 AND 12),
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at      TIMESTAMPTZ NULL CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS referral_program_periods_one_open ON public.referral_program_periods ((true)) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS public.referral_earnings (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id           UUID        NOT NULL REFERENCES public.referral_program_periods(id) ON DELETE RESTRICT,
    referee_user_id     UUID        NOT NULL REFERENCES public.referrals(referee_user_id) ON DELETE RESTRICT,
    referrer_user_id    UUID        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    grant_entry_id      UUID        NOT NULL UNIQUE REFERENCES public.ledger_entries(id) ON DELETE RESTRICT,
    top_up_id           UUID        NULL UNIQUE REFERENCES public.top_ups(id) ON DELETE RESTRICT,
    paid_event_id       UUID        NULL REFERENCES public.credit_subscription_events(id) ON DELETE RESTRICT,
    credits             INTEGER     NOT NULL CHECK (credits > 0),
    status              TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'released', 'cancelled')),
    eligible_at         TIMESTAMPTZ NOT NULL,
    last_swept_at       TIMESTAMPTZ NULL,
    released_at         TIMESTAMPTZ NULL,
    ledger_entry_id     UUID        NULL UNIQUE REFERENCES public.ledger_entries(id) ON DELETE RESTRICT,
    cancel_reason       TEXT        NULL CHECK (cancel_reason IN ('refunded', 'disputed')),
    clawed_back_credits INTEGER     NOT NULL DEFAULT 0 CHECK (clawed_back_credits >= 0),
    clawback_shortfall  INTEGER     NOT NULL DEFAULT 0 CHECK (clawback_shortfall >= 0),
    last_clawback_at    TIMESTAMPTZ NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (referee_user_id <> referrer_user_id),
    CHECK (num_nonnulls(top_up_id, paid_event_id) = 1),
    CHECK (clawed_back_credits + clawback_shortfall <= credits),
    CHECK ((status = 'released') = (released_at IS NOT NULL AND ledger_entry_id IS NOT NULL)),
    CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS referral_earnings_referrer_idx ON public.referral_earnings (referrer_user_id, status, released_at);
CREATE INDEX IF NOT EXISTS referral_earnings_referee_idx  ON public.referral_earnings (referee_user_id);
CREATE INDEX IF NOT EXISTS referral_earnings_period_idx   ON public.referral_earnings (period_id);
CREATE INDEX IF NOT EXISTS referral_earnings_event_idx    ON public.referral_earnings (paid_event_id);
CREATE INDEX IF NOT EXISTS referral_earnings_pending_idx  ON public.referral_earnings (eligible_at) WHERE status = 'pending';

ALTER TABLE public.referral_program_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_program_periods FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.referral_earnings        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_earnings        FORCE  ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.referral_program_periods FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.referral_earnings        FROM PUBLIC, anon, authenticated, service_role;

-- The switch. Payments made between on and off keep the terms they were made under. The time is read after the lock, not at the start of
-- the transaction: a sweep that held the lock may already have given a Pack credited in between to the other programme.
CREATE OR REPLACE FUNCTION public.set_referral_program(p_enabled BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF p_enabled IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_VALUE'); END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('referral-sweep', 0));
    IF p_enabled THEN
        INSERT INTO public.referral_program_periods (started_at) VALUES (clock_timestamp()) ON CONFLICT DO NOTHING;
    ELSE
        UPDATE public.referral_program_periods SET ended_at = clock_timestamp() WHERE ended_at IS NULL;
    END IF;
    RETURN jsonb_build_object('ok', true, 'enabled', p_enabled);
END $$;

-- The referrer can be paid: a live account with a confirmed email. Accounts from before 0659 show that by their sign-up grant.
CREATE OR REPLACE FUNCTION public.referral_referrer_ready(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users u
         WHERE u.id = p_user_id AND u.frozen_at IS NULL AND u.deleted_at IS NULL
           AND (EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.user_id = u.id AND l.reason = 'grant:signup')
                OR EXISTS (SELECT 1 FROM auth.users a WHERE a.email_confirmed_at IS NOT NULL
                              AND a.id = CASE WHEN u.auth_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN u.auth_id::uuid END)));
$$;

-- Whether this month's limits leave room for one more reward, counting both programmes. A friend already paid for this month is not counted twice.
CREATE OR REPLACE FUNCTION public.referral_month_has_room(p_referrer UUID, p_referee UUID, p_credits INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT COALESCE(sum(x.credits), 0) + p_credits <= 13400
       AND (count(DISTINCT x.referee_user_id) < 20 OR COALESCE(bool_or(x.referee_user_id = p_referee), false))
      FROM (SELECT referee_user_id, credits, released_at FROM public.referral_rewards  WHERE referrer_user_id = p_referrer AND status = 'released'
            UNION ALL
            SELECT referee_user_id, credits, released_at FROM public.referral_earnings WHERE referrer_user_id = p_referrer AND status = 'released') x
     WHERE x.released_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
$$;

-- A store refund was recorded as a 'cancellation', the same as turning renewal off. It is now recorded as a 'refund', on every path. Patched in
-- place, as in 0748, so nothing else in the 0745 body changes.
DO $patch$
DECLARE
    v_def TEXT := pg_get_functiondef('public.apply_store_generation_event(text,text,text,text,text,text,text,timestamptz,timestamptz,timestamptz)'::regprocedure);
    c_old CONSTANT TEXT := 'VALUES (v_sub.id, v_event_key, p_type,';
    c_new CONSTANT TEXT := 'VALUES (v_sub.id, v_event_key, CASE WHEN p_action = ''refund'' THEN ''refund'' ELSE p_type END,';
BEGIN
    IF position(c_new IN v_def) > 0 THEN RETURN; END IF;
    IF length(v_def) - length(replace(v_def, c_old, '')) <> 2 * length(c_old) THEN
        RAISE EXCEPTION '0751: expected two event inserts in apply_store_generation_event';
    END IF;
    EXECUTE replace(v_def, c_old, c_new);
END $patch$;

-- What happened to a payment after it was made: no row while it stands, otherwise why and the share of the money that went back. A share of
-- 0 is a refund whose amount is not recorded (part of an invoice): enough to cancel a waiting reward, not enough to take back a paid one.
CREATE OR REPLACE FUNCTION public.referral_payment_reversal(p_top_up_id UUID, p_paid_event_id UUID)
RETURNS TABLE (reason TEXT, share NUMERIC) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT v.reason, v.share FROM (
        SELECT 'disputed'::text AS reason, 1::numeric AS share
          FROM public.account_actions a WHERE a.action = 'freeze' AND a.top_up_id = p_top_up_id
           AND a.user_id = (SELECT t.user_id FROM public.top_ups t WHERE t.id = p_top_up_id)
           -- A refund can freeze the account too (0257). That is a refund of its own size, not a dispute.
           AND a.reason NOT LIKE 'Top-up Refund of %'
        UNION ALL
        -- In Credits, not cents: the refunded amount can include tax, the Pack's price does not.
        SELECT 'refunded', LEAST(1, (t.clawed_back_credits + t.shortfall_credits)::numeric / t.credits)
          FROM public.top_ups t WHERE t.id = p_top_up_id AND (t.refunded_cents > 0 OR t.clawed_back_credits > 0)
        UNION ALL
        SELECT CASE r.type WHEN 'invoice.disputed' THEN 'disputed' ELSE 'refunded' END,
               CASE r.type WHEN 'invoice.partially_refunded' THEN 0 ELSE 1 END
          FROM public.credit_subscription_events e
          -- A plan cancelled in its cooling-off period is refunded in full. Its own event counts, so a late refund notice cannot let the reward out.
          JOIN public.credit_subscription_events r ON r.subscription_id = e.subscription_id AND r.detail = e.detail
           AND (r.status = 'reversed' OR r.type = 'subscription.cooling_off')
         WHERE e.id = p_paid_event_id
        UNION ALL
        -- App stores: a refund names no payment, so each one is for the latest payment before it that no earlier refund took. That makes this
        -- payment refunded once the refunds since it outnumber the payments since it.
        SELECT 'refunded', 1
          FROM public.credit_subscription_events e
          JOIN public.credit_subscription_events r ON r.subscription_id = e.subscription_id AND r.type = 'refund' AND r.occurred_at >= e.occurred_at
         WHERE e.id = p_paid_event_id AND e.stripe_event_id LIKE 'rc\_%'
           AND (SELECT count(*) FILTER (WHERE n.type = 'refund' AND n.occurred_at >= e.occurred_at)
                       > count(*) FILTER (WHERE n.type IN ('initial_purchase', 'renewal') AND n.occurred_at > e.occurred_at)
                  FROM public.credit_subscription_events n WHERE n.subscription_id = e.subscription_id AND n.occurred_at <= r.occurred_at)
    ) v ORDER BY v.share DESC, v.reason LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.referral_earnings_sweep(p_limit INTEGER DEFAULT 200)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_qualified INTEGER := 0; v_released INTEGER := 0; v_cancelled INTEGER := 0; v_deferred INTEGER := 0;
    v_clawed INTEGER := 0; v_short INTEGER := 0;
    w public.referral_earnings%ROWTYPE; due RECORD; v_why TEXT; v_grant JSONB;
    v_take INTEGER; v_have INTEGER;
BEGIN
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN p_limit := 200; END IF;
    -- One referral sweep at a time: both programmes count against the same monthly limits.
    PERFORM pg_advisory_xact_lock(hashtextextended('referral-sweep', 0));

    -- 1. Qualify every payment made while the programme was on and inside the friend's window.
    INSERT INTO public.referral_earnings (period_id, referee_user_id, referrer_user_id, grant_entry_id, top_up_id, paid_event_id, credits, eligible_at)
    SELECT q.id, r.referee_user_id, r.referrer_user_id, p.entry_id, p.top_up_id, p.event_id,
           (p.credits::bigint * q.percent / 100)::integer, p.paid_at + interval '14 days'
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
     WHERE r.created_at > now() - interval '13 months' -- the longest window, and a month for a late sweep
       AND p.paid_at < r.created_at + make_interval(months => q.window_months) AND p.credits::bigint * q.percent / 100 > 0
       AND NOT EXISTS (SELECT 1 FROM public.referral_earnings w0 WHERE w0.grant_entry_id = p.entry_id)
       AND NOT EXISTS (SELECT 1 FROM public.referral_rewards o WHERE o.top_up_id = p.top_up_id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_qualified = ROW_COUNT;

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
           SET status = 'released', released_at = now(),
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

-- The ADR-0071 sweep, the 0641 body with four changes: the shared lock, a first Pack credited while v2 is on is left to v2, and the
-- referrer check and monthly limits come from the helpers above.
CREATE OR REPLACE FUNCTION public.referral_sweep(p_limit INTEGER DEFAULT 200)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_qualified INTEGER := 0; v_released INTEGER := 0; v_cancelled INTEGER := 0; v_deferred INTEGER := 0;
    w public.referral_rewards%ROWTYPE; t public.top_ups%ROWTYPE; v_grant JSONB;
    v_frozen_friend BOOLEAN;
    v_clawed INTEGER := 0; v_short INTEGER := 0; v_target INTEGER; v_owed INTEGER; v_take INTEGER;
    v_bal INTEGER; v_free INTEGER; v_sub INTEGER; v_disputed BOOLEAN;
BEGIN
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN p_limit := 200; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('referral-sweep', 0));

    -- 1. Qualify: the friend's first credited Pack, once. Reward = 10% of its Credits, rounded down; a Pack too small to earn a whole Credit earns none.
    INSERT INTO public.referral_rewards (referee_user_id, referrer_user_id, top_up_id, credits, eligible_at)
    SELECT r.referee_user_id, r.referrer_user_id, t0.id, (CASE WHEN t0.referral_reprice_0637 THEN ceil((t0.credits::BIGINT * 10 / 100)::numeric * 67 / 10) ELSE (t0.credits::BIGINT * 10 / 100) END)::INTEGER, t0.credited_at + interval '14 days'
      FROM public.referrals r
      JOIN LATERAL (SELECT x.* FROM public.top_ups x
                     WHERE x.user_id = r.referee_user_id AND x.status = 'credited' AND x.credited_at IS NOT NULL
                     ORDER BY x.credited_at, x.id LIMIT 1) t0 ON true
     WHERE (t0.credits::BIGINT * 10 / 100) > 0
       AND NOT EXISTS (SELECT 1 FROM public.referral_program_periods q
                        WHERE t0.credited_at >= q.started_at AND (q.ended_at IS NULL OR t0.credited_at < q.ended_at))
       AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w0 WHERE w0.referee_user_id = r.referee_user_id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_qualified = ROW_COUNT;

    -- 2. Release what is due.
    FOR w IN SELECT * FROM public.referral_rewards
              WHERE status = 'pending' AND eligible_at <= now()
              ORDER BY COALESCE(last_swept_at, eligible_at), referee_user_id LIMIT p_limit FOR UPDATE SKIP LOCKED
    LOOP
        SELECT * INTO t FROM public.top_ups WHERE id = w.top_up_id;

        -- A refund (any amount) cancels it. A dispute is a Freeze tied to this Pack (account_actions), which also cancels.
        IF t.refunded_cents > 0 OR t.clawed_back_credits > 0 THEN
            UPDATE public.referral_rewards SET status = 'cancelled', cancel_reason = 'refunded' WHERE referee_user_id = w.referee_user_id;
            v_cancelled := v_cancelled + 1; CONTINUE;
        END IF;
        IF EXISTS (SELECT 1 FROM public.account_actions a WHERE a.user_id = w.referee_user_id AND a.action = 'freeze' AND a.top_up_id = w.top_up_id) THEN
            UPDATE public.referral_rewards SET status = 'cancelled', cancel_reason = 'disputed' WHERE referee_user_id = w.referee_user_id;
            v_cancelled := v_cancelled + 1; CONTINUE;
        END IF;

        -- Either account frozen (for any other reason), the referrer unconfirmed, or this month's limits reached: wait, it may clear.
        SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = w.referee_user_id AND u.frozen_at IS NOT NULL) INTO v_frozen_friend;
        IF v_frozen_friend OR NOT public.referral_referrer_ready(w.referrer_user_id)
           OR NOT public.referral_month_has_room(w.referrer_user_id, w.referee_user_id, w.credits) THEN
            UPDATE public.referral_rewards SET last_swept_at = now() WHERE referee_user_id = w.referee_user_id;
            v_deferred := v_deferred + 1; CONTINUE;
        END IF;

        v_grant := public.ledger_grant(w.referrer_user_id, w.credits, 'grant:referral', 'referral-' || w.referee_user_id::text);
        IF v_grant IS NULL OR (v_grant->>'ok')::boolean IS NOT TRUE THEN
            UPDATE public.referral_rewards SET last_swept_at = now() WHERE referee_user_id = w.referee_user_id;
            v_deferred := v_deferred + 1; CONTINUE;
        END IF;
        UPDATE public.referral_rewards
           SET status = 'released', released_at = now(),
               ledger_entry_id = COALESCE((v_grant->>'entry_id')::uuid,
                   (SELECT l.id FROM public.ledger_entries l WHERE l.user_id = w.referrer_user_id AND l.reason = 'grant:referral#referral-' || w.referee_user_id::text))
         WHERE referee_user_id = w.referee_user_id;
        v_released := v_released + 1;
    END LOOP;

    -- 3. Claw back what was released and then refunded or disputed. Refund: the share of the reward matching the share refunded (a later,
    -- larger refund takes the difference). Dispute (a Freeze tied to the Pack): the whole reward. It takes only Pack Credits the referrer still
    -- has (never Free or Subscription Credits, never below zero); what cannot be taken is recorded as a shortfall and not chased.
    FOR w IN SELECT rw.* FROM public.referral_rewards rw JOIN public.top_ups tt ON tt.id = rw.top_up_id
              WHERE rw.status = 'released' AND rw.clawed_back_credits + rw.clawback_shortfall < rw.credits
                AND (tt.refunded_cents > 0 OR EXISTS (SELECT 1 FROM public.account_actions a
                       WHERE a.user_id = rw.referee_user_id AND a.action = 'freeze' AND a.top_up_id = rw.top_up_id))
              ORDER BY rw.released_at, rw.referee_user_id LIMIT p_limit FOR UPDATE OF rw SKIP LOCKED
    LOOP
        SELECT * INTO t FROM public.top_ups WHERE id = w.top_up_id;
        SELECT EXISTS (SELECT 1 FROM public.account_actions a WHERE a.user_id = w.referee_user_id AND a.action = 'freeze' AND a.top_up_id = w.top_up_id) INTO v_disputed;
        v_target := CASE WHEN v_disputed THEN w.credits
                         ELSE LEAST(w.credits, (w.credits::BIGINT * t.refunded_cents / t.price_usd_cents)::INTEGER) END;
        v_owed := v_target - w.clawed_back_credits - w.clawback_shortfall;
        IF v_owed <= 0 THEN CONTINUE; END IF;

        SELECT b.balance, b.free_balance, b.subscription_balance INTO v_bal, v_free, v_sub
          FROM public.credit_balances b WHERE b.user_id = w.referrer_user_id FOR UPDATE;
        v_take := GREATEST(0, LEAST(v_owed, COALESCE(v_bal, 0) - COALESCE(v_free, 0) - COALESCE(v_sub, 0)));
        IF v_take > 0 THEN
            INSERT INTO public.ledger_entries (user_id, delta, free_delta, reason, job_id)
            VALUES (w.referrer_user_id, -v_take, 0, 'reverse:referral', NULL);
            UPDATE public.credit_balances SET balance = balance - v_take, updated_at = now() WHERE user_id = w.referrer_user_id;
        END IF;
        UPDATE public.referral_rewards
           SET clawed_back_credits = clawed_back_credits + v_take, clawback_shortfall = clawback_shortfall + (v_owed - v_take), last_clawback_at = now()
         WHERE referee_user_id = w.referee_user_id;
        v_clawed := v_clawed + v_take; v_short := v_short + (v_owed - v_take);
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'qualified', v_qualified, 'released', v_released, 'cancelled', v_cancelled, 'deferred', v_deferred,
                              'clawed_back', v_clawed, 'shortfall', v_short);
END $$;

-- Zero rows when healthy. The nightly job and the hourly snapshot already call this name, so v2 is watched from the first run.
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
    SELECT 'earning_not_its_share_of_the_payment', w.referee_user_id, format('earning %s, payment %s', w.credits, l.delta)
      FROM public.referral_earnings w
      JOIN public.ledger_entries l ON l.id = w.grant_entry_id
      JOIN public.referral_program_periods q ON q.id = w.period_id
     WHERE w.credits <> (l.delta::bigint * q.percent / 100)::int OR l.user_id <> w.referee_user_id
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

-- What the caller may see about their own referrals: counts and Credits, never who. "program" is the live v2 terms, or null while it is off.
CREATE OR REPLACE FUNCTION public.referral_summary(p_auth_id TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user UUID; v_pending BIGINT; v_earned BIGINT;
BEGIN
    SELECT id INTO v_user FROM public.users WHERE auth_id = p_auth_id;
    IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    SELECT COALESCE(sum(x.credits) FILTER (WHERE x.status = 'pending'), 0),
           COALESCE(sum(x.credits - x.clawed_back_credits) FILTER (WHERE x.status = 'released'), 0)
      INTO v_pending, v_earned
      FROM (SELECT credits, clawed_back_credits, status FROM public.referral_rewards  WHERE referrer_user_id = v_user
            UNION ALL
            SELECT credits, clawed_back_credits, status FROM public.referral_earnings WHERE referrer_user_id = v_user) x;
    RETURN jsonb_build_object('ok', true,
        'referred', (SELECT count(*)::int FROM public.referrals WHERE referrer_user_id = v_user),
        'pending_credits', v_pending, 'earned_credits', v_earned,
        'program', (SELECT jsonb_build_object('percent', q.percent, 'months', q.window_months)
                      FROM public.referral_program_periods q WHERE q.ended_at IS NULL));
END $$;

-- The administrator report (0427), now over both programmes. Same arguments, permission and shape.
CREATE OR REPLACE FUNCTION public.admin_referrals_summary(p_auth_id TEXT, p_days INTEGER DEFAULT 30, p_limit INTEGER DEFAULT 50)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_since TIMESTAMPTZ; v_totals JSONB; v_top JSONB; v_recent JSONB;
BEGIN
    PERFORM public.admin_require_permission(p_auth_id, 'affiliates');
    IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'filters_invalid' USING ERRCODE = '22023';
    END IF;
    v_since := now() - make_interval(days => p_days);
    WITH paid AS (
        SELECT referee_user_id, referrer_user_id, status, credits, clawed_back_credits, clawback_shortfall, cancel_reason, created_at, released_at
          FROM public.referral_rewards
        UNION ALL
        SELECT referee_user_id, referrer_user_id, status, credits, clawed_back_credits, clawback_shortfall, cancel_reason, created_at, released_at
          FROM public.referral_earnings
    ), totals AS (
        SELECT jsonb_build_object(
            'codes', (SELECT count(*) FROM public.referral_codes WHERE created_at >= v_since),
            'signups', (SELECT count(*) FROM public.referrals WHERE created_at >= v_since),
            'rewarded', count(*) FILTER (WHERE status = 'released'),
            'clawed_back', count(*) FILTER (WHERE clawed_back_credits > 0),
            'credits_granted', coalesce(sum(credits) FILTER (WHERE status = 'released'),0),
            'credits_reversed', coalesce(sum(clawed_back_credits),0),
            'clawback_shortfall', coalesce(sum(clawback_shortfall),0)) AS value
        FROM paid WHERE created_at >= v_since
    ), top AS (
        SELECT r.referrer_user_id AS user_id, u.email, count(*) AS signups, coalesce(sum(w.rewarded),0) AS rewarded,
            coalesce(sum(w.credits),0) AS credits, coalesce(sum(w.reversed),0) AS reversed
        FROM public.referrals r JOIN public.users u ON u.id = r.referrer_user_id
        LEFT JOIN LATERAL (
            SELECT count(*) FILTER (WHERE p.status = 'released') AS rewarded, sum(p.credits) FILTER (WHERE p.status = 'released') AS credits,
                sum(p.clawed_back_credits) AS reversed
            FROM paid p WHERE p.referee_user_id = r.referee_user_id) w ON true
        WHERE r.created_at >= v_since GROUP BY r.referrer_user_id,u.email
        ORDER BY signups DESC,r.referrer_user_id LIMIT p_limit
    ), recent AS (
        SELECT w.referee_user_id, u.email AS referrer_email,w.status,w.credits,w.clawed_back_credits,
            w.clawback_shortfall,w.cancel_reason,w.created_at,w.released_at
        FROM paid w JOIN public.users u ON u.id = w.referrer_user_id
        WHERE w.created_at >= v_since ORDER BY w.created_at DESC,w.referee_user_id LIMIT p_limit
    )
    SELECT (SELECT value FROM totals),
           (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.signups DESC,t.user_id), '[]'::jsonb) FROM top t),
           (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC,t.referee_user_id), '[]'::jsonb) FROM recent t)
      INTO v_totals, v_top, v_recent;
    RETURN jsonb_build_object('ok',true,'since',v_since,'days',p_days,'totals',v_totals,'top_referrers',v_top,'recent_rewards',v_recent);
END $$;

REVOKE ALL ON FUNCTION public.set_referral_program(BOOLEAN)                       FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.referral_referrer_ready(UUID)                       FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.referral_month_has_room(UUID, UUID, INTEGER)        FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.referral_payment_reversal(UUID, UUID)               FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.referral_earnings_sweep(INTEGER)                    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.referral_sweep(INTEGER)                             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reconcile_referrals()                               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.referral_summary(TEXT)                              FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_referrals_summary(TEXT, INTEGER, INTEGER)     FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_referral_program(BOOLEAN)                    TO service_role;
GRANT EXECUTE ON FUNCTION public.referral_earnings_sweep(INTEGER)                 TO service_role;
GRANT EXECUTE ON FUNCTION public.referral_sweep(INTEGER)                          TO service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_referrals()                            TO service_role;
GRANT EXECUTE ON FUNCTION public.referral_summary(TEXT)                           TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_referrals_summary(TEXT, INTEGER, INTEGER)  TO service_role;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
    PERFORM cron.unschedule(jobname) FROM cron.job WHERE jobname = 'veyrnox-referral-earnings-sweep';
    PERFORM cron.schedule('veyrnox-referral-earnings-sweep', '38 * * * *', 'SELECT public.referral_earnings_sweep()');
END $$;

NOTIFY pgrst, 'reload schema';
