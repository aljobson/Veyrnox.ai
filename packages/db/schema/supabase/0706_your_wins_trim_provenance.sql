-- PR B2b (WINS-B2B PASS 1):
-- Server-verified Smart Cut speech-pause trim provenance, split-survivor tracking,
-- hold-aware lifecycle cleanup, universal save-path reconciliation, and disabled-by-default
-- projection of editing.pauses_trimmed_ms + editing.coverage.pauses_since inside
-- private.read_your_wins_detail(text).
-- Leaves public.read_your_wins, public.read_your_wins_detail wrapper, week/all by_model,
-- and existing B2a totals untouched. Zero private IDs, provider costs, or USD values.
BEGIN;

SET LOCAL lock_timeout = '5s';

-- Hard predecessor, self-replay, and new-object collision guard:
-- Verifies marker, UTF-8 prosrc SHA-256, execution attributes, owner, and effective grants
-- on private.read_your_wins_detail(text) (0705 or 0706), unchanged public.read_your_wins_detail(text) (0704),
-- and private.save_project_document(uuid,integer,jsonb,text,integer) (0615 or 0706).
-- Refuses foreign same-named tables or functions for all new 0706 objects.
DO $$
DECLARE
 v_pred_priv CONSTANT TEXT := 'veyrnox:migration:0705_your_wins_detail_models';
 v_pred_pub  CONSTANT TEXT := 'veyrnox:migration:0704_your_wins_detail';
 v_self      CONSTANT TEXT := 'veyrnox:migration:0706_your_wins_trim_provenance';
 v_priv_0705_sha256 CONSTANT TEXT := '78a7652c5fe22d8feb1d05f8e95be4b3abebce839677de93d4d597ed167dd66b';
 v_priv_0706_sha256 CONSTANT TEXT := '563185c7c2149cee7318ae7d565ac4c58dead708be24cf9691075bf9f3c72a17';
 v_pub_0704_sha256  CONSTANT TEXT := 'f154068ff333df25bdd56beb7e733f0b4e72a207c3b7220fc6f61c2004df88bd';
 v_save_0615_sha256 CONSTANT TEXT := 'a8aaa2e6c9b127489eccef6078051ce825f7750cff61f2f635ae70f4d9cec928';
 v_save_0706_sha256 CONSTANT TEXT := 'fa54d1ef3ebcace17fe3908102ed18e1a83e3da8a9a442c0918d3dcf8be7aab4';
 v_expected_owner OID := (SELECT oid FROM pg_roles WHERE rolname = current_user);
 v_service_role OID := to_regrole('service_role');
 v_auth_role OID := to_regrole('authenticated');
 v_priv OID := to_regprocedure('private.read_your_wins_detail(text)');
 v_pub OID := to_regprocedure('public.read_your_wins_detail(text)');
 v_save OID := to_regprocedure('private.save_project_document(uuid,integer,jsonb,text,integer)');
 v_priv_desc TEXT;
 v_pub_desc TEXT;
 v_save_desc TEXT;
 v_expected_priv_sha256 TEXT;
 v_expected_save_sha256 TEXT;
 v_rec RECORD;
 v_tbl TEXT;
 v_tbl_oid OID;
 v_fn TEXT;
 v_fn_oid OID;
