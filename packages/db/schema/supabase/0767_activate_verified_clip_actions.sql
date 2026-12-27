-- Run after the generation Worker with the seedance25 rollout switch is live.
-- Signed uploads reached storage on 2026-12-27. The 4.5s source produced a 4.375s
-- restyle and a separate 5s extension. Final supplier charges were 217.54 and 233.77.
-- Keep the existing 0598 spend guard, price, media restrictions and 5s billing units.
-- To close both paths immediately, disable seedance25. A forward rollback must also
-- return just these routes to standby and these two offers to inactive and gated.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $activation$
DECLARE
    offer RECORD;
    affected INTEGER;
BEGIN
    -- A newly provisioned database has no delivery history. Leave both offers
    -- inactive there. Once jobs exist, require both receipts or abort atomically.
    IF NOT EXISTS (SELECT 1 FROM public.jobs) THEN
        RAISE NOTICE 'No delivery history. The two clip offers remain gated.';
        RETURN;
    END IF;

    FOR offer IN SELECT * FROM (VALUES
        ('seedance-2.5-edit', 'crun:bytedance/seedance2-5-r2v:edit', 417, 1.3480, '7c61b0be'),
        ('seedance-2.5-extend', 'crun:bytedance/seedance2-5-r2v:extend', 429, 1.3880, 'd14ac335')
    ) AS expected(id, endpoint, credits, unit_cost, proof)
    LOOP
        PERFORM 1 FROM public.model_catalog c
         WHERE c.id = offer.id AND c.provider = 'crun' AND c.provider_endpoint = offer.endpoint
           AND c.modality = 'video-to-video' AND c.credits_5s = offer.credits
           AND c.provider_cost_per_unit = offer.unit_cost AND c.cost_unit = 'per_second'
           AND c.billing_seconds = 5 AND c.free_allowance_per_day = 0
           AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * 3245
           AND NOT c.active AND c.gated_flag
           FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Unexpected clip offer or price for %', offer.id; END IF;

        IF (SELECT count(*) FROM public.model_routes r WHERE r.model_id = offer.id) <> 1 THEN
            RAISE EXCEPTION 'Unexpected route count for %', offer.id;
        END IF;

        -- A prefix alone is insufficient. Require one matching paid proof in the test window.
        IF (SELECT count(*) FROM public.jobs j
             WHERE j.created_at >= '2026-12-27 00:23:00+00' AND j.created_at < '2026-12-27 00:25:00+00'
               AND j.model_id = offer.id AND left(j.id::text, 8) = offer.proof
               AND j.state = 'STORED' AND j.provider = 'crun' AND j.provider_job_id IS NOT NULL
               AND j.credits = offer.credits AND j.inputs->>'owner_proof' = 'true'
               AND j.inputs->'seedance25_billing'->>'units' = '1'
               AND j.inputs->'seedance25_billing'->>'credits' = offer.credits::text) <> 1 THEN
            RAISE EXCEPTION 'Missing verified delivery for %', offer.id;
        END IF;

        UPDATE public.model_routes
           SET state = 'active', updated_at = now(),
               parity_record = parity_record || ' Signed R2 delivery and final charge verified 2026-12-27, job ' || offer.proof || '.'
         WHERE model_id = offer.id AND supplier = 'crun' AND endpoint = offer.endpoint
           AND priority = 1 AND state = 'standby' AND provenance = 'licensed_reseller'
           AND cost_per_unit = offer.unit_cost AND cost_unit = 'per_second' AND billing_seconds = 5
           AND margin_waiver_note IS NULL AND breaker_opened_at IS NULL AND consecutive_failures = 0
           AND position('56f01a0a-3be4-4574-987e-c87bdaa6af42' in parity_record) > 0
           AND position('a0e30731-2552-47fd-91ae-f15a0f0395b0' in parity_record) > 0;
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected <> 1 THEN RAISE EXCEPTION 'Unexpected clip route for %', offer.id; END IF;

        UPDATE public.model_catalog
           SET active = true, gated_flag = false, updated_at = now()
         WHERE id = offer.id AND NOT active AND gated_flag;
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected <> 1 THEN RAISE EXCEPTION 'Could not activate %', offer.id; END IF;
    END LOOP;
END
$activation$;

COMMIT;
