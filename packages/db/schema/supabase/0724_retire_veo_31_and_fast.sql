-- 0724 — Take Veo 3.1 (veo-3.1-kie, public veo-3.1-a1) and Veo 3.1 Fast (veo-3.1-fast-kie, public veo-3.1-fast-a1)
-- off sale (owner decision 2026-12-21, UAT C-3).
--
-- Why. The supplier retired the veo3 and veo3_fast models on 2026-12-09; every submit to them fails with 422.
--
-- What changes. The two catalog rows go inactive, so /api/v1/models, Create, /models and the quote no longer offer them
-- and /api/v1/generations refuses them with model_not_found before any debit. The AI Music Video price reads only
-- active rows (0716 mv716_price), so a music video quote with either model is refused too. Rows, routes, prices, past
-- jobs and their refunds are untouched; no ledger or balance write. Veo 3.1 Lite (veo-3.1-lite-kie) is not touched.
--
-- Guard. Veo 3.1 Lite must be on sale, or nothing is retired.
--
-- Idempotent: a replay sets the same value. The previous Worker reads `active` from the database.
-- Rollback: a forward migration setting active=true on the same two rows.
BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'veo-3.1-lite-kie' AND active) THEN
        RAISE EXCEPTION 'Veo 3.1 Lite is not on sale; nothing retired';
    END IF;

    UPDATE public.model_catalog
       SET active = FALSE, updated_at = now()
     WHERE id IN ('veo-3.1-kie', 'veo-3.1-fast-kie');
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected the two Veo 3.1 and Veo 3.1 Fast rows, updated %', affected;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'veo-3.1-lite-kie' AND active) THEN
        RAISE EXCEPTION 'Veo 3.1 Lite left sale';
    END IF;
END $$;

COMMIT;
