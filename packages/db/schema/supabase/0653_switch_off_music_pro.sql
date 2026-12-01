-- 0653 — Switch Music Pro (ace-step-1.5) off again. PREPARED, NOT SCHEDULED.
--
-- Merge and apply only if the production Custom song made after 0651 fails or stalls
-- (ADR-0376 amendment 2). Stops new quotes and submissions for this offer; basic Music
-- (ace-step) is untouched and must stay on.
--
-- Routes are deliberately left alone, so jobs already sent to Crun or still queued keep
-- their route and settle or refund through the existing sweep. No job, quote, ledger or
-- balance is read or written. Idempotent, and a no-op when the offer is already off.
-- Relist: a forward migration with the create-to-library evidence.

BEGIN;

DO $$
DECLARE
    affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = false, updated_at = statement_timestamp()
     WHERE id = 'ace-step-1.5' AND modality = 'text-to-audio';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one ace-step-1.5 Music offer to switch off, updated %', affected;
    END IF;

    IF (SELECT active FROM public.model_catalog WHERE id = 'ace-step') IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Basic Music (ace-step) must stay active';
    END IF;
END $$;

COMMIT;
