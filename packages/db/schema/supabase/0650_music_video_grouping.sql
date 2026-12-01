-- ADR-0381: a music video is one item in Library, one creation in Your Wins and absent from the saved-export list.
-- Readers and the telemetry list only. No table, no ledger, quote, submit or sweep function changes, no new grant to a browser role.
BEGIN;
-- What the person calls the song a press was made from; nothing once the song is gone.
CREATE OR REPLACE FUNCTION private.music_video_song_title(p_request UUID)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT s.title FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.music_song_versions v ON v.id=q.song_version_id
 JOIN public.music_songs s ON s.id=v.song_id AND s.user_id=r.user_id WHERE r.id=p_request
$$;
REVOKE ALL ON FUNCTION private.music_video_song_title(UUID) FROM PUBLIC,anon,authenticated,service_role;

-- 0644's body; only song_title is added.
CREATE OR REPLACE FUNCTION private.music_video_view(p_request UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH lines AS (
  SELECT own.kind,own.ordinal,own.place,own.job_id,l.delta,l.created_at
  FROM (SELECT 'shot' AS kind,s.ordinal,s.ordinal AS place,s.job_id FROM public.music_video_shots s WHERE s.request_id=p_request
   UNION ALL SELECT 'join',NULL,5,r.join_job_id FROM public.music_video_requests r WHERE r.id=p_request) own
  JOIN public.ledger_entries l ON l.job_id=own.job_id
  WHERE (l.delta<0 AND l.reason LIKE 'debit:%') OR l.delta>0
 )
 SELECT jsonb_build_object('id',r.id,'idempotency_key',r.idempotency_key,'status',r.status,'aspect',q.aspect,
  'length_seconds',q.length_seconds,'song_title',private.music_video_song_title(r.id),'redo_of',q.redo_of_request_id,'created_at',r.created_at,
  'shots',(SELECT coalesce(jsonb_agg(jsonb_build_object('ordinal',s.ordinal,'job_id',s.job_id,'state',shot.state,
   'error_code',shot.error_code,'credits',coalesce((SELECT sum(-l.delta) FROM lines l WHERE l.job_id=s.job_id AND l.delta<0),0),
   'refunded',EXISTS(SELECT 1 FROM lines l WHERE l.job_id=s.job_id AND l.delta>0),'reused',s.reused) ORDER BY s.ordinal),'[]'::jsonb)
   FROM private.music_video_request_shots(r.id) s JOIN public.jobs shot ON shot.id=s.job_id),
  'join',jsonb_build_object('job_id',j.id,'state',j.state,'refunded',EXISTS(SELECT 1 FROM lines l WHERE l.job_id=j.id AND l.delta>0)),
  'receipt',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',l.kind,'ordinal',l.ordinal,
   'type',CASE WHEN l.delta<0 THEN 'debit' ELSE 'refund' END,'credits',abs(l.delta),'created_at',l.created_at)
   ORDER BY l.place,l.delta>0),'[]'::jsonb) FROM lines l),
  'charged_credits',(SELECT coalesce(sum(-l.delta) FILTER(WHERE l.delta<0),0) FROM lines l),
  -- What the ledger returned. A part an ended subscription cycle paid for is expired again in the same call (ADR-0064).
  'refunded_credits',(SELECT coalesce(sum(l.delta) FILTER(WHERE l.delta>0),0) FROM lines l),
  'can_cancel',r.status IN ('debited','joining') AND j.state<>'SUBMITTED',
  'can_redo',private.music_video_redo_source(r.user_id,r.id) IS NULL)
 FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id
 JOIN public.jobs j ON j.id=r.join_job_id WHERE r.id=p_request;
$$;
REVOKE ALL ON FUNCTION private.music_video_view(UUID) FROM PUBLIC,anon,authenticated,service_role;

