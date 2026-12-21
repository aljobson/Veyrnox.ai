-- 0722 account handles. Apply only after consumer review. For downgrade use
-- withdraw_only and the guarded rollback. Never drop ownership or key history.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path='';
SELECT pg_advisory_xact_lock(711,715);
LOCK TABLE private.handle_runtime_state,public.users,public.cinema_profiles,public.music_creator_profiles,
 public.music_collaboration_profiles,private.handle_registry,private.handle_legacy_bindings,private.handle_backfill_conflicts,
 private.handle_surface_consents,private.handle_erasure_authorizations,private.retired_handle_keys,private.retired_handles,
 private.reserved_handles IN SHARE ROW EXCLUSIVE MODE;
DO $migration$
DECLARE
 phase_now text; fingerprint text; surface_name text; ddl_text text; fn record;
 readers text[]:=ARRAY[
 'erase_account','music_erase_account','push_claim_batch','push_enqueue_music_events',
 'list_cinema_discovery','list_cinema_watch_resume','list_public_cinema_titles','list_public_cinema_titles_page',
 'read_public_cinema_profile','read_public_cinema_title','read_cinema_comments','list_blocked_cinema_users',
 'music_best_of_playlists','music_invite_workspace','music_list_profile_albums','music_list_profile_albums_for_viewer',
 'music_patch_album','music_public_rails','music_read_collaboration','music_read_public_album',
 'music_read_public_profile','music_read_song_publication','music_resolve_publication','music_set_creator_follow',
 'music_social_summary','read_privacy_export_page_without_voice'];
