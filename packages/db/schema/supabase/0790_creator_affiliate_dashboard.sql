-- ADR-0411. The gateway supplies the verified account identity, never an affiliate ID.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.creator_affiliate_dashboard(
    p_auth_id TEXT, p_view TEXT DEFAULT 'sales', p_page INTEGER DEFAULT 0
) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_creator UUID;
    v_summary JSONB;
    v_months JSONB;
    v_rows JSONB;
    v_first_month DATE := (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '5 months')::date;
BEGIN
    IF p_view IS NULL OR p_view NOT IN ('membership','sales','payments')
       OR p_page IS NULL OR p_page NOT BETWEEN 0 AND 99999 OR (p_view='membership' AND p_page<>0) THEN
        RAISE EXCEPTION 'filters_invalid' USING ERRCODE='22023';
    END IF;
    SELECT u.id INTO v_creator FROM public.users u
     WHERE u.auth_id=p_auth_id AND u.deleted_at IS NULL AND u.frozen_at IS NULL
       AND EXISTS (SELECT 1 FROM private.affiliate_rates r WHERE r.user_id=u.id);
    IF v_creator IS NULL OR p_view='membership' THEN
        RETURN jsonb_build_object('enrolled',v_creator IS NOT NULL);
    END IF;

    -- Use the same balance and purchase-time rates as the admin report, including
    -- negative balances after late refunds. Project only creator-visible fields.
    SELECT jsonb_build_object('code',code,'joined_at',joined_at,'rate_bps',rate_bps,
        'referrals',referrals,'orders',orders,'store_orders',store_orders,'net_cents',net_cents,
        'pending_cents',pending_cents,'balance_cents',balance_cents,'paid_cents',paid_cents)
      INTO STRICT v_summary FROM private.affiliate_balances WHERE user_id=v_creator;

    WITH totals AS (
        SELECT date_trunc('month', paid_at AT TIME ZONE 'UTC')::date AS month,
               sum(net_cents) AS sales, sum(commission_cents) AS commission
          FROM private.affiliate_sales
         WHERE creator=v_creator AND channel='web' AND paid_at >= (v_first_month::timestamp AT TIME ZONE 'UTC')
         GROUP BY 1
    )
    SELECT jsonb_agg(jsonb_build_object('month',m::date,'net_cents',coalesce(t.sales,0),
                'commission_cents',coalesce(t.commission,0)) ORDER BY m)
      INTO v_months
      FROM generate_series(v_first_month::timestamp, v_first_month + interval '5 months', interval '1 month') m
      LEFT JOIN totals t ON t.month=m::date;

    -- One extra row signals another page. Use IDs only to stabilise the order.
    IF p_view='sales' THEN
        SELECT jsonb_agg(jsonb_build_object(
                'paid_at',s.paid_at,'available_at',s.available_at,'channel',s.channel,
                'kind',CASE WHEN EXISTS(SELECT 1 FROM public.top_ups t WHERE t.id=s.id) THEN 'pack' ELSE 'subscription' END,
                'state',s.state,'rate_bps',s.rate_bps,'gross_cents',s.gross_cents,
                'net_cents',s.net_cents,'commission_cents',s.commission_cents
            ) ORDER BY s.paid_at DESC,s.id)
          INTO v_rows FROM (
            SELECT * FROM private.affiliate_sales WHERE creator=v_creator
             ORDER BY paid_at DESC,id LIMIT 16 OFFSET p_page*15
          ) s;
    ELSE
        SELECT jsonb_agg(jsonb_build_object('recorded_at',p.recorded_at,'amount_cents',p.amount_cents)
                         ORDER BY p.recorded_at DESC,p.id)
          INTO v_rows FROM (
            SELECT recorded_at,amount_cents,id FROM private.affiliate_payouts WHERE user_id=v_creator
             ORDER BY recorded_at DESC,id LIMIT 16 OFFSET p_page*15
          ) p;
    END IF;
    RETURN v_summary || jsonb_build_object('enrolled',true,'as_of',now(),'months',v_months,
        'has_more',coalesce(jsonb_array_length(v_rows)>15,false),'rows',coalesce(v_rows - 15,'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.creator_affiliate_dashboard(TEXT,TEXT,INTEGER) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.creator_affiliate_dashboard(TEXT,TEXT,INTEGER) TO service_role;

-- Register only the fixed page and API paths for aggregate telemetry.
DO $$
DECLARE
    v_cur oid := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre oid := to_regprocedure('public.telemetry_path_allowed_pre_0790(text)');
    v_0787_sha256 CONSTANT text := '2bc8ee54731a56442b27e223245b25688642dcb55beac75adfbe14da4aa4c760';
    v_0790_sha256 CONSTANT text := 'ed6d85551eef703434923e4ce8f3ed987447e8f0f1c6385f434cafd3e72c80e4';
BEGIN
    -- Only accept the 0787 head (first run) or an already-rebuilt 0790 head (replay).
    IF v_cur IS NULL OR to_regprocedure('public.telemetry_path_allowed_pre_0787(text)') IS NULL THEN
        RAISE EXCEPTION 'Broken telemetry allowlist chain';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_cur
           AND encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') =
               CASE WHEN v_pre IS NULL THEN v_0787_sha256 ELSE v_0790_sha256 END
           AND p.proowner = current_user::regrole
           AND l.lanname = 'sql' AND p.prokind = 'f'
           AND p.prorettype = 'boolean'::regtype AND NOT p.proretset
           AND p.provolatile = 'i' AND NOT p.prosecdef AND NOT p.proisstrict
           AND NOT p.proleakproof AND p.proparallel = 'u'
           AND p.proargnames = ARRAY['p_path'] AND p.pronargdefaults = 0
           AND p.proconfig = ARRAY['search_path=""']
           AND p.proacl IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM aclexplode(p.proacl)
                WHERE grantee <> p.proowner OR privilege_type <> 'EXECUTE' OR is_grantable
           )
    ) THEN
        RAISE EXCEPTION 'Telemetry allowlist drift or later wrapper at %', v_cur::regprocedure;
    END IF;

    IF v_pre IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text)
            RENAME TO telemetry_path_allowed_pre_0790;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path IN ('/api/v1/affiliate','/app/account/affiliate')
        OR public.telemetry_path_allowed_pre_0790(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
