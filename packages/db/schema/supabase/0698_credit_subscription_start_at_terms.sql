-- A subscription checkout starts only at the terms the person agreed to (PR-3275, CWE-367).
--
-- The web compared the agreed interval, price and credits with the plan row
-- before calling start_credit_subscription (0186), which then read the plan row
-- again and wrote the pending row. A price or grant change in between wrote a
-- pending row at the new terms that the web then refused, and the status read
-- (0548) showed that unpaid row as an open checkout for over two hours.
--
-- This wrapper compares the agreed terms under a share lock on the plan row,
-- inside the start's own transaction and before 0186 writes anything, so a
-- refused start leaves no row. A replay of an idempotency key that already has
-- a row goes straight to 0186: an existing payable or uncertain attempt is never
-- refused here, rewritten or cleared. 0186 itself is unchanged and stays
-- service-role only; old web builds keep calling it until this one is live.
BEGIN;

CREATE OR REPLACE FUNCTION public.start_credit_subscription_at_terms(
    p_auth_id TEXT, p_plan_id TEXT, p_idempotency_key TEXT, p_consent_version TEXT,
    p_limit_per_window INTEGER, p_window_seconds INTEGER,
    p_billing_interval TEXT, p_price_usd_cents INTEGER, p_credits INTEGER
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID;
    v_plan public.credit_subscription_plans%ROWTYPE;
BEGIN
    IF p_billing_interval IS NULL OR p_price_usd_cents IS NULL OR p_credits IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OFFER_CHANGED');
    END IF;
    -- The same user-row lock 0186 takes first, so concurrent starts keep one queue and one lock order.
    SELECT u.id INTO v_user FROM public.users u WHERE u.auth_id = p_auth_id
    FOR NO KEY UPDATE OF u;
    -- No locked user: stop here, so a user provisioned in between cannot reach 0186 with unchecked terms.
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.credit_subscriptions x
        WHERE x.user_id = v_user AND x.idempotency_key = p_idempotency_key
    ) THEN
        -- FOR SHARE: a price or grant change waits until this start commits, so 0186 reads these same terms.
        SELECT * INTO v_plan FROM public.credit_subscription_plans p
        WHERE p.id = p_plan_id AND p.active
        FOR SHARE OF p;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND');
        END IF;
        IF v_plan.billing_interval IS DISTINCT FROM p_billing_interval
           OR v_plan.price_usd_cents IS DISTINCT FROM p_price_usd_cents
           OR v_plan.credits IS DISTINCT FROM p_credits THEN
            RETURN jsonb_build_object('ok', false, 'code', 'OFFER_CHANGED');
        END IF;
    END IF;
    RETURN public.start_credit_subscription(p_auth_id, p_plan_id, p_idempotency_key, p_consent_version,
        p_limit_per_window, p_window_seconds);
END $$;

REVOKE ALL ON FUNCTION public.start_credit_subscription_at_terms(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER, INTEGER)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_credit_subscription_at_terms(TEXT, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, INTEGER, INTEGER)
    TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