BEGIN
 IF current_user IN ('anon','authenticated','service_role') OR NOT EXISTS(
  SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
 THEN RAISE EXCEPTION '0722 trusted owner required'; END IF;
 SELECT phase INTO STRICT phase_now FROM private.handle_runtime_state
 WHERE id AND assignment_enabled=(phase='enforced') AND publication_enabled=(phase='enforced') FOR UPDATE;
 -- Pin the complete selected surface, including overloads, triggers, view
 -- definitions, effective role grants, private constraints and forced RLS.
 WITH rel AS (
 SELECT c.* FROM pg_class c WHERE c.relnamespace='private'::regnamespace AND
 (c.relname IN ('handle_runtime_state','handle_registry','handle_legacy_bindings','handle_backfill_conflicts',
 'handle_surface_consents','handle_erasure_authorizations','retired_handle_keys','retired_handles','reserved_handles')
 OR starts_with(c.relname,'ah722_') AND c.relkind='v')
 ), funcs AS (
 SELECT p.* FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (p.proname=ANY(readers) OR starts_with(p.proname,'ah722_') OR p.proname IN (
 'read_own_handle_state','claim_own_generated_handle','grant_handle_public_consent','revoke_handle_public_consent',
 'handle_csprng_bytes','handle_hmac_sha256','generate_handle_suffix','is_protected_handle','normalize_handle_stem',
 'extract_safe_profile_name','is_handle_retired','guard_prepared_user_handle_fields'))
 ), entries AS (
 SELECT pg_get_functiondef(p.oid)||':'||(p.proowner=current_user::regrole)||':'||
 coalesce((SELECT string_agg(a.grantee::regrole::text||a.is_grantable::text,',' ORDER BY a.grantee::regrole::text COLLATE "C")
 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner),'') AS item FROM funcs p
 UNION ALL SELECT relname||':'||relrowsecurity||':'||relforcerowsecurity||':'||(relowner=current_user::regrole)
 ||':'||coalesce(pg_get_viewdef(oid),'')||':'||coalesce(reloptions::text,'') FROM rel
 UNION ALL SELECT r.relname||':'||a.grantee::regrole::text||':'||a.privilege_type||':'||a.is_grantable FROM rel r
 CROSS JOIN LATERAL aclexplode(r.relacl) a WHERE a.grantee<>r.relowner
 UNION ALL SELECT relname||':'||attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull||':'||coalesce(pg_get_expr(adbin,adrelid),'')
 FROM rel JOIN pg_attribute a ON a.attrelid=rel.oid LEFT JOIN pg_attrdef x ON x.adrelid=rel.oid AND x.adnum=a.attnum
 WHERE attnum>0 AND NOT attisdropped
 UNION ALL SELECT conname||':'||pg_get_constraintdef(oid)||':'||convalidated FROM pg_constraint
 WHERE conrelid IN (SELECT oid FROM rel) OR conrelid='public.users'::regclass AND conname='users_handle_format_check'
 UNION ALL SELECT pg_get_indexdef(indexrelid)||':'||indisvalid FROM pg_index
 WHERE indrelid IN (SELECT oid FROM rel) OR indexrelid=to_regclass('public.users_handle_unique_idx')
 UNION ALL SELECT pg_get_triggerdef(oid)||':'||tgenabled::text FROM pg_trigger WHERE NOT tgisinternal AND
 (tgrelid IN (SELECT oid FROM rel) OR tgrelid IN ('public.cinema_profiles'::regclass,'public.music_creator_profiles'::regclass,
 'public.music_collaboration_profiles'::regclass) OR tgrelid='public.users'::regclass AND tgname IN ('users_guard_prepared_handle_fields','ah722_user_delete'))
 UNION ALL SELECT c.relname||':'||a.attname||':'||a.attacl::text FROM pg_attribute a JOIN rel c ON c.oid=a.attrelid WHERE a.attacl IS NOT NULL
 UNION ALL SELECT polname FROM pg_policy WHERE polrelid IN (SELECT oid FROM rel)
 UNION ALL SELECT normalized||':'||category FROM private.reserved_handles
 )
 SELECT encode(sha256(convert_to(string_agg(item,E'\n' ORDER BY item COLLATE "C"),'UTF8')),'hex') INTO fingerprint FROM entries;
 IF fingerprint IS DISTINCT FROM (CASE WHEN phase_now='prepared' THEN 'fd671a82695042f20cbb76b0364f9fe22150460775efa8d50960a0796141564c' ELSE '64b2618d918b98b6b3bcbed704b30730ac85863735e8c5ee6a8c73ecfc57f16b' END)
 THEN RAISE EXCEPTION '0722 definition drift %',fingerprint; END IF;
 IF (SELECT count(*) FROM private.retired_handle_keys WHERE is_active)<>1
 OR (SELECT max(key_version)<>count(*) FROM private.retired_handle_keys)
 OR EXISTS(SELECT FROM private.retired_handle_keys WHERE octet_length(private.handle_hmac_sha256('probe',secret_key)) IS DISTINCT FROM 32)
 OR EXISTS(SELECT FROM private.retired_handles t LEFT JOIN private.retired_handle_keys k USING(key_version) WHERE k.key_version IS NULL)
 THEN RAISE EXCEPTION '0722 retirement key unavailable'; END IF;

IF phase_now='enforced' THEN RETURN; END IF;
IF phase_now<>'prepared' THEN RAISE EXCEPTION '0722 reactivation refused'; END IF;
-- Reconcile only actual tuples. A soft-deleted creator tombstone is not a legacy identity.
IF EXISTS (SELECT FROM public.users WHERE handle IS NOT NULL OR handle_set_at IS NOT NULL OR handle_public_consent_at IS NOT NULL)
 OR EXISTS (SELECT FROM private.handle_legacy_bindings)
 OR EXISTS (SELECT FROM private.handle_registry) OR EXISTS (SELECT FROM private.handle_surface_consents)
 OR EXISTS (SELECT FROM private.handle_erasure_authorizations) OR EXISTS (SELECT FROM private.handle_backfill_conflicts)
 THEN RAISE EXCEPTION '0722 unexpected prepared data'; END IF;
CREATE TEMP TABLE ah722_seed ON COMMIT DROP AS
 SELECT x.*, u.deleted_at, u.auth_id FROM (
 SELECT 'cinema_profiles' AS surface,user_id,username AS handle,display_name FROM public.cinema_profiles
 UNION ALL SELECT 'music_creator_profiles',user_id,handle,display_name FROM public.music_creator_profiles
 UNION ALL SELECT 'music_collaboration_profiles',user_id,handle,display_name FROM public.music_collaboration_profiles
 ) x JOIN public.users u ON u.id=x.user_id;
IF EXISTS (SELECT FROM pg_temp.ah722_seed WHERE deleted_at IS NOT NULL AND
 (surface<>'music_creator_profiles' OR display_name<>'Deleted creator' OR handle !~ '^erased_[a-f0-9]{23}$'
 OR auth_id IS DISTINCT FROM 'erased:'||user_id::text)) THEN RAISE EXCEPTION '0722 ambiguous erased profile'; END IF;
DELETE FROM pg_temp.ah722_seed WHERE deleted_at IS NOT NULL;
IF EXISTS (SELECT FROM pg_temp.ah722_seed WHERE private.is_handle_retired(handle)) THEN
 RAISE EXCEPTION '0722 retired legacy spelling'; END IF;
INSERT INTO private.handle_registry(handle,kind,owner_user_id)
 SELECT handle,CASE WHEN count(DISTINCT user_id)>1 THEN 'quarantined' ELSE 'legacy_reservation' END,
 CASE WHEN count(DISTINCT user_id)=1 THEN min(user_id::text)::uuid END FROM pg_temp.ah722_seed GROUP BY handle;
INSERT INTO private.handle_legacy_bindings(surface,user_id,handle)
 SELECT surface,user_id,handle FROM pg_temp.ah722_seed;
INSERT INTO private.handle_backfill_conflicts(surface,user_id,handle,reason)
 SELECT s.surface,s.user_id,s.handle,c.reason FROM pg_temp.ah722_seed s JOIN private.handle_registry r USING(handle)
 CROSS JOIN LATERAL (VALUES ('cross_user_collision',r.kind='quarantined'),('protected_name',private.is_protected_handle(s.handle)),
 ('multi_handle_user',EXISTS(SELECT FROM pg_temp.ah722_seed z WHERE z.user_id=s.user_id AND z.handle<>s.handle))) c(reason,needed)
 WHERE c.needed;

-- Lock each namespace key before rechecking availability. A stale snapshot cannot retire or allocate.
CREATE FUNCTION private.ah722_lock(h text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'HANDLE_FRESH_SNAPSHOT_REQUIRED'; END IF;
 PERFORM pg_advisory_xact_lock(722,hashtext(h));
END $fn$;
CREATE FUNCTION private.ah722_retire(h text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM private.ah722_lock(h);
 IF EXISTS(SELECT FROM private.handle_legacy_bindings WHERE handle=h) THEN RETURN; END IF;
 INSERT INTO private.retired_handles(key_version,handle_mac)
 SELECT key_version,private.handle_hmac_sha256(h,secret_key) FROM private.retired_handle_keys WHERE is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'HANDLE_HMAC_KEY_UNAVAILABLE'; END IF;
 DELETE FROM private.handle_registry WHERE handle=h;
 IF NOT FOUND THEN RAISE EXCEPTION 'HANDLE_REGISTRY_INVALID'; END IF;
END $fn$;

CREATE OR REPLACE FUNCTION private.guard_prepared_user_handle_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.handle IS NULL AND NEW.handle_set_at IS NULL AND NEW.handle_public_consent_at IS NULL THEN RETURN NEW; END IF;
 ELSIF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id THEN RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION'; END IF;
  -- Existing non-handle workflows can mark a bare account deleted. They
  -- cannot change identity, clear ownership, resurrect an erased user or
  -- bypass the authorization consumed by the real erasure transaction.
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
   AND NEW.auth_id=OLD.auth_id AND OLD.auth_id NOT LIKE 'erased:%' AND NEW.email=OLD.email
   AND OLD.handle IS NULL AND OLD.handle_set_at IS NULL AND OLD.handle_public_consent_at IS NULL
   AND NEW.handle IS NULL AND NEW.handle_set_at IS NULL AND NEW.handle_public_consent_at IS NULL
   AND NOT EXISTS(SELECT FROM private.handle_registry WHERE owner_user_id=OLD.id)
   AND NOT EXISTS(SELECT FROM private.handle_legacy_bindings WHERE user_id=OLD.id)
   AND NOT EXISTS(SELECT FROM private.handle_surface_consents WHERE user_id=OLD.id)
   AND NOT EXISTS(SELECT FROM private.handle_erasure_authorizations WHERE user_id=OLD.id)
   AND NOT EXISTS(SELECT FROM public.cinema_profiles WHERE user_id=OLD.id)
   AND NOT EXISTS(SELECT FROM public.music_creator_profiles WHERE user_id=OLD.id)
   AND NOT EXISTS(SELECT FROM public.music_collaboration_profiles WHERE user_id=OLD.id)
   THEN RETURN NEW; END IF;
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
   UPDATE private.handle_erasure_authorizations SET users_consumed=true
    WHERE user_id=OLD.id AND txid=pg_current_xact_id() AND NOT users_consumed AND allow_users_handle_clear
    AND old_users_handle IS NOT DISTINCT FROM OLD.handle AND (old_creator_handle IS NULL OR creator_consumed)
    AND NEW.auth_id='erased:'||OLD.id::text AND NEW.email='deleted-'||OLD.id::text||'@erased.invalid';
   IF NOT FOUND THEN RAISE EXCEPTION 'HANDLE_ERASURE_REQUIRED'; END IF;
   DELETE FROM private.handle_surface_consents WHERE user_id=OLD.id;
   DELETE FROM private.handle_backfill_conflicts WHERE user_id=OLD.id;
   IF OLD.handle IS NOT NULL THEN PERFORM private.ah722_retire(OLD.handle); END IF;
   NEW.handle:=NULL; NEW.handle_set_at:=NULL; NEW.handle_public_consent_at:=NULL;
   RETURN NEW;
  END IF;
  IF NEW.auth_id IS DISTINCT FROM OLD.auth_id OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
   RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION'; END IF;
  IF (NEW.handle,NEW.handle_set_at,NEW.handle_public_consent_at) IS NOT DISTINCT FROM
     (OLD.handle,OLD.handle_set_at,OLD.handle_public_consent_at) THEN RETURN NEW; END IF;
  IF OLD.handle IS NULL AND NEW.handle_set_at IS NOT NULL AND NEW.handle_public_consent_at IS NULL
   AND NEW.deleted_at IS NULL AND EXISTS(SELECT FROM private.handle_registry r JOIN private.handle_runtime_state s ON s.id
    WHERE r.owner_user_id=OLD.id AND r.handle=NEW.handle AND r.kind='canonical' AND s.assignment_enabled AND s.phase='enforced')
   THEN RETURN NEW; END IF;
 ELSIF TG_OP='DELETE' AND OLD.handle IS NULL AND NOT EXISTS(SELECT FROM private.handle_legacy_bindings WHERE user_id=OLD.id)
 THEN RETURN OLD;
 END IF;
 RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION';
END $fn$;
CREATE TRIGGER ah722_user_delete BEFORE DELETE ON public.users FOR EACH ROW EXECUTE FUNCTION private.guard_prepared_user_handle_fields();

CREATE FUNCTION private.ah722_visible(uid uuid,s text,h text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT FROM public.users u WHERE u.id=uid AND u.deleted_at IS NULL AND (
 EXISTS(SELECT FROM private.handle_legacy_bindings b WHERE b.user_id=uid AND b.surface=s AND b.handle=h)
 OR (u.handle=h AND EXISTS(SELECT FROM private.handle_surface_consents c
 JOIN private.handle_registry r ON r.owner_user_id=c.user_id AND r.handle=c.handle AND r.kind='canonical'
 JOIN private.handle_runtime_state st ON st.id AND st.phase='enforced' AND st.publication_enabled
 WHERE c.user_id=uid AND c.surface=s AND c.handle=h AND c.revoked_at IS NULL))))
$fn$;
CREATE VIEW private.ah722_cinema_profiles WITH (security_barrier=true) AS
 SELECT * FROM public.cinema_profiles WHERE private.ah722_visible(user_id,'cinema_profiles',username);
CREATE VIEW private.ah722_music_creator_profiles WITH (security_barrier=true) AS
 SELECT * FROM public.music_creator_profiles WHERE private.ah722_visible(user_id,'music_creator_profiles',handle);
CREATE VIEW private.ah722_music_collaboration_profiles WITH (security_barrier=true) AS
 SELECT * FROM public.music_collaboration_profiles WHERE private.ah722_visible(user_id,'music_collaboration_profiles',handle);
REVOKE ALL ON private.ah722_cinema_profiles,private.ah722_music_creator_profiles,private.ah722_music_collaboration_profiles
 FROM PUBLIC,anon,authenticated,service_role;

-- BEFORE INSERT also runs on the insert side of a music upsert. Match the locked
-- physical row as well as the binding. A recreated row has no such evidence.
CREATE FUNCTION private.ah722_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
 s text:=TG_TABLE_NAME; k text:=CASE WHEN s='cinema_profiles' THEN 'username' ELSE 'handle' END;
 h text:=to_jsonb(NEW)->>k; prior text:=to_jsonb(OLD)->>k;
 uid uuid:=coalesce(NEW.user_id,OLD.user_id); owned text; live boolean; same_row boolean; erasing boolean:=false;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'HANDLE_FRESH_SNAPSHOT_REQUIRED'; END IF;
 IF TG_OP='UPDATE' AND OLD.user_id<>NEW.user_id THEN RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION'; END IF;
 SELECT publication_enabled AND phase='enforced' INTO STRICT live FROM private.handle_runtime_state WHERE id FOR SHARE;
 SELECT handle INTO owned FROM public.users WHERE id=uid AND deleted_at IS NULL FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION'; END IF;
 IF TG_OP='UPDATE' AND s='music_creator_profiles' THEN
  UPDATE private.handle_erasure_authorizations SET creator_consumed=true
   WHERE user_id=uid AND txid=pg_current_xact_id() AND old_creator_handle=prior AND authorized_placeholder=h
    AND NOT creator_consumed AND NOT users_consumed AND NEW.display_name='Deleted creator';
  erasing:=FOUND;
 END IF;
 IF TG_OP<>'DELETE' AND NOT erasing THEN
  IF EXISTS(SELECT FROM private.handle_legacy_bindings WHERE surface=s AND user_id=uid AND handle=h FOR SHARE) THEN
   EXECUTE format('SELECT true FROM public.%I WHERE user_id=$1 AND %I=$2 FOR SHARE',s,k) INTO same_row USING uid,h;
   IF same_row AND (TG_OP='INSERT' OR prior=h) THEN RETURN NEW; END IF;
  END IF;
  IF NOT live THEN RAISE EXCEPTION 'HANDLE_PUBLICATION_DISABLED'; END IF;
  IF owned IS NULL OR h IS DISTINCT FROM owned THEN RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION'; END IF;
  IF NOT private.ah722_visible(uid,s,h) THEN RAISE EXCEPTION 'HANDLE_PUBLIC_CONSENT_REQUIRED'; END IF;
 END IF;
 IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND prior IS DISTINCT FROM h) THEN
  PERFORM private.ah722_lock(prior);
  DELETE FROM private.handle_backfill_conflicts WHERE surface=s AND user_id=uid AND handle=prior;
  DELETE FROM private.handle_legacy_bindings WHERE surface=s AND user_id=uid AND handle=prior;
  IF FOUND THEN PERFORM private.ah722_retire(prior); END IF;
  IF s='music_creator_profiles' THEN
   DELETE FROM public.push_outbox WHERE music_path='/music/creators/'||prior;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $fn$;
FOREACH surface_name IN ARRAY ARRAY['cinema_profiles','music_creator_profiles','music_collaboration_profiles'] LOOP
 EXECUTE format('CREATE TRIGGER ah722_profile BEFORE INSERT OR UPDATE OR DELETE ON public.%I
 FOR EACH ROW EXECUTE FUNCTION private.ah722_profile()',surface_name);
END LOOP;

-- Reserve the exact transition inside erase_account's existing exception block.
-- A reference refusal rolls the authorization and all retirements back together.
CREATE FUNCTION private.ah722_begin_erasure(uid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE old_h text; placeholder text; spelling text;
BEGIN
 PERFORM 1 FROM private.handle_runtime_state WHERE id FOR SHARE;
 SELECT handle INTO old_h FROM public.music_creator_profiles WHERE user_id=uid FOR UPDATE;
 FOR spelling IN SELECT handle FROM private.handle_legacy_bindings WHERE user_id=uid
 UNION SELECT handle FROM public.users WHERE id=uid AND handle IS NOT NULL ORDER BY 1 LOOP
  PERFORM private.ah722_lock(spelling);
 END LOOP;
 IF old_h IS NOT NULL THEN
  placeholder:='erased_'||left(replace(gen_random_uuid()::text,'-',''),23);
  PERFORM private.ah722_lock(placeholder);
  IF EXISTS(SELECT FROM private.handle_registry WHERE handle=placeholder) OR private.is_handle_retired(placeholder)
    THEN RAISE EXCEPTION 'HANDLE_INVALID_OR_UNAVAILABLE'; END IF;
 END IF;
 INSERT INTO private.handle_erasure_authorizations(user_id,old_users_handle,old_creator_handle,authorized_placeholder)
 SELECT id,handle,old_h,placeholder FROM public.users WHERE id=uid AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'HANDLE_ERASURE_REQUIRED'; END IF;
END $fn$;
CREATE FUNCTION private.ah722_finish_erasure(uid uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 DELETE FROM private.handle_erasure_authorizations WHERE user_id=uid AND txid=pg_current_xact_id()
 AND users_consumed AND (old_creator_handle IS NULL OR creator_consumed);
 IF NOT FOUND OR EXISTS(SELECT FROM private.handle_legacy_bindings WHERE user_id=uid)
 OR EXISTS(SELECT FROM private.handle_registry WHERE owner_user_id=uid)
 THEN RAISE EXCEPTION 'HANDLE_ERASURE_INCOMPLETE'; END IF;
END $fn$;
CREATE OR REPLACE FUNCTION public.read_own_handle_state(p_auth_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_result JSONB;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- STABLE keeps all reads on the calling statement's snapshot.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    SELECT jsonb_build_object(
        'ok', true, 'phase', v_state.phase,
        'handle', CASE WHEN v_state.phase <> 'prepared' THEN u.handle END,
        'surfaces', (
            SELECT jsonb_object_agg(s.key, jsonb_build_object(
                'profile_handle', CASE WHEN v_state.phase <> 'prepared' THEN s.spelling END,
                'consented', v_state.phase <> 'prepared' AND u.handle IS NOT NULL AND EXISTS (
                    SELECT 1 FROM private.handle_surface_consents c
                    JOIN private.handle_registry r ON r.handle = c.handle
                     AND r.kind = 'canonical' AND r.owner_user_id = c.user_id
                    WHERE c.user_id = u.id AND c.surface = s.key || '_profiles'
                      AND c.handle = u.handle AND c.revoked_at IS NULL
                )
            ))
            FROM (VALUES ('cinema', cp.username), ('music_creator', mp.handle),
                         ('music_collaboration', mc.handle)) AS s(key, spelling)
        )
    ) INTO v_result
    FROM public.users u
    LEFT JOIN public.cinema_profiles cp ON cp.user_id = u.id
    LEFT JOIN public.music_creator_profiles mp ON mp.user_id = u.id
    LEFT JOIN public.music_collaboration_profiles mc ON mc.user_id = u.id
    WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.read_own_handle_state(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.read_own_handle_state(text) TO service_role;
COMMENT ON FUNCTION public.read_own_handle_state(text) IS 'veyrnox:migration:0722_account_handle_activation';

CREATE OR REPLACE FUNCTION public.claim_own_generated_handle(p_auth_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_user UUID;
    v_handle TEXT;
    stem TEXT;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- Global order: runtime, live account, canonical registry, surface consent.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id FOR SHARE;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    SELECT id, handle INTO v_user, v_handle FROM public.users
     WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_state.phase <> 'enforced' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLICATION_DISABLED');
    END IF;
    IF current_setting('transaction_isolation')<>'read committed' THEN
        RAISE EXCEPTION 'HANDLE_FRESH_SNAPSHOT_REQUIRED';
    END IF;
    IF v_handle IS NOT NULL THEN
        IF NOT EXISTS(SELECT FROM private.handle_registry WHERE handle=v_handle AND kind='canonical'
                      AND owner_user_id=v_user FOR SHARE) THEN RAISE EXCEPTION 'HANDLE_REGISTRY_INVALID'; END IF;
        RETURN public.read_own_handle_state(p_auth_id);
    END IF;
    SELECT private.normalize_handle_stem(private.extract_safe_profile_name(raw_user_meta_data))
      INTO stem FROM auth.users WHERE id=p_auth_id::uuid;
    stem:=coalesce(stem,'member');
    FOR attempt IN 1..10 LOOP
        v_handle:=(CASE WHEN attempt<=8 THEN stem ELSE 'member' END)||'_'||private.generate_handle_suffix(6);
        PERFORM private.ah722_lock(v_handle);
        IF private.is_protected_handle(v_handle) OR EXISTS(SELECT FROM private.reserved_handles WHERE normalized=v_handle)
           OR private.is_handle_retired(v_handle) THEN CONTINUE; END IF;
        INSERT INTO private.handle_registry(handle,kind,owner_user_id) VALUES(v_handle,'canonical',v_user)
         ON CONFLICT ON CONSTRAINT handle_registry_pkey DO NOTHING;
        IF FOUND THEN
            UPDATE public.users SET handle=v_handle,handle_set_at=clock_timestamp()
             WHERE id=v_user AND deleted_at IS NULL AND handle IS NULL;
            IF NOT FOUND THEN RAISE EXCEPTION 'HANDLE_OWNERSHIP_VIOLATION'; END IF;
            RETURN public.read_own_handle_state(p_auth_id);
        END IF;
    END LOOP;
    RAISE EXCEPTION 'HANDLE_INVALID_OR_UNAVAILABLE';
END;
$$;
REVOKE ALL ON FUNCTION public.claim_own_generated_handle(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_own_generated_handle(text) TO service_role;
COMMENT ON FUNCTION public.claim_own_generated_handle(text) IS 'veyrnox:migration:0722_account_handle_activation';

CREATE OR REPLACE FUNCTION public.grant_handle_public_consent(p_auth_id TEXT, p_surface TEXT, p_expected_handle TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_state private.handle_runtime_state%ROWTYPE;
    v_user UUID;
    v_handle TEXT;
    v_time TIMESTAMPTZ;
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR p_surface IS NULL OR p_surface NOT IN ('cinema', 'music_creator', 'music_collaboration')
       OR p_expected_handle IS NULL OR p_expected_handle !~ '^[a-z][a-z0-9_]{2,29}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUTS');
    END IF;
    -- Global order: runtime, live account, canonical registry, surface consent.
    SELECT * INTO v_state FROM private.handle_runtime_state WHERE id FOR SHARE;
    IF NOT FOUND OR NOT COALESCE(
        (v_state.phase = 'enforced' AND v_state.assignment_enabled AND v_state.publication_enabled)
        OR (v_state.phase IN ('prepared','downgraded') AND NOT v_state.assignment_enabled AND NOT v_state.publication_enabled),
        false
    ) THEN
        RAISE EXCEPTION 'HANDLE_RUNTIME_STATE_INVALID' USING ERRCODE = '55000';
    END IF;
    SELECT id, handle INTO v_user, v_handle FROM public.users
     WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    END IF;
    IF v_state.phase <> 'enforced' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PUBLICATION_DISABLED');
    END IF;

    IF v_handle IS DISTINCT FROM p_expected_handle THEN
        RETURN jsonb_build_object('ok', false, 'code', 'HANDLE_MISMATCH');
    END IF;
    PERFORM 1 FROM private.handle_registry
     WHERE handle = v_handle AND owner_user_id = v_user AND kind = 'canonical' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'HANDLE_REGISTRY_INVALID' USING ERRCODE = '55000';
    END IF;
    INSERT INTO private.handle_surface_consents AS prior
        (user_id, surface, handle, consented_at, revoked_at)
    VALUES (v_user, p_surface || '_profiles', v_handle, clock_timestamp(), NULL)
    ON CONFLICT (user_id, surface) DO UPDATE
        SET handle = EXCLUDED.handle, revoked_at = NULL,
            consented_at = CASE WHEN prior.handle = EXCLUDED.handle AND prior.revoked_at IS NULL
                                THEN prior.consented_at ELSE EXCLUDED.consented_at END
    RETURNING consented_at INTO v_time;
    RETURN jsonb_build_object('ok', true, 'surface', p_surface, 'handle', v_handle,
                              'consented_at', to_char(v_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
END;
$$;
REVOKE ALL ON FUNCTION public.grant_handle_public_consent(text,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.grant_handle_public_consent(text,text,text) TO service_role;
COMMENT ON FUNCTION public.grant_handle_public_consent(text,text,text) IS 'veyrnox:migration:0722_account_handle_activation';

-- Only rewrite pinned predecessors, retaining their existing signatures, ACLs,
-- eligibility filters and response shapes. Never expose these private views directly.
FOR fn IN SELECT oid,proname,pg_get_functiondef(oid) AS ddl FROM pg_proc
 WHERE pronamespace IN ('private'::regnamespace,'public'::regnamespace) AND proname=ANY(readers) LOOP
 ddl_text:=fn.ddl;
 IF fn.proname='music_erase_account' THEN
  ddl_text:=replace(ddl_text,$old$'erased_'||left(replace(gen_random_uuid()::text,'-',''),23)$old$,
   '(SELECT authorized_placeholder FROM private.handle_erasure_authorizations WHERE user_id=p_user_id AND txid=pg_current_xact_id())');
 ELSIF fn.proname='erase_account' THEN
  ddl_text:=replace(ddl_text,'PERFORM private.music_erase_account(v_user.id);',
   'PERFORM private.ah722_begin_erasure(v_user.id); PERFORM private.music_erase_account(v_user.id);');
  ddl_text:=replace(ddl_text,'EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN',
   'PERFORM private.ah722_finish_erasure(v_user.id); EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN');
 ELSIF fn.proname='read_privacy_export_page_without_voice' THEN
  -- Keep the owner's own data export complete. Filter only third-party identities.
  ddl_text:=replace(ddl_text,'LEFT JOIN public.cinema_profiles','LEFT JOIN private.ah722_cinema_profiles');
 ELSIF fn.proname='push_claim_batch' THEN
  ddl_text:=replace(ddl_text,$old$o.state='pending'$old$,$new$o.state='pending'
   AND (o.music_path IS NULL OR o.music_path NOT LIKE '/music/creators/%' OR EXISTS(
    SELECT FROM private.ah722_music_creator_profiles cp WHERE '/music/creators/'||cp.handle=o.music_path))$new$);
 ELSE
  FOREACH surface_name IN ARRAY ARRAY['cinema_profiles','music_creator_profiles','music_collaboration_profiles'] LOOP
   ddl_text:=replace(ddl_text,'public.'||surface_name,'private.ah722_'||surface_name);
  END LOOP;
 END IF;
 IF ddl_text=fn.ddl THEN RAISE EXCEPTION '0722 reader mismatch %',fn.proname; END IF;
 EXECUTE ddl_text;
END LOOP;
REVOKE ALL ON FUNCTION private.ah722_lock(text),private.ah722_retire(text),private.ah722_visible(uuid,text,text),
 private.ah722_begin_erasure(uuid),private.ah722_finish_erasure(uuid),private.ah722_profile()
 FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.handle_runtime_state SET phase='enforced',assignment_enabled=true,publication_enabled=true,updated_at=clock_timestamp()
 WHERE id AND phase='prepared';
IF NOT FOUND THEN RAISE EXCEPTION '0722 phase drift'; END IF;
END $migration$;

-- Verify the installed catalog before allowing the transaction to commit.
DO $migration$
DECLARE
 phase_now text; fingerprint text; surface_name text; ddl_text text; fn record;
 readers text[]:=ARRAY[
 'erase_account','music_erase_account','push_claim_batch','push_enqueue_music_events',
 'list_cinema_discovery','list_cinema_watch_resume','list_public_cinema_titles','list_public_cinema_titles_page',
 'read_public_cinema_profile','read_public_cinema_title','read_cinema_comments','list_blocked_cinema_users',
 'music_best_of_playlists','music_invite_workspace','music_list_profile_albums','music_list_profile_albums_for_viewer',
 'music_patch_album','music_public_rails','music_read_collaboration','music_read_public_album',
 'music_read_public_profile','music_read_song_publication','music_resolve_publication','music_set_creator_follow',
 'music_social_summary','read_privacy_export_page_without_voice'];
BEGIN
 IF current_user IN ('anon','authenticated','service_role') OR NOT EXISTS(
  SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
 THEN RAISE EXCEPTION '0722 trusted owner required'; END IF;
 SELECT phase INTO STRICT phase_now FROM private.handle_runtime_state
 WHERE id AND assignment_enabled=(phase='enforced') AND publication_enabled=(phase='enforced') FOR UPDATE;
 -- Pin the complete selected surface, including overloads, triggers, view
 -- definitions, effective role grants, private constraints and forced RLS.
 WITH rel AS (
 SELECT c.* FROM pg_class c WHERE c.relnamespace='private'::regnamespace AND
 (c.relname IN ('handle_runtime_state','handle_registry','handle_legacy_bindings','handle_backfill_conflicts',
 'handle_surface_consents','handle_erasure_authorizations','retired_handle_keys','retired_handles','reserved_handles')
 OR starts_with(c.relname,'ah722_') AND c.relkind='v')
 ), funcs AS (
 SELECT p.* FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'private'::regnamespace)
 AND (p.proname=ANY(readers) OR starts_with(p.proname,'ah722_') OR p.proname IN (
 'read_own_handle_state','claim_own_generated_handle','grant_handle_public_consent','revoke_handle_public_consent',
 'handle_csprng_bytes','handle_hmac_sha256','generate_handle_suffix','is_protected_handle','normalize_handle_stem',
 'extract_safe_profile_name','is_handle_retired','guard_prepared_user_handle_fields'))
 ), entries AS (
 SELECT pg_get_functiondef(p.oid)||':'||(p.proowner=current_user::regrole)||':'||
 coalesce((SELECT string_agg(a.grantee::regrole::text||a.is_grantable::text,',' ORDER BY a.grantee::regrole::text COLLATE "C")
 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner),'') AS item FROM funcs p
 UNION ALL SELECT relname||':'||relrowsecurity||':'||relforcerowsecurity||':'||(relowner=current_user::regrole)
 ||':'||coalesce(pg_get_viewdef(oid),'')||':'||coalesce(reloptions::text,'') FROM rel
 UNION ALL SELECT r.relname||':'||a.grantee::regrole::text||':'||a.privilege_type||':'||a.is_grantable FROM rel r
 CROSS JOIN LATERAL aclexplode(r.relacl) a WHERE a.grantee<>r.relowner
 UNION ALL SELECT relname||':'||attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull||':'||coalesce(pg_get_expr(adbin,adrelid),'')
 FROM rel JOIN pg_attribute a ON a.attrelid=rel.oid LEFT JOIN pg_attrdef x ON x.adrelid=rel.oid AND x.adnum=a.attnum
 WHERE attnum>0 AND NOT attisdropped
 UNION ALL SELECT conname||':'||pg_get_constraintdef(oid)||':'||convalidated FROM pg_constraint
 WHERE conrelid IN (SELECT oid FROM rel) OR conrelid='public.users'::regclass AND conname='users_handle_format_check'
 UNION ALL SELECT pg_get_indexdef(indexrelid)||':'||indisvalid FROM pg_index
 WHERE indrelid IN (SELECT oid FROM rel) OR indexrelid=to_regclass('public.users_handle_unique_idx')
 UNION ALL SELECT pg_get_triggerdef(oid)||':'||tgenabled::text FROM pg_trigger WHERE NOT tgisinternal AND
 (tgrelid IN (SELECT oid FROM rel) OR tgrelid IN ('public.cinema_profiles'::regclass,'public.music_creator_profiles'::regclass,
 'public.music_collaboration_profiles'::regclass) OR tgrelid='public.users'::regclass AND tgname IN ('users_guard_prepared_handle_fields','ah722_user_delete'))
 UNION ALL SELECT c.relname||':'||a.attname||':'||a.attacl::text FROM pg_attribute a JOIN rel c ON c.oid=a.attrelid WHERE a.attacl IS NOT NULL
 UNION ALL SELECT polname FROM pg_policy WHERE polrelid IN (SELECT oid FROM rel)
 UNION ALL SELECT normalized||':'||category FROM private.reserved_handles
 )
 SELECT encode(sha256(convert_to(string_agg(item,E'\n' ORDER BY item COLLATE "C"),'UTF8')),'hex') INTO fingerprint FROM entries;
 IF fingerprint IS DISTINCT FROM (CASE WHEN phase_now='prepared' THEN 'fd671a82695042f20cbb76b0364f9fe22150460775efa8d50960a0796141564c' ELSE '64b2618d918b98b6b3bcbed704b30730ac85863735e8c5ee6a8c73ecfc57f16b' END)
 THEN RAISE EXCEPTION '0722 definition drift %',fingerprint; END IF;
 IF (SELECT count(*) FROM private.retired_handle_keys WHERE is_active)<>1
 OR (SELECT max(key_version)<>count(*) FROM private.retired_handle_keys)
 OR EXISTS(SELECT FROM private.retired_handle_keys WHERE octet_length(private.handle_hmac_sha256('probe',secret_key)) IS DISTINCT FROM 32)
 OR EXISTS(SELECT FROM private.retired_handles t LEFT JOIN private.retired_handle_keys k USING(key_version) WHERE k.key_version IS NULL)
 THEN RAISE EXCEPTION '0722 retirement key unavailable'; END IF;

END $migration$;
COMMIT;
