-- Affiliate cash accounting is independent of the credit-reward sweep. No payment provider writes.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Keep finance and viewer read-only.
CREATE OR REPLACE FUNCTION public.admin_role_permissions(p_role TEXT) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY(SELECT jsonb_array_elements_text(coalesce(
  '{"owner":["users.read","payments","changes.read","affiliates","endpoints","plans.read","plans.write","traffic","support","support.write","roles.write","switches.write","violations","appeals","reports","cinema","webhooks","security","music_voices.review","music_voices.approve","credits.write","evidence.release","users.list","affiliates.write"],"finance":["payments","affiliates","plans.read"],"support":["users.read","support","support.write","changes.read"],"moderator":["violations","appeals","reports","cinema","music_voices.review"],"viewer":["users.read","payments","changes.read","affiliates","endpoints","plans.read","traffic"]}'::jsonb->p_role,'[]'::jsonb)))
$$;
REVOKE ALL ON FUNCTION public.admin_role_permissions(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_role_permissions(TEXT) TO service_role;

-- Append a rate at enrollment and at every change. Zero pauses new earnings.
CREATE TABLE IF NOT EXISTS private.affiliate_rates (
    user_id UUID NOT NULL REFERENCES public.users(id),
    effective_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    rate_bps INTEGER NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
    PRIMARY KEY(user_id,effective_at)
);
CREATE TABLE IF NOT EXISTS private.affiliate_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id),
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    reference TEXT NOT NULL UNIQUE CHECK (reference ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,99}$'),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    actor_id UUID NOT NULL REFERENCES public.users(id)
);
CREATE INDEX IF NOT EXISTS affiliate_payouts_user_idx ON private.affiliate_payouts(user_id,recorded_at DESC);
CREATE INDEX IF NOT EXISTS affiliate_payouts_actor_idx ON private.affiliate_payouts(actor_id);
ALTER TABLE private.affiliate_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.affiliate_rates FORCE ROW LEVEL SECURITY;
ALTER TABLE private.affiliate_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.affiliate_payouts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON private.affiliate_rates, private.affiliate_payouts FROM PUBLIC,anon,authenticated,service_role;

-- Count an invoice once even if checkout return and webhook both recorded it.
-- Use subscription contract USD price, not today's catalog. A partial invoice
-- reversal has no recorded amount, so withhold the entire invoice for review.
CREATE OR REPLACE VIEW private.affiliate_sales WITH (security_invoker=true) AS
WITH payments AS (
    SELECT t.id, t.user_id, t.credited_at AS paid_at, t.pack_id AS product,
           t.sales_channel AS channel, t.price_usd_cents AS gross_cents,
           t.refunded_cents, t.id AS pack, NULL::uuid AS invoice
      FROM public.top_ups t
     WHERE t.status='credited' AND t.credited_at IS NOT NULL AND t.grant_entry_id IS NOT NULL
    UNION ALL
    SELECT e.id, s.user_id, e.occurred_at, s.plan_id, coalesce(s.store_channel,'web'),
           s.price_usd_cents, 0, NULL, e.id
      FROM public.credit_subscriptions s
      CROSS JOIN LATERAL (
          SELECT DISTINCT ON (ev.detail) ev.id, ev.occurred_at
            FROM public.credit_subscription_events ev
           WHERE ev.subscription_id=s.id AND ev.status='granted' AND ev.detail IS NOT NULL
             AND ((s.store_channel IS NULL AND ev.type='invoice.paid')
               OR (s.store_channel IN ('ios','android') AND ev.type IN ('initial_purchase','renewal')))
           ORDER BY ev.detail, ev.occurred_at, ev.id
      ) e
), attributed AS (
    SELECT r.referrer_user_id AS creator, p.id, p.product, p.paid_at, p.channel, a.rate_bps,
           CASE WHEN p.channel='web' THEN p.gross_cents END AS gross_cents,
           CASE WHEN p.channel<>'web' THEN 'store'
                WHEN x.reason='disputed' THEN 'disputed'
                WHEN p.invoice IS NOT NULL AND x.share=0 THEN 'review'
                WHEN x.reason IS NOT NULL AND (p.invoice IS NOT NULL OR p.refunded_cents>=p.gross_cents) THEN 'refunded'
                WHEN p.refunded_cents>0 THEN 'partial' ELSE 'paid' END AS state,
           CASE WHEN p.channel<>'web' OR x.reason='disputed' OR (p.invoice IS NOT NULL AND x.reason IS NOT NULL)
                THEN 0 ELSE greatest(0,p.gross_cents-p.refunded_cents) END AS net_cents
      FROM public.referrals r JOIN payments p ON p.user_id=r.referee_user_id AND p.paid_at>=r.created_at
      JOIN LATERAL (
          SELECT rate_bps FROM private.affiliate_rates
           WHERE user_id=r.referrer_user_id AND effective_at<=p.paid_at
           ORDER BY effective_at DESC LIMIT 1
      ) a ON a.rate_bps>0
      LEFT JOIN LATERAL public.referral_payment_reversal(p.pack,p.invoice) x ON true
     WHERE p.paid_at<=now()
)
SELECT *, round(net_cents::numeric*rate_bps/10000)::bigint AS commission_cents,
       paid_at + interval '14 days' AS available_at
  FROM attributed;

