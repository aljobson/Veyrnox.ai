-- 0654: zero-grant hard paywall.
--
-- New accounts are provisioned with a zero balance. Subscriptions and trials
-- grant only the credits included in the paid product; they do not add starter
-- credits. Model-level free runs and the daily check-in grant are disabled.
-- Existing ledger rows and balances are deliberately preserved.

UPDATE public.starter_credit_config
SET grant_on_first_subscription = false,
    updated_at = now()
WHERE singleton;

ALTER TABLE public.starter_credit_config
    DROP CONSTRAINT IF EXISTS starter_credit_config_zero_grant_check;
ALTER TABLE public.starter_credit_config
    ADD CONSTRAINT starter_credit_config_zero_grant_check
    CHECK (grant_on_first_subscription = false);

CREATE OR REPLACE FUNCTION public.set_starter_credits_on_subscription(p_enabled BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.starter_credit_config
    SET grant_on_first_subscription = false,
        updated_at = CASE WHEN grant_on_first_subscription THEN now() ELSE updated_at END
    WHERE singleton;
    RETURN jsonb_build_object(
        'ok', p_enabled IS NOT NULL,
        'enabled', false,
        'code', CASE WHEN p_enabled IS TRUE THEN 'HARD_PAYWALL_ZERO_GRANT' ELSE NULL END
    );
END $$;

REVOKE ALL ON FUNCTION public.set_starter_credits_on_subscription(BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_starter_credits_on_subscription(BOOLEAN) TO service_role;

-- Preserve the service-role RPC contract while making the grant permanently
-- zero. The subscription and trial functions already call this helper.
CREATE OR REPLACE FUNCTION public.grant_starter_credits(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_user_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND', 'granted', 0);
    END IF;
    RETURN jsonb_build_object('ok', true, 'granted', 0, 'skipped', 'HARD_PAYWALL_ZERO_GRANT');
END $$;

REVOKE ALL ON FUNCTION public.grant_starter_credits(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_starter_credits(UUID) TO service_role;

-- signup_grant is wrapped by the account-erasure guard. Its base implementation
-- now provisions only, so both trigger and service-role replays mint nothing.
CREATE OR REPLACE FUNCTION public.signup_grant_base(p_auth_id TEXT, p_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    RETURN public.provision_user(p_auth_id, p_email);
END $$;

REVOKE ALL ON FUNCTION public.signup_grant_base(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.signup_grant_base(TEXT, TEXT) TO service_role;

-- Auth triggers call provision_user directly as a defence in depth measure.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_tables
        WHERE schemaname = 'auth' AND tablename = 'users'
    ) THEN
        RAISE NOTICE 'auth.users not present; skipping auth trigger functions';
        RETURN;
    END IF;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_created()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            PERFORM public.provision_user(NEW.id::text, NEW.email);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_confirmed()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            PERFORM public.provision_user(NEW.id::text, NEW.email);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_created() FROM PUBLIC, anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_confirmed() FROM PUBLIC, anon, authenticated';
END $$;

DO $$
DECLARE
    affected integer;
BEGIN
    UPDATE public.model_catalog
    SET free_allowance_per_day = 0,
        free_allowance_daily_budget = 0
    WHERE free_allowance_per_day IS DISTINCT FROM 0
       OR free_allowance_daily_budget IS DISTINCT FROM 0;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'expected exactly two catalog rows to disable free allowance, changed %', affected;
    END IF;
END $$;

ALTER TABLE public.model_catalog
    DROP CONSTRAINT IF EXISTS model_catalog_zero_free_allowance_check;
ALTER TABLE public.model_catalog
    ADD CONSTRAINT model_catalog_zero_free_allowance_check
    CHECK (free_allowance_per_day IS NOT DISTINCT FROM 0);

CREATE OR REPLACE FUNCTION public.daily_checkin(p_auth_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'ok', false,
        'code', 'FEATURE_DISABLED',
        'credits', 0,
        'balance_after', COALESCE((
            SELECT b.balance
            FROM public.users u
            JOIN public.credit_balances b ON b.user_id = u.id
            WHERE u.auth_id = p_auth_id::text
        ), 0)
    );
$$;

REVOKE ALL ON FUNCTION public.daily_checkin(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.daily_checkin(UUID) TO service_role;
