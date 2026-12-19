-- Rollback for packages/db/schema/supabase/0713_account_handle_telemetry_paths.sql
-- Non-destructive & provenance-guarded: verifies that public.telemetry_path_allowed(text)
-- is the exact 0713 wrapper before dropping it and renaming public.telemetry_path_allowed_pre_0713(text)
-- back to public.telemetry_path_allowed(text). Refuses if a later migration wrapped 0713.
-- Idempotent when 0713 is not installed. Retains all telemetry rows; zero data loss.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    v_0713_sha256 CONSTANT TEXT := '8c5c77eac750584e37de326150ef70cf0885ff54fb66be2d0b3fd831ea5c801a';
    v_cur OID := to_regprocedure('public.telemetry_path_allowed(text)');
    v_pre OID := to_regprocedure('public.telemetry_path_allowed_pre_0713(text)');
    v_expected_owner OID := (SELECT oid FROM pg_roles WHERE rolname = current_user);
    v_rec RECORD;
BEGIN
    -- Already rolled back / never applied: idempotent no-op if current function does not reference pre_0713.
    IF v_pre IS NULL THEN
        IF v_cur IS NOT NULL THEN
            SELECT encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256,
                   p.prosrc
              INTO v_rec
              FROM pg_proc p
             WHERE p.oid = v_cur;
            IF v_rec.prosrc_sha256 = v_0713_sha256 OR position('telemetry_path_allowed_pre_0713' IN v_rec.prosrc) > 0 THEN
                RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.telemetry_path_allowed(text) references pre_0713 but public.telemetry_path_allowed_pre_0713(text) is missing';
            END IF;
        END IF;
        RETURN;
    END IF;

    IF v_cur IS NULL THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.telemetry_path_allowed(text) is missing while pre_0713 exists';
    END IF;

    SELECT l.lanname, p.prokind, p.prorettype, p.proretset, p.provolatile, p.prosecdef,
           p.proconfig, p.proowner, p.proacl,
           encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256
      INTO v_rec
      FROM pg_proc p
      JOIN pg_language l ON l.oid = p.prolang
     WHERE p.oid = v_cur;

    IF v_rec.prosrc_sha256 IS DISTINCT FROM v_0713_sha256 THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.telemetry_path_allowed(text) body drifted or was wrapped by a later migration';
    END IF;

    IF v_rec.lanname IS DISTINCT FROM 'sql'
        OR v_rec.prokind IS DISTINCT FROM 'f'
        OR v_rec.prorettype IS DISTINCT FROM 'boolean'::regtype
        OR v_rec.proretset IS DISTINCT FROM false
        OR v_rec.provolatile IS DISTINCT FROM 'i'
        OR v_rec.prosecdef IS DISTINCT FROM false
        OR v_rec.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.telemetry_path_allowed(text) execution attributes drifted';
    END IF;

    IF v_rec.proowner IS DISTINCT FROM v_expected_owner THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.telemetry_path_allowed(text) owner drifted';
    END IF;

    IF v_rec.proacl IS NULL
        OR EXISTS (
            SELECT 1
              FROM aclexplode(v_rec.proacl)
             WHERE grantee <> v_rec.proowner
                OR privilege_type <> 'EXECUTE'
                OR is_grantable
        ) THEN
        RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.telemetry_path_allowed(text) grants drifted';
    END IF;

    DROP FUNCTION public.telemetry_path_allowed(text);
    ALTER FUNCTION public.telemetry_path_allowed_pre_0713(text)
        RENAME TO telemetry_path_allowed;
    REVOKE ALL ON FUNCTION public.telemetry_path_allowed(text)
        FROM PUBLIC, anon, authenticated, service_role;
END $$;

COMMIT;
