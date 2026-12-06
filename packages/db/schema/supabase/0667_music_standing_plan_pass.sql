-- 0667: a standing Music test pass (ADR-0390 amendment 1).
--
-- A standing pass is a pass from 0652 that does not run out: days is NULL, expires_at is
-- 'infinity'. It is for the owner's own test accounts. No more than five can be live at once.
-- It is still not a subscription: no billing row, no credits, no ledger write. Every job still
-- costs its normal credits. It stops working if the account is Frozen, held or deleted, and
-- revoke_music_plan_pass ends it at once.
--
-- Nothing in the app calls the grant. A person with the database runs it, naming who decided
-- in p_reason. Idempotent.

BEGIN;

ALTER TABLE public.paid_music_passes ALTER COLUMN days DROP NOT NULL;
ALTER TABLE public.paid_music_passes DROP CONSTRAINT IF EXISTS paid_music_passes_days_check;
ALTER TABLE public.paid_music_passes ADD CONSTRAINT paid_music_passes_days_check
    CHECK (days IS NULL OR days BETWEEN 1 AND 14);
-- A pass with no days is standing, and only a standing pass has no end.
ALTER TABLE public.paid_music_passes DROP CONSTRAINT IF EXISTS paid_music_passes_standing_check;
ALTER TABLE public.paid_music_passes ADD CONSTRAINT paid_music_passes_standing_check
    CHECK ((days IS NULL) = (expires_at = 'infinity'::timestamptz));

-- 0652's body. The replay check now uses IS DISTINCT FROM, so a timed grant that replays a
-- standing pass's key (days NULL) is refused as a reused key, not answered as a replay.
CREATE OR REPLACE FUNCTION public.grant_music_plan_pass(p_user_id UUID, p_idempotency_key TEXT, p_days INTEGER, p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_pass public.paid_music_passes%ROWTYPE;
BEGIN
    IF p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,128}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REQUIRED'); END IF;
    IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 14 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'BAD_DAYS'); END IF;
    IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 20 AND 500 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REASON_REQUIRED'); END IF;
    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    IF v_user.frozen_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_FROZEN'); END IF;
    IF v_user.hold_until > now() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_HELD'); END IF;

    SELECT * INTO v_pass FROM public.paid_music_passes WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF v_pass.days IS DISTINCT FROM p_days OR v_pass.reason <> btrim(p_reason) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REUSED'); END IF;
        RETURN jsonb_build_object('ok', true, 'idempotent', true, 'pass_id', v_pass.id, 'expires_at', v_pass.expires_at,
            'revoked', v_pass.revoked_at IS NOT NULL, 'live', private.music_plan_pass_live(p_user_id));
    END IF;
    IF EXISTS (SELECT 1 FROM public.paid_music_passes WHERE user_id = p_user_id AND revoked_at IS NULL AND expires_at > now()) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PASS_ALREADY_ACTIVE'); END IF;
    INSERT INTO public.paid_music_passes (user_id, idempotency_key, reason, days, expires_at)
    VALUES (p_user_id, p_idempotency_key, btrim(p_reason), p_days, now() + make_interval(days => p_days))
    RETURNING * INTO v_pass;
    RETURN jsonb_build_object('ok', true, 'idempotent', false, 'pass_id', v_pass.id, 'expires_at', v_pass.expires_at, 'revoked', false, 'live', true);
END $$;
REVOKE ALL ON FUNCTION public.grant_music_plan_pass(UUID, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_music_plan_pass(UUID, TEXT, INTEGER, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.grant_standing_music_plan_pass(p_user_id UUID, p_idempotency_key TEXT, p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user public.users%ROWTYPE;
    v_pass public.paid_music_passes%ROWTYPE;
BEGIN
    IF p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._-]{8,128}$' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REQUIRED'); END IF;
    IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 20 AND 500 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'REASON_REQUIRED'); END IF;
    -- One lock for every standing grant, so two at once cannot both pass the limit of five.
    PERFORM pg_advisory_xact_lock(hashtext('public.grant_standing_music_plan_pass'));
    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    IF v_user.frozen_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_FROZEN'); END IF;
    IF v_user.hold_until > now() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_HELD'); END IF;

    SELECT * INTO v_pass FROM public.paid_music_passes WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF v_pass.days IS NOT NULL OR v_pass.reason <> btrim(p_reason) THEN
            RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REUSED'); END IF;
        RETURN jsonb_build_object('ok', true, 'idempotent', true, 'pass_id', v_pass.id, 'expires_at', v_pass.expires_at,
            'revoked', v_pass.revoked_at IS NOT NULL, 'live', private.music_plan_pass_live(p_user_id));
    END IF;
    -- A live timed pass does not block a standing one; it simply runs out under it.
    IF EXISTS (SELECT 1 FROM public.paid_music_passes WHERE user_id = p_user_id AND days IS NULL AND revoked_at IS NULL) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'PASS_ALREADY_ACTIVE'); END IF;
    IF (SELECT count(*) FROM public.paid_music_passes p JOIN public.users u ON u.id = p.user_id
         WHERE p.days IS NULL AND p.revoked_at IS NULL AND u.deleted_at IS NULL) >= 5 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'STANDING_PASS_LIMIT'); END IF;
    INSERT INTO public.paid_music_passes (user_id, idempotency_key, reason, days, expires_at)
    VALUES (p_user_id, p_idempotency_key, btrim(p_reason), NULL, 'infinity'::timestamptz)
    RETURNING * INTO v_pass;
    RETURN jsonb_build_object('ok', true, 'idempotent', false, 'pass_id', v_pass.id, 'expires_at', v_pass.expires_at, 'revoked', false, 'live', private.music_plan_pass_live(p_user_id));
END $$;
REVOKE ALL ON FUNCTION public.grant_standing_music_plan_pass(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_standing_music_plan_pass(UUID, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
