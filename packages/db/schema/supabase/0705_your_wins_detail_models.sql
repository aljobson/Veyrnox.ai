-- PR B2a (WINS-B2A PASS 2):
-- Extend private.read_your_wins_detail(text) with week.by_model and all.by_model
-- (per-model creation counts and signed credits_net).
-- Leaves public.read_your_wins, public.read_your_wins_detail wrapper, daily, editing,
-- milestones, activity_streak, tables, grants, indexes, and RLS unchanged.
-- Time saved (pauses_trimmed_ms) stays NULL. No USD or supplier/provider fields.
BEGIN;

SET LOCAL lock_timeout = '5s';

-- Hard predecessor & self-replay guard: verify existence, provenance marker,
-- exact body SHA-256, execution attributes, owner, and effective grants on both
-- private.read_your_wins_detail(text) (matching 0704 or self 0705) and the
-- unchanged public.read_your_wins_detail(text) wrapper (matching 0704).
DO $$
DECLARE
 v_pred CONSTANT TEXT := 'veyrnox:migration:0704_your_wins_detail';
 v_self CONSTANT TEXT := 'veyrnox:migration:0705_your_wins_detail_models';
 v_priv_0704_sha256 CONSTANT TEXT := '94259c907a0613b53a6f2246d2da949b04c3c1f4927f87a84e2bc95b3f7205b4';
 v_priv_0705_sha256 CONSTANT TEXT := '78a7652c5fe22d8feb1d05f8e95be4b3abebce839677de93d4d597ed167dd66b';
 v_pub_0704_sha256  CONSTANT TEXT := 'f154068ff333df25bdd56beb7e733f0b4e72a207c3b7220fc6f61c2004df88bd';
 v_expected_owner OID := (SELECT oid FROM pg_roles WHERE rolname = current_user);
 v_service_role OID := to_regrole('service_role');
 v_priv OID := to_regprocedure('private.read_your_wins_detail(text)');
 v_pub OID := to_regprocedure('public.read_your_wins_detail(text)');
 v_priv_desc TEXT;
 v_pub_desc TEXT;
 v_expected_priv_sha256 TEXT;
 v_priv_rec RECORD;
 v_pub_rec RECORD;
