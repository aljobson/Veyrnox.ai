-- Rollback for packages/db/schema/supabase/0702_your_wins_detail.sql
-- Prerequisite: disable YOUR_WINS_DETAIL_ENABLED and drain all detail callers first.
-- Non-destructive & provenance-guarded: verifies every existing target object carries
-- the exact 0702 ownership marker ('veyrnox:migration:0702_your_wins_detail') BEFORE
-- dropping anything; aborts cleanly on any pre-existing/foreign object so prior
-- functions or indexes can never be dropped. Uses RESTRICT (stops on any unexpected
-- dependency). Preserves public.read_your_wins and all prior roles, grants, tables, and rows.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
 v_marker CONSTANT TEXT := 'veyrnox:migration:0702_your_wins_detail';
 v_pub OID := to_regprocedure('public.read_your_wins_detail(text)');
 v_priv OID := to_regprocedure('private.read_your_wins_detail(text)');
 v_helper OID := to_regprocedure('private.wins_canonical_timeline(jsonb)');
 v_idx OID;
BEGIN
 SELECT c.oid INTO v_idx
 FROM pg_index i
 JOIN pg_class c ON c.oid = i.indexrelid
 JOIN pg_namespace n ON n.oid = c.relnamespace
 JOIN pg_class tbl ON tbl.oid = i.indrelid
 WHERE n.nspname = 'public'
   AND c.relname = 'project_document_versions_actor_created_wins_idx'
   AND tbl.relname = 'project_document_versions';

 -- Provenance verification before ANY mutation: abort entire transaction if any
 -- same-named object was not created by 0702_your_wins_detail.sql.
 IF v_pub IS NOT NULL AND obj_description(v_pub, 'pg_proc') IS DISTINCT FROM v_marker THEN
  RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.read_your_wins_detail(text) is not owned by 0702';
 END IF;
 IF v_priv IS NOT NULL AND obj_description(v_priv, 'pg_proc') IS DISTINCT FROM v_marker THEN
  RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: private.read_your_wins_detail(text) is not owned by 0702';
 END IF;
 IF v_helper IS NOT NULL AND obj_description(v_helper, 'pg_proc') IS DISTINCT FROM v_marker THEN
  RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: private.wins_canonical_timeline(jsonb) is not owned by 0702';
 END IF;
 IF v_idx IS NOT NULL AND obj_description(v_idx, 'pg_class') IS DISTINCT FROM v_marker THEN
  RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: public.project_document_versions_actor_created_wins_idx is not owned by 0702';
 END IF;

 IF v_pub IS NOT NULL THEN
  EXECUTE 'REVOKE ALL ON FUNCTION public.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated, service_role';
  EXECUTE 'DROP FUNCTION public.read_your_wins_detail(TEXT) RESTRICT';
 END IF;

 IF v_priv IS NOT NULL THEN
  EXECUTE 'REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated, service_role';
  EXECUTE 'DROP FUNCTION private.read_your_wins_detail(TEXT) RESTRICT';
 END IF;

 IF v_helper IS NOT NULL THEN
  EXECUTE 'REVOKE ALL ON FUNCTION private.wins_canonical_timeline(JSONB) FROM PUBLIC, anon, authenticated, service_role';
  EXECUTE 'DROP FUNCTION private.wins_canonical_timeline(JSONB) RESTRICT';
 END IF;

 IF v_idx IS NOT NULL THEN
  EXECUTE 'DROP INDEX public.project_document_versions_actor_created_wins_idx';
 END IF;
END $$;

COMMIT;
