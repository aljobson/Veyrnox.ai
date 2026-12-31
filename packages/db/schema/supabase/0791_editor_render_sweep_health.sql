-- 0791_editor_render_sweep_health.sql: names the editor render sweep to the Worker heartbeat (ADR-0047, ADR-0261).
--
-- lib/editorServerRenderSweep.js refunds a render that is lost or times out. worker.js has reported it as
-- `editor_server_render` since the sweep was added, but no migration allowed that name, so once the sweep was switched
-- on every report failed worker_task_health_task_check. The sweep ran; its health was never stored.
--
-- The task-name CHECK is widened by READING what it allows and adding to it, as in 0229. Idempotent.
--
-- refresh_recovery_health() is the 0592 definition plus the `editor_server_render` lines. The sweep is expected only
-- while a render has waited on it for 20 minutes, four of its five-minute runs, so an environment with no renders
-- never reads as unhealthy. Age is measured as the sweep measures it. A later redefinition must carry those lines
-- forward.

DO $$
DECLARE
    def text;
    names text[];
BEGIN
    SELECT pg_get_constraintdef(c.oid) INTO def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.worker_task_health'::regclass AND c.conname = 'worker_task_health_task_check';
    IF def IS NULL THEN
        RAISE EXCEPTION 'worker_task_health_task_check is missing; 0131 must be applied first';
    END IF;
    IF def NOT LIKE '%''editor_server_render''%' THEN
        SELECT array_agg(DISTINCT m[1] ORDER BY m[1]) INTO names
        FROM regexp_matches(def, '''([a-z_]+)''::text', 'g') AS m;
        names := array_append(names, 'editor_server_render');
        ALTER TABLE public.worker_task_health DROP CONSTRAINT worker_task_health_task_check;
        EXECUTE format(
            'ALTER TABLE public.worker_task_health ADD CONSTRAINT worker_task_health_task_check CHECK (task IN (%s))',
            (SELECT string_agg(quote_literal(k), ', ' ORDER BY k) FROM unnest(names) AS k)
        );
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.refresh_recovery_health()
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO public.recovery_health_snapshot(singleton,observed_at,summary)
 SELECT true,statement_timestamp(),jsonb_build_object(
  'unhealthy_tasks',(SELECT COALESCE(jsonb_agg(t.task ORDER BY t.task),'[]'::jsonb)
   FROM (SELECT unnest(ARRAY['top_up_backfill','upload_sweep','asset_reap']) AS task
    UNION ALL SELECT 'grsai' WHERE EXISTS(SELECT 1 FROM public.model_catalog WHERE active AND provider='grsai')
    UNION ALL SELECT 'byteplus' WHERE EXISTS(SELECT 1 FROM public.model_catalog WHERE active AND provider='byteplus')
    UNION ALL SELECT 'auto_short' WHERE EXISTS(SELECT 1 FROM public.model_catalog WHERE active AND id='auto-short-32s')
    UNION ALL SELECT 'publish_sweep' WHERE EXISTS(SELECT 1 FROM public.social_posts WHERE status='scheduled' AND scheduled_at<=statement_timestamp()-interval '20 minutes')
    UNION ALL SELECT 'video_agent' WHERE EXISTS(SELECT 1 FROM public.model_catalog WHERE active AND id='video-agent')
    UNION ALL SELECT 'fal_dispatch' WHERE EXISTS(SELECT 1 FROM public.fal_dispatch d JOIN public.jobs j ON j.id=d.job_id WHERE j.state='DEBITED')
    UNION ALL SELECT 'crun_dispatch' WHERE EXISTS(SELECT 1 FROM public.crun_dispatch d JOIN public.jobs j ON j.id=d.job_id
      WHERE d.state IN ('READY','STARTED','ACCEPTED','UNKNOWN','DEFERRED') AND j.state IN ('DEBITED','SUBMITTED','SUCCEEDED','FAILOVER'))
    UNION ALL SELECT 'editor_server_render' WHERE EXISTS(SELECT 1 FROM public.jobs WHERE provider='concat-render'
      AND state IN ('SUBMITTED','FAILED') AND COALESCE(editor_render_started_at,created_at)<statement_timestamp()-interval '20 minutes')
    UNION ALL SELECT 'content_scan' WHERE EXISTS(SELECT 1 FROM public.content_scan_monitor m WHERE m.armed
      AND (m.armed_at<statement_timestamp()-interval '20 minutes' OR EXISTS(SELECT 1 FROM public.worker_task_health sh
       WHERE sh.task='content_scan' AND sh.last_attempt>m.armed_at AND NOT sh.last_ok)))) t
   LEFT JOIN public.worker_task_health h ON h.task=t.task
   WHERE h.last_success IS NULL OR NOT h.last_ok OR h.last_success<statement_timestamp()-interval '20 minutes'),
  'content_scan_overdue',(SELECT count(*) FROM public.content_scan_monitor m LEFT JOIN public.worker_task_health h ON h.task='content_scan'
    WHERE m.armed AND greatest(m.armed_at,h.last_success)<statement_timestamp()-interval '20 minutes'),
  'content_scan_claimable',(SELECT count(*) FROM public.content_scans s WHERE s.status='queued' OR (s.status='scanning' AND s.lease_until<statement_timestamp())),
  'content_scan_backlogged',(SELECT count(*) FROM public.content_scans s WHERE EXISTS(SELECT 1 FROM public.content_scan_monitor WHERE armed)
    AND (((s.status='queued' OR (s.status='scanning' AND s.lease_until<statement_timestamp())) AND s.queued_at<statement_timestamp()-interval '30 minutes')
      OR (s.status='scanning' AND s.claim_token IS NULL AND s.lease_until>statement_timestamp()))),
  'content_scan_exhausted',(SELECT CASE WHEN count(*)>20 THEN count(*) ELSE 0 END FROM public.content_scans s
    WHERE EXISTS(SELECT 1 FROM public.content_scan_monitor WHERE armed) AND s.status='unavailable'
      AND s.scores->>'reason' IS DISTINCT FROM 'asset_gone' AND s.decided_at>statement_timestamp()-interval '24 hours'),
  'fal_dispatch_unknown',(SELECT count(*) FROM public.fal_dispatch d JOIN public.jobs j ON j.id=d.job_id
    WHERE j.state='DEBITED' AND (d.state='UNKNOWN' OR (d.state='STARTED' AND d.started_at<statement_timestamp()-interval '2 minutes'))),
  'fal_dispatch_overdue',(SELECT count(*) FROM public.fal_dispatch d JOIN public.jobs j ON j.id=d.job_id
    WHERE j.state='DEBITED' AND ((d.state='READY' AND d.created_at<statement_timestamp()-interval '10 minutes')
      OR (d.state='ACCEPTED' AND d.projected_at IS NULL AND d.resolved_at<statement_timestamp()-interval '5 minutes'))),
  'crun_dispatch_unknown',(SELECT count(*) FROM public.crun_dispatch d WHERE d.state='UNKNOWN' AND d.resolved_at<statement_timestamp()-interval '10 minutes'),
  'crun_dispatch_accepted_unobservable',(SELECT count(*) FROM public.crun_dispatch d WHERE d.state='ACCEPTED'
    AND d.last_authoritative_at IS NULL AND d.resolved_at<statement_timestamp()-interval '5 minutes'),
  'crun_dispatch_authoritative_pending',(SELECT count(*) FROM public.crun_dispatch d WHERE d.state='ACCEPTED'
    AND d.last_authoritative_at IS NOT NULL AND d.last_authoritative_status IN ('pending','running')
    AND d.resolved_at<statement_timestamp()-interval '45 minutes'),
  'crun_dispatch_overdue',(SELECT count(*) FROM public.crun_dispatch d JOIN public.jobs j ON j.id=d.job_id
    WHERE (j.state='DEBITED' AND ((d.state IN ('READY','DEFERRED') AND d.created_at<statement_timestamp()-interval '10 minutes')
      OR (d.state='ACCEPTED' AND d.projected_at IS NULL AND d.resolved_at<statement_timestamp()-interval '5 minutes')))),
  'cinema_poll_overdue',(SELECT count(*) FROM public.cinema_uploads WHERE state IN ('uploading','processing') AND stream_uid IS NOT NULL
    AND COALESCE(recovery_checked_at,created_at)<statement_timestamp()-interval '40 minutes'),
  'cinema_poll_failed',(SELECT count(*) FROM public.cinema_uploads WHERE state IN ('uploading','processing') AND recovery_failed),
  'cinema_provisioning_stuck',(SELECT count(*) FROM public.cinema_uploads WHERE state='provisioning' AND created_at<statement_timestamp()-interval '5 minutes'),
  'cinema_processing_stuck',(SELECT count(*) FROM public.cinema_uploads WHERE state='processing' AND created_at<statement_timestamp()-interval '3 hours'),
  'cinema_cleanup_required',(SELECT count(*) FROM public.cinema_uploads WHERE state='error'
    OR (state='deleting' AND delete_requested_at<statement_timestamp()-interval '30 minutes')
    OR (state='uploading' AND expires_at<statement_timestamp()-interval '15 minutes')),
  'reap_exhausted',(SELECT count(*) FROM public.asset_reap_queue WHERE attempts>=8),
  'reap_overdue',(SELECT count(*) FROM public.asset_reap_queue WHERE queued_at<statement_timestamp()-interval '1 hour'),
  'stale_jobs',(SELECT count(*) FROM public.jobs WHERE state IN ('DEBITED','SUBMITTED','SUCCEEDED','FAILOVER','FAILED')
    AND updated_at<statement_timestamp()-interval '3 hours'),
  'stale_top_up_returns',(SELECT count(*) FROM public.top_ups WHERE status='pending' AND return_order_id IS NOT NULL AND return_closed_at IS NULL
    AND COALESCE(backfill_checked_at,returned_at+interval '10 minutes')<statement_timestamp()-interval '8 hours'),
  'unreviewed_flagged_orders',(SELECT count(*) FROM public.top_up_flagged_orders f WHERE NOT EXISTS(
    SELECT 1 FROM public.recovery_alert_reviews r WHERE r.kind='flagged_order' AND r.incident_key=f.order_id)),
  'unreviewed_order_collisions',(SELECT count(*) FROM public.top_up_order_collisions c WHERE NOT EXISTS(
    SELECT 1 FROM public.recovery_alert_reviews r WHERE r.kind='order_collision' AND r.incident_key=c.id::TEXT))
 ) ON CONFLICT(singleton) DO UPDATE SET observed_at=EXCLUDED.observed_at,summary=EXCLUDED.summary;
$$;
REVOKE ALL ON FUNCTION public.refresh_recovery_health() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_recovery_health() TO service_role;
