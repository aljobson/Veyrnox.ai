-- 0674 — Activate the paid-proved CRUN Nano Banana Pro and Qwen Voice Design routes.
--
-- Evidence (owner account, CRUN playground and logs, 2026-12-10; one sample per contract):
--
-- * Nano Banana Pro text: task 47c0c7bf-82bb-4553-a332-b2e00b58cbb2, success in 31 s, 8 credits,
--   2,048 x 2,048 JPEG, 2,555,837 bytes. The inspected image is a clean blue ceramic teapot on white linen at
--   sunrise, follows the prompt and has no text or watermark. The submitted JSON had no img_urls and requested
--   PNG; CRUN returned JPEG. The product contract consumes an image URL and does not promise a file encoding.
-- * Nano Banana Pro edit: task 4f7ee916-8064-44c3-bd9d-35c3f87f9282, success in 21 s, 8 credits,
--   2,048 x 2,048 JPEG, 2,033,077 bytes. The request carried two reference images and returned a clean,
--   prompt-faithful red paper boat at dawn with no text or watermark. Reference fidelity was not measured.
-- * Qwen Voice Design: task c49c348c-6dea-4095-9d21-88d4c44b3886, success in 20 s, 8 credits,
--   113,371-byte MP3, 24 kHz mono, 5.664 s for a 62-character English line. The file was downloaded and parsed;
--   listening quality, other languages and the 600-character ceiling are not established by this sample.
--
-- All three outputs came from static.mediaoss.bar, already on CRUN's exact R2-copy allowlist. At the owner's actual
-- top-up rate, 8 / 206 = $0.0388. The current 3,245-microusd ADR-0037 floor requires 12 Veyrnox credits, so both
-- 9-credit Nano offers move to 12. The inactive 28-credit Voice Design offer keeps its existing price.
--
-- Nano text keeps GrsAI second and kie third. Nano edit keeps GrsAI second. Voice Design keeps its documented fal
-- endpoint as an unproved standby candidate; it cannot fail over until a separate paid fal proof activates it.
-- Deploy the Worker adapter and capability records before applying. Idempotent. Rollback: a forward migration that
-- reorders each Nano offer to GrsAI first and makes Voice Design inactive with its CRUN route on standby.

BEGIN;

