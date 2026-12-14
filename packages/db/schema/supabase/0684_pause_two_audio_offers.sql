-- 0684 — Temporarily stop selling two audio products.
--
-- Takes two catalog rows off sale: Music Pro (ace-step-1.5) and Sound Effects (suno-sounds).
-- Same shape as 0611 and 0656: it only prevents new quotes and submissions. Provider routes,
-- jobs, quotes, attempts, assets, holds and ledger rows are not read or written, so work
-- already in flight finishes or refunds through the existing settlement path.
--
-- Both rows are matched on their product id and their current supplier product. Anything
-- other than exactly two rows stops the migration, and nothing changes. A replay still
-- matches both rows. Selling them again is a separate, later migration.

BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = false, updated_at = statement_timestamp()
     WHERE (id = 'ace-step-1.5' AND provider_endpoint = 'crun:suno/music-generate')
        OR (id = 'suno-sounds' AND provider_endpoint = 'crun:suno/sounds-generate');
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected two audio offers to pause, updated %', affected;
    END IF;
END $$;

COMMIT;