BEGIN
 IF v_service_role IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: service_role does not exist';
 END IF;

 IF v_priv IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) is missing (expected 0704)';
 END IF;
 v_priv_desc := obj_description(v_priv, 'pg_proc');
 IF v_priv_desc = v_pred THEN
  v_expected_priv_sha256 := v_priv_0704_sha256;
 ELSIF v_priv_desc = v_self THEN
  v_expected_priv_sha256 := v_priv_0705_sha256;
 ELSE
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) has unexpected marker %', coalesce(v_priv_desc, '<none>');
 END IF;

 SELECT l.lanname, p.prokind, p.prorettype, p.proretset, p.provolatile, p.prosecdef, p.proisstrict,
        p.proconfig, p.proowner, p.proacl,
        encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256
   INTO v_priv_rec
   FROM pg_proc p
   JOIN pg_language l ON l.oid = p.prolang
  WHERE p.oid = v_priv;

 IF v_priv_rec.prosrc_sha256 IS DISTINCT FROM v_expected_priv_sha256 THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) body drifted (got %, expected %)', v_priv_rec.prosrc_sha256, v_expected_priv_sha256;
 END IF;
 IF v_priv_rec.lanname IS DISTINCT FROM 'plpgsql'
  OR v_priv_rec.prokind IS DISTINCT FROM 'f'
  OR v_priv_rec.prorettype IS DISTINCT FROM 'jsonb'::regtype
  OR v_priv_rec.proretset IS DISTINCT FROM false
  OR v_priv_rec.provolatile IS DISTINCT FROM 's'
  OR v_priv_rec.prosecdef IS DISTINCT FROM true
  OR v_priv_rec.proisstrict IS DISTINCT FROM false
  OR v_priv_rec.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) execution attributes drifted';
 END IF;
 IF v_priv_rec.proowner IS DISTINCT FROM v_expected_owner THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) owner drifted (got %, expected %)', v_priv_rec.proowner::regrole, current_user;
 END IF;
 IF v_priv_rec.proacl IS NULL
  OR NOT EXISTS (
   SELECT 1 FROM aclexplode(v_priv_rec.proacl)
    WHERE grantee = v_service_role AND privilege_type = 'EXECUTE' AND NOT is_grantable
  )
  OR EXISTS (
   SELECT 1 FROM aclexplode(v_priv_rec.proacl)
    WHERE grantee NOT IN (v_priv_rec.proowner, v_service_role)
       OR privilege_type <> 'EXECUTE'
       OR is_grantable
  ) THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) grants drifted (%)', coalesce(v_priv_rec.proacl::text, '<default>');
 END IF;

 IF v_pub IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) is missing (expected 0704)';
 END IF;
 v_pub_desc := obj_description(v_pub, 'pg_proc');
 IF v_pub_desc IS DISTINCT FROM v_pred THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) has unexpected marker %', coalesce(v_pub_desc, '<none>');
 END IF;

 SELECT l.lanname, p.prokind, p.prorettype, p.proretset, p.provolatile, p.prosecdef, p.proisstrict,
        p.proconfig, p.proowner, p.proacl,
        encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256
   INTO v_pub_rec
   FROM pg_proc p
   JOIN pg_language l ON l.oid = p.prolang
  WHERE p.oid = v_pub;

 IF v_pub_rec.prosrc_sha256 IS DISTINCT FROM v_pub_0704_sha256 THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) body drifted (got %, expected %)', v_pub_rec.prosrc_sha256, v_pub_0704_sha256;
 END IF;
 IF v_pub_rec.lanname IS DISTINCT FROM 'sql'
  OR v_pub_rec.prokind IS DISTINCT FROM 'f'
  OR v_pub_rec.prorettype IS DISTINCT FROM 'jsonb'::regtype
  OR v_pub_rec.proretset IS DISTINCT FROM false
  OR v_pub_rec.provolatile IS DISTINCT FROM 's'
  OR v_pub_rec.prosecdef IS DISTINCT FROM false
  OR v_pub_rec.proisstrict IS DISTINCT FROM false
  OR v_pub_rec.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) execution attributes drifted';
 END IF;
 IF v_pub_rec.proowner IS DISTINCT FROM v_expected_owner THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) owner drifted (got %, expected %)', v_pub_rec.proowner::regrole, current_user;
 END IF;
 IF v_pub_rec.proacl IS NULL
  OR NOT EXISTS (
   SELECT 1 FROM aclexplode(v_pub_rec.proacl)
    WHERE grantee = v_service_role AND privilege_type = 'EXECUTE' AND NOT is_grantable
  )
  OR EXISTS (
   SELECT 1 FROM aclexplode(v_pub_rec.proacl)
    WHERE grantee NOT IN (v_pub_rec.proowner, v_service_role)
       OR privilege_type <> 'EXECUTE'
       OR is_grantable
  ) THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) grants drifted (%)', coalesce(v_pub_rec.proacl::text, '<default>');
 END IF;
