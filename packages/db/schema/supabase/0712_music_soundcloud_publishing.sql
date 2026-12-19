-- 0712: SoundCloud direct publishing database foundation (SOUNDCLOUD-PUBLISH-01 v4).
--
-- Scope (PR 1 of 4, DB schema + service-only RPCs only):
--   - Runtime DB kill switch (private.music_soundcloud_runtime_state, default disabled/false).
--   - Monotonic cross-event sequence (private.music_soundcloud_event_seq, CACHE 1, NO CYCLE)
--     paired with a transaction advisory lock barrier for strict start vs revocation ordering.
--   - Per-user connection generations, canonical SoundCloud subjects, server-side PKCE OAuth
--     attempts, AAD-encrypted connections with nullable-wipe CHECK, durable single-flight
--     refresh attempts with finite leases, persistent subject revocations, and durable
--     public.music_soundcloud_publishes with frozen canonical digest, submission marker,
--     lease expiry, and unknown_outcome reconciliation.
--   - Dedicated paid-subscription helper matching 0652:43-49 + 0652:34-35 (excludes music
--     plan passes and social complimentary grants; checks u.frozen_at IS NULL).
--   - Soft-deletion erasure trigger on public.users (0347/0649 compatible) scrubbing PKCE,
--     profile/tokens, and publish payloads while preserving bounded opaque in-flight fences.
--
-- Idempotent: IF NOT EXISTS, CREATE OR REPLACE, ON CONFLICT DO NOTHING, explicit REVOKE/GRANT.
-- Held behind the existing >= 0711 runner hold in scripts/apply-migrations.mjs until lifted.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

-- =============================================================================
-- 1. Sequence & runtime kill switch
-- =============================================================================

CREATE SEQUENCE IF NOT EXISTS private.music_soundcloud_event_seq
    AS BIGINT
    INCREMENT BY 1
    MINVALUE 1
    START WITH 1
    CACHE 1
    NO CYCLE;
REVOKE ALL ON SEQUENCE private.music_soundcloud_event_seq FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON SEQUENCE private.music_soundcloud_event_seq IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS private.music_soundcloud_runtime_state (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
    phase TEXT NOT NULL DEFAULT 'disabled' CHECK (phase IN ('disabled', 'enabled', 'rolled_back')),
    starts_enabled BOOLEAN NOT NULL DEFAULT false,
    sends_enabled BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT music_soundcloud_runtime_state_invariants CHECK (
        (phase = 'enabled' AND starts_enabled AND sends_enabled)
        OR (phase IN ('disabled', 'rolled_back') AND NOT starts_enabled AND NOT sends_enabled)
    )
);
ALTER TABLE private.music_soundcloud_runtime_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_runtime_state FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_runtime_state FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_runtime_state IS 'veyrnox:migration:0712_music_soundcloud_publishing';

INSERT INTO private.music_soundcloud_runtime_state (id, phase, starts_enabled, sends_enabled, updated_at)
VALUES (true, 'disabled', false, false, now())
ON CONFLICT (id) DO NOTHING;

-- =============================================================================
-- 2. User generations, canonical subjects, OAuth attempts, connections,
--    refresh attempts, subject revocations, and publishes
-- =============================================================================

