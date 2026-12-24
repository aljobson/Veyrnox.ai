-- Developer API job notifications (ADR-0405).
-- Applied name: 0736_developer_webhooks.
--
-- An OAuth client registers up to two HTTPS addresses for one account. When a
-- generation that client started ends, a sweep sends one signed message to each.
--
--   developer_webhook_endpoints  one row per registered address. No secret is stored:
--                                the Worker derives it from the row id.
--   developer_webhook_events     one row per (address, job), written when the job is
--                                created ('waiting') and sent after the job ends.
--
-- A sweep reads public.jobs; nothing here writes jobs, ledger_entries or
-- credit_balances, so a message can never change a job or a refund.
--
-- Revocation: customers revoke a client directly in Supabase Auth, which tells
-- the Worker nothing. auth.oauth_consents is read before every send, and an
-- address whose consent is gone is revoked for good.
--
-- Idempotent: IF NOT EXISTS, OR REPLACE, DROP TRIGGER IF EXISTS, REVOKE/GRANT re-run.

CREATE TABLE IF NOT EXISTS public.developer_webhook_endpoints (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID        NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    client_id       UUID        NOT NULL,
    url             TEXT        NOT NULL CHECK (url ~ '^https://' AND char_length(url) <= 2048),
    idempotency_key TEXT        NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at      TIMESTAMPTZ NULL,
    UNIQUE (user_id, client_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS developer_webhook_endpoints_active_idx
    ON public.developer_webhook_endpoints (client_id) WHERE revoked_at IS NULL;
ALTER TABLE public.developer_webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.developer_webhook_endpoints FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.developer_webhook_endpoints FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.developer_webhook_events (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    endpoint_id     UUID        NOT NULL REFERENCES public.developer_webhook_endpoints(id) ON DELETE CASCADE,
    job_id          UUID        NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    state           TEXT        NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'pending', 'delivered', 'failed')),
    event_type      TEXT        NULL CHECK (event_type IN ('generation.succeeded', 'generation.failed')),
    occurred_at     TIMESTAMPTZ NULL,
    attempts        INTEGER     NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 6),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claim_key       UUID        NULL,
    claimed_until   TIMESTAMPTZ NULL,
    last_status     INTEGER     NULL CHECK (last_status BETWEEN 100 AND 599),
    last_error      TEXT        NULL CHECK (char_length(last_error) <= 120),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    settled_at      TIMESTAMPTZ NULL,
    UNIQUE (endpoint_id, job_id),
    CHECK (state IN ('waiting', 'failed') OR (event_type IS NOT NULL AND occurred_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS developer_webhook_events_job_idx ON public.developer_webhook_events (job_id);
CREATE INDEX IF NOT EXISTS developer_webhook_events_waiting_idx ON public.developer_webhook_events (created_at) WHERE state = 'waiting';
CREATE INDEX IF NOT EXISTS developer_webhook_events_due_idx ON public.developer_webhook_events (next_attempt_at) WHERE state = 'pending';
CREATE INDEX IF NOT EXISTS developer_webhook_events_created_idx ON public.developer_webhook_events (created_at);
ALTER TABLE public.developer_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.developer_webhook_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.developer_webhook_events FROM PUBLIC, anon, authenticated, service_role;

-- ── Is this client still approved by this person? ────────────────────────────
-- plpgsql, so a replay without Supabase Auth's OAuth tables can still create it.
CREATE OR REPLACE FUNCTION private.developer_client_approved(p_auth_id TEXT, p_client_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF p_auth_id IS NULL OR p_auth_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN false; END IF;
    RETURN EXISTS (SELECT 1 FROM auth.oauth_consents c
                    WHERE c.user_id = p_auth_id::uuid AND c.client_id = p_client_id AND c.revoked_at IS NULL);
END $$;
REVOKE ALL ON FUNCTION private.developer_client_approved(TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- ── Register. The same key and address again returns the same row. ───────────
CREATE OR REPLACE FUNCTION public.create_developer_webhook(
    p_auth_id TEXT, p_client_id UUID, p_url TEXT, p_idempotency_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user UUID;
    v_row  public.developer_webhook_endpoints%ROWTYPE;
BEGIN
    IF p_client_id IS NULL OR p_url IS NULL OR p_url !~ '^https://' OR char_length(p_url) > 2048
       OR p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 128 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INPUT');
    END IF;
    SELECT id INTO v_user FROM public.users WHERE auth_id = p_auth_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
    IF NOT private.developer_client_approved(p_auth_id, p_client_id) THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CLIENT_NOT_APPROVED');
    END IF;

    SELECT * INTO v_row FROM public.developer_webhook_endpoints
     WHERE user_id = v_user AND client_id = p_client_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF v_row.url <> p_url OR v_row.revoked_at IS NOT NULL THEN
            RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_CONFLICT');
        END IF;
        RETURN jsonb_build_object('ok', true, 'replayed', true, 'id', v_row.id, 'created_at', v_row.created_at);
    END IF;

    IF (SELECT count(*) FROM public.developer_webhook_endpoints
         WHERE user_id = v_user AND client_id = p_client_id AND revoked_at IS NULL) >= 2 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'WEBHOOK_LIMIT');
    END IF;
    IF (SELECT count(*) FROM public.developer_webhook_endpoints
         WHERE user_id = v_user AND created_at > now() - interval '1 day') >= 20 THEN
        RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
    END IF;
    INSERT INTO public.developer_webhook_endpoints (user_id, client_id, url, idempotency_key)
    VALUES (v_user, p_client_id, p_url, p_idempotency_key) RETURNING * INTO v_row;
    RETURN jsonb_build_object('ok', true, 'replayed', false, 'id', v_row.id, 'created_at', v_row.created_at);
END $$;
REVOKE ALL ON FUNCTION public.create_developer_webhook(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_developer_webhook(TEXT, UUID, TEXT, TEXT) TO service_role;

-- ── List this client's own addresses and its latest 20 messages ──────────────
CREATE OR REPLACE FUNCTION public.list_developer_webhooks(p_auth_id TEXT, p_client_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH mine AS (
        SELECT e.* FROM public.developer_webhook_endpoints e
          JOIN public.users u ON u.id = e.user_id
         WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL AND e.client_id = p_client_id AND e.revoked_at IS NULL
    ), recent AS (
        SELECT v.* FROM public.developer_webhook_events v JOIN mine ON mine.id = v.endpoint_id
         ORDER BY v.created_at DESC, v.id LIMIT 20
    )
    SELECT jsonb_build_object('ok', true,
        'webhooks', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'url', url, 'created_at', created_at)
                              ORDER BY created_at, id) FROM mine), '[]'::jsonb),
        'deliveries', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'webhook_id', endpoint_id, 'job_id', job_id,
                              'type', event_type, 'state', state, 'attempts', attempts, 'last_status', last_status,
                              'last_error', last_error, 'created_at', created_at, 'settled_at', settled_at)
                              ORDER BY created_at DESC, id) FROM recent), '[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.list_developer_webhooks(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_developer_webhooks(TEXT, UUID) TO service_role;

