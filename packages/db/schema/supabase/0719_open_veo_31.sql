-- 0719 — Veo 3.1 (catalog id veo-3.1-kie, public id veo-3.1-a1) is open to everyone at its current price.
--
-- Owner decision, 21 Dec 2026: every model in Create (Image, Video, AI Music Video, Song) must be one a user can
-- choose; nothing is unavailable. Veo 3.1 was the one gated video row (gated_flag = true), so
-- /api/v1/generations and /api/v1/generations/quote refused it with model_gated and the pickers showed it locked.
--
-- What this does: clears gated_flag on exactly this row. Price (credits_5s = 338), routes, supplier, cost and the
-- active flag are not touched; the guard below refuses to run if the row is missing or not at 338 credits, so a
-- price that moved since this was written is never opened unseen.
--
-- Idempotent: a second run finds the row already open and updates the same one row to the same value.
-- Existing jobs and quotes keep their debit. Rollback: a forward migration that sets gated_flag = true again.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE affected BIGINT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'veo-3.1-kie' AND credits_5s = 338) THEN
        RAISE EXCEPTION 'veo-3.1-kie is missing or not priced at 338 credits; refusing to open it';
    END IF;

    UPDATE public.model_catalog
       SET gated_flag = false, updated_at = now()
     WHERE id = 'veo-3.1-kie' AND credits_5s = 338;
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected to open exactly one Veo 3.1 catalog row, updated %', affected;
    END IF;

    IF EXISTS (SELECT 1 FROM public.model_catalog WHERE id = 'veo-3.1-kie' AND (gated_flag OR credits_5s <> 338)) THEN
        RAISE EXCEPTION 'Veo 3.1 did not end open at 338 credits';
    END IF;
END $$;

COMMIT;
