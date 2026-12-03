-- 0640: content removal covers Music (ADR-0083 amendment).
--
-- A takedown or CSAM escalation of a job now also takes that job's audio out of
-- Music, in the same transaction as the moderation record:
--   * publications of an affected version are blocked and its share links revoked;
--   * the version keeps its row and lineage but no longer points at a file;
--   * a target-stem pair made of the removed files is dropped.
-- The files themselves stay with record_content_violation (reap queue) and
-- record_csam_escalation (evidence hold), which are unchanged. No ledger write.
--
-- Idempotent: replay-safe DDL, OR REPLACE, explicit revokes.

ALTER TABLE public.music_song_versions ALTER COLUMN audio_asset_id DROP NOT NULL;

-- Versions stay immutable. The one permitted change is detaching a removed file.
CREATE OR REPLACE FUNCTION private.music_version_update_guard()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF OLD.audio_asset_id IS NOT NULL AND NEW.audio_asset_id IS NULL
       AND to_jsonb(NEW) - 'audio_asset_id' = to_jsonb(OLD) - 'audio_asset_id' THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'music lineage rows are immutable' USING ERRCODE = 'integrity_constraint_violation';
END $$;
REVOKE ALL ON FUNCTION private.music_version_update_guard() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS music_song_versions_immutable ON public.music_song_versions;
CREATE TRIGGER music_song_versions_immutable BEFORE UPDATE ON public.music_song_versions
    FOR EACH ROW EXECUTE FUNCTION private.music_version_update_guard();

-- Both removal functions write the account action before they delete the files.
CREATE OR REPLACE FUNCTION private.music_remove_content()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_assets UUID[]; v_versions UUID[];
BEGIN
    SELECT COALESCE(array_agg(a.id), '{}') INTO v_assets FROM public.assets a WHERE a.job_id = NEW.job_id;
    SELECT COALESCE(array_agg(v.id), '{}') INTO v_versions FROM public.music_song_versions v
     WHERE v.job_id = NEW.job_id OR v.audio_asset_id = ANY (v_assets);

    UPDATE public.music_publications SET status = 'blocked', unpublished_at = NULL, updated_at = now()
     WHERE song_version_id = ANY (v_versions) AND status <> 'blocked';
    UPDATE public.music_share_links SET revoked_at = now(), updated_at = now()
     WHERE song_version_id = ANY (v_versions) AND revoked_at IS NULL;
    UPDATE public.music_song_versions SET audio_asset_id = NULL
     WHERE id = ANY (v_versions) AND audio_asset_id IS NOT NULL;
    DELETE FROM public.music_target_stem_assets
     WHERE target_asset_id = ANY (v_assets) OR residual_asset_id = ANY (v_assets);
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_remove_content() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS music_remove_content ON public.account_actions;
CREATE TRIGGER music_remove_content AFTER INSERT ON public.account_actions
    FOR EACH ROW WHEN (NEW.action IN ('takedown', 'csam_escalation') AND NEW.job_id IS NOT NULL)
    EXECUTE FUNCTION private.music_remove_content();

-- A version with no file cannot be published or shared afterwards.
CREATE OR REPLACE FUNCTION private.music_block_removed_publication()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.music_song_versions v WHERE v.id = NEW.song_version_id AND v.audio_asset_id IS NULL) THEN
        NEW.status := 'blocked';
        NEW.unpublished_at := NULL;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_block_removed_publication() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS music_block_removed_publication ON public.music_publications;
CREATE TRIGGER music_block_removed_publication BEFORE INSERT ON public.music_publications
    FOR EACH ROW EXECUTE FUNCTION private.music_block_removed_publication();

CREATE OR REPLACE FUNCTION private.music_revoke_removed_share()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.music_song_versions v WHERE v.id = NEW.song_version_id AND v.audio_asset_id IS NULL) THEN
        NEW.revoked_at := now();
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_revoke_removed_share() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS music_revoke_removed_share ON public.music_share_links;
CREATE TRIGGER music_revoke_removed_share BEFORE INSERT ON public.music_share_links
    FOR EACH ROW EXECUTE FUNCTION private.music_revoke_removed_share();

-- Every new version names a file, and a render or mixdown cannot be made from
-- a version that no longer has one. The commit functions hold the users row,
-- as removal does, so these reads follow any removal already in flight. Paid
-- outputs are not checked here: refusing them would strand a running job.
CREATE OR REPLACE FUNCTION private.music_require_version_file()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NEW.audio_asset_id IS NULL THEN
        RAISE EXCEPTION 'music version has no file' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_require_version_file() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS music_require_version_file ON public.music_song_versions;
CREATE TRIGGER music_require_version_file BEFORE INSERT ON public.music_song_versions
    FOR EACH ROW EXECUTE FUNCTION private.music_require_version_file();

CREATE OR REPLACE FUNCTION private.music_require_source_file()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.music_song_versions v WHERE v.id = NEW.output_version_id
                AND v.operation IN ('crop', 'fade', 'speed', 'remaster', 'reverse', 'reorder', 'studio_mixdown'))
       AND EXISTS (SELECT 1 FROM public.music_song_versions s WHERE s.id = NEW.source_version_id
                AND s.audio_asset_id IS NULL) THEN
        RAISE EXCEPTION 'music source has no file' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.music_require_source_file() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS music_require_source_file ON public.music_version_sources;
CREATE TRIGGER music_require_source_file BEFORE INSERT ON public.music_version_sources
    FOR EACH ROW EXECUTE FUNCTION private.music_require_source_file();
