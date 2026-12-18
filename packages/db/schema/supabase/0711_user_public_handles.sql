-- 0711: Unified unique public handle schema, pre-activation reservations,
-- CSPRNG auto-generator, global ownership & consent triggers, and keyed-HMAC erasure
-- (USER-HANDLE-01 v5, PR 1).
--
-- Migration 0708 remains reserved for SoundCloud.
-- Active-row NOT NULL CHECK on public.users.handle is deferred until after the
-- separately approved existing-user backfill.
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

-- 7c. Single-row runtime state so rollback disables new assignment & exposure while retaining ownership, erasure & HMAC guards.
CREATE TABLE IF NOT EXISTS private.handle_runtime_state (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
    assignment_enabled BOOLEAN NOT NULL DEFAULT true,
    publication_enabled BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.handle_runtime_state IS 'veyrnox:migration:0711_user_public_handles';
ALTER TABLE private.handle_runtime_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.handle_runtime_state FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.handle_runtime_state FROM PUBLIC, anon, authenticated, service_role;

INSERT INTO private.handle_runtime_state (id, assignment_enabled, publication_enabled, updated_at)
VALUES (true, true, true, now())
ON CONFLICT (id) DO UPDATE
   SET assignment_enabled = true,
       publication_enabled = true,
       updated_at = now();

-- 8. Trusted schema-verified pgcrypto helpers (fail closed; never fall back to random() or timestamps).
CREATE OR REPLACE FUNCTION private.handle_csprng_bytes(p_len INTEGER)
RETURNS BYTEA
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_schema TEXT;
    v_bytes BYTEA;
BEGIN
    IF p_len IS NULL OR p_len < 1 OR p_len > 1024 THEN
        RAISE EXCEPTION 'HANDLE_CSPRNG_INVALID_LEN';
    END IF;
    SELECT n.nspname INTO v_schema
      FROM pg_catalog.pg_extension e
      JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pgcrypto';
    IF v_schema IS NULL OR v_schema NOT IN ('extensions', 'public') THEN
        RAISE EXCEPTION 'HANDLE_CSPRNG_UNAVAILABLE';
    END IF;
    EXECUTE format('SELECT %I.gen_random_bytes($1)', v_schema) INTO v_bytes USING p_len;
    IF v_bytes IS NULL OR octet_length(v_bytes) <> p_len THEN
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
    IF v_clean = 'erased' OR v_clean LIKE 'erased\_%' ESCAPE '\' OR v_clean LIKE 'erased%' THEN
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

-- 12. Atomic pre-activation legacy reservation (before activating any surface trigger).
DO $$
BEGIN
    LOCK TABLE public.cinema_profiles, public.music_creator_profiles, public.music_collaboration_profiles
        IN SHARE ROW EXCLUSIVE MODE;

    -- Collect all existing non-erased legacy surface spellings across all 3 surfaces.
    WITH raw_bindings AS (
        SELECT 'cinema_profiles'::text AS surface, cp.user_id, lower(btrim(cp.username)) AS handle
          FROM public.cinema_profiles cp
         WHERE cp.username IS NOT NULL AND btrim(cp.username) <> ''
        UNION ALL
        SELECT 'music_creator_profiles'::text AS surface, mc.user_id, lower(btrim(mc.handle)) AS handle
          FROM public.music_creator_profiles mc
          JOIN public.users u ON u.id = mc.user_id
         WHERE mc.handle IS NOT NULL AND btrim(mc.handle) <> ''
           AND NOT (u.deleted_at IS NOT NULL AND lower(btrim(mc.handle)) ~ '^erased_[a-z0-9]{12,24}$')
        UNION ALL
        SELECT 'music_collaboration_profiles'::text AS surface, mcol.user_id, lower(btrim(mcol.handle)) AS handle
          FROM public.music_collaboration_profiles mcol
         WHERE mcol.handle IS NOT NULL AND btrim(mcol.handle) <> ''
    ),
    handle_stats AS (
        SELECT handle,
               count(DISTINCT user_id) AS owner_cnt,
               min(user_id::text)::uuid AS sole_owner_id,
               private.is_protected_handle(handle) AS is_prot
          FROM raw_bindings
         GROUP BY handle
    ),
    user_stats AS (
        SELECT user_id, count(DISTINCT handle) AS handle_cnt
          FROM raw_bindings
         GROUP BY user_id
    ),
    classified AS (
        SELECT hs.handle,
               CASE
                   WHEN hs.owner_cnt > 1 OR hs.is_prot
                        OR EXISTS (
                            SELECT 1 FROM raw_bindings rb
                            JOIN user_stats us ON us.user_id = rb.user_id
                            WHERE rb.handle = hs.handle AND us.handle_cnt > 1
                        )
                   THEN 'quarantined'
                   ELSE 'legacy_reservation'
               END AS kind,
               CASE
                   WHEN hs.owner_cnt > 1 OR hs.is_prot
                        OR EXISTS (
                            SELECT 1 FROM raw_bindings rb
                            JOIN user_stats us ON us.user_id = rb.user_id
                            WHERE rb.handle = hs.handle AND us.handle_cnt > 1
                        )
                   THEN NULL::uuid
                   ELSE hs.sole_owner_id
               END AS owner_user_id
          FROM handle_stats hs
         WHERE hs.handle ~ '^[a-z][a-z0-9_]{2,29}$'
    )
    INSERT INTO private.handle_registry (handle, kind, owner_user_id)
    SELECT c.handle, c.kind, c.owner_user_id
      FROM classified c
    ON CONFLICT (handle) DO NOTHING;

    -- Record every existing per-surface legacy binding (including both owners of quarantined spellings).
    WITH raw_bindings AS (
        SELECT 'cinema_profiles'::text AS surface, cp.user_id, lower(btrim(cp.username)) AS handle
          FROM public.cinema_profiles cp
         WHERE cp.username IS NOT NULL AND btrim(cp.username) <> ''
        UNION ALL
        SELECT 'music_creator_profiles'::text AS surface, mc.user_id, lower(btrim(mc.handle)) AS handle
          FROM public.music_creator_profiles mc
          JOIN public.users u ON u.id = mc.user_id
         WHERE mc.handle IS NOT NULL AND btrim(mc.handle) <> ''
           AND NOT (u.deleted_at IS NOT NULL AND lower(btrim(mc.handle)) ~ '^erased_[a-z0-9]{12,24}$')
        UNION ALL
        SELECT 'music_collaboration_profiles'::text AS surface, mcol.user_id, lower(btrim(mcol.handle)) AS handle
          FROM public.music_collaboration_profiles mcol
         WHERE mcol.handle IS NOT NULL AND btrim(mcol.handle) <> ''
    )
    INSERT INTO private.handle_legacy_bindings (surface, user_id, handle)
    SELECT rb.surface, rb.user_id, rb.handle
      FROM raw_bindings rb
      JOIN private.handle_registry hr ON hr.handle = rb.handle
    ON CONFLICT (surface, user_id) DO NOTHING;

    -- Record conflicts without choosing a winner or overwriting any existing URL.
    WITH raw_bindings AS (
        SELECT 'cinema_profiles'::text AS surface, cp.user_id, lower(btrim(cp.username)) AS handle
          FROM public.cinema_profiles cp
         WHERE cp.username IS NOT NULL AND btrim(cp.username) <> ''
        UNION ALL
        SELECT 'music_creator_profiles'::text AS surface, mc.user_id, lower(btrim(mc.handle)) AS handle
          FROM public.music_creator_profiles mc
          JOIN public.users u ON u.id = mc.user_id
         WHERE mc.handle IS NOT NULL AND btrim(mc.handle) <> ''
           AND NOT (u.deleted_at IS NOT NULL AND lower(btrim(mc.handle)) ~ '^erased_[a-z0-9]{12,24}$')
        UNION ALL
        SELECT 'music_collaboration_profiles'::text AS surface, mcol.user_id, lower(btrim(mcol.handle)) AS handle
          FROM public.music_collaboration_profiles mcol
         WHERE mcol.handle IS NOT NULL AND btrim(mcol.handle) <> ''
    ),
    handle_stats AS (
        SELECT handle, count(DISTINCT user_id) AS owner_cnt, private.is_protected_handle(handle) AS is_prot
          FROM raw_bindings
         GROUP BY handle
    ),
    user_stats AS (
        SELECT user_id, count(DISTINCT handle) AS handle_cnt
          FROM raw_bindings
         GROUP BY user_id
    )
    INSERT INTO private.handle_backfill_conflicts (surface, user_id, handle, reason)
    SELECT rb.surface, rb.user_id, rb.handle,
           CASE
               WHEN hs.owner_cnt > 1 THEN 'cross_user_collision'
               WHEN hs.is_prot THEN 'protected_name'
               ELSE 'multi_handle_user'
           END
      FROM raw_bindings rb
      JOIN handle_stats hs ON hs.handle = rb.handle
      JOIN user_stats us ON us.user_id = rb.user_id
     WHERE hs.owner_cnt > 1 OR hs.is_prot OR us.handle_cnt > 1
    ON CONFLICT (surface, user_id, handle, reason) DO NOTHING;
END $$;

-- 13. Global ownership, consent, impersonation, retirement, and single-use erasure triggers.
CREATE OR REPLACE FUNCTION private.enforce_users_handle_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_consumed INTEGER;
    v_assignment_enabled BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.handle IS NULL THEN
            IF NEW.deleted_at IS NOT NULL THEN
                RETURN NEW;
            END IF;
            SELECT rs.assignment_enabled INTO v_assignment_enabled
              FROM private.handle_runtime_state rs
             WHERE rs.id = true;
            IF NOT COALESCE(v_assignment_enabled, true) THEN
                RETURN NEW;
            END IF;
            RAISE EXCEPTION 'HANDLE_REQUIRED_FOR_ACTIVE_USER' USING ERRCODE = '23514';
        END IF;
        IF NEW.handle !~ '^[a-z][a-z0-9_]{2,29}$'
           OR private.is_protected_handle(NEW.handle)
           OR private.is_handle_retired(NEW.handle) THEN
            RAISE EXCEPTION 'HANDLE_INVALID_OR_UNAVAILABLE' USING ERRCODE = '23514';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM private.handle_registry hr
             WHERE hr.handle = NEW.handle
               AND hr.kind = 'canonical'
               AND hr.owner_user_id = NEW.id
        ) THEN
            RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- TG_OP = 'UPDATE': reject immutable owner id changes BEFORE any early return or erasure check.
    IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'HANDLE_OWNER_IMMUTABLE' USING ERRCODE = '42501';
    END IF;

    IF NEW.handle IS NOT DISTINCT FROM OLD.handle THEN
        RETURN NEW;
    END IF;

    IF NEW.handle IS NULL THEN
        -- Clearing a non-NULL canonical handle is permitted ONLY via single-use, transaction-
        -- and exact-transition-bound erasure authorization (never via caller-settable GUC).
        UPDATE private.handle_erasure_authorizations a
           SET users_consumed = true
         WHERE a.user_id = NEW.id
           AND a.txid = pg_current_xact_id()
           AND a.users_consumed = false
           AND a.allow_users_handle_clear = true
           AND a.old_users_handle IS NOT DISTINCT FROM OLD.handle;
        GET DIAGNOSTICS v_consumed = ROW_COUNT;
        IF v_consumed <> 1 THEN
            RAISE EXCEPTION 'HANDLE_ERASURE_UNAUTHORIZED' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.handle !~ '^[a-z][a-z0-9_]{2,29}$'
       OR private.is_protected_handle(NEW.handle)
       OR private.is_handle_retired(NEW.handle) THEN
        RAISE EXCEPTION 'HANDLE_INVALID_OR_UNAVAILABLE' USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM private.handle_registry hr
         WHERE hr.handle = NEW.handle
           AND hr.kind = 'canonical'
           AND hr.owner_user_id = NEW.id
    ) THEN
        RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.enforce_users_handle_write() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.enforce_users_handle_write() IS 'veyrnox:migration:0711_user_public_handles';

