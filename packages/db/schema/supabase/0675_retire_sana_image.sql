-- 0675 — Unlist the failing Sana v1.5 4.8B image offer.
--
-- The owner asked for Sana to be removed after it failed in use. This only prevents new quotes and
-- submissions: the catalog row, its routes, jobs, attempts, assets, holds and ledger rows are left
-- untouched, so any in-flight Sana job can still finish or be refunded by the existing settlement path.
-- Migrations 0122, 0126, 0545 and 0641 stay as they are for replay. Deploy the Worker change that removes the
-- capability record first. Idempotent. Rollback: a forward migration that sets active = true again.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = false, updated_at = now()
     WHERE id = 'sana-1.5-4.8b' AND provider = 'fal'
       AND provider_endpoint = 'fal-ai/sana/v1.5/4.8b'
       AND modality = 'text-to-image';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one Sana image offer to retire, updated %', affected;
    END IF;
END $$;

COMMIT;
