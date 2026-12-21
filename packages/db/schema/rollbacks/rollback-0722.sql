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

IF phase_now='prepared' THEN RAISE EXCEPTION '0722 not installed'; END IF;
IF phase_now='downgraded' THEN RETURN; END IF;
UPDATE private.handle_runtime_state SET phase='downgraded',assignment_enabled=false,publication_enabled=false,updated_at=clock_timestamp()
 WHERE id AND phase='enforced';
IF NOT FOUND THEN RAISE EXCEPTION '0722 phase drift'; END IF;
END $migration$;
COMMIT;