END $$;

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
 v_week_by_model JSONB;
 v_all_by_model JSONB;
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
 -- Mirror 0658:335-405 / 0704:349-364 creations predicate verbatim.
 creations AS MATERIALIZED (
  SELECT
   j.id,
   j.model_id,
   j.created_at,
   (j.created_at AT TIME ZONE 'UTC')::date AS d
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
 chat_jobs AS MATERIALIZED (
  SELECT e.job_id FROM entries e WHERE e.reason LIKE 'debit:chat%' AND e.job_id IS NOT NULL
  UNION
  SELECT j.id FROM owned_jobs j WHERE j.inputs->>'kind' = 'chat'
 ),
 spending_entries AS MATERIALIZED (
  SELECT e.job_id, e.delta, e.created_at
  FROM entries e
  WHERE e.job_id IS NOT NULL
    AND e.created_at <= v_as_of
    AND NOT EXISTS (SELECT 1 FROM chat_jobs c WHERE c.job_id = e.job_id)
 ),
 daily_spending AS (
  SELECT (e.created_at AT TIME ZONE 'UTC')::date AS d, (-coalesce(sum(e.delta), 0))::bigint AS credits_net
  FROM spending_entries e
  WHERE e.created_at >= v_window_start
  GROUP BY (e.created_at AT TIME ZONE 'UTC')::date
 ),
 -- Explicit reviewed public model allowlist (lib/publicCatalog.js + lib/privateModelIds.js).
 -- Excludes dark/private/internal rows (ace-step-loop, seedance-2.0-photo-kie, seedance-2.5-edit,
 -- seedance-2.5-extend, mureka-audio-upload, elevenlabs-scribe-v2, chat-*, editor-ai-edit-*, 'other').
 -- Unknown, hidden, ambiguous, reserved, or unmapped values route to Other ('other' / 'Other models').
 public_model_allowlist(public_id, fallback_name, fallback_kind) AS (
  VALUES
   -- Audio (audio-to-audio, text-to-audio, text-to-speech)
   ('ace-step', 'ACE-Step (music/SFX)', 'audio'),
   ('ace-step-1.5', 'ACE-Step 1.5 (music)', 'audio'),
   ('ace-step-add-section', 'ACE-Step Add Section', 'audio'),
   ('ace-step-extend', 'ACE-Step Tail Extend', 'audio'),
   ('ace-step-replace-section', 'ACE-Step Replace Section', 'audio'),
   ('demucs-stems', 'Demucs vocals and instruments (up to 120s)', 'audio'),
   ('elevenlabs-dialogue', 'ElevenLabs Dialogue v3 (up to 4 voices)', 'audio'),
   ('elevenlabs-dialogue-kie', 'ElevenLabs Dialogue v3', 'audio'),
   ('elevenlabs-sfx-v2', 'ElevenLabs Sound Effects v2', 'audio'),
   ('elevenlabs-tts-turbo', 'ElevenLabs TTS Turbo 2.5 (speech)', 'audio'),
   ('elevenlabs-tts-turbo-kie', 'ElevenLabs TTS Turbo 2.5', 'audio'),
   ('inworld-tts', 'Inworld TTS (speech)', 'audio'),
   ('minimax-speech-2.6-hd', 'MiniMax Speech 2.6 HD (speech)', 'audio'),
   ('mmaudio-v2', 'MMAudio v2 (sound effects)', 'audio'),
   ('mureka-stems-v3', 'Mureka Vocals + Instrumental Stems', 'audio'),
   ('mureka-track-add-v8', 'Mureka v8 Matching Track', 'audio'),
   ('qwen-3-tts-voice-design', 'Qwen 3 TTS Voice Design (describe the voice)', 'audio'),
   ('qwen3-tts', 'Qwen3 TTS', 'audio'),
   ('sam-audio-target-stem', 'SAM Audio Target + Residual', 'audio'),
   ('stable-audio-3-cover', 'Stable Audio 3 Small Cover', 'audio'),
   ('stable-audio-3-mashup', 'Stable Audio 3 Small Mashup', 'audio'),
   ('stable-audio-3-sample', 'Stable Audio 3 Small Sample', 'audio'),
   ('suno-sounds', 'Suno Sound Effects', 'audio'),
   ('verified-voice-tts', 'Verified Voice TTS', 'audio'),
   ('zonos2-voice-clone', 'Zonos2 Voice Clone', 'audio'),
   -- Image (image-to-image, text-to-image)
   ('background-remove-fast', 'Background Removal Fast', 'image'),
   ('bria-bg-remove', 'Bria Background Removal', 'image'),
   ('bria-expand', 'Bria Expand', 'image'),
   ('face-age', 'Age modify', 'image'),
   ('face-costume', 'Costumes', 'image'),
   ('face-enhance', 'Face enhancement', 'image'),
   ('face-makeup', 'Digital makeup', 'image'),
   ('face-relight', 'Relight (image)', 'image'),
   ('face-retouch', 'Skin retouch', 'image'),
   ('flux-2-pro', 'Flux.2 [pro]', 'image'),
   ('flux-2-pro-1k-kie', 'Flux.2 Pro 1K', 'image'),
   ('nano-banana', 'Nano Banana / Pro', 'image'),
   ('nano-banana-kie', 'Nano Banana', 'image'),
   ('nano-banana-pro', 'Nano Banana Pro', 'image'),
   ('nano-banana-pro-edit', 'Nano Banana Pro Edit', 'image'),
   ('nano-banana-pro-edit-grsai', 'Nano Banana Pro Edit Lite', 'image'),
   ('nano-banana-pro-grsai', 'Nano Banana Pro', 'image'),
   ('nano-banana-pro-kie', 'Nano Banana Pro', 'image'),
   ('sana-1.5-4.8b', 'Sana v1.5 4.8B', 'image'),
   ('seedream-4', 'Seedream v4', 'image'),
   ('seedream-4.5-kie', 'Seedream 4.5', 'image'),
   ('seedream-5-flash-kie', 'Seedream 5 Flash', 'image'),
   ('topaz-upscale', 'Topaz Upscale 2x (up to 6 MP)', 'image'),
   ('upscale-2x-clean', 'Upscale 2x Clean', 'image'),
   ('upscale-pro', 'Upscale Pro', 'image'),
   -- Video (image-to-video, text-to-video, video-to-video, plus aliased public offers)
   ('auto-short-32s', 'Auto Short (32s)', 'video'),
   ('catalog-template', 'Template Effect', 'video'),
   ('clip-edit', 'Clip Editor (trim, join, add audio; up to 60s)', 'video'),
   ('editor-server-render', 'Editor server render', 'video'),
   ('hailuo-02-kie', 'MiniMax Hailuo 02', 'video'),
   ('kling-2.6-pro', 'Kling 2.6 Pro', 'video'),
   ('kling-2.6-pro-kie', 'Kling 2.6 Pro', 'video'),
   ('kling-3.0-i2v', 'Kling 3.0 (image-to-video)', 'video'),
   ('kling-3.0-i2v-720p-kie', 'Kling 3.0 Standard I2V', 'video'),
   ('kling-3.0-i2v-kie', 'Kling 3.0 Pro I2V', 'video'),
   ('kling-3.0-standard-i2v', 'Kling 3.0 Standard · I2V', 'video'),
   ('kling-3.0-standard-t2v', 'Kling 3.0 Standard (text-to-video)', 'video'),
   ('kling-avatar-v2', 'Kling AI Avatar v2 (photo + speech, up to 10s)', 'video'),
   ('kling-o1-reference', 'Kling O1 · Reference', 'video'),
   ('latentsync', 'LatentSync lip sync (video + speech, up to 40s)', 'video'),
   ('magi-2', 'MAGI-2', 'video'),
   ('minimax-hailuo-02', 'MiniMax Hailuo 02', 'video'),
   ('mmaudio-v2-video', 'MMAudio v2 (video to audio, up to 8s)', 'video'),
   ('seedance-1.0-pro-fast-byteplus', 'Seedance 1.0 Pro Fast', 'video'),
   ('seedance-2.0-byteplus', 'Seedance 2.0', 'video'),
   ('seedance-2.0-fast', 'Seedance 2.0 (Fast)', 'video'),
   ('seedance-2.0-fast-byteplus', 'Seedance 2.0 Fast', 'video'),
   ('seedance-2.0-mini-byteplus', 'Seedance 2.0 Mini', 'video'),
   ('seedance-2.0-mini-kie', 'Seedance 2.0 Mini', 'video'),
   ('seedance-2.0-reference', 'Seedance 2.0 · Reference', 'video'),
   ('seedance-2.0-reference-kie', 'Seedance 2.0 · Reference', 'video'),
   ('seedance-2.5-byteplus', 'Seedance 2.5', 'video'),
   ('swap-quick', 'Swap · Quick', 'video'),
   ('swap-recast', 'Swap · Pro', 'video'),
   ('topaz-upscale-video', 'Topaz Video Upscale 2x (up to 10s)', 'video'),
   ('veo-3.1', 'Veo 3.1 (4s)', 'video'),
   ('veo-3.1-fast', 'Veo 3.1 Fast (4s)', 'video'),
   ('veo-3.1-fast-kie', 'Veo 3.1 Fast (8s)', 'video'),
   ('veo-3.1-kie', 'Veo 3.1 (8s)', 'video'),
   ('veo-3.1-lite-kie', 'Veo 3.1 Lite (8s)', 'video'),
   ('video-agent', 'Video agent (plan, approve, produce)', 'video'),
   ('wan-2.5', 'Wan 2.5 / 2.6', 'video'),
   ('wan-2.5-kie', 'Wan 2.5', 'video'),
   ('wan-2.6-flash-i2v-kie', 'Wan 2.6 Flash I2V', 'video')
 ),
 -- Resolve allowlisted catalog metadata with wholesale supplier suffix stripping (lib/publicCatalog.js:41-47)
 -- and 0658:353-354 modality classification.
 public_model_meta AS (
  SELECT
   a.public_id,
   coalesce(
    nullif(
     btrim(
      regexp_replace(
       regexp_replace(
        regexp_replace(coalesce(m.name, ''), '\s*\([^)]*\m(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\M[^)]*\)', '', 'gi'),
        '\s*(?:[·—-]|\mvia\M|\mthrough\M)\s*(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\M.*$',
        '',
        'i'
       ),
       '\s{2,}',
       ' ',
       'g'
      )
     ),
     ''
    ),
    nullif(btrim(a.fallback_name), ''),
    a.public_id
   ) AS label,
   CASE
    WHEN m.modality LIKE '%-image' THEN 'image'
    WHEN m.modality LIKE '%-video' THEN 'video'
    WHEN m.modality IN ('audio', 'text-to-speech', 'text-to-audio', 'audio-to-audio') THEN 'audio'
    WHEN m.id IS NULL THEN a.fallback_kind
    ELSE 'other'
   END AS kind
  FROM public_model_allowlist a
  LEFT JOIN public.model_catalog m ON m.id = a.public_id
 ),
 -- Stream 1: eligible creations mapped through lib/privateModelIds.js aliases BEFORE grouping/ranking.
 creation_by_model_raw AS (
  SELECT
   rng.range_name,
   coalesce(pm.public_id, 'other') AS model_id,
   coalesce(pm.label, 'Other models') AS name,
   coalesce(pm.kind, 'other') AS kind,
   count(*)::integer AS creations
  FROM creations c
  CROSS JOIN (VALUES ('week', v_week_start), ('all', '-infinity'::timestamptz)) AS rng(range_name, since_ts)
  LEFT JOIN public_model_meta pm ON pm.public_id = (
   CASE c.model_id
    WHEN 'kling-o1-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-o1-swap-crun-1080' THEN 'kling-o1-reference'
    WHEN 'kling-v3-omni-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-v4-swap-crun' THEN 'kling-o1-reference'
    WHEN 'crun-catalog-kling-template' THEN 'catalog-template'
    WHEN 'crun-catalog-seedance-template' THEN 'catalog-template'
    WHEN 'crun-catalog-vidu-template' THEN 'catalog-template'
    ELSE c.model_id
   END
  )
  WHERE c.created_at >= rng.since_ts
  GROUP BY rng.range_name, coalesce(pm.public_id, 'other'), coalesce(pm.label, 'Other models'), coalesce(pm.kind, 'other')
 ),
 -- Stream 2: owned job-linked ledger spending (LEFT JOIN owned_jobs ONLY; missing/foreign jobs -> Other).
 spending_by_model_raw AS (
  SELECT
   rng.range_name,
   coalesce(pm.public_id, 'other') AS model_id,
   coalesce(pm.label, 'Other models') AS name,
   coalesce(pm.kind, 'other') AS kind,
   (-coalesce(sum(e.delta), 0))::bigint AS credits_net
  FROM spending_entries e
  LEFT JOIN owned_jobs j ON j.id = e.job_id
  CROSS JOIN (VALUES ('week', v_week_start), ('all', '-infinity'::timestamptz)) AS rng(range_name, since_ts)
  LEFT JOIN public_model_meta pm ON pm.public_id = (
   CASE j.model_id
    WHEN 'kling-o1-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-o1-swap-crun-1080' THEN 'kling-o1-reference'
    WHEN 'kling-v3-omni-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-v4-swap-crun' THEN 'kling-o1-reference'
    WHEN 'crun-catalog-kling-template' THEN 'catalog-template'
    WHEN 'crun-catalog-seedance-template' THEN 'catalog-template'
    WHEN 'crun-catalog-vidu-template' THEN 'catalog-template'
    ELSE j.model_id
   END
  )
  WHERE e.created_at >= rng.since_ts
  GROUP BY rng.range_name, coalesce(pm.public_id, 'other'), coalesce(pm.label, 'Other models'), coalesce(pm.kind, 'other')
 ),
 -- Combine both pre-aggregated streams without multiplication; omit zero/zero rows.
 by_model_combined AS (
  SELECT
   coalesce(c.range_name, s.range_name) AS range_name,
   coalesce(c.model_id, s.model_id) AS model_id,
   coalesce(c.name, s.name) AS name,
   coalesce(c.kind, s.kind) AS kind,
   coalesce(c.creations, 0)::integer AS creations,
   coalesce(s.credits_net, 0)::bigint AS credits_net
  FROM creation_by_model_raw c
  FULL OUTER JOIN spending_by_model_raw s
   ON s.range_name = c.range_name AND s.model_id = c.model_id
  WHERE coalesce(c.creations, 0) <> 0 OR coalesce(s.credits_net, 0) <> 0
 ),
 by_model_named_ranked AS (
  SELECT
   b.range_name,
   b.model_id,
   b.name,
   b.kind,
   b.creations,
   b.credits_net,
   row_number() OVER (
    PARTITION BY b.range_name
    ORDER BY b.creations DESC, abs(b.credits_net) DESC, b.model_id COLLATE "C" ASC
   ) AS rn
  FROM by_model_combined b
  WHERE b.model_id <> 'other'
 ),
 by_model_other_bucket AS (
  SELECT
   t.range_name,
   'other'::text AS model_id,
   'Other models'::text AS name,
   'other'::text AS kind,
   coalesce(sum(t.creations), 0)::integer AS creations,
   coalesce(sum(t.credits_net), 0)::bigint AS credits_net
  FROM (
   SELECT range_name, creations, credits_net FROM by_model_combined WHERE model_id = 'other'
   UNION ALL
   SELECT range_name, creations, credits_net FROM by_model_named_ranked WHERE rn > 10
  ) t
  GROUP BY t.range_name
  HAVING coalesce(sum(t.creations), 0) <> 0 OR coalesce(sum(t.credits_net), 0) <> 0
 ),
 by_model_final AS (
  SELECT range_name, model_id, name, kind, creations, credits_net, 0 AS is_other, rn
  FROM by_model_named_ranked
  WHERE rn <= 10
  UNION ALL
  SELECT range_name, model_id, name, kind, creations, credits_net, 1 AS is_other, 11::bigint AS rn
  FROM by_model_other_bucket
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
  coalesce((
   SELECT jsonb_agg(
    jsonb_build_object(
     'model_id', f.model_id,
     'name', f.name,
     'kind', f.kind,
     'creations', f.creations,
     'credits_net', f.credits_net
    ) ORDER BY f.is_other ASC, f.rn ASC
   )
   FROM by_model_final f
   WHERE f.range_name = 'week'
  ), '[]'::jsonb),
  coalesce((
   SELECT jsonb_agg(
    jsonb_build_object(
     'model_id', f.model_id,
     'name', f.name,
     'kind', f.kind,
     'creations', f.creations,
     'credits_net', f.credits_net
    ) ORDER BY f.is_other ASC, f.rn ASC
   )
   FROM by_model_final f
   WHERE f.range_name = 'all'
  ), '[]'::jsonb),
  (SELECT streak_obj FROM activity_summary),
  NOT EXISTS (
   SELECT 1 FROM export_undated eu
   WHERE (SELECT earliest_completed_at FROM export_summary) IS NULL
      OR eu.created_at <= (SELECT earliest_completed_at FROM export_summary)
  ),
  (SELECT earliest_completed_at FROM export_summary)
 INTO v_daily, v_week_editing, v_all_editing, v_week_by_model, v_all_by_model, v_activity_streak, v_include_export_milestone, v_earliest_export;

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
   'week', coalesce(v_base->'week', '{}'::jsonb) || jsonb_build_object('editing', v_week_editing, 'by_model', v_week_by_model),
   'all', coalesce(v_base->'all', '{}'::jsonb) || jsonb_build_object('editing', v_all_editing, 'by_model', v_all_by_model),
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
 IS 'veyrnox:migration:0705_your_wins_detail_models';

COMMIT;