-- Never net one creator's overpayment against another creator's balance.
CREATE OR REPLACE VIEW private.affiliate_balances WITH (security_invoker=true) AS
WITH rates AS (
    SELECT DISTINCT ON (user_id) user_id, rate_bps, effective_at,
           min(effective_at) OVER (PARTITION BY user_id) AS joined_at
      FROM private.affiliate_rates ORDER BY user_id,effective_at DESC
), sales AS (
    SELECT creator, count(*) FILTER (WHERE channel='web') AS orders,
           count(*) FILTER (WHERE channel<>'web') AS store_orders,
           sum(net_cents) AS net_cents,
           sum(commission_cents) FILTER (WHERE available_at>now()) AS pending_cents,
           sum(commission_cents) FILTER (WHERE available_at<=now()) AS earned_cents
      FROM private.affiliate_sales GROUP BY creator
), paid AS (
    SELECT user_id,sum(amount_cents) AS paid_cents FROM private.affiliate_payouts GROUP BY user_id
)
SELECT a.*, u.email, c.code, (u.deleted_at IS NULL AND u.frozen_at IS NULL) AS enabled,
       (SELECT count(*) FROM public.referrals r WHERE r.referrer_user_id=a.user_id) AS referrals,
       coalesce(s.orders,0) AS orders, coalesce(s.store_orders,0) AS store_orders,
       coalesce(s.net_cents,0) AS net_cents, coalesce(s.pending_cents,0) AS pending_cents,
       coalesce(p.paid_cents,0) AS paid_cents,
       coalesce(s.earned_cents,0)-coalesce(p.paid_cents,0) AS balance_cents
  FROM rates a JOIN public.users u ON u.id=a.user_id
  LEFT JOIN public.referral_codes c USING(user_id)
  LEFT JOIN sales s ON s.creator=a.user_id LEFT JOIN paid p ON p.user_id=a.user_id;