DROP TRIGGER IF EXISTS users_enforce_handle_write ON public.users;
CREATE TRIGGER users_enforce_handle_write
    BEFORE INSERT OR UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION private.enforce_users_handle_write();
COMMENT ON TRIGGER users_enforce_handle_write ON public.users IS 'veyrnox:migration:0711_user_public_handles';

CREATE OR REPLACE FUNCTION private.enforce_surface_handle_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_surface TEXT := TG_TABLE_NAME;
    v_new_handle TEXT;
    v_old_handle TEXT;
    v_consumed INTEGER;
    v_pub_enabled BOOLEAN;
BEGIN
    -- Reject owner transfers FIRST, before any early return or erasure placeholder check.
    IF TG_OP = 'UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'HANDLE_OWNER_IMMUTABLE' USING ERRCODE = '42501';
    END IF;

    IF v_surface = 'cinema_profiles' THEN
        v_new_handle := NEW.username;
        v_old_handle := CASE WHEN TG_OP = 'UPDATE' THEN OLD.username ELSE NULL END;
    ELSE
        v_new_handle := NEW.handle;
        v_old_handle := CASE WHEN TG_OP = 'UPDATE' THEN OLD.handle ELSE NULL END;
    END IF;

    -- Unrelated profile updates preserving an unchanged valid binding are permitted.
    IF TG_OP = 'UPDATE' AND v_new_handle IS NOT DISTINCT FROM v_old_handle THEN
        IF v_surface = 'music_creator_profiles'
           AND v_new_handle ~ '^erased_[a-z0-9]{12,24}$'
           AND EXISTS (
               SELECT 1 FROM public.users u
                WHERE u.id = NEW.user_id AND u.deleted_at IS NOT NULL
           ) THEN
            RETURN NEW;
        END IF;
        IF EXISTS (
            SELECT 1 FROM private.handle_registry hr
             WHERE hr.handle = v_new_handle
               AND hr.owner_user_id = NEW.user_id
               AND hr.kind IN ('canonical', 'legacy_reservation')
        ) OR EXISTS (
            SELECT 1 FROM private.handle_legacy_bindings lb
             WHERE lb.surface = v_surface
               AND lb.user_id = NEW.user_id
               AND lb.handle = v_new_handle
        ) THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION' USING ERRCODE = '42501';
    END IF;

    -- Trusted erasure placeholder write on music_creator_profiles: single-use, exact old->new transition.
    IF v_surface = 'music_creator_profiles'
       AND TG_OP = 'UPDATE'
       AND v_new_handle ~ '^erased_[a-z0-9]{12,24}$' THEN
        UPDATE private.handle_erasure_authorizations a
           SET creator_consumed = true
         WHERE a.user_id = NEW.user_id
           AND a.txid = pg_current_xact_id()
           AND a.creator_consumed = false
           AND a.old_creator_handle IS NOT DISTINCT FROM v_old_handle
           AND a.authorized_placeholder = v_new_handle;
        GET DIAGNOSTICS v_consumed = ROW_COUNT;
        IF v_consumed <> 1 THEN
            RAISE EXCEPTION 'HANDLE_ERASURE_UNAUTHORIZED' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- During downgrade, block all new public handle exposures while keeping ownership & erasure active.
    SELECT rs.publication_enabled INTO v_pub_enabled
      FROM private.handle_runtime_state rs
     WHERE rs.id = true;
    IF NOT COALESCE(v_pub_enabled, false) THEN
        RAISE EXCEPTION 'HANDLE_PUBLICATION_DISABLED' USING ERRCODE = '42501';
    END IF;

    -- Any INSERT or handle rename must pass format, impersonation, and retirement checks.
    IF v_new_handle IS NULL
       OR v_new_handle !~ '^[a-z][a-z0-9_]{2,29}$'
       OR private.is_protected_handle(v_new_handle)
       OR private.is_handle_retired(v_new_handle) THEN
        RAISE EXCEPTION 'HANDLE_INVALID_OR_UNAVAILABLE' USING ERRCODE = '23514';
    END IF;

    -- New exposure must match the user's canonical handle in private.handle_registry.
    -- Rejects legacy_reservation, quarantined spellings, other owners' handles, and unregistered claims.
    IF NOT EXISTS (
        SELECT 1 FROM private.handle_registry hr
         WHERE hr.handle = v_new_handle
           AND hr.owner_user_id = NEW.user_id
           AND hr.kind = 'canonical'
    ) THEN
        RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION' USING ERRCODE = '42501';
    END IF;

    -- Server-enforced explicit publication consent bound to exact (user_id, surface, handle).
    -- Never trusts public.users.handle_public_consent_at directly.
    IF NOT EXISTS (
        SELECT 1
          FROM private.handle_surface_consents sc
          JOIN public.users u ON u.id = sc.user_id
         WHERE sc.user_id = NEW.user_id
           AND u.deleted_at IS NULL
           AND sc.surface = v_surface
           AND sc.handle = v_new_handle
           AND sc.revoked_at IS NULL
    ) THEN
        RAISE EXCEPTION 'HANDLE_PUBLIC_CONSENT_REQUIRED' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.enforce_surface_handle_write() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.enforce_surface_handle_write() IS 'veyrnox:migration:0711_user_public_handles';