BEGIN
 IF v_service_role IS NULL OR v_auth_role IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: required roles service_role/authenticated missing';
 END IF;

 -- 1. Verify private.read_your_wins_detail(text)
 IF v_priv IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) is missing (expected 0705)';
 END IF;
 v_priv_desc := obj_description(v_priv, 'pg_proc');
 IF v_priv_desc = v_pred_priv THEN
  v_expected_priv_sha256 := v_priv_0705_sha256;
 ELSIF v_priv_desc = v_self THEN
  v_expected_priv_sha256 := v_priv_0706_sha256;
 ELSE
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) has unexpected marker %', coalesce(v_priv_desc, '<none>');
 END IF;
 SELECT l.lanname, p.prokind, p.prorettype, p.proretset, p.provolatile, p.prosecdef, p.proisstrict,
        p.proconfig, p.proowner, p.proacl,
        encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256
   INTO v_rec
   FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
  WHERE p.oid = v_priv;
 IF v_rec.prosrc_sha256 IS DISTINCT FROM v_expected_priv_sha256 THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) body drifted (got %, expected %)', v_rec.prosrc_sha256, v_expected_priv_sha256;
 END IF;
 IF v_rec.lanname IS DISTINCT FROM 'plpgsql' OR v_rec.prokind IS DISTINCT FROM 'f'
  OR v_rec.prorettype IS DISTINCT FROM 'jsonb'::regtype OR v_rec.proretset IS DISTINCT FROM false
  OR v_rec.provolatile IS DISTINCT FROM 's' OR v_rec.prosecdef IS DISTINCT FROM true
  OR v_rec.proisstrict IS DISTINCT FROM false OR v_rec.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) execution attributes drifted';
 END IF;
 IF v_rec.proowner IS DISTINCT FROM v_expected_owner THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) owner drifted';
 END IF;
 IF v_rec.proacl IS NULL
  OR NOT EXISTS (SELECT 1 FROM aclexplode(v_rec.proacl) WHERE grantee = v_service_role AND privilege_type = 'EXECUTE' AND NOT is_grantable)
  OR EXISTS (SELECT 1 FROM aclexplode(v_rec.proacl) WHERE grantee NOT IN (v_rec.proowner, v_service_role) OR privilege_type <> 'EXECUTE' OR is_grantable) THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.read_your_wins_detail(text) grants drifted';
 END IF;

 -- 2. Verify unchanged public.read_your_wins_detail(text) wrapper
 IF v_pub IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) is missing (expected 0704)';
 END IF;
 v_pub_desc := obj_description(v_pub, 'pg_proc');
 IF v_pub_desc IS DISTINCT FROM v_pred_pub THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) has unexpected marker %', coalesce(v_pub_desc, '<none>');
 END IF;
 SELECT l.lanname, p.prokind, p.prorettype, p.proretset, p.provolatile, p.prosecdef, p.proisstrict,
        p.proconfig, p.proowner, p.proacl,
        encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256
   INTO v_rec
   FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
  WHERE p.oid = v_pub;
 IF v_rec.prosrc_sha256 IS DISTINCT FROM v_pub_0704_sha256 THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) body drifted';
 END IF;
 IF v_rec.lanname IS DISTINCT FROM 'sql' OR v_rec.prokind IS DISTINCT FROM 'f'
  OR v_rec.prorettype IS DISTINCT FROM 'jsonb'::regtype OR v_rec.proretset IS DISTINCT FROM false
  OR v_rec.provolatile IS DISTINCT FROM 's' OR v_rec.prosecdef IS DISTINCT FROM false
  OR v_rec.proisstrict IS DISTINCT FROM false OR v_rec.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) execution attributes drifted';
 END IF;
 IF v_rec.proowner IS DISTINCT FROM v_expected_owner THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) owner drifted';
 END IF;
 IF v_rec.proacl IS NULL
  OR NOT EXISTS (SELECT 1 FROM aclexplode(v_rec.proacl) WHERE grantee = v_service_role AND privilege_type = 'EXECUTE' AND NOT is_grantable)
  OR EXISTS (SELECT 1 FROM aclexplode(v_rec.proacl) WHERE grantee NOT IN (v_rec.proowner, v_service_role) OR privilege_type <> 'EXECUTE' OR is_grantable) THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: public.read_your_wins_detail(text) grants drifted';
 END IF;

 -- 3. Verify private.save_project_document(uuid,integer,jsonb,text,integer) (0615 or 0706)
 IF v_save IS NULL THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.save_project_document is missing (expected 0615)';
 END IF;
 v_save_desc := obj_description(v_save, 'pg_proc');
 IF v_save_desc IS NULL THEN
  v_expected_save_sha256 := v_save_0615_sha256;
 ELSIF v_save_desc = v_self THEN
  v_expected_save_sha256 := v_save_0706_sha256;
 ELSE
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.save_project_document has unexpected marker %', v_save_desc;
 END IF;
 SELECT l.lanname, p.prokind, p.prorettype, p.proretset, p.provolatile, p.prosecdef, p.proisstrict,
        p.proconfig, p.proowner, p.proacl,
        encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex') AS prosrc_sha256
   INTO v_rec
   FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
  WHERE p.oid = v_save;
 IF v_rec.prosrc_sha256 IS DISTINCT FROM v_expected_save_sha256 THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.save_project_document body drifted (got %, expected %)', v_rec.prosrc_sha256, v_expected_save_sha256;
 END IF;
 IF v_rec.lanname IS DISTINCT FROM 'plpgsql' OR v_rec.prokind IS DISTINCT FROM 'f'
  OR v_rec.prorettype IS DISTINCT FROM 'jsonb'::regtype OR v_rec.proretset IS DISTINCT FROM false
  OR v_rec.provolatile IS DISTINCT FROM 'v' OR v_rec.prosecdef IS DISTINCT FROM true
  OR v_rec.proisstrict IS DISTINCT FROM false OR v_rec.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.save_project_document execution attributes drifted';
 END IF;
 IF v_rec.proowner IS DISTINCT FROM v_expected_owner THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.save_project_document owner drifted';
 END IF;
 IF v_rec.proacl IS NULL
  OR NOT EXISTS (SELECT 1 FROM aclexplode(v_rec.proacl) WHERE grantee = v_auth_role AND privilege_type = 'EXECUTE' AND NOT is_grantable)
  OR EXISTS (SELECT 1 FROM aclexplode(v_rec.proacl) WHERE grantee NOT IN (v_rec.proowner, v_auth_role) OR privilege_type <> 'EXECUTE' OR is_grantable) THEN
  RAISE EXCEPTION 'MIGRATION_PREDECESSOR_MISMATCH: private.save_project_document grants drifted';
 END IF;

 -- 4. Refuse foreign same-named objects for all new 0706 tables and functions.
 FOREACH v_tbl IN ARRAY ARRAY[
  'private.wins_trim_config',
  'private.smart_cut_applications',
  'private.smart_cut_cuts',
  'private.smart_cut_surviving_segments',
  'private.smart_cut_scope_state'
 ] LOOP
  v_tbl_oid := to_regclass(v_tbl);
  IF v_tbl_oid IS NOT NULL AND obj_description(v_tbl_oid, 'pg_class') IS DISTINCT FROM v_self THEN
   RAISE EXCEPTION 'PREEXISTING_OBJECT_COLLISION: % exists without 0706 ownership marker', v_tbl;
  END IF;
 END LOOP;

 FOREACH v_fn IN ARRAY ARRAY[
  'private.set_wins_trim_config(boolean,boolean,boolean)',
  'private.commit_smart_cut_document(uuid,uuid,integer,jsonb,text,uuid,uuid,text,text,text,text,integer,jsonb,bigint)',
  'private.reconcile_smart_cut_survivors(uuid,uuid,integer,jsonb,text,text,text,integer,jsonb,jsonb)',
  'private.smart_cut_user_erased()',
  'private.smart_cut_project_deleted()',
  'private.smart_cut_source_deleted()',
  'private.smart_cut_hold_released()'
 ] LOOP
  v_fn_oid := to_regprocedure(v_fn);
  IF v_fn_oid IS NOT NULL AND obj_description(v_fn_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
   RAISE EXCEPTION 'PREEXISTING_OBJECT_COLLISION: % exists without 0706 ownership marker', v_fn;
  END IF;
 END LOOP;
END $$;

-- 1. Server activation & coverage continuity table (shipped disabled).
CREATE TABLE IF NOT EXISTS private.wins_trim_config (
 singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
 capture_enabled BOOLEAN NOT NULL DEFAULT false,
 display_enabled BOOLEAN NOT NULL DEFAULT false,
 coverage_since TIMESTAMPTZ NULL,
 coverage_interrupted_at TIMESTAMPTZ NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.wins_trim_config IS 'veyrnox:migration:0706_your_wins_trim_provenance';
ALTER TABLE private.wins_trim_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.wins_trim_config FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.wins_trim_config FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO private.wins_trim_config(singleton, capture_enabled, display_enabled, coverage_since, coverage_interrupted_at)
VALUES (true, false, false, NULL, NULL)
ON CONFLICT (singleton) DO NOTHING;

-- 2. Verified Smart Cut application facts (decoupled from 30-day speech_analyses purge via ON DELETE SET NULL).
CREATE TABLE IF NOT EXISTS private.smart_cut_applications (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 edit_scope_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
 operation_id UUID NOT NULL,
 actor_id UUID NOT NULL,
 user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 applied_at TIMESTAMPTZ NOT NULL,
 base_revision INTEGER NOT NULL CHECK (base_revision >= 1),
 result_revision INTEGER NOT NULL CHECK (result_revision = base_revision + 1),
 analysis_id UUID NULL REFERENCES public.speech_analyses(id) ON DELETE SET NULL,
 source_asset_id UUID NULL,
 source_job_id UUID NULL REFERENCES public.jobs(id) ON DELETE RESTRICT,
 source_fingerprint TEXT NOT NULL CHECK (source_fingerprint ~ '^[0-9a-f]{64}$'),
 method_version TEXT NOT NULL CHECK (method_version IN ('smart_cut_v1')),
 preset TEXT NOT NULL CHECK (preset IN ('snappy', 'natural', 'relaxed')),
 request_key TEXT NOT NULL CHECK (request_key ~ '^[A-Za-z0-9._-]{8,128}$'),
 request_digest TEXT NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
 net_reduction_ticks BIGINT NOT NULL CHECK (net_reduction_ticks >= 0),
 timebase INTEGER NOT NULL CHECK (timebase BETWEEN 1 AND 1000000),
 deferred_purge_at TIMESTAMPTZ NULL,
 UNIQUE (edit_scope_id, id),
 UNIQUE (edit_scope_id, operation_id),
 UNIQUE (edit_scope_id, result_revision),
 FOREIGN KEY (edit_scope_id, base_revision) REFERENCES public.project_document_versions(project_id, revision),
 FOREIGN KEY (edit_scope_id, result_revision) REFERENCES public.project_document_versions(project_id, revision)
);
COMMENT ON TABLE private.smart_cut_applications IS 'veyrnox:migration:0706_your_wins_trim_provenance';
ALTER TABLE private.smart_cut_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.smart_cut_applications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.smart_cut_applications FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS smart_cut_apps_actor_time_idx
 ON private.smart_cut_applications (actor_id, applied_at) WHERE deferred_purge_at IS NULL;
CREATE INDEX IF NOT EXISTS smart_cut_apps_scope_idx
 ON private.smart_cut_applications (edit_scope_id);
CREATE INDEX IF NOT EXISTS smart_cut_apps_user_idx
 ON private.smart_cut_applications (user_id);
CREATE INDEX IF NOT EXISTS smart_cut_apps_analysis_idx
 ON private.smart_cut_applications (analysis_id);
CREATE INDEX IF NOT EXISTS smart_cut_apps_source_job_idx
 ON private.smart_cut_applications (source_job_id);
CREATE INDEX IF NOT EXISTS smart_cut_apps_source_asset_idx
 ON private.smart_cut_applications (source_asset_id) WHERE source_asset_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS smart_cut_apps_deferred_purge_idx
 ON private.smart_cut_applications (source_job_id) WHERE deferred_purge_at IS NOT NULL;

-- 3. Immutable original cut identities & original bounds per application.
CREATE TABLE IF NOT EXISTS private.smart_cut_cuts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 edit_scope_id UUID NOT NULL,
 application_id UUID NOT NULL,
 cut_id TEXT NOT NULL CHECK (length(btrim(cut_id)) BETWEEN 1 AND 128),
 source_occurrence_id TEXT NOT NULL CHECK (length(btrim(source_occurrence_id)) BETWEEN 1 AND 128),
 orig_start_tick BIGINT NOT NULL CHECK (orig_start_tick >= 0),
 orig_end_tick BIGINT NOT NULL CHECK (orig_end_tick > orig_start_tick),
 timebase INTEGER NOT NULL CHECK (timebase BETWEEN 1 AND 1000000),
 UNIQUE (edit_scope_id, cut_id),
 FOREIGN KEY (edit_scope_id, application_id) REFERENCES private.smart_cut_applications(edit_scope_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE private.smart_cut_cuts IS 'veyrnox:migration:0706_your_wins_trim_provenance';
ALTER TABLE private.smart_cut_cuts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.smart_cut_cuts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.smart_cut_cuts FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS smart_cut_cuts_app_idx
 ON private.smart_cut_cuts (application_id);
CREATE INDEX IF NOT EXISTS smart_cut_cuts_scope_occ_idx
 ON private.smart_cut_cuts (edit_scope_id, source_occurrence_id, orig_start_tick, orig_end_tick);

-- 4. Disjoint surviving fragments (supports partial splits on original cut_id/application_id/actor/UTC day).
CREATE TABLE IF NOT EXISTS private.smart_cut_surviving_segments (
 edit_scope_id UUID NOT NULL,
 cut_id TEXT NOT NULL,
 start_tick BIGINT NOT NULL CHECK (start_tick >= 0),
 end_tick BIGINT NOT NULL CHECK (end_tick > start_tick),
 application_id UUID NOT NULL,
 source_occurrence_id TEXT NOT NULL CHECK (length(btrim(source_occurrence_id)) BETWEEN 1 AND 128),
 timebase INTEGER NOT NULL CHECK (timebase BETWEEN 1 AND 1000000),
 PRIMARY KEY (edit_scope_id, cut_id, start_tick),
 FOREIGN KEY (edit_scope_id, cut_id) REFERENCES private.smart_cut_cuts(edit_scope_id, cut_id) ON DELETE CASCADE,
 FOREIGN KEY (edit_scope_id, application_id) REFERENCES private.smart_cut_applications(edit_scope_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE private.smart_cut_surviving_segments IS 'veyrnox:migration:0706_your_wins_trim_provenance';
ALTER TABLE private.smart_cut_surviving_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.smart_cut_surviving_segments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.smart_cut_surviving_segments FROM PUBLIC, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS smart_cut_surv_scope_occ_range_idx
 ON private.smart_cut_surviving_segments (edit_scope_id, source_occurrence_id, start_tick, end_tick);
CREATE INDEX IF NOT EXISTS smart_cut_surv_app_idx
 ON private.smart_cut_surviving_segments (edit_scope_id, application_id);

-- 5. Per-scope reconciliation & coverage validity state.
CREATE TABLE IF NOT EXISTS private.smart_cut_scope_state (
 edit_scope_id UUID PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
 reconciled_revision INTEGER NOT NULL CHECK (reconciled_revision >= 0),
 coverage_valid BOOLEAN NOT NULL DEFAULT true,
 invalidated_at TIMESTAMPTZ NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE private.smart_cut_scope_state IS 'veyrnox:migration:0706_your_wins_trim_provenance';
ALTER TABLE private.smart_cut_scope_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.smart_cut_scope_state FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.smart_cut_scope_state FROM PUBLIC, anon, authenticated, service_role;

-- 6. Server-only config control helper (service_role only).
CREATE OR REPLACE FUNCTION private.set_wins_trim_config(
 p_capture_enabled BOOLEAN,
 p_display_enabled BOOLEAN,
 p_mark_interrupted BOOLEAN DEFAULT false
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_now TIMESTAMPTZ := now();
 v_cfg private.wins_trim_config%ROWTYPE;
BEGIN
 IF p_capture_enabled IS NULL OR p_display_enabled IS NULL OR p_mark_interrupted IS NULL THEN
  RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = 'PT400';
 END IF;
 SELECT * INTO v_cfg FROM private.wins_trim_config WHERE singleton FOR UPDATE;
 IF p_mark_interrupted THEN
  UPDATE private.wins_trim_config
     SET capture_enabled = p_capture_enabled,
         display_enabled = p_display_enabled,
         coverage_interrupted_at = v_now,
         updated_at = v_now
   WHERE singleton
   RETURNING * INTO v_cfg;
 ELSE
  UPDATE private.wins_trim_config
     SET capture_enabled = p_capture_enabled,
         display_enabled = p_display_enabled,
         coverage_since = CASE
          WHEN (p_capture_enabled OR p_display_enabled) AND (coverage_since IS NULL OR coverage_interrupted_at IS NOT NULL) THEN v_now
          ELSE coverage_since
         END,
         coverage_interrupted_at = CASE
          WHEN (p_capture_enabled OR p_display_enabled) AND coverage_interrupted_at IS NOT NULL THEN NULL
          ELSE coverage_interrupted_at
         END,
         updated_at = v_now
   WHERE singleton
   RETURNING * INTO v_cfg;
 END IF;
 RETURN jsonb_build_object(
  'capture_enabled', v_cfg.capture_enabled,
  'display_enabled', v_cfg.display_enabled,
  'coverage_since', v_cfg.coverage_since,
  'coverage_interrupted_at', v_cfg.coverage_interrupted_at
 );
END $$;
REVOKE ALL ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN) TO service_role;
COMMENT ON FUNCTION private.set_wins_trim_config(BOOLEAN, BOOLEAN, BOOLEAN)
 IS 'veyrnox:migration:0706_your_wins_trim_provenance';

-- 7. Trusted atomic server-only Smart Cut commit entry point (service_role only).
CREATE OR REPLACE FUNCTION private.commit_smart_cut_document(
 p_actor_id UUID,
 p_project_id UUID,
 p_expected_revision INTEGER,
 p_document JSONB,
 p_request_key TEXT,
 p_operation_id UUID,
 p_analysis_id UUID,
 p_source_occurrence_id TEXT,
 p_method_version TEXT,
 p_preset TEXT,
 p_request_digest TEXT,
 p_timebase INTEGER,
 p_removed_intervals JSONB,
 p_net_reduction_ticks BIGINT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_cfg private.wins_trim_config%ROWTYPE;
 v_user public.users%ROWTYPE;
 v_proj RECORD;
 v_analysis public.speech_analyses%ROWTYPE;
 v_asset public.assets%ROWTYPE;
 v_existing_app private.smart_cut_applications%ROWTYPE;
 v_existing_ver public.project_document_versions%ROWTYPE;
 v_saved public.project_document_versions%ROWTYPE;
 v_head INTEGER;
 v_app_id UUID;
 v_max_source_tick BIGINT;
 v_added_ticks BIGINT := 0;
 v_idx INTEGER := 0;
 v_cut_id TEXT;
 v_iv RECORD;
 v_other_tb INTEGER;
BEGIN
 SELECT * INTO v_cfg FROM private.wins_trim_config WHERE singleton;
 IF NOT FOUND OR v_cfg.capture_enabled IS NOT TRUE THEN
  RAISE EXCEPTION 'FEATURE_DISABLED' USING ERRCODE = 'PT404';
 END IF;

 IF p_actor_id IS NULL OR p_project_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 1
  OR p_document IS NULL OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9._-]{8,128}$'
  OR p_operation_id IS NULL OR p_analysis_id IS NULL
  OR p_source_occurrence_id IS NULL OR length(btrim(p_source_occurrence_id)) NOT BETWEEN 1 AND 128
  OR p_method_version IS DISTINCT FROM 'smart_cut_v1'
  OR p_preset NOT IN ('snappy', 'natural', 'relaxed')
  OR p_request_digest IS NULL OR p_request_digest !~ '^[0-9a-f]{64}$'
  OR p_timebase IS NULL OR p_timebase NOT BETWEEN 1 AND 1000000
  OR p_removed_intervals IS NULL OR jsonb_typeof(p_removed_intervals) IS DISTINCT FROM 'array'
  OR jsonb_array_length(p_removed_intervals) NOT BETWEEN 1 AND 500
  OR p_net_reduction_ticks IS NULL OR p_net_reduction_ticks < 0 THEN
  RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = 'PT400';
 END IF;

 -- Stable lock order: actor (seed 34) -> project -> analysis -> asset.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor_id::text, 34));

 SELECT p.id, p.workspace_id, w.organisation_id, m.role
   INTO v_proj
   FROM public.projects p
   JOIN public.workspaces w ON w.id = p.workspace_id AND w.deleted_at IS NULL
   JOIN public.organisations o ON o.id = w.organisation_id AND o.deleted_at IS NULL
   JOIN public.organisation_members m ON m.organisation_id = w.organisation_id AND m.user_id = p_actor_id
  WHERE p.id = p_project_id AND p.deleted_at IS NULL
  FOR UPDATE OF p;

 IF NOT FOUND OR v_proj.role NOT IN ('OWNER', 'ADMIN', 'CREATOR', 'EDITOR') THEN
  RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'PT404';
 END IF;

 SELECT * INTO v_user FROM public.users WHERE auth_id = p_actor_id::text AND deleted_at IS NULL;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = 'PT401';
 END IF;

 -- Exact authorized retry MUST return prior result BEFORE stale-head rejection.
 SELECT * INTO v_existing_app
   FROM private.smart_cut_applications a
  WHERE a.edit_scope_id = p_project_id AND a.operation_id = p_operation_id;
 IF FOUND THEN
  SELECT * INTO v_existing_ver
    FROM public.project_document_versions v
   WHERE v.project_id = p_project_id AND v.revision = v_existing_app.result_revision;
  IF v_existing_app.actor_id IS DISTINCT FROM p_actor_id
   OR v_existing_app.request_digest IS DISTINCT FROM p_request_digest
   OR v_existing_app.request_key IS DISTINCT FROM p_request_key
   OR v_existing_app.base_revision IS DISTINCT FROM p_expected_revision
   OR v_existing_ver.document IS DISTINCT FROM p_document THEN
   RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  RETURN jsonb_build_object(
   'revision', v_existing_ver.revision,
   'document', v_existing_ver.document,
   'created_at', v_existing_ver.created_at,
   'restored_from', v_existing_ver.restored_from,
   'idempotent', true
  );
 END IF;

 SELECT * INTO v_existing_ver
   FROM public.project_document_versions v
  WHERE v.project_id = p_project_id AND v.actor_id = p_actor_id AND v.request_key = p_request_key;
 IF FOUND THEN
  RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE = 'PT409';
 END IF;

 -- Lock & verify completed speech analysis + source asset + no active hold.
 SELECT * INTO v_analysis FROM public.speech_analyses WHERE id = p_analysis_id FOR UPDATE;
 IF NOT FOUND OR v_analysis.status IS DISTINCT FROM 'completed'
  OR v_analysis.schema_version IS DISTINCT FROM 1
  OR v_analysis.user_id IS DISTINCT FROM v_user.id THEN
  RAISE EXCEPTION 'ANALYSIS_UNAVAILABLE' USING ERRCODE = 'PT400';
 END IF;

 SELECT * INTO v_asset FROM public.assets WHERE id = v_analysis.asset_id FOR SHARE;
 IF NOT FOUND OR v_asset.sha256 IS DISTINCT FROM v_analysis.source_fingerprint THEN
  RAISE EXCEPTION 'SOURCE_UNAVAILABLE' USING ERRCODE = 'PT400';
 END IF;

 IF EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = v_analysis.asset_job_id AND h.released_at IS NULL) THEN
  RAISE EXCEPTION 'SOURCE_ON_HOLD' USING ERRCODE = 'PT403';
 END IF;

 -- Check revision head, bounds, schema parity, and existing rate/daily limits.
 SELECT coalesce(max(v.revision), 0) INTO v_head FROM public.project_document_versions v WHERE v.project_id = p_project_id;
 IF p_expected_revision <> v_head THEN
  RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE = 'PT409';
 END IF;
 IF v_head >= 1000 THEN
  RAISE EXCEPTION 'LIMIT_REACHED' USING ERRCODE = 'PT429', DETAIL = 'project_revisions';
 END IF;
 IF NOT private.project_document_within_bounds(p_document, p_project_id) THEN
  RAISE EXCEPTION 'INVALID_DOCUMENT' USING ERRCODE = 'PT400';
 END IF;
 IF p_document->>'schema_version' NOT IN ('2', '3') THEN
  RAISE EXCEPTION 'UNSUPPORTED_TIMELINE' USING ERRCODE = 'PT400';
 END IF;
 IF EXISTS (
  SELECT 1 FROM public.project_document_versions v
  WHERE v.project_id = p_project_id AND v.revision = v_head
    AND (v.document->'schema_version' = '4'::jsonb) <> (p_document->'schema_version' = '4'::jsonb)
 ) THEN
  RAISE EXCEPTION 'KIND_CONFLICT' USING ERRCODE = 'PT409';
 END IF;
 IF (SELECT count(*) FROM public.audit_events WHERE actor_id = p_actor_id AND created_at > now() - interval '1 minute') >= 30 THEN
  RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'PT429';
 END IF;
 IF (SELECT count(*) FROM public.audit_events e WHERE e.actor_id = p_actor_id AND e.created_at > now() - interval '1 day'
     AND e.action IN ('PROJECT_DOCUMENT_SAVED', 'PROJECT_DOCUMENT_RESTORED')) >= 2000 THEN
  RAISE EXCEPTION 'LIMIT_REACHED' USING ERRCODE = 'PT429', DETAIL = 'daily_document_saves';
 END IF;

 -- Never mix unlike timebases on the same occurrence.
 SELECT seg.timebase INTO v_other_tb
   FROM private.smart_cut_surviving_segments seg
  WHERE seg.edit_scope_id = p_project_id
    AND seg.source_occurrence_id = p_source_occurrence_id
    AND seg.timebase <> p_timebase
  LIMIT 1;
 IF FOUND THEN
  RAISE EXCEPTION 'TIMEBASE_MISMATCH' USING ERRCODE = 'PT400';
 END IF;

 v_max_source_tick := ceil(v_analysis.duration * p_timebase)::bigint;

 -- Validate interval objects strictly.
 IF EXISTS (
  SELECT 1
  FROM jsonb_array_elements(p_removed_intervals) elem
  WHERE jsonb_typeof(elem) IS DISTINCT FROM 'object'
   OR (elem - ARRAY['start_tick', 'end_tick']) <> '{}'::jsonb
   OR jsonb_typeof(elem->'start_tick') IS DISTINCT FROM 'number'
   OR jsonb_typeof(elem->'end_tick') IS DISTINCT FROM 'number'
   OR (elem->>'start_tick')::numeric <> trunc((elem->>'start_tick')::numeric)
   OR (elem->>'end_tick')::numeric <> trunc((elem->>'end_tick')::numeric)
   OR (elem->>'start_tick')::bigint < 0
   OR (elem->>'end_tick')::bigint <= (elem->>'start_tick')::bigint
   OR (elem->>'end_tick')::bigint > v_max_source_tick
 ) THEN
  RAISE EXCEPTION 'INVALID_INTERVALS' USING ERRCODE = 'PT400';
 END IF;

 -- Atomic commit: project_document_versions + audit_events + smart_cut_applications + cuts + surviving_segments + scope_state.
 INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, restored_from, expected_revision, request_key)
  VALUES (p_project_id, v_head + 1, p_document, p_actor_id, NULL, p_expected_revision, p_request_key)
  RETURNING * INTO v_saved;

 INSERT INTO public.audit_events(request_id, actor_id, organisation_id, action, resource_id)
  VALUES (gen_random_uuid(), p_actor_id, v_proj.organisation_id, 'PROJECT_DOCUMENT_SAVED', p_project_id);

 INSERT INTO private.smart_cut_applications(
  edit_scope_id, operation_id, actor_id, user_id, applied_at,
  base_revision, result_revision, analysis_id, source_asset_id, source_job_id,
  source_fingerprint, method_version, preset, request_key, request_digest,
  net_reduction_ticks, timebase
 ) VALUES (
  p_project_id, p_operation_id, p_actor_id, v_user.id, v_saved.created_at,
  p_expected_revision, v_saved.revision, v_analysis.id, v_asset.id, v_analysis.asset_job_id,
  v_analysis.source_fingerprint, p_method_version, p_preset, p_request_key, p_request_digest,
  p_net_reduction_ticks, p_timebase
 ) RETURNING id INTO v_app_id;

 -- Union requested intervals, subtract already-surviving segments on this (scope, occurrence),
 -- and insert disjoint net-new cuts & surviving segments.
 FOR v_iv IN
  WITH raw_in AS (
   SELECT (elem->>'start_tick')::bigint AS s, (elem->>'end_tick')::bigint AS e
   FROM jsonb_array_elements(p_removed_intervals) elem
  ),
  ordered AS (
   SELECT s, e, max(e) OVER (ORDER BY s, e ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_max_e
   FROM raw_in
  ),
  grouped AS (
   SELECT s, e, sum(CASE WHEN prev_max_e IS NULL OR s > prev_max_e THEN 1 ELSE 0 END) OVER (ORDER BY s, e) AS grp
   FROM ordered
  ),
  unioned AS (
   SELECT min(s) AS s, max(e) AS e FROM grouped GROUP BY grp
  ),
  existing_surv AS (
   SELECT seg.start_tick AS s, seg.end_tick AS e
   FROM private.smart_cut_surviving_segments seg
   WHERE seg.edit_scope_id = p_project_id
     AND seg.source_occurrence_id = p_source_occurrence_id
  ),
  cut_points AS (
   SELECT s AS pt FROM unioned
   UNION SELECT e FROM unioned
   UNION SELECT s FROM existing_surv
   UNION SELECT e FROM existing_surv
  ),
  elementary AS (
   SELECT pt AS s, lead(pt) OVER (ORDER BY pt) AS e FROM cut_points
  ),
  net_new AS (
   SELECT el.s, el.e
   FROM elementary el
   WHERE el.e IS NOT NULL AND el.e > el.s
     AND EXISTS (SELECT 1 FROM unioned u WHERE u.s <= el.s AND u.e >= el.e)
     AND NOT EXISTS (SELECT 1 FROM existing_surv ex WHERE ex.s <= el.s AND ex.e >= el.e)
  ),
  net_ordered AS (
   SELECT s, e, max(e) OVER (ORDER BY s ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_e FROM net_new
  ),
  net_grouped AS (
   SELECT s, e, sum(CASE WHEN prev_e IS NULL OR s > prev_e THEN 1 ELSE 0 END) OVER (ORDER BY s) AS grp FROM net_ordered
  )
  SELECT min(s) AS s, max(e) AS e FROM net_grouped GROUP BY grp ORDER BY min(s)
 LOOP
  v_idx := v_idx + 1;
  v_added_ticks := v_added_ticks + (v_iv.e - v_iv.s);
  v_cut_id := p_operation_id::text || ':' || v_idx::text;
  INSERT INTO private.smart_cut_cuts(edit_scope_id, application_id, cut_id, source_occurrence_id, orig_start_tick, orig_end_tick, timebase)
   VALUES (p_project_id, v_app_id, v_cut_id, p_source_occurrence_id, v_iv.s, v_iv.e, p_timebase);
  INSERT INTO private.smart_cut_surviving_segments(edit_scope_id, cut_id, start_tick, end_tick, application_id, source_occurrence_id, timebase)
   VALUES (p_project_id, v_cut_id, v_iv.s, v_iv.e, v_app_id, p_source_occurrence_id, p_timebase);
 END LOOP;

 IF v_added_ticks > p_net_reduction_ticks THEN
  RAISE EXCEPTION 'NET_REDUCTION_EXCEEDED' USING ERRCODE = 'PT400';
 END IF;

 INSERT INTO private.smart_cut_scope_state(edit_scope_id, reconciled_revision, coverage_valid, invalidated_at, updated_at)
  VALUES (p_project_id, v_saved.revision, true, NULL, now())
 ON CONFLICT (edit_scope_id) DO UPDATE
  SET reconciled_revision = EXCLUDED.reconciled_revision,
      coverage_valid = CASE WHEN private.smart_cut_scope_state.reconciled_revision = p_expected_revision THEN private.smart_cut_scope_state.coverage_valid ELSE false END,
      updated_at = now();

 RETURN jsonb_build_object(
  'revision', v_saved.revision,
  'document', v_saved.document,
  'created_at', v_saved.created_at,
  'restored_from', v_saved.restored_from,
  'idempotent', false,
  'verified_ticks_added', v_added_ticks
 );
END $$;
REVOKE ALL ON FUNCTION private.commit_smart_cut_document(UUID, UUID, INTEGER, JSONB, TEXT, UUID, UUID, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, BIGINT)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.commit_smart_cut_document(UUID, UUID, INTEGER, JSONB, TEXT, UUID, UUID, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, BIGINT)
 TO service_role;
COMMENT ON FUNCTION private.commit_smart_cut_document(UUID, UUID, INTEGER, JSONB, TEXT, UUID, UUID, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, BIGINT)
 IS 'veyrnox:migration:0706_your_wins_trim_provenance';

-- 8. Server-only survivor reconciliation (undo, partial restore split, verified redo preserving original actor & UTC day).
CREATE OR REPLACE FUNCTION private.reconcile_smart_cut_survivors(
 p_actor_id UUID,
 p_project_id UUID,
 p_expected_revision INTEGER,
 p_document JSONB,
 p_request_key TEXT,
 p_source_occurrence_id TEXT,
 p_request_digest TEXT,
 p_timebase INTEGER,
 p_restored_intervals JSONB DEFAULT '[]'::jsonb,
 p_redo_intervals JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_cfg private.wins_trim_config%ROWTYPE;
 v_proj RECORD;
 v_existing_ver public.project_document_versions%ROWTYPE;
 v_saved public.project_document_versions%ROWTYPE;
 v_head INTEGER;
 v_iv RECORD;
 v_seg RECORD;
 v_redo RECORD;
BEGIN
 SELECT * INTO v_cfg FROM private.wins_trim_config WHERE singleton;
 IF NOT FOUND OR v_cfg.capture_enabled IS NOT TRUE THEN
  RAISE EXCEPTION 'FEATURE_DISABLED' USING ERRCODE = 'PT404';
 END IF;

 IF p_actor_id IS NULL OR p_project_id IS NULL OR p_expected_revision IS NULL OR p_expected_revision < 1
  OR p_document IS NULL OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9._-]{8,128}$'
  OR p_source_occurrence_id IS NULL OR length(btrim(p_source_occurrence_id)) NOT BETWEEN 1 AND 128
  OR p_request_digest IS NULL OR p_request_digest !~ '^[0-9a-f]{64}$'
  OR p_timebase IS NULL OR p_timebase NOT BETWEEN 1 AND 1000000
  OR p_restored_intervals IS NULL OR jsonb_typeof(p_restored_intervals) IS DISTINCT FROM 'array'
  OR p_redo_intervals IS NULL OR jsonb_typeof(p_redo_intervals) IS DISTINCT FROM 'array'
  OR jsonb_array_length(p_restored_intervals) > 500
  OR jsonb_array_length(p_redo_intervals) > 500 THEN
  RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE = 'PT400';
 END IF;

 PERFORM pg_advisory_xact_lock(hashtextextended(p_actor_id::text, 34));

 SELECT p.id, p.workspace_id, w.organisation_id, m.role
   INTO v_proj
   FROM public.projects p
   JOIN public.workspaces w ON w.id = p.workspace_id AND w.deleted_at IS NULL
   JOIN public.organisations o ON o.id = w.organisation_id AND o.deleted_at IS NULL
   JOIN public.organisation_members m ON m.organisation_id = w.organisation_id AND m.user_id = p_actor_id
  WHERE p.id = p_project_id AND p.deleted_at IS NULL
  FOR UPDATE OF p;

 IF NOT FOUND OR v_proj.role NOT IN ('OWNER', 'ADMIN', 'CREATOR', 'EDITOR') THEN
  RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'PT404';
 END IF;

 -- Authorized idempotent retry before stale-head check.
 SELECT * INTO v_existing_ver
   FROM public.project_document_versions v
  WHERE v.project_id = p_project_id AND v.actor_id = p_actor_id AND v.request_key = p_request_key;
 IF FOUND THEN
  IF v_existing_ver.expected_revision IS DISTINCT FROM p_expected_revision
   OR v_existing_ver.document IS DISTINCT FROM p_document THEN
   RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE = 'PT409';
  END IF;
  RETURN jsonb_build_object(
   'revision', v_existing_ver.revision,
   'document', v_existing_ver.document,
   'created_at', v_existing_ver.created_at,
   'restored_from', v_existing_ver.restored_from,
   'idempotent', true
  );
 END IF;

 SELECT coalesce(max(v.revision), 0) INTO v_head FROM public.project_document_versions v WHERE v.project_id = p_project_id;
 IF p_expected_revision <> v_head THEN
  RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE = 'PT409';
 END IF;
 IF v_head >= 1000 THEN
  RAISE EXCEPTION 'LIMIT_REACHED' USING ERRCODE = 'PT429', DETAIL = 'project_revisions';
 END IF;
 IF NOT private.project_document_within_bounds(p_document, p_project_id) THEN
  RAISE EXCEPTION 'INVALID_DOCUMENT' USING ERRCODE = 'PT400';
 END IF;

 -- Persist new document version + audit event atomically with survivor reconciliation.
 INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, restored_from, expected_revision, request_key)
  VALUES (p_project_id, v_head + 1, p_document, p_actor_id, NULL, p_expected_revision, p_request_key)
  RETURNING * INTO v_saved;

 INSERT INTO public.audit_events(request_id, actor_id, organisation_id, action, resource_id)
  VALUES (gen_random_uuid(), p_actor_id, v_proj.organisation_id, 'PROJECT_DOCUMENT_SAVED', p_project_id);

 -- 1. Apply undo / partial restore splits: subtract restored intervals from surviving segments.
 FOR v_iv IN
  SELECT (elem->>'start_tick')::bigint AS s, (elem->>'end_tick')::bigint AS e
  FROM jsonb_array_elements(p_restored_intervals) elem
 LOOP
  IF v_iv.s IS NULL OR v_iv.e IS NULL OR v_iv.s < 0 OR v_iv.e <= v_iv.s THEN
   RAISE EXCEPTION 'INVALID_INTERVALS' USING ERRCODE = 'PT400';
  END IF;
  FOR v_seg IN
   SELECT *
   FROM private.smart_cut_surviving_segments seg
   WHERE seg.edit_scope_id = p_project_id
     AND seg.source_occurrence_id = p_source_occurrence_id
     AND seg.timebase = p_timebase
     AND seg.start_tick < v_iv.e
     AND seg.end_tick > v_iv.s
   ORDER BY seg.start_tick
  LOOP
   DELETE FROM private.smart_cut_surviving_segments
    WHERE edit_scope_id = v_seg.edit_scope_id
      AND cut_id = v_seg.cut_id
      AND start_tick = v_seg.start_tick;
   IF v_seg.start_tick < v_iv.s THEN
    INSERT INTO private.smart_cut_surviving_segments(edit_scope_id, cut_id, start_tick, end_tick, application_id, source_occurrence_id, timebase)
     VALUES (v_seg.edit_scope_id, v_seg.cut_id, v_seg.start_tick, v_iv.s, v_seg.application_id, v_seg.source_occurrence_id, v_seg.timebase);
   END IF;
   IF v_iv.e < v_seg.end_tick THEN
    INSERT INTO private.smart_cut_surviving_segments(edit_scope_id, cut_id, start_tick, end_tick, application_id, source_occurrence_id, timebase)
     VALUES (v_seg.edit_scope_id, v_seg.cut_id, v_iv.e, v_seg.end_tick, v_seg.application_id, v_seg.source_occurrence_id, v_seg.timebase);
   END IF;
  END LOOP;
 END LOOP;

 -- 2. Apply verified redo: reinstate ONLY intervals backed by existing immutable smart_cut_cuts
 --    (subtracting any already-surviving segments), preserving original cut_id, application_id, actor, and applied_at.
 FOR v_iv IN
  SELECT (elem->>'start_tick')::bigint AS s, (elem->>'end_tick')::bigint AS e
  FROM jsonb_array_elements(p_redo_intervals) elem
 LOOP
  IF v_iv.s IS NULL OR v_iv.e IS NULL OR v_iv.s < 0 OR v_iv.e <= v_iv.s THEN
   RAISE EXCEPTION 'INVALID_INTERVALS' USING ERRCODE = 'PT400';
  END IF;
  FOR v_redo IN
   WITH matching_cuts AS (
    SELECT c.cut_id, c.application_id,
           greatest(c.orig_start_tick, v_iv.s) AS s,
           least(c.orig_end_tick, v_iv.e) AS e
    FROM private.smart_cut_cuts c
    WHERE c.edit_scope_id = p_project_id
      AND c.source_occurrence_id = p_source_occurrence_id
      AND c.timebase = p_timebase
      AND c.orig_start_tick < v_iv.e
      AND c.orig_end_tick > v_iv.s
   ),
   existing_surv AS (
    SELECT seg.start_tick AS s, seg.end_tick AS e
    FROM private.smart_cut_surviving_segments seg
    WHERE seg.edit_scope_id = p_project_id
      AND seg.source_occurrence_id = p_source_occurrence_id
      AND seg.timebase = p_timebase
   ),
   pts AS (
    SELECT s AS pt FROM matching_cuts
    UNION SELECT e FROM matching_cuts
    UNION SELECT s FROM existing_surv
    UNION SELECT e FROM existing_surv
   ),
   el AS (
    SELECT pt AS s, lead(pt) OVER (ORDER BY pt) AS e FROM pts
   )
   SELECT mc.cut_id, mc.application_id, el.s, el.e
   FROM el
   JOIN matching_cuts mc ON mc.s <= el.s AND mc.e >= el.e
   WHERE el.e IS NOT NULL AND el.e > el.s
     AND NOT EXISTS (SELECT 1 FROM existing_surv ex WHERE ex.s <= el.s AND ex.e >= el.e)
   ORDER BY el.s
  LOOP
   INSERT INTO private.smart_cut_surviving_segments(edit_scope_id, cut_id, start_tick, end_tick, application_id, source_occurrence_id, timebase)
    VALUES (p_project_id, v_redo.cut_id, v_redo.s, v_redo.e, v_redo.application_id, p_source_occurrence_id, p_timebase);
  END LOOP;
 END LOOP;

 INSERT INTO private.smart_cut_scope_state(edit_scope_id, reconciled_revision, coverage_valid, invalidated_at, updated_at)
  VALUES (p_project_id, v_saved.revision, true, NULL, now())
 ON CONFLICT (edit_scope_id) DO UPDATE
  SET reconciled_revision = EXCLUDED.reconciled_revision,
      coverage_valid = CASE WHEN private.smart_cut_scope_state.reconciled_revision = p_expected_revision THEN private.smart_cut_scope_state.coverage_valid ELSE false END,
      updated_at = now();

 RETURN jsonb_build_object(
  'revision', v_saved.revision,
  'document', v_saved.document,
  'created_at', v_saved.created_at,
  'restored_from', v_saved.restored_from,
  'idempotent', false
 );
END $$;
REVOKE ALL ON FUNCTION private.reconcile_smart_cut_survivors(UUID, UUID, INTEGER, JSONB, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.reconcile_smart_cut_survivors(UUID, UUID, INTEGER, JSONB, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB)
 TO service_role;
COMMENT ON FUNCTION private.reconcile_smart_cut_survivors(UUID, UUID, INTEGER, JSONB, TEXT, TEXT, TEXT, INTEGER, JSONB, JSONB)
 IS 'veyrnox:migration:0706_your_wins_trim_provenance';

-- 9. Hold-aware lifecycle cleanup & deferred purge triggers (retained across rollback).
CREATE OR REPLACE FUNCTION private.smart_cut_user_erased()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
  UPDATE private.smart_cut_applications a
     SET deferred_purge_at = coalesce(a.deferred_purge_at, now())
   WHERE a.user_id = NEW.id
     AND a.source_job_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL);
  DELETE FROM private.smart_cut_applications a
   WHERE a.user_id = NEW.id
     AND (a.source_job_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL));
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.smart_cut_user_erased() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.smart_cut_user_erased() IS 'veyrnox:migration:0706_your_wins_trim_provenance';
DROP TRIGGER IF EXISTS users_smart_cut_erased ON public.users;
CREATE TRIGGER users_smart_cut_erased
 AFTER UPDATE OF deleted_at ON public.users
 FOR EACH ROW EXECUTE FUNCTION private.smart_cut_user_erased();

CREATE OR REPLACE FUNCTION private.smart_cut_project_deleted()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
  UPDATE private.smart_cut_applications a
     SET deferred_purge_at = coalesce(a.deferred_purge_at, now())
   WHERE a.edit_scope_id = NEW.id
     AND a.source_job_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL);
  DELETE FROM private.smart_cut_applications a
   WHERE a.edit_scope_id = NEW.id
     AND (a.source_job_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL));
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.smart_cut_project_deleted() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.smart_cut_project_deleted() IS 'veyrnox:migration:0706_your_wins_trim_provenance';
DROP TRIGGER IF EXISTS projects_smart_cut_deleted ON public.projects;
CREATE TRIGGER projects_smart_cut_deleted
 AFTER UPDATE OF deleted_at ON public.projects
 FOR EACH ROW EXECUTE FUNCTION private.smart_cut_project_deleted();

