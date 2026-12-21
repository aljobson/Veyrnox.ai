-- 0725 — Seedance 2.0 Photo, MiniMax Hailuo 02 and Wan 2.5: Crun first, kie second (ADR-0256). Owner decision 2026-12-21
-- (PR-7): Crun first with a parity record, the current kie route kept as the fallback, and Wan 2.5 repriced to 180 credits
-- per 5 s, which is ceil(120 Crun credits x 1.5). Seedance stays at 317 and Hailuo at 47.
--
-- Evidence (the owner's paid probes, 2026-12-21, one sample each, Crun task info read back after success):
--   bytedance/seedance2-0-i2v: task 546f9009-006b-4c70-8309-4bb840358ebc, success in 124 s, 143.43 credits = $0.6963,
--     one public JPEG as img_urls, 720p 16:9 5 s audio on; MP4 5.088 s, 1280x720, video and audio tracks.
--   minimax/hailuo-02: task 0a8eccfa-e695-42bb-adef-bcc2dc6056ae, success in 73 s, 30 credits = $0.1456,
--     768P 6 s, prompt_optimizer off; MP4 5.875 s, 1366x768, video only (kie's Hailuo has no sound either).
--   wan/2-5-preview-t2v: task e10f8672-7535-4dfe-a432-52cae13ef4ad, success in 94 s, 120 credits = $0.5825,
--     720P 16:9 5 s, prompt_extend off, single shot; MP4 5.042 s, 1280x720, video and audio tracks.
-- Cost at 206 Crun credits per $1 (0641). Floor at 3,245 micro-dollars a credit:
--   Seedance 317 x 0.003245 = $1.0287 >= Crun $0.6963 and kie $1.0250.
--   Hailuo    47 x 0.003245 = $0.1525 >= Crun $0.1456 and kie $0.1500.
--   Wan      180 x 0.003245 = $0.5841 >= Crun $0.5825 and kie $0.3000 (93 credits would be $0.3018, below Crun).
-- NOT established: what a 10 s Seedance or Wan clip is charged (estimate-credits said 290, marked estimated, and 240),
-- the charge in Crun's own log, which model made each clip beyond Crun's model id and model_version, the frames (not
-- viewed), and other aspect ratios.
--
-- A job with a source picture never hops (Failover canHop), so the Seedance kie route is recorded but cannot fire for a
-- Seedance Photo job: a Crun refusal is refunded. Hailuo and Wan (text only) can hop to kie.
--
-- Music Video: private.mv716_models() still names the kie endpoints for hailuo-02-kie and wan-2.5-kie, and
-- private.mv716_price() refuses a quote unless the catalog row's provider and endpoint match it. After this migration
-- those two Music Video shot models stop quoting until a decision moves them (see the PR). Seedance Photo is not a
-- Music Video model.
--
-- Order matters: the margin-floor trigger checks the catalog row when the reorder copies Crun's cost onto it, so the Wan
-- price rises to 180 first. Deploy the Worker with this PR BEFORE applying this (it must know the three Crun models).
-- Each statement names the exact rows and asserts the count. Idempotent. No DELETE. Existing jobs keep their debit.
-- Rollback: a forward migration with model_route_reorder (kie first); the Wan price is a separate owner decision.

BEGIN;

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
SELECT v.model_id, 'crun', v.endpoint, v.cost, 'per_second', v.billing,
       (SELECT COALESCE(max(x.priority), 0) + 1 FROM public.model_routes x WHERE x.model_id = v.model_id),
       'standby', 'licensed_reseller'
  FROM (VALUES
        ('seedance-2.0-photo-kie', 'crun:bytedance/seedance2-0-i2v', 0.6963, 5),
        ('hailuo-02-kie', 'crun:minimax/hailuo-02', 0.1456, 6),
        ('wan-2.5-kie', 'crun:wan/2-5-preview-t2v', 0.5825, 5)) AS v(model_id, endpoint, cost, billing)
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE affected BIGINT; total BIGINT := 0;
BEGIN
    UPDATE public.model_routes
       SET parity_record = 'probe 2026-12-21 (owner): bytedance/seedance2-0-i2v, task 546f9009-006b-4c70-8309-4bb840358ebc success after 124 s, 143.43 credits ($0.6963); one picture, 720p 16:9 5 s audio on; clip 5.088 s 1280x720 with audio; frames not viewed; one sample',
           state = 'active', updated_at = now()
     WHERE model_id = 'seedance-2.0-photo-kie' AND supplier = 'crun' AND endpoint = 'crun:bytedance/seedance2-0-i2v'
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_second' AND billing_seconds = 5
       AND cost_per_unit = 0.6963 AND state IN ('standby', 'active');
    GET DIAGNOSTICS affected = ROW_COUNT; total := total + affected;
    UPDATE public.model_routes
       SET parity_record = 'probe 2026-12-21 (owner): minimax/hailuo-02, task 0a8eccfa-e695-42bb-adef-bcc2dc6056ae success after 73 s, 30 credits ($0.1456); 768P 6 s; clip 5.875 s 1366x768, no audio; frames not viewed; one sample',
           state = 'active', updated_at = now()
     WHERE model_id = 'hailuo-02-kie' AND supplier = 'crun' AND endpoint = 'crun:minimax/hailuo-02'
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_second' AND billing_seconds = 6
       AND cost_per_unit = 0.1456 AND state IN ('standby', 'active');
    GET DIAGNOSTICS affected = ROW_COUNT; total := total + affected;
    UPDATE public.model_routes
       SET parity_record = 'probe 2026-12-21 (owner): wan/2-5-preview-t2v, task e10f8672-7535-4dfe-a432-52cae13ef4ad success after 94 s, 120 credits ($0.5825); 720P 16:9 5 s; clip 5.042 s 1280x720 with audio; frames not viewed; one sample',
           state = 'active', updated_at = now()
     WHERE model_id = 'wan-2.5-kie' AND supplier = 'crun' AND endpoint = 'crun:wan/2-5-preview-t2v'
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_second' AND billing_seconds = 5
       AND cost_per_unit = 0.5825 AND state IN ('standby', 'active');
    GET DIAGNOSTICS affected = ROW_COUNT; total := total + affected;
    IF total <> 3 THEN
        RAISE EXCEPTION 'Expected three Crun routes to prove and activate (Seedance Photo, Hailuo 02, Wan 2.5), updated %', total;
    END IF;
END $$;

-- Wan 2.5 at 180 credits per 5 s before Crun's $0.5825 reaches the catalog row.
DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog SET credits_5s = 180, updated_at = now()
     WHERE id = 'wan-2.5-kie' AND active AND credits_5s IN (93, 180)
       AND cost_unit = 'per_second' AND billing_seconds = 5
       AND ((provider = 'kie' AND provider_endpoint = 'market:wan/2-5-text-to-video' AND provider_cost_per_unit = 0.3000)
         OR (provider = 'crun' AND provider_endpoint = 'crun:wan/2-5-preview-t2v' AND provider_cost_per_unit = 0.5825));
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one active wan-2.5-kie row to price at 180 credits, updated %', affected;
    END IF;
END $$;

DO $$
DECLARE m text; res jsonb;
BEGIN
    FOREACH m IN ARRAY ARRAY['seedance-2.0-photo-kie', 'hailuo-02-kie', 'wan-2.5-kie'] LOOP
        IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = m AND provider <> 'crun') THEN
            SELECT public.model_route_reorder(
                m,
                (SELECT array_agg(id ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority)
                   FROM public.model_routes WHERE model_id = m AND state = 'active'),
                'Crun first, kie second, parity 2026-12-21 (0725)'
            ) INTO res;
            IF NOT COALESCE((res->>'ok')::boolean, false) THEN
                RAISE EXCEPTION 'Could not put Crun first for %: %', m, res;
            END IF;
        END IF;
    END LOOP;
END $$;

DO $$
DECLARE affected BIGINT;
BEGIN
    SELECT count(*) INTO affected FROM public.model_catalog
     WHERE active AND provider = 'crun' AND cost_unit = 'per_second'
       AND ((id = 'seedance-2.0-photo-kie' AND provider_endpoint = 'crun:bytedance/seedance2-0-i2v'
             AND provider_cost_per_unit = 0.6963 AND billing_seconds = 5 AND credits_5s = 317)
         OR (id = 'hailuo-02-kie' AND provider_endpoint = 'crun:minimax/hailuo-02'
             AND provider_cost_per_unit = 0.1456 AND billing_seconds = 6 AND credits_5s = 47)
         OR (id = 'wan-2.5-kie' AND provider_endpoint = 'crun:wan/2-5-preview-t2v'
             AND provider_cost_per_unit = 0.5825 AND billing_seconds = 5 AND credits_5s = 180));
    IF affected <> 3 THEN
        RAISE EXCEPTION 'Expected Seedance Photo (317), Hailuo 02 (47) and Wan 2.5 (180) served by Crun, found % rows', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE state = 'active'
       AND ((model_id = 'seedance-2.0-photo-kie'
             AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:bytedance/seedance2-0-i2v')
               OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:bytedance/seedance-2' AND cost_per_unit = 1.0250)))
         OR (model_id = 'hailuo-02-kie'
             AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:minimax/hailuo-02')
               OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:hailuo/02-text-to-video-standard' AND cost_per_unit = 0.1500)))
         OR (model_id = 'wan-2.5-kie'
             AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:wan/2-5-preview-t2v')
               OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:wan/2-5-text-to-video' AND cost_per_unit = 0.3000))));
    IF affected <> 6 THEN
        RAISE EXCEPTION 'Expected Crun first and kie second on all three models, found % matching routes', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE model_id IN ('seedance-2.0-photo-kie', 'hailuo-02-kie', 'wan-2.5-kie') AND state = 'active';
    IF affected <> 6 THEN
        RAISE EXCEPTION 'Expected exactly two active routes on each of the three models, found %', affected;
    END IF;
END $$;

COMMIT;
