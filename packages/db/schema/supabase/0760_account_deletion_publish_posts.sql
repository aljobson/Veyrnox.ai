-- 0760 (ADR-0111 amendment 6): a Publish brand no longer stops its owner deleting their account, and its link page goes with it.
-- erase_account deletes the brand's unsent posts. A boost draft, a feed item or a review request pointing at one of them made that
-- delete fail, so the whole deletion was refused with no reason. The review log is append-only and must keep its request, so a post
-- that was sent for review stays as an empty row. Inbox messages and contacts are still kept (ADR-0111, open question 2).
BEGIN;

CREATE OR REPLACE FUNCTION private.publish_release_posts(p_user_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.social_smartlinks l SET published=false FROM public.social_brands b
   WHERE l.brand_id=b.id AND b.owner_user_id=p_user_id AND l.published;
  UPDATE public.social_publish_autolists a SET enabled=false,auto_schedule=false FROM public.social_brands b
   WHERE a.brand_id=b.id AND b.owner_user_id=p_user_id;
  UPDATE public.social_publish_autolist_items i SET status='skipped',post_id=NULL
    FROM public.social_posts p JOIN public.social_brands b ON b.id=p.brand_id
   WHERE i.post_id=p.id AND b.owner_user_id=p_user_id AND p.status IN ('draft','scheduled','failed','canceled');
  DELETE FROM public.social_ad_campaigns c USING public.social_posts p, public.social_brands b
   WHERE c.source_post_id=p.id AND b.id=p.brand_id AND b.owner_user_id=p_user_id AND p.status IN ('draft','scheduled','failed','canceled')
     AND c.status='draft' AND c.provider_campaign_id IS NULL;
  -- A boost that ran keeps its record without the post.
  UPDATE public.social_ad_campaigns c SET mode='standalone' FROM public.social_posts p JOIN public.social_brands b ON b.id=p.brand_id
   WHERE c.source_post_id=p.id AND b.owner_user_id=p_user_id AND p.status IN ('draft','scheduled','failed','canceled') AND c.mode='boost';
  UPDATE public.social_approval_reviewers v SET email='deleted-'||v.id::text||'@erased.invalid',comment=NULL
    FROM public.social_approval_requests r JOIN public.social_brands b ON b.id=r.brand_id
   WHERE v.request_id=r.id AND b.owner_user_id=p_user_id;
  UPDATE public.social_approval_requests r SET status='canceled',resolved_at=now(),updated_at=now() FROM public.social_brands b
   WHERE b.id=r.brand_id AND b.owner_user_id=p_user_id AND r.status='pending';
  WITH reviewed AS (
    UPDATE public.social_posts p SET status='canceled',global_text='',updated_at=now() FROM public.social_brands b
     WHERE b.id=p.brand_id AND b.owner_user_id=p_user_id AND p.status IN ('draft','scheduled','failed','canceled')
       AND EXISTS(SELECT 1 FROM public.social_approval_requests r WHERE r.post_id=p.id) RETURNING p.id
  ),words AS (
    UPDATE public.social_post_targets t SET text_override=NULL FROM reviewed WHERE t.post_id=reviewed.id
  ) DELETE FROM public.social_post_media m USING reviewed WHERE m.post_id=reviewed.id;
END $$;
REVOKE ALL ON FUNCTION private.publish_release_posts(UUID) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.erase_account(p_auth_id text, p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        PERFORM private.ah722_begin_erasure(v_user.id); PERFORM private.music_erase_account(v_user.id);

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
        PERFORM private.publish_release_posts(v_user.id);
        DELETE FROM public.social_posts p USING public.social_brands b
         WHERE p.brand_id = b.id AND b.owner_user_id = v_user.id AND p.status IN ('draft', 'scheduled', 'failed', 'canceled')
           AND NOT EXISTS (SELECT 1 FROM public.social_approval_requests r WHERE r.post_id = p.id);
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
    PERFORM private.ah722_finish_erasure(v_user.id); EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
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
END $function$;
REVOKE ALL ON FUNCTION public.erase_account(text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.erase_account(text,text) TO service_role;

COMMIT;
