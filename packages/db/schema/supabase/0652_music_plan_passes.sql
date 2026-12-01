-- 0652: a time-boxed Music test pass (ADR-0390).
--
-- Lets one named account pass the Music paid-plan check for up to 14 days a grant, so paid
-- Music features can be tested without a purchase. It is not a subscription: no billing
-- row, no credits, no ledger write. Every job still costs its normal credits.
--
-- Nothing in the app calls grant or revoke. A person with the database runs them, naming
-- who decided in p_reason. The pass lapses by itself. Idempotent.

BEGIN;

-- Not named music_*: the account deletion check (0649) reads every such table as content and refuses the account.
CREATE TABLE IF NOT EXISTS public.paid_music_passes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._-]{8,128}$'),
    reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 20 AND 500),
    days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 14),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    UNIQUE (user_id, idempotency_key)
);
ALTER TABLE public.paid_music_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paid_music_passes FORCE ROW LEVEL SECURITY;
-- The functions below are the only readers and writers.
REVOKE ALL ON TABLE public.paid_music_passes FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.music_plan_pass_live(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.paid_music_passes p JOIN public.users u ON u.id = p.user_id
         WHERE p.user_id = p_user_id AND p.revoked_at IS NULL AND p.expires_at > now()
           AND u.deleted_at IS NULL AND u.frozen_at IS NULL
           AND (u.hold_until IS NULL OR u.hold_until <= now())
    );
$$;
REVOKE ALL ON FUNCTION private.music_plan_pass_live(UUID) FROM PUBLIC, anon, authenticated, service_role;

-- 0469's body, plus the pass. Every Music paid-plan gate already calls this.
CREATE OR REPLACE FUNCTION private.music_paid_plan_active(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.credit_subscriptions s
        WHERE s.user_id = p_user_id
          AND s.status = 'active'
          AND s.current_period_end IS NOT NULL
          AND s.current_period_end > now()
    ) OR private.music_plan_pass_live(p_user_id);
$$;
REVOKE ALL ON FUNCTION private.music_paid_plan_active(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.music_paid_plan_active(UUID) TO service_role;

-- What the entitlements route reads, so the Create screen agrees with the gate.
CREATE OR REPLACE FUNCTION public.music_plan_pass_active(p_auth_id TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT COALESCE((SELECT private.music_plan_pass_live(u.id) FROM public.users u WHERE u.auth_id = p_auth_id), false);
$$;
REVOKE ALL ON FUNCTION public.music_plan_pass_active(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.music_plan_pass_active(TEXT) TO service_role;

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
    -- The user row is the lock two concurrent grants queue on.
    SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR NO KEY UPDATE;
    IF NOT FOUND OR v_user.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'USER_NOT_FOUND'); END IF;
    IF v_user.frozen_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_FROZEN'); END IF;
    IF v_user.hold_until > now() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ACCOUNT_HELD'); END IF;

    SELECT * INTO v_pass FROM public.paid_music_passes WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF v_pass.days <> p_days OR v_pass.reason <> btrim(p_reason) THEN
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

-- Ends the one pass granted under this key, so a replay never touches a later pass.
CREATE OR REPLACE FUNCTION public.revoke_music_plan_pass(p_user_id UUID, p_idempotency_key TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_at TIMESTAMPTZ;
BEGIN
    UPDATE public.paid_music_passes SET revoked_at = COALESCE(revoked_at, now())
     WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key
    RETURNING revoked_at INTO v_at;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'PASS_NOT_FOUND'); END IF;
    RETURN jsonb_build_object('ok', true, 'revoked_at', v_at);
END $$;
REVOKE ALL ON FUNCTION public.revoke_music_plan_pass(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_music_plan_pass(UUID, TEXT) TO service_role;

-- Erased with the account: the reason can name a person.
CREATE OR REPLACE FUNCTION private.forget_music_plan_passes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    DELETE FROM public.paid_music_passes WHERE user_id = NEW.id;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.forget_music_plan_passes() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS users_forget_music_plan_passes ON public.users;
CREATE TRIGGER users_forget_music_plan_passes AFTER UPDATE OF deleted_at ON public.users
    FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
    EXECUTE FUNCTION private.forget_music_plan_passes();

NOTIFY pgrst, 'reload schema';
COMMIT;
