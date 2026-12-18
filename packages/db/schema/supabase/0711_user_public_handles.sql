-- 0711: Unified unique public handle schema — Stage 1 (Prepared / Inert).
-- Installs additive nullable columns on public.users, private handle/HMAC/consent/runtime-state
-- tables with forced RLS and REVOKE ALL, inert private helper functions, and a prepared-stage
-- guard rejecting direct non-NULL writes to the new public.users handle columns.
-- Production signup, Cinema/Music profile routes, and account erasure remain unchanged until
-- a separately reviewed forward migration atomically activates enforcement after API rollout.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Canonical handle columns on public.users (NULL remains valid for pre-backfill / erased rows).
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS handle TEXT NULL,
    ADD COLUMN IF NOT EXISTS handle_set_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS handle_public_consent_at TIMESTAMPTZ NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.users'::regclass AND conname = 'users_handle_format_check'
    ) THEN
        ALTER TABLE public.users
            ADD CONSTRAINT users_handle_format_check
            CHECK (handle IS NULL OR handle ~ '^[a-z][a-z0-9_]{2,29}$');
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS users_handle_unique_idx
    ON public.users (handle)
    WHERE handle IS NOT NULL;
COMMENT ON INDEX public.users_handle_unique_idx IS 'veyrnox:migration:0711_user_public_handles';

-- 2. Authoritative global handle registry (spelling PK IMMEDIATE; owner FK DEFERRED).
CREATE TABLE IF NOT EXISTS private.handle_registry (
    handle TEXT CONSTRAINT handle_registry_pkey PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('canonical', 'legacy_reservation', 'quarantined')),
    owner_user_id UUID NULL REFERENCES public.users(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT handle_registry_format_check CHECK (handle ~ '^[a-z][a-z0-9_]{2,29}$'),
    CONSTRAINT handle_registry_ownership_invariant CHECK (
        (kind IN ('canonical', 'legacy_reservation') AND owner_user_id IS NOT NULL)
        OR (kind = 'quarantined' AND owner_user_id IS NULL)
    )
);
COMMENT ON TABLE private.handle_registry IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_registry FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_registry FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS handle_registry_owner_user_idx
    ON private.handle_registry (owner_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS handle_registry_one_canonical_per_owner_idx
    ON private.handle_registry (owner_user_id)
    WHERE kind = 'canonical';

-- 3. Protected per-surface legacy ownership evidence (supports multi-owner quarantined spellings).
CREATE TABLE IF NOT EXISTS private.handle_legacy_bindings (
    surface TEXT NOT NULL CHECK (surface IN ('cinema_profiles', 'music_creator_profiles', 'music_collaboration_profiles')),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    handle TEXT NOT NULL REFERENCES private.handle_registry(handle),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (surface, user_id)
);
COMMENT ON TABLE private.handle_legacy_bindings IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_legacy_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_legacy_bindings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_legacy_bindings FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS handle_legacy_bindings_user_idx
    ON private.handle_legacy_bindings (user_id);
CREATE INDEX IF NOT EXISTS handle_legacy_bindings_handle_idx
    ON private.handle_legacy_bindings (handle);

-- 4. Legacy backfill conflict audit log (quarantined without choosing a winner; erased on account deletion).
CREATE TABLE IF NOT EXISTS private.handle_backfill_conflicts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    surface TEXT NOT NULL CHECK (surface IN ('cinema_profiles', 'music_creator_profiles', 'music_collaboration_profiles')),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    handle TEXT NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('cross_user_collision', 'multi_handle_user', 'protected_name')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (surface, user_id, handle, reason)
);
COMMENT ON TABLE private.handle_backfill_conflicts IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_backfill_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_backfill_conflicts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_backfill_conflicts FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS handle_backfill_conflicts_user_idx
    ON private.handle_backfill_conflicts (user_id);

