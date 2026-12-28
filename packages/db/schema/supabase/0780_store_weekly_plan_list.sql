-- 0780: the app's list of weekly AI Generation plans (ADR-0108 amendment 14).
--
-- 0776 keeps weekly out of list_credit_subscription_plans, because the website does not sell it. The app needs the
-- credits of each weekly plan before it may show one, so this lists the active weekly plans that have a store product.
-- Read only. It moves no credits, changes no plan and puts nothing on sale. The previous Worker release never calls it.
--
-- Idempotent: CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.list_store_weekly_plans()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', p.id, 'billing_interval', p.billing_interval,
        'price_usd_cents', p.price_usd_cents, 'credits', p.credits)
        ORDER BY p.price_usd_cents), '[]'::jsonb)
    FROM public.credit_subscription_plans p
    WHERE p.active AND p.billing_interval = 'week'
      AND EXISTS (SELECT 1 FROM public.credit_subscription_store_products s WHERE s.plan_id = p.id);
$$;
REVOKE ALL ON FUNCTION public.list_store_weekly_plans() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_store_weekly_plans() TO service_role;

NOTIFY pgrst, 'reload schema';
