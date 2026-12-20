-- 0714 — Music Video finishing pass: 62 -> 108 Credits (ADR-0381 amendment 2026-12-20, owner decision).
--
-- Why. The owner keeps at least a 1.5x markup on every Crun price (ADR-0383). The finishing pass runs on Crun's
-- Vidu Lip Sync first (0664), recorded at 24 Crun credits. The owner's Crun logs, read 2026-12-20, show real
-- charges of 36 (2026-12-13) and 72 (2026-12-17). 72 x 1.5 = 108.
--
-- What changes. The `latentsync` catalog row is what prices the finishing line (0658), so it moves to 108. Its
-- own cost stays fal's $0.2000, the fallback. The Crun standby route records the dearest charge seen:
-- 72 / 206 = $0.3495. The row stays inactive; no public offer appears.
--
-- In flight. An open quote made at the old price is refused with PRICE_CHANGED before any debit. Videos already
-- admitted keep what they paid, and a refund returns the job's own credits. No ledger or balance write here.
--
-- Idempotent: absolute values, so a replay changes nothing. The previous Worker reads the price from the database,
-- so it keeps working. Rollback: a forward migration restoring 62 and 0.1165.
BEGIN;

DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET credits_5s = 108, updated_at = now()
     WHERE id = 'latentsync' AND provider = 'fal' AND provider_endpoint = 'fal-ai/latentsync';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one latentsync/fal row, updated %', affected;
    END IF;

    UPDATE public.model_routes
       SET cost_per_unit = 0.3495
     WHERE model_id = 'latentsync' AND supplier = 'crun' AND endpoint = 'crun:vidu/lip-sync' AND state = 'standby';
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 1 THEN
        RAISE EXCEPTION 'Expected one standby Vidu Lip Sync route, updated %', affected;
    END IF;
END $$;

COMMIT;
