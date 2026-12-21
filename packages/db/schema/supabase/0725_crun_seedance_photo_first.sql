-- 0725 — Seedance 2.0 Photo (public id seedance-2.0-photo-a1): Crun first, kie second (ADR-0256). The price stays at 317
-- credits per 5 s. Owner decision 2026-12-21: "Seedance now, rest next" (Hailuo 02 and Wan 2.5 follow in a later PR).
--
-- Evidence (the owner's paid probe, 2026-12-21, one sample, Crun task info read back after success):
--   bytedance/seedance2-0-i2v: task 546f9009-006b-4c70-8309-4bb840358ebc, success in 124 s, 143.43 credits = $0.6963 at 206
--   Crun credits per $1 (0641); one public JPEG as img_urls, 720p 16:9 5 s audio on; MP4 5.088 s, 1280x720, video and audio.
-- Floor at 3,245 micro-dollars a credit: 317 x 0.003245 = $1.0287 >= Crun $0.6963 and kie $1.0250.
-- NOT established: what a 10 s clip is charged (estimate-credits said 290, marked estimated: 2 x 317 still covers it),
-- the charge in Crun's own log, which model made the clip beyond Crun's model id and model_version, the frames (not
-- viewed), other aspect ratios, real people, and Crun fetching our signed R2 links.
--
-- A job with a source picture never hops (Failover canHop), so the kie route is recorded second but cannot fire for a
-- Seedance Photo job: a Crun refusal is refunded. Seedance Photo is not a Music Video model.
--
-- Deploy the Worker with this PR BEFORE applying this (it must know crun:bytedance/seedance2-0-i2v).
-- Each statement names the exact rows and asserts the count. Idempotent. No DELETE. Existing jobs keep their debit.
-- Rollback: a forward migration with model_route_reorder (kie first).

BEGIN;

INSERT INTO public.model_routes
    (model_id, supplier, endpoint, cost_per_unit, cost_unit, billing_seconds, priority, state, provenance)
SELECT 'seedance-2.0-photo-kie', 'crun', 'crun:bytedance/seedance2-0-i2v', 0.6963, 'per_second', 5,
       (SELECT COALESCE(max(x.priority), 0) + 1 FROM public.model_routes x WHERE x.model_id = 'seedance-2.0-photo-kie'),
       'standby', 'licensed_reseller'
ON CONFLICT (model_id, supplier, endpoint) DO NOTHING;

DO $$
DECLARE affected BIGINT; res jsonb;
BEGIN
    UPDATE public.model_routes
       SET parity_record = 'probe 2026-12-21 (owner): bytedance/seedance2-0-i2v, task 546f9009-006b-4c70-8309-4bb840358ebc success after 124 s, 143.43 credits ($0.6963); one picture, 720p 16:9 5 s audio on; clip 5.088 s 1280x720 with audio; frames not viewed; one sample',
           state = 'active', updated_at = now()
     WHERE model_id = 'seedance-2.0-photo-kie' AND supplier = 'crun' AND endpoint = 'crun:bytedance/seedance2-0-i2v'
       AND provenance = 'licensed_reseller' AND cost_unit = 'per_second' AND billing_seconds = 5
       AND cost_per_unit = 0.6963 AND state IN ('standby', 'active');
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one Crun route to prove on seedance-2.0-photo-kie, updated %', affected;
    END IF;

    IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'seedance-2.0-photo-kie' AND provider <> 'crun') THEN
        SELECT public.model_route_reorder(
            'seedance-2.0-photo-kie',
            (SELECT array_agg(id ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority)
               FROM public.model_routes WHERE model_id = 'seedance-2.0-photo-kie' AND state = 'active'),
            'Crun first, kie second, Seedance 2.0 Photo, parity 2026-12-21 (0725)'
        ) INTO res;
        IF NOT COALESCE((res->>'ok')::boolean, false) THEN
            RAISE EXCEPTION 'Could not put Crun first for seedance-2.0-photo-kie: %', res;
        END IF;
    END IF;

    SELECT count(*) INTO affected FROM public.model_catalog
     WHERE id = 'seedance-2.0-photo-kie' AND active AND provider = 'crun' AND provider_endpoint = 'crun:bytedance/seedance2-0-i2v'
       AND provider_cost_per_unit = 0.6963 AND cost_unit = 'per_second' AND billing_seconds = 5 AND credits_5s = 317;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected seedance-2.0-photo-kie served by Crun at 317 credits, found % rows', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes
     WHERE model_id = 'seedance-2.0-photo-kie' AND state = 'active'
       AND ((priority = 1 AND supplier = 'crun' AND endpoint = 'crun:bytedance/seedance2-0-i2v')
         OR (priority = 2 AND supplier = 'kie' AND endpoint = 'market:bytedance/seedance-2' AND cost_per_unit = 1.0250));
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected Crun first and kie second on seedance-2.0-photo-kie, found % matching routes', affected;
    END IF;

    SELECT count(*) INTO affected FROM public.model_routes WHERE model_id = 'seedance-2.0-photo-kie' AND state = 'active';
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected exactly two active routes on seedance-2.0-photo-kie, found %', affected;
    END IF;
END $$;

COMMIT;
