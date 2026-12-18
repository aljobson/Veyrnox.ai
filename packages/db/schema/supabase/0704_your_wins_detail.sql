-- PR B1 (ACCOUNT-WINS-CHARTS-DB-01 PASS 1 + PASS 2 + Pass 2 remediation):
-- Read-only detail RPC for /app/account/wins interactive charts.
-- Leaves public.read_your_wins byte-identical.
-- No new tables, no new writes, no client/table grant or RLS changes.
BEGIN;

SET LOCAL lock_timeout = '5s';

-- Clean-name & provenance precondition: refuse to overwrite or adopt any
-- pre-existing index or function not created by this migration.
DO $$
DECLARE
 v_marker CONSTANT TEXT := 'veyrnox:migration:0704_your_wins_detail';
 v_oid OID;
 v_desc TEXT;
BEGIN
 SELECT c.oid INTO v_oid
 FROM pg_class c
 JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND c.relname = 'project_document_versions_actor_created_wins_idx';
 IF v_oid IS NOT NULL THEN
  v_desc := obj_description(v_oid, 'pg_class');
  IF v_desc IS DISTINCT FROM v_marker THEN
   RAISE EXCEPTION 'PREEXISTING_OBJECT_COLLISION: index public.project_document_versions_actor_created_wins_idx is not owned by 0704';
  END IF;
 END IF;

 FOR v_oid IN
  SELECT p_oid FROM unnest(ARRAY[
   to_regprocedure('private.wins_canonical_timeline(jsonb)'),
   to_regprocedure('private.read_your_wins_detail(text)'),
   to_regprocedure('public.read_your_wins_detail(text)')
  ]) AS p_oid
  WHERE p_oid IS NOT NULL
 LOOP
  v_desc := obj_description(v_oid, 'pg_proc');
  IF v_desc IS DISTINCT FROM v_marker THEN
   RAISE EXCEPTION 'PREEXISTING_OBJECT_COLLISION: function % is not owned by 0704', v_oid::regprocedure;
  END IF;
 END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS project_document_versions_actor_created_wins_idx
 ON public.project_document_versions (actor_id, created_at)
 INCLUDE (project_id, revision);

COMMENT ON INDEX public.project_document_versions_actor_created_wins_idx
 IS 'veyrnox:migration:0704_your_wins_detail';

-- Canonicalize material playback fields of a v2/v3 project timeline so that:
-- - Unused media imports, display names, media labels, markers, folders, fonts,
--   cover, brief, editing_summary, equivalent lane renames, and v2->v3 schema-only
--   rewrites do not count as edits.
-- - Effective per-clip visibility (track hidden), audibility (track muted & solo),
--   visual/layer stacking order, and same-track transition pairing DO count.
-- Returns {"status": "excluded"|"empty"|"substantive"|"unsupported", "canonical": ...}.
CREATE OR REPLACE FUNCTION private.wins_canonical_timeline(p_doc JSONB)
RETURNS JSONB LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
 v_sv TEXT;
 v_tl JSONB;
 v_tlv TEXT;
 v_video JSONB;
 v_audio JSONB;
 v_text JSONB;
 v_media JSONB;
 v_has_clips BOOLEAN;
 v_any_solo BOOLEAN := false;
 v_invalid_track BOOLEAN := false;
