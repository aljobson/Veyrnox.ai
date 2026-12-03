-- 0656 — Unlist Veyrnox Music (ace-step); Music Pro (ace-step-1.5) is the only music offer.
--
-- OWNER DECISION (2026-12-03): every Music customer is on a paid plan, so the cheaper
-- instrumental-only base offer is retired and the product collapses to Music Pro. PR 2918
-- already stopped listing it in the app and defaults every request to Music Pro; this
-- migration removes the catalog row from the active list so no new quote can name it.
--
-- Same shape as 0611: it only prevents new quotes and submissions. Provider routes, jobs,
-- quotes, attempts, assets, holds and ledger rows are not read or written, so work already
-- in flight finishes or refunds through the existing settlement path. An old app build that
-- still sends model_id "ace-step" gets model_unavailable and picks up Music Pro on its next
-- entitlements read. Idempotent: the row is matched on id alone, so a replay still updates it.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = false, updated_at = statement_timestamp()
     WHERE id = 'ace-step' AND modality = 'text-to-audio';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one ace-step Music offer to unlist, updated %', affected;
    END IF;

    SELECT count(*) INTO affected
      FROM public.model_catalog
     WHERE id = 'ace-step-1.5' AND modality = 'text-to-audio' AND active;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Music Pro (ace-step-1.5) must stay listed; found % active rows', affected;
    END IF;
END $$;

COMMIT;
