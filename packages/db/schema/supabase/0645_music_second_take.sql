-- ADR-0387. 0641-0644 belong to open or in-progress pull requests. Server-only; no activation.
ALTER TABLE public.music_supplier_tracks
 ADD COLUMN IF NOT EXISTS take_r2_key TEXT,
 ADD COLUMN IF NOT EXISTS take_mime_type TEXT,
 ADD COLUMN IF NOT EXISTS take_size_bytes BIGINT,
 ADD COLUMN IF NOT EXISTS take_sha256 TEXT,
 ADD COLUMN IF NOT EXISTS take_stored_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS take_attempts INT NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS take_next_attempt_at TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS take_upload_deadline TIMESTAMPTZ,
 ADD COLUMN IF NOT EXISTS take_checked_at TIMESTAMPTZ NOT NULL DEFAULT '-infinity';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.music_supplier_tracks'::regclass AND conname='music_second_take_check') THEN
  ALTER TABLE public.music_supplier_tracks ADD CONSTRAINT music_second_take_check CHECK (
   take_attempts BETWEEN 0 AND 8
   AND (take_r2_key IS NULL OR take_r2_key ~ '^crun/[A-Za-z0-9._-]{1,128}/[a-f0-9]{16}-take2\.audio$')
   AND (take_mime_type IS NULL OR take_mime_type ~ '^audio/[a-z0-9.+-]+$')
   AND (take_size_bytes IS NULL OR take_size_bytes BETWEEN 1 AND 41943040)
   AND (take_sha256 IS NULL OR take_sha256 ~ '^[a-f0-9]{64}$')
   AND (num_nonnulls(take_mime_type,take_size_bytes,take_sha256,take_stored_at)=0
     OR (num_nonnulls(take_mime_type,take_size_bytes,take_sha256,take_stored_at)=4 AND take_r2_key IS NOT NULL))
   AND ((take_r2_key IS NULL)=(take_upload_deadline IS NULL))
   AND (ordinal=2 OR (take_r2_key IS NULL AND take_stored_at IS NULL AND take_attempts=0 AND take_next_attempt_at IS NULL))
  );
 END IF;
END $$;
CREATE INDEX IF NOT EXISTS music_second_take_pending_idx ON public.music_supplier_tracks(take_next_attempt_at,captured_at)
 WHERE ordinal=2 AND take_stored_at IS NULL AND audio_url IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS music_second_take_key_idx ON public.music_supplier_tracks(take_r2_key) WHERE take_r2_key IS NOT NULL;
-- Cleanup rotation: least recently checked first, referenced takes only.
CREATE INDEX IF NOT EXISTS music_second_take_cleanup_idx ON public.music_supplier_tracks(take_checked_at,job_id)
 WHERE ordinal=2 AND take_r2_key IS NOT NULL;

