-- 0761_traffic_daily_totals.sql
-- ADR-0321 amendment 2: the daily figure on the Traffic page counts every stored
-- view. The page, country, device and referrer breakdowns still leave out hourly
-- cells under 5 views, and a day under 5 views in all is left out too.
-- Days are whole UTC days, so two windows cannot be compared to isolate an hour.

CREATE OR REPLACE FUNCTION public.admin_traffic_summary(p_auth_id UUID,p_days INT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_first TIMESTAMPTZ; v_days JSONB; v_paths JSONB; v_countries JSONB; v_devices JSONB; v_referrers JSONB;
BEGIN
 PERFORM public.admin_require_permission(p_auth_id::text,'traffic');
 IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'input_invalid' USING ERRCODE='22023'; END IF;
 v_first:=(date_trunc('day',now() AT TIME ZONE 'UTC')-make_interval(days=>p_days)) AT TIME ZONE 'UTC';
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.day),'[]') INTO v_days FROM (SELECT (hour AT TIME ZONE 'UTC')::date AS day,sum(views) AS views FROM public.traffic_hourly WHERE hour>=v_first GROUP BY 1 HAVING sum(views)>=5) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.path_pattern),'[]') INTO v_paths FROM (SELECT path_pattern,sum(views) AS views FROM public.traffic_hourly WHERE views>=5 AND hour>=now()-make_interval(days=>p_days) GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 100) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.country),'[]') INTO v_countries FROM (SELECT country,sum(views) AS views FROM public.traffic_hourly WHERE views>=5 AND hour>=now()-make_interval(days=>p_days) GROUP BY 1) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.device),'[]') INTO v_devices FROM (SELECT device,sum(views) AS views FROM public.traffic_hourly WHERE views>=5 AND hour>=now()-make_interval(days=>p_days) GROUP BY 1) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.referrer_host),'[]') INTO v_referrers FROM (SELECT referrer_host,sum(views) AS views FROM public.traffic_hourly WHERE views>=5 AND hour>=now()-make_interval(days=>p_days) GROUP BY 1) t;
 RETURN jsonb_build_object('ok',true,'telemetry',EXISTS(SELECT 1 FROM public.runtime_switches WHERE key='telemetry' AND state='on'),
  'small_hidden',EXISTS(SELECT 1 FROM public.traffic_hourly WHERE views<5 AND hour>=v_first),
  'days',v_days,'paths',v_paths,'countries',v_countries,'devices',v_devices,'referrers',v_referrers);
END $$;
REVOKE ALL ON FUNCTION public.admin_traffic_summary(UUID,INT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_traffic_summary(UUID,INT) TO service_role;
