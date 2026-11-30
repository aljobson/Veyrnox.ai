-- 0631 — CRUN-supplied templates are priced at the CRUN credit cost x 2, rounded up (ADR-0382, owner 2026-11-30).
--
-- Catalogue effects (Kling, Seedance, Vidu): the multiplier lives in model_catalog.template_credit_markup on the three
-- private template rows. The Worker reads it to quote; private.provider_spend_model_cost re-derives the charge from it
-- before the debit. NULL (and a database without the column) means the 0622 price. Billing version 1 (the 0622 formula)
-- stays accepted so the previous release keeps working; version 2 is accepted only while a multiplier is set.
-- A charge is always the figure the same request quoted.
--
-- "Put yourself in" swaps: 135 CRUN credits at 1080p (0580) x 2 = 270. The offer row and both private
-- dispatch rows carry the same figure because swap admission refuses a mismatch (lib/templateSwapClipGate.js).
-- Apply only after the Worker that enforces max_charge_credits on swaps is live: an older quote of 47 is then refused.
--
-- Idempotent. Rollback: a forward migration setting template_credit_markup = NULL and the three swap rows back to 47.

BEGIN;

ALTER TABLE public.model_catalog ADD COLUMN IF NOT EXISTS template_credit_markup NUMERIC(6,3);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                 WHERE conname='model_catalog_template_credit_markup_range' AND conrelid='public.model_catalog'::regclass) THEN
    ALTER TABLE public.model_catalog ADD CONSTRAINT model_catalog_template_credit_markup_range
      CHECK (template_credit_markup IS NULL OR template_credit_markup BETWEEN 1 AND 10);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.provider_spend_model_cost(p_model_id TEXT,p_inputs JSONB,p_credits INTEGER)
RETURNS TABLE(provider TEXT,purpose TEXT,cost_microusd BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  b JSONB:=p_inputs->'catalog_template_billing';
  expected_provider TEXT;
  billing_version INTEGER;
  markup NUMERIC;
  upstream NUMERIC;
  expected_cost BIGINT;
  expected_credits INTEGER;
BEGIN
  expected_provider:=CASE p_model_id
    WHEN 'crun-catalog-kling-template' THEN 'kling'
    WHEN 'crun-catalog-seedance-template' THEN 'seedance'
    WHEN 'crun-catalog-vidu-template' THEN 'vidu'
    ELSE NULL END;
  IF expected_provider IS NULL THEN
    RETURN QUERY SELECT * FROM private.provider_spend_model_cost_pre_0622(p_model_id,p_inputs,p_credits);
    RETURN;
  END IF;
  IF b IS NULL OR jsonb_typeof(b)<>'object' OR b->>'version' IS NULL OR b->>'version' NOT IN ('1','2')
     OR b->>'provider' IS DISTINCT FROM expected_provider
     OR b->>'catalog_id' !~ ('^'||expected_provider||':[0-9]{1,4}:[0-9]{1,2}:[A-Za-z0-9._-]{1,120}$')
     OR b->>'template_id' !~ '^[A-Za-z0-9._-]{1,120}$'
     OR jsonb_typeof(b->'provider_credits')<>'number' OR jsonb_typeof(b->'cost_microusd')<>'number'
     OR jsonb_typeof(b->'credits')<>'number' THEN
    RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001';
  END IF;
  billing_version:=(b->>'version')::INTEGER;
  upstream:=(b->>'provider_credits')::NUMERIC;
  IF upstream<0 OR upstream>100000 THEN RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001'; END IF;
  expected_cost:=GREATEST(1,ceil(upstream*1000000/206)::BIGINT);
  IF billing_version=1 THEN
    expected_credits:=GREATEST(1,ceil(expected_cost::NUMERIC/17960)::INTEGER);
  ELSE
    SELECT c.template_credit_markup INTO markup FROM public.model_catalog c WHERE c.id=p_model_id;
    IF markup IS NULL THEN RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001'; END IF;
    expected_credits:=GREATEST(1,ceil(upstream*markup)::INTEGER);
  END IF;
  IF expected_credits>10000 OR (b->>'cost_microusd')::BIGINT IS DISTINCT FROM expected_cost
     OR (b->>'credits')::INTEGER IS DISTINCT FROM expected_credits OR p_credits IS DISTINCT FROM expected_credits THEN
    RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001';
  END IF;
  RETURN QUERY SELECT 'crun'::TEXT,'job'::TEXT,expected_cost;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  IF expected_provider IS NOT NULL THEN RAISE EXCEPTION 'PROVIDER_SPEND_LIMIT:closed:60' USING ERRCODE='P0001'; END IF;
  RAISE;
END $$;

REVOKE ALL ON FUNCTION private.provider_spend_model_cost(TEXT,JSONB,INTEGER) FROM PUBLIC,anon,authenticated,service_role;

DO $$
DECLARE affected BIGINT;
BEGIN
  UPDATE public.model_catalog SET template_credit_markup=2, updated_at=now()
   WHERE id IN ('crun-catalog-kling-template','crun-catalog-seedance-template','crun-catalog-vidu-template')
     AND provider='crun' AND (template_credit_markup IS NULL OR template_credit_markup=2);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 3 THEN RAISE EXCEPTION 'Expected three CRUN catalogue-template rows to carry the x2 markup, updated %', affected; END IF;
END $$;

DO $$
DECLARE affected BIGINT;
BEGIN
  UPDATE public.model_catalog SET credits_5s=270, updated_at=now()
   WHERE id IN ('kling-o1-reference','kling-o1-swap-crun','kling-o1-swap-crun-1080') AND credits_5s IN (47,270);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 3 THEN RAISE EXCEPTION 'Expected three Kling O1 swap rows at 47 or 270 credits, updated %', affected; END IF;
END $$;

COMMIT;