BEGIN
 IF p_doc IS NULL OR jsonb_typeof(p_doc) <> 'object' THEN
  RETURN jsonb_build_object('status', 'unsupported');
 END IF;

 v_sv := p_doc->>'schema_version';
 IF v_sv IN ('1', '4') THEN
  RETURN jsonb_build_object('status', 'excluded');
 END IF;
 IF v_sv NOT IN ('2', '3') THEN
  RETURN jsonb_build_object('status', 'unsupported');
 END IF;

 v_tl := p_doc->'timeline';
 IF v_tl IS NULL OR jsonb_typeof(v_tl) = 'null' THEN
  RETURN jsonb_build_object('status', 'empty');
 END IF;
 IF jsonb_typeof(v_tl) <> 'object' THEN
  RETURN jsonb_build_object('status', 'unsupported');
 END IF;

 v_tlv := v_tl->>'schemaVersion';
 IF v_tlv NOT IN ('2', '3')
  OR jsonb_typeof(v_tl->'media') IS DISTINCT FROM 'object'
  OR jsonb_typeof(v_tl->'video') IS DISTINCT FROM 'array'
  OR jsonb_typeof(v_tl->'audio') IS DISTINCT FROM 'array'
  OR jsonb_typeof(v_tl->'text') IS DISTINCT FROM 'array' THEN
  RETURN jsonb_build_object('status', 'unsupported');
 END IF;

 IF v_tlv = '3' AND jsonb_typeof(v_tl->'tracks') IS DISTINCT FROM 'array' THEN
  RETURN jsonb_build_object('status', 'unsupported');
 END IF;

 v_has_clips := (jsonb_array_length(v_tl->'video') + jsonb_array_length(v_tl->'audio') + jsonb_array_length(v_tl->'text')) > 0;
 IF NOT v_has_clips THEN
  RETURN jsonb_build_object('status', 'empty');
 END IF;

 -- Validate v3 track links & compute whether any non-text track is soloed (editorSelection.mjs:88-91).
 IF v_tlv = '3' THEN
  SELECT coalesce(bool_or(coalesce((lane->>'solo')::boolean, false) AND coalesce(lane->>'kind', '') <> 'text'), false)
  INTO v_any_solo
  FROM jsonb_array_elements(v_tl->'tracks') lane
  WHERE jsonb_typeof(lane) = 'object';

  WITH track_ids AS (
   SELECT lane->>'id' AS id, lane->>'kind' AS kind
   FROM jsonb_array_elements(v_tl->'tracks') lane
   WHERE jsonb_typeof(lane) = 'object' AND jsonb_typeof(lane->'id') = 'string'
  )
  SELECT EXISTS (
   SELECT 1 FROM jsonb_array_elements(v_tl->'video') c
   WHERE NOT EXISTS (SELECT 1 FROM track_ids t WHERE t.id = c->>'trackId' AND t.kind = 'video')
  ) OR EXISTS (
   SELECT 1 FROM jsonb_array_elements(v_tl->'audio') c
   WHERE NOT EXISTS (SELECT 1 FROM track_ids t WHERE t.id = c->>'trackId' AND t.kind = 'audio')
  ) OR EXISTS (
   SELECT 1 FROM jsonb_array_elements(v_tl->'text') c
   WHERE NOT EXISTS (SELECT 1 FROM track_ids t WHERE t.id = c->>'trackId' AND t.kind = 'text')
  ) INTO v_invalid_track;

  IF v_invalid_track THEN
   RETURN jsonb_build_object('status', 'unsupported');
  END IF;
 END IF;

 -- Keep ONLY media entries actually referenced by video or audio clips (editorSequence.mjs:36).
 -- Strip display/organization fields (name, sourceName, folder, folderId, folder_id, attribution).
 WITH used_media_ids AS (
  SELECT DISTINCT c->>'mediaId' AS mid FROM jsonb_array_elements(v_tl->'video') c WHERE c ? 'mediaId'
  UNION
  SELECT DISTINCT c->>'mediaId' AS mid FROM jsonb_array_elements(v_tl->'audio') c WHERE c ? 'mediaId'
 )
 SELECT coalesce(jsonb_object_agg(
  m.key,
  jsonb_strip_nulls(jsonb_build_object(
   'kind', m.value->'kind',
   'frames', m.value->'frames',
   'hasAudio', coalesce(m.value->'hasAudio', 'false'::jsonb),
   'width', coalesce(m.value->'width', '0'::jsonb),
   'height', coalesce(m.value->'height', '0'::jsonb),
   'graphic', m.value->'graphic'
  ))
 ), '{}'::jsonb)
 INTO v_media
 FROM jsonb_each(v_tl->'media') m
 JOIN used_media_ids u ON u.mid = m.key
 WHERE jsonb_typeof(m.value) = 'object';

 -- Normalize video clips with effective visibility, audibility, visual layer order,
 -- and same-track transition predecessor relationship (editorSequenceRender.mjs:13-21).
 WITH tracks AS (
  SELECT
   lane->>'id' AS id,
   lane->>'kind' AS kind,
   (row_number() OVER (PARTITION BY lane->>'kind' ORDER BY ord) - 1)::integer AS kind_rank,
   NOT coalesce((lane->>'hidden')::boolean, false) AS visible,
   (NOT coalesce((lane->>'muted')::boolean, false) AND (NOT v_any_solo OR coalesce((lane->>'solo')::boolean, false))) AS audible
  FROM jsonb_array_elements(coalesce(v_tl->'tracks', '[]'::jsonb)) WITH ORDINALITY AS t(lane, ord)
  WHERE v_tlv = '3' AND jsonb_typeof(lane) = 'object'
 ),
 raw_v AS (
  SELECT
   ord,
   val,
   CASE
    WHEN v_tlv = '3' THEN coalesce((val->>'start')::numeric, 0)
    ELSE coalesce(sum((val->>'len')::numeric) OVER (ORDER BY ord ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
   END AS norm_start,
   coalesce((val->>'len')::numeric, 0) AS norm_len,
   CASE WHEN v_tlv = '3' THEN val->>'trackId' ELSE 'video-0' END AS eff_track_id,
   CASE WHEN v_tlv = '3' THEN tr.kind_rank ELSE 0 END AS lane_rank,
   CASE WHEN v_tlv = '3' THEN tr.visible ELSE true END AS eff_visible,
   CASE WHEN v_tlv = '3' THEN tr.audible ELSE true END AS eff_audible
  FROM jsonb_array_elements(v_tl->'video') WITH ORDINALITY AS c(val, ord)
  LEFT JOIN tracks tr ON v_tlv = '3' AND tr.id = val->>'trackId' AND tr.kind = 'video'
 ),
 ranked_v_lanes AS (
  SELECT eff_track_id, (dense_rank() OVER (ORDER BY lane_rank) - 1)::integer AS norm_layer
  FROM (SELECT DISTINCT eff_track_id, lane_rank FROM raw_v) d
 )
 SELECT coalesce(jsonb_agg(
  (rv.val - ARRAY['id', 'name', 'label', 'trackId', 'folderId', 'folder_id'])
  || jsonb_build_object(
   'start', rv.norm_start,
   'volume', coalesce(rv.val->'volume', '1'::jsonb),
   'transition', coalesce(rv.val->'transition', '0'::jsonb),
   'layer', rl.norm_layer,
   'visible', rv.eff_visible,
   'audible', rv.eff_audible,
   'has_transition_pred', (
    coalesce((rv.val->>'transition')::numeric, 0) > 0
    AND EXISTS (
     SELECT 1 FROM raw_v p
     WHERE p.eff_track_id = rv.eff_track_id
       AND p.norm_start + p.norm_len = rv.norm_start
    )
   )
  )
  ORDER BY rl.norm_layer, rv.norm_start, coalesce(rv.val->>'mediaId', ''), coalesce((rv.val->>'in')::numeric, 0), rv.norm_len, rv.ord
 ), '[]'::jsonb)
 INTO v_video
 FROM raw_v rv
 JOIN ranked_v_lanes rl ON rl.eff_track_id = rv.eff_track_id;

 -- Normalize audio clips with effective audibility (muted + solo).
 WITH tracks AS (
  SELECT
   lane->>'id' AS id,
   lane->>'kind' AS kind,
   (NOT coalesce((lane->>'muted')::boolean, false) AND (NOT v_any_solo OR coalesce((lane->>'solo')::boolean, false))) AS audible
  FROM jsonb_array_elements(coalesce(v_tl->'tracks', '[]'::jsonb)) lane
  WHERE v_tlv = '3' AND jsonb_typeof(lane) = 'object'
 )
 SELECT coalesce(jsonb_agg(
  (c.val - ARRAY['id', 'name', 'label', 'trackId', 'folderId', 'folder_id'])
  || jsonb_build_object(
   'start', coalesce(c.val->'start', '0'::jsonb),
   'volume', coalesce(c.val->'volume', '1'::jsonb),
   'audible', CASE WHEN v_tlv = '3' THEN tr.audible ELSE true END
  )
  ORDER BY coalesce((c.val->>'start')::numeric, 0), coalesce(c.val->>'mediaId', ''), coalesce((c.val->>'in')::numeric, 0), coalesce((c.val->>'len')::numeric, 0), c.ord
 ), '[]'::jsonb)
 INTO v_audio
 FROM jsonb_array_elements(v_tl->'audio') WITH ORDINALITY AS c(val, ord)
 LEFT JOIN tracks tr ON v_tlv = '3' AND tr.id = c.val->>'trackId' AND tr.kind = 'audio';

 -- Normalize text overlays with effective visibility and visual layer order.
 WITH tracks AS (
  SELECT
   lane->>'id' AS id,
   lane->>'kind' AS kind,
   (row_number() OVER (PARTITION BY lane->>'kind' ORDER BY ord) - 1)::integer AS kind_rank,
   NOT coalesce((lane->>'hidden')::boolean, false) AS visible
  FROM jsonb_array_elements(coalesce(v_tl->'tracks', '[]'::jsonb)) WITH ORDINALITY AS t(lane, ord)
  WHERE v_tlv = '3' AND jsonb_typeof(lane) = 'object'
 ),
 raw_t AS (
  SELECT
   c.ord,
   c.val,
   CASE WHEN v_tlv = '3' THEN c.val->>'trackId' ELSE 'text-0' END AS eff_track_id,
   CASE WHEN v_tlv = '3' THEN tr.kind_rank ELSE 0 END AS lane_rank,
   CASE WHEN v_tlv = '3' THEN tr.visible ELSE true END AS eff_visible
  FROM jsonb_array_elements(v_tl->'text') WITH ORDINALITY AS c(val, ord)
  LEFT JOIN tracks tr ON v_tlv = '3' AND tr.id = c.val->>'trackId' AND tr.kind = 'text'
 ),
 ranked_t_lanes AS (
  SELECT eff_track_id, (dense_rank() OVER (ORDER BY lane_rank) - 1)::integer AS norm_layer
  FROM (SELECT DISTINCT eff_track_id, lane_rank FROM raw_t) d
 )
 SELECT coalesce(jsonb_agg(
  (rt.val - ARRAY['id', 'name', 'label', 'trackId', 'folderId', 'folder_id'])
  || jsonb_build_object(
   'layer', rl.norm_layer,
   'visible', rt.eff_visible
  )
  ORDER BY rl.norm_layer, coalesce((rt.val->>'start')::numeric, 0), coalesce((rt.val->>'len')::numeric, 0), coalesce(rt.val->>'text', ''), rt.ord
 ), '[]'::jsonb)
 INTO v_text
 FROM raw_t rt
 JOIN ranked_t_lanes rl ON rl.eff_track_id = rt.eff_track_id;

 RETURN jsonb_build_object(
  'status', 'substantive',
  'canonical', jsonb_build_object(
   'fps', coalesce(v_tl->'fps', '30'::jsonb),
   'aspect', coalesce(v_tl->'aspect', '"source"'::jsonb),
   'background', coalesce(v_tl->'background', '"#000000"'::jsonb),
   'media', v_media,
   'video', v_video,
   'audio', v_audio,
   'text', v_text
  )
 );
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_parameter_value THEN
 RETURN jsonb_build_object('status', 'unsupported');
END $$;
REVOKE ALL ON FUNCTION private.wins_canonical_timeline(JSONB) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.wins_canonical_timeline(JSONB)
 IS 'veyrnox:migration:0704_your_wins_detail';

CREATE OR REPLACE FUNCTION private.read_your_wins_detail(p_auth_id TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_base JSONB;
 u public.users%ROWTYPE;
 v_actor_id UUID;
 v_as_of TIMESTAMPTZ := now();
 v_today DATE := (v_as_of AT TIME ZONE 'UTC')::date;
 v_window_start_date DATE := v_today - 29;
 v_window_start TIMESTAMPTZ := v_window_start_date::timestamp AT TIME ZONE 'UTC';
 v_week_start TIMESTAMPTZ := date_trunc('week', v_as_of AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 v_rev_limit CONSTANT INTEGER := 2000;
 v_daily JSONB;
 v_week_editing JSONB;
 v_all_editing JSONB;
 v_activity_streak JSONB;
 v_include_export_milestone BOOLEAN;
 v_earliest_export TIMESTAMPTZ;
 v_milestones JSONB;
 v_result JSONB;
BEGIN
 IF p_auth_id IS NULL OR length(btrim(p_auth_id)) = 0 THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END IF;

 -- Preserve public.read_your_wins exactly in the same statement snapshot.
 v_base := public.read_your_wins(p_auth_id);
 IF v_base IS NULL OR coalesce(v_base->>'ok', 'false') <> 'true' THEN
  RETURN v_base;
 END IF;

 SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id;
 IF NOT FOUND OR u.deleted_at IS NOT NULL OR u.auth_id IS DISTINCT FROM p_auth_id THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END IF;

 BEGIN
  v_actor_id := u.auth_id::uuid;
 EXCEPTION WHEN invalid_text_representation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END;
 IF v_actor_id IS NULL THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END IF;

 WITH
 date_grid AS (
  SELECT (v_window_start_date + gs)::date AS d
  FROM generate_series(0, 29) AS gs
 ),
 owned_jobs AS MATERIALIZED (
  SELECT j.id, j.model_id, j.state, j.deleted_at, j.inputs, j.created_at
  FROM public.jobs j
  WHERE j.user_id = u.id
 ),
 -- Mirror 0658:335-405 creations predicate verbatim.
 creations AS (
  SELECT (j.created_at AT TIME ZONE 'UTC')::date AS d
  FROM owned_jobs j
  WHERE j.deleted_at IS NULL
    AND j.state = 'STORED'
    AND NOT EXISTS (
     SELECT 1 FROM public.music_video_requests r
     WHERE r.join_job_id = j.id AND r.lip_sync_job_id IS NOT NULL
    )
    AND j.inputs->>'kind' IS DISTINCT FROM 'chat'
    AND j.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit'
    AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
    AND j.created_at <= v_as_of
    AND NOT EXISTS (SELECT 1 FROM public.music_video_shots s WHERE s.job_id = j.id)
 ),
 daily_creations AS (
  SELECT c.d, count(*)::integer AS cnt
  FROM creations c
  WHERE c.d >= v_window_start_date AND c.d <= v_today
  GROUP BY c.d
 ),
 -- Mirror 0658 spending predicate including prior-window chat jobs.
 entries AS MATERIALIZED (
  SELECT e.job_id, e.delta, e.reason, e.created_at
  FROM public.ledger_entries e
  WHERE e.user_id = u.id
 ),
 chat_jobs AS (
  SELECT e.job_id FROM entries e WHERE e.reason LIKE 'debit:chat%' AND e.job_id IS NOT NULL
  UNION
  SELECT j.id FROM owned_jobs j WHERE j.inputs->>'kind' = 'chat'
 ),
 daily_spending AS (
  SELECT (e.created_at AT TIME ZONE 'UTC')::date AS d, (-coalesce(sum(e.delta), 0))::bigint AS credits_net
  FROM entries e
  WHERE e.job_id IS NOT NULL
    AND e.created_at >= v_window_start
    AND e.created_at <= v_as_of
    AND NOT EXISTS (SELECT 1 FROM chat_jobs c WHERE c.job_id = e.job_id)
  GROUP BY (e.created_at AT TIME ZONE 'UTC')::date
 ),
 -- Editing exports: retained eligible STORED jobs (editor-server-render, clip-edit).
 -- Exclude local-only editor_library_renders and held outputs.
 export_jobs_raw AS MATERIALIZED (
  SELECT j.id, j.model_id, j.created_at, (j.created_at AT TIME ZONE 'UTC')::date AS req_date
  FROM owned_jobs j
  WHERE j.deleted_at IS NULL
    AND j.state = 'STORED'
    AND j.created_at <= v_as_of
    AND j.model_id IN ('editor-server-render', 'clip-edit')
 ),
 export_asset_stats AS (
  SELECT
   a.job_id,
   count(*) FILTER (WHERE a.mime_type = 'video/mp4' AND a.output_label IS NULL) AS primary_cnt,
   bool_or(
    a.mime_type = 'video/mp4' AND a.output_label IS NULL AND (
     a.held_at IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
    )
   ) AS any_held,
   min(a.created_at) FILTER (
    WHERE a.mime_type = 'video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL
      AND a.created_at <= v_as_of
      AND NOT EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
   ) AS uniq_asset_created_at,
   max(a.duration_ms) FILTER (
    WHERE a.mime_type = 'video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL
      AND a.duration_ms IS NOT NULL AND a.duration_ms > 0
      AND NOT EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
   ) AS uniq_asset_duration_ms
  FROM public.assets a
  JOIN export_jobs_raw ej ON ej.id = a.job_id
  GROUP BY a.job_id
 ),
 export_lib_evidence AS (
  SELECT
   elr.source_job_id AS job_id,
   elr.inspected_at,
   elr.seconds,
   a.duration_ms AS linked_asset_duration_ms,
   (
    a.held_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = elr.r2_key AND eh.released_at IS NULL)
   ) AS lib_held
  FROM public.editor_library_renders elr
  JOIN export_jobs_raw ej ON ej.id = elr.source_job_id
  JOIN public.assets a ON a.id = elr.asset_id AND a.job_id = ej.id
   AND a.mime_type = 'video/mp4' AND a.output_label IS NULL
  WHERE ej.model_id = 'editor-server-render'
    AND elr.owner_id = v_actor_id
    AND elr.state = 'stored'
    AND elr.inspected_at IS NOT NULL
    AND elr.inspected_at <= v_as_of
 ),
 export_jobs AS MATERIALIZED (
  SELECT
   ej.id,
   ej.created_at,
   ej.req_date,
   CASE
    WHEN ej.model_id = 'editor-server-render' AND ele.job_id IS NOT NULL THEN ele.inspected_at
    WHEN eas.primary_cnt = 1 THEN eas.uniq_asset_created_at
    ELSE NULL
   END AS completed_at,
   CASE
    WHEN ej.model_id = 'editor-server-render' AND ele.job_id IS NOT NULL THEN
     CASE
      WHEN ele.linked_asset_duration_ms IS NOT NULL AND ele.linked_asset_duration_ms > 0 THEN ele.linked_asset_duration_ms::bigint
      WHEN ele.seconds IS NOT NULL AND ele.seconds > 0 AND ele.seconds <= 600 THEN round(ele.seconds * 1000)::bigint
      ELSE NULL
     END
    WHEN eas.primary_cnt = 1 AND eas.uniq_asset_created_at IS NOT NULL THEN
     CASE
      WHEN eas.uniq_asset_duration_ms IS NOT NULL AND eas.uniq_asset_duration_ms > 0 THEN eas.uniq_asset_duration_ms::bigint
      ELSE NULL
     END
    ELSE NULL
   END AS duration_ms
  FROM export_jobs_raw ej
  LEFT JOIN export_asset_stats eas ON eas.job_id = ej.id
  LEFT JOIN export_lib_evidence ele ON ele.job_id = ej.id
  WHERE NOT coalesce(eas.any_held, false)
    AND NOT coalesce(ele.lib_held, false)
 ),
 export_dated AS (
  SELECT
   (ej.completed_at AT TIME ZONE 'UTC')::date AS d,
   count(*)::integer AS cnt,
   CASE WHEN bool_and(ej.duration_ms IS NOT NULL) THEN coalesce(sum(ej.duration_ms), 0)::bigint ELSE NULL END AS total_ms
  FROM export_jobs ej
  WHERE ej.completed_at IS NOT NULL
    AND (ej.completed_at AT TIME ZONE 'UTC')::date >= v_window_start_date
    AND (ej.completed_at AT TIME ZONE 'UTC')::date <= v_today
  GROUP BY (ej.completed_at AT TIME ZONE 'UTC')::date
 ),
 export_undated AS MATERIALIZED (
  SELECT ej.created_at, ej.req_date
  FROM export_jobs ej
  WHERE ej.completed_at IS NULL
 ),
 export_summary AS (
  SELECT
   count(*)::integer AS all_cnt,
   CASE WHEN count(*) = 0 THEN 0::bigint
        WHEN bool_and(ej.duration_ms IS NOT NULL) THEN coalesce(sum(ej.duration_ms), 0)::bigint
        ELSE NULL END AS all_ms,
   min(ej.completed_at) AS earliest_completed_at,
   EXISTS (SELECT 1 FROM export_undated) AS any_undated,
   count(*) FILTER (WHERE ej.completed_at >= v_week_start)::integer AS week_dated_cnt,
   CASE
    WHEN count(*) FILTER (WHERE ej.completed_at >= v_week_start) = 0 THEN 0::bigint
    WHEN bool_and(ej.duration_ms IS NOT NULL) FILTER (WHERE ej.completed_at >= v_week_start)
     THEN coalesce(sum(ej.duration_ms) FILTER (WHERE ej.completed_at >= v_week_start), 0)::bigint
    ELSE NULL
   END AS week_dated_ms
  FROM export_jobs ej
 ),
 -- Pro Editor material project edits in the 30-day window (bounded by v_rev_limit + 1).
 candidate_revs AS MATERIALIZED (
  SELECT v.project_id, v.revision, v.created_at
  FROM public.project_document_versions v
  WHERE v.actor_id = v_actor_id
    AND v.created_at >= v_window_start
    AND v.created_at <= v_as_of
  ORDER BY v.created_at ASC, v.project_id ASC, v.revision ASC
  LIMIT v_rev_limit + 1
 ),
 rev_overflow AS (
  SELECT (count(*) > v_rev_limit) AS overflowed FROM candidate_revs
 ),
 distinct_candidate_projects AS (
  SELECT DISTINCT cr.project_id FROM candidate_revs cr
 ),
 -- Explicit 0135:90-105 read access check for verified actor (service definer cannot rely on auth.uid()).
 accessible_projects AS MATERIALIZED (
  SELECT p.id AS project_id
  FROM distinct_candidate_projects cp
  JOIN public.projects p ON p.id = cp.project_id AND p.deleted_at IS NULL
  JOIN public.workspaces w ON w.id = p.workspace_id AND w.deleted_at IS NULL
  JOIN public.organisations o ON o.id = w.organisation_id AND o.deleted_at IS NULL
  JOIN public.organisation_members om ON om.organisation_id = o.id AND om.user_id = v_actor_id AND om.role <> 'BILLING'
  LEFT JOIN public.workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = v_actor_id
  LEFT JOIN public.project_members pm ON pm.project_id = p.id AND pm.user_id = v_actor_id
  WHERE (
   CASE
    WHEN (CASE WHEN om.role IN ('OWNER', 'ADMIN') THEN om.role ELSE coalesce(wm.role, om.role) END) IN ('OWNER', 'ADMIN')
     THEN (CASE WHEN om.role IN ('OWNER', 'ADMIN') THEN om.role ELSE coalesce(wm.role, om.role) END)
    ELSE coalesce(pm.role, CASE WHEN om.role IN ('OWNER', 'ADMIN') THEN om.role ELSE coalesce(wm.role, om.role) END)
   END
  ) IS NOT NULL
 ),
 -- Join previous revision by PK (project_id, revision - 1) across all actors and dates.
 evaluated_revs AS MATERIALIZED (
  SELECT
   cur.project_id,
   cur.revision,
   (cur.created_at AT TIME ZONE 'UTC')::date AS d,
   cur.created_at,
   private.wins_canonical_timeline(cur.document) AS cur_state,
   CASE WHEN cur.revision > 1 THEN private.wins_canonical_timeline(prev.document) END AS prev_state,
   (cur.revision > 1 AND prev.revision IS NULL) AS missing_prev
  FROM candidate_revs cr
  JOIN accessible_projects ap ON ap.project_id = cr.project_id
  JOIN public.project_document_versions cur ON cur.project_id = cr.project_id AND cur.revision = cr.revision
  LEFT JOIN public.project_document_versions prev ON prev.project_id = cr.project_id AND prev.revision = cr.revision - 1
  WHERE NOT (SELECT overflowed FROM rev_overflow)
 ),
 classified_revs AS MATERIALIZED (
  SELECT
   er.project_id,
   er.d,
   er.created_at,
   CASE
    WHEN er.cur_state->>'status' = 'excluded' THEN 'excluded'
    WHEN er.cur_state->>'status' = 'unsupported' THEN 'unknown'
    WHEN er.missing_prev THEN 'unknown'
    WHEN er.revision > 1 AND er.prev_state->>'status' = 'unsupported' THEN 'unknown'
    WHEN er.cur_state->>'status' = 'empty' THEN
     CASE WHEN er.revision > 1 AND er.prev_state->>'status' = 'substantive' THEN 'material' ELSE 'noop' END
    WHEN er.cur_state->>'status' = 'substantive' THEN
     CASE
      WHEN er.revision = 1 OR er.prev_state->>'status' IN ('excluded', 'empty') THEN 'material'
      WHEN (er.cur_state->'canonical') IS DISTINCT FROM (er.prev_state->'canonical') THEN 'material'
      ELSE 'noop'
     END
    ELSE 'unknown'
   END AS verdict
  FROM evaluated_revs er
 ),
 daily_projects AS (
  SELECT
   cr.d,
   bool_or(cr.verdict = 'unknown') AS any_unknown,
   count(DISTINCT cr.project_id) FILTER (WHERE cr.verdict = 'material')::integer AS cnt
  FROM classified_revs cr
  GROUP BY cr.d
 ),
 week_projects AS (
  SELECT
   ((SELECT overflowed FROM rev_overflow) OR coalesce(bool_or(cr.verdict = 'unknown'), false)) AS is_unknown,
   count(DISTINCT cr.project_id) FILTER (WHERE cr.verdict = 'material')::integer AS cnt
  FROM classified_revs cr
  WHERE cr.created_at >= v_week_start
 ),
 daily_joined AS MATERIALIZED (
  SELECT
   dg.d,
   coalesce(dc.cnt, 0)::integer AS creations,
   coalesce(ds.credits_net, 0)::bigint AS credits_net,
   CASE
    WHEN (SELECT overflowed FROM rev_overflow) OR coalesce(dp.any_unknown, false) THEN NULL
    ELSE coalesce(dp.cnt, 0)::integer
   END AS projects_edited,
   CASE
    WHEN EXISTS (SELECT 1 FROM export_undated eu WHERE eu.req_date <= dg.d) THEN NULL
    ELSE coalesce(ed.cnt, 0)::integer
   END AS exports_rendered,
   CASE
    WHEN EXISTS (SELECT 1 FROM export_undated eu WHERE eu.req_date <= dg.d) THEN NULL
    WHEN ed.d IS NULL THEN 0::bigint
    ELSE ed.total_ms
   END AS exported_ms
  FROM date_grid dg
  LEFT JOIN daily_creations dc ON dc.d = dg.d
  LEFT JOIN daily_spending ds ON ds.d = dg.d
  LEFT JOIN daily_projects dp ON dp.d = dg.d
  LEFT JOIN export_dated ed ON ed.d = dg.d
 ),
 activity_days AS (
  SELECT
   dj.d,
   CASE
    WHEN dj.creations > 0 OR coalesce(dj.projects_edited, 0) > 0 OR coalesce(dj.exports_rendered, 0) > 0 THEN true
    WHEN dj.projects_edited IS NOT NULL AND dj.exports_rendered IS NOT NULL THEN false
    ELSE NULL
   END AS active
  FROM daily_joined dj
 ),
 active_runs AS (
  SELECT
   ad.d,
   ad.d - (row_number() OVER (ORDER BY ad.d))::integer AS grp
  FROM activity_days ad
  WHERE ad.active IS TRUE
 ),
 active_run_stats AS (
  SELECT min(d) AS start_d, max(d) AS end_d, count(*)::integer AS n
  FROM active_runs
  GROUP BY grp
 ),
 activity_summary AS (
  SELECT
   CASE
    WHEN EXISTS (SELECT 1 FROM activity_days WHERE active IS NULL) THEN NULL
    ELSE jsonb_build_object(
     'current', coalesce((SELECT n FROM active_run_stats WHERE end_d IN (v_today, v_today - 1) ORDER BY end_d DESC LIMIT 1), 0),
     'best_30d', coalesce((SELECT max(n) FROM active_run_stats), 0),
     'window_days', 30
    )
   END AS streak_obj
 )
 SELECT
  (SELECT jsonb_agg(
   jsonb_build_object(
    'date', to_char(dj.d, 'YYYY-MM-DD'),
    'creations', dj.creations,
    'credits_net', dj.credits_net,
    'editing', jsonb_build_object(
     'projects_edited', dj.projects_edited,
     'exports_rendered', dj.exports_rendered,
     'exported_ms', dj.exported_ms,
     'pauses_trimmed_ms', NULL
    )
   ) ORDER BY dj.d ASC
  ) FROM daily_joined dj),
  jsonb_build_object(
   'projects_edited', CASE WHEN (SELECT is_unknown FROM week_projects) THEN NULL ELSE (SELECT cnt FROM week_projects) END,
   'exports_rendered', CASE WHEN (SELECT any_undated FROM export_summary) THEN NULL ELSE (SELECT week_dated_cnt FROM export_summary) END,
   'exported_ms', CASE WHEN (SELECT any_undated FROM export_summary) THEN NULL ELSE (SELECT week_dated_ms FROM export_summary) END,
   'pauses_trimmed_ms', NULL,
   'coverage', jsonb_build_object('exports_since', NULL)
  ),
  jsonb_build_object(
   'projects_edited', NULL,
   'exports_rendered', (SELECT all_cnt FROM export_summary),
   'exported_ms', (SELECT all_ms FROM export_summary),
   'pauses_trimmed_ms', NULL,
   'coverage', jsonb_build_object('exports_since', NULL)
  ),
  (SELECT streak_obj FROM activity_summary),
  NOT EXISTS (
   SELECT 1 FROM export_undated eu
   WHERE (SELECT earliest_completed_at FROM export_summary) IS NULL
      OR eu.created_at <= (SELECT earliest_completed_at FROM export_summary)
  ),
  (SELECT earliest_completed_at FROM export_summary)
 INTO v_daily, v_week_editing, v_all_editing, v_activity_streak, v_include_export_milestone, v_earliest_export;

 v_milestones := coalesce(v_base->'milestones', '[]'::jsonb);
 IF v_include_export_milestone THEN
  v_milestones := v_milestones || jsonb_build_array(
   jsonb_build_object(
    'key', 'first_edited_export',
    'reached_at', v_earliest_export,
    'progress', CASE WHEN v_earliest_export IS NOT NULL THEN 1 ELSE 0 END,
    'target', 1
   )
  );
 END IF;

 v_result := v_base
  || jsonb_build_object(
   'as_of', v_as_of,
   'daily', v_daily,
   'week', coalesce(v_base->'week', '{}'::jsonb) || jsonb_build_object('editing', v_week_editing),
   'all', coalesce(v_base->'all', '{}'::jsonb) || jsonb_build_object('editing', v_all_editing),
   'milestones', v_milestones
  );

 IF v_activity_streak IS NOT NULL THEN
  v_result := v_result || jsonb_build_object('activity_streak', v_activity_streak);
 END IF;

 RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role;
COMMENT ON FUNCTION private.read_your_wins_detail(TEXT)
 IS 'veyrnox:migration:0704_your_wins_detail';

CREATE OR REPLACE FUNCTION public.read_your_wins_detail(p_auth_id TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT private.read_your_wins_detail(p_auth_id);
$$;

REVOKE ALL ON FUNCTION public.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_your_wins_detail(TEXT) TO service_role;
COMMENT ON FUNCTION public.read_your_wins_detail(TEXT)
 IS 'veyrnox:migration:0704_your_wins_detail';

COMMIT;
