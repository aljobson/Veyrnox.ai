-- 0732: own-voice cloning on Crun Qwen3 (ADR-0404). INACTIVE offer plus the private saved-voice store.
--
-- Price: Crun lists 6 credits a request (6 / 206 = $0.0291, ADR-0386); the owner set Crun credits x 1.5 = 9.
-- The catalog row is inactive and the route is standby until a paid staging proof. The Worker also needs
-- the `ownVoice` key of APP_RUNTIME_FLAGS, so applying this file changes nothing a customer can reach.
--
-- A recording is written to asset_reap_queue when it is reserved. Only completing it takes the key off the
-- queue, so an abandoned upload is deleted without a sweep of its own. Rows are kept after removal as the
-- record of the person's consent, with the name and file gone. No ledger write. Idempotent.
BEGIN;

CREATE TABLE IF NOT EXISTS public.own_voices (
    id               UUID PRIMARY KEY,
    user_id          UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name !~ '[[:cntrl:]]'),
    r2_key           TEXT NOT NULL UNIQUE CHECK (r2_key ~ '^own-voices/[0-9a-f-]{36}\.(mp3|wav)$'),
    mime_type        TEXT NOT NULL CHECK (mime_type IN ('audio/mpeg','audio/wav')),
    size_bytes       BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 15728640),
    duration_seconds NUMERIC(8,3) CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 3 AND 60),
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','deleted')),
    consent_version  TEXT NOT NULL CHECK (consent_version ~ '^[a-z0-9-]{3,40}$'),
    consented_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    idempotency_key  TEXT NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._-]{8,120}$'),
    put_expires_at   TIMESTAMPTZ NOT NULL DEFAULT now() + interval '15 minutes',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at       TIMESTAMPTZ,
    UNIQUE (user_id, idempotency_key),
    CHECK (status <> 'ready' OR duration_seconds IS NOT NULL),
    CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS own_voices_user_idx ON public.own_voices(user_id, created_at DESC) WHERE status <> 'deleted';
ALTER TABLE public.own_voices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.own_voices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.own_voices FROM PUBLIC, anon, authenticated, service_role;

-- Drops the name, marks the row deleted and queues the file, never before a signed upload address has expired.
CREATE OR REPLACE FUNCTION private.own_voice_discard(p_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.own_voices%ROWTYPE;
BEGIN
    UPDATE public.own_voices SET status = 'deleted', name = 'deleted', deleted_at = now()
     WHERE id = p_id AND status <> 'deleted' RETURNING * INTO v;
    IF NOT FOUND THEN RETURN; END IF;
    INSERT INTO public.asset_reap_queue (r2_key, not_before)
    VALUES (v.r2_key, greatest(now(), v.put_expires_at + interval '20 minutes'))
    ON CONFLICT (r2_key) DO UPDATE SET not_before = greatest(public.asset_reap_queue.not_before, EXCLUDED.not_before);
END $$;
REVOKE ALL ON FUNCTION private.own_voice_discard(UUID) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.own_voice_reserve(
    p_auth_id TEXT, p_id UUID, p_name TEXT, p_mime_type TEXT, p_size BIGINT,
    p_consent_version TEXT, p_idempotency_key TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE u public.users%ROWTYPE; v public.own_voices%ROWTYPE; v_key TEXT;
BEGIN
    IF p_id IS NULL OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 60 OR p_name ~ '[[:cntrl:]]'
       OR p_mime_type IS NULL OR p_mime_type NOT IN ('audio/mpeg','audio/wav')
       OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 15728640
       OR p_consent_version IS DISTINCT FROM 'own-voice-2026-12-23'
       OR p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,120}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- The row lock makes the limit below hold when two saves race.
    SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    IF u.frozen_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_FROZEN'); END IF;

    SELECT * INTO v FROM public.own_voices WHERE user_id = u.id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF v.status = 'deleted' OR (v.status = 'pending' AND v.put_expires_at <= now()) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'VOICE_UPLOAD_EXPIRED');
        END IF;
        IF v.name IS DISTINCT FROM btrim(p_name) OR v.mime_type IS DISTINCT FROM p_mime_type
           OR v.size_bytes IS DISTINCT FROM p_size THEN
            RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT');
        END IF;
        RETURN jsonb_build_object('ok', true, 'id', v.id, 'r2_key', v.r2_key, 'status', v.status, 'idempotent', true);
    END IF;

    PERFORM private.own_voice_discard(o.id) FROM public.own_voices o
     WHERE o.user_id = u.id AND o.status = 'pending' AND o.put_expires_at <= now();
    IF (SELECT count(*) FROM public.own_voices o WHERE o.user_id = u.id AND o.status <> 'deleted') >= 3 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VOICE_LIMIT');
    END IF;

    v_key := 'own-voices/' || p_id::text || CASE p_mime_type WHEN 'audio/mpeg' THEN '.mp3' ELSE '.wav' END;
    INSERT INTO public.own_voices (id, user_id, name, r2_key, mime_type, size_bytes, consent_version, idempotency_key)
    VALUES (p_id, u.id, btrim(p_name), v_key, p_mime_type, p_size, p_consent_version, p_idempotency_key);
    INSERT INTO public.asset_reap_queue (r2_key, not_before) VALUES (v_key, now() + interval '50 minutes')
    ON CONFLICT (r2_key) DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'id', p_id, 'r2_key', v_key, 'status', 'pending', 'idempotent', false);