-- ── Remove. Unsent messages are closed. Again is a no-op. ────────────────────
CREATE OR REPLACE FUNCTION public.revoke_developer_webhook(p_auth_id TEXT, p_client_id UUID, p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.developer_webhook_endpoints e SET revoked_at = COALESCE(e.revoked_at, now())
      FROM public.users u
     WHERE e.id = p_id AND e.client_id = p_client_id AND u.id = e.user_id AND u.auth_id = p_auth_id AND u.deleted_at IS NULL;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
    UPDATE public.developer_webhook_events
       SET state = 'failed', last_error = 'webhook_removed', claim_key = NULL, claimed_until = NULL, settled_at = now()
     WHERE endpoint_id = p_id AND state IN ('waiting', 'pending');
    RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.revoke_developer_webhook(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_developer_webhook(TEXT, UUID, UUID) TO service_role;

-- ── Note a job this client started. Does nothing without an address. ─────────
CREATE OR REPLACE FUNCTION public.watch_developer_job(p_auth_id TEXT, p_client_id UUID, p_job_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_n INTEGER;
BEGIN
    INSERT INTO public.developer_webhook_events (endpoint_id, job_id)
    SELECT e.id, j.id
      FROM public.users u
      JOIN public.jobs j ON j.id = p_job_id AND j.user_id = u.id
      JOIN public.developer_webhook_endpoints e ON e.user_id = u.id AND e.client_id = p_client_id AND e.revoked_at IS NULL
     WHERE u.auth_id = p_auth_id AND u.deleted_at IS NULL
    ON CONFLICT (endpoint_id, job_id) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.watch_developer_job(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.watch_developer_job(TEXT, UUID, UUID) TO service_role;

-- ── Sweep step 1: revoke, promote ended jobs, tidy ───────────────────────────
CREATE OR REPLACE FUNCTION public.developer_webhook_prepare()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_revoked INTEGER;
    v_ready   INTEGER;
BEGIN
    UPDATE public.developer_webhook_endpoints e SET revoked_at = now()
      FROM public.users u
     WHERE e.revoked_at IS NULL AND u.id = e.user_id
       AND NOT private.developer_client_approved(u.auth_id, e.client_id);
    GET DIAGNOSTICS v_revoked = ROW_COUNT;
    UPDATE public.developer_webhook_events v
       SET state = 'failed', last_error = 'access_revoked', claim_key = NULL, claimed_until = NULL, settled_at = now()
      FROM public.developer_webhook_endpoints e
     WHERE e.id = v.endpoint_id AND e.revoked_at IS NOT NULL AND v.state IN ('waiting', 'pending');

    -- The sender died during the last attempt, so no outcome was ever recorded.
    UPDATE public.developer_webhook_events
       SET state = 'failed', last_error = 'outcome_unknown', claim_key = NULL, claimed_until = NULL, settled_at = now()
     WHERE state = 'pending' AND attempts >= 6 AND claimed_until < now();

    WITH ended AS (
        SELECT v.id, j.state = 'STORED' AS succeeded, j.updated_at
          FROM public.developer_webhook_events v JOIN public.jobs j ON j.id = v.job_id
         WHERE v.state = 'waiting' AND j.state IN ('STORED', 'FAILED', 'REFUNDED')
         ORDER BY v.created_at LIMIT 1000 FOR UPDATE OF v SKIP LOCKED
    )
    UPDATE public.developer_webhook_events v
       SET state = 'pending', next_attempt_at = now(), occurred_at = ended.updated_at,
           event_type = CASE WHEN ended.succeeded THEN 'generation.succeeded' ELSE 'generation.failed' END
      FROM ended WHERE v.id = ended.id;
    GET DIAGNOSTICS v_ready = ROW_COUNT;

    DELETE FROM public.developer_webhook_events WHERE created_at < now() - interval '30 days';
    DELETE FROM public.developer_webhook_endpoints WHERE revoked_at < now() - interval '30 days';
    RETURN jsonb_build_object('ok', true, 'revoked', v_revoked, 'ready', v_ready);
END $$;
REVOKE ALL ON FUNCTION public.developer_webhook_prepare() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.developer_webhook_prepare() TO service_role;

-- ── Sweep step 2: take a few, with a lease ───────────────────────────────────
-- One message per address per call, so a slow address cannot hold up the others.
CREATE OR REPLACE FUNCTION public.developer_webhook_claim(p_limit INTEGER DEFAULT 4)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_claim UUID := gen_random_uuid();
    v_out   JSONB;
BEGIN
    WITH next_up AS (
        SELECT DISTINCT ON (v.endpoint_id) v.id, v.next_attempt_at
          FROM public.developer_webhook_events v
          JOIN public.developer_webhook_endpoints e ON e.id = v.endpoint_id AND e.revoked_at IS NULL
          JOIN public.users u ON u.id = e.user_id AND u.deleted_at IS NULL
         WHERE v.state = 'pending' AND v.next_attempt_at <= now() AND v.attempts < 6
           AND (v.claimed_until IS NULL OR v.claimed_until < now())
           AND private.developer_client_approved(u.auth_id, e.client_id)
         ORDER BY v.endpoint_id, v.next_attempt_at, v.id
    ), picked AS (
        SELECT v.id FROM public.developer_webhook_events v JOIN next_up n ON n.id = v.id
         WHERE v.state = 'pending' AND (v.claimed_until IS NULL OR v.claimed_until < now())
         ORDER BY n.next_attempt_at, v.id
         LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 4), 20)) FOR UPDATE OF v SKIP LOCKED
    ), claimed AS (
        UPDATE public.developer_webhook_events v
           SET claim_key = v_claim, claimed_until = now() + interval '2 minutes', attempts = v.attempts + 1
          FROM picked WHERE v.id = picked.id RETURNING v.*
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'claim_key', c.claim_key, 'webhook_id', c.endpoint_id,
               'url', e.url, 'type', c.event_type, 'occurred_at', c.occurred_at, 'job_id', c.job_id)), '[]'::jsonb)
      INTO v_out
      FROM claimed c JOIN public.developer_webhook_endpoints e ON e.id = c.endpoint_id;
    RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.developer_webhook_claim(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.developer_webhook_claim(INTEGER) TO service_role;

-- ── Sweep step 3: record the outcome ─────────────────────────────────────────
-- Retries after 1, 5, 30, 120 and 360 minutes; the sixth failure closes it.
-- A failure also holds back the address's other messages, so a dead address cannot use up every claim.
CREATE OR REPLACE FUNCTION public.developer_webhook_settle(
    p_id UUID, p_claim_key UUID, p_delivered BOOLEAN, p_status INTEGER, p_error TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_row   public.developer_webhook_events%ROWTYPE;
    v_state TEXT;
    v_wait  INTERVAL;
BEGIN
    SELECT * INTO v_row FROM public.developer_webhook_events WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR v_row.state <> 'pending' OR v_row.claim_key IS DISTINCT FROM p_claim_key THEN
        RETURN jsonb_build_object('ok', false, 'code', 'CLAIM_LOST');
    END IF;
    v_state := CASE WHEN p_delivered IS TRUE THEN 'delivered' WHEN v_row.attempts >= 6 THEN 'failed' ELSE 'pending' END;
    v_wait := make_interval(mins => (ARRAY[1, 5, 30, 120, 360, 360])[v_row.attempts]);
    UPDATE public.developer_webhook_events
       SET state = v_state, claim_key = NULL, claimed_until = NULL,
           last_status = CASE WHEN p_status BETWEEN 100 AND 599 THEN p_status END,
           last_error = CASE WHEN p_delivered IS TRUE THEN NULL ELSE left(COALESCE(p_error, 'send_failed'), 120) END,
           next_attempt_at = CASE WHEN v_state = 'pending'
               THEN now() + v_wait ELSE next_attempt_at END,
           settled_at = CASE WHEN v_state = 'pending' THEN NULL ELSE now() END
     WHERE id = p_id;
    IF v_state <> 'delivered' THEN
        WITH held AS (
            SELECT id FROM public.developer_webhook_events
             WHERE endpoint_id = v_row.endpoint_id AND id <> p_id AND state = 'pending'
               AND next_attempt_at < now() + v_wait AND (claimed_until IS NULL OR claimed_until < now())
             ORDER BY id FOR UPDATE SKIP LOCKED
        )
        UPDATE public.developer_webhook_events v SET next_attempt_at = now() + v_wait FROM held WHERE v.id = held.id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'state', v_state);
END $$;
REVOKE ALL ON FUNCTION public.developer_webhook_settle(UUID, UUID, BOOLEAN, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.developer_webhook_settle(UUID, UUID, BOOLEAN, INTEGER, TEXT) TO service_role;

-- ── Account deletion hook (ADR-0111) ─────────────────────────────────────────
-- Same transaction as erase_account; the events go with their address.
CREATE OR REPLACE FUNCTION private.developer_webhooks_forget_erased_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
        DELETE FROM public.developer_webhook_endpoints WHERE user_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.developer_webhooks_forget_erased_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS users_developer_webhooks_forget_erased ON public.users;
CREATE TRIGGER users_developer_webhooks_forget_erased
    AFTER UPDATE OF deleted_at ON public.users
    FOR EACH ROW EXECUTE FUNCTION private.developer_webhooks_forget_erased_user();

NOTIFY pgrst, 'reload schema';
