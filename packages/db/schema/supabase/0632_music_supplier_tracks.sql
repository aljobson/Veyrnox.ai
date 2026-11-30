-- ADR-0384: capture only. Apply before the Worker; no backfill or media fetch.
CREATE TABLE IF NOT EXISTS public.music_supplier_tracks (
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    ordinal SMALLINT NOT NULL CHECK (ordinal BETWEEN 1 AND 2),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    supplier_track_id TEXT CHECK (char_length(supplier_track_id) BETWEEN 1 AND 128 AND supplier_track_id ~ '^[A-Za-z0-9._-]+$'),
    title TEXT CHECK (char_length(title) <= 500),
    lyrics TEXT CHECK (char_length(lyrics) <= 20000),
    style_tags TEXT CHECK (char_length(style_tags) <= 2000),
    duration_seconds NUMERIC CHECK (duration_seconds BETWEEN 0 AND 86400),
    audio_url TEXT CHECK (char_length(audio_url) <= 4096 AND audio_url ~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$'),
    image_url TEXT CHECK (char_length(image_url) <= 4096 AND image_url ~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$'),
    supplier_model TEXT CHECK (char_length(supplier_model) <= 128),
    captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (job_id, ordinal)
);
CREATE INDEX IF NOT EXISTS music_supplier_tracks_user_idx ON public.music_supplier_tracks(user_id);
ALTER TABLE public.music_supplier_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.music_supplier_tracks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.music_supplier_tracks FROM PUBLIC, anon, authenticated, service_role;
-- Writes go through the fenced definer RPC, not a direct service-role insert.
GRANT SELECT ON TABLE public.music_supplier_tracks TO service_role;

CREATE OR REPLACE FUNCTION public.record_music_supplier_tracks(p_job_id UUID, p_provider_job_id TEXT, p_tracks JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_owner UUID;
    v_job public.jobs%ROWTYPE;
    v_track JSONB;
    v_clean JSONB;
    v_key TEXT;
    v_value TEXT;
    v_limit INTEGER;
    v_ordinal INTEGER;
    v_duration NUMERIC;
BEGIN
    -- Lock order: users -> jobs -> crun_dispatch. 0347 prepare/erase locks
    -- users before touching job content (erase first locks its own deletion
    -- receipt, then users and balance; this RPC never locks receipts/balances).
    -- 0592 delete_user_job locks jobs then assets/dispatch, without a users
    -- row lock; 0077 job_stored locks jobs then assets. Never lock users after
    -- jobs, nor assets here. FOR NO KEY UPDATE on users blocks non-key
    -- tombstones but permits completion's owner FK KEY SHARE locks (the
    -- job_stored asset trigger inserts music_songs/song_versions). FOR UPDATE
    -- would create a users -> jobs -> users FK deadlock with that projection.
    -- KEY SHARE alone would NOT block deleted_at updates.
    SELECT user_id INTO v_owner FROM public.jobs WHERE id=p_job_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','JOB_NOT_FOUND'); END IF;
    PERFORM 1 FROM public.users WHERE id=v_owner AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','OWNER_DELETED'); END IF;
    SELECT * INTO v_job FROM public.jobs WHERE id=p_job_id FOR UPDATE;
    IF NOT FOUND OR v_job.user_id IS DISTINCT FROM v_owner OR v_job.deleted_at IS NOT NULL
       OR v_job.provider IS DISTINCT FROM 'crun' OR p_provider_job_id IS NULL
       OR v_job.provider_job_id IS DISTINCT FROM p_provider_job_id THEN
        RETURN jsonb_build_object('ok',false,'code','JOB_MISMATCH');
    END IF;
    PERFORM 1 FROM public.crun_dispatch
      WHERE job_id=p_job_id AND provider_job_id=p_provider_job_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','DISPATCH_MISMATCH'); END IF;

    IF jsonb_typeof(p_tracks) IS DISTINCT FROM 'array' THEN
        RETURN jsonb_build_object('ok',true);
    END IF;
    FOR v_ordinal IN 1..LEAST(jsonb_array_length(p_tracks),2) LOOP
        v_track := p_tracks->(v_ordinal-1);
        v_clean := '{}'::jsonb;
        FOREACH v_key IN ARRAY ARRAY['supplier_track_id','title','lyrics','style_tags','audio_url','image_url','supplier_model'] LOOP
            v_value := NULL;
            IF jsonb_typeof(v_track->v_key)='string' THEN
                v_value := v_track->>v_key;
                v_limit := CASE v_key WHEN 'title' THEN 500 WHEN 'lyrics' THEN 20000
                    WHEN 'style_tags' THEN 2000 WHEN 'audio_url' THEN 4096 WHEN 'image_url' THEN 4096 ELSE 128 END;
                IF v_key IN ('title','lyrics','style_tags') THEN
                    v_value := left(v_value,v_limit);
                ELSIF char_length(v_value)>v_limit THEN v_value := NULL;
                END IF;
                IF v_key='supplier_track_id' AND v_value !~ '^[A-Za-z0-9._-]{1,128}$' THEN v_value := NULL; END IF;
                IF v_key IN ('audio_url','image_url') AND v_value !~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$' THEN v_value := NULL; END IF;
            END IF;
            v_clean := v_clean || jsonb_build_object(v_key,v_value);
        END LOOP;
        v_duration := NULL;
        IF jsonb_typeof(v_track->'duration_seconds')='number' THEN
            v_duration := (v_track->>'duration_seconds')::numeric;
            IF v_duration NOT BETWEEN 0 AND 86400 THEN v_duration := NULL; END IF;
        END IF;
        INSERT INTO public.music_supplier_tracks(job_id,ordinal,user_id,supplier_track_id,title,lyrics,
            style_tags,duration_seconds,audio_url,image_url,supplier_model)
        VALUES(p_job_id,v_ordinal,v_owner,v_clean->>'supplier_track_id',v_clean->>'title',v_clean->>'lyrics',
            v_clean->>'style_tags',v_duration,v_clean->>'audio_url',v_clean->>'image_url',v_clean->>'supplier_model')
        ON CONFLICT (job_id,ordinal) DO NOTHING;
    END LOOP;
    RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.record_music_supplier_tracks(UUID,TEXT,JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_music_supplier_tracks(UUID,TEXT,JSONB) TO service_role;

CREATE OR REPLACE FUNCTION private.music_supplier_tracks_forget_job()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL THEN DELETE FROM public.music_supplier_tracks WHERE job_id=NEW.id; END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_supplier_tracks_forget_job() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS jobs_forget_music_supplier_tracks ON public.jobs;
CREATE TRIGGER jobs_forget_music_supplier_tracks AFTER UPDATE OF deleted_at ON public.jobs
    FOR EACH ROW EXECUTE FUNCTION private.music_supplier_tracks_forget_job();

-- The generic 0490 music_% FK loop (retained by 0600) refuses normal erasure
-- while these rows exist, just like music_prompt_specs. Also scrub on a direct
-- owner tombstone, including any future administrative erasure path.
CREATE OR REPLACE FUNCTION private.music_supplier_tracks_forget_owner()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL THEN DELETE FROM public.music_supplier_tracks WHERE user_id=NEW.id; END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_supplier_tracks_forget_owner() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS users_forget_music_supplier_tracks ON public.users;
CREATE TRIGGER users_forget_music_supplier_tracks AFTER UPDATE OF deleted_at ON public.users
    FOR EACH ROW EXECUTE FUNCTION private.music_supplier_tracks_forget_owner();
