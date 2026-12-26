-- 0755: the figures behind the admin home page and the customer list (ADR-0414). Reads only: no row is written.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- These reads run over time. Without these indexes each one scans the whole table.
CREATE INDEX IF NOT EXISTS jobs_created_idx ON public.jobs (created_at);
CREATE INDEX IF NOT EXISTS ledger_entries_created_idx ON public.ledger_entries (created_at);
CREATE INDEX IF NOT EXISTS users_open_created_idx ON public.users (created_at DESC, id DESC) WHERE deleted_at IS NULL;

-- 0748 plus users.list: looking up one account is not the same as paging through every email.
CREATE OR REPLACE FUNCTION public.admin_role_permissions(p_role TEXT) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT ARRAY(SELECT jsonb_array_elements_text(coalesce(
  '{"owner":["users.read","payments","changes.read","affiliates","endpoints","plans.read","plans.write","traffic","support","support.write","roles.write","switches.write","violations","appeals","reports","cinema","webhooks","security","music_voices.review","music_voices.approve","credits.write","evidence.release","users.list"],"finance":["payments","affiliates","plans.read"],"support":["users.read","support","support.write","changes.read"],"moderator":["violations","appeals","reports","cinema","music_voices.review"],"viewer":["users.read","payments","changes.read","affiliates","endpoints","plans.read","traffic"]}'::jsonb->p_role,'[]'::jsonb)))