CREATE TABLE IF NOT EXISTS private.music_soundcloud_user_generations (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    connection_generation BIGINT NOT NULL DEFAULT 0 CHECK (connection_generation >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.music_soundcloud_user_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_user_generations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_user_generations FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_user_generations IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS private.music_soundcloud_subjects (
    soundcloud_subject TEXT PRIMARY KEY CHECK (
        char_length(soundcloud_subject) BETWEEN 1 AND 128
        AND soundcloud_subject = btrim(soundcloud_subject)
    ),
    revocation_epoch BIGINT NOT NULL DEFAULT 0 CHECK (revocation_epoch >= 0),
    last_resolved_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_resolved_seq >= 0),
    last_revocation_resolved_at TIMESTAMPTZ NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.music_soundcloud_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_subjects FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_subjects FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_subjects IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS private.music_soundcloud_oauth_attempts (
    state_digest BYTEA PRIMARY KEY CHECK (pg_catalog.octet_length(state_digest) = 32),
    user_id UUID NOT NULL REFERENCES private.music_soundcloud_user_generations(user_id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES public.music_workspaces(id) ON DELETE CASCADE,
    initiating_session_generation TEXT NOT NULL CHECK (char_length(btrim(initiating_session_generation)) BETWEEN 1 AND 128),
    provider TEXT NOT NULL DEFAULT 'soundcloud' CHECK (provider = 'soundcloud'),
    expected_connection_generation BIGINT NOT NULL CHECK (expected_connection_generation >= 0),
    client_channel TEXT NOT NULL CHECK (client_channel IN ('web', 'mobile')),
    purpose TEXT NOT NULL CHECK (purpose IN ('connect', 'replace')),
    redirect_uri TEXT NOT NULL CHECK (redirect_uri ~ '^https://[^/\s]+/music/soundcloud/callback$'),
    pkce_verifier_enc BYTEA NULL,
    started_seq BIGINT NOT NULL UNIQUE CHECK (started_seq >= 1),
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'consumed', 'committed', 'invalidated', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
    consumed_at TIMESTAMPTZ NULL,
    committed_at TIMESTAMPTZ NULL,
    invalidated_at TIMESTAMPTZ NULL,
    CONSTRAINT sc_oauth_pkce_state_check CHECK (
        (state = 'pending' AND pkce_verifier_enc IS NOT NULL AND consumed_at IS NULL AND committed_at IS NULL AND invalidated_at IS NULL)
        OR (state = 'consumed' AND pkce_verifier_enc IS NULL AND consumed_at IS NOT NULL AND committed_at IS NULL AND invalidated_at IS NULL)
        OR (state = 'committed' AND pkce_verifier_enc IS NULL AND consumed_at IS NOT NULL AND committed_at IS NOT NULL AND invalidated_at IS NULL)
        OR (state = 'invalidated' AND pkce_verifier_enc IS NULL AND invalidated_at IS NOT NULL AND committed_at IS NULL)
        OR (state = 'failed' AND pkce_verifier_enc IS NULL AND committed_at IS NULL)
    )
);
CREATE INDEX IF NOT EXISTS sc_oauth_attempts_user_created_idx
    ON private.music_soundcloud_oauth_attempts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sc_oauth_attempts_workspace_idx
    ON private.music_soundcloud_oauth_attempts(workspace_id);
CREATE INDEX IF NOT EXISTS sc_oauth_attempts_active_user_idx
    ON private.music_soundcloud_oauth_attempts(user_id, state)
    WHERE state IN ('pending', 'consumed');
CREATE INDEX IF NOT EXISTS sc_oauth_attempts_pending_expires_idx
    ON private.music_soundcloud_oauth_attempts(expires_at)
    WHERE state = 'pending';
ALTER TABLE private.music_soundcloud_oauth_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_oauth_attempts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_oauth_attempts FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_oauth_attempts IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS private.music_soundcloud_connections (
    user_id UUID PRIMARY KEY REFERENCES private.music_soundcloud_user_generations(user_id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES public.music_workspaces(id) ON DELETE CASCADE,
    soundcloud_subject TEXT NOT NULL REFERENCES private.music_soundcloud_subjects(soundcloud_subject) ON DELETE RESTRICT,
    soundcloud_username TEXT NOT NULL CHECK (char_length(btrim(soundcloud_username)) BETWEEN 1 AND 128),
    soundcloud_permalink_url TEXT NULL CHECK (soundcloud_permalink_url IS NULL OR soundcloud_permalink_url ~ '^https://'),
    soundcloud_avatar_url TEXT NULL CHECK (soundcloud_avatar_url IS NULL OR soundcloud_avatar_url ~ '^https://'),
    connection_generation BIGINT NOT NULL CHECK (connection_generation >= 1),
    token_revision BIGINT NOT NULL DEFAULT 1 CHECK (token_revision >= 1),
    status TEXT NOT NULL CHECK (status IN ('connected', 'reconnect_required', 'revoked')),
    access_token_enc BYTEA NULL,
    refresh_token_enc BYTEA NULL,
    key_version SMALLINT NOT NULL DEFAULT 1 CHECK (key_version >= 1),
    token_expires_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT sc_connections_credential_wipe_check CHECK (
        (status = 'connected' AND access_token_enc IS NOT NULL AND refresh_token_enc IS NOT NULL AND token_expires_at IS NOT NULL)
        OR (status <> 'connected' AND access_token_enc IS NULL AND refresh_token_enc IS NULL AND token_expires_at IS NULL)
    )
);
CREATE INDEX IF NOT EXISTS sc_connections_workspace_idx
    ON private.music_soundcloud_connections(workspace_id);
CREATE INDEX IF NOT EXISTS sc_connections_subject_idx
    ON private.music_soundcloud_connections(soundcloud_subject);
CREATE INDEX IF NOT EXISTS sc_connections_connected_subject_idx
    ON private.music_soundcloud_connections(soundcloud_subject)
    WHERE status = 'connected';
ALTER TABLE private.music_soundcloud_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_connections FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_connections FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_connections IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS private.music_soundcloud_refresh_attempts (
    attempt_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES private.music_soundcloud_user_generations(user_id) ON DELETE CASCADE,
    soundcloud_subject TEXT NOT NULL REFERENCES private.music_soundcloud_subjects(soundcloud_subject) ON DELETE RESTRICT,
    connection_generation BIGINT NOT NULL CHECK (connection_generation >= 1),
    expected_token_revision BIGINT NOT NULL CHECK (expected_token_revision >= 1),
    state TEXT NOT NULL DEFAULT 'claimed' CHECK (state IN ('claimed', 'committed', 'failed_reconnect_required', 'aborted')),
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_expires_at TIMESTAMPTZ NOT NULL CHECK (lease_expires_at > claimed_at AND lease_expires_at <= claimed_at + interval '5 minutes'),
    committed_at TIMESTAMPTZ NULL,
    resolved_at TIMESTAMPTZ NULL,
    CONSTRAINT sc_refresh_state_times_check CHECK (
        (state = 'claimed' AND committed_at IS NULL AND resolved_at IS NULL)
        OR (state = 'committed' AND committed_at IS NOT NULL AND resolved_at IS NOT NULL)
        OR (state IN ('failed_reconnect_required', 'aborted') AND committed_at IS NULL AND resolved_at IS NOT NULL)
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS sc_refresh_one_active_idx
    ON private.music_soundcloud_refresh_attempts(user_id, connection_generation, expected_token_revision)
    WHERE state = 'claimed';
CREATE INDEX IF NOT EXISTS sc_refresh_attempts_user_claimed_idx
    ON private.music_soundcloud_refresh_attempts(user_id, claimed_at DESC);
CREATE INDEX IF NOT EXISTS sc_refresh_attempts_subject_idx
    ON private.music_soundcloud_refresh_attempts(soundcloud_subject);
CREATE INDEX IF NOT EXISTS sc_refresh_attempts_claimed_lease_idx
    ON private.music_soundcloud_refresh_attempts(lease_expires_at)
    WHERE state = 'claimed';
ALTER TABLE private.music_soundcloud_refresh_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_refresh_attempts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_refresh_attempts FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_refresh_attempts IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS private.music_soundcloud_subject_revocations (
    revocation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    soundcloud_subject TEXT NOT NULL REFERENCES private.music_soundcloud_subjects(soundcloud_subject) ON DELETE RESTRICT,
    origin_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    origin_connection_generation BIGINT NOT NULL CHECK (origin_connection_generation >= 0),
    state TEXT NOT NULL CHECK (state IN (
        'pending_remote',
        'completed',
        'ambiguous',
        'skipped_other_live_link',
        'skipped_local_only',
        'skipped_revocation_already_pending'
    )),
    lease_expires_at TIMESTAMPTZ NOT NULL,
    resolved_seq BIGINT NULL CHECK (resolved_seq IS NULL OR resolved_seq >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ NULL,
    CONSTRAINT sc_revocation_state_check CHECK (
        (state = 'pending_remote' AND resolved_at IS NULL AND resolved_seq IS NULL AND lease_expires_at > created_at)
        OR (state IN ('completed', 'ambiguous') AND resolved_at IS NOT NULL AND resolved_seq IS NOT NULL)
        OR (state IN ('skipped_other_live_link', 'skipped_local_only', 'skipped_revocation_already_pending')
            AND resolved_at IS NOT NULL AND resolved_seq IS NULL)
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS sc_subject_revocation_active_idx
    ON private.music_soundcloud_subject_revocations(soundcloud_subject)
    WHERE state = 'pending_remote';
CREATE INDEX IF NOT EXISTS sc_subject_revocations_subject_created_idx
    ON private.music_soundcloud_subject_revocations(soundcloud_subject, created_at DESC);
CREATE INDEX IF NOT EXISTS sc_subject_revocations_origin_user_idx
    ON private.music_soundcloud_subject_revocations(origin_user_id);
CREATE INDEX IF NOT EXISTS sc_subject_revocations_pending_lease_idx
    ON private.music_soundcloud_subject_revocations(lease_expires_at)
    WHERE state = 'pending_remote';
ALTER TABLE private.music_soundcloud_subject_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.music_soundcloud_subject_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.music_soundcloud_subject_revocations FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.music_soundcloud_subject_revocations IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE TABLE IF NOT EXISTS public.music_soundcloud_publishes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    workspace_id UUID NOT NULL REFERENCES public.music_workspaces(id) ON DELETE RESTRICT,
    song_id UUID NOT NULL,
    version_id UUID NOT NULL,
    audio_asset_id UUID NULL REFERENCES public.assets(id) ON DELETE SET NULL,
    audio_r2_key TEXT NOT NULL CHECK (char_length(btrim(audio_r2_key)) BETWEEN 1 AND 512),
    audio_sha256 TEXT NOT NULL CHECK (audio_sha256 ~ '^[0-9a-f]{64}$'),
    artwork_asset_id UUID NULL REFERENCES public.assets(id) ON DELETE SET NULL,
    artwork_r2_key TEXT NULL,
    artwork_version_id UUID NULL,
    artwork_sha256 TEXT NULL,
    destination_soundcloud_subject TEXT NOT NULL REFERENCES private.music_soundcloud_subjects(soundcloud_subject) ON DELETE RESTRICT,
    connection_generation BIGINT NOT NULL CHECK (connection_generation >= 1),
    idempotency_key TEXT NOT NULL CHECK (
        (erased_at IS NULL AND idempotency_key ~ '^[A-Za-z0-9._-]{8,128}$')
        OR (erased_at IS NOT NULL AND idempotency_key ~ '^erased:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    ),
    request_digest BYTEA NOT NULL CHECK (pg_catalog.octet_length(request_digest) = 32),
    sharing TEXT NOT NULL DEFAULT 'private' CHECK (sharing IN ('private', 'public')),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 255),
    description TEXT NULL CHECK (description IS NULL OR char_length(description) <= 4000),
    tag_list TEXT NULL CHECK (tag_list IS NULL OR char_length(tag_list) <= 500),
    rights_attested_at TIMESTAMPTZ NOT NULL,
    disclosure_version TEXT NOT NULL CHECK (char_length(btrim(disclosure_version)) BETWEEN 1 AND 64),
    state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'submitting', 'published', 'unknown_outcome', 'failed', 'cancelled')),
    submission_marker_at TIMESTAMPTZ NULL,
    submission_attempt_id UUID NULL UNIQUE,
    submitting_lease_expires_at TIMESTAMPTZ NULL,
    soundcloud_track_id TEXT NULL CHECK (soundcloud_track_id IS NULL OR char_length(btrim(soundcloud_track_id)) BETWEEN 1 AND 128),
    soundcloud_permalink_url TEXT NULL CHECK (soundcloud_permalink_url IS NULL OR soundcloud_permalink_url ~ '^https://'),
    error_code TEXT NULL CHECK (error_code IS NULL OR char_length(error_code) <= 128),
    erased_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, idempotency_key),
    CONSTRAINT sc_publishes_version_owner_fk FOREIGN KEY (version_id, user_id, song_id)
        REFERENCES public.music_song_versions(id, user_id, song_id) ON DELETE RESTRICT,
    CONSTRAINT sc_publishes_artwork_all_or_none CHECK (
        (artwork_asset_id IS NULL AND artwork_r2_key IS NULL AND artwork_version_id IS NULL AND artwork_sha256 IS NULL)
        OR (
            (artwork_asset_id IS NOT NULL OR state IN ('published', 'failed', 'cancelled'))
            AND artwork_r2_key IS NOT NULL
            AND char_length(btrim(artwork_r2_key)) BETWEEN 1 AND 512
            AND artwork_version_id IS NOT NULL
            AND artwork_sha256 IS NOT NULL
            AND artwork_sha256 ~ '^[0-9a-f]{64}$'
        )
    ),
    CONSTRAINT sc_publishes_marker_lease_check CHECK (
        (state = 'queued' AND submission_marker_at IS NULL AND submission_attempt_id IS NULL AND submitting_lease_expires_at IS NULL)
        OR (state = 'submitting' AND submission_marker_at IS NOT NULL AND submission_attempt_id IS NOT NULL
            AND submitting_lease_expires_at IS NOT NULL AND submitting_lease_expires_at > submission_marker_at)
        OR (state = 'published' AND submission_marker_at IS NOT NULL AND submission_attempt_id IS NOT NULL AND soundcloud_track_id IS NOT NULL)
        OR (state = 'unknown_outcome' AND submission_marker_at IS NOT NULL AND submission_attempt_id IS NOT NULL)
        OR (state IN ('failed', 'cancelled'))
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS sc_publish_one_unresolved_idx
    ON public.music_soundcloud_publishes(user_id, song_id, version_id, destination_soundcloud_subject)
    WHERE state IN ('queued', 'submitting', 'unknown_outcome');
CREATE INDEX IF NOT EXISTS sc_publishes_user_created_idx
    ON public.music_soundcloud_publishes(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sc_publishes_workspace_idx
    ON public.music_soundcloud_publishes(workspace_id);
CREATE INDEX IF NOT EXISTS sc_publishes_version_owner_idx
    ON public.music_soundcloud_publishes(version_id, user_id, song_id);
CREATE INDEX IF NOT EXISTS sc_publishes_audio_asset_idx
    ON public.music_soundcloud_publishes(audio_asset_id);
CREATE INDEX IF NOT EXISTS sc_publishes_artwork_asset_idx
    ON public.music_soundcloud_publishes(artwork_asset_id);
CREATE INDEX IF NOT EXISTS sc_publishes_subject_idx
    ON public.music_soundcloud_publishes(destination_soundcloud_subject);
CREATE INDEX IF NOT EXISTS sc_publishes_queued_submitting_idx
    ON public.music_soundcloud_publishes(state, submitting_lease_expires_at)
    WHERE state IN ('queued', 'submitting');
ALTER TABLE public.music_soundcloud_publishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.music_soundcloud_publishes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.music_soundcloud_publishes FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE public.music_soundcloud_publishes IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- =============================================================================
-- 3. Private helpers (subject normalization, paid gate, sequence barrier)
-- =============================================================================

-- Lossless canonical normalization for SoundCloud subject IDs (numeric ID or URN).
CREATE OR REPLACE FUNCTION private.normalize_soundcloud_subject(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
STRICT
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean TEXT := pg_catalog.btrim(p_raw);
    v_num TEXT;
BEGIN
    IF v_clean ~ '^[0-9]{1,32}$' THEN
        RETURN 'soundcloud:users:' || v_clean;
    END IF;
    IF v_clean ~ '^soundcloud:users:[0-9]{1,32}$' THEN
        v_num := pg_catalog.substring(v_clean, '^soundcloud:users:([0-9]{1,32})$');
        RETURN 'soundcloud:users:' || v_num;
    END IF;
    RAISE EXCEPTION 'SOUNDCLOUD_SUBJECT_INVALID';
END;
$$;
REVOKE ALL ON FUNCTION private.normalize_soundcloud_subject(TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.normalize_soundcloud_subject(TEXT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Exact 0652:43-49 paid credit_subscriptions branch + 0652:34-35 live user eligibility.
-- Excludes private.music_plan_pass_live (0652:50) and social_publish_subscriptions (0423).
-- Uses clock_timestamp() so expiry is evaluated against fresh time after lock waits.
CREATE OR REPLACE FUNCTION private.music_soundcloud_paid_subscription_active(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
          FROM public.users u
          JOIN public.credit_subscriptions s ON s.user_id = u.id
         WHERE u.id = p_user_id
           AND u.deleted_at IS NULL
           AND u.frozen_at IS NULL
           AND (u.hold_until IS NULL OR u.hold_until <= pg_catalog.clock_timestamp())
           AND s.status = 'active'
           AND s.current_period_end IS NOT NULL
           AND s.current_period_end > pg_catalog.clock_timestamp()
    );
$$;
REVOKE ALL ON FUNCTION private.music_soundcloud_paid_subscription_active(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.music_soundcloud_paid_subscription_active(UUID) TO service_role;
COMMENT ON FUNCTION private.music_soundcloud_paid_subscription_active(UUID) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Internal helper: must be called ONLY while holding FOR UPDATE on private.music_soundcloud_subjects(p_subject).
-- Resolves any expired pending_remote revocation to 'ambiguous' once using the exclusive advisory lock barrier.
CREATE OR REPLACE FUNCTION private.music_soundcloud_resolve_expired_revocations_locked(p_subject TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
    v_rev_id UUID;
    v_seq BIGINT;
BEGIN
    SELECT r.revocation_id
      INTO v_rev_id
      FROM private.music_soundcloud_subject_revocations r
     WHERE r.soundcloud_subject = p_subject
       AND r.state = 'pending_remote'
       AND r.lease_expires_at <= v_now
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN 0;
    END IF;

    -- Last lock class: exclusive advisory lock serializes resolution seq against concurrent attempt starts.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('veyrnox:music_soundcloud:event_seq_barrier', 0)
    );
    v_seq := pg_catalog.nextval('private.music_soundcloud_event_seq');
    v_now := pg_catalog.clock_timestamp();

    UPDATE private.music_soundcloud_subject_revocations
       SET state = 'ambiguous',
           resolved_seq = v_seq,
           resolved_at = v_now
     WHERE revocation_id = v_rev_id
       AND state = 'pending_remote';

    IF FOUND THEN
        UPDATE private.music_soundcloud_subjects
           SET revocation_epoch = revocation_epoch + 1,
               last_resolved_seq = v_seq,
               last_revocation_resolved_at = v_now,
               updated_at = v_now
         WHERE soundcloud_subject = p_subject;
        RETURN 1;
    END IF;
    RETURN 0;
END;
$$;
REVOKE ALL ON FUNCTION private.music_soundcloud_resolve_expired_revocations_locked(TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.music_soundcloud_resolve_expired_revocations_locked(TEXT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- =============================================================================
-- 4. Runtime kill switch RPC (serialized with starts & submission markers)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.set_music_soundcloud_runtime_enabled(p_enabled BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.music_soundcloud_runtime_state%ROWTYPE;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_enabled IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    SELECT * INTO v_state
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'SOUNDCLOUD_RUNTIME_STATE_MISSING';
    END IF;

    IF v_state.phase = 'rolled_back' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SOUNDCLOUD_ROLLED_BACK');
    END IF;

    v_now := pg_catalog.clock_timestamp();
    UPDATE private.music_soundcloud_runtime_state
       SET phase = CASE WHEN p_enabled THEN 'enabled' ELSE 'disabled' END,
           starts_enabled = p_enabled,
           sends_enabled = p_enabled,
           updated_at = v_now
     WHERE id = true
    RETURNING * INTO v_state;

    RETURN jsonb_build_object(
        'ok', true,
        'phase', v_state.phase,
        'starts_enabled', v_state.starts_enabled,
        'sends_enabled', v_state.sends_enabled
    );
END;
$$;
REVOKE ALL ON FUNCTION public.set_music_soundcloud_runtime_enabled(BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_music_soundcloud_runtime_enabled(BOOLEAN) TO service_role;
COMMENT ON FUNCTION public.set_music_soundcloud_runtime_enabled(BOOLEAN) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- =============================================================================
-- 5. OAuth attempt creation, single-use consume, conditional commit, isolated
--    failed-callback cleanup, disconnect, and revocation resolution
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_soundcloud_oauth_attempt(
    p_user_id UUID,
    p_workspace_id UUID,
    p_initiating_session_generation TEXT,
    p_client_channel TEXT,
    p_purpose TEXT,
    p_redirect_uri TEXT,
    p_state_digest BYTEA,
    p_pkce_verifier_enc BYTEA,
    p_ttl_seconds INTEGER DEFAULT 600
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_gen BIGINT;
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_now TIMESTAMPTZ;
    v_seq BIGINT;
    v_expires_at TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_workspace_id IS NULL
       OR p_initiating_session_generation IS NULL OR char_length(btrim(p_initiating_session_generation)) = 0
       OR p_client_channel IS NULL OR p_client_channel NOT IN ('web', 'mobile')
       OR p_purpose IS NULL OR p_purpose NOT IN ('connect', 'replace')
       OR p_redirect_uri IS NULL OR p_redirect_uri !~ '^https://[^/\s]+/music/soundcloud/callback$'
       OR p_state_digest IS NULL OR pg_catalog.octet_length(p_state_digest) <> 32
       OR p_pkce_verifier_enc IS NULL OR pg_catalog.octet_length(p_pkce_verifier_enc) < 16
       OR p_ttl_seconds IS NULL OR p_ttl_seconds < 30 OR p_ttl_seconds > 600 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Canonical lock order: 1) runtime_state -> 2) users -> 3) user_generations -> 4) workspace/subscription -> 5) shared advisory lock.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND OR NOT v_runtime.starts_enabled THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    INSERT INTO private.music_soundcloud_user_generations (user_id, connection_generation, updated_at)
    VALUES (p_user_id, 0, pg_catalog.clock_timestamp())
    ON CONFLICT (user_id) DO NOTHING;

    SELECT connection_generation INTO v_gen
      FROM private.music_soundcloud_user_generations
     WHERE user_id = p_user_id
     FOR UPDATE;

    PERFORM 1 FROM public.music_workspaces w
     WHERE w.id = p_workspace_id AND w.user_id = p_user_id AND w.status = 'active'
     FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'WORKSPACE_NOT_FOUND');
    END IF;

    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        IF v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > pg_catalog.clock_timestamp()) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'PAID_PLAN_REQUIRED');
    END IF;

    -- Expire abandoned pending rows for this user.
    v_now := pg_catalog.clock_timestamp();
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'invalidated',
           pkce_verifier_enc = NULL,
           invalidated_at = v_now
     WHERE user_id = p_user_id
       AND state = 'pending'
       AND expires_at <= v_now;

    -- Last lock class: shared advisory lock serializes start seq against exclusive resolution barrier.
    PERFORM pg_catalog.pg_advisory_xact_lock_shared(
        pg_catalog.hashtextextended('veyrnox:music_soundcloud:event_seq_barrier', 0)
    );
    v_seq := pg_catalog.nextval('private.music_soundcloud_event_seq');
    v_now := pg_catalog.clock_timestamp();
    v_expires_at := v_now + pg_catalog.make_interval(secs => p_ttl_seconds);

    INSERT INTO private.music_soundcloud_oauth_attempts (
        state_digest,
        user_id,
        workspace_id,
        initiating_session_generation,
        provider,
        expected_connection_generation,
        client_channel,
        purpose,
        redirect_uri,
        pkce_verifier_enc,
        started_seq,
        state,
        created_at,
        expires_at
    ) VALUES (
        p_state_digest,
        p_user_id,
        p_workspace_id,
        btrim(p_initiating_session_generation),
        'soundcloud',
        v_gen,
        p_client_channel,
        p_purpose,
        p_redirect_uri,
        p_pkce_verifier_enc,
        v_seq,
        'pending',
        v_now,
        v_expires_at
    );

    RETURN jsonb_build_object(
        'ok', true,
        'expected_connection_generation', v_gen,
        'started_seq', v_seq,
        'expires_at', v_expires_at
    );
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'STATE_DIGEST_COLLISION');
END;
$$;
REVOKE ALL ON FUNCTION public.create_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, INTEGER) TO service_role;
COMMENT ON FUNCTION public.create_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.consume_soundcloud_oauth_attempt(
    p_user_id UUID,
    p_workspace_id UUID,
    p_initiating_session_generation TEXT,
    p_client_channel TEXT,
    p_redirect_uri TEXT,
    p_state_digest BYTEA
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_gen BIGINT;
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_attempt private.music_soundcloud_oauth_attempts%ROWTYPE;
    v_verifier BYTEA;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_workspace_id IS NULL OR p_state_digest IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Canonical lock order: 1) runtime_state -> 2) users -> 3) user_generations -> 4) oauth_attempt -> 5) subscription.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND OR NOT v_runtime.starts_enabled THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    SELECT connection_generation INTO v_gen
      FROM private.music_soundcloud_user_generations
     WHERE user_id = p_user_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ATTEMPT_NOT_FOUND');
    END IF;

    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        IF v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > pg_catalog.clock_timestamp()) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'PAID_PLAN_REQUIRED');
    END IF;

    SELECT * INTO v_attempt
      FROM private.music_soundcloud_oauth_attempts
     WHERE state_digest = p_state_digest
     FOR UPDATE;

    IF NOT FOUND
       OR v_attempt.user_id <> p_user_id
       OR v_attempt.workspace_id <> p_workspace_id
       OR v_attempt.initiating_session_generation <> btrim(COALESCE(p_initiating_session_generation, ''))
       OR v_attempt.client_channel <> COALESCE(p_client_channel, '')
       OR v_attempt.provider <> 'soundcloud'
       OR v_attempt.redirect_uri <> COALESCE(p_redirect_uri, '') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_BINDING_MISMATCH');
    END IF;

    v_now := pg_catalog.clock_timestamp();

    IF v_attempt.state <> 'pending' OR v_attempt.invalidated_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_NOT_PENDING');
    END IF;

    IF v_attempt.expires_at <= v_now THEN
        UPDATE private.music_soundcloud_oauth_attempts
           SET state = 'invalidated',
               pkce_verifier_enc = NULL,
               invalidated_at = v_now
         WHERE state_digest = p_state_digest
           AND state = 'pending';
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_EXPIRED');
    END IF;

    IF v_attempt.expected_connection_generation <> v_gen THEN
        UPDATE private.music_soundcloud_oauth_attempts
           SET state = 'invalidated',
               pkce_verifier_enc = NULL,
               invalidated_at = v_now
         WHERE state_digest = p_state_digest
           AND state = 'pending';
        RETURN jsonb_build_object('ok', false, 'code', 'GENERATION_MISMATCH');
    END IF;

    v_verifier := v_attempt.pkce_verifier_enc;
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'consumed',
           pkce_verifier_enc = NULL,
           consumed_at = v_now
     WHERE state_digest = p_state_digest
       AND state = 'pending';

    RETURN jsonb_build_object(
        'ok', true,
        'pkce_verifier_enc_hex', pg_catalog.encode(v_verifier, 'hex'),
        'expected_connection_generation', v_attempt.expected_connection_generation,
        'purpose', v_attempt.purpose,
        'started_seq', v_attempt.started_seq,
        'redirect_uri', v_attempt.redirect_uri
    );
END;
$$;
REVOKE ALL ON FUNCTION public.consume_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, BYTEA) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, BYTEA) TO service_role;
COMMENT ON FUNCTION public.consume_soundcloud_oauth_attempt(UUID, UUID, TEXT, TEXT, TEXT, BYTEA) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.commit_soundcloud_callback(
    p_user_id UUID,
    p_workspace_id UUID,
    p_initiating_session_generation TEXT,
    p_client_channel TEXT,
    p_purpose TEXT,
    p_state_digest BYTEA,
    p_raw_soundcloud_subject TEXT,
    p_soundcloud_username TEXT,
    p_soundcloud_permalink_url TEXT,
    p_soundcloud_avatar_url TEXT,
    p_access_token_enc BYTEA,
    p_refresh_token_enc BYTEA,
    p_key_version SMALLINT,
    p_token_expires_at TIMESTAMPTZ,
    p_has_old_remote_token BOOLEAN DEFAULT false,
    p_revocation_lease_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_gen BIGINT;
    v_new_gen BIGINT;
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_subject TEXT;
    v_old_subject TEXT;
    v_subject_row private.music_soundcloud_subjects%ROWTYPE;
    v_existing private.music_soundcloud_connections%ROWTYPE;
    v_has_existing BOOLEAN := false;
    v_attempt private.music_soundcloud_oauth_attempts%ROWTYPE;
    v_lock_subjects TEXT[];
    v_s TEXT;
    v_now TIMESTAMPTZ;
    v_attempt_updated INTEGER := 0;
    v_old_revocation_id UUID := NULL;
    v_old_revocation_state TEXT := NULL;
    v_old_revocation_lease TIMESTAMPTZ := NULL;
    v_replaced_revocation_handoff JSONB := NULL;
BEGIN
    IF p_user_id IS NULL OR p_workspace_id IS NULL OR p_state_digest IS NULL
       OR p_raw_soundcloud_subject IS NULL OR p_soundcloud_username IS NULL
       OR char_length(btrim(p_soundcloud_username)) = 0
       OR p_access_token_enc IS NULL OR p_refresh_token_enc IS NULL
       OR p_key_version IS NULL OR p_key_version < 1
       OR p_token_expires_at IS NULL
       OR p_revocation_lease_seconds IS NULL OR p_revocation_lease_seconds < 10 OR p_revocation_lease_seconds > 300 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    v_subject := private.normalize_soundcloud_subject(p_raw_soundcloud_subject);

    -- Strict canonical lock order:
    -- 1) runtime_state -> 2) users -> 3) user_generations -> 4) subjects in stable COLLATE "C" byte order
    -- -> 5) connection -> 6) oauth_attempt -> 7) workspace & subscription.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND OR NOT v_runtime.starts_enabled THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    SELECT connection_generation INTO v_gen
      FROM private.music_soundcloud_user_generations
     WHERE user_id = p_user_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ATTEMPT_NOT_FOUND');
    END IF;

    -- Read current subject (if any) without locking connection yet so we acquire canonical subjects
    -- in stable byte order (old + new on replacement) BEFORE locking connection.
    SELECT soundcloud_subject INTO v_old_subject
      FROM private.music_soundcloud_connections
     WHERE user_id = p_user_id;

    IF v_old_subject IS NOT NULL AND v_old_subject <> v_subject THEN
        SELECT ARRAY(
            SELECT s FROM unnest(ARRAY[v_old_subject, v_subject]) AS s
             ORDER BY s COLLATE "C"
        ) INTO v_lock_subjects;
    ELSE
        v_lock_subjects := ARRAY[v_subject];
    END IF;

    FOREACH v_s IN ARRAY v_lock_subjects LOOP
        INSERT INTO private.music_soundcloud_subjects (soundcloud_subject)
        VALUES (v_s)
        ON CONFLICT (soundcloud_subject) DO NOTHING;
    END LOOP;

    FOREACH v_s IN ARRAY v_lock_subjects LOOP
        PERFORM 1
          FROM private.music_soundcloud_subjects
         WHERE soundcloud_subject = v_s
         FOR UPDATE;
        PERFORM private.music_soundcloud_resolve_expired_revocations_locked(v_s);
    END LOOP;

    SELECT * INTO v_subject_row
      FROM private.music_soundcloud_subjects
     WHERE soundcloud_subject = v_subject;

    SELECT * INTO v_existing
      FROM private.music_soundcloud_connections
     WHERE user_id = p_user_id
     FOR UPDATE;
    v_has_existing := FOUND;

    -- Revalidate old subject did not change before lock (defensive).
    IF v_has_existing AND v_existing.soundcloud_subject <> v_subject AND NOT (v_existing.soundcloud_subject = ANY(v_lock_subjects)) THEN
        RAISE EXCEPTION 'SOUNDCLOUD_SUBJECT_LOCK_RETRY';
    END IF;

    SELECT * INTO v_attempt
      FROM private.music_soundcloud_oauth_attempts
     WHERE state_digest = p_state_digest
     FOR UPDATE;

    -- Immediate existence check before any subsequent query can overwrite FOUND.
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_NOT_FOUND');
    END IF;

    IF v_attempt.user_id IS DISTINCT FROM p_user_id
       OR v_attempt.workspace_id IS DISTINCT FROM p_workspace_id
       OR v_attempt.initiating_session_generation IS DISTINCT FROM btrim(COALESCE(p_initiating_session_generation, ''))
       OR v_attempt.client_channel IS DISTINCT FROM COALESCE(p_client_channel, '')
       OR v_attempt.purpose IS DISTINCT FROM COALESCE(p_purpose, '')
       OR v_attempt.provider IS DISTINCT FROM 'soundcloud' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_BINDING_MISMATCH');
    END IF;

    IF v_attempt.state IS DISTINCT FROM 'consumed' OR v_attempt.invalidated_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_NOT_CONSUMED');
    END IF;

    IF v_attempt.expected_connection_generation IS DISTINCT FROM v_gen THEN
        RETURN jsonb_build_object('ok', false, 'code', 'GENERATION_MISMATCH');
    END IF;

    PERFORM 1 FROM public.music_workspaces w
     WHERE w.id = p_workspace_id AND w.user_id = p_user_id AND w.status = 'active'
     FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'WORKSPACE_NOT_FOUND');
    END IF;

    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    v_now := pg_catalog.clock_timestamp();

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        IF v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > v_now) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'PAID_PLAN_REQUIRED');
    END IF;

    IF v_attempt.expires_at <= v_now THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_EXPIRED');
    END IF;

    -- Subject revocation barrier: no active pending_remote AND strict sequence ordering.
    IF EXISTS (
        SELECT 1 FROM private.music_soundcloud_subject_revocations r
         WHERE r.soundcloud_subject = v_subject
           AND r.state = 'pending_remote'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SUBJECT_REVOCATION_PENDING');
    END IF;

    IF v_attempt.started_seq <= v_subject_row.last_resolved_seq THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_PRECEDES_REVOCATION');
    END IF;

    -- Explicit replacement confirmation required when replacing a live link to a different subject.
    IF v_has_existing AND v_existing.status = 'connected'
       AND v_existing.soundcloud_subject <> v_subject
       AND v_attempt.purpose <> 'replace' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REPLACEMENT_CONFIRMATION_REQUIRED');
    END IF;

    -- Transition EXACTLY ONE bound consumed attempt before any durable generation or link change.
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'committed',
           committed_at = v_now
     WHERE state_digest = p_state_digest
       AND user_id = p_user_id
       AND state = 'consumed'
       AND invalidated_at IS NULL;
    GET DIAGNOSTICS v_attempt_updated = ROW_COUNT;
    IF v_attempt_updated <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'OAUTH_ATTEMPT_NOT_CONSUMED');
    END IF;

    -- Commit the new connection generation.
    v_new_gen := v_gen + 1;
    UPDATE private.music_soundcloud_user_generations
       SET connection_generation = v_new_gen,
           updated_at = v_now
     WHERE user_id = p_user_id;

    -- Invalidate any other pending/consumed attempts for this user.
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'invalidated',
           pkce_verifier_enc = NULL,
           invalidated_at = v_now
     WHERE user_id = p_user_id
       AND state_digest <> p_state_digest
       AND state IN ('pending', 'consumed');

    -- Abort any claimed refresh attempts from prior generations.
    UPDATE private.music_soundcloud_refresh_attempts
       SET state = 'aborted',
           resolved_at = v_now
     WHERE user_id = p_user_id
       AND state = 'claimed';

    -- Cancel unsent queued publishes from prior generations (replacement changes destination/generation).
    IF v_has_existing THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled',
               error_code = 'connection_replaced',
               updated_at = v_now
         WHERE user_id = p_user_id
           AND state = 'queued';
    END IF;

    INSERT INTO private.music_soundcloud_connections (
        user_id,
        workspace_id,
        soundcloud_subject,
        soundcloud_username,
        soundcloud_permalink_url,
        soundcloud_avatar_url,
        connection_generation,
        token_revision,
        status,
        access_token_enc,
        refresh_token_enc,
        key_version,
        token_expires_at,
        created_at,
        updated_at
    ) VALUES (
        p_user_id,
        p_workspace_id,
        v_subject,
        btrim(p_soundcloud_username),
        p_soundcloud_permalink_url,
        p_soundcloud_avatar_url,
        v_new_gen,
        1,
        'connected',
        p_access_token_enc,
        p_refresh_token_enc,
        p_key_version,
        p_token_expires_at,
        v_now,
        v_now
    )
    ON CONFLICT (user_id) DO UPDATE SET
        workspace_id = EXCLUDED.workspace_id,
        soundcloud_subject = EXCLUDED.soundcloud_subject,
        soundcloud_username = EXCLUDED.soundcloud_username,
        soundcloud_permalink_url = EXCLUDED.soundcloud_permalink_url,
        soundcloud_avatar_url = EXCLUDED.soundcloud_avatar_url,
        connection_generation = EXCLUDED.connection_generation,
        token_revision = 1,
        status = 'connected',
        access_token_enc = EXCLUDED.access_token_enc,
        refresh_token_enc = EXCLUDED.refresh_token_enc,
        key_version = EXCLUDED.key_version,
        token_expires_at = EXCLUDED.token_expires_at,
        updated_at = v_now;

    -- Replacement of a different previously connected subject uses the same subject-revocation protocol.
    IF v_has_existing AND v_existing.status = 'connected' AND v_existing.soundcloud_subject <> v_subject THEN
        IF EXISTS (
            SELECT 1 FROM private.music_soundcloud_connections c
             WHERE c.soundcloud_subject = v_existing.soundcloud_subject
               AND c.status = 'connected'
        ) THEN
            v_old_revocation_state := 'skipped_other_live_link';
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_existing.soundcloud_subject, p_user_id, v_existing.connection_generation,
                v_old_revocation_state, v_now, v_now, v_now
            ) RETURNING revocation_id INTO v_old_revocation_id;
        ELSIF EXISTS (
            SELECT 1 FROM private.music_soundcloud_subject_revocations r
             WHERE r.soundcloud_subject = v_existing.soundcloud_subject
               AND r.state = 'pending_remote'
        ) THEN
            v_old_revocation_state := 'skipped_revocation_already_pending';
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_existing.soundcloud_subject, p_user_id, v_existing.connection_generation,
                v_old_revocation_state, v_now, v_now, v_now
            ) RETURNING revocation_id INTO v_old_revocation_id;
        ELSIF NOT COALESCE(p_has_old_remote_token, false) THEN
            v_old_revocation_state := 'skipped_local_only';
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_existing.soundcloud_subject, p_user_id, v_existing.connection_generation,
                v_old_revocation_state, v_now, v_now, v_now
            ) RETURNING revocation_id INTO v_old_revocation_id;
        ELSE
            v_old_revocation_state := 'pending_remote';
            v_old_revocation_lease := v_now + pg_catalog.make_interval(secs => p_revocation_lease_seconds);
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at
            ) VALUES (
                v_existing.soundcloud_subject, p_user_id, v_existing.connection_generation,
                'pending_remote', v_old_revocation_lease, v_now
            ) RETURNING revocation_id INTO v_old_revocation_id;
            v_replaced_revocation_handoff := jsonb_build_object(
                'revocation_id', v_old_revocation_id,
                'lease_expires_at', v_old_revocation_lease,
                'user_id', p_user_id,
                'workspace_id', v_existing.workspace_id,
                'soundcloud_subject', v_existing.soundcloud_subject,
                'connection_generation', v_existing.connection_generation,
                'token_revision', v_existing.token_revision,
                'key_version', v_existing.key_version,
                'access_token_enc_hex', pg_catalog.encode(v_existing.access_token_enc, 'hex')
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'connected', true,
        'soundcloud_subject', v_subject,
        'username', btrim(p_soundcloud_username),
        'permalink_url', p_soundcloud_permalink_url,
        'avatar_url', p_soundcloud_avatar_url,
        'connection_generation', v_new_gen,
        'token_revision', 1,
        'replaced_revocation_id', v_old_revocation_id,
        'replaced_revocation_state', v_old_revocation_state,
        'replaced_revocation_handoff', v_replaced_revocation_handoff
    );