-- The caller already holds the row, or no row exists. A vanished reservation
-- has no recoverable deadline: conservatively wait another full lease + margin.
CREATE OR REPLACE FUNCTION private.queue_music_second_take(p_key TEXT,p_deadline TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_key IS NOT NULL AND p_key ~ '^crun/[A-Za-z0-9._-]{1,128}/[a-f0-9]{16}-take2\.audio$' THEN
  INSERT INTO public.asset_reap_queue(r2_key,not_before)
   VALUES(p_key,greatest(clock_timestamp(),coalesce(p_deadline,clock_timestamp()+interval '20 minutes')+interval '5 minutes'))
   ON CONFLICT(r2_key) DO UPDATE SET not_before=greatest(public.asset_reap_queue.not_before,EXCLUDED.not_before);
 END IF;
END $$;
REVOKE ALL ON FUNCTION private.queue_music_second_take(TEXT,TIMESTAMPTZ) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.reap_music_second_take()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.queue_music_second_take(OLD.take_r2_key,OLD.take_upload_deadline);
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.reap_music_second_take() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS music_second_take_reap ON public.music_supplier_tracks;
CREATE TRIGGER music_second_take_reap BEFORE DELETE ON public.music_supplier_tracks
 FOR EACH ROW EXECUTE FUNCTION private.reap_music_second_take();

-- Removal is its own entry point: the cron calls it whether or not copying is on.
-- Each call looks at a bounded, indexed batch of referenced takes, oldest check
-- first, and each take at most once in 10 minutes. A kept take (held, or still
-- servable) moves to the back, so it never starves the others.
-- No parent locks after a supplier-row lock: tombstones lock users/jobs first.
-- SKIP LOCKED lets record win without a cleanup deadlock. A stored take never
-- expires by age; only unadopted reservations have a retry/retention window.
-- Once the original job has no assets, its take, stored or reserved, can never
-- be served: drop it, unless an evidence hold on the job is unreleased. assets
-- and evidence_holds are read without locks, in the same statement snapshot.
CREATE OR REPLACE FUNCTION public.cleanup_music_second_takes(p_limit INT DEFAULT 100)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE candidate RECORD; due TIMESTAMPTZ:=clock_timestamp()-interval '10 minutes'; removed INT:=0;
BEGIN
 FOR candidate IN SELECT t.job_id,t.take_r2_key,t.take_upload_deadline,
   ((t.take_stored_at IS NULL AND t.take_upload_deadline<=clock_timestamp()
      AND (t.take_attempts>=8 OR t.captured_at<=clock_timestamp()-interval '13 days'))
    OR (NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=t.job_id)
      AND NOT EXISTS(SELECT 1 FROM public.evidence_holds h WHERE h.job_id=t.job_id AND h.released_at IS NULL))) AS removable
  FROM public.music_supplier_tracks t
  WHERE t.ordinal=2 AND t.take_r2_key IS NOT NULL AND t.take_checked_at<=due
  ORDER BY t.take_checked_at,t.job_id LIMIT least(greatest(coalesce(p_limit,100),1),200) FOR UPDATE OF t SKIP LOCKED
 LOOP
  IF candidate.removable THEN
   -- The queue entry outlives any upload still in flight (deadline + 5 minutes).
   PERFORM private.queue_music_second_take(candidate.take_r2_key,candidate.take_upload_deadline);
   UPDATE public.music_supplier_tracks SET take_r2_key=NULL,take_upload_deadline=NULL,
    take_mime_type=NULL,take_size_bytes=NULL,take_sha256=NULL,take_stored_at=NULL,
    take_attempts=8,take_next_attempt_at='infinity' WHERE job_id=candidate.job_id AND ordinal=2;
   removed:=removed+1;
  ELSE
   UPDATE public.music_supplier_tracks SET take_checked_at=clock_timestamp() WHERE job_id=candidate.job_id AND ordinal=2;
  END IF;
 END LOOP;
 RETURN removed;
