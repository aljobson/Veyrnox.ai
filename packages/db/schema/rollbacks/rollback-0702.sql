-- Rollback for packages/db/schema/supabase/0702_your_wins_detail.sql
-- Prerequisite: disable YOUR_WINS_DETAIL_ENABLED and drain all detail callers first.
-- Non-destructive: revokes service_role execution, drops only the exact 0702 functions
-- with RESTRICT (stops on any unexpected dependency), and removes only the 0702 index
-- if it exists on public.project_document_versions. Preserves public.read_your_wins
-- and all prior roles, grants, tables, and rows.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
 IF to_regprocedure('public.read_your_wins_detail(text)') IS NOT NULL THEN
  EXECUTE 'REVOKE ALL ON FUNCTION public.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated, service_role';
  EXECUTE 'DROP FUNCTION public.read_your_wins_detail(TEXT) RESTRICT';
 END IF;

 IF to_regprocedure('private.read_your_wins_detail(text)') IS NOT NULL THEN
  EXECUTE 'REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated, service_role';
  EXECUTE 'DROP FUNCTION private.read_your_wins_detail(TEXT) RESTRICT';
 END IF;

 IF to_regprocedure('private.wins_canonical_timeline(jsonb)') IS NOT NULL THEN
  EXECUTE 'REVOKE ALL ON FUNCTION private.wins_canonical_timeline(JSONB) FROM PUBLIC, anon, authenticated, service_role';
  EXECUTE 'DROP FUNCTION private.wins_canonical_timeline(JSONB) RESTRICT';
 END IF;

 IF EXISTS (
  SELECT 1
  FROM pg_index i
  JOIN pg_class idx ON idx.oid = i.indexrelid
  JOIN pg_namespace n ON n.oid = idx.relnamespace
  JOIN pg_class tbl ON tbl.oid = i.indrelid
  WHERE n.nspname = 'public'
    AND idx.relname = 'project_document_versions_actor_created_wins_idx'
    AND tbl.relname = 'project_document_versions'
 ) THEN
  EXECUTE 'DROP INDEX public.project_document_versions_actor_created_wins_idx';
 END IF;
END $$;

COMMIT;
