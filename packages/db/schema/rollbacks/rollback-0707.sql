-- Rollback for packages/db/schema/supabase/0707_user_public_handles.sql
-- Non-destructive & provenance-guarded: verifies 0707 ownership markers before disabling
-- new handle writes/public consent RPC and restoring exact predecessor 0422/0659/0649 functions.
-- Preserves private.handle_registry reservations, private.handle_legacy_bindings,
-- private.retired_handles tombstones, private.retired_handle_keys, and all existing Cinema/Music links.
BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
    v_self CONSTANT TEXT := 'veyrnox:migration:0707_user_public_handles';
    v_fn TEXT;
    v_oid OID;
BEGIN
    FOREACH v_fn IN ARRAY ARRAY[
        'public.provision_user(text,text)',
        'public.erase_account(text,text)',
        'private.music_erase_account(uuid)',
        'public.grant_handle_public_consent(text,text,text)'
    ] LOOP
        v_oid := to_regprocedure(v_fn);
        IF v_oid IS NULL OR obj_description(v_oid, 'pg_proc') IS DISTINCT FROM v_self THEN
            RAISE EXCEPTION 'ROLLBACK_OWNERSHIP_MISMATCH: % missing or unexpected marker %',
                v_fn, coalesce(obj_description(v_oid, 'pg_proc'), '<none>');
        END IF;
    END LOOP;
END $$;

-- 1. Disable 0707 write-enforcement triggers (preserve all registry & retired_handles data).
DROP TRIGGER IF EXISTS users_enforce_handle_write ON public.users;
DROP TRIGGER IF EXISTS cinema_profiles_enforce_handle_write ON public.cinema_profiles;
DROP TRIGGER IF EXISTS music_creator_profiles_enforce_handle_write ON public.music_creator_profiles;
DROP TRIGGER IF EXISTS music_collaboration_profiles_enforce_handle_write ON public.music_collaboration_profiles;

-- 2. Revoke EXECUTE on 0707 consent RPC.
REVOKE ALL ON FUNCTION public.grant_handle_public_consent(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- 3. Restore exact 0422 public.provision_user(TEXT, TEXT).
CREATE OR REPLACE FUNCTION public.provision_user(p_auth_id TEXT, p_email TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_email TEXT;
BEGIN
    SELECT u.id, u.email INTO v_user_id, v_email FROM public.users u WHERE u.auth_id = p_auth_id;
    IF NOT FOUND OR v_email IS DISTINCT FROM p_email THEN
        INSERT INTO public.users (auth_id, email)
        VALUES (p_auth_id, p_email)
        ON CONFLICT (auth_id) DO UPDATE SET email = EXCLUDED.email
        RETURNING id INTO v_user_id;
    END IF;

    INSERT INTO public.credit_balances (user_id, balance)
    VALUES (v_user_id, 0)
    ON CONFLICT (user_id) DO NOTHING;

    RETURN v_user_id;
END $$;
REVOKE ALL ON FUNCTION public.provision_user(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_user(TEXT, TEXT) TO service_role;
COMMENT ON FUNCTION public.provision_user(TEXT, TEXT) IS NULL;

-- 4. Restore exact 0659 auth triggers.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_tables
        WHERE schemaname = 'auth' AND tablename = 'users'
    ) THEN
        RETURN;
    END IF;

    EXECUTE $fn$
        CREATE OR REPLACE FUNCTION public.handle_auth_user_created()
        RETURNS TRIGGER
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = ''
        AS $body$
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            PERFORM public.provision_user(NEW.id::text, NEW.email);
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
        BEGIN
            IF COALESCE(NEW.is_anonymous, false) OR NEW.email IS NULL THEN RETURN NEW; END IF;
            PERFORM public.provision_user(NEW.id::text, NEW.email);
            RETURN NEW;
        END $body$;
    $fn$;

    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_created() FROM PUBLIC, anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_auth_user_confirmed() FROM PUBLIC, anon, authenticated';
    EXECUTE 'COMMENT ON FUNCTION public.handle_auth_user_created() IS NULL';
    EXECUTE 'COMMENT ON FUNCTION public.handle_auth_user_confirmed() IS NULL';
END $$;

-- 5. Restore exact 0649 private.music_erase_account and public.erase_account.
CREATE OR REPLACE FUNCTION private.music_erase_account(p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  -- Public first: nothing of theirs keeps resolving.
  UPDATE public.music_publications SET status='unpublished',unpublished_at=now(),updated_at=now()
   WHERE user_id=p_user_id AND status='published';
  DELETE FROM public.music_share_links WHERE user_id=p_user_id;
  DELETE FROM public.music_creator_follows WHERE creator_user_id=p_user_id;
  UPDATE public.music_creator_profiles
     SET handle='erased_'||left(replace(gen_random_uuid()::text,'-',''),23),display_name='Deleted creator'
   WHERE user_id=p_user_id;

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
COMMENT ON FUNCTION private.music_erase_account(UUID) IS NULL;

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
               deleted_at = now(),
               updated_at = now()
         WHERE id = v_user.id;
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
COMMENT ON FUNCTION public.erase_account(TEXT, TEXT) IS NULL;

COMMIT;
