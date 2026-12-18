-- Rollback for packages/db/schema/supabase/0711_user_public_handles.sql (Stage 1: Prepared / Inert)
-- Non-destructive and provenance-guarded:
-- 1. Verifies exact expected function bodies (SHA-256 of pg_proc.prosrc), execution attributes
--    (language, return type, SECURITY DEFINER, volatility, strictness, search_path), enabled trigger
--    binding/event/clauses on public.users, 0711 ownership markers, and phase = 'prepared' singleton
--    BEFORE any mutation.
-- 2. Verifies unused additive columns and private handle tables contain no active/populated data.
-- 3. Transitions private.handle_runtime_state.phase from 'prepared' to 'downgraded' (both flags
--    remain false), leaving the unused additive schema inert and non-NULL handle writes denied.
--    Never rewrites applied migrations or drops additive columns/tables.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    v_self CONSTANT TEXT := 'veyrnox:migration:0711_user_public_handles';
    v_expected_config CONSTANT TEXT[] := ARRAY['search_path=""'];
    v_exp RECORD;
    v_oid OID;
    v_lang TEXT;
    v_rettype TEXT;
    v_secdef BOOLEAN;
    v_volatile CHAR(1);
    v_strict BOOLEAN;
    v_config TEXT[];
    v_body_sha TEXT;
    v_trig_oid OID;
    v_tgfoid OID;
    v_tgtype SMALLINT;
    v_tgenabled CHAR(1);
    v_tgqual PG_NODE_TREE;
    v_tgattr TEXT;
    v_phase TEXT;
    v_assign BOOLEAN;
    v_pub BOOLEAN;
