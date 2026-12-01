-- 0649: deleting an account erases its Music content (ADR-0111 amendment 4).
--
-- Replaces the refusal added by 0490. Files and words go; a row that money,
-- download or lineage records point at stays, with nothing of the person in it.
-- An open report on their song, album or comment now holds the account.
-- The comment, follow, history, video, voice and other rows that earlier
-- triggers on users.deleted_at already remove are not repeated here.
-- erase_account is 0347's body with the Music call and the dispatch payload added. No ledger write.
-- generation_in_progress now includes SUCCEEDED (finished, not stored yet); the stuck-job sweep clears it.
--
-- Idempotent: OR REPLACE, DROP IF EXISTS, explicit revokes.

BEGIN;

-- The eraser looks these up by workspace alone, which no existing index leads with
-- (the one on invitations covers pending rows only).
CREATE INDEX IF NOT EXISTS music_workspace_invitations_workspace_idx ON public.music_workspace_invitations(workspace_id);
CREATE INDEX IF NOT EXISTS music_workspace_moves_destination_idx ON public.music_workspace_moves(destination_workspace_id);
CREATE INDEX IF NOT EXISTS music_songs_workspace_only_idx ON public.music_songs(workspace_id);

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

CREATE OR REPLACE FUNCTION private.account_deletion_blockers(p_user_id UUID,p_auth_id TEXT)
RETURNS TEXT[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_blockers TEXT[]; v_auth UUID; v_ref RECORD; v_music_present BOOLEAN; BEGIN
  v_blockers:=ARRAY[]::TEXT[];
  BEGIN v_auth:=p_auth_id::UUID; EXCEPTION WHEN invalid_text_representation THEN v_auth:=NULL; END;
  IF EXISTS(SELECT 1 FROM public.users u WHERE u.id=p_user_id AND u.frozen_at IS NOT NULL) THEN v_blockers:=array_append(v_blockers,'account_frozen'); END IF;
  IF EXISTS(SELECT 1 FROM public.evidence_holds h JOIN public.jobs j ON j.id=h.job_id WHERE j.user_id=p_user_id AND h.released_at IS NULL)
     OR EXISTS(SELECT 1 FROM public.assets a JOIN public.jobs j ON j.id=a.job_id WHERE j.user_id=p_user_id AND a.held_at IS NOT NULL) THEN v_blockers:=array_append(v_blockers,'account_on_hold'); END IF;
  IF EXISTS(SELECT 1 FROM public.credit_subscriptions s WHERE s.user_id=p_user_id AND s.status IN('active','past_due'))
     OR EXISTS(SELECT 1 FROM public.social_publish_subscriptions s WHERE s.user_id=p_user_id AND s.status IN('active','past_due')) THEN v_blockers:=array_append(v_blockers,'active_subscription'); END IF;
  IF EXISTS(SELECT 1 FROM public.jobs j WHERE j.user_id=p_user_id AND j.state IN('DEBITED','SUBMITTED','FAILOVER','SUCCEEDED')) THEN v_blockers:=array_append(v_blockers,'generation_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.top_ups t WHERE t.user_id=p_user_id AND t.status='pending' AND t.created_at>now()-interval '2 hours') THEN v_blockers:=array_append(v_blockers,'top_up_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.cinema_content c WHERE c.creator_id=p_user_id)
     OR EXISTS(SELECT 1 FROM public.cinema_uploads c WHERE c.creator_id=p_user_id AND c.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'cinema_content_present'); END IF;
  IF v_auth IS NOT NULL AND EXISTS(SELECT 1 FROM public.projects p WHERE p.owner_id=v_auth AND p.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'projects_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.social_brands b JOIN public.social_brand_members m ON m.brand_id=b.id WHERE b.owner_user_id=p_user_id AND m.user_id<>p_user_id) THEN v_blockers:=array_append(v_blockers,'publish_team_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.voice_profiles v WHERE v.user_id=p_user_id AND v.status<>'revoked') THEN v_blockers:=array_append(v_blockers,'voice_profile_present'); END IF;
  -- An open report on their song, album or comment stops deletion. It is its own code: other
  -- features (privacy export, check-in) refuse on account_on_hold and must not refuse on this.
  IF (
       EXISTS(SELECT 1 FROM public.music_song_reports r JOIN public.music_publications p ON p.id=r.publication_id
               WHERE p.user_id=p_user_id AND r.status='open')
    OR EXISTS(SELECT 1 FROM public.music_album_reports r JOIN public.music_albums a ON a.id=r.album_id
               WHERE a.user_id=p_user_id AND r.status='open')
    OR EXISTS(SELECT 1 FROM public.music_comment_reports r JOIN public.music_comments m ON m.id=r.comment_id
               WHERE m.author_id=p_user_id AND r.status='open')) THEN
    v_blockers:=array_append(v_blockers,'open_report');
  END IF;
  -- Fail closed: a Music table that private.music_erase_account does not know about refuses the account.
  -- A new one is added to this list only together with what the eraser does with it.
  FOR v_ref IN SELECT c.conrelid,a.attname FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class r ON r.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace
      JOIN LATERAL unnest(c.conkey) k(attnum) ON true JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
      WHERE c.contype='f' AND c.confrelid='public.users'::regclass AND n.nspname='public' AND r.relname LIKE 'music!_%' ESCAPE '!'
      AND r.relname NOT LIKE 'music!_video!_%' ESCAPE '!'
      AND r.relname NOT IN(
        'music_actors','music_album_items','music_album_mutations','music_album_reports','music_albums',
        'music_collaboration_profiles','music_comment_mutations','music_comment_reports','music_comments',
        'music_creator_follows','music_creator_profiles','music_daily_allowance_claims',
        'music_daily_allowance_reservations','music_download_claims','music_download_periods',
        'music_export_attempts','music_export_quotes','music_generation_candidates',
        'music_generation_quotes','music_generation_requests','music_hooks','music_inspiration_requests',
        'music_listen_history','music_lyric_drafts','music_mixdown_reservations','music_play_listens',
        'music_playlist_mutations','music_playlists','music_prompt_specs','music_publication_attestations',
        'music_publications','music_reference_links','music_remix_sources','music_replace_take_commits',
        'music_reuse_draft_receipts','music_rights_attestations','music_share_links',
        'music_social_mutations','music_song_covers','music_song_feedback','music_song_reactions',
        'music_song_reports','music_song_versions','music_songs','music_source_assets','music_stem_quotes',
        'music_stem_requests','music_supplier_tracks','music_target_stem_assets','music_target_stem_quotes',
        'music_target_stem_requests','music_track_add_quotes','music_track_add_requests','music_user_blocks',
        'music_version_operation_receipts','music_version_sources','music_voice_events',
        'music_voice_profiles','music_voice_receipts','music_workspace_invitations',
        'music_workspace_members','music_workspace_moves','music_workspaces')
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I=$1)',v_ref.conrelid::REGCLASS,v_ref.attname) INTO v_music_present USING p_user_id;
    IF v_music_present THEN v_blockers:=array_append(v_blockers,'music_content_present'); EXIT; END IF;
  END LOOP;
  RETURN v_blockers;