-- The press a job was bought by. A reused shot belongs to the press that bought it, so a job has at most one group.
CREATE OR REPLACE FUNCTION private.music_video_job_group(p_job UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',own.request_id,'part',own.part,'ordinal',own.ordinal,'song_title',private.music_video_song_title(own.request_id))
 FROM (SELECT s.request_id,'shot' AS part,s.ordinal FROM public.music_video_shots s WHERE s.job_id=p_job
  UNION ALL SELECT r.id,'join',NULL FROM public.music_video_requests r WHERE r.join_job_id=p_job) own LIMIT 1
$$;
REVOKE ALL ON FUNCTION private.music_video_job_group(UUID) FROM PUBLIC,anon,authenticated,service_role;

-- 0577's body; only music_video is added.
CREATE OR REPLACE FUNCTION public.list_user_jobs(p_auth_id TEXT, p_limit INTEGER DEFAULT 24, p_before_created_at TIMESTAMPTZ DEFAULT NULL, p_before_id UUID DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rate JSONB; v_user_id UUID;
    v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 24), 1), 50); v_rows JSONB;
BEGIN
    SELECT id INTO v_user_id FROM public.users WHERE auth_id = p_auth_id;
    IF v_user_id IS NULL THEN RETURN jsonb_build_object('ok', true, 'jobs', '[]'::jsonb); END IF;
    v_rate := public.consume_job_read_request(v_user_id);
    IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_rate; END IF;
    SELECT COALESCE(jsonb_agg(j ORDER BY j.created_at DESC, j.id DESC), '[]'::jsonb) INTO v_rows FROM (
        SELECT jsonb_build_object(
                   'output_type', CASE WHEN b.provider='concat-render' THEN 'editor-render' ELSE NULL END,
                   'render_id', (SELECT e.id FROM public.editor_library_renders e WHERE e.source_job_id=b.id AND private.editor_render_available(e.asset_id,e.source_job_id,e.r2_key)),
                   'music_video', private.music_video_job_group(b.id),
                   'job_id', b.id, 'state', b.state, 'credits', b.credits, 'model_id', b.model_id, 'error_code', b.error_code, 'created_at', b.created_at,
                   'label', left(COALESCE(b.inputs->>'prompt', b.inputs->>'topic', ''), 60),
                   'asset_expires_at', (SELECT min(a.expires_at) FROM public.assets a WHERE a.job_id = b.id),
                   'has_asset', EXISTS (SELECT 1 FROM public.assets a WHERE a.job_id = b.id AND a.held_at IS NULL),
                   'shape_ambiguous', (SELECT count(*) > 1 FROM public.assets a WHERE a.job_id = b.id),
                   'video_width', (SELECT max(a.video_width) FROM public.assets a WHERE a.job_id = b.id AND b.state = 'STORED' AND a.mime_type = 'video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now()) AND (SELECT count(*) FROM public.assets all_assets WHERE all_assets.job_id = b.id) = 1),
                   'video_height', (SELECT max(a.video_height) FROM public.assets a WHERE a.job_id = b.id AND b.state = 'STORED' AND a.mime_type = 'video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now()) AND (SELECT count(*) FROM public.assets all_assets WHERE all_assets.job_id = b.id) = 1),
                   'held', EXISTS (SELECT 1 FROM public.assets a WHERE a.job_id = b.id AND a.held_at IS NOT NULL)
               ) AS j,
               b.created_at,
               b.id FROM public.jobs b WHERE b.user_id = v_user_id
          AND b.deleted_at IS NULL
          AND b.inputs->>'kind' IS DISTINCT FROM 'chat'
          AND b.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit' AND b.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
          AND (p_before_created_at IS NULL
               OR (b.created_at, b.id) < (p_before_created_at, COALESCE(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid))) ORDER BY b.created_at DESC, b.id DESC LIMIT v_limit
    ) j;
    RETURN jsonb_build_object('ok', true, 'jobs', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.list_user_jobs(TEXT, INTEGER, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_user_jobs(TEXT, INTEGER, TIMESTAMPTZ, UUID) TO service_role;

-- 0513's body; only the shot exclusion is added.
CREATE OR REPLACE FUNCTION public.read_your_wins(p_auth_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    u public.users%ROWTYPE;
    today date := (pg_catalog.now() AT TIME ZONE 'UTC')::date;
    week_start timestamptz := pg_catalog.date_trunc('week', pg_catalog.now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    result jsonb;
BEGIN
    SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id;
    IF NOT FOUND OR u.deleted_at IS NOT NULL THEN
        RETURN pg_catalog.jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;
    WITH completed_routes AS MATERIALIZED (
        SELECT DISTINCT ON (a.job_id) a.job_id, r.supplier, r.endpoint
        FROM public.job_attempts a JOIN public.jobs j ON j.id = a.job_id
        JOIN public.model_routes r ON r.id = a.route_id AND r.model_id = j.model_id
        WHERE j.user_id = u.id AND a.outcome = 'completed'
        ORDER BY a.job_id, a.attempt_no DESC
    ), owned_jobs AS MATERIALIZED (
        SELECT j.*, m.modality, COALESCE(r.endpoint, m.provider_endpoint) AS duration_endpoint,
            COALESCE(r.supplier, m.provider) AS duration_provider
        FROM public.jobs j LEFT JOIN public.model_catalog m ON m.id = j.model_id
        LEFT JOIN completed_routes r ON r.job_id = j.id WHERE j.user_id = u.id
    ), creations AS MATERIALIZED (
        SELECT j.id, j.created_at,
            CASE WHEN j.modality LIKE '%-image' THEN 'image' WHEN j.modality LIKE '%-video' THEN 'video'
                 WHEN j.modality IN ('audio','text-to-speech','text-to-audio','audio-to-audio') THEN 'audio' ELSE 'other' END AS kind,
            CASE
                -- Edits and renders reuse footage; only new generation contributes seconds.
                -- Only mappings whose duration is identical to the requested output length.
                -- Other flows (including 5-unit Veo/Hailuo) deliberately contribute zero.
                WHEN j.provider = j.duration_provider AND j.duration_endpoint IN (
                    'fal-ai/kling-video/v2.6/pro/text-to-video','fal-ai/wan-25-preview/text-to-video',
                    'fal-ai/kling-video/o1/video-to-video/reference','fal-ai/kling-video/v3/pro/image-to-video',
                    'market:kling-3.0/video','market:wan/2-5-text-to-video','market:kling-2.6/text-to-video',
                    'byteplus:seedance-2.0-fast','byteplus:seedance-2.0-mini','byteplus:seedance-2.0',
                    'byteplus:seedance-2.5','byteplus:seedance-1.0-pro-fast','bytedance/seedance-2.0-fast'
                ) THEN COALESCE(j.inputs->>'duration_seconds', '5')
            END AS seconds
            , (SELECT pg_catalog.max(a.duration_ms) FROM public.assets a
               WHERE a.job_id = j.id AND a.mime_type = 'video/mp4' AND a.output_label IS NULL) AS measured_ms
        FROM owned_jobs j WHERE j.deleted_at IS NULL AND j.state = 'STORED'
            AND j.inputs->>'kind' IS DISTINCT FROM 'chat' AND j.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit' AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis' AND j.created_at <= pg_catalog.now()
            -- A music video is one creation: its join. Its shots are parts of it.
            AND NOT EXISTS (SELECT 1 FROM public.music_video_shots s WHERE s.job_id = j.id)
    ), ranked AS (
        SELECT c.*, pg_catalog.row_number() OVER (ORDER BY c.created_at, c.id) AS ordinal FROM creations c
    ), entries AS MATERIALIZED (
        SELECT e.* FROM public.ledger_entries e WHERE e.user_id = u.id
    ), chat_jobs AS (
        SELECT e.job_id FROM entries e WHERE e.reason LIKE 'debit:chat%' AND e.job_id IS NOT NULL
        UNION SELECT j.id FROM owned_jobs j WHERE j.inputs->>'kind' = 'chat'
    ), spending AS (
        SELECT e.* FROM entries e WHERE e.job_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM chat_jobs c WHERE c.job_id = e.job_id)
    ), targets AS MATERIALIZED (
        SELECT t.* FROM public.social_posts p JOIN public.social_post_targets t ON t.post_id = p.id
        WHERE p.created_by_user_id = u.id AND t.publish_status = 'published' AND t.published_at <= pg_catalog.now()
    ), posts AS (
        SELECT t.post_id, pg_catalog.min(t.published_at) AS published_at FROM targets t GROUP BY t.post_id
    ), views AS (
        SELECT a.account_id, a.platform_post_id, a.metrics, pg_catalog.min(t.published_at) AS published_at,
            pg_catalog.min(t.network) AS network
        FROM targets t JOIN public.social_analytics_posts a ON a.account_id = t.account_id AND a.platform_post_id = t.platform_post_id
        WHERE pg_catalog.jsonb_typeof(a.metrics->'views') = 'number'
        GROUP BY a.account_id, a.platform_post_id, a.metrics
    ), days AS (
        SELECT DISTINCT pg_catalog.substr(e.reason, 15)::date AS d FROM entries e
        WHERE e.reason ~ '^grant:checkin#[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    ), runs AS (
        SELECT d, d - (pg_catalog.row_number() OVER (ORDER BY d))::integer AS run FROM days WHERE d <= today
    ), streak_runs AS (
        SELECT pg_catalog.min(d) AS start_date, pg_catalog.count(*)::integer AS n FROM runs GROUP BY run
    ), stats AS (
        SELECT w.name, pg_catalog.jsonb_build_object(
            'creations', (SELECT pg_catalog.jsonb_build_object('total', pg_catalog.count(*), 'by_type', pg_catalog.jsonb_build_object(
                'image', pg_catalog.count(*) FILTER (WHERE c.kind='image'), 'video', pg_catalog.count(*) FILTER (WHERE c.kind='video'),
                'audio', pg_catalog.count(*) FILTER (WHERE c.kind='audio'), 'other', pg_catalog.count(*) FILTER (WHERE c.kind='other')))
                FROM creations c WHERE c.created_at >= w.since),
            -- A measured length (0513) wins; otherwise the requested length of an exact-length endpoint.
            'video_seconds', (SELECT COALESCE(pg_catalog.floor(pg_catalog.sum(CASE WHEN c.measured_ms IS NOT NULL THEN c.measured_ms / 1000.0
                WHEN c.seconds ~ '^[0-9]+([.][0-9]+)?$' THEN pg_catalog.floor(c.seconds::numeric) ELSE 0 END)),0)::bigint
                FROM creations c WHERE c.kind='video' AND c.created_at >= w.since),
            'credits_used', (SELECT GREATEST(0, -COALESCE(pg_catalog.sum(e.delta),0)) FROM spending e
                WHERE e.created_at >= w.since AND e.created_at <= pg_catalog.now()),
            'posts', (SELECT pg_catalog.count(*) FROM posts p WHERE p.published_at >= w.since),
            'views', (SELECT CASE WHEN pg_catalog.count(*) > 0 THEN pg_catalog.jsonb_build_object(
                'total', pg_catalog.sum((v.metrics->>'views')::numeric), 'networks', pg_catalog.jsonb_agg(DISTINCT v.network ORDER BY v.network)) END
                FROM views v WHERE v.published_at >= w.since)
        ) AS data FROM (VALUES ('week',week_start), ('all','-infinity'::timestamptz)) w(name,since)
    ), achievements AS (
        SELECT 1 AS pos, 'first_image' AS key, pg_catalog.min(c.created_at) FILTER (WHERE c.kind='image') AS reached_at,
            LEAST(1,pg_catalog.count(*) FILTER (WHERE c.kind='image'))::integer AS progress, 1 AS target FROM creations c
        UNION ALL SELECT 2,'first_video',pg_catalog.min(c.created_at) FILTER (WHERE c.kind='video'),
            LEAST(1,pg_catalog.count(*) FILTER (WHERE c.kind='video'))::integer,1 FROM creations c
        UNION ALL SELECT 3,'creations_10',pg_catalog.min(c.created_at) FILTER (WHERE c.ordinal=10),LEAST(10,pg_catalog.count(*))::integer,10 FROM ranked c
        UNION ALL SELECT 4,'creations_50',pg_catalog.min(c.created_at) FILTER (WHERE c.ordinal=50),LEAST(50,pg_catalog.count(*))::integer,50 FROM ranked c
        UNION ALL SELECT 5,'first_post',pg_catalog.min(p.published_at),LEAST(1,pg_catalog.count(*))::integer,1 FROM posts p
        UNION ALL SELECT 6,'first_cinema_upload',pg_catalog.min(c.created_at),LEAST(1,pg_catalog.count(*))::integer,1
            FROM public.cinema_uploads c WHERE c.creator_id=u.id AND c.state='ready' AND c.created_at <= pg_catalog.now()
        UNION ALL SELECT 7,'streak_7',(pg_catalog.min(s.start_date+6) FILTER (WHERE s.n>=7))::timestamp AT TIME ZONE 'UTC',
            LEAST(7,COALESCE(pg_catalog.max(s.n),0)),7 FROM streak_runs s
    )
    SELECT pg_catalog.jsonb_build_object('ok',true,'week_start',week_start,
        'week',(SELECT data FROM stats WHERE name='week'),'all',(SELECT data FROM stats WHERE name='all'),
        'streak',pg_catalog.jsonb_build_object(
            'current',COALESCE((SELECT CASE WHEN s.last_checkin_date >= today-1 THEN s.streak ELSE 0 END FROM public.checkin_streaks s WHERE s.user_id=u.id),0),
            'best',(SELECT COALESCE(pg_catalog.max(n),0) FROM streak_runs),
            'last7',(SELECT pg_catalog.jsonb_agg(EXISTS(SELECT 1 FROM days d WHERE d.d=today-6+n) ORDER BY n) FROM pg_catalog.generate_series(0,6) n)),
        'milestones',(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key',key,'reached_at',reached_at,'progress',progress,'target',target) ORDER BY pos) FROM achievements)
    ) INTO result;
    RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.read_your_wins(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_your_wins(text) TO service_role;

-- 0397's body; only the list skips a music video join. Reading one by id is unchanged.
CREATE OR REPLACE FUNCTION private.read_editor_library_renders(p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID:=auth.uid(); v_user UUID; v_rate JSONB; v_rows JSONB;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='PT401'; END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=actor::text;
 IF v_user IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='PT404'; END IF;
 v_rate:=public.consume_job_read_request(v_user);
 IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE='PT429'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(m)-'owner_id'-'request_key'-'source_job_id'-'asset_id' ORDER BY m.created_at DESC,m.id DESC),'[]'::jsonb) INTO v_rows
 FROM (SELECT * FROM public.editor_library_renders WHERE owner_id=actor AND expires_at>now() AND state<>'removed' AND private.editor_render_available(asset_id,source_job_id,r2_key)
  AND ((p_id IS NULL AND state='stored' AND NOT music_video_join) OR id=p_id) ORDER BY created_at DESC,id DESC LIMIT 100) m;
 RETURN jsonb_build_object('renders',v_rows);
END $$;
REVOKE ALL ON FUNCTION private.read_editor_library_renders(UUID) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.read_editor_library_renders(UUID) TO authenticated;

-- Admit the three pages to telemetry; preserve the previous allowlist.
DO $$
BEGIN
    IF to_regprocedure('public.telemetry_path_allowed_pre_0650(text)') IS NULL THEN
        ALTER FUNCTION public.telemetry_path_allowed(text) RENAME TO telemetry_path_allowed_pre_0650;
    END IF;
END $$;
CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT p_path IN ('/app/music/videos','/app/music/videos/new','/app/music/videos/:id')
        OR public.telemetry_path_allowed_pre_0650(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC, anon, authenticated, service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
