-- Before enabling a text offer, require the deployed single-output contract
-- from #3589, an inspected owner's file and its settled supplier bill.
-- The prices below are per output at 206 supplier credits per USD.
-- To withdraw, set the named catalogue row inactive and gated and the route
-- back to standby in one transaction. No grants, credits or overrides change.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $activate$
DECLARE
    offer RECORD;
    affected integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.jobs) THEN
        RAISE NOTICE 'Empty installation. Leave all native trials gated.';
        RETURN;
    END IF;

    FOR offer IN SELECT * FROM (VALUES
        ('happywan-prime', 'crun:happywan-prime-t2v', 'text-to-video', 115, 173, '9d2c6506'),
        ('kling-4.5-preview', 'crun:kling/4-5-preview-t2v', 'text-to-video', 60, 90, 'dc350a7f'),
        ('muse-video-2', 'crun:muse-video-2-t2v', 'text-to-video', 15, 23, '1c632e81'),
        ('gpt-image-2.6', 'crun:openai/gpt-image-2-6', 'text-to-image', 2, 3, 'a2bf4764'),
        ('gpt-image-2.5', 'crun:openai/gpt-image-2-5', 'text-to-image', 2, 3, 'c621e5ca')
    ) AS proofs(id, endpoint, modality, billed, retail, prefix)
    LOOP
        -- Check both the conversion rule and the margin at the lowest retail
        -- rate. Require one exact, unwaived standby route and a paid delivery.
        IF offer.retail < ceil(1.5 * offer.billed)
           OR offer.billed * 1000000 > offer.retail * 206 * 3245 THEN
            RAISE EXCEPTION 'Unexpected margin for %', offer.id;
        END IF;
        PERFORM 1 FROM public.model_catalog c
         WHERE c.id = offer.id AND NOT c.active AND c.gated_flag AND c.free_allowance_per_day = 0
           AND c.provider = 'crun' AND c.provider_endpoint = offer.endpoint
           AND c.modality = offer.modality AND c.credits_5s = offer.retail
           AND c.cost_unit = 'per_generation' AND c.billing_seconds IS NULL
           AND c.provider_cost_per_unit = round(offer.billed / 206.0, 4)
           AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * 3245
         FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Unexpected trial price or state for %', offer.id; END IF;
        IF (SELECT count(*) FROM public.model_routes WHERE model_id = offer.id) <> 1 THEN
            RAISE EXCEPTION 'Unexpected route count for %', offer.id;
        END IF;

        IF (SELECT count(*) FROM public.jobs j
             WHERE j.model_id = offer.id AND left(j.id::text, 8) = offer.prefix
               AND j.created_at >= '2026-12-27 18:16:30+00' AND j.created_at < '2026-12-27 18:17:10+00'
               AND j.idempotency_key = 'native-check-' || offer.id || '-v1'
               AND j.state = 'STORED' AND j.provider = 'crun' AND j.provider_job_id IS NOT NULL
               AND j.credits = offer.retail AND j.inputs->>'owner_proof' = 'true'
               AND ((offer.modality = 'text-to-video' AND j.inputs->>'aspect_ratio' = '16:9'
                     AND j.inputs->>'duration_seconds' = '5')
                 OR (offer.modality = 'text-to-image' AND j.inputs->>'aspect_ratio' = '1:1'
                     AND j.inputs->>'duration_seconds' IS NULL))
               AND (SELECT count(*) = 1 AND sum(e.delta) = -offer.retail
                      FROM public.ledger_entries e WHERE e.job_id = j.id)
           ) <> 1 THEN RAISE EXCEPTION 'Missing verified delivery for %', offer.id; END IF;

        UPDATE public.model_routes
           SET state = 'active', updated_at = now(),
               parity_record = 'Owner output and final bill verified 2026-12-27, job '
                   || offer.prefix || ', ' || offer.billed || ' Crun credits. Single text output.'
         WHERE model_id = offer.id AND endpoint = offer.endpoint AND supplier = 'crun'
           AND priority = 1 AND state = 'standby' AND provenance = 'licensed_reseller'
           AND cost_per_unit = round(offer.billed / 206.0, 4) AND cost_unit = 'per_generation'
           AND billing_seconds IS NULL AND margin_waiver_note IS NULL
           AND breaker_opened_at IS NULL AND consecutive_failures = 0
           AND parity_record = 'Private estimate only. Stored delivery and final billing review required before activation.';
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected <> 1 THEN RAISE EXCEPTION 'Unexpected standby route for %', offer.id; END IF;
        UPDATE public.model_catalog SET active = true, gated_flag = false, updated_at = now()
         WHERE id = offer.id AND NOT active AND gated_flag;
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected <> 1 THEN RAISE EXCEPTION 'Unexpected activation for %', offer.id; END IF;
    END LOOP;
END
$activate$;
COMMIT;