REVOKE ALL ON private.affiliate_sales, private.affiliate_balances FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.admin_affiliate_dashboard(p_auth_id TEXT,p_days INTEGER,p_limit INTEGER,
    p_creator UUID DEFAULT NULL,p_page INTEGER DEFAULT 0,p_history TEXT DEFAULT 'sales')
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_report JSONB; v_creators JSONB; v_rows JSONB;
BEGIN
    PERFORM public.admin_require_permission(p_auth_id,'affiliates');
    IF p_page IS NULL OR p_page NOT BETWEEN 0 AND 1000000 OR p_history IS NULL OR p_history NOT IN ('sales','payouts') THEN
        RAISE EXCEPTION 'filters_invalid' USING ERRCODE='22023';
    END IF;
    v_report := public.admin_referrals_summary(p_auth_id,p_days,p_limit);
    SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.balance_cents DESC,b.email,b.user_id),'[]')
      INTO v_creators FROM private.affiliate_balances b;
    IF p_creator IS NOT NULL THEN
        IF p_history='sales' THEN
            SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.paid_at DESC,t.id),'[]') INTO v_rows FROM (
                SELECT * FROM private.affiliate_sales WHERE creator=p_creator
                 ORDER BY paid_at DESC,id LIMIT 26 OFFSET p_page*25
            ) t;
        ELSE
            SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.recorded_at DESC,t.id),'[]') INTO v_rows FROM (
                SELECT id,recorded_at,amount_cents,reference FROM private.affiliate_payouts WHERE user_id=p_creator
                 ORDER BY recorded_at DESC,id LIMIT 26 OFFSET p_page*25
            ) t;
        END IF;
    END IF;
    RETURN v_report || jsonb_build_object('creators',v_creators,'creator',p_creator,'history',p_history,
        'page',p_page,'rows',coalesce(v_rows,'[]'),'as_of',now());