END;
$$;
REVOKE ALL ON FUNCTION public.commit_soundcloud_callback(UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_soundcloud_callback(UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ, BOOLEAN, INTEGER) TO service_role;
COMMENT ON FUNCTION public.commit_soundcloud_callback(UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ, BOOLEAN, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Isolated failed-callback cleanup (completely separate from disconnect/erasure).
-- Must transition EXACTLY ONE consumed attempt to 'failed' before any remote action.
-- Never touches committed attempts, live connections, generations, or queued publishes.
CREATE OR REPLACE FUNCTION public.cleanup_failed_soundcloud_callback(
    p_user_id UUID,
    p_state_digest BYTEA,
    p_raw_soundcloud_subject TEXT DEFAULT NULL,
    p_has_transient_token BOOLEAN DEFAULT false,
    p_lease_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_gen BIGINT;
    v_subject TEXT := NULL;
    v_changed INTEGER := 0;
    v_now TIMESTAMPTZ;
    v_revocation_id UUID := NULL;
    v_revocation_state TEXT := NULL;
BEGIN
    IF p_user_id IS NULL OR p_state_digest IS NULL
       OR p_lease_seconds IS NULL OR p_lease_seconds < 10 OR p_lease_seconds > 300 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT', 'should_revoke_remote', false);
    END IF;

    IF p_raw_soundcloud_subject IS NOT NULL THEN
        v_subject := private.normalize_soundcloud_subject(p_raw_soundcloud_subject);
    END IF;

    -- Lock order: 1) users -> 2) user_generations -> 3) subject (if known) -> 4) oauth_attempt.
    PERFORM 1 FROM public.users WHERE id = p_user_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'changed', 0, 'should_revoke_remote', false);
    END IF;

    SELECT connection_generation INTO v_gen
      FROM private.music_soundcloud_user_generations
     WHERE user_id = p_user_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'changed', 0, 'should_revoke_remote', false);
    END IF;

    -- User lock serializes callback and erasure writers. Probe without taking
    -- the attempt lock ahead of the subject, then repeat the predicate below.
    IF NOT EXISTS (
        SELECT 1 FROM private.music_soundcloud_oauth_attempts
         WHERE state_digest = p_state_digest
           AND user_id = p_user_id
           AND expected_connection_generation = v_gen
           AND state = 'consumed'
           AND invalidated_at IS NULL
    ) THEN
        RETURN jsonb_build_object('ok', true, 'changed', 0, 'should_revoke_remote', false);
    END IF;

    IF v_subject IS NOT NULL THEN
        INSERT INTO private.music_soundcloud_subjects (soundcloud_subject)
        VALUES (v_subject)
        ON CONFLICT (soundcloud_subject) DO NOTHING;

        PERFORM 1 FROM private.music_soundcloud_subjects WHERE soundcloud_subject = v_subject FOR UPDATE;
        PERFORM private.music_soundcloud_resolve_expired_revocations_locked(v_subject);
    END IF;

    -- Finalize ONLY this unfinished consumed attempt. Zero rows changed -> STOP immediately.
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'failed',
           pkce_verifier_enc = NULL
     WHERE state_digest = p_state_digest
       AND user_id = p_user_id
       AND expected_connection_generation = v_gen
       AND state = 'consumed'
       AND invalidated_at IS NULL;
    GET DIAGNOSTICS v_changed = ROW_COUNT;

    IF v_changed <> 1 THEN
        RETURN jsonb_build_object(
            'ok', true,
            'changed', v_changed,
            'should_revoke_remote', false,
            'revocation_id', NULL,
            'revocation_state', NULL
        );
    END IF;

    IF v_subject IS NULL OR NOT COALESCE(p_has_transient_token, false) THEN
        RETURN jsonb_build_object(
            'ok', true,
            'changed', 1,
            'should_revoke_remote', false,
            'revocation_id', NULL,
            'revocation_state', 'skipped_local_only'
        );
    END IF;

    v_now := pg_catalog.clock_timestamp();

    -- Under subject lock, check ALL live links (including the same user).
    IF EXISTS (
        SELECT 1 FROM private.music_soundcloud_connections c
         WHERE c.soundcloud_subject = v_subject
           AND c.status = 'connected'
    ) THEN
        v_revocation_state := 'skipped_other_live_link';
        INSERT INTO private.music_soundcloud_subject_revocations (
            soundcloud_subject, origin_user_id, origin_connection_generation,
            state, lease_expires_at, created_at, resolved_at
        ) VALUES (
            v_subject, p_user_id, v_gen,
            v_revocation_state, v_now, v_now, v_now
        ) RETURNING revocation_id INTO v_revocation_id;

        RETURN jsonb_build_object(
            'ok', true,
            'changed', 1,
            'should_revoke_remote', false,
            'revocation_id', v_revocation_id,
            'revocation_state', v_revocation_state
        );
    END IF;

    IF EXISTS (
        SELECT 1 FROM private.music_soundcloud_subject_revocations r
         WHERE r.soundcloud_subject = v_subject
           AND r.state = 'pending_remote'
    ) THEN
        v_revocation_state := 'skipped_revocation_already_pending';
        INSERT INTO private.music_soundcloud_subject_revocations (
            soundcloud_subject, origin_user_id, origin_connection_generation,
            state, lease_expires_at, created_at, resolved_at
        ) VALUES (
            v_subject, p_user_id, v_gen,
            v_revocation_state, v_now, v_now, v_now
        ) RETURNING revocation_id INTO v_revocation_id;

        RETURN jsonb_build_object(
            'ok', true,
            'changed', 1,
            'should_revoke_remote', false,
            'revocation_id', v_revocation_id,
            'revocation_state', v_revocation_state
        );
    END IF;

    INSERT INTO private.music_soundcloud_subject_revocations (
        soundcloud_subject, origin_user_id, origin_connection_generation,
        state, lease_expires_at, created_at
    ) VALUES (
        v_subject, p_user_id, v_gen,
        'pending_remote', v_now + pg_catalog.make_interval(secs => p_lease_seconds), v_now
    ) RETURNING revocation_id INTO v_revocation_id;

    RETURN jsonb_build_object(
        'ok', true,
        'changed', 1,
        'should_revoke_remote', true,
        'revocation_id', v_revocation_id,
        'revocation_state', 'pending_remote',
        'soundcloud_subject', v_subject
    );