END $$;
REVOKE ALL ON FUNCTION private.account_deletion_blockers(UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

-- A writer that looked the person up before the erasure committed must not add their words after it.
-- FOR KEY SHARE waits for erase_account's row lock and then reads the tombstone.
CREATE OR REPLACE FUNCTION private.music_refuse_erased_owner()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_column TEXT; v_deleted TIMESTAMPTZ;
BEGIN
  FOREACH v_column IN ARRAY TG_ARGV LOOP
    SELECT u.deleted_at INTO v_deleted FROM public.users u
     WHERE u.id=(to_jsonb(NEW)->>v_column)::UUID FOR KEY SHARE;
    IF v_deleted IS NOT NULL THEN
      RAISE EXCEPTION 'account erased' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_refuse_erased_owner() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_collaboration_profiles;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_collaboration_profiles
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_creator_profiles;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_creator_profiles
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_lyric_drafts;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_lyric_drafts
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_prompt_specs;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_prompt_specs
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_playlists;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_playlists
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_albums;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_albums
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_song_feedback;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_song_feedback
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_share_links;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_share_links
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_source_assets;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_source_assets
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_reuse_draft_receipts;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_reuse_draft_receipts
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_workspaces;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_workspaces
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_workspace_members;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_workspace_members
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('user_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_workspace_invitations;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_workspace_invitations
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('inviter_id','invitee_id');
DROP TRIGGER IF EXISTS music_refuse_erased_owner ON public.music_creator_follows;
CREATE TRIGGER music_refuse_erased_owner BEFORE INSERT ON public.music_creator_follows
  FOR EACH ROW EXECUTE FUNCTION private.music_refuse_erased_owner('creator_user_id');

-- A report and an erasure of the person reported run one after the other: the report holds the
-- owner's row until it commits, so the erasure then sees it; a report after the erasure is refused.
CREATE OR REPLACE FUNCTION private.music_report_locks_owner()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_row JSONB := to_jsonb(NEW); v_owner UUID; v_deleted TIMESTAMPTZ;
BEGIN
  IF TG_TABLE_NAME='music_song_reports' THEN
    SELECT p.user_id INTO v_owner FROM public.music_publications p WHERE p.id=(v_row->>'publication_id')::UUID;
  ELSIF TG_TABLE_NAME='music_album_reports' THEN
    SELECT a.user_id INTO v_owner FROM public.music_albums a WHERE a.id=(v_row->>'album_id')::UUID;
  ELSE
    SELECT m.author_id INTO v_owner FROM public.music_comments m WHERE m.id=(v_row->>'comment_id')::UUID;
  END IF;
  SELECT u.deleted_at INTO v_deleted FROM public.users u WHERE u.id=v_owner FOR KEY SHARE;
  IF v_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'reported account erased' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_report_locks_owner() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS music_report_locks_owner ON public.music_song_reports;
CREATE TRIGGER music_report_locks_owner BEFORE INSERT ON public.music_song_reports
  FOR EACH ROW EXECUTE FUNCTION private.music_report_locks_owner();
DROP TRIGGER IF EXISTS music_report_locks_owner ON public.music_album_reports;
CREATE TRIGGER music_report_locks_owner BEFORE INSERT ON public.music_album_reports
  FOR EACH ROW EXECUTE FUNCTION private.music_report_locks_owner();
DROP TRIGGER IF EXISTS music_report_locks_owner ON public.music_comment_reports;
CREATE TRIGGER music_report_locks_owner BEFORE INSERT ON public.music_comment_reports
  FOR EACH ROW EXECUTE FUNCTION private.music_report_locks_owner();

-- The eraser covers the empty default workspace, so 0648's own cleanup goes.
DROP TRIGGER IF EXISTS users_music_empty_workspace_forget_erased ON public.users;
DROP FUNCTION IF EXISTS private.music_empty_workspace_forget_erased();
DROP FUNCTION IF EXISTS private.music_workspace_untouched(UUID);

COMMIT;
