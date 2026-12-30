-- 0784_x_analytics_reads.sql: ADR-0061 amendment 2026-12-30.
--
-- X charges for every post it returns, and the analytics sweep read the
-- latest 100 posts of every connected X account whatever had changed. This
-- claim says how far back to read, and leaves out X accounts whose owner has
-- no Publish Plan and so cannot open the numbers.
--
-- Additive and idempotent. The 0188 claim stays for the previous release.

ALTER TABLE public.social_analytics_sync ADD COLUMN IF NOT EXISTS wide_read_at TIMESTAMPTZ NULL;
COMMENT ON COLUMN public.social_analytics_sync.wide_read_at IS
    'When a read of more than the last 7 days was last claimed. It succeeded if last_ok_at is later (0784).';

-- ── claim_social_analytics_reads: the accounts due a fetch, and how far back ─
-- The 0188 claim plus read_since, the oldest post worth asking for. NULL means
-- no limit, which is every network but X. For X:
--   * nothing read for 30 days, or ever: no limit;
--   * no successful wide read in the last 7 days: the last 30 days;
--   * otherwise: the last 7 days.
-- A wide read that failed leaves last_ok_at behind wide_read_at, so the next
-- turn asks for it again. p_paid_only skips X accounts without a live plan;
-- they stay due, so a new plan is read on the next tick.
CREATE OR REPLACE FUNCTION public.claim_social_analytics_reads(
    p_limit INTEGER, p_networks TEXT[], p_paid_only BOOLEAN
)
RETURNS TABLE (
    account_id UUID, network TEXT, external_account_id TEXT,
    access_token_enc BYTEA, refresh_token_enc BYTEA, token_expires_at TIMESTAMPTZ, scopes_granted TEXT[],
    read_since TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
    INSERT INTO public.social_analytics_sync (account_id)
    SELECT a.id FROM public.social_accounts a
    WHERE a.status = 'active' AND a.network = ANY(COALESCE(p_networks, '{}'))
    ON CONFLICT (account_id) DO NOTHING;

    RETURN QUERY
    WITH due AS (
        SELECT s.account_id AS id,
            CASE
                WHEN a.network <> 'twitter' THEN 'all'
                WHEN s.last_ok_at IS NULL OR s.last_ok_at < now() - INTERVAL '30 days' THEN 'first'
                WHEN s.wide_read_at IS NULL OR s.wide_read_at <= now() - INTERVAL '7 days'
                    OR s.last_ok_at < s.wide_read_at THEN 'month'
                ELSE 'week'
            END AS span
        FROM public.social_analytics_sync s
        JOIN public.social_accounts a ON a.id = s.account_id
        JOIN public.social_brands b ON b.id = a.brand_id
        JOIN public.users u ON u.id = b.owner_user_id
        WHERE s.next_sync_at <= now()
          AND a.status = 'active' AND a.access_token_enc IS NOT NULL
          AND a.network = ANY(COALESCE(p_networks, '{}'))
          AND CASE WHEN a.network = 'twitter' AND COALESCE(p_paid_only, true)
              THEN public.read_social_publish_entitlement(u.auth_id)->>'tier' IS NOT DISTINCT FROM 'publish'
              ELSE true END
        ORDER BY s.next_sync_at
        LIMIT LEAST(GREATEST(COALESCE(p_limit, 0), 0), 50)
        FOR UPDATE OF s SKIP LOCKED
    ), claimed AS (
        UPDATE public.social_analytics_sync s
        SET next_sync_at = now() + INTERVAL '6 hours',
            wide_read_at = CASE WHEN due.span IN ('first', 'month') THEN now() ELSE s.wide_read_at END
        FROM due WHERE s.account_id = due.id
        RETURNING s.account_id AS id, due.span
    )
    SELECT a.id, a.network, a.external_account_id,
           a.access_token_enc, a.refresh_token_enc, a.token_expires_at, a.scopes_granted,
           CASE c.span WHEN 'month' THEN now() - INTERVAL '30 days' WHEN 'week' THEN now() - INTERVAL '7 days' END
    FROM claimed c JOIN public.social_accounts a ON a.id = c.id;
END $$;

REVOKE ALL ON FUNCTION public.claim_social_analytics_reads(INTEGER, TEXT[], BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_social_analytics_reads(INTEGER, TEXT[], BOOLEAN) TO service_role;