END $$;
REVOKE ALL ON FUNCTION public.cleanup_music_second_takes(INT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_music_second_takes(INT) TO service_role;

CREATE OR REPLACE FUNCTION public.list_pending_music_second_takes(p_limit INT DEFAULT 2)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result JSONB;
BEGIN
 WITH pending AS (
  SELECT t.job_id FROM public.music_supplier_tracks t
  JOIN public.jobs j ON j.id=t.job_id JOIN public.users u ON u.id=j.user_id
  WHERE t.ordinal=2 AND t.audio_url IS NOT NULL AND t.take_stored_at IS NULL
   AND j.state='STORED' AND j.provider='crun' AND j.deleted_at IS NULL AND u.deleted_at IS NULL
   AND EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=j.id)
   AND t.user_id=u.id AND t.captured_at>clock_timestamp()-interval '13 days' AND t.take_attempts<8
   AND (t.take_next_attempt_at IS NULL OR t.take_next_attempt_at<=clock_timestamp())
   AND (t.take_upload_deadline IS NULL OR t.take_upload_deadline<=clock_timestamp())
  ORDER BY t.take_next_attempt_at NULLS FIRST,t.captured_at,t.job_id
  LIMIT least(greatest(coalesce(p_limit,2),1),2) FOR UPDATE OF t SKIP LOCKED
 ), claimed AS (
  UPDATE public.music_supplier_tracks t SET take_attempts=t.take_attempts+1,
   take_next_attempt_at=clock_timestamp()+make_interval(mins=>least(360,20*(2^t.take_attempts)::int))
  FROM pending p WHERE t.job_id=p.job_id AND t.ordinal=2 RETURNING t.job_id,t.audio_url
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('job_id',c.job_id,'audio_url',c.audio_url,
    'provider_job_id',j.provider_job_id)),'[]'::jsonb) INTO result FROM claimed c JOIN public.jobs j ON j.id=c.job_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.list_pending_music_second_takes(INT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_pending_music_second_takes(INT) TO service_role;

-- Both entry points share precisely the capture lock order (0632):
-- users NO KEY UPDATE -> jobs UPDATE -> dispatch UPDATE -> supplier row UPDATE.
CREATE OR REPLACE FUNCTION private.write_music_second_take(p_job_id UUID,p_r2_key TEXT,
 p_mime TEXT,p_size BIGINT,p_sha256 TEXT,p_record BOOLEAN)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id UUID; j public.jobs; t public.music_supplier_tracks; valid BOOLEAN:=false; expected TEXT;
BEGIN
 SELECT user_id INTO owner_id FROM public.jobs WHERE id=p_job_id;
 IF owner_id IS NOT NULL THEN
  PERFORM 1 FROM public.users WHERE id=owner_id AND deleted_at IS NULL FOR NO KEY UPDATE;
  IF FOUND THEN
   SELECT * INTO j FROM public.jobs WHERE id=p_job_id FOR UPDATE;
   IF FOUND AND j.user_id=owner_id AND j.deleted_at IS NULL AND j.state='STORED' AND j.provider='crun' THEN
    PERFORM 1 FROM public.crun_dispatch WHERE job_id=p_job_id AND provider_job_id=j.provider_job_id FOR UPDATE;
    -- Nothing new is reserved or adopted once the original's assets are gone.
    valid:=FOUND AND EXISTS(SELECT 1 FROM public.assets a WHERE a.job_id=p_job_id);
   END IF;
  END IF;
 END IF;
 IF NOT valid THEN
  PERFORM private.queue_music_second_take(p_r2_key,NULL);
  RETURN jsonb_build_object('ok',false,'code','NOT_FOUND');
 END IF;
 SELECT * INTO t FROM public.music_supplier_tracks WHERE job_id=p_job_id AND ordinal=2 FOR UPDATE;
 IF NOT FOUND OR t.user_id IS DISTINCT FROM owner_id THEN
  PERFORM private.queue_music_second_take(p_r2_key,NULL);
  RETURN jsonb_build_object('ok',false,'code','NOT_FOUND');
 END IF;
 expected:='crun/'||j.provider_job_id||'/'||left(encode(sha256(convert_to(t.audio_url,'UTF8')),'hex'),16)||'-take2.audio';
 IF p_r2_key IS NULL OR p_r2_key IS DISTINCT FROM expected
  OR j.provider_job_id !~ '^[A-Za-z0-9._-]{1,128}$' THEN
  -- Never queue a caller-supplied key belonging to another live take.
  RETURN jsonb_build_object('ok',false,'code','KEY_MISMATCH');
 END IF;
 IF t.take_stored_at IS NOT NULL THEN
  IF t.take_r2_key=p_r2_key AND (NOT p_record OR (t.take_mime_type=p_mime AND t.take_size_bytes=p_size AND t.take_sha256=p_sha256)) THEN
   RETURN jsonb_build_object('ok',true,'stored',true);
  END IF;
  RETURN jsonb_build_object('ok',false,'code','CONFLICT');
 END IF;
 IF p_record THEN
  IF t.take_r2_key IS DISTINCT FROM p_r2_key OR t.take_upload_deadline IS NULL OR t.take_upload_deadline<=clock_timestamp() THEN
   PERFORM private.queue_music_second_take(p_r2_key,t.take_upload_deadline);
   UPDATE public.music_supplier_tracks SET take_attempts=8,take_next_attempt_at='infinity'
    WHERE job_id=p_job_id AND ordinal=2;
   RETURN jsonb_build_object('ok',false,'code','RESERVATION_EXPIRED');
  END IF;
  IF p_mime IS NULL OR p_mime !~ '^audio/[a-z0-9.+-]+$' OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 41943040
   OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$' THEN
   RETURN jsonb_build_object('ok',false,'code','INVALID');
  END IF;
  UPDATE public.music_supplier_tracks SET take_mime_type=p_mime,take_size_bytes=p_size,take_sha256=p_sha256,
   take_stored_at=clock_timestamp() WHERE job_id=p_job_id AND ordinal=2;
 ELSE
  -- An in-lease replay does not extend the deadline. Only a later claim can
  -- retry after it expires, and an abandoned key can never be resurrected.
  IF t.take_r2_key=p_r2_key AND t.take_upload_deadline>clock_timestamp() THEN
   RETURN jsonb_build_object('ok',true,'stored',false);
  END IF;
  IF t.captured_at<=clock_timestamp()-interval '13 days' OR t.take_next_attempt_at='infinity'::timestamptz
   OR EXISTS(SELECT 1 FROM public.asset_reap_queue WHERE r2_key=p_r2_key) THEN
   PERFORM private.queue_music_second_take(p_r2_key,t.take_upload_deadline);
   RETURN jsonb_build_object('ok',false,'code','RESERVATION_CLOSED');
  END IF;
  UPDATE public.music_supplier_tracks SET take_r2_key=p_r2_key,take_upload_deadline=clock_timestamp()+interval '20 minutes'
   WHERE job_id=p_job_id AND ordinal=2;
 END IF;
 RETURN jsonb_build_object('ok',true,'stored',p_record);
END $$;
REVOKE ALL ON FUNCTION private.write_music_second_take(UUID,TEXT,TEXT,BIGINT,TEXT,BOOLEAN) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.reserve_music_second_take(p_job_id UUID,p_r2_key TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.write_music_second_take(p_job_id,p_r2_key,NULL,NULL,NULL,false);
$$;
CREATE OR REPLACE FUNCTION public.record_music_second_take(p_job_id UUID,p_r2_key TEXT,p_mime TEXT,p_size BIGINT,p_sha256 TEXT)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT private.write_music_second_take(p_job_id,p_r2_key,p_mime,p_size,p_sha256,true);
$$;
REVOKE ALL ON FUNCTION public.reserve_music_second_take(UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reserve_music_second_take(UUID,TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.record_music_second_take(UUID,TEXT,TEXT,BIGINT,TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_music_second_take(UUID,TEXT,TEXT,BIGINT,TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.get_music_second_take(p_auth_id TEXT,p_song_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.music_supplier_tracks; original UUID; asset JSONB;
BEGIN
 -- Resolve original generation, never current_version (which may be an edit).
 -- Frozen users can read the first take, and can read this one too. No expiry
 -- comparison: 0509 retains every asset referenced by Music version history.
 SELECT v.job_id INTO original FROM public.music_songs s
 JOIN public.users u ON u.id=s.user_id AND u.auth_id=p_auth_id AND u.deleted_at IS NULL
 JOIN public.music_song_versions v ON v.song_id=s.id AND v.user_id=s.user_id AND v.operation='generation'
 JOIN public.jobs j ON j.id=v.job_id AND j.user_id=s.user_id
 WHERE s.id=p_song_id AND s.status='active' ORDER BY v.version_number,v.created_at,v.id LIMIT 1;
 IF original IS NULL OR NOT EXISTS(SELECT 1 FROM public.jobs WHERE id=original AND state='STORED' AND deleted_at IS NULL AND provider='crun') THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 IF EXISTS(SELECT 1 FROM public.assets WHERE job_id=original AND held_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.evidence_holds WHERE job_id=original AND released_at IS NULL) THEN
  RETURN jsonb_build_object('ok',false,'code','HELD');
 END IF;
 -- Scanner reports block via held_at (0289); takedowns remove the original
 -- assets (0272/0275). An ordinary open report alone does not block playback.
 -- Calling the existing reader also inherits any later playback restrictions.
 asset:=public.get_user_asset(p_auth_id,original);
 IF (asset->>'ok')::boolean IS DISTINCT FROM true THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 SELECT * INTO t FROM public.music_supplier_tracks WHERE job_id=original AND ordinal=2 AND take_stored_at IS NOT NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
 RETURN jsonb_build_object('ok',true,'r2_key',t.take_r2_key,'mime_type',t.take_mime_type,
  'size_bytes',t.take_size_bytes,'duration_seconds',t.duration_seconds);
END $$;
REVOKE ALL ON FUNCTION public.get_music_second_take(TEXT,UUID) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_music_second_take(TEXT,UUID) TO service_role;

-- Preserve all 0624 protections. Protect even an expired reservation until
-- cleanup locks and abandons it, so cleanup and adoption cannot race reaping.
CREATE OR REPLACE FUNCTION public.asset_reap_allowed(p_key TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (auth.uid() IS NULL OR EXISTS(SELECT 1 FROM public.editor_library_renders WHERE owner_id=auth.uid() AND r2_key=p_key))
 AND NOT EXISTS(SELECT 1 FROM public.evidence_holds WHERE r2_key=p_key AND released_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM public.assets WHERE r2_key=p_key)
 AND NOT EXISTS(SELECT 1 FROM public.asset_reap_queue WHERE r2_key=p_key AND not_before>now())
 AND NOT EXISTS(SELECT 1 FROM public.music_voice_profiles WHERE status IN('challenge_issued','pending_review','verified')
   AND (reference_source_key=p_key OR challenge_source_key=p_key))
 AND NOT EXISTS(SELECT 1 FROM public.music_supplier_tracks WHERE take_r2_key=p_key);
$$;
REVOKE ALL ON FUNCTION public.asset_reap_allowed(TEXT) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.asset_reap_allowed(TEXT) TO service_role;

-- Admit the playback route to telemetry, keeping every pattern allowed so far.
DO $$
BEGIN
 IF to_regprocedure('public.telemetry_path_allowed_pre_0645(text)') IS NULL THEN
  ALTER FUNCTION public.telemetry_path_allowed(text) RENAME TO telemetry_path_allowed_pre_0645;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION public.telemetry_path_allowed(p_path text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT p_path = '/api/v1/music/songs/:id/takes/second'
  OR public.telemetry_path_allowed_pre_0645(p_path)
$$;
REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text) FROM PUBLIC,anon,authenticated,service_role;
