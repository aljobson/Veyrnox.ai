-- Owner validation only. No public catalogue or active route. Unit costs are
-- estimates at 206 supplier credits/USD, per image or per five seconds.
-- Activation is a separate decision after a stored job and a final receipt.
BEGIN;
DO $trials$
DECLARE offer record;
BEGIN
    FOR offer IN SELECT * FROM (VALUES
        ('happywan-prime', 'HappyWan Prime', 'crun:happywan-prime-t2v', 'text-to-video', 115, 173),
        ('kling-4.5-preview', 'Kling 4.5 Preview', 'crun:kling/4-5-preview-t2v', 'text-to-video', 60, 90),
        ('muse-video-2', 'Muse Video 2.0', 'crun:muse-video-2-t2v', 'text-to-video', 15, 23),
        ('gpt-image-2.6', 'GPT Image 2.6', 'crun:openai/gpt-image-2-6', 'text-to-image', 2, 3),
        ('gpt-image-2.5', 'GPT Image 2.5', 'crun:openai/gpt-image-2-5', 'text-to-image', 2, 3)
    ) AS plan(id, label, endpoint, modality, supplier_credits, credits)
    LOOP
        IF offer.credits < ceil(offer.supplier_credits * 1.5)
           OR offer.supplier_credits * 1000000 > offer.credits * 206 * 3245 THEN
            RAISE EXCEPTION 'Trial price below floor for %', offer.id;
        END IF;
        INSERT INTO public.model_catalog
            (id, name, provider, provider_endpoint, modality, credits_5s, provider_cost_per_unit,
             cost_unit, billing_seconds, gated_flag, active, free_allowance_per_day)
        VALUES (offer.id, offer.label, 'crun', offer.endpoint, offer.modality, offer.credits,
                round(offer.supplier_credits / 206.0, 4), 'per_generation', NULL, true, false, 0)
        ON CONFLICT (id) DO NOTHING;
        PERFORM 1 FROM public.model_catalog c
          WHERE c.id = offer.id AND c.provider = 'crun' AND c.provider_endpoint = offer.endpoint
            AND c.modality = offer.modality AND c.credits_5s = offer.credits AND c.cost_unit = 'per_generation'
            AND c.provider_cost_per_unit = round(offer.supplier_credits / 206.0, 4)
            AND c.provider_cost_per_unit * 1000000 <= c.credits_5s * 3245
            AND c.billing_seconds IS NULL AND NOT c.active AND c.gated_flag AND c.free_allowance_per_day = 0
          FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Unexpected trial row for %', offer.id; END IF;
        INSERT INTO public.model_routes
            (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance, parity_record)
        VALUES (offer.id, 'crun', offer.endpoint, round(offer.supplier_credits / 206.0, 4),
                'per_generation', NULL, 1, 'standby', 'licensed_reseller',
                'Private estimate only. Stored delivery and final billing review required before activation.')
        ON CONFLICT DO NOTHING;
        IF (SELECT count(*) FROM public.model_routes WHERE model_id = offer.id) <> 1 OR NOT EXISTS (
            SELECT 1 FROM public.model_routes r WHERE r.model_id = offer.id AND r.supplier = 'crun'
              AND r.endpoint = offer.endpoint AND r.priority = 1 AND r.state = 'standby'
              AND r.provenance = 'licensed_reseller' AND r.cost_per_unit = round(offer.supplier_credits / 206.0, 4)
              AND r.cost_unit = 'per_generation' AND r.billing_seconds IS NULL AND r.margin_waiver_note IS NULL
              AND r.breaker_opened_at IS NULL AND r.consecutive_failures = 0
        ) THEN RAISE EXCEPTION 'Unexpected trial route for %', offer.id; END IF;
    END LOOP;
END $trials$;
COMMIT;
