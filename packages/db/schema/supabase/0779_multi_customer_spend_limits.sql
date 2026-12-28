-- Room for several customers at once (ADR-0323 amendment 1).
--
-- One account may use $15 of supplier spend an hour, but Crun and fal were each
-- capped at $10 an hour for everybody together, so one busy account could refuse
-- every other customer. The provider caps now sit above several full accounts.
--
-- This raises what a day can cost: Crun and fal together go from $50 to $225.
-- Unchanged on purpose: the per-account limits, the per-job limit and the
-- $250 overall day limit.
-- admission_open is not written, so a paused supplier stays paused.

DO $$
DECLARE affected INTEGER;
BEGIN
    -- Lock order matches private.provider_spend_reserve: global, then provider.
    UPDATE public.provider_spend_policy
       SET global_hour_microusd = 75000000, updated_at = now()
     WHERE singleton;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one global spend policy, updated %', affected;
    END IF;

    UPDATE public.provider_spend_provider_policy
       SET hour_microusd = 50000000, day_microusd = 150000000, updated_at = now()
     WHERE provider = 'crun';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one crun spend policy, updated %', affected;
    END IF;

    UPDATE public.provider_spend_provider_policy
       SET hour_microusd = 30000000, day_microusd = 75000000, updated_at = now()
     WHERE provider = 'fal';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one fal spend policy, updated %', affected;
    END IF;
END $$;