END $$;
REVOKE ALL ON FUNCTION public.admin_affiliate_dashboard(TEXT,INTEGER,INTEGER,UUID,INTEGER,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_affiliate_dashboard(TEXT,INTEGER,INTEGER,UUID,INTEGER,TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_affiliate_change(
    p_auth_id UUID,p_action TEXT,p_email TEXT,p_creator UUID,p_rate_bps INTEGER,p_expected_rate INTEGER,
    p_amount_cents BIGINT,p_reference TEXT,p_reason TEXT,p_idem_key TEXT,p_aal TEXT,p_mfa_at TIMESTAMPTZ
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    v_actor UUID; v_target public.users%ROWTYPE; v_old INTEGER; v_balance NUMERIC;
    v_seen public.admin_mutation_receipts%ROWTYPE; v_request JSONB; v_result JSONB; v_id UUID;
BEGIN
    -- admin_lock_mutation holds pg_advisory_xact_lock(427,0) through commit.
    -- A second payout, even by another owner, reads the balance only after it wins that lock.
    v_actor := public.admin_lock_mutation(p_auth_id,'affiliates.write',p_aal,p_mfa_at);
    PERFORM private.admin_lock_permission(p_auth_id::text,'affiliates.write');
    IF p_action IS NULL OR p_action NOT IN ('enroll','rate','payout')
        OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 OR p_reason ~ '[[:cntrl:]]'
        OR p_idem_key IS NULL OR p_idem_key !~ '^[A-Za-z0-9._-]{8,128}$'
        OR (p_action='enroll' AND (p_email IS NULL OR length(p_email) NOT BETWEEN 3 AND 320 OR p_rate_bps IS NULL OR p_rate_bps NOT BETWEEN 1 AND 10000))
        OR (p_action<>'enroll' AND p_creator IS NULL)
        OR (p_action='rate' AND (p_rate_bps IS NULL OR p_rate_bps NOT BETWEEN 0 AND 10000 OR p_expected_rate IS NULL))
        OR (p_action='payout' AND (p_amount_cents IS NULL OR p_amount_cents NOT BETWEEN 1 AND 9007199254740991
            OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,99}$')) THEN
        RAISE EXCEPTION 'input_invalid' USING ERRCODE='22023';
    END IF;
    -- Receipts survive erasure. Compare enrollment retries without storing a second copy of the creator email.
    v_request := jsonb_build_object('area','affiliate','action',p_action,
        'email_digest',encode(sha256(convert_to(lower(btrim(p_email)),'UTF8')),'hex'),'creator',p_creator,
        'rate_bps',p_rate_bps,'expected_rate',p_expected_rate,'amount_cents',p_amount_cents,'reference',p_reference,'reason',p_reason);
    SELECT * INTO v_seen FROM public.admin_mutation_receipts WHERE actor_user_id=v_actor AND idem_key=p_idem_key;
    IF FOUND THEN
        IF v_seen.request<>v_request THEN RETURN jsonb_build_object('ok',false,'code','idempotency_key_reused'); END IF;
        RETURN v_seen.result;
    END IF;
    IF p_action='enroll' THEN
        BEGIN
            SELECT * INTO STRICT v_target FROM public.users
             WHERE lower(email)=lower(btrim(p_email)) AND deleted_at IS NULL FOR SHARE;
        EXCEPTION WHEN no_data_found OR too_many_rows THEN
            RETURN jsonb_build_object('ok',false,'code','affiliate_unavailable');
        END;
    ELSE
        SELECT * INTO v_target FROM public.users WHERE id=p_creator FOR SHARE;
    END IF;
    IF v_target.id IS NULL OR v_target.id=v_actor OR v_target.deleted_at IS NOT NULL OR v_target.frozen_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'code','affiliate_unavailable');
    END IF;
    IF p_aal IS DISTINCT FROM 'aal2' OR p_mfa_at IS NULL OR NOT isfinite(p_mfa_at)
        OR p_mfa_at NOT BETWEEN clock_timestamp()-interval '300 seconds' AND clock_timestamp()+interval '5 seconds' THEN
        RAISE EXCEPTION 'mfa_required' USING ERRCODE='P0001';
    END IF;
    SELECT rate_bps INTO v_old FROM private.affiliate_rates WHERE user_id=v_target.id ORDER BY effective_at DESC LIMIT 1;
    IF (p_action='enroll' AND v_old IS NOT NULL) OR (p_action<>'enroll' AND v_old IS NULL)
       OR (p_action='rate' AND (v_old<>p_expected_rate OR v_old=p_rate_bps)) THEN
        RETURN jsonb_build_object('ok',false,'code','affiliate_changed');
    END IF;
    IF p_action='payout' THEN
        IF EXISTS (SELECT 1 FROM private.affiliate_payouts WHERE reference=p_reference) THEN
            RETURN jsonb_build_object('ok',false,'code','duplicate_payout');
        END IF;
        SELECT balance_cents INTO v_balance FROM private.affiliate_balances WHERE user_id=v_target.id;
        IF v_balance IS NULL OR p_amount_cents>v_balance THEN
            RETURN jsonb_build_object('ok',false,'code','insufficient_commission');
        END IF;
        INSERT INTO private.affiliate_payouts(user_id,amount_cents,reference,actor_id)
        VALUES(v_target.id,p_amount_cents,p_reference,v_actor);
    ELSE
        IF p_action='enroll' AND (public.referral_code_for(v_target.auth_id)->>'ok') IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'code_unavailable';
        END IF;
        INSERT INTO private.affiliate_rates(user_id,rate_bps) VALUES(v_target.id,p_rate_bps);
    END IF;
    INSERT INTO public.admin_change_log(actor_user_id,actor_email,area,action,subject,"before","after",reason)
    VALUES(v_actor,(SELECT email FROM public.users WHERE id=v_actor),'other','affiliate_'||p_action,'affiliate:'||v_target.id,
        jsonb_strip_nulls(jsonb_build_object('rate_bps',v_old,'balance_cents',v_balance)),
        jsonb_strip_nulls(jsonb_build_object('rate_bps',p_rate_bps,'paid_cents',p_amount_cents,'balance_cents',v_balance-p_amount_cents)),
        btrim(p_reason)) RETURNING id INTO v_id;
    v_result := jsonb_build_object('ok',true,'change_id',v_id,'creator',v_target.id);
    INSERT INTO public.admin_mutation_receipts(idem_key,actor_user_id,request,result) VALUES(p_idem_key,v_actor,v_request,v_result);
    RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.admin_affiliate_change(UUID,TEXT,TEXT,UUID,INTEGER,INTEGER,BIGINT,TEXT,TEXT,TEXT,TEXT,TIMESTAMPTZ)
    FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_affiliate_change(UUID,TEXT,TEXT,UUID,INTEGER,INTEGER,BIGINT,TEXT,TEXT,TEXT,TEXT,TIMESTAMPTZ)
    TO service_role;
COMMIT;
