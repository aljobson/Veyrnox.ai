-- 0648: an empty default Music workspace does not stop account deletion (ADR-0111).
--
-- Reading the Music library creates a default workspace (0459) and its owner
-- membership (0471). The Music guard (0490) counted those rows as content.
-- A workspace that nobody has used is now ignored by the guard and removed when
-- the account is erased. Every other Music row still refuses the deletion.
--
-- Idempotent: OR REPLACE, DROP TRIGGER IF EXISTS, explicit revokes.

BEGIN;

-- Untouched = still exactly as private.music_ensure_default_workspace made it,
-- with no song, no move, no invitation and no member but the owner.
CREATE OR REPLACE FUNCTION private.music_workspace_untouched(p_workspace_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.music_workspaces w
     WHERE w.id=p_workspace_id AND w.is_default AND w.status='active' AND w.revision=0
       AND w.name='My Workspace' AND w.idempotency_key IS NULL
       AND NOT EXISTS(SELECT 1 FROM public.music_songs s WHERE s.workspace_id=w.id)
       AND NOT EXISTS(SELECT 1 FROM public.music_workspace_moves v WHERE v.destination_workspace_id=w.id)
       AND NOT EXISTS(SELECT 1 FROM public.music_workspace_invitations i WHERE i.workspace_id=w.id)
       AND NOT EXISTS(SELECT 1 FROM public.music_workspace_members m WHERE m.workspace_id=w.id AND m.user_id<>w.user_id));
$$;
REVOKE ALL ON FUNCTION private.music_workspace_untouched(UUID) FROM PUBLIC,anon,authenticated,service_role;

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
  IF EXISTS(SELECT 1 FROM public.jobs j WHERE j.user_id=p_user_id AND j.state IN('DEBITED','SUBMITTED','FAILOVER')) THEN v_blockers:=array_append(v_blockers,'generation_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.top_ups t WHERE t.user_id=p_user_id AND t.status='pending' AND t.created_at>now()-interval '2 hours') THEN v_blockers:=array_append(v_blockers,'top_up_in_progress'); END IF;
  IF EXISTS(SELECT 1 FROM public.cinema_content c WHERE c.creator_id=p_user_id)
     OR EXISTS(SELECT 1 FROM public.cinema_uploads c WHERE c.creator_id=p_user_id AND c.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'cinema_content_present'); END IF;
  IF v_auth IS NOT NULL AND EXISTS(SELECT 1 FROM public.projects p WHERE p.owner_id=v_auth AND p.deleted_at IS NULL) THEN v_blockers:=array_append(v_blockers,'projects_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.social_brands b JOIN public.social_brand_members m ON m.brand_id=b.id WHERE b.owner_user_id=p_user_id AND m.user_id<>p_user_id) THEN v_blockers:=array_append(v_blockers,'publish_team_present'); END IF;
  IF EXISTS(SELECT 1 FROM public.voice_profiles v WHERE v.user_id=p_user_id AND v.status<>'revoked') THEN v_blockers:=array_append(v_blockers,'voice_profile_present'); END IF;
  -- An empty default workspace is made by reading the library, so it is not content.
  IF EXISTS(SELECT 1 FROM public.music_albums a WHERE a.user_id=p_user_id AND a.status<>'deleted')
     OR EXISTS(SELECT 1 FROM public.music_workspaces w WHERE w.user_id=p_user_id AND NOT private.music_workspace_untouched(w.id))
     OR EXISTS(SELECT 1 FROM public.music_workspace_members m WHERE (m.user_id=p_user_id OR m.invited_by=p_user_id)
        AND NOT private.music_workspace_untouched(m.workspace_id)) THEN
    v_blockers:=array_append(v_blockers,'music_content_present');
  ELSE
    FOR v_ref IN SELECT c.conrelid,a.attname FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_class r ON r.oid=c.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace
        JOIN LATERAL unnest(c.conkey) k(attnum) ON true JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum
        WHERE c.contype='f' AND c.confrelid='public.users'::regclass AND n.nspname='public' AND r.relname LIKE 'music!_%' ESCAPE '!'
        AND r.relname NOT LIKE 'music!_video!_%' ESCAPE '!'
        AND r.relname NOT IN('music_reference_links','music_song_reactions','music_creator_follows','music_social_mutations',
            'music_comments','music_comment_reports','music_comment_mutations','music_play_listens','music_song_reports',
            'music_mixdown_reservations','music_actors','music_user_blocks','music_albums','music_album_items','music_album_reports','music_album_mutations',
            'music_daily_allowance_reservations','music_daily_allowance_claims','music_workspaces','music_workspace_members')
    LOOP
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I=$1)',v_ref.conrelid::REGCLASS,v_ref.attname) INTO v_music_present USING p_user_id;
      IF v_music_present THEN v_blockers:=array_append(v_blockers,'music_content_present'); EXIT; END IF;
    END LOOP;
  END IF;
  RETURN v_blockers;
END $$;
REVOKE ALL ON FUNCTION private.account_deletion_blockers(UUID,TEXT) FROM PUBLIC,anon,authenticated,service_role;

-- The owner membership goes with the workspace (ON DELETE CASCADE).
CREATE OR REPLACE FUNCTION private.music_empty_workspace_forget_erased()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  DELETE FROM public.music_workspaces w WHERE w.user_id=NEW.id AND private.music_workspace_untouched(w.id);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_empty_workspace_forget_erased() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS users_music_empty_workspace_forget_erased ON public.users;
CREATE TRIGGER users_music_empty_workspace_forget_erased AFTER UPDATE OF deleted_at ON public.users
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION private.music_empty_workspace_forget_erased();

COMMIT;