$$;
REVOKE ALL ON FUNCTION public.admin_role_permissions(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_role_permissions(TEXT) TO service_role;

-- "Credits debited" summed every negative ledger row, so expiries and clawbacks counted as use. Only a debit or a Cinema unlock is use.
-- Restated whole: production and this repo hold the 0748 body with different whitespace and case. Nothing else changes.
CREATE OR REPLACE FUNCTION public.ops_metrics_24h(p_auth_id TEXT)
RETURNS JSON LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user_id UUID; v_is_admin BOOLEAN; v_result JSON;
BEGIN
    SELECT u.id, u.is_admin INTO v_user_id, v_is_admin FROM public.users u WHERE u.auth_id = p_auth_id;
    IF v_user_id IS NULL OR v_is_admin IS NOT TRUE THEN
        RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
    END IF;
    PERFORM public.admin_require_permission(p_auth_id, 'payments');
    SELECT json_build_object(
        'window_hours', 24,
        'generated_at', now(),
        'generating_users', (SELECT count(DISTINCT j.user_id) FROM public.jobs j WHERE j.created_at > now() - interval '24 hours'),
        'jobs_total', (SELECT count(*) FROM public.jobs j WHERE j.created_at > now() - interval '24 hours'),
        'jobs_failed', (SELECT count(*) FROM public.jobs j WHERE j.created_at > now() - interval '24 hours' AND j.state IN ('FAILED', 'REFUNDED')),
        'credits_debited', (SELECT coalesce(sum(-l.delta), 0) FROM public.ledger_entries l
            WHERE l.created_at > now() - interval '24 hours' AND l.delta < 0 AND (l.reason LIKE 'debit:%' OR l.reason LIKE 'unlock:%')),
        'credits_refunded', (SELECT coalesce(sum(l.delta), 0) FROM public.ledger_entries l
            WHERE l.created_at > now() - interval '24 hours' AND l.delta > 0 AND (l.reason LIKE 'refund:%' OR l.reason LIKE 'reverse:cinema_unlock:%')),
        'models', (
            SELECT coalesce(json_agg(m ORDER BY m.model_id), '[]'::json) FROM (
                SELECT j.model_id, count(*) AS jobs,
                    count(*) FILTER (WHERE j.state IN ('FAILED', 'REFUNDED')) AS failed,
                    count(*) FILTER (WHERE j.state = 'STORED') AS stored,
                    -- STORED only: a job refunded hours later would report the sweep's delay as provider latency.
                    round(extract(epoch FROM percentile_cont(0.95) WITHIN GROUP (
                        ORDER BY CASE WHEN j.state = 'STORED' THEN j.updated_at - j.created_at END))::numeric, 1) AS p95_seconds
                FROM public.jobs j WHERE j.created_at > now() - interval '24 hours' GROUP BY j.model_id
            ) m
        )
    ) INTO v_result;
    RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.ops_metrics_24h(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ops_metrics_24h(TEXT) TO service_role;

-- Money arrived and was not all given back: a credited pack, or a subscription with a paid invoice or a store purchase.
-- No SET and no SECURITY DEFINER on purpose: that lets the planner fold it into the caller, as one pass or one account's index lookup.
CREATE OR REPLACE FUNCTION private.admin_paying_customers()
RETURNS TABLE (user_id UUID) LANGUAGE sql STABLE AS $$
    SELECT t.user_id FROM public.top_ups t
    WHERE t.credited_at IS NOT NULL AND coalesce(t.refunded_cents, 0) < t.price_usd_cents
    UNION ALL
    SELECT s.user_id FROM public.credit_subscriptions s JOIN public.credit_subscription_events e ON e.subscription_id = s.id
    WHERE e.status = 'granted'
      AND ((s.store_channel IS NULL AND e.type = 'invoice.paid')
        OR (s.store_channel IN ('ios', 'android') AND e.type IN ('initial_purchase', 'renewal')))
$$;

CREATE OR REPLACE FUNCTION public.admin_platform_overview(p_auth_id TEXT, p_days INTEGER DEFAULT 30)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_from TIMESTAMPTZ; v_span INTERVAL; v_daily JSONB; v_current JSONB; v_previous JSONB;
    v_customers JSONB; v_models JSONB; v_kinds JSONB; v_attention JSONB;
BEGIN
    PERFORM public.admin_require_permission(p_auth_id, 'payments');
    IF p_days IS NULL OR p_days NOT IN (7, 30, 90) THEN
        RAISE EXCEPTION 'filters_invalid' USING ERRCODE = '22023';
    END IF;
    v_span := make_interval(days => p_days);
    -- Whole UTC days, today included, so the first column is never a part day.
    v_from := (date_trunc('day', now() AT TIME ZONE 'UTC') - make_interval(days => p_days - 1)) AT TIME ZONE 'UTC';

    WITH days AS (
        SELECT (v_from AT TIME ZONE 'UTC')::date + n AS day FROM generate_series(0, p_days - 1) n
    ), made AS (
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*) AS generations, count(DISTINCT user_id) AS active,
            count(*) FILTER (WHERE state IN ('FAILED', 'REFUNDED')) AS failed
        FROM public.jobs WHERE created_at >= v_from GROUP BY 1
    ), joined AS (
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*) AS signups
        FROM public.users WHERE created_at >= v_from GROUP BY 1
    ), moved AS (
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
            coalesce(-sum(delta) FILTER (WHERE delta < 0 AND (reason LIKE 'debit:%' OR reason LIKE 'unlock:%')), 0) AS used,
            coalesce(sum(delta) FILTER (WHERE delta > 0 AND (reason LIKE 'refund:%' OR reason LIKE 'reverse:cinema_unlock:%')), 0) AS returned
        FROM public.ledger_entries WHERE created_at >= v_from GROUP BY 1
    )
    SELECT jsonb_agg(jsonb_build_object('day', d.day, 'signups', coalesce(j.signups, 0), 'active', coalesce(m.active, 0),
        'generations', coalesce(m.generations, 0), 'failed', coalesce(m.failed, 0),
        'credits_used', coalesce(l.used, 0), 'credits_returned', coalesce(l.returned, 0)) ORDER BY d.day)
    INTO v_daily
    FROM days d LEFT JOIN made m USING (day) LEFT JOIN joined j USING (day) LEFT JOIN moved l USING (day);

    v_current := private.admin_overview_totals(v_from, now());
    -- The same stretch of time one window earlier, so a part-finished today is compared with a part day.
    v_previous := private.admin_overview_totals(v_from - v_span, now() - v_span);

    WITH people AS (
        SELECT u.id, u.frozen_at, a.email_confirmed_at IS NOT NULL AS confirmed,
            EXISTS (SELECT 1 FROM public.jobs j WHERE j.user_id = u.id) AS created,
            u.id IN (SELECT p.user_id FROM private.admin_paying_customers() p) AS paid
        FROM public.users u LEFT JOIN auth.users a ON a.id::text = u.auth_id
        WHERE u.deleted_at IS NULL
    )
    SELECT jsonb_build_object('total', count(*), 'confirmed', count(*) FILTER (WHERE confirmed),
        'created', count(*) FILTER (WHERE created), 'paid', count(*) FILTER (WHERE paid),
        'frozen', count(*) FILTER (WHERE frozen_at IS NOT NULL))
    INTO v_customers FROM people;

    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.generations DESC, t.model_id), '[]'::jsonb) INTO v_models FROM (
        SELECT j.model_id, coalesce(max(c.name), j.model_id) AS name, count(*) AS generations,
            count(*) FILTER (WHERE j.state IN ('FAILED', 'REFUNDED')) AS failed
        FROM public.jobs j LEFT JOIN public.model_catalog c ON c.id = j.model_id
        WHERE j.created_at >= v_from GROUP BY j.model_id ORDER BY count(*) DESC, j.model_id LIMIT 8
    ) t;

    -- The part of the modality after "to" is what the person got: image-to-video is a video.
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.generations DESC, t.kind), '[]'::jsonb) INTO v_kinds FROM (
        SELECT CASE WHEN c.modality LIKE '%video' THEN 'video' WHEN c.modality LIKE '%image' THEN 'image'
                    WHEN c.modality LIKE '%speech' OR c.modality LIKE '%audio' THEN 'audio'
                    WHEN c.modality LIKE '%text' THEN 'text' ELSE 'other' END AS kind, count(*) AS generations
        FROM public.jobs j LEFT JOIN public.model_catalog c ON c.id = j.model_id
        WHERE j.created_at >= v_from GROUP BY 1
    ) t;

    -- A queue the role cannot open is null, not zero.
    v_attention := jsonb_build_object(
        'reports', CASE WHEN public.admin_has_permission(p_auth_id::uuid, 'reports')
            THEN (SELECT count(*) FROM public.content_reports WHERE status = 'open') END,
        'appeals', CASE WHEN public.admin_has_permission(p_auth_id::uuid, 'appeals')
            THEN (SELECT count(*) FROM public.content_appeals WHERE status = 'open') END,
        'support', CASE WHEN public.admin_has_permission(p_auth_id::uuid, 'support')
            THEN (SELECT count(*) FROM public.support_tickets WHERE status = 'open') END,
        'unfinished_checkouts', (SELECT count(*) FROM public.top_ups WHERE status = 'pending' AND created_at >= v_from)
            + (SELECT count(*) FROM public.credit_subscriptions WHERE status = 'pending' AND created_at >= v_from));

    RETURN jsonb_build_object('ok', true, 'generated_at', now(), 'days', p_days, 'from', v_from, 'daily', v_daily,
        'current', v_current, 'previous', v_previous, 'customers', v_customers, 'models', v_models, 'kinds', v_kinds,
        'attention', v_attention, 'revenue', public.admin_revenue_summary(p_auth_id, p_days) - 'ok');