DROP TRIGGER IF EXISTS cinema_profiles_enforce_handle_write ON public.cinema_profiles;
CREATE TRIGGER cinema_profiles_enforce_handle_write
    BEFORE INSERT OR UPDATE ON public.cinema_profiles
    FOR EACH ROW EXECUTE FUNCTION private.enforce_surface_handle_write();
COMMENT ON TRIGGER cinema_profiles_enforce_handle_write ON public.cinema_profiles IS 'veyrnox:migration:0711_user_public_handles';

DROP TRIGGER IF EXISTS music_creator_profiles_enforce_handle_write ON public.music_creator_profiles;
CREATE TRIGGER music_creator_profiles_enforce_handle_write
    BEFORE INSERT OR UPDATE ON public.music_creator_profiles
    FOR EACH ROW EXECUTE FUNCTION private.enforce_surface_handle_write();
COMMENT ON TRIGGER music_creator_profiles_enforce_handle_write ON public.music_creator_profiles IS 'veyrnox:migration:0711_user_public_handles';

DROP TRIGGER IF EXISTS music_collaboration_profiles_enforce_handle_write ON public.music_collaboration_profiles;
CREATE TRIGGER music_collaboration_profiles_enforce_handle_write
    BEFORE INSERT OR UPDATE ON public.music_collaboration_profiles
    FOR EACH ROW EXECUTE FUNCTION private.enforce_surface_handle_write();
COMMENT ON TRIGGER music_collaboration_profiles_enforce_handle_write ON public.music_collaboration_profiles IS 'veyrnox:migration:0711_user_public_handles';