CREATE OR REPLACE FUNCTION private.smart_cut_source_deleted()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 UPDATE private.smart_cut_applications a
    SET deferred_purge_at = coalesce(a.deferred_purge_at, now()),
        source_asset_id = NULL
  WHERE a.source_asset_id = OLD.id
    AND a.source_job_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL);
 DELETE FROM private.smart_cut_applications a
  WHERE a.source_asset_id = OLD.id
    AND (a.source_job_id IS NULL
         OR NOT EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL));
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.smart_cut_source_deleted() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.smart_cut_source_deleted() IS 'veyrnox:migration:0706_your_wins_trim_provenance';
DROP TRIGGER IF EXISTS assets_smart_cut_source_deleted ON public.assets;
CREATE TRIGGER assets_smart_cut_source_deleted
 BEFORE DELETE ON public.assets
 FOR EACH ROW EXECUTE FUNCTION private.smart_cut_source_deleted();

CREATE OR REPLACE FUNCTION private.smart_cut_hold_released()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.released_at IS NOT NULL AND OLD.released_at IS NULL THEN
  DELETE FROM private.smart_cut_applications a
   WHERE a.source_job_id = NEW.job_id
     AND a.deferred_purge_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.evidence_holds h WHERE h.job_id = a.source_job_id AND h.released_at IS NULL);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.smart_cut_hold_released() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION private.smart_cut_hold_released() IS 'veyrnox:migration:0706_your_wins_trim_provenance';