END $$;

-- p_id NULL lists the saved voices; with an id it also finds one still being uploaded.
CREATE OR REPLACE FUNCTION public.own_voice_read(p_auth_id TEXT, p_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object('ok', true, 'voices', coalesce(jsonb_agg(jsonb_build_object(
        'id', o.id, 'name', o.name, 'r2_key', o.r2_key, 'mime_type', o.mime_type, 'status', o.status,
        'duration_seconds', o.duration_seconds, 'consent_version', o.consent_version, 'created_at', o.created_at
    ) ORDER BY o.created_at DESC), '[]'::jsonb))
    FROM public.own_voices o JOIN public.users u ON u.id = o.user_id
    WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL
      AND (o.status = 'ready' OR (o.status = 'pending' AND o.id = p_id)) AND (p_id IS NULL OR o.id = p_id);
$$;

CREATE OR REPLACE FUNCTION public.own_voice_complete(p_auth_id TEXT, p_id UUID, p_duration_seconds NUMERIC)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.own_voices%ROWTYPE;
BEGIN
    SELECT o.* INTO v FROM public.own_voices o JOIN public.users u ON u.id = o.user_id
     WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL AND o.id = p_id FOR UPDATE OF o;
    IF NOT FOUND OR v.status = 'deleted' THEN RETURN jsonb_build_object('ok', false, 'code', 'VOICE_NOT_FOUND'); END IF;
    IF v.status = 'ready' THEN RETURN jsonb_build_object('ok', true, 'idempotent', true); END IF;
    -- Well before the queued deletion at 50 minutes, so the reaper can never take a voice that was saved.
    IF now() > v.put_expires_at + interval '20 minutes' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'VOICE_UPLOAD_EXPIRED');
    END IF;
    IF p_duration_seconds IS NULL OR p_duration_seconds NOT BETWEEN 3 AND 60 THEN
        PERFORM private.own_voice_discard(v.id);
        RETURN jsonb_build_object('ok', false, 'code', 'VOICE_DURATION_INVALID');
    END IF;
    UPDATE public.own_voices SET status = 'ready', duration_seconds = p_duration_seconds WHERE id = v.id;
    DELETE FROM public.asset_reap_queue WHERE r2_key = v.r2_key;
    RETURN jsonb_build_object('ok', true, 'idempotent', false);
END $$;

CREATE OR REPLACE FUNCTION public.own_voice_remove(p_auth_id TEXT, p_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.own_voices%ROWTYPE;
BEGIN
    SELECT o.* INTO v FROM public.own_voices o JOIN public.users u ON u.id = o.user_id
     WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL AND o.id = p_id FOR UPDATE OF o;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'VOICE_NOT_FOUND'); END IF;
    PERFORM private.own_voice_discard(v.id);
    RETURN jsonb_build_object('ok', true, 'idempotent', v.status = 'deleted');
END $$;

REVOKE ALL ON FUNCTION public.own_voice_reserve(TEXT,UUID,TEXT,TEXT,BIGINT,TEXT,TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.own_voice_read(TEXT,UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.own_voice_complete(TEXT,UUID,NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.own_voice_remove(TEXT,UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.own_voice_reserve(TEXT,UUID,TEXT,TEXT,BIGINT,TEXT,TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.own_voice_read(TEXT,UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.own_voice_complete(TEXT,UUID,NUMERIC) TO service_role;
GRANT EXECUTE ON FUNCTION public.own_voice_remove(TEXT,UUID) TO service_role;

-- Deleting the account deletes every recording (ADR-0111).
CREATE OR REPLACE FUNCTION private.erase_own_voices()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
        PERFORM private.own_voice_discard(o.id) FROM public.own_voices o WHERE o.user_id = NEW.id AND o.status <> 'deleted';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.erase_own_voices() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS erase_own_voices ON public.users;
CREATE TRIGGER erase_own_voices AFTER UPDATE OF deleted_at ON public.users
FOR EACH ROW EXECUTE FUNCTION private.erase_own_voices();

INSERT INTO public.model_catalog
    (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit, cost_unit, billing_seconds, gated_flag, active)
VALUES ('qwen3-own-voice', 'My Voice', 'crun', 'crun:qwen3-tts/voice-cloning', 'text-to-speech', 9, 0.0291, 'per_generation', NULL, false, false)
ON CONFLICT (id) DO NOTHING;
-- The standby route lets crunSweep find these jobs, as for qwen3-tts (0596).
INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
VALUES ('qwen3-own-voice', 'crun', 'crun:qwen3-tts/voice-cloning', 0.0291, 'per_generation', NULL, 1, 'standby', 'licensed_reseller')
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE affected BIGINT;
BEGIN
    SELECT count(*) INTO affected FROM public.model_catalog c JOIN public.model_routes r ON r.model_id = c.id
     WHERE c.id = 'qwen3-own-voice' AND c.provider = 'crun' AND c.provider_endpoint = 'crun:qwen3-tts/voice-cloning'
       AND c.credits_5s = 9 AND r.supplier = 'crun' AND r.endpoint = c.provider_endpoint AND r.priority = 1;
    IF affected <> 1 THEN RAISE EXCEPTION 'Expected one qwen3-own-voice offer with one Crun route, found %', affected; END IF;
END $$;
COMMIT;
