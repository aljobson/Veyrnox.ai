-- 0766_traffic_lists_without_bots.sql
-- ADR-0321 amendment 4: the page, country, device and source lists on the Traffic page
-- leave bots out. `others_hidden` says whether a cell that is not a bot is under five
-- views, so an empty list can say why. The daily figure and `small_hidden` do not change.

CREATE OR REPLACE FUNCTION public.admin_traffic_summary(p_auth_id UUID,p_days INT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_first TIMESTAMPTZ; v_days JSONB; v_paths JSONB; v_countries JSONB; v_devices JSONB; v_referrers JSONB;
BEGIN
 PERFORM public.admin_require_permission(p_auth_id::text,'traffic');
 IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 90 THEN RAISE EXCEPTION 'input_invalid' USING ERRCODE='22023'; END IF;
 v_first:=(date_trunc('day',now() AT TIME ZONE 'UTC')-make_interval(days=>p_days)) AT TIME ZONE 'UTC';
 SELECT coalesce(jsonb_agg(jsonb_build_object('day',t.day,'views',coalesce(t.bots,0)+coalesce(t.others,0),'bots',t.bots,'others',t.others) ORDER BY t.day),'[]') INTO v_days FROM (
  SELECT d.day,CASE WHEN d.bots NOT BETWEEN 1 AND 4 THEN d.bots END AS bots,CASE WHEN d.others NOT BETWEEN 1 AND 4 THEN d.others END AS others FROM (
   SELECT (hour AT TIME ZONE 'UTC')::date AS day,coalesce(sum(views) FILTER (WHERE device='bot'),0) AS bots,coalesce(sum(views) FILTER (WHERE device<>'bot'),0) AS others
   FROM public.traffic_hourly WHERE hour>=v_first GROUP BY 1) d) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.path_pattern),'[]') INTO v_paths FROM (SELECT path_pattern,sum(views) AS views FROM public.traffic_hourly WHERE device<>'bot' AND views>=5 AND hour>=v_first GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 100) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.country),'[]') INTO v_countries FROM (SELECT country,sum(views) AS views FROM public.traffic_hourly WHERE device<>'bot' AND views>=5 AND hour>=v_first GROUP BY 1) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.device),'[]') INTO v_devices FROM (SELECT device,sum(views) AS views FROM public.traffic_hourly WHERE device<>'bot' AND views>=5 AND hour>=v_first GROUP BY 1) t;
 SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.views DESC,t.referrer_host),'[]') INTO v_referrers FROM (SELECT referrer_host,sum(views) AS views FROM public.traffic_hourly WHERE device<>'bot' AND views>=5 AND hour>=v_first GROUP BY 1) t;
 RETURN jsonb_build_object('ok',true,'telemetry',EXISTS(SELECT 1 FROM public.runtime_switches WHERE key='telemetry' AND state='on'),
  'small_hidden',EXISTS(SELECT 1 FROM public.traffic_hourly WHERE views<5 AND hour>=v_first),
  'others_hidden',EXISTS(SELECT 1 FROM public.traffic_hourly WHERE device<>'bot' AND views<5 AND hour>=v_first),
  'days',v_days,'paths',v_paths,'countries',v_countries,'devices',v_devices,'referrers',v_referrers);
END $$;
REVOKE ALL ON FUNCTION public.admin_traffic_summary(UUID,INT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_traffic_summary(UUID,INT) TO service_role;