DROP TRIGGER IF EXISTS evidence_holds_smart_cut_deferred_purge ON public.evidence_holds;
CREATE TRIGGER evidence_holds_smart_cut_deferred_purge
 AFTER UPDATE OF released_at ON public.evidence_holds
 FOR EACH ROW EXECUTE FUNCTION private.smart_cut_hold_released();

-- 10. Universal save-path reconciliation hook in private.save_project_document (direct, restore, paid saves).
CREATE OR REPLACE FUNCTION private.save_project_document(
    project uuid, expected integer, content jsonb, request_key text, restore_revision integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
    actor uuid:=auth.uid(); existing public.project_document_versions; saved public.project_document_versions;
    head integer; org uuid; request_id uuid; raw_id text; restored jsonb;
BEGIN
    IF actor IS NULL THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='PT401'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,34));
    PERFORM 1 FROM public.projects WHERE id=project FOR UPDATE;
    IF coalesce(private.project_role(project),'') NOT IN ('OWNER','ADMIN','CREATOR','EDITOR') THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='PT404'; END IF;
    IF expected IS NULL OR expected<0 OR request_key IS NULL OR request_key!~'^[A-Za-z0-9._-]{8,128}$'
       OR (restore_revision IS NOT NULL AND (restore_revision<1 OR content IS NOT NULL))
       OR (restore_revision IS NULL AND content IS NULL) THEN RAISE EXCEPTION 'INVALID_REQUEST' USING ERRCODE='PT400'; END IF;
    SELECT * INTO existing FROM public.project_document_versions v
     WHERE v.project_id=project AND v.actor_id=actor AND v.request_key=save_project_document.request_key;
    IF FOUND THEN
        IF existing.expected_revision<>expected OR existing.restored_from IS DISTINCT FROM restore_revision
           OR (restore_revision IS NULL AND existing.document IS DISTINCT FROM content) THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT' USING ERRCODE='PT409'; END IF;
        RETURN jsonb_build_object('revision',existing.revision,'document',existing.document,'created_at',existing.created_at,'restored_from',existing.restored_from,'idempotent',true);
    END IF;
    SELECT coalesce(max(v.revision),0) INTO head FROM public.project_document_versions v WHERE v.project_id=project;
    IF expected<>head THEN RAISE EXCEPTION 'VERSION_CONFLICT' USING ERRCODE='PT409'; END IF;
    IF head>=1000 THEN RAISE EXCEPTION 'LIMIT_REACHED' USING ERRCODE='PT429',DETAIL='project_revisions'; END IF;
    IF restore_revision IS NOT NULL THEN
        SELECT v.document INTO restored FROM public.project_document_versions v WHERE v.project_id=project AND v.revision=restore_revision;
        IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='PT404'; END IF;
        content:=restored;
    END IF;
    IF NOT private.project_document_within_bounds(content,project) THEN RAISE EXCEPTION 'INVALID_DOCUMENT' USING ERRCODE='PT400'; END IF;
    IF head>0 AND EXISTS(SELECT 1 FROM public.project_document_versions v WHERE v.project_id=project AND v.revision=head
       AND (v.document->'schema_version'='4'::jsonb)<>(content->'schema_version'='4'::jsonb)) THEN RAISE EXCEPTION 'KIND_CONFLICT' USING ERRCODE='PT409'; END IF;
    IF (SELECT count(*) FROM public.audit_events WHERE actor_id=actor AND created_at>now()-interval '1 minute')>=30 THEN RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE='PT429'; END IF;
    IF (SELECT count(*) FROM public.audit_events e WHERE e.actor_id=actor AND e.created_at>now()-interval '1 day'
       AND e.action IN ('PROJECT_DOCUMENT_SAVED','PROJECT_DOCUMENT_RESTORED'))>=2000 THEN RAISE EXCEPTION 'LIMIT_REACHED' USING ERRCODE='PT429',DETAIL='daily_document_saves'; END IF;
    INSERT INTO public.project_document_versions(project_id,revision,document,actor_id,restored_from,expected_revision,request_key)
     VALUES(project,head+1,content,actor,restore_revision,expected,request_key) RETURNING * INTO saved;
    -- Wins B2b: any direct save, restore, or paid save bypassing verified Smart Cut survivor
    -- reconciliation invalidates trim coverage on scopes with recorded trim state so readers
    -- return NULL (unknown) rather than stale totals.
    IF EXISTS (SELECT 1 FROM private.smart_cut_applications a WHERE a.edit_scope_id = project)
       OR EXISTS (SELECT 1 FROM private.smart_cut_scope_state s WHERE s.edit_scope_id = project) THEN
        INSERT INTO private.smart_cut_scope_state(edit_scope_id, reconciled_revision, coverage_valid, invalidated_at, updated_at)
         VALUES (project, head, false, now(), now())
        ON CONFLICT (edit_scope_id) DO UPDATE
         SET coverage_valid = false,
             invalidated_at = coalesce(private.smart_cut_scope_state.invalidated_at, now()),
             updated_at = now();
    END IF;
    SELECT w.organisation_id INTO org FROM public.projects p JOIN public.workspaces w ON w.id=p.workspace_id WHERE p.id=project;
    raw_id:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-request-id';
    BEGIN request_id:=raw_id::uuid; EXCEPTION WHEN invalid_text_representation THEN request_id:=NULL; END;
    INSERT INTO public.audit_events(request_id,actor_id,organisation_id,action,resource_id)
     VALUES(coalesce(request_id,gen_random_uuid()),actor,org,CASE WHEN restore_revision IS NULL THEN 'PROJECT_DOCUMENT_SAVED' ELSE 'PROJECT_DOCUMENT_RESTORED' END,project);
    RETURN jsonb_build_object('revision',saved.revision,'document',saved.document,'created_at',saved.created_at,'restored_from',saved.restored_from,'idempotent',false);
