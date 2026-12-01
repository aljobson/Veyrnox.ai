-- 0651 — Relist Music Pro (ace-step-1.5), the only offer that makes Custom songs.
--
-- OWNER DECISION (2026-11-30): 0621 kept this offer inactive "until it has its own
-- create-to-library evidence". A production read that day found no Music job for it on
-- Crun, and staging cannot run one (no Crun Suno schema). The owner chose to collect the
-- evidence in production: apply this at a quiet time, create one Custom song at once,
-- and apply the switch-off migration if it does not reach the Library (ADR-0376
-- amendment 2). This migration is NOT evidence that the Custom path works.
--
-- Why 0611 does not apply: its two stalled jobs went through the generic gateway, which
-- now refuses both Music ids before any debit (MUSIC_ONLY_MODEL_IDS).
--
-- Catalog and routes only: no job, quote, ledger or balance is read or written. The paid
-- plan check stays in the quote and submit functions. Idempotent. Deterministic on a
-- fresh replay, where fal is first and Crun is an unverified standby, and in production,
-- where Crun is already first.

BEGIN;

DO $$
DECLARE
    affected BIGINT;
    reordered JSONB;
BEGIN
    -- COALESCE keeps the evidence text already recorded in production.
    UPDATE public.model_routes
       SET state = 'active',
           provenance = 'licensed_reseller',
           parity_record = COALESCE(parity_record,
             'owner decision 2026-11-30 (ADR-0376 amendment 2): CRUN Suno v6 custom probe task 838759d0-0003-45f2-8dce-0d0440e58a0e on 2026-11-23, and ace-step on the same endpoint and dispatch reaching STORED; create-to-library proof for this offer pending'),
           updated_at = statement_timestamp()
     WHERE model_id = 'ace-step-1.5'
       AND supplier = 'crun'
       AND endpoint = 'crun:suno/music-generate'
       AND cost_per_unit = 0.0583
       AND cost_unit = 'per_generation'
       AND billing_seconds IS NULL
       AND state IN ('standby', 'active')
       AND provenance IN ('unverified', 'licensed_reseller');
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one ace-step-1.5 Crun route to activate, updated %', affected;
    END IF;

    IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'ace-step-1.5' AND provider <> 'crun') THEN
        SELECT public.model_route_reorder(
            'ace-step-1.5',
            (SELECT array_agg(id ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority)
               FROM public.model_routes
              WHERE model_id = 'ace-step-1.5' AND state = 'active'),
            'Music Pro CRUN route first (0651)'
        ) INTO reordered;
        IF reordered->>'ok' IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'Could not put the CRUN route first for ace-step-1.5: %', reordered;
        END IF;
    END IF;

    -- 12 is the fal-cost price a fresh replay carries after 0641; 18 is production.
    UPDATE public.model_catalog
       SET active = true,
           credits_5s = 18,
           updated_at = statement_timestamp()
     WHERE id = 'ace-step-1.5'
       AND modality = 'text-to-audio'
       AND provider = 'crun'
       AND provider_endpoint = 'crun:suno/music-generate'
       AND credits_5s IN (12, 18)
       AND provider_cost_per_unit = 0.0583
       AND cost_unit = 'per_generation'
       AND billing_seconds IS NULL
       AND NOT gated_flag;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one ace-step-1.5 Music offer to reactivate, updated %', affected;
    END IF;

    IF private.crun_suno_margin_ok(18, 0.0583) IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'ace-step-1.5 margin assertion failed at 18 credits';
    END IF;

    IF (SELECT count(*)
          FROM public.model_routes
         WHERE model_id = 'ace-step-1.5'
           AND state = 'active'
           AND breaker_opened_at IS NULL
           AND parity_record IS NOT NULL
           AND btrim(parity_record) <> ''
           AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:suno/music-generate'
                 AND provenance = 'licensed_reseller')
             OR (priority = 2 AND supplier = 'fal' AND endpoint = 'fal-ai/ace-step-1.5'))) <> 2 THEN
        RAISE EXCEPTION 'Expected CRUN first and fal second for ace-step-1.5';
    END IF;

    IF private.music_active_provider_contract('ace-step-1.5') IS DISTINCT FROM 'crun-suno-v1' THEN
        RAISE EXCEPTION 'ace-step-1.5 must quote under crun-suno-v1';
    END IF;
END $$;

COMMIT;