END;
$$;
REVOKE ALL ON FUNCTION public.cleanup_failed_soundcloud_callback(UUID, BYTEA, TEXT, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_failed_soundcloud_callback(UUID, BYTEA, TEXT, BOOLEAN, INTEGER) TO service_role;
COMMENT ON FUNCTION public.cleanup_failed_soundcloud_callback(UUID, BYTEA, TEXT, BOOLEAN, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Always-on user disconnect: succeeds locally even when disabled, rolled back, frozen,
-- unpaid, without encryption keys, or while another revocation is pending.
CREATE OR REPLACE FUNCTION public.disconnect_soundcloud_connection(
    p_user_id UUID,
    p_has_remote_token BOOLEAN DEFAULT false,
    p_lease_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_gen BIGINT;
    v_new_gen BIGINT;
    v_subject TEXT;
    v_conn private.music_soundcloud_connections%ROWTYPE;
    v_had_connected BOOLEAN := false;
    v_now TIMESTAMPTZ;
    v_revocation_id UUID := NULL;
    v_revocation_state TEXT := NULL;
    v_revocation_lease TIMESTAMPTZ := NULL;
    v_should_revoke_remote BOOLEAN := false;
    v_revocation_handoff JSONB := NULL;
BEGIN
    IF p_user_id IS NULL
       OR p_lease_seconds IS NULL OR p_lease_seconds < 10 OR p_lease_seconds > 300 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Lock order: 1) users -> 2) user_generations -> 3) subject (if any) -> 4) connection/attempts/publishes.
    PERFORM 1 FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND');
    END IF;

    v_now := pg_catalog.clock_timestamp();

    INSERT INTO private.music_soundcloud_user_generations (user_id, connection_generation, updated_at)
    VALUES (p_user_id, 0, v_now)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT connection_generation INTO v_gen
      FROM private.music_soundcloud_user_generations
     WHERE user_id = p_user_id
     FOR UPDATE;

    SELECT soundcloud_subject INTO v_subject
      FROM private.music_soundcloud_connections
     WHERE user_id = p_user_id;

    IF v_subject IS NOT NULL THEN
        PERFORM 1 FROM private.music_soundcloud_subjects WHERE soundcloud_subject = v_subject FOR UPDATE;
        PERFORM private.music_soundcloud_resolve_expired_revocations_locked(v_subject);
    END IF;

    SELECT * INTO v_conn
      FROM private.music_soundcloud_connections
     WHERE user_id = p_user_id
     FOR UPDATE;
    IF FOUND THEN
        v_had_connected := (v_conn.status = 'connected');
    END IF;

    v_now := pg_catalog.clock_timestamp();
    v_new_gen := v_gen + 1;

    -- Always bump generation (even before first link) to fence any in-flight OAuth attempt.
    UPDATE private.music_soundcloud_user_generations
       SET connection_generation = v_new_gen,
           updated_at = v_now
     WHERE user_id = p_user_id;

    -- Invalidate ALL pending and consumed OAuth attempts and wipe PKCE ciphertext.
    UPDATE private.music_soundcloud_oauth_attempts
       SET state = 'invalidated',
           pkce_verifier_enc = NULL,
           invalidated_at = v_now
     WHERE user_id = p_user_id
       AND state IN ('pending', 'consumed');

    -- Abort all claimed refresh attempts.
    UPDATE private.music_soundcloud_refresh_attempts
       SET state = 'aborted',
           resolved_at = v_now
     WHERE user_id = p_user_id
       AND state = 'claimed';

    -- Cancel all unsent queued publishes (never alters submitting/unknown_outcome fences).
    UPDATE public.music_soundcloud_publishes
       SET state = 'cancelled',
           error_code = 'disconnected',
           updated_at = v_now
     WHERE user_id = p_user_id
       AND state = 'queued';

    -- Wipe local credentials before any remote HTTP call.
    IF v_conn.user_id IS NOT NULL THEN
        UPDATE private.music_soundcloud_connections
           SET status = 'revoked',
               connection_generation = v_new_gen,
               access_token_enc = NULL,
               refresh_token_enc = NULL,
               token_expires_at = NULL,
               updated_at = v_now
         WHERE user_id = p_user_id;
    END IF;

    -- Subject-locked remote revocation evaluation (only if user previously had a subject).
    IF v_subject IS NOT NULL AND v_had_connected THEN
        IF EXISTS (
            SELECT 1 FROM private.music_soundcloud_connections c
             WHERE c.soundcloud_subject = v_subject
               AND c.status = 'connected'
        ) THEN
            v_revocation_state := 'skipped_other_live_link';
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_subject, p_user_id, v_new_gen,
                v_revocation_state, v_now, v_now, v_now
            ) RETURNING revocation_id INTO v_revocation_id;
        ELSIF EXISTS (
            SELECT 1 FROM private.music_soundcloud_subject_revocations r
             WHERE r.soundcloud_subject = v_subject
               AND r.state = 'pending_remote'
        ) THEN
            v_revocation_state := 'skipped_revocation_already_pending';
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_subject, p_user_id, v_new_gen,
                v_revocation_state, v_now, v_now, v_now
            ) RETURNING revocation_id INTO v_revocation_id;
        ELSIF NOT COALESCE(p_has_remote_token, false) THEN
            v_revocation_state := 'skipped_local_only';
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_subject, p_user_id, v_new_gen,
                v_revocation_state, v_now, v_now, v_now
            ) RETURNING revocation_id INTO v_revocation_id;
        ELSE
            v_revocation_state := 'pending_remote';
            v_should_revoke_remote := true;
            v_revocation_lease := v_now + pg_catalog.make_interval(secs => p_lease_seconds);
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at
            ) VALUES (
                v_subject, p_user_id, v_new_gen,
                'pending_remote', v_revocation_lease, v_now
            ) RETURNING revocation_id INTO v_revocation_id;
            v_revocation_handoff := jsonb_build_object(
                'revocation_id', v_revocation_id,
                'lease_expires_at', v_revocation_lease,
                'user_id', p_user_id,
                'workspace_id', v_conn.workspace_id,
                'soundcloud_subject', v_conn.soundcloud_subject,
                'connection_generation', v_conn.connection_generation,
                'token_revision', v_conn.token_revision,
                'key_version', v_conn.key_version,
                'access_token_enc_hex', pg_catalog.encode(v_conn.access_token_enc, 'hex')
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'disconnected', true,
        'connection_generation', v_new_gen,
        'should_revoke_remote', v_should_revoke_remote,
        'revocation_id', v_revocation_id,
        'revocation_state', v_revocation_state,
        'soundcloud_subject', v_subject,
        'revocation_handoff', v_revocation_handoff
    );