END $$;
REVOKE ALL ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer) TO authenticated;
COMMENT ON FUNCTION private.save_project_document(uuid,integer,jsonb,text,integer)
 IS 'veyrnox:migration:0706_your_wins_trim_provenance';

-- 11. Extend private.read_your_wins_detail(text) with pauses_trimmed_ms + coverage.pauses_since.
CREATE OR REPLACE FUNCTION private.read_your_wins_detail(p_auth_id TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_base JSONB;
 u public.users%ROWTYPE;
 v_actor_id UUID;
 v_as_of TIMESTAMPTZ := now();
 v_today DATE := (v_as_of AT TIME ZONE 'UTC')::date;
 v_window_start_date DATE := v_today - 29;
 v_window_start TIMESTAMPTZ := v_window_start_date::timestamp AT TIME ZONE 'UTC';
 v_week_start TIMESTAMPTZ := date_trunc('week', v_as_of AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 v_rev_limit CONSTANT INTEGER := 2000;
 v_trim_seg_limit CONSTANT INTEGER := 5000;
 v_trim_cfg private.wins_trim_config%ROWTYPE;
 v_trim_active BOOLEAN := false;
 v_pauses_since TIMESTAMPTZ := NULL;
 v_pauses_since_date DATE := NULL;
 v_pauses_since_iso TEXT := NULL;
 v_daily JSONB;
 v_week_editing JSONB;
 v_all_editing JSONB;
 v_week_by_model JSONB;
 v_all_by_model JSONB;
 v_activity_streak JSONB;
 v_include_export_milestone BOOLEAN;
 v_earliest_export TIMESTAMPTZ;
 v_milestones JSONB;
 v_result JSONB;
BEGIN
 IF p_auth_id IS NULL OR length(btrim(p_auth_id)) = 0 THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END IF;

 -- Preserve public.read_your_wins exactly in the same statement snapshot.
 SELECT * INTO v_trim_cfg FROM private.wins_trim_config WHERE singleton;
 IF FOUND AND v_trim_cfg.display_enabled IS TRUE AND v_trim_cfg.coverage_since IS NOT NULL AND v_trim_cfg.coverage_interrupted_at IS NULL THEN
  v_trim_active := true;
  v_pauses_since := v_trim_cfg.coverage_since;
  v_pauses_since_date := (v_pauses_since AT TIME ZONE 'UTC')::date;
  v_pauses_since_iso := to_char(v_pauses_since AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 END IF;

  v_base := public.read_your_wins(p_auth_id);
 IF v_base IS NULL OR coalesce(v_base->>'ok', 'false') <> 'true' THEN
  RETURN v_base;
 END IF;

 SELECT * INTO u FROM public.users WHERE auth_id = p_auth_id;
 IF NOT FOUND OR u.deleted_at IS NOT NULL OR u.auth_id IS DISTINCT FROM p_auth_id THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END IF;

 BEGIN
  v_actor_id := u.auth_id::uuid;
 EXCEPTION WHEN invalid_text_representation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END;
 IF v_actor_id IS NULL THEN
  RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_UNAVAILABLE');
 END IF;

 WITH
 date_grid AS (
  SELECT (v_window_start_date + gs)::date AS d
  FROM generate_series(0, 29) AS gs
 ),
 owned_jobs AS MATERIALIZED (
  SELECT j.id, j.model_id, j.state, j.deleted_at, j.inputs, j.created_at
  FROM public.jobs j
  WHERE j.user_id = u.id
 ),
 -- Mirror 0658:335-405 / 0704:349-364 creations predicate verbatim.
 creations AS MATERIALIZED (
  SELECT
   j.id,
   j.model_id,
   j.created_at,
   (j.created_at AT TIME ZONE 'UTC')::date AS d
  FROM owned_jobs j
  WHERE j.deleted_at IS NULL
    AND j.state = 'STORED'
    AND NOT EXISTS (
     SELECT 1 FROM public.music_video_requests r
     WHERE r.join_job_id = j.id AND r.lip_sync_job_id IS NOT NULL
    )
    AND j.inputs->>'kind' IS DISTINCT FROM 'chat'
    AND j.inputs->>'kind' IS DISTINCT FROM 'editor_ai_edit'
    AND j.inputs->>'kind' IS DISTINCT FROM 'speech_analysis'
    AND j.created_at <= v_as_of
    AND NOT EXISTS (SELECT 1 FROM public.music_video_shots s WHERE s.job_id = j.id)
 ),
 daily_creations AS (
  SELECT c.d, count(*)::integer AS cnt
  FROM creations c
  WHERE c.d >= v_window_start_date AND c.d <= v_today
  GROUP BY c.d
 ),
 -- Mirror 0658 spending predicate including prior-window chat jobs.
 entries AS MATERIALIZED (
  SELECT e.job_id, e.delta, e.reason, e.created_at
  FROM public.ledger_entries e
  WHERE e.user_id = u.id
 ),
 chat_jobs AS MATERIALIZED (
  SELECT e.job_id FROM entries e WHERE e.reason LIKE 'debit:chat%' AND e.job_id IS NOT NULL
  UNION
  SELECT j.id FROM owned_jobs j WHERE j.inputs->>'kind' = 'chat'
 ),
 spending_entries AS MATERIALIZED (
  SELECT e.job_id, e.delta, e.created_at
  FROM entries e
  WHERE e.job_id IS NOT NULL
    AND e.created_at <= v_as_of
    AND NOT EXISTS (SELECT 1 FROM chat_jobs c WHERE c.job_id = e.job_id)
 ),
 daily_spending AS (
  SELECT (e.created_at AT TIME ZONE 'UTC')::date AS d, (-coalesce(sum(e.delta), 0))::bigint AS credits_net
  FROM spending_entries e
  WHERE e.created_at >= v_window_start
  GROUP BY (e.created_at AT TIME ZONE 'UTC')::date
 ),
 -- Explicit reviewed public model allowlist (lib/publicCatalog.js + lib/privateModelIds.js).
 -- Excludes dark/private/internal rows (ace-step-loop, seedance-2.0-photo-kie, seedance-2.5-edit,
 -- seedance-2.5-extend, mureka-audio-upload, elevenlabs-scribe-v2, chat-*, editor-ai-edit-*, 'other').
 -- Unknown, hidden, ambiguous, reserved, or unmapped values route to Other ('other' / 'Other models').
 public_model_allowlist(public_id, fallback_name, fallback_kind) AS (
  VALUES
   -- Audio (audio-to-audio, text-to-audio, text-to-speech)
   ('ace-step', 'ACE-Step (music/SFX)', 'audio'),
   ('ace-step-1.5', 'ACE-Step 1.5 (music)', 'audio'),
   ('ace-step-add-section', 'ACE-Step Add Section', 'audio'),
   ('ace-step-extend', 'ACE-Step Tail Extend', 'audio'),
   ('ace-step-replace-section', 'ACE-Step Replace Section', 'audio'),
   ('demucs-stems', 'Demucs vocals and instruments (up to 120s)', 'audio'),
   ('elevenlabs-dialogue', 'ElevenLabs Dialogue v3 (up to 4 voices)', 'audio'),
   ('elevenlabs-dialogue-kie', 'ElevenLabs Dialogue v3', 'audio'),
   ('elevenlabs-sfx-v2', 'ElevenLabs Sound Effects v2', 'audio'),
   ('elevenlabs-tts-turbo', 'ElevenLabs TTS Turbo 2.5 (speech)', 'audio'),
   ('elevenlabs-tts-turbo-kie', 'ElevenLabs TTS Turbo 2.5', 'audio'),
   ('inworld-tts', 'Inworld TTS (speech)', 'audio'),
   ('minimax-speech-2.6-hd', 'MiniMax Speech 2.6 HD (speech)', 'audio'),
   ('mmaudio-v2', 'MMAudio v2 (sound effects)', 'audio'),
   ('mureka-stems-v3', 'Mureka Vocals + Instrumental Stems', 'audio'),
   ('mureka-track-add-v8', 'Mureka v8 Matching Track', 'audio'),
   ('qwen-3-tts-voice-design', 'Qwen 3 TTS Voice Design (describe the voice)', 'audio'),
   ('qwen3-tts', 'Qwen3 TTS', 'audio'),
   ('sam-audio-target-stem', 'SAM Audio Target + Residual', 'audio'),
   ('stable-audio-3-cover', 'Stable Audio 3 Small Cover', 'audio'),
   ('stable-audio-3-mashup', 'Stable Audio 3 Small Mashup', 'audio'),
   ('stable-audio-3-sample', 'Stable Audio 3 Small Sample', 'audio'),
   ('suno-sounds', 'Suno Sound Effects', 'audio'),
   ('verified-voice-tts', 'Verified Voice TTS', 'audio'),
   ('zonos2-voice-clone', 'Zonos2 Voice Clone', 'audio'),
   -- Image (image-to-image, text-to-image)
   ('background-remove-fast', 'Background Removal Fast', 'image'),
   ('bria-bg-remove', 'Bria Background Removal', 'image'),
   ('bria-expand', 'Bria Expand', 'image'),
   ('face-age', 'Age modify', 'image'),
   ('face-costume', 'Costumes', 'image'),
   ('face-enhance', 'Face enhancement', 'image'),
   ('face-makeup', 'Digital makeup', 'image'),
   ('face-relight', 'Relight (image)', 'image'),
   ('face-retouch', 'Skin retouch', 'image'),
   ('flux-2-pro', 'Flux.2 [pro]', 'image'),
   ('flux-2-pro-1k-kie', 'Flux.2 Pro 1K', 'image'),
   ('nano-banana', 'Nano Banana / Pro', 'image'),
   ('nano-banana-kie', 'Nano Banana', 'image'),
   ('nano-banana-pro', 'Nano Banana Pro', 'image'),
   ('nano-banana-pro-edit', 'Nano Banana Pro Edit', 'image'),
   ('nano-banana-pro-edit-grsai', 'Nano Banana Pro Edit Lite', 'image'),
   ('nano-banana-pro-grsai', 'Nano Banana Pro', 'image'),
   ('nano-banana-pro-kie', 'Nano Banana Pro', 'image'),
   ('sana-1.5-4.8b', 'Sana v1.5 4.8B', 'image'),
   ('seedream-4', 'Seedream v4', 'image'),
   ('seedream-4.5-kie', 'Seedream 4.5', 'image'),
   ('seedream-5-flash-kie', 'Seedream 5 Flash', 'image'),
   ('topaz-upscale', 'Topaz Upscale 2x (up to 6 MP)', 'image'),
   ('upscale-2x-clean', 'Upscale 2x Clean', 'image'),
   ('upscale-pro', 'Upscale Pro', 'image'),
   -- Video (image-to-video, text-to-video, video-to-video, plus aliased public offers)
   ('auto-short-32s', 'Auto Short (32s)', 'video'),
   ('catalog-template', 'Template Effect', 'video'),
   ('clip-edit', 'Clip Editor (trim, join, add audio; up to 60s)', 'video'),
   ('editor-server-render', 'Editor server render', 'video'),
   ('hailuo-02-kie', 'MiniMax Hailuo 02', 'video'),
   ('kling-2.6-pro', 'Kling 2.6 Pro', 'video'),
   ('kling-2.6-pro-kie', 'Kling 2.6 Pro', 'video'),
   ('kling-3.0-i2v', 'Kling 3.0 (image-to-video)', 'video'),
   ('kling-3.0-i2v-720p-kie', 'Kling 3.0 Standard I2V', 'video'),
   ('kling-3.0-i2v-kie', 'Kling 3.0 Pro I2V', 'video'),
   ('kling-3.0-standard-i2v', 'Kling 3.0 Standard · I2V', 'video'),
   ('kling-3.0-standard-t2v', 'Kling 3.0 Standard (text-to-video)', 'video'),
   ('kling-avatar-v2', 'Kling AI Avatar v2 (photo + speech, up to 10s)', 'video'),
   ('kling-o1-reference', 'Kling O1 · Reference', 'video'),
   ('latentsync', 'LatentSync lip sync (video + speech, up to 40s)', 'video'),
   ('magi-2', 'MAGI-2', 'video'),
   ('minimax-hailuo-02', 'MiniMax Hailuo 02', 'video'),
   ('mmaudio-v2-video', 'MMAudio v2 (video to audio, up to 8s)', 'video'),
   ('seedance-1.0-pro-fast-byteplus', 'Seedance 1.0 Pro Fast', 'video'),
   ('seedance-2.0-byteplus', 'Seedance 2.0', 'video'),
   ('seedance-2.0-fast', 'Seedance 2.0 (Fast)', 'video'),
   ('seedance-2.0-fast-byteplus', 'Seedance 2.0 Fast', 'video'),
   ('seedance-2.0-mini-byteplus', 'Seedance 2.0 Mini', 'video'),
   ('seedance-2.0-mini-kie', 'Seedance 2.0 Mini', 'video'),
   ('seedance-2.0-reference', 'Seedance 2.0 · Reference', 'video'),
   ('seedance-2.0-reference-kie', 'Seedance 2.0 · Reference', 'video'),
   ('seedance-2.5-byteplus', 'Seedance 2.5', 'video'),
   ('swap-quick', 'Swap · Quick', 'video'),
   ('swap-recast', 'Swap · Pro', 'video'),
   ('topaz-upscale-video', 'Topaz Video Upscale 2x (up to 10s)', 'video'),
   ('veo-3.1', 'Veo 3.1 (4s)', 'video'),
   ('veo-3.1-fast', 'Veo 3.1 Fast (4s)', 'video'),
   ('veo-3.1-fast-kie', 'Veo 3.1 Fast (8s)', 'video'),
   ('veo-3.1-kie', 'Veo 3.1 (8s)', 'video'),
   ('veo-3.1-lite-kie', 'Veo 3.1 Lite (8s)', 'video'),
   ('video-agent', 'Video agent (plan, approve, produce)', 'video'),
   ('wan-2.5', 'Wan 2.5 / 2.6', 'video'),
   ('wan-2.5-kie', 'Wan 2.5', 'video'),
   ('wan-2.6-flash-i2v-kie', 'Wan 2.6 Flash I2V', 'video')
 ),
 -- Resolve allowlisted catalog metadata with wholesale supplier suffix stripping (lib/publicCatalog.js:41-47)
 -- and 0658:353-354 modality classification.
 public_model_meta AS (
  SELECT
   a.public_id,
   coalesce(
    nullif(
     btrim(
      regexp_replace(
       regexp_replace(
        regexp_replace(coalesce(m.name, ''), '\s*\([^)]*\m(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\M[^)]*\)', '', 'gi'),
        '\s*(?:[·—-]|\mvia\M|\mthrough\M)\s*(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\M.*$',
        '',
        'i'
       ),
       '\s{2,}',
       ' ',
       'g'
      )
     ),
     ''
    ),
    nullif(btrim(a.fallback_name), ''),
    a.public_id
   ) AS label,
   CASE
    WHEN m.modality LIKE '%-image' THEN 'image'
    WHEN m.modality LIKE '%-video' THEN 'video'
    WHEN m.modality IN ('audio', 'text-to-speech', 'text-to-audio', 'audio-to-audio') THEN 'audio'
    WHEN m.id IS NULL THEN a.fallback_kind
    ELSE 'other'
   END AS kind
  FROM public_model_allowlist a
  LEFT JOIN public.model_catalog m ON m.id = a.public_id
 ),
 -- Stream 1: eligible creations mapped through lib/privateModelIds.js aliases BEFORE grouping/ranking.
 creation_by_model_raw AS (
  SELECT
   rng.range_name,
   coalesce(pm.public_id, 'other') AS model_id,
   coalesce(pm.label, 'Other models') AS name,
   coalesce(pm.kind, 'other') AS kind,
   count(*)::integer AS creations
  FROM creations c
  CROSS JOIN (VALUES ('week', v_week_start), ('all', '-infinity'::timestamptz)) AS rng(range_name, since_ts)
  LEFT JOIN public_model_meta pm ON pm.public_id = (
   CASE c.model_id
    WHEN 'kling-o1-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-o1-swap-crun-1080' THEN 'kling-o1-reference'
    WHEN 'kling-v3-omni-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-v4-swap-crun' THEN 'kling-o1-reference'
    WHEN 'crun-catalog-kling-template' THEN 'catalog-template'
    WHEN 'crun-catalog-seedance-template' THEN 'catalog-template'
    WHEN 'crun-catalog-vidu-template' THEN 'catalog-template'
    ELSE c.model_id
   END
  )
  WHERE c.created_at >= rng.since_ts
  GROUP BY rng.range_name, coalesce(pm.public_id, 'other'), coalesce(pm.label, 'Other models'), coalesce(pm.kind, 'other')
 ),
 -- Stream 2: owned job-linked ledger spending (LEFT JOIN owned_jobs ONLY; missing/foreign jobs -> Other).
 spending_by_model_raw AS (
  SELECT
   rng.range_name,
   coalesce(pm.public_id, 'other') AS model_id,
   coalesce(pm.label, 'Other models') AS name,
   coalesce(pm.kind, 'other') AS kind,
   (-coalesce(sum(e.delta), 0))::bigint AS credits_net
  FROM spending_entries e
  LEFT JOIN owned_jobs j ON j.id = e.job_id
  CROSS JOIN (VALUES ('week', v_week_start), ('all', '-infinity'::timestamptz)) AS rng(range_name, since_ts)
  LEFT JOIN public_model_meta pm ON pm.public_id = (
   CASE j.model_id
    WHEN 'kling-o1-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-o1-swap-crun-1080' THEN 'kling-o1-reference'
    WHEN 'kling-v3-omni-swap-crun' THEN 'kling-o1-reference'
    WHEN 'kling-v4-swap-crun' THEN 'kling-o1-reference'
    WHEN 'crun-catalog-kling-template' THEN 'catalog-template'
    WHEN 'crun-catalog-seedance-template' THEN 'catalog-template'
    WHEN 'crun-catalog-vidu-template' THEN 'catalog-template'
    ELSE j.model_id
   END
  )
  WHERE e.created_at >= rng.since_ts
  GROUP BY rng.range_name, coalesce(pm.public_id, 'other'), coalesce(pm.label, 'Other models'), coalesce(pm.kind, 'other')
 ),
 -- Combine both pre-aggregated streams without multiplication; omit zero/zero rows.
 by_model_combined AS (
  SELECT
   coalesce(c.range_name, s.range_name) AS range_name,
   coalesce(c.model_id, s.model_id) AS model_id,
   coalesce(c.name, s.name) AS name,
   coalesce(c.kind, s.kind) AS kind,
   coalesce(c.creations, 0)::integer AS creations,
   coalesce(s.credits_net, 0)::bigint AS credits_net
  FROM creation_by_model_raw c
  FULL OUTER JOIN spending_by_model_raw s
   ON s.range_name = c.range_name AND s.model_id = c.model_id
  WHERE coalesce(c.creations, 0) <> 0 OR coalesce(s.credits_net, 0) <> 0
 ),
 by_model_named_ranked AS (
  SELECT
   b.range_name,
   b.model_id,
   b.name,
   b.kind,
   b.creations,
   b.credits_net,
   row_number() OVER (
    PARTITION BY b.range_name
    ORDER BY b.creations DESC, abs(b.credits_net) DESC, b.model_id COLLATE "C" ASC
   ) AS rn
  FROM by_model_combined b
  WHERE b.model_id <> 'other'
 ),
 by_model_other_bucket AS (
  SELECT
   t.range_name,
   'other'::text AS model_id,
   'Other models'::text AS name,
   'other'::text AS kind,
   coalesce(sum(t.creations), 0)::integer AS creations,
   coalesce(sum(t.credits_net), 0)::bigint AS credits_net
  FROM (
   SELECT range_name, creations, credits_net FROM by_model_combined WHERE model_id = 'other'
   UNION ALL
   SELECT range_name, creations, credits_net FROM by_model_named_ranked WHERE rn > 10
  ) t
  GROUP BY t.range_name
  HAVING coalesce(sum(t.creations), 0) <> 0 OR coalesce(sum(t.credits_net), 0) <> 0
 ),
 by_model_final AS (
  SELECT range_name, model_id, name, kind, creations, credits_net, 0 AS is_other, rn
  FROM by_model_named_ranked
  WHERE rn <= 10
  UNION ALL
  SELECT range_name, model_id, name, kind, creations, credits_net, 1 AS is_other, 11::bigint AS rn
  FROM by_model_other_bucket
 ),
 -- Editing exports: retained eligible STORED jobs (editor-server-render, clip-edit).
 -- Exclude local-only editor_library_renders and held outputs.
 export_jobs_raw AS MATERIALIZED (
  SELECT j.id, j.model_id, j.created_at, (j.created_at AT TIME ZONE 'UTC')::date AS req_date
  FROM owned_jobs j
  WHERE j.deleted_at IS NULL
    AND j.state = 'STORED'
    AND j.created_at <= v_as_of
    AND j.model_id IN ('editor-server-render', 'clip-edit')
 ),
 export_asset_stats AS (
  SELECT
   a.job_id,
   count(*) FILTER (WHERE a.mime_type = 'video/mp4' AND a.output_label IS NULL) AS primary_cnt,
   bool_or(
    a.mime_type = 'video/mp4' AND a.output_label IS NULL AND (
     a.held_at IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
    )
   ) AS any_held,
   min(a.created_at) FILTER (
    WHERE a.mime_type = 'video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL
      AND a.created_at <= v_as_of
      AND NOT EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
   ) AS uniq_asset_created_at,
   max(a.duration_ms) FILTER (
    WHERE a.mime_type = 'video/mp4' AND a.output_label IS NULL AND a.held_at IS NULL
      AND a.duration_ms IS NOT NULL AND a.duration_ms > 0
      AND NOT EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
   ) AS uniq_asset_duration_ms
  FROM public.assets a
  JOIN export_jobs_raw ej ON ej.id = a.job_id
  GROUP BY a.job_id
 ),
 export_lib_evidence AS (
  SELECT
   elr.source_job_id AS job_id,
   elr.inspected_at,
   elr.seconds,
   a.duration_ms AS linked_asset_duration_ms,
   (
    a.held_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = a.r2_key AND eh.released_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.evidence_holds eh WHERE eh.r2_key = elr.r2_key AND eh.released_at IS NULL)
   ) AS lib_held
  FROM public.editor_library_renders elr
  JOIN export_jobs_raw ej ON ej.id = elr.source_job_id
  JOIN public.assets a ON a.id = elr.asset_id AND a.job_id = ej.id
   AND a.mime_type = 'video/mp4' AND a.output_label IS NULL
  WHERE ej.model_id = 'editor-server-render'
    AND elr.owner_id = v_actor_id
    AND elr.state = 'stored'
    AND elr.inspected_at IS NOT NULL
    AND elr.inspected_at <= v_as_of
 ),
 export_jobs AS MATERIALIZED (
  SELECT
   ej.id,
   ej.created_at,
   ej.req_date,
   CASE
    WHEN ej.model_id = 'editor-server-render' AND ele.job_id IS NOT NULL THEN ele.inspected_at
    WHEN eas.primary_cnt = 1 THEN eas.uniq_asset_created_at
    ELSE NULL
   END AS completed_at,
   CASE
    WHEN ej.model_id = 'editor-server-render' AND ele.job_id IS NOT NULL THEN
     CASE
      WHEN ele.linked_asset_duration_ms IS NOT NULL AND ele.linked_asset_duration_ms > 0 THEN ele.linked_asset_duration_ms::bigint
      WHEN ele.seconds IS NOT NULL AND ele.seconds > 0 AND ele.seconds <= 600 THEN round(ele.seconds * 1000)::bigint
      ELSE NULL
     END
    WHEN eas.primary_cnt = 1 AND eas.uniq_asset_created_at IS NOT NULL THEN
     CASE
      WHEN eas.uniq_asset_duration_ms IS NOT NULL AND eas.uniq_asset_duration_ms > 0 THEN eas.uniq_asset_duration_ms::bigint
      ELSE NULL
     END
    ELSE NULL
   END AS duration_ms
  FROM export_jobs_raw ej
  LEFT JOIN export_asset_stats eas ON eas.job_id = ej.id
  LEFT JOIN export_lib_evidence ele ON ele.job_id = ej.id
  WHERE NOT coalesce(eas.any_held, false)
    AND NOT coalesce(ele.lib_held, false)
 ),
 export_dated AS (
  SELECT
   (ej.completed_at AT TIME ZONE 'UTC')::date AS d,
   count(*)::integer AS cnt,
   CASE WHEN bool_and(ej.duration_ms IS NOT NULL) THEN coalesce(sum(ej.duration_ms), 0)::bigint ELSE NULL END AS total_ms
  FROM export_jobs ej
  WHERE ej.completed_at IS NOT NULL
    AND (ej.completed_at AT TIME ZONE 'UTC')::date >= v_window_start_date
    AND (ej.completed_at AT TIME ZONE 'UTC')::date <= v_today
  GROUP BY (ej.completed_at AT TIME ZONE 'UTC')::date
 ),
 export_undated AS MATERIALIZED (
  SELECT ej.created_at, ej.req_date
  FROM export_jobs ej
  WHERE ej.completed_at IS NULL
 ),
 export_summary AS (
  SELECT
   count(*)::integer AS all_cnt,
   CASE WHEN count(*) = 0 THEN 0::bigint
        WHEN bool_and(ej.duration_ms IS NOT NULL) THEN coalesce(sum(ej.duration_ms), 0)::bigint
        ELSE NULL END AS all_ms,
   min(ej.completed_at) AS earliest_completed_at,
   EXISTS (SELECT 1 FROM export_undated) AS any_undated,
   count(*) FILTER (WHERE ej.completed_at >= v_week_start)::integer AS week_dated_cnt,
   CASE
    WHEN count(*) FILTER (WHERE ej.completed_at >= v_week_start) = 0 THEN 0::bigint
    WHEN bool_and(ej.duration_ms IS NOT NULL) FILTER (WHERE ej.completed_at >= v_week_start)
     THEN coalesce(sum(ej.duration_ms) FILTER (WHERE ej.completed_at >= v_week_start), 0)::bigint
    ELSE NULL
   END AS week_dated_ms
  FROM export_jobs ej
 ),
 -- Pro Editor material project edits in the 30-day window (bounded by v_rev_limit + 1).
 candidate_revs AS MATERIALIZED (
  SELECT v.project_id, v.revision, v.created_at
  FROM public.project_document_versions v
  WHERE v.actor_id = v_actor_id
    AND v.created_at >= v_window_start
    AND v.created_at <= v_as_of
  ORDER BY v.created_at ASC, v.project_id ASC, v.revision ASC
  LIMIT v_rev_limit + 1
 ),
 rev_overflow AS (
  SELECT (count(*) > v_rev_limit) AS overflowed FROM candidate_revs
 ),
 distinct_candidate_projects AS (
  SELECT DISTINCT cr.project_id FROM candidate_revs cr
 ),
 -- Explicit 0135:90-105 read access check for verified actor (service definer cannot rely on auth.uid()).
 accessible_projects AS MATERIALIZED (
  SELECT p.id AS project_id
  FROM distinct_candidate_projects cp
  JOIN public.projects p ON p.id = cp.project_id AND p.deleted_at IS NULL
  JOIN public.workspaces w ON w.id = p.workspace_id AND w.deleted_at IS NULL
  JOIN public.organisations o ON o.id = w.organisation_id AND o.deleted_at IS NULL
  JOIN public.organisation_members om ON om.organisation_id = o.id AND om.user_id = v_actor_id AND om.role <> 'BILLING'
  LEFT JOIN public.workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = v_actor_id
  LEFT JOIN public.project_members pm ON pm.project_id = p.id AND pm.user_id = v_actor_id
  WHERE (
   CASE
    WHEN (CASE WHEN om.role IN ('OWNER', 'ADMIN') THEN om.role ELSE coalesce(wm.role, om.role) END) IN ('OWNER', 'ADMIN')
     THEN (CASE WHEN om.role IN ('OWNER', 'ADMIN') THEN om.role ELSE coalesce(wm.role, om.role) END)
    ELSE coalesce(pm.role, CASE WHEN om.role IN ('OWNER', 'ADMIN') THEN om.role ELSE coalesce(wm.role, om.role) END)
   END
  ) IS NOT NULL
 ),
 -- Join previous revision by PK (project_id, revision - 1) across all actors and dates.
 evaluated_revs AS MATERIALIZED (
  SELECT
   cur.project_id,
   cur.revision,
   (cur.created_at AT TIME ZONE 'UTC')::date AS d,
   cur.created_at,
   private.wins_canonical_timeline(cur.document) AS cur_state,
   CASE WHEN cur.revision > 1 THEN private.wins_canonical_timeline(prev.document) END AS prev_state,
   (cur.revision > 1 AND prev.revision IS NULL) AS missing_prev
  FROM candidate_revs cr
  JOIN accessible_projects ap ON ap.project_id = cr.project_id
  JOIN public.project_document_versions cur ON cur.project_id = cr.project_id AND cur.revision = cr.revision
  LEFT JOIN public.project_document_versions prev ON prev.project_id = cr.project_id AND prev.revision = cr.revision - 1
  WHERE NOT (SELECT overflowed FROM rev_overflow)
 ),
 classified_revs AS MATERIALIZED (
  SELECT
   er.project_id,
   er.d,
   er.created_at,
   CASE
    WHEN er.cur_state->>'status' = 'excluded' THEN 'excluded'
    WHEN er.cur_state->>'status' = 'unsupported' THEN 'unknown'
    WHEN er.missing_prev THEN 'unknown'
    WHEN er.revision > 1 AND er.prev_state->>'status' = 'unsupported' THEN 'unknown'
    WHEN er.cur_state->>'status' = 'empty' THEN
     CASE WHEN er.revision > 1 AND er.prev_state->>'status' = 'substantive' THEN 'material' ELSE 'noop' END
    WHEN er.cur_state->>'status' = 'substantive' THEN
     CASE
      WHEN er.revision = 1 OR er.prev_state->>'status' IN ('excluded', 'empty') THEN 'material'
      WHEN (er.cur_state->'canonical') IS DISTINCT FROM (er.prev_state->'canonical') THEN 'material'
      ELSE 'noop'
     END
    ELSE 'unknown'
   END AS verdict
  FROM evaluated_revs er
 ),
 daily_projects AS (
  SELECT
   cr.d,
   bool_or(cr.verdict = 'unknown') AS any_unknown,
   count(DISTINCT cr.project_id) FILTER (WHERE cr.verdict = 'material')::integer AS cnt
  FROM classified_revs cr
  GROUP BY cr.d
 ),
 week_projects AS (
  SELECT
   ((SELECT overflowed FROM rev_overflow) OR coalesce(bool_or(cr.verdict = 'unknown'), false)) AS is_unknown,
   count(DISTINCT cr.project_id) FILTER (WHERE cr.verdict = 'material')::integer AS cnt
  FROM classified_revs cr
  WHERE cr.created_at >= v_week_start
 ),
 trim_accessible_apps AS MATERIALIZED (
  SELECT
   a.id AS application_id,
   a.edit_scope_id,
   a.applied_at,
   (a.applied_at AT TIME ZONE 'UTC')::date AS d
  FROM private.smart_cut_applications a
  JOIN public.projects p ON p.id = a.edit_scope_id AND p.deleted_at IS NULL
  JOIN public.workspaces w ON w.id = p.workspace_id AND w.deleted_at IS NULL
  JOIN public.organisations o ON o.id = w.organisation_id AND o.deleted_at IS NULL
  JOIN public.organisation_members m
   ON m.organisation_id = w.organisation_id
   AND m.user_id = v_actor_id
   AND m.role IN ('OWNER', 'ADMIN', 'CREATOR', 'EDITOR', 'VIEWER')
  WHERE v_trim_active
   AND a.actor_id = v_actor_id
   AND a.user_id = u.id
   AND a.deferred_purge_at IS NULL
   AND a.applied_at >= v_pauses_since
   AND a.applied_at <= v_as_of
   AND (
    a.source_job_id IS NULL
    OR NOT EXISTS (
     SELECT 1 FROM public.evidence_holds h
     WHERE h.job_id = a.source_job_id AND h.released_at IS NULL
    )
   )
 ),
 trim_scope_invalid AS (
  SELECT EXISTS (
   SELECT 1
   FROM (SELECT DISTINCT edit_scope_id FROM trim_accessible_apps) sc
   LEFT JOIN private.smart_cut_scope_state st ON st.edit_scope_id = sc.edit_scope_id
   WHERE st.edit_scope_id IS NULL
    OR st.coverage_valid IS NOT TRUE
    OR st.reconciled_revision < coalesce(
     (SELECT max(v.revision) FROM public.project_document_versions v WHERE v.project_id = sc.edit_scope_id),
     0
    )
  ) AS any_invalid
 ),
 trim_segments_raw AS MATERIALIZED (
  SELECT
   ta.applied_at,
   ta.d,
   seg.timebase,
   (seg.end_tick - seg.start_tick)::numeric AS ticks
  FROM trim_accessible_apps ta
  JOIN private.smart_cut_surviving_segments seg
   ON seg.edit_scope_id = ta.edit_scope_id
   AND seg.application_id = ta.application_id
  LIMIT v_trim_seg_limit + 1
 ),
 trim_overflow AS (
  SELECT (count(*) > v_trim_seg_limit) AS overflowed FROM trim_segments_raw
 ),
 trim_state AS (
  SELECT
   (NOT v_trim_active OR (SELECT overflowed FROM trim_overflow) OR (SELECT any_invalid FROM trim_scope_invalid)) AS is_unknown
 ),
 trim_daily_tb AS (
  SELECT d, timebase, sum(ticks) AS total_ticks
  FROM trim_segments_raw
  WHERE d >= v_window_start_date AND d <= v_today
  GROUP BY d, timebase
 ),
 trim_daily AS (
  SELECT d, round(sum(total_ticks * 1000.0 / timebase))::bigint AS total_ms
  FROM trim_daily_tb
  GROUP BY d
 ),
 trim_week_tb AS (
  SELECT timebase, sum(ticks) AS total_ticks
  FROM trim_segments_raw
  WHERE applied_at >= greatest(v_week_start, v_pauses_since)
  GROUP BY timebase
 ),
 trim_week AS (
  SELECT coalesce(round(sum(total_ticks * 1000.0 / timebase))::bigint, 0::bigint) AS total_ms
  FROM trim_week_tb
 ),
 trim_all_tb AS (
  SELECT timebase, sum(ticks) AS total_ticks
  FROM trim_segments_raw
  GROUP BY timebase
 ),
 trim_all AS (
  SELECT coalesce(round(sum(total_ticks * 1000.0 / timebase))::bigint, 0::bigint) AS total_ms
  FROM trim_all_tb
 ),
  daily_joined AS MATERIALIZED (
  SELECT
   dg.d,
   coalesce(dc.cnt, 0)::integer AS creations,
   coalesce(ds.credits_net, 0)::bigint AS credits_net,
   CASE
    WHEN (SELECT overflowed FROM rev_overflow) OR coalesce(dp.any_unknown, false) THEN NULL
    ELSE coalesce(dp.cnt, 0)::integer
   END AS projects_edited,
   CASE
    WHEN EXISTS (SELECT 1 FROM export_undated eu WHERE eu.req_date <= dg.d) THEN NULL
    ELSE coalesce(ed.cnt, 0)::integer
   END AS exports_rendered,
   CASE
    WHEN EXISTS (SELECT 1 FROM export_undated eu WHERE eu.req_date <= dg.d) THEN NULL
    WHEN ed.d IS NULL THEN 0::bigint
    ELSE ed.total_ms
   END AS exported_ms,
   CASE
    WHEN (SELECT is_unknown FROM trim_state) OR dg.d < v_pauses_since_date THEN NULL
    ELSE coalesce(td.total_ms, 0::bigint)
   END AS pauses_trimmed_ms
  FROM date_grid dg
  LEFT JOIN daily_creations dc ON dc.d = dg.d
  LEFT JOIN daily_spending ds ON ds.d = dg.d
  LEFT JOIN daily_projects dp ON dp.d = dg.d
  LEFT JOIN export_dated ed ON ed.d = dg.d
  LEFT JOIN trim_daily td ON td.d = dg.d
 ),
 activity_days AS (
  SELECT
   dj.d,
   CASE
    WHEN dj.creations > 0 OR coalesce(dj.projects_edited, 0) > 0 OR coalesce(dj.exports_rendered, 0) > 0 THEN true
    WHEN dj.projects_edited IS NOT NULL AND dj.exports_rendered IS NOT NULL THEN false
    ELSE NULL
   END AS active
  FROM daily_joined dj
 ),
 active_runs AS (
  SELECT
   ad.d,
   ad.d - (row_number() OVER (ORDER BY ad.d))::integer AS grp
  FROM activity_days ad
  WHERE ad.active IS TRUE
 ),
 active_run_stats AS (
  SELECT min(d) AS start_d, max(d) AS end_d, count(*)::integer AS n
  FROM active_runs
  GROUP BY grp
 ),
 activity_summary AS (
  SELECT
   CASE
    WHEN EXISTS (SELECT 1 FROM activity_days WHERE active IS NULL) THEN NULL
    ELSE jsonb_build_object(
     'current', coalesce((SELECT n FROM active_run_stats WHERE end_d IN (v_today, v_today - 1) ORDER BY end_d DESC LIMIT 1), 0),
     'best_30d', coalesce((SELECT max(n) FROM active_run_stats), 0),
     'window_days', 30
    )
   END AS streak_obj
 )
 SELECT
  (SELECT jsonb_agg(
   jsonb_build_object(
    'date', to_char(dj.d, 'YYYY-MM-DD'),
    'creations', dj.creations,
    'credits_net', dj.credits_net,
    'editing', jsonb_build_object(
     'projects_edited', dj.projects_edited,
     'exports_rendered', dj.exports_rendered,
     'exported_ms', dj.exported_ms,
     'pauses_trimmed_ms', dj.pauses_trimmed_ms
    )
   ) ORDER BY dj.d ASC
  ) FROM daily_joined dj),
  jsonb_build_object(
   'projects_edited', CASE WHEN (SELECT is_unknown FROM week_projects) THEN NULL ELSE (SELECT cnt FROM week_projects) END,
   'exports_rendered', CASE WHEN (SELECT any_undated FROM export_summary) THEN NULL ELSE (SELECT week_dated_cnt FROM export_summary) END,
   'exported_ms', CASE WHEN (SELECT any_undated FROM export_summary) THEN NULL ELSE (SELECT week_dated_ms FROM export_summary) END,
   'pauses_trimmed_ms', CASE WHEN (SELECT is_unknown FROM trim_state) THEN NULL ELSE (SELECT total_ms FROM trim_week) END,
   'coverage', jsonb_build_object('exports_since', NULL, 'pauses_since', CASE WHEN v_trim_active THEN v_pauses_since_iso ELSE NULL END)
  ),
  jsonb_build_object(
   'projects_edited', NULL,
   'exports_rendered', (SELECT all_cnt FROM export_summary),
   'exported_ms', (SELECT all_ms FROM export_summary),
   'pauses_trimmed_ms', CASE WHEN (SELECT is_unknown FROM trim_state) THEN NULL ELSE (SELECT total_ms FROM trim_all) END,
   'coverage', jsonb_build_object('exports_since', NULL, 'pauses_since', CASE WHEN v_trim_active THEN v_pauses_since_iso ELSE NULL END)
  ),
  coalesce((
   SELECT jsonb_agg(
    jsonb_build_object(
     'model_id', f.model_id,
     'name', f.name,
     'kind', f.kind,
     'creations', f.creations,
     'credits_net', f.credits_net
    ) ORDER BY f.is_other ASC, f.rn ASC
   )
   FROM by_model_final f
   WHERE f.range_name = 'week'
  ), '[]'::jsonb),
  coalesce((
   SELECT jsonb_agg(
    jsonb_build_object(
     'model_id', f.model_id,
     'name', f.name,
     'kind', f.kind,
     'creations', f.creations,
     'credits_net', f.credits_net
    ) ORDER BY f.is_other ASC, f.rn ASC
   )
   FROM by_model_final f
   WHERE f.range_name = 'all'
  ), '[]'::jsonb),
  (SELECT streak_obj FROM activity_summary),
  NOT EXISTS (
   SELECT 1 FROM export_undated eu
   WHERE (SELECT earliest_completed_at FROM export_summary) IS NULL
      OR eu.created_at <= (SELECT earliest_completed_at FROM export_summary)
  ),
  (SELECT earliest_completed_at FROM export_summary)
 INTO v_daily, v_week_editing, v_all_editing, v_week_by_model, v_all_by_model, v_activity_streak, v_include_export_milestone, v_earliest_export;

 v_milestones := coalesce(v_base->'milestones', '[]'::jsonb);
 IF v_include_export_milestone THEN
  v_milestones := v_milestones || jsonb_build_array(
   jsonb_build_object(
    'key', 'first_edited_export',
    'reached_at', v_earliest_export,
    'progress', CASE WHEN v_earliest_export IS NOT NULL THEN 1 ELSE 0 END,
    'target', 1
   )
  );
 END IF;

 v_result := v_base
  || jsonb_build_object(
   'as_of', v_as_of,
   'daily', v_daily,
   'week', coalesce(v_base->'week', '{}'::jsonb) || jsonb_build_object('editing', v_week_editing, 'by_model', v_week_by_model),
   'all', coalesce(v_base->'all', '{}'::jsonb) || jsonb_build_object('editing', v_all_editing, 'by_model', v_all_by_model),
   'milestones', v_milestones
  );

 IF v_activity_streak IS NOT NULL THEN
  v_result := v_result || jsonb_build_object('activity_streak', v_activity_streak);
 END IF;

 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION private.read_your_wins_detail(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.read_your_wins_detail(TEXT) TO service_role;
COMMENT ON FUNCTION private.read_your_wins_detail(TEXT)
 IS 'veyrnox:migration:0706_your_wins_trim_provenance';

COMMIT;
