-- 0735 — Qwen Voice Design (qwen-3-tts-voice-design): 28 -> 78 credits, Crun cost $0.0388 -> $0.2524 a request.
--
-- Why: 0674 recorded 8 Crun credits from one paid task on 2026-12-10. Crun's public price list (crun.ai/pricing, read
-- 2026-12-24) now shows 52 credits a request for `qwen3-tts/voice-design`. 52 / 206 = $0.2524.
-- Price: ceil(52 x 1.5) = 78 (ADR-0383, ADR-0386). Floor: 78 x 0.003245 = $0.2531 >= $0.2524; 28 credits cover $0.0909.
--
-- NOT established: what Crun bills today. This rests on the list price; no task was run and no invoice was read.
-- BEFORE MERGING: ask Crun's free estimate-credits for `qwen3-tts/voice-design`. Merge only if it answers 52; a merged
-- file goes out with the next approved apply-migrations run. If it answers anything else, correct the figures here first.
--
-- One statement changes the catalog price and cost together: the margin-floor trigger refuses $0.2524 at 28 credits.
-- Routes, order, activation and limits are unchanged. Existing jobs keep their debit and refund what they paid.
-- No Worker deploy is needed. Idempotent. Rollback: a forward migration restoring both figures.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET credits_5s = 78, provider_cost_per_unit = 0.2524, updated_at = statement_timestamp()
     WHERE id = 'qwen-3-tts-voice-design' AND active AND modality = 'text-to-speech'
       AND provider = 'crun' AND provider_endpoint = 'crun:qwen3-tts/voice-design'
       AND cost_unit = 'per_generation' AND billing_seconds IS NULL
       AND ((credits_5s = 28 AND provider_cost_per_unit = 0.0388)
         OR (credits_5s = 78 AND provider_cost_per_unit = 0.2524));
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one active Voice Design row to price at 78 credits, updated %', affected;
    END IF;

    UPDATE public.model_routes
       SET cost_per_unit = 0.2524, updated_at = statement_timestamp()
     WHERE model_id = 'qwen-3-tts-voice-design' AND supplier = 'crun'
       AND endpoint = 'crun:qwen3-tts/voice-design' AND state = 'active' AND priority = 1
       AND cost_unit = 'per_generation' AND billing_seconds IS NULL
       AND cost_per_unit IN (0.0388, 0.2524);
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one active Crun Voice Design route to cost $0.2524, updated %', affected;
    END IF;
END $$;

COMMIT;
