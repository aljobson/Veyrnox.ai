-- 0795_editor_library_large_saves.sql: a phone export can be saved to the private Library (ADR-0089 amendment).
--
-- The phone exports up to ten minutes at 1080p, far over the 25 MiB a browser save was held to. A save the person makes
-- themselves may now be 500 MiB, and one person may hold 2 GiB (it was 200 MiB, so one long export would also have blocked
-- paid cloud exports, which share the total). The 100-video limit and the 90 days stay. A cloud export keeps 50 MiB here
-- and its own limit per resolution in finalize_server_render.
--
-- The bodies are 0397 (reserve) and 0636 (capacity) with only those numbers changed. Every existing row passes, because the
-- rules only widen, and the previous release keeps working: it refuses larger files before it calls either. Replay-safe.
BEGIN;
ALTER TABLE public.editor_library_renders DROP CONSTRAINT IF EXISTS editor_library_renders_size_bytes_check;
ALTER TABLE public.editor_library_renders ADD CONSTRAINT editor_library_renders_size_bytes_check
 CHECK(size_bytes BETWEEN 1 AND CASE WHEN source_job_id IS NOT NULL THEN 52428800 ELSE 524288000 END
 AND (NOT music_video_join OR source_job_id IS NOT NULL));
CREATE OR REPLACE FUNCTION private.reserve_editor_library_render(p_label TEXT,p_sha256 TEXT,p_size_bytes BIGINT,p_rights_confirmed BOOLEAN,p_idempotency_key TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor UUID:=auth.uid(); v_user UUID; v_rate JSONB; v_row public.editor_library_renders%ROWTYPE; v_id UUID;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='PT401'; END IF;
 SELECT id INTO v_user FROM public.users WHERE auth_id=actor::text AND frozen_at IS NULL AND deleted_at IS NULL;
 IF v_user IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='PT404'; END IF;
 PERFORM pg_advisory_xact_lock(261,hashtext(v_user::text));
 IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NULL AND deleted_at IS NULL) THEN
  RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='PT404'; END IF;
 IF p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 160 OR p_label ~ '[[:cntrl:]]'
  OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_size_bytes IS NULL OR p_size_bytes NOT BETWEEN 1 AND 524288000
  OR p_rights_confirmed IS DISTINCT FROM true OR p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,128}$' THEN
  RAISE EXCEPTION 'INVALID_RENDER' USING ERRCODE='PT400';
 END IF;
 SELECT * INTO v_row FROM public.editor_library_renders WHERE owner_id=actor AND request_key=p_idempotency_key;
 -- Preserve replay of pre-existing browser reservations, but never admit a new
 -- user key in the job-finalize namespace or replay a server-owned reservation.
 IF p_idempotency_key LIKE 'server-%' AND (v_row.id IS NULL OR v_row.source_job_id IS NOT NULL) THEN
  RAISE EXCEPTION 'INVALID_RENDER' USING ERRCODE='PT400';
 END IF;
 IF FOUND THEN
  IF v_row.label<>btrim(p_label) OR v_row.sha256<>p_sha256 OR v_row.size_bytes<>p_size_bytes OR v_row.state='removed' OR v_row.expires_at<=now() THEN
   RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE='PT409';
  END IF;
  RETURN jsonb_build_object('id',v_row.id,'r2_key',v_row.r2_key,'state',v_row.state,'created_at',v_row.created_at,'idempotent',true);
 END IF;
 v_rate:=public.consume_upload_request(actor::text);
 IF v_rate->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE='PT429'; END IF;
 IF NOT private.editor_render_capacity(v_user,actor,p_size_bytes) THEN
  RAISE EXCEPTION 'RENDER_LIMIT' USING ERRCODE='PT429';
 END IF;
 v_id:=gen_random_uuid();
 INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key)
 VALUES(v_id,actor,btrim(p_label),'editor-renders/'||actor::text||'/'||v_id::text||'.mp4',p_sha256,p_size_bytes,p_idempotency_key) RETURNING * INTO v_row;
 RETURN jsonb_build_object('id',v_row.id,'r2_key',v_row.r2_key,'state',v_row.state,'created_at',v_row.created_at,'idempotent',false);
END $$;
CREATE OR REPLACE FUNCTION private.editor_render_capacity(p_user UUID,p_actor UUID,p_bytes BIGINT,p_exclude UUID DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT count(*) FROM public.editor_library_renders WHERE owner_id=p_actor)
       +(SELECT count(*) FROM public.jobs WHERE user_id=p_user AND model_id='editor-server-render' AND state IN ('DEBITED','SUBMITTED') AND id IS DISTINCT FROM p_exclude)<100
 AND (SELECT coalesce(sum(size_bytes),0) FROM public.editor_library_renders WHERE owner_id=p_actor)
       +(SELECT coalesce(sum(CASE WHEN inputs->>'resolution'='2160p' OR inputs->>'music_video'='true' OR inputs->>'kind'='music-video-join' THEN 52428800 ELSE 26214400 END),0)
         FROM public.jobs WHERE user_id=p_user AND model_id='editor-server-render' AND state IN ('DEBITED','SUBMITTED') AND id IS DISTINCT FROM p_exclude) +p_bytes<=2147483648;
$$;
REVOKE ALL ON FUNCTION private.reserve_editor_library_render(TEXT,TEXT,BIGINT,BOOLEAN,TEXT),private.editor_render_capacity(UUID,UUID,BIGINT,UUID) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.reserve_editor_library_render(TEXT,TEXT,BIGINT,BOOLEAN,TEXT) TO authenticated;
COMMIT;