-- 5. Normalized protected/reserved handle catalog.
CREATE TABLE IF NOT EXISTS private.reserved_handles (
    normalized TEXT PRIMARY KEY CHECK (normalized ~ '^[a-z0-9_]{2,30}$'),
    category TEXT NOT NULL CHECK (category IN ('brand_staff', 'route_infra'))
);
COMMENT ON TABLE private.reserved_handles IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.reserved_handles ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.reserved_handles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.reserved_handles FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO private.reserved_handles (normalized, category) VALUES
    ('veyrnox', 'brand_staff'), ('vey', 'brand_staff'), ('admin', 'brand_staff'),
    ('administrator', 'brand_staff'), ('moderator', 'brand_staff'), ('mod', 'brand_staff'),
    ('support', 'brand_staff'), ('help', 'brand_staff'), ('helpdesk', 'brand_staff'),
    ('staff', 'brand_staff'), ('team', 'brand_staff'), ('official', 'brand_staff'),
    ('system', 'brand_staff'), ('root', 'brand_staff'), ('security', 'brand_staff'),
    ('billing', 'brand_staff'), ('legal', 'brand_staff'), ('privacy', 'brand_staff'),
    ('terms', 'brand_staff'), ('abuse', 'brand_staff'), ('trust', 'brand_staff'),
    ('safety', 'brand_staff'), ('press', 'brand_staff'), ('media', 'brand_staff'),
    ('creator', 'brand_staff'), ('creators', 'brand_staff'), ('verified', 'brand_staff'),
    ('bot', 'brand_staff'), ('ai', 'brand_staff'),
    ('app', 'route_infra'), ('api', 'route_infra'), ('auth', 'route_infra'),
    ('login', 'route_infra'), ('logout', 'route_infra'), ('signup', 'route_infra'),
    ('signin', 'route_infra'), ('register', 'route_infra'), ('oauth', 'route_infra'),
    ('account', 'route_infra'), ('settings', 'route_infra'), ('profile', 'route_infra'),
    ('profiles', 'route_infra'), ('user', 'route_infra'), ('users', 'route_infra'),
    ('home', 'route_infra'), ('explore', 'route_infra'), ('search', 'route_infra'),
    ('discover', 'route_infra'), ('feed', 'route_infra'), ('library', 'route_infra'),
    ('create', 'route_infra'), ('studio', 'route_infra'), ('editor', 'route_infra'),
    ('music', 'route_infra'), ('cinema', 'route_infra'), ('social', 'route_infra'),
    ('publish', 'route_infra'), ('wins', 'route_infra'), ('credits', 'route_infra'),
    ('pricing', 'route_infra'), ('plans', 'route_infra'), ('shop', 'route_infra'),
    ('store', 'route_infra'), ('blog', 'route_infra'), ('docs', 'route_infra'),
    ('status', 'route_infra'), ('well_known', 'route_infra'), ('static', 'route_infra'),
    ('assets', 'route_infra'), ('cdn', 'route_infra'), ('www', 'route_infra'),
    ('mail', 'route_infra'), ('ftp', 'route_infra')
ON CONFLICT (normalized) DO NOTHING;