-- 14. Server-enforced explicit per-surface publication consent RPCs (verifies exact previewed handle before opt-in).
CREATE OR REPLACE FUNCTION public.grant_handle_public_consent(
    p_auth_id TEXT,
    p_surface TEXT,
    p_expected_handle TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_surface_table TEXT;
    v_pub_enabled BOOLEAN;
    v_now TIMESTAMPTZ := now();
BEGIN
    IF p_auth_id IS NULL OR btrim(p_auth_id) = ''
       OR p_surface IS NULL OR p_surface NOT IN ('cinema', 'music_creator', 'music_collaboration')
       OR p_expected_handle IS NULL OR btrim(p_expected_handle) = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;

    SELECT rs.publication_enabled INTO v_pub_enabled
      FROM private.handle_runtime_state rs
     WHERE rs.id = true;
    IF NOT COALESCE(v_pub_enabled, false) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLICATION_DISABLED');
    END IF;

    v_surface_table := CASE p_surface
        WHEN 'cinema' THEN 'cinema_profiles'
        WHEN 'music_creator' THEN 'music_creator_profiles'
        WHEN 'music_collaboration' THEN 'music_collaboration_profiles'
    END;

    SELECT * INTO v_user
      FROM public.users u
     WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND OR v_user.handle IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;

    IF v_user.handle IS DISTINCT FROM p_expected_handle THEN
        RETURN jsonb_build_object('ok', false, 'code', 'HANDLE_MISMATCH');
    END IF;

    INSERT INTO private.handle_surface_consents (user_id, surface, handle, consented_at, revoked_at)
    VALUES (v_user.id, v_surface_table, v_user.handle, v_now, NULL)
    ON CONFLICT (user_id, surface) DO UPDATE
       SET handle = EXCLUDED.handle,
           consented_at = EXCLUDED.consented_at,
           revoked_at = NULL;

    UPDATE public.users
       SET handle_public_consent_at = COALESCE(handle_public_consent_at, v_now),
           updated_at = now()
     WHERE id = v_user.id;

    RETURN jsonb_build_object(
        'ok', true,
        'surface', p_surface,
        'handle', v_user.handle,
        'consented_at', v_now
    );
END $$;
REVOKE ALL ON FUNCTION public.grant_handle_public_consent(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_handle_public_consent(TEXT, TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.grant_handle_public_consent(TEXT, TEXT, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

CREATE OR REPLACE FUNCTION public.revoke_handle_public_consent(
    p_auth_id TEXT,
    p_surface TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_surface_table TEXT;
    v_now TIMESTAMPTZ := now();
    v_remaining INTEGER;
BEGIN
    IF p_auth_id IS NULL OR btrim(p_auth_id) = ''
       OR p_surface IS NULL OR p_surface NOT IN ('cinema', 'music_creator', 'music_collaboration') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;

    v_surface_table := CASE p_surface
        WHEN 'cinema' THEN 'cinema_profiles'
        WHEN 'music_creator' THEN 'music_creator_profiles'
        WHEN 'music_collaboration' THEN 'music_collaboration_profiles'
    END;

    SELECT * INTO v_user
      FROM public.users u
     WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;

    UPDATE private.handle_surface_consents
       SET revoked_at = v_now
     WHERE user_id = v_user.id
       AND surface = v_surface_table
       AND revoked_at IS NULL;

    SELECT count(*)::int INTO v_remaining
      FROM private.handle_surface_consents
     WHERE user_id = v_user.id AND revoked_at IS NULL;

    IF v_remaining = 0 THEN
        UPDATE public.users
           SET handle_public_consent_at = NULL,
               updated_at = now()
         WHERE id = v_user.id;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'surface', p_surface,
        'revoked_at', v_now
    );
END $$;
REVOKE ALL ON FUNCTION public.revoke_handle_public_consent(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_handle_public_consent(TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.revoke_handle_public_consent(TEXT, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- 15. Bounded CSPRNG handle claim for an existing active user (fresh CSPRNG draw on every retry,
--     READ COMMITTED fresh-snapshot check under per-candidate advisory lock, narrowed retry).
CREATE OR REPLACE FUNCTION private.claim_generated_handle(p_user_id UUID, p_raw_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_assign_enabled BOOLEAN;
    v_iso TEXT;
    v_user public.users%ROWTYPE;
    v_stem TEXT;
    v_attempt INTEGER;
    v_candidate TEXT;
    v_constraint TEXT;
    v_updated INTEGER;
BEGIN
    SELECT assignment_enabled INTO v_assign_enabled
      FROM private.handle_runtime_state
     WHERE id = true;
    IF NOT COALESCE(v_assign_enabled, false) THEN
        RAISE EXCEPTION 'HANDLE_ASSIGNMENT_DISABLED' USING ERRCODE = '42501';
    END IF;

    SELECT current_setting('transaction_isolation') INTO v_iso;
    IF v_iso <> 'read committed' THEN
        RAISE EXCEPTION 'HANDLE_CLAIM_REQUIRES_READ_COMMITTED';
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'HANDLE_TARGET_UNAVAILABLE';
    END IF;

    -- Idempotent if already assigned.
    IF v_user.handle IS NOT NULL THEN
        RETURN v_user.handle;
    END IF;

    v_stem := private.normalize_handle_stem(p_raw_name);

    FOR v_attempt IN 1..10 LOOP
        IF v_attempt <= 8 THEN
            v_candidate := v_stem || '_' || private.generate_handle_suffix(6);
        ELSE
            v_candidate := 'member_' || private.generate_handle_suffix(6);
        END IF;

        -- Serialize claim, adoption, and retirement on the candidate spelling.
        PERFORM pg_advisory_xact_lock(hashtextextended('handle_lifecycle:' || v_candidate, 0));

        IF private.is_protected_handle(v_candidate) OR private.is_handle_retired(v_candidate) THEN
            CONTINUE;
        END IF;

        BEGIN
            INSERT INTO private.handle_registry (handle, kind, owner_user_id)
            VALUES (v_candidate, 'canonical', p_user_id);

            UPDATE public.users
               SET handle = v_candidate,
                   handle_set_at = now(),
                   updated_at = now()
             WHERE id = p_user_id AND deleted_at IS NULL AND handle IS NULL;
            GET DIAGNOSTICS v_updated = ROW_COUNT;
            IF v_updated <> 1 THEN
                RAISE EXCEPTION 'HANDLE_TARGET_CONFLICT';
            END IF;

            RETURN v_candidate;
        EXCEPTION WHEN unique_violation THEN
            GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
            IF v_constraint IN ('handle_registry_pkey', 'users_handle_unique_idx') THEN
                CONTINUE;
            END IF;
            RAISE;
        END;
    END LOOP;

    RAISE EXCEPTION 'handle_generation_exhausted';
END $$;
REVOKE ALL ON FUNCTION private.claim_generated_handle(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.claim_generated_handle(UUID, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- 16. Non-circular new-account provisioning with profile name (preserving 0422 lock order &
--     concurrent idempotence, 0347 erasure guard, and 0659 zero-grant behavior).
CREATE OR REPLACE FUNCTION private.provision_user_with_name(
    p_auth_id TEXT,
    p_email TEXT,
    p_profile_name TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_assign_enabled BOOLEAN;
    v_iso TEXT;
    v_user_id UUID;
    v_email TEXT;
    v_deleted_at TIMESTAMPTZ;
    v_stem TEXT;
    v_attempt INTEGER;
    v_candidate TEXT;
    v_constraint TEXT;
BEGIN
    SELECT assignment_enabled INTO v_assign_enabled
      FROM private.handle_runtime_state
     WHERE id = true;
    IF NOT COALESCE(v_assign_enabled, false) THEN
        RAISE EXCEPTION 'HANDLE_ASSIGNMENT_DISABLED' USING ERRCODE = '42501';
    END IF;

    -- 0422 lock-order preservation: take NO user-row lock for an existing user with unchanged email.
    SELECT u.id, u.email, u.deleted_at
      INTO v_user_id, v_email, v_deleted_at
      FROM public.users u
     WHERE u.auth_id = p_auth_id;

    IF FOUND THEN
        IF v_deleted_at IS NULL AND v_email IS DISTINCT FROM p_email THEN
            UPDATE public.users
               SET email = p_email, updated_at = now()
             WHERE id = v_user_id AND deleted_at IS NULL;
        END IF;
        INSERT INTO public.credit_balances (user_id, balance)
        VALUES (v_user_id, 0)
        ON CONFLICT (user_id) DO NOTHING;
        RETURN v_user_id;
    END IF;

    SELECT current_setting('transaction_isolation') INTO v_iso;
    IF v_iso <> 'read committed' THEN
        RAISE EXCEPTION 'HANDLE_CLAIM_REQUIRES_READ_COMMITTED';
    END IF;

    v_user_id := gen_random_uuid();
    v_stem := private.normalize_handle_stem(p_profile_name);

    FOR v_attempt IN 1..10 LOOP
        IF v_attempt <= 8 THEN
            v_candidate := v_stem || '_' || private.generate_handle_suffix(6);
        ELSE
            v_candidate := 'member_' || private.generate_handle_suffix(6);
        END IF;

        PERFORM pg_advisory_xact_lock(hashtextextended('handle_lifecycle:' || v_candidate, 0));

        IF private.is_protected_handle(v_candidate) OR private.is_handle_retired(v_candidate) THEN
            CONTINUE;
        END IF;

        BEGIN
            -- Step A: claim spelling in registry (PK IMMEDIATE, owner FK DEFERRED).
            INSERT INTO private.handle_registry (handle, kind, owner_user_id)
            VALUES (v_candidate, 'canonical', v_user_id);

            -- Step B: insert user row (BEFORE INSERT trigger immediately sees Step A).
            INSERT INTO public.users (id, auth_id, email, handle, handle_set_at)
            VALUES (v_user_id, p_auth_id, p_email, v_candidate, now());

            INSERT INTO public.credit_balances (user_id, balance)
            VALUES (v_user_id, 0)
            ON CONFLICT (user_id) DO NOTHING;

            RETURN v_user_id;
        EXCEPTION WHEN unique_violation THEN
            GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
            IF v_constraint IN ('handle_registry_pkey', 'users_handle_unique_idx') THEN
                CONTINUE;
            ELSIF v_constraint = 'users_auth_id_key' THEN
                -- Simultaneous same-auth_id signup: subtransaction rolled back loser's registry row cleanly.
                SELECT u.id, u.email, u.deleted_at
                  INTO v_user_id, v_email, v_deleted_at
                  FROM public.users u
                 WHERE u.auth_id = p_auth_id;
                IF FOUND THEN
                    IF v_deleted_at IS NULL AND v_email IS DISTINCT FROM p_email THEN
                        UPDATE public.users
                           SET email = p_email, updated_at = now()
                         WHERE id = v_user_id AND deleted_at IS NULL;
                    END IF;
                    INSERT INTO public.credit_balances (user_id, balance)
                    VALUES (v_user_id, 0)
                    ON CONFLICT (user_id) DO NOTHING;
                    RETURN v_user_id;
                END IF;
            END IF;
            RAISE;
        END;
    END LOOP;

    RAISE EXCEPTION 'handle_generation_exhausted';
END $$;
REVOKE ALL ON FUNCTION private.provision_user_with_name(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.provision_user_with_name(TEXT, TEXT, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- Thin 2-argument wrapper preserving existing provision_user(TEXT, TEXT) signature & grants.
CREATE OR REPLACE FUNCTION public.provision_user(p_auth_id TEXT, p_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    RETURN private.provision_user_with_name(p_auth_id, p_email, NULL);
END $$;
REVOKE ALL ON FUNCTION public.provision_user(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_user(TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.provision_user(TEXT, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

-- Forward safe metadata names from BOTH auth triggers while preserving 0659 anonymous/null-email guards.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_tables
        WHERE schemaname = 'auth' AND tablename = 'users'
    ) THEN
        RAISE NOTICE 'auth.users not present; skipping auth trigger functions';
        RETURN;
    END IF;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_created()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        DECLARE
            v_name TEXT;
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            v_name := private.extract_safe_profile_name(NEW.raw_user_meta_data);
            PERFORM private.provision_user_with_name(NEW.id::text, NEW.email, v_name);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_confirmed()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        DECLARE
            v_name TEXT;
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            v_name := private.extract_safe_profile_name(NEW.raw_user_meta_data);
            PERFORM private.provision_user_with_name(NEW.id::text, NEW.email, v_name);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_created() FROM PUBLIC, anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_confirmed() FROM PUBLIC, anon, authenticated';
    EXECUTE $c$COMMENT ON FUNCTION public.handle_auth_user_created() IS 'veyrnox:migration:0711_user_public_handles'$c$;
    EXECUTE $c$COMMENT ON FUNCTION public.handle_auth_user_confirmed() IS 'veyrnox:migration:0711_user_public_handles'$c$;
END $$;

-- 17. Pre-cleanup keyed-HMAC handle retirement & single-use erasure authorization (called inside
--     0649's rollback block BEFORE line 143 and on hard DELETE of public.users).
CREATE OR REPLACE FUNCTION private.retire_user_handles_for_erasure(
    p_user_id UUID,
    p_erased_placeholder TEXT DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_iso TEXT;
    v_user_deleted_at TIMESTAMPTZ;
    v_old_users_handle TEXT;
    v_old_creator_handle TEXT;
    v_key_version SMALLINT;
    v_secret_key BYTEA;
    v_alias TEXT;
    v_is_quarantined BOOLEAN;
    v_other_survivor BOOLEAN;
    v_mac BYTEA;
BEGIN
    -- Enforce READ COMMITTED fresh snapshots for concurrent last-owner quarantine retirement.
    SELECT current_setting('transaction_isolation') INTO v_iso;
    IF v_iso <> 'read committed' THEN
        RAISE EXCEPTION 'HANDLE_RETIREMENT_REQUIRES_READ_COMMITTED';
    END IF;

    SELECT key_version, secret_key
      INTO v_key_version, v_secret_key
      FROM private.retired_handle_keys
     WHERE is_active = true;
    IF NOT FOUND OR v_secret_key IS NULL THEN
        RAISE EXCEPTION 'HANDLE_HMAC_KEY_UNAVAILABLE';
    END IF;

    SELECT u.handle, u.deleted_at INTO v_old_users_handle, v_user_deleted_at
      FROM public.users u
     WHERE u.id = p_user_id
     FOR UPDATE;

    SELECT m.handle INTO v_old_creator_handle
      FROM public.music_creator_profiles m
     WHERE m.user_id = p_user_id
     FOR UPDATE;

    IF p_erased_placeholder IS NOT NULL THEN
        IF p_erased_placeholder !~ '^erased_[a-z0-9]{12,24}$' THEN
            RAISE EXCEPTION 'HANDLE_INVALID_ERASURE_PLACEHOLDER';
        END IF;
        INSERT INTO private.handle_erasure_authorizations (
            user_id, txid, old_users_handle, old_creator_handle,
            authorized_placeholder, allow_users_handle_clear,
            creator_consumed, users_consumed
        ) VALUES (
            p_user_id, pg_current_xact_id(), v_old_users_handle, v_old_creator_handle,
            p_erased_placeholder, (v_old_users_handle IS NOT NULL),
            false, false
        )
        ON CONFLICT (user_id) DO UPDATE
           SET txid = EXCLUDED.txid,
               old_users_handle = EXCLUDED.old_users_handle,
               old_creator_handle = EXCLUDED.old_creator_handle,
               authorized_placeholder = EXCLUDED.authorized_placeholder,
               allow_users_handle_clear = EXCLUDED.allow_users_handle_clear,
               creator_consumed = false,
               users_consumed = false,
               created_at = now();
    END IF;

    -- Capture every alias across users, registry, legacy bindings, and all 3 surfaces in deterministic order.
    FOR v_alias IN
        SELECT DISTINCT lower(btrim(h)) AS alias
          FROM (
              SELECT u.handle AS h FROM public.users u WHERE u.id = p_user_id
              UNION ALL
              SELECT hr.handle AS h FROM private.handle_registry hr WHERE hr.owner_user_id = p_user_id
              UNION ALL
              SELECT lb.handle AS h FROM private.handle_legacy_bindings lb WHERE lb.user_id = p_user_id
              UNION ALL
              SELECT cp.username AS h FROM public.cinema_profiles cp WHERE cp.user_id = p_user_id
              UNION ALL
              SELECT mc.handle AS h
                FROM public.music_creator_profiles mc
               WHERE mc.user_id = p_user_id
                 AND NOT (v_user_deleted_at IS NOT NULL AND lower(btrim(mc.handle)) ~ '^erased_[a-z0-9]{12,24}$')
              UNION ALL
              SELECT mcol.handle AS h FROM public.music_collaboration_profiles mcol WHERE mcol.user_id = p_user_id
          ) raw_aliases
         WHERE h IS NOT NULL
           AND btrim(h) <> ''
         ORDER BY alias
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended('handle_lifecycle:' || v_alias, 0));

        DELETE FROM private.handle_legacy_bindings
         WHERE user_id = p_user_id AND handle = v_alias;

        SELECT (hr.kind = 'quarantined') INTO v_is_quarantined
          FROM private.handle_registry hr
         WHERE hr.handle = v_alias
         FOR UPDATE;

        v_other_survivor := COALESCE(v_is_quarantined, false) AND EXISTS (
            SELECT 1 FROM private.handle_legacy_bindings lb
             WHERE lb.handle = v_alias AND lb.user_id <> p_user_id
        );

        IF NOT v_other_survivor THEN
            v_mac := private.handle_hmac_sha256(v_alias, v_secret_key);
            INSERT INTO private.retired_handles (key_version, handle_mac)
            VALUES (v_key_version, v_mac)
            ON CONFLICT (key_version, handle_mac) DO NOTHING;

            DELETE FROM private.handle_registry WHERE handle = v_alias;
        END IF;
    END LOOP;

    DELETE FROM private.handle_surface_consents WHERE user_id = p_user_id;
    DELETE FROM private.handle_backfill_conflicts WHERE user_id = p_user_id;
END $$;
REVOKE ALL ON FUNCTION private.retire_user_handles_for_erasure(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.retire_user_handles_for_erasure(UUID, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

CREATE OR REPLACE FUNCTION private.users_hard_delete_retire_handles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM private.retire_user_handles_for_erasure(OLD.id, NULL);
    RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.users_hard_delete_retire_handles() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.users_hard_delete_retire_handles() IS 'veyrnox:migration:0711_user_public_handles';

DROP TRIGGER IF EXISTS users_before_delete_retire_handles ON public.users;
CREATE TRIGGER users_before_delete_retire_handles
    BEFORE DELETE ON public.users
    FOR EACH ROW EXECUTE FUNCTION private.users_hard_delete_retire_handles();
COMMENT ON TRIGGER users_before_delete_retire_handles ON public.users IS 'veyrnox:migration:0711_user_public_handles';

-- 18. Update 0649 private.music_erase_account and public.erase_account to reuse ONE placeholder
--     and retire handles atomically inside 0649's rollback block BEFORE line 143.
CREATE OR REPLACE FUNCTION private.music_erase_account(p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  v_placeholder TEXT;
BEGIN
  -- Public first: nothing of theirs keeps resolving.
  UPDATE public.music_publications SET status='unpublished',unpublished_at=now(),updated_at=now()
   WHERE user_id=p_user_id AND status='published';
  DELETE FROM public.music_share_links WHERE user_id=p_user_id;
  DELETE FROM public.music_creator_follows WHERE creator_user_id=p_user_id;

  IF EXISTS (SELECT 1 FROM public.music_creator_profiles WHERE user_id=p_user_id) THEN
    SELECT a.authorized_placeholder INTO v_placeholder
      FROM private.handle_erasure_authorizations a
     WHERE a.user_id = p_user_id
       AND a.txid = pg_current_xact_id()
       AND a.creator_consumed = false;
    IF v_placeholder IS NULL THEN
      RAISE EXCEPTION 'HANDLE_ERASURE_UNAUTHORIZED' USING ERRCODE = '42501';
    END IF;
    UPDATE public.music_creator_profiles
       SET handle = v_placeholder, display_name = 'Deleted creator'
     WHERE user_id = p_user_id;
  END IF;

  -- Files. The asset rows themselves are queued and removed by erase_account.
  -- A mixdown's upload address may still be valid. Queued here first, so the immediate queue that
  -- erase_account does for the asset rows leaves this later time in place.
  INSERT INTO public.asset_reap_queue (r2_key,not_before)
  SELECT m.r2_key,GREATEST(now(),m.upload_expires_at+interval '5 minutes')
    FROM public.music_mixdown_reservations m WHERE m.user_id=p_user_id
  ON CONFLICT (r2_key) DO UPDATE SET not_before=GREATEST(public.asset_reap_queue.not_before,EXCLUDED.not_before);
  DELETE FROM public.music_target_stem_assets WHERE user_id=p_user_id;
  UPDATE public.music_song_versions SET audio_asset_id=NULL WHERE user_id=p_user_id AND audio_asset_id IS NOT NULL;
  -- Not before an upload address that is still valid has expired, as the mixdown reaper does.
  INSERT INTO public.asset_reap_queue (r2_key,not_before)
  SELECT s.r2_key,GREATEST(now(),COALESCE(s.put_expires_at+interval '5 minutes',now()))
    FROM public.music_source_assets s WHERE s.user_id=p_user_id
  ON CONFLICT (r2_key) DO UPDATE SET not_before=GREATEST(public.asset_reap_queue.not_before,EXCLUDED.not_before);
  UPDATE public.music_source_assets SET status='deleted',filename='erased' WHERE user_id=p_user_id;

  -- Private rows.
  DELETE FROM public.music_playlist_items WHERE playlist_id IN (SELECT id FROM public.music_playlists WHERE user_id=p_user_id);
  DELETE FROM public.music_playlist_mutations WHERE user_id=p_user_id;
  DELETE FROM public.music_playlists WHERE user_id=p_user_id;
  DELETE FROM public.music_album_items WHERE user_id=p_user_id;
  -- An album the person already deleted is an empty row kept by 0600; it stays one.
  DELETE FROM public.music_albums a WHERE a.user_id=p_user_id AND a.status<>'deleted'
     AND NOT EXISTS(SELECT 1 FROM public.music_album_reports r WHERE r.album_id=a.id);
  -- A reported album stays as an empty row too, for the report to point at.
  UPDATE public.music_albums SET title='Deleted album',description='',slug=NULL,artwork_asset_id=NULL,status='deleted',
     unpublished_at=COALESCE(unpublished_at,now()),deleted_at=COALESCE(deleted_at,now())
   WHERE user_id=p_user_id;
  DELETE FROM public.music_lyric_drafts WHERE user_id=p_user_id;
  DELETE FROM public.music_song_feedback WHERE user_id=p_user_id;
  DELETE FROM public.music_reuse_draft_receipts WHERE user_id=p_user_id;
  DELETE FROM public.music_replace_take_commits WHERE user_id=p_user_id;

  -- Sharing. Collaborators lose access to this person's workspaces; there is no ownership transfer.
  DELETE FROM public.music_workspace_moves WHERE user_id=p_user_id;
  DELETE FROM public.music_workspace_invitations i WHERE i.inviter_id=p_user_id OR i.invitee_id=p_user_id
     OR i.workspace_id IN (SELECT id FROM public.music_workspaces WHERE user_id=p_user_id);
  DELETE FROM public.music_workspace_members m WHERE m.user_id=p_user_id
     OR m.workspace_id IN (SELECT id FROM public.music_workspaces WHERE user_id=p_user_id);
  DELETE FROM public.music_collaboration_profiles WHERE user_id=p_user_id;

  -- Words on rows that money, download or lineage records point at.
  UPDATE public.music_songs SET title='Deleted song',status='trashed',visibility='private' WHERE user_id=p_user_id;
  UPDATE public.music_prompt_specs SET prompt='erased',
     title=CASE WHEN title IS NULL THEN NULL ELSE 'erased' END,
     lyrics=CASE WHEN lyrics IS NULL THEN NULL ELSE 'erased' END,
     styles=CASE WHEN styles IS NULL THEN NULL ELSE 'erased' END,
     exclude_styles=CASE WHEN exclude_styles IS NULL THEN NULL ELSE 'erased' END
   WHERE user_id=p_user_id;
  UPDATE public.music_track_add_quotes SET prompt='erased',lyrics=CASE WHEN lyrics IS NULL THEN NULL ELSE 'erased' END
   WHERE user_id=p_user_id;
  UPDATE public.music_version_operation_receipts SET parameters='{}'::jsonb WHERE user_id=p_user_id;

  -- Workspaces last: a song row still points at its workspace.
  DELETE FROM public.music_workspaces w WHERE w.user_id=p_user_id
     AND NOT EXISTS(SELECT 1 FROM public.music_songs s WHERE s.workspace_id=w.id);
  UPDATE public.music_workspaces SET name='Deleted workspace',status='archived',idempotency_key=NULL,updated_at=now()
   WHERE user_id=p_user_id;
END $$;
REVOKE ALL ON FUNCTION private.music_erase_account(UUID) FROM PUBLIC,anon,authenticated,service_role;
COMMENT ON FUNCTION private.music_erase_account(UUID) IS 'veyrnox:migration:0711_user_public_handles';

CREATE OR REPLACE FUNCTION public.erase_account(p_auth_id TEXT, p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_del      public.account_deletions%ROWTYPE;
    v_user     public.users%ROWTYPE;
    v_bal      public.credit_balances%ROWTYPE;
    v_blockers TEXT[];
    v_auth     UUID;
    v_digest   BYTEA;
    v_erased_placeholder TEXT;
BEGIN
    IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'confirmation_invalid');
    END IF;

    SELECT * INTO v_del FROM public.account_deletions
     WHERE token_hash = sha256(convert_to(p_token, 'UTF8')) FOR UPDATE;
    IF NOT FOUND OR v_del.auth_id <> p_auth_id THEN
        RETURN jsonb_build_object('ok', false, 'error', 'confirmation_invalid');
    END IF;

    -- The same token again: the first answer, whatever stage it reached.
    IF v_del.state <> 'prepared' THEN
        RETURN jsonb_build_object('ok', true, 'replayed', true, 'state', v_del.state);
    END IF;
    IF v_del.token_expires_at < now() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'confirmation_expired');
    END IF;

    SELECT * INTO v_user FROM public.users WHERE id = v_del.user_id FOR UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL OR v_user.auth_id <> p_auth_id THEN
        RETURN jsonb_build_object('ok', false, 'error', 'confirmation_invalid');
    END IF;
    -- Same lock ledger_debit takes: no generation slips in while we erase.
    SELECT * INTO v_bal FROM public.credit_balances WHERE user_id = v_user.id FOR UPDATE;

    v_blockers := private.account_deletion_blockers(v_user.id, p_auth_id);
    IF cardinality(v_blockers) > 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'deletion_blocked', 'blockers', to_jsonb(v_blockers));
    END IF;

    v_auth := p_auth_id::uuid;
    v_digest := sha256(convert_to(lower(btrim(v_user.email)), 'UTF8'));

    BEGIN
        -- Capture & retire all user handles + register ONE single-use placeholder authorization
        -- atomically inside the rollback block BEFORE music_erase_account rewrites any surface.
        v_erased_placeholder := 'erased_' || left(replace(gen_random_uuid()::text, '-', ''), 23);
        PERFORM private.retire_user_handles_for_erasure(v_user.id, v_erased_placeholder);

        -- Music lets go of the audio first: versions and stem pairs refuse the asset delete below.
        PERFORM private.music_erase_account(v_user.id);

        -- Stored files: queue the objects for the reaper, then drop the rows.
        INSERT INTO public.asset_reap_queue (r2_key)
        SELECT a.r2_key FROM public.assets a JOIN public.jobs j ON j.id = a.job_id
         WHERE j.user_id = v_user.id AND a.held_at IS NULL
        ON CONFLICT (r2_key) DO NOTHING;
        DELETE FROM public.assets a USING public.jobs j
         WHERE j.id = a.job_id AND j.user_id = v_user.id AND a.held_at IS NULL;

        INSERT INTO public.asset_reap_queue (r2_key)
        SELECT m.r2_key FROM public.film_library_masters m WHERE m.user_id = v_user.id
        ON CONFLICT (r2_key) DO NOTHING;
        DELETE FROM public.film_library_masters WHERE user_id = v_user.id;

        INSERT INTO public.asset_reap_queue (r2_key)
        SELECT r.r2_key FROM public.editor_library_renders r WHERE r.owner_id = v_auth
        ON CONFLICT (r2_key) DO NOTHING;
        DELETE FROM public.editor_library_renders WHERE owner_id = v_auth;

        INSERT INTO public.asset_reap_queue (r2_key)
        SELECT r.r2_key FROM public.upload_reservations r WHERE r.user_id = v_user.id
        ON CONFLICT (r2_key) DO NOTHING;
        DELETE FROM public.upload_reservations WHERE user_id = v_user.id;

        -- Publish. Tokens first: we stop holding the credential. Drafts and
        -- scheduled posts go; published history stays under an anonymised brand.
        UPDATE public.social_accounts sa
           SET status = 'revoked', disconnected_at = now(), access_token_enc = NULL, refresh_token_enc = NULL
          FROM public.social_brands b
         WHERE sa.brand_id = b.id AND b.owner_user_id = v_user.id AND sa.status <> 'revoked';
        UPDATE public.social_api_keys k SET revoked_at = now()
          FROM public.social_brands b
         WHERE k.brand_id = b.id AND b.owner_user_id = v_user.id AND k.revoked_at IS NULL;
        DELETE FROM public.social_webhook_endpoints w USING public.social_brands b
         WHERE w.brand_id = b.id AND b.owner_user_id = v_user.id;
        DELETE FROM public.social_posts p USING public.social_brands b
         WHERE p.brand_id = b.id AND b.owner_user_id = v_user.id AND p.status IN ('draft', 'scheduled', 'failed', 'canceled');
        INSERT INTO public.asset_reap_queue (r2_key)
        SELECT su.r2_key FROM public.social_uploads su
         WHERE su.user_id = v_user.id
           AND NOT EXISTS (SELECT 1 FROM public.social_post_media pm WHERE pm.source_upload_id = su.id)
        ON CONFLICT (r2_key) DO NOTHING;
        DELETE FROM public.social_uploads su
         WHERE su.user_id = v_user.id
           AND NOT EXISTS (SELECT 1 FROM public.social_post_media pm WHERE pm.source_upload_id = su.id);
        UPDATE public.social_brands SET label = 'Deleted brand' WHERE owner_user_id = v_user.id;

        -- Prompts and settings kept on the job row.
        UPDATE public.jobs SET inputs = '{}'::jsonb WHERE user_id = v_user.id AND inputs <> '{}'::jsonb;
        -- The dispatcher's copy of the same prompt. crun_dispatch has its own trigger (0592).
        UPDATE public.fal_dispatch d SET payload = '{}'::jsonb FROM public.jobs j
         WHERE j.id = d.job_id AND j.user_id = v_user.id AND d.payload <> '{}'::jsonb;

        -- Personal content and profile.
        DELETE FROM public.chat_threads WHERE user_id = v_user.id;
        DELETE FROM public.chat_folders WHERE user_id = v_user.id;
        DELETE FROM public.chat_personas WHERE user_id = v_user.id;
        DELETE FROM public.chat_closed_sends WHERE user_id = v_user.id;
        DELETE FROM public.cinema_profiles WHERE user_id = v_user.id;
        DELETE FROM public.cinema_memberships WHERE user_id = v_user.id;
        DELETE FROM public.cinema_creator_applications WHERE user_id = v_user.id;
        DELETE FROM public.cinema_creator_follows WHERE user_id = v_user.id;
        DELETE FROM public.cinema_series_follows WHERE user_id = v_user.id;
        DELETE FROM public.cinema_saved_titles WHERE user_id = v_user.id;
        DELETE FROM public.cinema_retention_requests WHERE user_id = v_user.id;
        DELETE FROM public.referral_codes WHERE user_id = v_user.id;

        -- The tombstone: nothing that names the person, nothing a token can match.
        UPDATE public.users
           SET email = 'deleted-' || id::text || '@erased.invalid',
               auth_id = 'erased:' || id::text,
               handle = NULL,
               handle_set_at = NULL,
               handle_public_consent_at = NULL,
               deleted_at = now(),
               updated_at = now()
         WHERE id = v_user.id;

        IF EXISTS (
            SELECT 1 FROM private.handle_erasure_authorizations a
             WHERE a.user_id = v_user.id
               AND (
                   (a.allow_users_handle_clear AND NOT a.users_consumed)
                   OR (a.old_creator_handle IS NOT NULL AND NOT a.creator_consumed)
               )
        ) THEN
            RAISE EXCEPTION 'HANDLE_ERASURE_INCOMPLETE' USING ERRCODE = '42501';
        END IF;

        DELETE FROM private.handle_erasure_authorizations WHERE user_id = v_user.id;
    EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        -- Something references the data in a way this migration did not list.
        -- The block's work is rolled back; nothing is half erased.
        RAISE WARNING 'erase_account blocked by a reference: %', SQLERRM;
        RETURN jsonb_build_object('ok', false, 'error', 'deletion_blocked', 'blockers', '[]'::jsonb);
    END;

    UPDATE public.account_deletions
       SET state = 'erased', erased_at = now(), email_sha256 = v_digest,
           forfeited_balance = COALESCE(v_bal.balance, 0), forfeited_free = COALESCE(v_bal.free_balance, 0)
     WHERE id = v_del.id;

    RETURN jsonb_build_object('ok', true, 'replayed', false, 'state', 'erased',
        'forfeited_credits', COALESCE(v_bal.balance, 0));
END $$;
REVOKE ALL ON FUNCTION public.erase_account(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_account(TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.erase_account(TEXT, TEXT) IS 'veyrnox:migration:0711_user_public_handles';

COMMIT;
