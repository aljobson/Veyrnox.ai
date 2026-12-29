-- 0783: weekly AI Generation plans on Google Play (ADR-0108 amendment 15).
--
-- 0776 mapped the three weekly plans for the App Store only. This maps the same plans, at the same prices and credits,
-- to their Google Play products, in the productId:basePlanId form RevenueCat sends (0394). No plan, price or function
-- changes: a paid week on Android is settled by the same code as one on the iPhone.
--
-- Nothing is on sale until the products exist in Google Play. Idempotent: a replay sets the same values.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    INSERT INTO public.credit_subscription_store_products (channel, store_product_id, plan_id)
    VALUES
        ('android', 'ai.veyrnox.generation.lite.weekly:weekly', 'lite-weekly'),
        ('android', 'ai.veyrnox.generation.starter.weekly:weekly', 'starter-weekly'),
        ('android', 'ai.veyrnox.generation.plus.weekly:weekly', 'plus-weekly')
    ON CONFLICT (channel, store_product_id) DO UPDATE SET plan_id = EXCLUDED.plan_id;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 3 THEN RAISE EXCEPTION 'Expected three weekly Google Play products, mapped %', affected; END IF;
END $$;

COMMIT;