END;
$$;
REVOKE ALL ON FUNCTION public.disconnect_soundcloud_connection(UUID, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.disconnect_soundcloud_connection(UUID, BOOLEAN, INTEGER) TO service_role;
COMMENT ON FUNCTION public.disconnect_soundcloud_connection(UUID, BOOLEAN, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Resolver: takes ONLY subject -> revocation -> exclusive advisory lock (never locks users).
CREATE OR REPLACE FUNCTION public.resolve_soundcloud_subject_revocation(
    p_revocation_id UUID,
    p_outcome TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_subject TEXT;
    v_rev private.music_soundcloud_subject_revocations%ROWTYPE;
    v_final_state TEXT;
    v_now TIMESTAMPTZ;
    v_seq BIGINT;
BEGIN
    IF p_revocation_id IS NULL OR p_outcome IS NULL OR p_outcome NOT IN ('completed', 'ambiguous') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    SELECT soundcloud_subject INTO v_subject
      FROM private.music_soundcloud_subject_revocations
     WHERE revocation_id = p_revocation_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REVOCATION_NOT_FOUND');
    END IF;

    -- Lock order: subject -> revocation -> exclusive advisory lock.
    PERFORM 1 FROM private.music_soundcloud_subjects WHERE soundcloud_subject = v_subject FOR UPDATE;

    SELECT * INTO v_rev
      FROM private.music_soundcloud_subject_revocations
     WHERE revocation_id = p_revocation_id
     FOR UPDATE;

    IF NOT FOUND OR v_rev.state <> 'pending_remote' THEN
        RETURN jsonb_build_object(
            'ok', true,
            'already_resolved', true,
            'state', v_rev.state,
            'resolved_seq', v_rev.resolved_seq
        );
    END IF;

    v_now := pg_catalog.clock_timestamp();
    v_final_state := CASE WHEN v_rev.lease_expires_at <= v_now THEN 'ambiguous' ELSE p_outcome END;

    -- Last lock class: exclusive advisory lock serializes resolution seq against concurrent starts.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('veyrnox:music_soundcloud:event_seq_barrier', 0)
    );
    v_seq := pg_catalog.nextval('private.music_soundcloud_event_seq');
    v_now := pg_catalog.clock_timestamp();

    UPDATE private.music_soundcloud_subject_revocations
       SET state = v_final_state,
           resolved_seq = v_seq,
           resolved_at = v_now
     WHERE revocation_id = p_revocation_id
       AND state = 'pending_remote';

    UPDATE private.music_soundcloud_subjects
       SET revocation_epoch = revocation_epoch + 1,
           last_resolved_seq = v_seq,
           last_revocation_resolved_at = v_now,
           updated_at = v_now
     WHERE soundcloud_subject = v_subject;

    RETURN jsonb_build_object(
        'ok', true,
        'already_resolved', false,
        'state', v_final_state,
        'resolved_seq', v_seq
    );
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_soundcloud_subject_revocation(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_soundcloud_subject_revocation(UUID, TEXT) TO service_role;
COMMENT ON FUNCTION public.resolve_soundcloud_subject_revocation(UUID, TEXT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Independent sweep for expired pending_remote revocations (by candidate IDs, re-acquiring in lock order).
CREATE OR REPLACE FUNCTION public.recover_expired_soundcloud_revocations(p_limit INTEGER DEFAULT 50)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_ids UUID[];
    v_id UUID;
    v_res JSONB;
    v_count INTEGER := 0;
BEGIN
    SELECT ARRAY(
        SELECT r.revocation_id
          FROM private.music_soundcloud_subject_revocations r
         WHERE r.state = 'pending_remote'
           AND r.lease_expires_at <= pg_catalog.clock_timestamp()
         ORDER BY r.lease_expires_at ASC
         LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
    ) INTO v_ids;

    IF v_ids IS NULL THEN
        RETURN 0;
    END IF;

    FOREACH v_id IN ARRAY v_ids LOOP
        v_res := public.resolve_soundcloud_subject_revocation(v_id, 'ambiguous');
        IF COALESCE((v_res->>'ok')::boolean, false) AND NOT COALESCE((v_res->>'already_resolved')::boolean, true) THEN
            v_count := v_count + 1;
        END IF;
    END LOOP;

    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.recover_expired_soundcloud_revocations(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_expired_soundcloud_revocations(INTEGER) TO service_role;
COMMENT ON FUNCTION public.recover_expired_soundcloud_revocations(INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- =============================================================================
-- 6. Single-flight refresh attempts & conditional 401 / refresh failure wipes
-- =============================================================================

CREATE OR REPLACE FUNCTION public.claim_soundcloud_refresh_attempt(
    p_user_id UUID,
    p_lease_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_user public.users%ROWTYPE;
    v_conn private.music_soundcloud_connections%ROWTYPE;
    v_attempt_id UUID;
    v_now TIMESTAMPTZ;
    v_lease TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds < 10 OR p_lease_seconds > 300 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Canonical lock order: 1) runtime_state -> 2) users -> 3) user_generations -> 4) connection -> 5) subscription.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND OR NOT v_runtime.sends_enabled THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_conn FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR UPDATE;
    IF NOT FOUND OR v_conn.status <> 'connected' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_CONNECTED');
    END IF;

    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    v_now := pg_catalog.clock_timestamp();

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        IF v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > v_now) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'PAID_PLAN_REQUIRED');
    END IF;

    -- Never release an expired claimed single-use refresh token for retry: mark reconnect_required instead.
    IF EXISTS (
        SELECT 1 FROM private.music_soundcloud_refresh_attempts a
         WHERE a.user_id = p_user_id
           AND a.connection_generation = v_conn.connection_generation
           AND a.expected_token_revision = v_conn.token_revision
           AND a.state = 'claimed'
           AND a.lease_expires_at <= v_now
    ) THEN
        UPDATE private.music_soundcloud_refresh_attempts
           SET state = 'failed_reconnect_required',
               resolved_at = v_now
         WHERE user_id = p_user_id
           AND connection_generation = v_conn.connection_generation
           AND expected_token_revision = v_conn.token_revision
           AND state = 'claimed'
           AND lease_expires_at <= v_now;

        UPDATE private.music_soundcloud_connections
           SET status = 'reconnect_required',
               access_token_enc = NULL,
               refresh_token_enc = NULL,
               token_expires_at = NULL,
               updated_at = v_now
         WHERE user_id = p_user_id
           AND soundcloud_subject = v_conn.soundcloud_subject
           AND connection_generation = v_conn.connection_generation
           AND token_revision = v_conn.token_revision
           AND status = 'connected';

        RETURN jsonb_build_object('ok', false, 'code', 'RECONNECT_REQUIRED_EXPIRED_REFRESH');
    END IF;

    IF EXISTS (
        SELECT 1 FROM private.music_soundcloud_refresh_attempts a
         WHERE a.user_id = p_user_id
           AND a.connection_generation = v_conn.connection_generation
           AND a.expected_token_revision = v_conn.token_revision
           AND a.state = 'claimed'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REFRESH_IN_FLIGHT');
    END IF;

    v_lease := v_now + pg_catalog.make_interval(secs => p_lease_seconds);
    INSERT INTO private.music_soundcloud_refresh_attempts (
        user_id,
        soundcloud_subject,
        connection_generation,
        expected_token_revision,
        state,
        claimed_at,
        lease_expires_at
    ) VALUES (
        p_user_id,
        v_conn.soundcloud_subject,
        v_conn.connection_generation,
        v_conn.token_revision,
        'claimed',
        v_now,
        v_lease
    ) RETURNING attempt_id INTO v_attempt_id;

    RETURN jsonb_build_object(
        'ok', true,
        'attempt_id', v_attempt_id,
        'workspace_id', v_conn.workspace_id,
        'soundcloud_subject', v_conn.soundcloud_subject,
        'connection_generation', v_conn.connection_generation,
        'expected_token_revision', v_conn.token_revision,
        'key_version', v_conn.key_version,
        'refresh_token_enc_hex', pg_catalog.encode(v_conn.refresh_token_enc, 'hex'),
        'lease_expires_at', v_lease
    );
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFRESH_IN_FLIGHT');
END;
$$;
REVOKE ALL ON FUNCTION public.claim_soundcloud_refresh_attempt(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_soundcloud_refresh_attempt(UUID, INTEGER) TO service_role;
COMMENT ON FUNCTION public.claim_soundcloud_refresh_attempt(UUID, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.commit_soundcloud_refresh_attempt(
    p_user_id UUID,
    p_attempt_id UUID,
    p_raw_soundcloud_subject TEXT,
    p_connection_generation BIGINT,
    p_expected_token_revision BIGINT,
    p_access_token_enc BYTEA,
    p_refresh_token_enc BYTEA,
    p_key_version SMALLINT,
    p_token_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_subject TEXT;
    v_conn private.music_soundcloud_connections%ROWTYPE;
    v_attempt private.music_soundcloud_refresh_attempts%ROWTYPE;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_attempt_id IS NULL OR p_raw_soundcloud_subject IS NULL
       OR p_connection_generation IS NULL OR p_expected_token_revision IS NULL
       OR p_access_token_enc IS NULL OR p_refresh_token_enc IS NULL
       OR p_key_version IS NULL OR p_key_version < 1 OR p_token_expires_at IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    v_subject := private.normalize_soundcloud_subject(p_raw_soundcloud_subject);

    PERFORM 1 FROM public.users WHERE id = p_user_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_conn FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_attempt FROM private.music_soundcloud_refresh_attempts WHERE attempt_id = p_attempt_id FOR UPDATE;

    IF NOT FOUND OR v_attempt.user_id <> p_user_id OR v_attempt.state <> 'claimed'
       OR v_attempt.soundcloud_subject <> v_subject
       OR v_attempt.connection_generation <> p_connection_generation
       OR v_attempt.expected_token_revision <> p_expected_token_revision THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STALE_REFRESH_ATTEMPT');
    END IF;

    IF v_conn.user_id IS NULL OR v_conn.status <> 'connected'
       OR v_conn.soundcloud_subject <> v_subject
       OR v_conn.connection_generation <> p_connection_generation
       OR v_conn.token_revision <> p_expected_token_revision THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STALE_CONNECTION_STATE');
    END IF;

    v_now := pg_catalog.clock_timestamp();

    -- Reject expired claims after locks even before recovery runs; never reissue a spent refresh token.
    IF v_attempt.lease_expires_at <= v_now THEN
        UPDATE private.music_soundcloud_refresh_attempts
           SET state = 'failed_reconnect_required',
               resolved_at = v_now
         WHERE attempt_id = p_attempt_id
           AND state = 'claimed';

        UPDATE private.music_soundcloud_connections
           SET status = 'reconnect_required',
               access_token_enc = NULL,
               refresh_token_enc = NULL,
               token_expires_at = NULL,
               updated_at = v_now
         WHERE user_id = p_user_id
           AND soundcloud_subject = v_subject
           AND connection_generation = p_connection_generation
           AND token_revision = p_expected_token_revision
           AND status = 'connected';

        RETURN jsonb_build_object('ok', false, 'code', 'RECONNECT_REQUIRED_EXPIRED_REFRESH');
    END IF;

    UPDATE private.music_soundcloud_connections
       SET access_token_enc = p_access_token_enc,
           refresh_token_enc = p_refresh_token_enc,
           key_version = p_key_version,
           token_expires_at = p_token_expires_at,
           token_revision = p_expected_token_revision + 1,
           updated_at = v_now
     WHERE user_id = p_user_id
       AND soundcloud_subject = v_subject
       AND connection_generation = p_connection_generation
       AND token_revision = p_expected_token_revision
       AND status = 'connected';

    UPDATE private.music_soundcloud_refresh_attempts
       SET state = 'committed',
           committed_at = v_now,
           resolved_at = v_now
     WHERE attempt_id = p_attempt_id
       AND state = 'claimed';

    RETURN jsonb_build_object(
        'ok', true,
        'token_revision', p_expected_token_revision + 1,
        'connection_generation', p_connection_generation
    );
END;
$$;
REVOKE ALL ON FUNCTION public.commit_soundcloud_refresh_attempt(UUID, UUID, TEXT, BIGINT, BIGINT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_soundcloud_refresh_attempt(UUID, UUID, TEXT, BIGINT, BIGINT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ) TO service_role;
COMMENT ON FUNCTION public.commit_soundcloud_refresh_attempt(UUID, UUID, TEXT, BIGINT, BIGINT, BYTEA, BYTEA, SMALLINT, TIMESTAMPTZ) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.fail_soundcloud_refresh_attempt(
    p_user_id UUID,
    p_attempt_id UUID,
    p_raw_soundcloud_subject TEXT,
    p_connection_generation BIGINT,
    p_expected_token_revision BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_subject TEXT;
    v_attempt private.music_soundcloud_refresh_attempts%ROWTYPE;
    v_wiped INTEGER := 0;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_attempt_id IS NULL OR p_raw_soundcloud_subject IS NULL
       OR p_connection_generation IS NULL OR p_expected_token_revision IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    v_subject := private.normalize_soundcloud_subject(p_raw_soundcloud_subject);

    PERFORM 1 FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR UPDATE;
    PERFORM 1 FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_attempt FROM private.music_soundcloud_refresh_attempts WHERE attempt_id = p_attempt_id FOR UPDATE;

    IF NOT FOUND OR v_attempt.user_id <> p_user_id OR v_attempt.state <> 'claimed'
       OR v_attempt.soundcloud_subject <> v_subject
       OR v_attempt.connection_generation <> p_connection_generation
       OR v_attempt.expected_token_revision <> p_expected_token_revision THEN
        RETURN jsonb_build_object('ok', true, 'wiped', false, 'code', 'STALE_REFRESH_ATTEMPT');
    END IF;

    v_now := pg_catalog.clock_timestamp();

    UPDATE private.music_soundcloud_refresh_attempts
       SET state = 'failed_reconnect_required',
           resolved_at = v_now
     WHERE attempt_id = p_attempt_id
       AND state = 'claimed';

    -- Conditional wipe: ONLY if live tuple still matches the exact failed token.
    UPDATE private.music_soundcloud_connections
       SET status = 'reconnect_required',
           access_token_enc = NULL,
           refresh_token_enc = NULL,
           token_expires_at = NULL,
           updated_at = v_now
     WHERE user_id = p_user_id
       AND soundcloud_subject = v_subject
       AND connection_generation = p_connection_generation
       AND token_revision = p_expected_token_revision
       AND status = 'connected';
    GET DIAGNOSTICS v_wiped = ROW_COUNT;

    RETURN jsonb_build_object('ok', true, 'wiped', v_wiped = 1);
END;
$$;
REVOKE ALL ON FUNCTION public.fail_soundcloud_refresh_attempt(UUID, UUID, TEXT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_soundcloud_refresh_attempt(UUID, UUID, TEXT, BIGINT, BIGINT) TO service_role;
COMMENT ON FUNCTION public.fail_soundcloud_refresh_attempt(UUID, UUID, TEXT, BIGINT, BIGINT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.mark_soundcloud_reconnect_required_on_401(
    p_user_id UUID,
    p_raw_soundcloud_subject TEXT,
    p_connection_generation BIGINT,
    p_token_revision BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_subject TEXT;
    v_wiped INTEGER := 0;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_raw_soundcloud_subject IS NULL
       OR p_connection_generation IS NULL OR p_token_revision IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    v_subject := private.normalize_soundcloud_subject(p_raw_soundcloud_subject);

    PERFORM 1 FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR UPDATE;
    PERFORM 1 FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR UPDATE;

    v_now := pg_catalog.clock_timestamp();

    UPDATE private.music_soundcloud_connections
       SET status = 'reconnect_required',
           access_token_enc = NULL,
           refresh_token_enc = NULL,
           token_expires_at = NULL,
           updated_at = v_now
     WHERE user_id = p_user_id
       AND soundcloud_subject = v_subject
       AND connection_generation = p_connection_generation
       AND token_revision = p_token_revision
       AND status = 'connected';
    GET DIAGNOSTICS v_wiped = ROW_COUNT;

    IF v_wiped = 1 THEN
        UPDATE private.music_soundcloud_refresh_attempts
           SET state = 'aborted',
               resolved_at = v_now
         WHERE user_id = p_user_id
           AND connection_generation = p_connection_generation
           AND expected_token_revision = p_token_revision
           AND state = 'claimed';
    END IF;

    RETURN jsonb_build_object('ok', true, 'wiped', v_wiped = 1);
END;
$$;
REVOKE ALL ON FUNCTION public.mark_soundcloud_reconnect_required_on_401(UUID, TEXT, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_soundcloud_reconnect_required_on_401(UUID, TEXT, BIGINT, BIGINT) TO service_role;
COMMENT ON FUNCTION public.mark_soundcloud_reconnect_required_on_401(UUID, TEXT, BIGINT, BIGINT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.recover_expired_soundcloud_refresh_attempts(p_limit INTEGER DEFAULT 50)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_rec RECORD;
    v_res JSONB;
    v_count INTEGER := 0;
BEGIN
    FOR v_rec IN
        SELECT attempt_id, user_id, soundcloud_subject, connection_generation, expected_token_revision
          FROM private.music_soundcloud_refresh_attempts
         WHERE state = 'claimed'
           AND lease_expires_at <= pg_catalog.clock_timestamp()
         ORDER BY lease_expires_at ASC
         LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
    LOOP
        v_res := public.fail_soundcloud_refresh_attempt(
            v_rec.user_id,
            v_rec.attempt_id,
            v_rec.soundcloud_subject,
            v_rec.connection_generation,
            v_rec.expected_token_revision
        );
        IF COALESCE((v_res->>'ok')::boolean, false) AND COALESCE((v_res->>'code')::text, '') <> 'STALE_REFRESH_ATTEMPT' THEN
            v_count := v_count + 1;
        END IF;
    END LOOP;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.recover_expired_soundcloud_refresh_attempts(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_expired_soundcloud_refresh_attempts(INTEGER) TO service_role;
COMMENT ON FUNCTION public.recover_expired_soundcloud_refresh_attempts(INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Purpose-specific access-token handoff for cold server workers (never exposes refresh_token_enc).
-- Bound to live owner, subject, connection_generation, token_revision, and (for upload) active submitting marker.
CREATE OR REPLACE FUNCTION public.get_soundcloud_access_token_handoff(
    p_user_id UUID,
    p_purpose TEXT,
    p_publish_id UUID DEFAULT NULL,
    p_submission_attempt_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_user public.users%ROWTYPE;
    v_conn private.music_soundcloud_connections%ROWTYPE;
    v_pub public.music_soundcloud_publishes%ROWTYPE;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL
       OR p_purpose IS NULL
       OR p_purpose NOT IN ('eligibility_check', 'publish_upload') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    IF p_purpose = 'publish_upload' AND (p_publish_id IS NULL OR p_submission_attempt_id IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Canonical lock order: 1) runtime_state -> 2) users -> 3) user_generations -> 4) connection -> 5) publish -> 6) subscription.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND
       OR NOT COALESCE(
           (p_purpose = 'eligibility_check' AND v_runtime.starts_enabled)
           OR (p_purpose = 'publish_upload' AND v_runtime.sends_enabled),
           false
       ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR SHARE;
    SELECT * INTO v_conn FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR SHARE;
    IF NOT FOUND OR v_conn.status <> 'connected' OR v_conn.access_token_enc IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_CONNECTED');
    END IF;

    IF p_purpose = 'publish_upload' THEN
        SELECT * INTO v_pub
          FROM public.music_soundcloud_publishes
         WHERE id = p_publish_id
           AND user_id = p_user_id
         FOR SHARE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'code', 'PUBLISH_NOT_FOUND');
        END IF;
    END IF;

    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    v_now := pg_catalog.clock_timestamp();

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        IF v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > v_now) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'PAID_PLAN_REQUIRED');
    END IF;

    IF p_purpose = 'publish_upload' THEN
        IF v_pub.state <> 'submitting'
           OR v_pub.erased_at IS NOT NULL
           OR v_pub.submission_attempt_id IS DISTINCT FROM p_submission_attempt_id
           OR v_pub.destination_soundcloud_subject <> v_conn.soundcloud_subject
           OR v_pub.connection_generation <> v_conn.connection_generation
           OR v_pub.submitting_lease_expires_at IS NULL
           OR v_pub.submitting_lease_expires_at <= v_now THEN
            RETURN jsonb_build_object('ok', false, 'code', 'SUBMISSION_AUTHORITY_INVALID');
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'purpose', p_purpose,
        'user_id', p_user_id,
        'workspace_id', v_conn.workspace_id,
        'soundcloud_subject', v_conn.soundcloud_subject,
        'connection_generation', v_conn.connection_generation,
        'token_revision', v_conn.token_revision,
        'key_version', v_conn.key_version,
        'token_expires_at', v_conn.token_expires_at,
        'access_token_enc_hex', pg_catalog.encode(v_conn.access_token_enc, 'hex')
    );
END;
$$;
REVOKE ALL ON FUNCTION public.get_soundcloud_access_token_handoff(UUID, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_soundcloud_access_token_handoff(UUID, TEXT, UUID, UUID) TO service_role;
COMMENT ON FUNCTION public.get_soundcloud_access_token_handoff(UUID, TEXT, UUID, UUID) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- =============================================================================
-- 7. Publish acceptance, atomic submission marker, finish, recovery,
--    reconciliation, and sanitized read projections
-- =============================================================================

CREATE OR REPLACE FUNCTION public.accept_soundcloud_publish(
    p_user_id UUID,
    p_workspace_id UUID,
    p_song_id UUID,
    p_version_id UUID,
    p_audio_sha256 TEXT,
    p_artwork_asset_id UUID,
    p_artwork_version_id UUID,
    p_artwork_sha256 TEXT,
    p_raw_destination_subject TEXT,
    p_idempotency_key TEXT,
    p_request_digest BYTEA,
    p_sharing TEXT,
    p_title TEXT,
    p_description TEXT,
    p_tag_list TEXT,
    p_rights_attested_at TIMESTAMPTZ,
    p_disclosure_version TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_subject TEXT;
    v_conn private.music_soundcloud_connections%ROWTYPE;
    v_existing public.music_soundcloud_publishes%ROWTYPE;
    v_song public.music_songs%ROWTYPE;
    v_ver public.music_song_versions%ROWTYPE;
    v_asset public.assets%ROWTYPE;
    v_artwork_asset public.assets%ROWTYPE;
    v_artwork_r2_key TEXT := NULL;
    v_publish_id UUID;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_workspace_id IS NULL OR p_song_id IS NULL OR p_version_id IS NULL
       OR p_audio_sha256 IS NULL OR p_audio_sha256 !~ '^[0-9a-f]{64}$'
       OR p_raw_destination_subject IS NULL
       OR p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,128}$'
       OR p_request_digest IS NULL OR pg_catalog.octet_length(p_request_digest) <> 32
       OR p_sharing IS NULL OR p_sharing NOT IN ('private', 'public')
       OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 255
       OR p_rights_attested_at IS NULL
       OR p_disclosure_version IS NULL OR char_length(btrim(p_disclosure_version)) NOT BETWEEN 1 AND 64 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Explicit IS NOT NULL on every field in the complete branch so SQL UNKNOWN can never pass.
    IF NOT (
        (p_artwork_asset_id IS NULL AND p_artwork_version_id IS NULL AND p_artwork_sha256 IS NULL)
        OR (
            p_artwork_asset_id IS NOT NULL
            AND p_artwork_version_id IS NOT NULL
            AND p_artwork_sha256 IS NOT NULL
            AND p_artwork_sha256 ~ '^[0-9a-f]{64}$'
        )
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARTWORK_BINDING');
    END IF;

    v_subject := private.normalize_soundcloud_subject(p_raw_destination_subject);

    -- Canonical lock order:
    -- 1) runtime_state -> 2) users -> 3) user_generations -> 4) connection -> 5) publishes
    -- -> 6) workspace/song/version/assets -> 7) credit_subscriptions.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND OR NOT v_runtime.starts_enabled THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_conn FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR UPDATE;

    -- Idempotency replay check: same key + same canonical digest returns existing status only;
    -- changed digest conflicts (409).
    SELECT * INTO v_existing
      FROM public.music_soundcloud_publishes
     WHERE user_id = p_user_id
       AND idempotency_key = p_idempotency_key
     FOR UPDATE;

    IF FOUND THEN
        IF v_existing.request_digest <> p_request_digest THEN
            RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
        END IF;
        RETURN jsonb_build_object(
            'ok', true,
            'replayed', true,
            'publish_id', v_existing.id,
            'state', v_existing.state,
            'soundcloud_track_id', v_existing.soundcloud_track_id,
            'soundcloud_permalink_url', v_existing.soundcloud_permalink_url,
            'error_code', v_existing.error_code
        );
    END IF;

    IF v_conn.user_id IS NULL OR v_conn.status <> 'connected' OR v_conn.soundcloud_subject <> v_subject THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SOUNDCLOUD_NOT_CONNECTED');
    END IF;

    -- Lock owned workspace, song, version, audio asset, and optional artwork asset.
    PERFORM 1 FROM public.music_workspaces w
     WHERE w.id = p_workspace_id AND w.user_id = p_user_id AND w.status = 'active'
     FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'WORKSPACE_NOT_FOUND');
    END IF;

    SELECT * INTO v_song
      FROM public.music_songs s
     WHERE s.id = p_song_id
       AND s.user_id = p_user_id
       AND s.workspace_id = p_workspace_id
       AND s.status = 'active'
     FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SONG_NOT_FOUND');
    END IF;

    SELECT * INTO v_ver
      FROM public.music_song_versions v
     WHERE v.id = p_version_id
       AND v.user_id = p_user_id
       AND v.song_id = p_song_id
     FOR SHARE;
    IF NOT FOUND OR v_ver.audio_asset_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SONG_VERSION_UNAVAILABLE');
    END IF;

    -- Lock assets in deterministic UUID order when both audio and artwork are present.
    IF p_artwork_asset_id IS NOT NULL AND p_artwork_asset_id < v_ver.audio_asset_id THEN
        PERFORM 1 FROM public.assets a WHERE a.id = p_artwork_asset_id FOR SHARE;
    END IF;

    SELECT * INTO v_asset
      FROM public.assets a
     WHERE a.id = v_ver.audio_asset_id
       AND a.held_at IS NULL
       AND a.sha256 IS NOT NULL
       AND a.sha256 = p_audio_sha256
     FOR SHARE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ASSET_HELD_OR_MISSING');
    END IF;

    IF p_artwork_asset_id IS NOT NULL THEN
        SELECT a.* INTO v_artwork_asset
          FROM public.assets a
          JOIN public.jobs j ON j.id = a.job_id
         WHERE a.id = p_artwork_asset_id
           AND j.user_id = p_user_id
           AND j.deleted_at IS NULL
           AND a.mime_type LIKE 'image/%'
           AND a.held_at IS NULL
           AND (a.sha256 IS NULL OR a.sha256 = p_artwork_sha256)
           AND EXISTS (
               SELECT 1 FROM public.content_scans cs
                WHERE cs.asset_id = a.id
                  AND cs.status = 'clean'
           )
         FOR SHARE OF a, j;
        IF NOT FOUND OR v_artwork_asset.r2_key IS NULL OR char_length(btrim(v_artwork_asset.r2_key)) NOT BETWEEN 1 AND 512 THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ARTWORK_UNAUTHORIZED_OR_HELD');
        END IF;
        v_artwork_r2_key := v_artwork_asset.r2_key;
    END IF;

    -- Check for open rights/moderation reports on any publication of this song.
    IF EXISTS (
        SELECT 1
          FROM public.music_publications mp
          JOIN public.music_song_reports r ON r.publication_id = mp.id
         WHERE mp.song_id = p_song_id
           AND mp.user_id = p_user_id
           AND r.status = 'open'
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'RIGHTS_OR_MODERATION_HOLD');
    END IF;

    -- Serialize subscription changes and sample FRESH clock/eligibility AFTER all blocking media locks.
    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    v_now := pg_catalog.clock_timestamp();

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        IF v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > v_now) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
        END IF;
        RETURN jsonb_build_object('ok', false, 'code', 'PAID_PLAN_REQUIRED');
    END IF;

    -- Unresolved confirmation / in-flight guard across generations.
    IF EXISTS (
        SELECT 1 FROM public.music_soundcloud_publishes p
         WHERE p.user_id = p_user_id
           AND p.song_id = p_song_id
           AND p.version_id = p_version_id
           AND p.destination_soundcloud_subject = v_subject
           AND p.state IN ('queued', 'submitting', 'unknown_outcome')
    ) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'SOUNDCLOUD_PUBLISH_UNRESOLVED_IN_FLIGHT');
    END IF;

    INSERT INTO public.music_soundcloud_publishes (
        user_id,
        workspace_id,
        song_id,
        version_id,
        audio_asset_id,
        audio_r2_key,
        audio_sha256,
        artwork_asset_id,
        artwork_r2_key,
        artwork_version_id,
        artwork_sha256,
        destination_soundcloud_subject,
        connection_generation,
        idempotency_key,
        request_digest,
        sharing,
        title,
        description,
        tag_list,
        rights_attested_at,
        disclosure_version,
        state,
        created_at,
        updated_at
    ) VALUES (
        p_user_id,
        p_workspace_id,
        p_song_id,
        p_version_id,
        v_asset.id,
        v_asset.r2_key,
        p_audio_sha256,
        p_artwork_asset_id,
        v_artwork_r2_key,
        p_artwork_version_id,
        p_artwork_sha256,
        v_subject,
        v_conn.connection_generation,
        p_idempotency_key,
        p_request_digest,
        p_sharing,
        btrim(p_title),
        p_description,
        p_tag_list,
        p_rights_attested_at,
        btrim(p_disclosure_version),
        'queued',
        v_now,
        v_now
    ) RETURNING id INTO v_publish_id;

    RETURN jsonb_build_object(
        'ok', true,
        'replayed', false,
        'publish_id', v_publish_id,
        'state', 'queued',
        'connection_generation', v_conn.connection_generation,
        'audio_r2_key', v_asset.r2_key,
        'artwork_asset_id', p_artwork_asset_id,
        'artwork_r2_key', v_artwork_r2_key
    );
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SOUNDCLOUD_PUBLISH_CONFLICT');
END;
$$;
REVOKE ALL ON FUNCTION public.accept_soundcloud_publish(UUID, UUID, UUID, UUID, TEXT, UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_soundcloud_publish(UUID, UUID, UUID, UUID, TEXT, UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO service_role;
COMMENT ON FUNCTION public.accept_soundcloud_publish(UUID, UUID, UUID, UUID, TEXT, UUID, UUID, TEXT, TEXT, TEXT, BYTEA, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Atomic queued -> submitting transition serialized with runtime kill switch.
-- Only the single winner receives send authority (submission_attempt_id).
-- Acquires runtime_state FOR KEY SHARE first (same order as rollback-0712.sql) and refreshes
-- paid eligibility and clock AFTER all blocking media/workspace/subscription locks.
CREATE OR REPLACE FUNCTION public.begin_soundcloud_publish_submission(
    p_user_id UUID,
    p_publish_id UUID,
    p_expected_artwork_asset_id UUID DEFAULT NULL,
    p_expected_artwork_version_id UUID DEFAULT NULL,
    p_expected_artwork_sha256 TEXT DEFAULT NULL,
    p_lease_seconds INTEGER DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_runtime private.music_soundcloud_runtime_state%ROWTYPE;
    v_conn private.music_soundcloud_connections%ROWTYPE;
    v_pub public.music_soundcloud_publishes%ROWTYPE;
    v_song public.music_songs%ROWTYPE;
    v_ver public.music_song_versions%ROWTYPE;
    v_asset public.assets%ROWTYPE;
    v_artwork_asset public.assets%ROWTYPE;
    v_attempt_id UUID;
    v_now TIMESTAMPTZ;
    v_lease TIMESTAMPTZ;
    v_changed INTEGER := 0;
BEGIN
    IF p_user_id IS NULL OR p_publish_id IS NULL
       OR p_lease_seconds IS NULL OR p_lease_seconds < 30 OR p_lease_seconds > 900 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    -- Canonical lock order:
    -- 1) runtime_state -> 2) users -> 3) user_generations -> 4) connection -> 5) publish
    -- -> 6) workspace/song/version/assets -> 7) credit_subscriptions.
    SELECT * INTO v_runtime
      FROM private.music_soundcloud_runtime_state
     WHERE id = true
     FOR KEY SHARE;
    IF NOT FOUND OR NOT v_runtime.sends_enabled THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MUSIC_SOUNDCLOUD_UNAVAILABLE');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
    END IF;

    PERFORM 1 FROM private.music_soundcloud_user_generations WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_conn FROM private.music_soundcloud_connections WHERE user_id = p_user_id FOR UPDATE;
    SELECT * INTO v_pub FROM public.music_soundcloud_publishes WHERE id = p_publish_id AND user_id = p_user_id FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLISH_NOT_FOUND');
    END IF;

    IF v_pub.state <> 'queued' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLISH_NOT_QUEUED', 'state', v_pub.state);
    END IF;

    IF v_conn.user_id IS NULL OR v_conn.status <> 'connected'
       OR v_conn.soundcloud_subject <> v_pub.destination_soundcloud_subject
       OR v_conn.connection_generation <> v_pub.connection_generation THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled',
               error_code = 'connection_changed',
               updated_at = pg_catalog.clock_timestamp()
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object('ok', false, 'code', 'CONNECTION_CHANGED');
    END IF;

    -- Recheck active workspace, owned active song, version, audio asset, artwork asset, and holds.
    PERFORM 1
      FROM public.music_workspaces w
     WHERE w.id = v_pub.workspace_id
       AND w.user_id = p_user_id
       AND w.status = 'active'
     FOR SHARE;
    IF NOT FOUND THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled', error_code = 'workspace_unavailable', updated_at = pg_catalog.clock_timestamp()
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object('ok', false, 'code', 'WORKSPACE_UNAVAILABLE');
    END IF;

    SELECT * INTO v_song
      FROM public.music_songs s
     WHERE s.id = v_pub.song_id
       AND s.user_id = p_user_id
       AND s.workspace_id = v_pub.workspace_id
       AND s.status = 'active'
     FOR SHARE;
    IF NOT FOUND THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled', error_code = 'song_unavailable', updated_at = pg_catalog.clock_timestamp()
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object('ok', false, 'code', 'SONG_UNAVAILABLE');
    END IF;

    SELECT * INTO v_ver
      FROM public.music_song_versions v
     WHERE v.id = v_pub.version_id
       AND v.user_id = p_user_id
       AND v.song_id = v_pub.song_id
     FOR SHARE;
    IF NOT FOUND OR v_ver.audio_asset_id IS NULL OR v_ver.audio_asset_id <> v_pub.audio_asset_id THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled', error_code = 'media_changed', updated_at = pg_catalog.clock_timestamp()
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object('ok', false, 'code', 'MEDIA_CHANGED');
    END IF;

    -- Lock assets in deterministic UUID order when both audio and artwork are present.
    IF v_pub.artwork_asset_id IS NOT NULL AND v_pub.artwork_asset_id < v_pub.audio_asset_id THEN
        PERFORM 1 FROM public.assets a WHERE a.id = v_pub.artwork_asset_id FOR SHARE;
    END IF;

    SELECT * INTO v_asset
      FROM public.assets a
     WHERE a.id = v_pub.audio_asset_id
       AND a.r2_key = v_pub.audio_r2_key
       AND a.held_at IS NULL
       AND a.sha256 IS NOT NULL
       AND a.sha256 = v_pub.audio_sha256
     FOR SHARE;
    IF NOT FOUND THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled', error_code = 'asset_held_or_changed', updated_at = pg_catalog.clock_timestamp()
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object('ok', false, 'code', 'ASSET_HELD_OR_CHANGED');
    END IF;

    -- Artwork authorization & identity recheck (server-verified ownership, image MIME, clean scan, unheld, non-null hash).
    IF v_pub.artwork_asset_id IS NOT NULL THEN
        IF p_expected_artwork_asset_id IS NULL
           OR p_expected_artwork_version_id IS NULL
           OR p_expected_artwork_sha256 IS NULL
           OR v_pub.artwork_asset_id IS DISTINCT FROM p_expected_artwork_asset_id
           OR v_pub.artwork_version_id IS DISTINCT FROM p_expected_artwork_version_id
           OR v_pub.artwork_sha256 IS DISTINCT FROM p_expected_artwork_sha256 THEN
            UPDATE public.music_soundcloud_publishes
               SET state = 'cancelled', error_code = 'artwork_changed', updated_at = pg_catalog.clock_timestamp()
             WHERE id = p_publish_id AND state = 'queued';
            RETURN jsonb_build_object('ok', false, 'code', 'ARTWORK_CHANGED');
        END IF;

        SELECT a.* INTO v_artwork_asset
          FROM public.assets a
          JOIN public.jobs j ON j.id = a.job_id
         WHERE a.id = v_pub.artwork_asset_id
           AND j.user_id = p_user_id
           AND j.deleted_at IS NULL
           AND a.r2_key = v_pub.artwork_r2_key
           AND a.mime_type LIKE 'image/%'
           AND a.held_at IS NULL
           AND (a.sha256 IS NULL OR a.sha256 = v_pub.artwork_sha256)
           AND EXISTS (
               SELECT 1 FROM public.content_scans cs
                WHERE cs.asset_id = a.id
                  AND cs.status = 'clean'
           )
         FOR SHARE OF a, j;
        IF NOT FOUND THEN
            UPDATE public.music_soundcloud_publishes
               SET state = 'cancelled', error_code = 'artwork_held_or_changed', updated_at = pg_catalog.clock_timestamp()
             WHERE id = p_publish_id AND state = 'queued';
            RETURN jsonb_build_object('ok', false, 'code', 'ARTWORK_HELD_OR_CHANGED');
        END IF;
    ELSE
        IF p_expected_artwork_asset_id IS NOT NULL
           OR p_expected_artwork_version_id IS NOT NULL
           OR p_expected_artwork_sha256 IS NOT NULL THEN
            UPDATE public.music_soundcloud_publishes
               SET state = 'cancelled', error_code = 'artwork_changed', updated_at = pg_catalog.clock_timestamp()
             WHERE id = p_publish_id AND state = 'queued';
            RETURN jsonb_build_object('ok', false, 'code', 'ARTWORK_CHANGED');
        END IF;
    END IF;

    IF EXISTS (
        SELECT 1
          FROM public.music_publications mp
          JOIN public.music_song_reports r ON r.publication_id = mp.id
         WHERE mp.song_id = v_pub.song_id
           AND mp.user_id = p_user_id
           AND r.status = 'open'
    ) THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled', error_code = 'rights_or_moderation_hold', updated_at = pg_catalog.clock_timestamp()
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object('ok', false, 'code', 'RIGHTS_OR_MODERATION_HOLD');
    END IF;

    -- Serialize subscription changes and refresh eligibility + clock AFTER all blocking waits,
    -- immediately before minting the submission marker and lease.
    PERFORM 1 FROM public.credit_subscriptions s
     WHERE s.user_id = p_user_id
     FOR SHARE;

    v_now := pg_catalog.clock_timestamp();

    IF NOT private.music_soundcloud_paid_subscription_active(p_user_id) THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'cancelled',
               error_code = CASE
                   WHEN v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > v_now)
                   THEN 'account_unavailable'
                   ELSE 'paid_plan_required'
               END,
               updated_at = v_now
         WHERE id = p_publish_id AND state = 'queued';
        RETURN jsonb_build_object(
            'ok', false,
            'code', CASE
                WHEN v_user.frozen_at IS NOT NULL OR (v_user.hold_until IS NOT NULL AND v_user.hold_until > v_now)
                THEN 'ACCOUNT_UNAVAILABLE'
                ELSE 'PAID_PLAN_REQUIRED'
            END
        );
    END IF;

    v_attempt_id := pg_catalog.gen_random_uuid();
    v_lease := v_now + pg_catalog.make_interval(secs => p_lease_seconds);

    UPDATE public.music_soundcloud_publishes
       SET state = 'submitting',
           submission_marker_at = v_now,
           submission_attempt_id = v_attempt_id,
           submitting_lease_expires_at = v_lease,
           updated_at = v_now
     WHERE id = p_publish_id
       AND state = 'queued'
       AND submission_marker_at IS NULL;
    GET DIAGNOSTICS v_changed = ROW_COUNT;

    IF v_changed <> 1 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLISH_ALREADY_CLAIMED');
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'publish_id', p_publish_id,
        'submission_attempt_id', v_attempt_id,
        'submission_marker_at', v_now,
        'submitting_lease_expires_at', v_lease,
        'audio_r2_key', v_pub.audio_r2_key,
        'audio_sha256', v_pub.audio_sha256,
        'artwork_asset_id', v_pub.artwork_asset_id,
        'artwork_r2_key', v_pub.artwork_r2_key,
        'artwork_sha256', v_pub.artwork_sha256,
        'destination_soundcloud_subject', v_pub.destination_soundcloud_subject,
        'connection_generation', v_pub.connection_generation,
        'token_revision', v_conn.token_revision
    );
