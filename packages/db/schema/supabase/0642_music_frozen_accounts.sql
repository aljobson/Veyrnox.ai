-- 0642: what a Freeze does to Music (ADR-0083 amendment 6). Idempotent.
--
-- Any Frozen account: no new publication, share link or published album, and
-- no change to an album that is already published.
-- Frozen over content: what the account already shares is also not served, until
-- it is unfrozen. A Freeze over a payment leaves what is already shared in place.
-- Nothing is written to any row, so an unfreeze restores everything.

-- "Over content" is read from the append-only log, counting only what happened
-- since the last unfreeze: an escalation, a content Freeze, or a third standing
-- strike. The last two matter when the account was already Frozen, because the
-- removal functions then add no Freeze row of their own. A third strike is
-- judged by the strikes standing now, so an upheld appeal lifts it.
CREATE OR REPLACE FUNCTION private.music_creator_hidden(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = p_user_id AND u.frozen_at IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.account_actions a
            WHERE a.user_id = u.id
              AND NOT EXISTS (SELECT 1 FROM public.account_actions n
                  WHERE n.user_id = u.id AND n.action = 'unfreeze' AND n.created_at >= a.created_at)
              AND (a.action = 'csam_escalation'
                OR (a.action = 'freeze' AND a.reason LIKE 'content:%' AND a.reason <> 'content:third_takedown')
                OR (a.action = 'takedown' AND private.standing_takedowns(u.id) >= 3
                    AND NOT EXISTS (SELECT 1 FROM public.content_appeals c WHERE c.action_id = a.id AND c.status = 'upheld')))
        )
    );
$$;
REVOKE ALL ON FUNCTION private.music_creator_hidden(UUID) FROM PUBLIC, anon, authenticated, service_role;

-- Add the checks to the current definitions without restating them. Every
-- fragment must be found exactly once, so an unfamiliar later body stops the
-- migration instead of being half patched. A later CREATE OR REPLACE of any of
-- these functions must keep its line; the acceptance suite checks each one.
DO $patch$
DECLARE
    patch RECORD;
    v_def TEXT;