-- 6. Versioned keyed-HMAC retirement keys and tombstones (zero user_id, zero plaintext).
CREATE TABLE IF NOT EXISTS private.retired_handle_keys (
    key_version SMALLINT PRIMARY KEY CHECK (key_version > 0),
    secret_key BYTEA NOT NULL CHECK (octet_length(secret_key) >= 32),
    is_active BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.retired_handle_keys IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.retired_handle_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.retired_handle_keys FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.retired_handle_keys FROM PUBLIC, anon, authenticated, service_role;

CREATE UNIQUE INDEX IF NOT EXISTS retired_handle_keys_one_active_idx
    ON private.retired_handle_keys (is_active)
    WHERE is_active = true;

CREATE TABLE IF NOT EXISTS private.retired_handles (
    key_version SMALLINT NOT NULL REFERENCES private.retired_handle_keys(key_version),
    handle_mac BYTEA NOT NULL CHECK (octet_length(handle_mac) = 32),
    retired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (key_version, handle_mac)
);
COMMENT ON TABLE private.retired_handles IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.retired_handles ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.retired_handles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.retired_handles FROM PUBLIC, anon, authenticated, service_role;

-- 7. Account- and transaction-bound, single-use erasure transition authorizations (NO caller-settable GUC).
CREATE TABLE IF NOT EXISTS private.handle_erasure_authorizations (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    txid XID8 NOT NULL DEFAULT pg_current_xact_id(),
    old_users_handle TEXT NULL,
    old_creator_handle TEXT NULL,
    authorized_placeholder TEXT NULL CHECK (authorized_placeholder IS NULL OR authorized_placeholder ~ '^erased_[a-z0-9]{12,24}$'),
    allow_users_handle_clear BOOLEAN NOT NULL DEFAULT true,
    creator_consumed BOOLEAN NOT NULL DEFAULT false,
    users_consumed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.handle_erasure_authorizations IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_erasure_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_erasure_authorizations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_erasure_authorizations FROM PUBLIC, anon, authenticated, service_role;

-- 7b. Protected per-user, per-surface, per-spelling publication consents (never trust users.handle_public_consent_at).
CREATE TABLE IF NOT EXISTS private.handle_surface_consents (
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    surface TEXT NOT NULL CHECK (surface IN ('cinema_profiles', 'music_creator_profiles', 'music_collaboration_profiles')),
    handle TEXT NOT NULL CHECK (handle ~ '^[a-z][a-z0-9_]{2,29}$'),
    consented_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ NULL,
    PRIMARY KEY (user_id, surface)
);
COMMENT ON TABLE private.handle_surface_consents IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_surface_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_surface_consents FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_surface_consents FROM PUBLIC, anon, authenticated, service_role;

-- 7c. Single-row runtime state governing staged rollout:
--     - prepared:   inert additive schema; legacy signup/profile/erasure unchanged; direct non-NULL handle writes denied.
--     - enforced:   both assignment_enabled and publication_enabled true (activated only by a separate approved migration).
--     - downgraded: non-destructive rollback; assignment_enabled and publication_enabled both false; never resets on replay.
CREATE TABLE IF NOT EXISTS private.handle_runtime_state (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
    phase TEXT NOT NULL DEFAULT 'prepared' CHECK (phase IN ('prepared', 'enforced', 'downgraded')),
    assignment_enabled BOOLEAN NOT NULL DEFAULT false,
    publication_enabled BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT handle_runtime_state_phase_flags_chk CHECK (
        (phase = 'enforced' AND assignment_enabled = true AND publication_enabled = true)
        OR (phase IN ('prepared', 'downgraded') AND assignment_enabled = false AND publication_enabled = false)
    )
);
COMMENT ON TABLE private.handle_runtime_state IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_runtime_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_runtime_state FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_runtime_state FROM PUBLIC, anon, authenticated, service_role;

-- Insert prepared once; never reset state on replay.
INSERT INTO private.handle_runtime_state (id, phase, assignment_enabled, publication_enabled, updated_at)
VALUES (true, 'prepared', false, false, now())
ON CONFLICT (id) DO NOTHING;

-- 8. Built-in pg_catalog CSPRNG bytes helper (244 bits OS CSPRNG per 32-byte SHA-256 block;
--    empty search_path safe, zero pgcrypto dependency, never falls back to random() or timestamps).
CREATE OR REPLACE FUNCTION private.handle_csprng_bytes(p_len INTEGER)
RETURNS BYTEA
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_bytes BYTEA := ''::bytea;
BEGIN
    IF p_len IS NULL OR p_len < 1 OR p_len > 1024 THEN
        RAISE EXCEPTION 'HANDLE_CSPRNG_INVALID_LEN';
    END IF;
    WHILE pg_catalog.octet_length(v_bytes) < p_len LOOP
        v_bytes := v_bytes || pg_catalog.sha256(
            pg_catalog.uuid_send(pg_catalog.gen_random_uuid())
            || pg_catalog.uuid_send(pg_catalog.gen_random_uuid())
        );
    END LOOP;
    v_bytes := pg_catalog.substr(v_bytes, 1, p_len);
    IF v_bytes IS NULL OR pg_catalog.octet_length(v_bytes) <> p_len THEN
        RAISE EXCEPTION 'HANDLE_CSPRNG_UNAVAILABLE';
    END IF;
    RETURN v_bytes;
END $$;
REVOKE ALL ON FUNCTION private.handle_csprng_bytes(INTEGER) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.handle_csprng_bytes(INTEGER) IS 'veyrnox:migration:0711_user_public_handles';

CREATE OR REPLACE FUNCTION private.handle_hmac_sha256(p_value TEXT, p_key BYTEA)
RETURNS BYTEA
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_schema TEXT;
    v_mac BYTEA;
BEGIN
    IF p_value IS NULL OR p_key IS NULL OR octet_length(p_key) < 32 THEN
        RAISE EXCEPTION 'HANDLE_HMAC_KEY_UNAVAILABLE';
    END IF;
    SELECT n.nspname INTO v_schema
      FROM pg_catalog.pg_extension e
      JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pgcrypto';
    IF v_schema IS NULL OR v_schema NOT IN ('extensions', 'public') THEN
        RAISE EXCEPTION 'HANDLE_HMAC_UNAVAILABLE';
    END IF;
    EXECUTE format('SELECT %I.hmac($1, $2, $3)', v_schema)
       INTO v_mac
      USING convert_to(p_value, 'UTF8'), p_key, 'sha256';
    IF v_mac IS NULL OR octet_length(v_mac) <> 32 THEN
        RAISE EXCEPTION 'HANDLE_HMAC_UNAVAILABLE';
    END IF;
    RETURN v_mac;
END $$;
REVOKE ALL ON FUNCTION private.handle_hmac_sha256(TEXT, BYTEA) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.handle_hmac_sha256(TEXT, BYTEA) IS 'veyrnox:migration:0711_user_public_handles';

-- Seed initial CSPRNG HMAC key v1 if no active key exists (fail closed if pgcrypto unavailable).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM private.retired_handle_keys WHERE is_active = true) THEN
        INSERT INTO private.retired_handle_keys (key_version, secret_key, is_active)
        VALUES (1, private.handle_csprng_bytes(32), true)
        ON CONFLICT (key_version) DO NOTHING;
    END IF;
END $$;

-- 9. Exact 30-symbol rejection-sampled CSPRNG suffix generator (zero modulo bias).
--    Alphabet: abcdefghjkmnpqrstvwxyz23456789 (22 lowercase letters + 8 digits = 30 symbols; excludes 0/o, 1/i/l, u).
CREATE OR REPLACE FUNCTION private.generate_handle_suffix(p_len INTEGER)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_alphabet CONSTANT TEXT := 'abcdefghjkmnpqrstvwxyz23456789';
    v_out TEXT := '';
    v_buf BYTEA;
    v_bitbuf INTEGER := 0;
    v_bits INTEGER := 0;
    v_idx INTEGER;
    v_byte INTEGER;
    v_val INTEGER;
    v_rounds INTEGER := 0;
BEGIN
    IF p_len IS NULL OR p_len NOT IN (6, 8) THEN
        RAISE EXCEPTION 'HANDLE_SUFFIX_INVALID_LEN';
    END IF;

    WHILE length(v_out) < p_len LOOP
        v_rounds := v_rounds + 1;
        IF v_rounds > 16 THEN
            RAISE EXCEPTION 'HANDLE_CSPRNG_EXHAUSTED';
        END IF;
        v_buf := private.handle_csprng_bytes(8);
        FOR v_idx IN 0..7 LOOP
            v_byte := get_byte(v_buf, v_idx);
            v_bitbuf := (v_bitbuf << 8) | v_byte;
            v_bits := v_bits + 8;
            WHILE v_bits >= 5 AND length(v_out) < p_len LOOP
                v_bits := v_bits - 5;
                v_val := (v_bitbuf >> v_bits) & 31;
                IF v_val < 30 THEN
                    v_out := v_out || substr(v_alphabet, v_val + 1, 1);
                END IF;
            END LOOP;
            EXIT WHEN length(v_out) >= p_len;
        END LOOP;
    END LOOP;

    RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION private.generate_handle_suffix(INTEGER) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.generate_handle_suffix(INTEGER) IS 'veyrnox:migration:0711_user_public_handles';

-- 10. Protected-name, confusable, impersonation, email-like, and mixed-script checks.
CREATE OR REPLACE FUNCTION private.is_protected_handle(p_candidate TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_clean TEXT;
    v_skel_i TEXT;
    v_skel_l TEXT;
    v_skel TEXT;
    v_prefix TEXT;
    v_suffix TEXT;
BEGIN
    IF p_candidate IS NULL OR btrim(p_candidate) = '' THEN
        RETURN true;
    END IF;

    v_clean := lower(btrim(p_candidate));

    -- Reserve erased / erased_* namespace unconditionally.
    IF v_clean LIKE 'erased%' THEN
        RETURN true;
    END IF;

    -- Direct match against normalized reserved_handles table (with and without underscores).
    IF EXISTS (
        SELECT 1 FROM private.reserved_handles r
        WHERE r.normalized = v_clean
           OR r.normalized = replace(v_clean, '_', '')
    ) THEN
        RETURN true;
    END IF;

    -- Conservative confusable skeletons (1->i and 1->l, 0->o, 3->e, 4->a, 5->s, 7->t, 8->b; strip non-alnum).
    v_skel_i := regexp_replace(
        translate(v_clean, '0134578', 'oieastb'),
        '[^a-z0-9]+', '', 'g'
    );
    v_skel_l := regexp_replace(
        translate(v_clean, '0134578', 'oleastb'),
        '[^a-z0-9]+', '', 'g'
    );

    FOREACH v_skel IN ARRAY ARRAY[v_skel_i, v_skel_l] LOOP
        IF v_skel = '' THEN
            CONTINUE;
        END IF;

        IF v_skel LIKE 'erased%' THEN
            RETURN true;
        END IF;

        IF EXISTS (
            SELECT 1 FROM private.reserved_handles r
            WHERE replace(r.normalized, '_', '') = v_skel
        ) THEN
            RETURN true;
        END IF;

        -- Protected prefixes.
        FOREACH v_prefix IN ARRAY ARRAY[
            'veyrnox', 'admin', 'support', 'staff', 'moderator',
            'official', 'security', 'billing', 'system', 'teamveyrnox'
        ] LOOP
            IF v_skel LIKE v_prefix || '%' THEN
                RETURN true;
            END IF;
        END LOOP;

        -- Protected suffixes.
        FOREACH v_suffix IN ARRAY ARRAY[
            'official', 'admin', 'support', 'staff', 'verified'
        ] LOOP
            IF v_skel LIKE '%' || v_suffix THEN
                RETURN true;
            END IF;
        END LOOP;

        -- Protected brand/staff compounds.
        IF v_skel LIKE '%veyrnox%' THEN
            RETURN true;
        END IF;
    END LOOP;

    RETURN false;
END $$;
REVOKE ALL ON FUNCTION private.is_protected_handle(TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.is_protected_handle(TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- Deterministic ASCII stem normalization with pre-strip email-like & mixed-script rejection.
CREATE OR REPLACE FUNCTION private.normalize_handle_stem(p_raw_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_raw TEXT;
    v_stem TEXT;
BEGIN
    IF p_raw_name IS NULL THEN
        RETURN 'member';
    END IF;
    v_raw := btrim(p_raw_name);
    IF v_raw = '' OR char_length(v_raw) > 200 THEN
        RETURN 'member';
    END IF;

    -- Pre-strip email-like rejection (even if placed inside full_name/name).
    IF position('@' IN v_raw) > 0
       OR v_raw ~* 'mailto:'
       OR v_raw ~ '\S+@\S+' THEN
        RETURN 'member';
    END IF;

    -- Pre-strip mixed-script imitation rejection (Latin combined with Cyrillic or Greek characters).
    IF v_raw ~ '[A-Za-z]' AND v_raw ~ '[\u0370-\u03FF\u0400-\u052F\u1F00-\u1FFF]' THEN
        RETURN 'member';
    END IF;

    v_raw := lower(v_raw);

    -- Check protected-name / confusable / impersonation BEFORE truncation.
    IF private.is_protected_handle(v_raw) THEN
        RETURN 'member';
    END IF;

    -- Strip non-[a-z0-9] characters and leading digits.
    v_stem := regexp_replace(v_raw, '[^a-z0-9]+', '', 'g');
    v_stem := regexp_replace(v_stem, '^[0-9]+', '');

    -- Check protected-name again before truncation on stripped stem.
    IF v_stem = '' OR char_length(v_stem) < 2 OR private.is_protected_handle(v_stem) THEN
        RETURN 'member';
    END IF;

    -- Truncate to at most 20 characters and re-run protected-name check AFTER truncation.
    v_stem := left(v_stem, 20);
    IF char_length(v_stem) < 2 OR v_stem !~ '^[a-z][a-z0-9]{1,19}$' OR private.is_protected_handle(v_stem) THEN
        RETURN 'member';
    END IF;

    RETURN v_stem;
END $$;
REVOKE ALL ON FUNCTION private.normalize_handle_stem(TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.normalize_handle_stem(TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- Allowlisted metadata provenance extraction (never reads email, helper, or provider IDs).
CREATE OR REPLACE FUNCTION private.extract_safe_profile_name(p_meta JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_full TEXT;
    v_name TEXT;
    v_given TEXT;
    v_family TEXT;
    v_joined TEXT;
BEGIN
    IF p_meta IS NULL OR jsonb_typeof(p_meta) <> 'object' THEN
        RETURN NULL;
    END IF;

    IF jsonb_typeof(p_meta->'full_name') = 'string' THEN
        v_full := btrim(p_meta->>'full_name');
        IF v_full <> '' AND char_length(v_full) <= 200 THEN
            RETURN v_full;
        END IF;
    END IF;

    IF jsonb_typeof(p_meta->'name') = 'string' THEN
        v_name := btrim(p_meta->>'name');
        IF v_name <> '' AND char_length(v_name) <= 200 THEN
            RETURN v_name;
        END IF;
    END IF;

    IF jsonb_typeof(p_meta->'given_name') = 'string' THEN
        v_given := NULLIF(btrim(p_meta->>'given_name'), '');
        IF v_given IS NOT NULL AND char_length(v_given) > 100 THEN
            v_given := NULL;
        END IF;
    END IF;

    IF jsonb_typeof(p_meta->'family_name') = 'string' THEN
        v_family := NULLIF(btrim(p_meta->>'family_name'), '');
        IF v_family IS NOT NULL AND char_length(v_family) > 100 THEN
            v_family := NULL;
        END IF;
    END IF;

    v_joined := NULLIF(btrim(concat_ws(' ', v_given, v_family)), '');
    IF v_joined IS NOT NULL AND char_length(v_joined) <= 200 THEN
        RETURN v_joined;
    END IF;

    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.extract_safe_profile_name(JSONB) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.extract_safe_profile_name(JSONB) IS 'veyrnox:migration:0711_user_public_handles';

-- 11. Keyed-HMAC retirement lookup across ALL active and retained key versions (fail closed if no active key).
CREATE OR REPLACE FUNCTION private.is_handle_retired(p_handle TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_key RECORD;
    v_has_active BOOLEAN := false;
    v_mac BYTEA;
BEGIN
    IF p_handle IS NULL THEN
        RETURN false;
    END IF;

    FOR v_key IN
        SELECT key_version, secret_key, is_active
          FROM private.retired_handle_keys
         ORDER BY key_version
    LOOP
        IF v_key.is_active THEN
            v_has_active := true;
        END IF;
        v_mac := private.handle_hmac_sha256(lower(btrim(p_handle)), v_key.secret_key);
        IF EXISTS (
            SELECT 1 FROM private.retired_handles rh
             WHERE rh.key_version = v_key.key_version
               AND rh.handle_mac = v_mac
        ) THEN
            RETURN true;
        END IF;
    END LOOP;

    IF NOT v_has_active THEN
        RAISE EXCEPTION 'HANDLE_HMAC_KEY_UNAVAILABLE';
    END IF;

    RETURN false;
END $$;
REVOKE ALL ON FUNCTION private.is_handle_retired(TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.is_handle_retired(TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- 12. Prepared-stage guard: keep production signup, profile, and erasure flows unchanged
--     while rejecting direct non-NULL writes to the new user handle fields until a separately
--     reviewed forward migration activates enforcement. Refuses missing or inconsistent state.
CREATE OR REPLACE FUNCTION private.guard_prepared_user_handle_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_phase TEXT;
    v_assign BOOLEAN;
    v_pub BOOLEAN;
BEGIN
    SELECT phase, assignment_enabled, publication_enabled
      INTO v_phase, v_assign, v_pub
      FROM private.handle_runtime_state
     WHERE id = true;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID: missing singleton row' USING ERRCODE = '55000';
    END IF;

    IF (v_phase = 'enforced' AND NOT (v_assign AND v_pub))
       OR (v_phase IN ('prepared', 'downgraded') AND (v_assign OR v_pub))
       OR v_phase NOT IN ('prepared', 'enforced', 'downgraded') THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID: inconsistent phase=% assign=% pub=%',
            v_phase, v_assign, v_pub USING ERRCODE = '55000';
    END IF;

    IF v_phase IN ('prepared', 'downgraded') THEN
        IF NEW.handle IS NOT NULL
           OR NEW.handle_set_at IS NOT NULL
           OR NEW.handle_public_consent_at IS NOT NULL THEN
            RAISE EXCEPTION 'HANDLE_PREPARED_STATE_WRITE_DENIED' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- Fail closed if runtime state was flipped to enforced without replacing this prepared guard.
    RAISE EXCEPTION 'HANDLE_PREPARED_GUARD_UNEXPECTED_PHASE' USING ERRCODE = '55000';
END $$;
REVOKE ALL ON FUNCTION private.guard_prepared_user_handle_fields() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.guard_prepared_user_handle_fields() IS 'veyrnox:migration:0711_user_public_handles';

DO $$
DECLARE
    v_phase TEXT;
BEGIN
    SELECT phase INTO v_phase FROM private.handle_runtime_state WHERE id = true;
    IF v_phase = 'prepared' THEN
        DROP TRIGGER IF EXISTS users_guard_prepared_handle_fields ON public.users;
        CREATE TRIGGER users_guard_prepared_handle_fields
            BEFORE INSERT OR UPDATE ON public.users
            FOR EACH ROW EXECUTE FUNCTION private.guard_prepared_user_handle_fields();
        COMMENT ON TRIGGER users_guard_prepared_handle_fields ON public.users IS 'veyrnox:migration:0711_user_public_handles';
    END IF;
END $$;

COMMIT;
