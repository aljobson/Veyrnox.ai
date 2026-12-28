-- 0777: retire the two Ultra plans (ADR-0346, rollout step 4).
--
-- Held at docs/operations/0549 until store sales were closed and the purchase-time-aware webhook was live. Both are
-- true on 2026-12-28: neither App Store product was ever approved, the RevenueCat offering has no Ultra package, and
-- 0548 and its Worker are deployed. No account in production has ever had an Ultra subscription.
--
-- Plan rows and store mappings stay for settlement and audit. A new Ultra purchase is refused as PLAN_NOT_FOUND from
-- retired_at on; one bought earlier and delivered late still settles (0548). The website and the app already leave
-- Ultra out, so the previous release keeps working. Idempotent: a replay keeps the first retired_at.
BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.credit_subscription_plans
       SET active = false, retired_at = COALESCE(retired_at, now()), updated_at = now()
     WHERE id IN ('ultra-monthly', 'ultra-yearly');
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN RAISE EXCEPTION 'Expected two Ultra plans, updated %', affected; END IF;

    IF EXISTS (SELECT 1 FROM public.credit_subscription_plans WHERE active AND id LIKE 'ultra-%') THEN
        RAISE EXCEPTION 'An Ultra plan is still active';
    END IF;
    -- What stays on sale: ADR-0343 prices in the credit unit of 0641. The weekly App Store plans (0776) are not counted.
    IF (SELECT count(*) FROM public.credit_subscription_plans WHERE active AND billing_interval <> 'week') <> 6
       OR (SELECT count(*) FROM public.credit_subscription_plans p
           JOIN (VALUES
               ('lite-monthly', 'month', 1000, 1050), ('lite-yearly', 'year', 9699, 1050),
               ('starter-monthly', 'month', 1900, 2000), ('starter-yearly', 'year', 18299, 2000),
               ('plus-monthly', 'month', 5900, 6200), ('plus-yearly', 'year', 56900, 6200)
           ) AS expected(id, billing_interval, price, credits)
           ON p.id = expected.id AND p.billing_interval = expected.billing_interval
              AND p.price_usd_cents = expected.price AND p.credits = expected.credits
           WHERE p.active) <> 6 THEN
        RAISE EXCEPTION 'The active catalog differs from the six Lite, Starter and Plus plans';
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