END $$;

CREATE OR REPLACE FUNCTION private.admin_overview_totals(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object(
        'signups', (SELECT count(*) FROM public.users WHERE created_at >= p_from AND created_at <= p_to),
        'active', count(DISTINCT j.user_id), 'generations', count(*),
        'failed', count(*) FILTER (WHERE j.state IN ('FAILED', 'REFUNDED')),
        'credits_used', (SELECT coalesce(-sum(delta), 0) FROM public.ledger_entries
            WHERE created_at >= p_from AND created_at <= p_to AND delta < 0 AND (reason LIKE 'debit:%' OR reason LIKE 'unlock:%')),
        'credits_returned', (SELECT coalesce(sum(delta), 0) FROM public.ledger_entries
            WHERE created_at >= p_from AND created_at <= p_to AND delta > 0 AND (reason LIKE 'refund:%' OR reason LIKE 'reverse:cinema_unlock:%')))
    FROM public.jobs j WHERE j.created_at >= p_from AND j.created_at <= p_to
$$;

CREATE OR REPLACE FUNCTION public.admin_customers_list(p_auth_id TEXT, p_filter TEXT DEFAULT 'all', p_before JSONB DEFAULT NULL, p_limit INTEGER DEFAULT 25)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET TimeZone = 'UTC' AS $$
DECLARE v_rows JSONB; v_at TIMESTAMPTZ; v_id UUID;
BEGIN
    PERFORM public.admin_require_permission(p_auth_id, 'users.list');
    IF p_filter IS NULL OR p_filter NOT IN ('all', 'active', 'paid', 'frozen') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'filters_invalid' USING ERRCODE = '22023';
    END IF;
    IF p_before IS NOT NULL THEN
        IF jsonb_typeof(p_before) <> 'object' OR NOT p_before ?& ARRAY['created_at', 'id'] THEN
            RAISE EXCEPTION 'filters_invalid' USING ERRCODE = '22023';
        END IF;
        BEGIN
            v_at := (p_before->>'created_at')::timestamptz; v_id := (p_before->>'id')::uuid;
        EXCEPTION WHEN data_exception THEN
            RAISE EXCEPTION 'filters_invalid' USING ERRCODE = '22023';
        END;
        IF v_at IS NULL OR v_id IS NULL THEN RAISE EXCEPTION 'filters_invalid' USING ERRCODE = '22023'; END IF;
    END IF;
    -- The page is chosen first, so only its rows are counted. A creation the person deleted is not shown as theirs.
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC, t.id DESC), '[]'::jsonb) INTO v_rows FROM (
        SELECT u.id, u.email, u.created_at, u.frozen_at, a.email_confirmed_at IS NOT NULL AS confirmed,
            coalesce(b.balance, 0) AS balance, w.generations, w.last_active_at,
            EXISTS (SELECT 1 FROM private.admin_paying_customers() p WHERE p.user_id = u.id) AS paid
        FROM (
            SELECT c.id, c.auth_id, c.email, c.created_at, c.frozen_at FROM public.users c
            WHERE c.deleted_at IS NULL AND (c.created_at, c.id)
                    < (coalesce(v_at, 'infinity'::timestamptz), coalesce(v_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
              AND CASE p_filter
                    WHEN 'active' THEN EXISTS (SELECT 1 FROM public.jobs j
                        WHERE j.user_id = c.id AND j.deleted_at IS NULL AND j.created_at >= now() - interval '30 days')
                    WHEN 'paid' THEN EXISTS (SELECT 1 FROM private.admin_paying_customers() p WHERE p.user_id = c.id)
                    WHEN 'frozen' THEN c.frozen_at IS NOT NULL
                    ELSE TRUE END
            ORDER BY c.created_at DESC, c.id DESC LIMIT p_limit
        ) u
        LEFT JOIN auth.users a ON a.id = CASE WHEN u.auth_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN u.auth_id::uuid END
        LEFT JOIN public.credit_balances b ON b.user_id = u.id
        CROSS JOIN LATERAL (SELECT count(*) AS generations, max(j.created_at) AS last_active_at
            FROM public.jobs j WHERE j.user_id = u.id AND j.deleted_at IS NULL) w
    ) t;
    RETURN jsonb_build_object('ok', true, 'customers', v_rows, 'next', CASE WHEN jsonb_array_length(v_rows) = p_limit
        THEN jsonb_build_object('created_at', v_rows->-1->'created_at', 'id', v_rows->-1->'id') END);
END $$;

REVOKE ALL ON FUNCTION private.admin_paying_customers() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.admin_overview_totals(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_platform_overview(TEXT, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_platform_overview(TEXT, INTEGER) TO service_role;
REVOKE ALL ON FUNCTION public.admin_customers_list(TEXT, TEXT, JSONB, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_customers_list(TEXT, TEXT, JSONB, INTEGER) TO service_role;
COMMIT;