-- Preserve the original fal candidate before the catalog dispatch moves to CRUN. It remains dark because it has no
-- paid output/bill proof yet.
INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
SELECT 'qwen-3-tts-voice-design', 'fal', 'fal-ai/qwen-3-tts/voice-design/1.7b', 0.0900,
       'per_generation', NULL,
       (SELECT COALESCE(max(priority), 0) + 1 FROM public.model_routes
         WHERE model_id = 'qwen-3-tts-voice-design'),
       'standby', 'official'
 WHERE EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'qwen-3-tts-voice-design')
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE r RECORD; affected BIGINT; reordered JSONB;
BEGIN
    UPDATE public.model_catalog
       SET credits_5s = 12, updated_at = statement_timestamp()
     WHERE id IN ('nano-banana-pro-grsai', 'nano-banana-pro-edit-grsai') AND credits_5s IN (9, 12);
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected two Nano Pro offers to reprice at 12 credits, updated %', affected;
    END IF;

    FOR r IN SELECT * FROM (VALUES
        ('nano-banana-pro-grsai', 'crun:google/nano-banana-pro', 12,
         'proof 2026-12-10 (owner): google/nano-banana-pro text, task 47c0c7bf-82bb-4553-a332-b2e00b58cbb2 success in 31 s, 8 credits, 2048x2048 JPEG 2555837 bytes from static.mediaoss.bar; inspected blue teapot follows prompt, no text/watermark; submitted JSON had no img_urls and requested PNG, provider returned JPEG; product promises image URL not encoding; one sample'),
        ('nano-banana-pro-edit-grsai', 'crun:google/nano-banana-pro-edit', 12,
         'proof 2026-12-10 (owner): google/nano-banana-pro with two img_urls, task 4f7ee916-8064-44c3-bd9d-35c3f87f9282 success in 21 s, 8 credits, 2048x2048 JPEG 2033077 bytes from static.mediaoss.bar; inspected red paper boat follows prompt, no text/watermark; reference fidelity not measured; one sample'),
        ('qwen-3-tts-voice-design', 'crun:qwen3-tts/voice-design', 28,
         'proof 2026-12-10 (owner): qwen3-tts/voice-design, task c49c348c-6dea-4095-9d21-88d4c44b3886 success in 20 s, 8 credits, 113371-byte MP3 24kHz mono 5.664 s from static.mediaoss.bar for 62 English characters; file downloaded and parsed; listening quality, other languages and 600-char ceiling not proved; one sample')
    ) AS v(model_id, endpoint, credits, parity)
    LOOP
        UPDATE public.model_routes
           SET state = 'active', parity_record = r.parity, updated_at = statement_timestamp()
         WHERE model_id = r.model_id AND supplier = 'crun' AND endpoint = r.endpoint
           AND cost_per_unit = 0.0388 AND cost_unit = 'per_generation' AND billing_seconds IS NULL
           AND provenance = 'licensed_reseller' AND state IN ('standby', 'active');
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected <> 1 THEN
            RAISE EXCEPTION 'Expected one paid-proved CRUN route to activate on %, updated %', r.model_id, affected;
        END IF;

        IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = r.model_id AND provider <> 'crun') THEN
            SELECT public.model_route_reorder(
                r.model_id,
                (SELECT array_agg(id ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority)
                   FROM public.model_routes WHERE model_id = r.model_id AND state = 'active'),
                'CRUN first after paid image/audio proofs 2026-12-10 (0674)'
            ) INTO reordered;
            IF reordered->>'ok' IS DISTINCT FROM 'true' THEN
                RAISE EXCEPTION 'Could not put CRUN first for %: %', r.model_id, reordered;
            END IF;
        END IF;

        SELECT count(*) INTO affected FROM public.model_catalog
         WHERE id = r.model_id AND provider = 'crun' AND provider_endpoint = r.endpoint
           AND provider_cost_per_unit = 0.0388 AND cost_unit = 'per_generation' AND billing_seconds IS NULL
           AND credits_5s = r.credits AND round(0.0388 * 100000) <= r.credits * 1796;
        IF affected <> 1 THEN
            RAISE EXCEPTION 'Expected % served by CRUN inside the margin floor, found % rows', r.model_id, affected;
        END IF;
    END LOOP;

    UPDATE public.model_catalog SET active = true, updated_at = statement_timestamp()
     WHERE id = 'qwen-3-tts-voice-design' AND provider = 'crun'
       AND provider_endpoint = 'crun:qwen3-tts/voice-design' AND modality = 'text-to-speech'
       AND credits_5s = 28 AND provider_cost_per_unit = 0.0388 AND cost_unit = 'per_generation'
       AND billing_seconds IS NULL AND gated_flag = false;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one Voice Design catalog activation, updated %', affected;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.model_catalog
                    WHERE id = 'qwen-3-tts-voice-design' AND active AND provider = 'crun'
                      AND provider_endpoint = 'crun:qwen3-tts/voice-design') THEN
        RAISE EXCEPTION 'Voice Design did not activate on CRUN';
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE (model_id = 'nano-banana-pro-grsai' AND priority = 1 AND state = 'active'
            AND supplier = 'crun' AND endpoint = 'crun:google/nano-banana-pro')
        OR (model_id = 'nano-banana-pro-edit-grsai' AND priority = 1 AND state = 'active'
            AND supplier = 'crun' AND endpoint = 'crun:google/nano-banana-pro-edit')
        OR (model_id = 'qwen-3-tts-voice-design' AND priority = 1 AND state = 'active'
            AND supplier = 'crun' AND endpoint = 'crun:qwen3-tts/voice-design');
    IF affected <> 3 THEN
        RAISE EXCEPTION 'Expected three CRUN primary routes, found %', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE (model_id = 'nano-banana-pro-grsai' AND priority = 2 AND state = 'active' AND supplier = 'grsai')
        OR (model_id = 'nano-banana-pro-grsai' AND priority = 3 AND state = 'active' AND supplier = 'kie')
        OR (model_id = 'nano-banana-pro-edit-grsai' AND priority = 2 AND state = 'active' AND supplier = 'grsai')
        OR (model_id = 'qwen-3-tts-voice-design' AND priority = 2 AND state = 'standby'
            AND supplier = 'fal' AND endpoint = 'fal-ai/qwen-3-tts/voice-design/1.7b'
            AND parity_record IS NULL);
    IF affected <> 4 THEN
        RAISE EXCEPTION 'Expected preserved image/audio secondary routes, found %', affected;
    END IF;
END $$;

COMMIT;