BEGIN
    FOR patch IN SELECT * FROM (VALUES
        -- Serving: filtered where the row is chosen, so list limits still fill.
        ('public.music_resolve_publication(text)',
         $o$WHERE p.slug=p_slug AND p.status='published';$o$,
         $n$WHERE p.slug=p_slug AND p.status='published' AND NOT private.music_creator_hidden(p.user_id);$n$),
        ('public.music_resolve_publication_asset(text)',
         $o$WHERE p.slug=p_slug AND p.status='published';$o$,
         $n$WHERE p.slug=p_slug AND p.status='published' AND NOT private.music_creator_hidden(p.user_id);$n$),
        ('public.music_read_public_profile(text)',
         $o$FROM public.music_creator_profiles WHERE handle=p_handle;$o$,
         $n$FROM public.music_creator_profiles WHERE handle=p_handle AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_resolve_share_link(text)',
         $o$l.revoked_at IS NULL AND s.status = 'active';$o$,
         $n$l.revoked_at IS NULL AND s.status = 'active' AND NOT private.music_creator_hidden(l.user_id);$n$),
        ('public.music_resolve_shared_asset(text)',
         $o$l.revoked_at IS NULL AND s.status = 'active';$o$,
         $n$l.revoked_at IS NULL AND s.status = 'active' AND NOT private.music_creator_hidden(l.user_id);$n$),
        ('public.music_public_rails(text)',
         $o$WHERE slug = p_slug AND status = 'published';$o$,
         $n$WHERE slug = p_slug AND status = 'published' AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_public_rails(text)',
         $o$WHERE status = 'published' AND user_id <> v_pub.user_id$o$,
         $n$WHERE status = 'published' AND user_id <> v_pub.user_id AND NOT private.music_creator_hidden(user_id)$n$),
        ('public.music_public_lyrics(text)',
         $o$WHERE p.slug = p_slug AND p.status = 'published'$o$,
         $n$WHERE p.slug = p_slug AND p.status = 'published' AND NOT private.music_creator_hidden(p.user_id)$n$),
        ('public.music_public_play_count(text)',
         $o$WHERE p.slug = p_slug AND p.status = 'published'$o$,
         $n$WHERE p.slug = p_slug AND p.status = 'published' AND NOT private.music_creator_hidden(p.user_id)$n$),
        ('public.music_best_of_playlists()',
         $o$FROM public.music_publications WHERE status = 'published' ORDER BY$o$,
         $n$FROM public.music_publications WHERE status = 'published' AND NOT private.music_creator_hidden(user_id) ORDER BY$n$),
        ('public.music_read_public_album(text)',
         $o$WHERE slug=p_slug AND status='published';$o$,
         $n$WHERE slug=p_slug AND status='published' AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_social_summary(text,text,text)',
         $o$WHERE slug = p_slug AND status = 'published';$o$,
         $n$WHERE slug = p_slug AND status = 'published' AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_social_summary(text,text,text)',
         $o$FROM public.music_creator_profiles WHERE handle = p_handle;$o$,
         $n$FROM public.music_creator_profiles WHERE handle = p_handle AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_comments_read(text,text,uuid)',
         $o$WHERE slug = p_slug AND status = 'published';$o$,
         $n$WHERE slug = p_slug AND status = 'published' AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_comments_read_for_viewer(text,text,uuid)',
         $o$WHERE slug = p_slug AND status = 'published';$o$,
         $n$WHERE slug = p_slug AND status = 'published' AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.music_count_public_play(text,text)',
         $o$WHERE slug = p_slug AND status = 'published';$o$,
         $n$WHERE slug = p_slug AND status = 'published' AND NOT private.music_creator_hidden(user_id);$n$),
        ('public.labs_rank_next_pair(text)',
         $o$WHERE status = 'published' AND allow_ranking AND user_id <> v_user$o$,
         $n$WHERE status = 'published' AND allow_ranking AND user_id <> v_user AND NOT private.music_creator_hidden(user_id)$n$),
        ('public.music_discover_albums_for_viewer(text)',
         $o$WHERE a.status='published' AND NOT private.music_actor_blocked(p_auth_id,ma.public_id)$o$,
         $n$WHERE a.status='published' AND NOT private.music_actor_blocked(p_auth_id,ma.public_id) AND NOT private.music_creator_hidden(a.user_id)$n$),
        -- An escalation is not appealable (ADR-0083): an upheld appeal about
        -- something else must not lift its Freeze. Only an operator unfreeze does.
        ('public.decide_content_appeal(text,uuid,text,text,text)',
         $o$IF v_strikes < 3 AND v_frozen_reason LIKE 'content:%'$o$,
         $n$IF v_strikes < 3 AND v_frozen_reason LIKE 'content:%'
           AND NOT EXISTS (SELECT 1 FROM public.account_actions e
               WHERE e.user_id = v_appeal.user_id AND e.action = 'csam_escalation'
                 AND NOT EXISTS (SELECT 1 FROM public.account_actions n
                     WHERE n.user_id = e.user_id AND n.action = 'unfreeze' AND n.created_at >= e.created_at))$n$),
        -- Publishing: after each replay branch, so a repeated request is unchanged.
        ('private.music_publish_song_pre_0570(text,uuid,uuid,text,text,boolean,boolean,text,text)',
         $o$PERFORM 1 FROM public.music_publications WHERE song_id=p_song_id ORDER BY id FOR UPDATE;$o$,
         $n$IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
    PERFORM 1 FROM public.music_publications WHERE song_id=p_song_id ORDER BY id FOR UPDATE;$n$),
        ('public.music_create_share_link(text,uuid,uuid,text,text)',
         $o$INSERT INTO public.music_share_links($o$,
         $n$IF EXISTS(SELECT 1 FROM public.users WHERE id=v_user AND frozen_at IS NOT NULL) THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;
    INSERT INTO public.music_share_links($n$),
        ('public.music_patch_album(text,uuid,integer,text,text,text,text,uuid,uuid[],text)',
         $o$IF a.status='blocked' AND p_action<>'delete' THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;$o$,
         $n$IF a.status='blocked' AND p_action<>'delete' THEN RETURN jsonb_build_object('ok',false,'code','NOT_FOUND'); END IF;
    -- Frozen: no publishing and no change to a published album; unpublish and delete still work.
    IF (p_action='publish' OR (a.status='published' AND p_action IN ('update','replace')))
       AND EXISTS(SELECT 1 FROM public.users WHERE id=u AND frozen_at IS NOT NULL)
    THEN RETURN jsonb_build_object('ok',false,'code','ACCOUNT_FROZEN'); END IF;$n$)
    ) AS t(fn, old_text, new_text)
    LOOP
        v_def := pg_get_functiondef(patch.fn::regprocedure);
        CONTINUE WHEN position(patch.new_text IN v_def) > 0;
        -- 0722 moves public profile reads behind a consent-filtered private
        -- view. A historical replay must recognize the already-patched body
        -- without restoring the public table reference.
        CONTINUE WHEN position(
            replace(patch.new_text, 'public.music_creator_profiles', 'private.ah722_music_creator_profiles')
            IN v_def
        ) > 0;
        IF (length(v_def) - length(replace(v_def, patch.old_text, ''))) <> length(patch.old_text) THEN
            RAISE EXCEPTION '0642: expected one match in %: %', patch.fn, patch.old_text;
        END IF;
        EXECUTE replace(v_def, patch.old_text, patch.new_text);
    END LOOP;
END $patch$;