BEGIN
    -- Verify runtime state table exists, carries 0711 marker, and is in 'prepared' phase.
    IF to_regclass('private.handle_runtime_state') IS NULL
       OR obj_description('private.handle_runtime_state'::regclass, 'pg_class') IS DISTINCT FROM v_self THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: private.handle_runtime_state missing or unexpected marker';
    END IF;

    SELECT phase, assignment_enabled, publication_enabled
      INTO v_phase, v_assign, v_pub
      FROM private.handle_runtime_state
     WHERE id = true
     FOR UPDATE;
    IF NOT FOUND OR v_phase IS DISTINCT FROM 'prepared' OR v_assign OR v_pub THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: expected prepared phase with both flags false (phase=%, assign=%, pub=%)',
            coalesce(v_phase, '<none>'), v_assign, v_pub;
    END IF;

    -- Guard ALL 8 0711-owned functions against body, execution-attribute, or marker drift.
    FOR v_exp IN
        SELECT * FROM (VALUES
            ('private.handle_csprng_bytes(integer)',        'plpgsql', 'bytea',   true, 'v', false, '1e560a6a19146bf0b06ea1c613a7bef8e15012331ff663f344f591152cfdd926'),
            ('private.handle_hmac_sha256(text,bytea)',      'plpgsql', 'bytea',   true, 'v', false, '7dfb660a2b2ba9afed8536c75dc023a28678c061caf79890b5bf3f06a8a1089e'),
            ('private.generate_handle_suffix(integer)',     'plpgsql', 'text',    true, 'v', false, '696b5e99e69daa8e25e5bb1e4c6f1a620a693efeba272810c96038c0f788fcbc'),
            ('private.is_protected_handle(text)',           'plpgsql', 'boolean', true, 's', false, '15caf825c17b915e678bf5c590f83e86db65abef4ce1925e8cf460fed42f63d5'),
            ('private.normalize_handle_stem(text)',         'plpgsql', 'text',    true, 's', false, '07f956abeea99e6c5826e3a6793dce1c1e08d486385ab159d9c44f34e436f06d'),
            ('private.extract_safe_profile_name(jsonb)',    'plpgsql', 'text',    true, 'i', false, 'fab7d6a0679217604d95a3d3856a94e906f724b16105f1265e950e2c1fa77f79'),
            ('private.is_handle_retired(text)',             'plpgsql', 'boolean', true, 's', false, '836cb58de4f05667b6ad29612cbf39ad1d5b6bdfd49d269f4501cc3ee3563448'),
            ('private.guard_prepared_user_handle_fields()', 'plpgsql', 'trigger', true, 'v', false, '8d965e0da33933fddeb5e18eed8699ee3033124d6215757ec0f641c64e674a8d')
        ) AS f(sig, lang, rettype, secdef, volatile, is_strict, body_sha256)
    LOOP
        v_oid := to_regprocedure(v_exp.sig);
        IF v_oid IS NULL OR obj_description(v_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % missing or unexpected marker %',
                v_exp.sig, coalesce(obj_description(v_oid, 'pg_proc'), '<none>');
        END IF;

        SELECT l.lanname, p.prorettype::regtype::text, p.prosecdef, p.provolatile, p.proisstrict,
               p.proconfig, encode(pg_catalog.sha256(convert_to(p.prosrc, 'UTF8')), 'hex')
          INTO v_lang, v_rettype, v_secdef, v_volatile, v_strict, v_config, v_body_sha
          FROM pg_catalog.pg_proc p
          JOIN pg_catalog.pg_language l ON l.oid = p.prolang
         WHERE p.oid = v_oid;

        IF v_lang IS DISTINCT FROM v_exp.lang
           OR v_rettype IS DISTINCT FROM v_exp.rettype
           OR v_secdef IS DISTINCT FROM v_exp.secdef
           OR v_volatile IS DISTINCT FROM v_exp.volatile
           OR v_strict IS DISTINCT FROM v_exp.is_strict
           OR v_config IS DISTINCT FROM v_expected_config
           OR v_body_sha IS DISTINCT FROM v_exp.body_sha256 THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: function % definition or attributes drifted (sha=%, secdef=%, config=%)',
                v_exp.sig, v_body_sha, v_secdef, coalesce(v_config::text, '<null>');
        END IF;
    END LOOP;

    -- Guard the prepared-stage trigger against binding, event, WHEN/column, enabled-state, or marker drift.
    SELECT tg.oid, tg.tgfoid, tg.tgtype, tg.tgenabled, tg.tgqual, tg.tgattr::text
      INTO v_trig_oid, v_tgfoid, v_tgtype, v_tgenabled, v_tgqual, v_tgattr
      FROM pg_catalog.pg_trigger tg
     WHERE tg.tgrelid = 'public.users'::regclass
       AND tg.tgname = 'users_guard_prepared_handle_fields'
       AND NOT tg.tgisinternal;
    IF v_trig_oid IS NULL
       OR obj_description(v_trig_oid, 'pg_trigger') IS DISTINCT FROM v_self
       OR v_tgfoid IS DISTINCT FROM to_regprocedure('private.guard_prepared_user_handle_fields()')
       OR v_tgtype IS DISTINCT FROM 23::smallint
       OR v_tgenabled IS DISTINCT FROM 'O'
       OR v_tgqual IS NOT NULL
       OR v_tgattr IS DISTINCT FROM '' THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: trigger users_guard_prepared_handle_fields drifted (fn=%, tgtype=%, enabled=%, qual_present=%, attr=%)',
            coalesce(v_tgfoid::regprocedure::text, '<none>'), v_tgtype, v_tgenabled,
            (v_tgqual IS NOT NULL), coalesce(v_tgattr, '<null>');
    END IF;

    -- Confirm unused additive columns and private handle tables are still empty before marking downgraded.
    IF EXISTS (
        SELECT 1 FROM public.users
         WHERE handle IS NOT NULL OR handle_set_at IS NOT NULL OR handle_public_consent_at IS NOT NULL
    ) OR EXISTS (SELECT 1 FROM private.handle_registry)
      OR EXISTS (SELECT 1 FROM private.handle_legacy_bindings)
      OR EXISTS (SELECT 1 FROM private.handle_backfill_conflicts)
      OR EXISTS (SELECT 1 FROM private.retired_handles)
      OR EXISTS (SELECT 1 FROM private.handle_erasure_authorizations)
      OR EXISTS (SELECT 1 FROM private.handle_surface_consents) THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: unexpected populated handle data in prepared state';
    END IF;
END $$;

-- Mark phase downgraded while keeping the unused additive schema inert and non-NULL handle writes denied.
UPDATE private.handle_runtime_state
   SET phase = 'downgraded',
       assignment_enabled = false,
       publication_enabled = false,
       updated_at = now()
 WHERE id = true
   AND phase = 'prepared';

COMMIT;
