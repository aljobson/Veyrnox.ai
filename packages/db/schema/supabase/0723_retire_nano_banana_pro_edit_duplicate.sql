-- 0723 — Retire the 47-Credit duplicate of Nano Banana Pro Edit (ADR-0403, owner decision 2026-12-21).
--
-- Why. `nano-banana-pro-edit` (fal, $0.15, 47 Credits) and `nano-banana-pro-edit-grsai` (Crun first, $0.0388,
-- 12 Credits) sell the same model. /models listed both. Only the 12-Credit row stays on sale.
--
-- What changes. The 47-Credit catalog row goes inactive. The row, its route, its price, past jobs and their refunds
-- are untouched; no ledger or balance write. A client that still sends the old id is refused before any debit.
--
-- Guard. The 12-Credit row must be active, or nothing is retired.
--
-- Idempotent: a replay sets the same value. The previous Worker reads `active` from the database.
-- Rollback: a forward migration setting active=true on the same row.
BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.model_catalog
                    WHERE id = 'nano-banana-pro-edit-grsai' AND active AND credits_5s = 12) THEN
        RAISE EXCEPTION 'The 12-Credit Nano Banana Pro Edit is not on sale; nothing retired';
    END IF;

    UPDATE public.model_catalog
       SET active = FALSE, updated_at = now()
     WHERE id = 'nano-banana-pro-edit' AND provider = 'fal' AND provider_endpoint = 'fal-ai/nano-banana-pro/edit';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one nano-banana-pro-edit/fal row, updated %', affected;
    END IF;
END $$;

COMMIT;