END;
$$;
REVOKE ALL ON FUNCTION public.begin_soundcloud_publish_submission(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_soundcloud_publish_submission(UUID, UUID, UUID, UUID, TEXT, INTEGER) TO service_role;
COMMENT ON FUNCTION public.begin_soundcloud_publish_submission(UUID, UUID, UUID, UUID, TEXT, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.finish_soundcloud_publish_submission(
    p_publish_id UUID,
    p_submission_attempt_id UUID,
    p_outcome TEXT,
    p_soundcloud_track_id TEXT DEFAULT NULL,
    p_soundcloud_permalink_url TEXT DEFAULT NULL,
    p_error_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_pub public.music_soundcloud_publishes%ROWTYPE;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_publish_id IS NULL OR p_submission_attempt_id IS NULL
       OR p_outcome IS NULL OR p_outcome NOT IN ('published', 'failed', 'unknown_outcome') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    IF p_outcome = 'published' AND (p_soundcloud_track_id IS NULL OR char_length(btrim(p_soundcloud_track_id)) = 0) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'TRACK_ID_REQUIRED');
    END IF;

    SELECT * INTO v_pub
      FROM public.music_soundcloud_publishes
     WHERE id = p_publish_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLISH_NOT_FOUND');
    END IF;

    IF v_pub.state <> 'submitting' OR v_pub.submission_attempt_id IS DISTINCT FROM p_submission_attempt_id THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STALE_SUBMISSION_ATTEMPT', 'state', v_pub.state);
    END IF;

    v_now := pg_catalog.clock_timestamp();

    -- Late failure after lease expiry must never release the unresolved duplicate guard.
    IF v_pub.submitting_lease_expires_at <= v_now AND p_outcome <> 'published' THEN
        UPDATE public.music_soundcloud_publishes
           SET state = 'unknown_outcome',
               soundcloud_track_id = NULL,
               soundcloud_permalink_url = NULL,
               error_code = CASE WHEN erased_at IS NOT NULL THEN 'erased_unresolved' ELSE 'submission_lease_expired' END,
               updated_at = v_now
         WHERE id = p_publish_id
           AND state = 'submitting'
           AND submission_attempt_id = p_submission_attempt_id;

        RETURN jsonb_build_object('ok', false, 'code', 'SUBMISSION_LEASE_EXPIRED', 'state', 'unknown_outcome');
    END IF;

    -- Post-erasure handling: never restore personal fields (permalink URL, free-form error, track link);
    -- purge resolved erased rows immediately while keeping unresolved fences opaque.
    IF v_pub.erased_at IS NOT NULL THEN
        IF p_outcome IN ('published', 'failed') THEN
            DELETE FROM public.music_soundcloud_publishes
             WHERE id = p_publish_id
               AND state = 'submitting'
               AND submission_attempt_id = p_submission_attempt_id
               AND erased_at IS NOT NULL;
            RETURN jsonb_build_object('ok', true, 'state', p_outcome, 'purged_erased_row', true);
        END IF;

        UPDATE public.music_soundcloud_publishes
           SET state = 'unknown_outcome',
               soundcloud_track_id = NULL,
               soundcloud_permalink_url = NULL,
               error_code = 'erased_unresolved',
               updated_at = v_now
         WHERE id = p_publish_id
           AND state = 'submitting'
           AND submission_attempt_id = p_submission_attempt_id;
        RETURN jsonb_build_object('ok', true, 'state', 'unknown_outcome', 'purged_erased_row', false);
    END IF;

    UPDATE public.music_soundcloud_publishes
       SET state = p_outcome,
           soundcloud_track_id = CASE WHEN p_outcome = 'published' THEN btrim(p_soundcloud_track_id) ELSE soundcloud_track_id END,
           soundcloud_permalink_url = CASE WHEN p_outcome = 'published' AND erased_at IS NULL THEN p_soundcloud_permalink_url ELSE NULL END,
           error_code = CASE WHEN p_outcome = 'published' THEN NULL ELSE p_error_code END,
           updated_at = v_now
     WHERE id = p_publish_id
       AND state = 'submitting'
       AND submission_attempt_id = p_submission_attempt_id;

    RETURN jsonb_build_object('ok', true, 'state', p_outcome);
END;
$$;
REVOKE ALL ON FUNCTION public.finish_soundcloud_publish_submission(UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_soundcloud_publish_submission(UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.finish_soundcloud_publish_submission(UUID, UUID, TEXT, TEXT, TEXT, TEXT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Abandoned submitting recovery: transitions expired submitting rows to unknown_outcome (never requeues).
CREATE OR REPLACE FUNCTION public.recover_abandoned_soundcloud_publishes(p_limit INTEGER DEFAULT 50)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_count INTEGER := 0;
    v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
BEGIN
    WITH expired AS (
        SELECT id
          FROM public.music_soundcloud_publishes
         WHERE state = 'submitting'
           AND submitting_lease_expires_at <= v_now
         ORDER BY submitting_lease_expires_at ASC
         LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
         FOR UPDATE SKIP LOCKED
    )
    UPDATE public.music_soundcloud_publishes p
       SET state = 'unknown_outcome',
           soundcloud_permalink_url = CASE WHEN p.erased_at IS NOT NULL THEN NULL ELSE p.soundcloud_permalink_url END,
           error_code = CASE WHEN p.erased_at IS NOT NULL THEN 'erased_unresolved' ELSE COALESCE(p.error_code, 'submission_lease_expired') END,
           updated_at = v_now
      FROM expired e
     WHERE p.id = e.id
       AND p.state = 'submitting';

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.recover_abandoned_soundcloud_publishes(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recover_abandoned_soundcloud_publishes(INTEGER) TO service_role;
COMMENT ON FUNCTION public.recover_abandoned_soundcloud_publishes(INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Explicit positive reconciliation of unknown_outcome (always available even when disabled/rolled_back).
-- A status read alone never clears unknown_outcome.
-- Resolved erased rows are purged immediately without restoring personal fields.
CREATE OR REPLACE FUNCTION public.reconcile_soundcloud_publish_outcome(
    p_user_id UUID,
    p_publish_id UUID,
    p_reconciled_state TEXT,
    p_soundcloud_track_id TEXT DEFAULT NULL,
    p_soundcloud_permalink_url TEXT DEFAULT NULL,
    p_error_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_pub public.music_soundcloud_publishes%ROWTYPE;
    v_now TIMESTAMPTZ;
BEGIN
    IF p_user_id IS NULL OR p_publish_id IS NULL
       OR p_reconciled_state IS NULL OR p_reconciled_state NOT IN ('published', 'failed') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ARGUMENT');
    END IF;

    IF p_reconciled_state = 'published' AND (p_soundcloud_track_id IS NULL OR char_length(btrim(p_soundcloud_track_id)) = 0) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'TRACK_ID_REQUIRED');
    END IF;

    SELECT * INTO v_pub
      FROM public.music_soundcloud_publishes
     WHERE id = p_publish_id
       AND user_id = p_user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLISH_NOT_FOUND');
    END IF;

    IF v_pub.state <> 'unknown_outcome' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_UNKNOWN_OUTCOME', 'state', v_pub.state);
    END IF;

    IF v_pub.erased_at IS NOT NULL THEN
        DELETE FROM public.music_soundcloud_publishes
         WHERE id = p_publish_id
           AND state = 'unknown_outcome'
           AND erased_at IS NOT NULL;
        RETURN jsonb_build_object('ok', true, 'state', p_reconciled_state, 'purged_erased_row', true);
    END IF;

    v_now := pg_catalog.clock_timestamp();

    UPDATE public.music_soundcloud_publishes
       SET state = p_reconciled_state,
           soundcloud_track_id = CASE WHEN p_reconciled_state = 'published' THEN btrim(p_soundcloud_track_id) ELSE NULL END,
           soundcloud_permalink_url = CASE WHEN p_reconciled_state = 'published' AND erased_at IS NULL THEN p_soundcloud_permalink_url ELSE NULL END,
           error_code = CASE WHEN p_reconciled_state = 'published' THEN NULL ELSE COALESCE(p_error_code, 'reconciled_not_accepted') END,
           updated_at = v_now
     WHERE id = p_publish_id
       AND state = 'unknown_outcome';

    RETURN jsonb_build_object('ok', true, 'state', p_reconciled_state);
END;
$$;
REVOKE ALL ON FUNCTION public.reconcile_soundcloud_publish_outcome(UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_soundcloud_publish_outcome(UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.reconcile_soundcloud_publish_outcome(UUID, UUID, TEXT, TEXT, TEXT, TEXT) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Bounded retention purge for unresolved erased publish fences (default 30 days, clamped 1..90).
-- Safe without reopening a send because users.deleted_at IS NOT NULL permanently blocks new accepts/sends.
CREATE OR REPLACE FUNCTION public.purge_expired_erased_soundcloud_publishes(
    p_retention_days INTEGER DEFAULT 30,
    p_limit INTEGER DEFAULT 200
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_days INTEGER := LEAST(GREATEST(COALESCE(p_retention_days, 30), 1), 90);
    v_lim INTEGER := LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500);
    v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
    v_count INTEGER := 0;
BEGIN
    WITH expired AS (
        SELECT p.id
          FROM public.music_soundcloud_publishes p
         WHERE p.erased_at IS NOT NULL
           AND p.erased_at <= v_now - pg_catalog.make_interval(days => v_days)
           AND (p.state <> 'submitting' OR p.submitting_lease_expires_at <= v_now)
         ORDER BY p.erased_at ASC
         LIMIT v_lim
         FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.music_soundcloud_publishes p
     USING expired e
     WHERE p.id = e.id
       AND p.erased_at IS NOT NULL;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_erased_soundcloud_publishes(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_erased_soundcloud_publishes(INTEGER, INTEGER) TO service_role;
COMMENT ON FUNCTION public.purge_expired_erased_soundcloud_publishes(INTEGER, INTEGER) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- Sanitized non-sensitive read projections (never expose ciphertexts or PKCE).
CREATE OR REPLACE FUNCTION public.get_soundcloud_connection_status(p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE(
        (
            SELECT jsonb_build_object(
                'connected', (c.status = 'connected'),
                'status', c.status,
                'soundcloud_subject', c.soundcloud_subject,
                'username', c.soundcloud_username,
                'permalink_url', c.soundcloud_permalink_url,
                'avatar_url', c.soundcloud_avatar_url,
                'connection_generation', c.connection_generation,
                'token_revision', c.token_revision,
                'updated_at', c.updated_at
            )
              FROM private.music_soundcloud_connections c
             WHERE c.user_id = p_user_id
        ),
        jsonb_build_object('connected', false, 'status', 'disconnected')
    );
$$;
REVOKE ALL ON FUNCTION public.get_soundcloud_connection_status(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_soundcloud_connection_status(UUID) TO service_role;
COMMENT ON FUNCTION public.get_soundcloud_connection_status(UUID) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

CREATE OR REPLACE FUNCTION public.get_soundcloud_publish_status(p_user_id UUID, p_song_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'publish_id', p.id,
                    'song_id', p.song_id,
                    'version_id', p.version_id,
                    'destination_soundcloud_subject', p.destination_soundcloud_subject,
                    'connection_generation', p.connection_generation,
                    'sharing', p.sharing,
                    'state', p.state,
                    'soundcloud_track_id', p.soundcloud_track_id,
                    'soundcloud_permalink_url', p.soundcloud_permalink_url,
                    'error_code', p.error_code,
                    'created_at', p.created_at,
                    'updated_at', p.updated_at
                )
                ORDER BY p.created_at DESC
            )
              FROM public.music_soundcloud_publishes p
             WHERE p.user_id = p_user_id
               AND p.song_id = p_song_id
               AND p.erased_at IS NULL
        ),
        '[]'::jsonb
    );
$$;
REVOKE ALL ON FUNCTION public.get_soundcloud_publish_status(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_soundcloud_publish_status(UUID, UUID) TO service_role;
COMMENT ON FUNCTION public.get_soundcloud_publish_status(UUID, UUID) IS 'veyrnox:migration:0712_music_soundcloud_publishing';

-- =============================================================================
-- 8. Soft-deletion erasure trigger on public.users (0347/0649 compatible)
-- =============================================================================

CREATE OR REPLACE FUNCTION private.music_soundcloud_forget_erased()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
    v_subject TEXT;
    v_had_connected BOOLEAN := false;
    v_new_gen BIGINT;
BEGIN
    IF NEW.deleted_at IS NULL OR OLD.deleted_at IS NOT NULL THEN
        RETURN NULL;
    END IF;

    -- public.users is already locked FOR UPDATE by erase_account (0347:219-224).
    -- Continue strict lock order: user_generations -> subject -> connection/attempts/publishes.
    INSERT INTO private.music_soundcloud_user_generations (user_id, connection_generation, updated_at)
    VALUES (NEW.id, 0, v_now)
    ON CONFLICT (user_id) DO NOTHING;

    UPDATE private.music_soundcloud_user_generations
       SET connection_generation = connection_generation + 1,
           updated_at = v_now
     WHERE user_id = NEW.id
    RETURNING connection_generation INTO v_new_gen;

    SELECT soundcloud_subject, (status = 'connected')
      INTO v_subject, v_had_connected
      FROM private.music_soundcloud_connections
     WHERE user_id = NEW.id;

    IF v_subject IS NOT NULL THEN
        PERFORM 1 FROM private.music_soundcloud_subjects WHERE soundcloud_subject = v_subject FOR UPDATE;
        PERFORM private.music_soundcloud_resolve_expired_revocations_locked(v_subject);
    END IF;

    -- Scrub PKCE and remove all OAuth attempts.
    DELETE FROM private.music_soundcloud_oauth_attempts WHERE user_id = NEW.id;

    -- Abort and remove refresh attempts.
    DELETE FROM private.music_soundcloud_refresh_attempts WHERE user_id = NEW.id;

    -- Delete connection row (wipes profile metadata and encrypted tokens).
    DELETE FROM private.music_soundcloud_connections WHERE user_id = NEW.id;

    -- Record subject revocation audit if this user had a connected subject.
    IF v_subject IS NOT NULL AND v_had_connected THEN
        IF EXISTS (
            SELECT 1 FROM private.music_soundcloud_connections c
             WHERE c.soundcloud_subject = v_subject
               AND c.status = 'connected'
        ) THEN
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_subject, NEW.id, v_new_gen,
                'skipped_other_live_link', v_now, v_now, v_now
            );
        ELSIF EXISTS (
            SELECT 1 FROM private.music_soundcloud_subject_revocations r
             WHERE r.soundcloud_subject = v_subject
               AND r.state = 'pending_remote'
        ) THEN
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_subject, NEW.id, v_new_gen,
                'skipped_revocation_already_pending', v_now, v_now, v_now
            );
        ELSE
            INSERT INTO private.music_soundcloud_subject_revocations (
                soundcloud_subject, origin_user_id, origin_connection_generation,
                state, lease_expires_at, created_at, resolved_at
            ) VALUES (
                v_subject, NEW.id, v_new_gen,
                'skipped_local_only', v_now, v_now, v_now
            );
        END IF;
    END IF;

    -- Lock all publish rows for this user in deterministic id order BEFORE classifying
    -- terminal vs unresolved rows, serializing erasure against concurrent finish/reconcile/recovery
    -- so no row can transition between the terminal DELETE and the unresolved scrub UPDATE.
    PERFORM 1
      FROM public.music_soundcloud_publishes
     WHERE user_id = NEW.id
     ORDER BY id
     FOR UPDATE;

    -- Cancel and remove queued/terminal publishes; retain only bounded opaque in-flight fences
    -- (submitting / unknown_outcome) with all user-supplied payloads scrubbed.
    DELETE FROM public.music_soundcloud_publishes
     WHERE user_id = NEW.id
       AND state IN ('queued', 'published', 'failed', 'cancelled');

    UPDATE public.music_soundcloud_publishes
       SET audio_asset_id = NULL,
           audio_r2_key = 'erased',
           audio_sha256 = pg_catalog.repeat('0', 64),
           artwork_asset_id = NULL,
           artwork_r2_key = NULL,
           artwork_version_id = NULL,
           artwork_sha256 = NULL,
           idempotency_key = 'erased:' || id::text,
           request_digest = pg_catalog.decode(pg_catalog.repeat('00', 32), 'hex'),
           title = 'Deleted track',
           description = NULL,
           tag_list = NULL,
           disclosure_version = 'erased',
           soundcloud_track_id = NULL,
           soundcloud_permalink_url = NULL,
           error_code = CASE WHEN state = 'unknown_outcome' THEN 'erased_unresolved' ELSE NULL END,
           erased_at = v_now,
           updated_at = v_now
     WHERE user_id = NEW.id
       AND state IN ('submitting', 'unknown_outcome');

    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.music_soundcloud_forget_erased() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.music_soundcloud_forget_erased() IS 'veyrnox:migration:0712_music_soundcloud_publishing';

DROP TRIGGER IF EXISTS users_music_soundcloud_forget_erased ON public.users;
CREATE TRIGGER users_music_soundcloud_forget_erased
    AFTER UPDATE OF deleted_at ON public.users
    FOR EACH ROW
    WHEN (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL)
    EXECUTE FUNCTION private.music_soundcloud_forget_erased();
COMMENT ON TRIGGER users_music_soundcloud_forget_erased ON public.users IS 'veyrnox:migration:0712_music_soundcloud_publishing';

COMMIT;
