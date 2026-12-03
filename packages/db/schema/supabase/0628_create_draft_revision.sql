-- ADR-0340 amendment: a Create draft save or delete may state which account draft it was made from, and is refused
-- when the account holds a different one. Before this, put_create_draft and clear_create_draft (0500) were last write
-- wins, so a tab or phone that read the draft before another device saved could overwrite or remove the newer words.
--
--   put_create_draft_if(auth_id, draft, base)  base = the draft_updated_at the caller last read, NULL = it saw no draft
--   clear_create_draft_if(auth_id, base)
--
-- Refused with draft_conflict only when a live draft (under 24 hours, as get_library_sync reads it) exists, its
-- updated_at is not `base`, and, for a save, its words differ from the ones being saved. A draft that is gone or
-- expired never blocks: there is nothing newer to lose.
--
-- Replay is a no-op without a separate key: the revision is the key. A conditional delete therefore keeps an empty
-- marker ('{}', no words) with a new revision instead of removing the row, so the save that made the deleted draft,
-- sent again, states an old revision and is refused. The marker reads as no draft and expires like one.
--
-- The 0500 functions are unchanged: clients that send no revision, and a rolled back Worker, behave as before.
-- Both new functions lock the account row first, as put_create_draft does, so the check and the write are one step.
-- Idempotent: OR REPLACE, REVOKE/GRANT re-run.

CREATE OR REPLACE FUNCTION public.put_create_draft_if(p_auth_id TEXT, p_draft JSONB, p_base TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_row     public.create_drafts%ROWTYPE;
    v_result  JSONB;
    v_at      TIMESTAMPTZ;
BEGIN
    SELECT id INTO v_user_id FROM public.users WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'account_not_found'); END IF;

    -- An expired draft reads as none. Removed so that saving the same words again starts a new 24 hours.
    DELETE FROM public.create_drafts WHERE user_id = v_user_id AND updated_at <= now() - interval '24 hours';

    SELECT * INTO v_row FROM public.create_drafts WHERE user_id = v_user_id FOR UPDATE;
    IF FOUND THEN
        IF v_row.draft = p_draft THEN
            RETURN jsonb_build_object('ok', true, 'draft_updated_at', v_row.updated_at);
        END IF;
        IF v_row.updated_at IS DISTINCT FROM p_base THEN
            RETURN jsonb_build_object('ok', false, 'error', 'draft_conflict');
        END IF;
    END IF;

    -- One validator and one writer: the 0500 function.
    v_result := public.put_create_draft(p_auth_id, p_draft);
    IF v_result->>'ok' IS DISTINCT FROM 'true' THEN RETURN v_result; END IF;
    -- now() is the transaction's start, which can precede the lock; the revision is the moment of this write.
    UPDATE public.create_drafts SET updated_at = clock_timestamp() WHERE user_id = v_user_id
        RETURNING updated_at INTO v_at;
    RETURN jsonb_build_object('ok', true, 'draft_updated_at', v_at);
END $$;
REVOKE ALL ON FUNCTION public.put_create_draft_if(TEXT, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.put_create_draft_if(TEXT, JSONB, TIMESTAMPTZ) TO service_role;

CREATE OR REPLACE FUNCTION public.clear_create_draft_if(p_auth_id TEXT, p_base TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_row     public.create_drafts%ROWTYPE;
    v_at      TIMESTAMPTZ;
BEGIN
    SELECT id INTO v_user_id FROM public.users WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'account_not_found'); END IF;

    SELECT * INTO v_row FROM public.create_drafts
     WHERE user_id = v_user_id AND updated_at > now() - interval '24 hours' FOR UPDATE;
    IF NOT FOUND THEN
        DELETE FROM public.create_drafts WHERE user_id = v_user_id;
        RETURN jsonb_build_object('ok', true, 'draft_updated_at', NULL);
    END IF;
    -- Already cleared: a replay changes nothing.
    IF v_row.draft = '{}'::jsonb THEN
        RETURN jsonb_build_object('ok', true, 'draft_updated_at', v_row.updated_at);
    END IF;
    IF v_row.updated_at IS DISTINCT FROM p_base THEN
        RETURN jsonb_build_object('ok', false, 'error', 'draft_conflict');
    END IF;
    UPDATE public.create_drafts SET draft = '{}'::jsonb, updated_at = clock_timestamp() WHERE user_id = v_user_id
        RETURNING updated_at INTO v_at;
    RETURN jsonb_build_object('ok', true, 'draft_updated_at', v_at);
END $$;
REVOKE ALL ON FUNCTION public.clear_create_draft_if(TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_create_draft_if(TEXT, TIMESTAMPTZ) TO service_role;
