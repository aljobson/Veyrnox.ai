# Crun Suno music: activate, roll back, operate (ADR-0376)

Songs are built to run on Crun's Suno (`suno/music-generate`) with fal as standby, and ship DARK: migrations 0591-0593 add schema and two standby, unverified Crun routes beneath `ace-step` and `ace-step-1.5`. Nothing flips until the **OWNER** runs the transaction in section 3. Rehearse everything on staging first. SQL here is reviewed text to paste into a reviewed session, never a committed migration.

**Production status, 2026-11-26:** migration 0621 relists `ace-step` after proving the real Create Music path with six stored CRUN candidates, a clear dispatch-health result and a fresh successful worker heartbeat. The two timeout jobs that triggered 0611 were generic model-QA jobs: they had no Music candidate, request, quote or durable dispatch row, so they did not test this pipeline. `ace-step-1.5` stayed inactive until 2026-12-01. This status note supersedes the original all-dark activation wording above for the current production catalog.

**Prices below are superseded by 0641 (2026-11-30).** Suno costs $0.0583 and sells at 18 credits; margin is `private.crun_suno_margin_ok`. Do not paste the section 3 or 4 SQL: it carries the old 4/3/2-credit prices and the $0.033 unit. `ace-step-1.5` is relisted by migration 0651, applied and proven on 2026-12-01 (ADR-0376 amendment 3). To unlist it, write a new forward migration: the prepared one was closed unused, and 0652 is the Music test pass (ADR-0390).

Project ids: production `xdxdzmsztyzbnzeforxx`, staging `yrqzwqywxfesmbvhzjgj` (check `list_projects`: "Veyrnox PRODUCTION (live)" is not the live project). An earlier version of this line named a project that belongs to a different business: see `docs/supabase-staging.md`.

## 1. Preconditions (all must be true)

1. Migrations 0591, 0592 and 0593 are applied by the `apply-migrations` workflow (never by hand on production), and the Worker with the matching code is deployed. Deploy order: migrations first, then the Worker; a Worker without them fails closed.
2. **Crun's written answer** (to the owner's email) covers: music generation through Suno on credits (Terms 6.2 names only images and videos), reselling the generated audio to our customers in a paid product, who holds the rights and any upstream Suno licence, idempotency or lookup, failed-task credit treatment, CreateTask limits beyond 20 per 10 s, and audio URL and credit expiry. Keep the email with the activation record.
3. Privacy policy and sub-processor list updated for Crun (US hosted, prompts and lyrics sent, logs keep them 2 months, generated files 14 days).
4. The paid staging probe passed (section 2) and its evidence is saved.
5. Secrets in place: `CRUN_API_KEY` set with `wrangler secret put`, `CRUN_ENABLED` is exactly `"true"` (the Worker is at its 67-var binding cap: no new variable exists for music). The key's hourly/daily caps are sensible; leave the IP whitelist OFF (Workers have no fixed egress IP).
6. Margin check: `credits x 0.033 >= 2 x cost` (4 x 0.033 = 0.132 >= 0.1072). Re-run it with the real cost from the probe and `estimate-credits`.

## 2. Paid staging probe (OWNER approves the spend)

On staging with a staging Crun key, create ONE song pair and record: the exact final host and any redirect of `suno_audio_url`; the Content-Type and magic bytes of the file; the real Suno model that ran (`v6`, docs and homepage disagree); the credits charged vs `estimate-credits` (12 expected, $0.0536); the TaskInfo status words and `result.code` shape; and one forced refusal (input over a limit) to see the 4xx body shape. Then add ONLY the verified host(s) to the Crun audio allowlist (`packages/adapters/r2Copy.js`, with allowed-host, lookalike-host and redirect tests) and ship that change before activation. Until then settlement fails closed with a typed alert and the route must stay standby.

**Probe result, 2026-11-23 (task `838759d0-0003-45f2-8dce-0d0440e58a0e`, one custom-mode task, 12 credits reported):** done in 31 s; `provider: Suno`, `model_version: sunov6`, per-item `suno_model_name: chirp-hawk`; two variations in `result.suno_data` (plus `result.media_urls`); audio served from `audiostream.kie.ai/stream/<id>.mp3` with HTTP 200, no redirect, `audio/mpeg`, an ID3-tagged MP3 (716,453 bytes for 31.6 s), no `Content-Length`, `Cache-Control: no-store`. The host is now on the allowlist. Still unchecked: the dashboard charge against the 12 credits, a forced refusal (4xx body shape), the model-disabled response, and a full create-to-library pass through a staging Worker. The audio host is kie.ai, which suggests Crun resells kie's Suno access: confirm the upstream chain in Crun's written answer.

The probe is also when the missing "model disabled" response (if Crun has one) is identified so the (endpoint, model) breaker can be wired to it.

## 3. Activate (one transaction, OWNER)

Replace the placeholders. The legal and probe evidence goes into `parity_record` (active routes require it) and the provenance moves from `unverified` only after the written Crun answer.

```sql
BEGIN;
DO $activation$
DECLARE n BIGINT; r JSONB; v_model TEXT;
BEGIN
  UPDATE public.model_routes
     SET provenance='licensed_reseller',
         parity_record='<probe date, probe job ids, Crun written answer reference>',
         state='active', updated_at=now()
   WHERE supplier='crun' AND endpoint='crun:suno/music-generate'
     AND model_id IN ('ace-step','ace-step-1.5');
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>2 THEN RAISE EXCEPTION 'activation expected 2 Crun routes, updated %',n; END IF;

  UPDATE public.model_catalog SET credits_5s=4,updated_at=now()
   WHERE id IN ('ace-step','ace-step-1.5');
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>2 THEN RAISE EXCEPTION 'activation expected 2 catalog prices, updated %',n; END IF;

  FOREACH v_model IN ARRAY ARRAY['ace-step','ace-step-1.5'] LOOP
    SELECT public.model_route_reorder(v_model,ARRAY[
      (SELECT id FROM public.model_routes WHERE model_id=v_model AND supplier='crun' AND endpoint='crun:suno/music-generate'),
      (SELECT id FROM public.model_routes WHERE model_id=v_model AND supplier='fal')
    ],'crun suno activation') INTO r;
    IF r->>'ok' IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'activation reorder failed for %: %',v_model,r;
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM public.model_catalog WHERE id IN ('ace-step','ace-step-1.5')
      AND provider='crun' AND provider_endpoint='crun:suno/music-generate'
      AND credits_5s=4 AND provider_cost_per_unit=0.0536
      AND credits_5s*0.033>=2*provider_cost_per_unit)<>2 THEN
    RAISE EXCEPTION 'activation catalog/provider/price/margin assertion failed';
  END IF;
  IF (SELECT count(*) FROM public.model_routes WHERE model_id IN ('ace-step','ace-step-1.5')
      AND supplier='crun' AND endpoint='crun:suno/music-generate' AND state='active'
      AND priority=1 AND provenance='licensed_reseller'
      AND parity_record IS NOT NULL AND btrim(parity_record)<>'')<>2 THEN
    RAISE EXCEPTION 'activation Crun route evidence/priority assertion failed';
  END IF;
  IF (SELECT count(*) FROM public.model_routes WHERE model_id IN ('ace-step','ace-step-1.5')
      AND supplier='fal' AND state='active' AND priority=2)<>2 THEN
    RAISE EXCEPTION 'activation fal standby priority assertion failed';
  END IF;
END $activation$;
COMMIT;
```

Quotes made before the transaction are stale (`updated_at` changed) and the entitlements read the catalog fresh, so the first request after COMMIT sees the Crun contract. Then make one real song and watch it end to end (section 5).

## 4. Roll back to fal (one transaction, OWNER)

Do not depend on the breaker being closed: a tripped breaker makes `model_route_reorder` refuse the Crun route, so take Crun out of play first.

```sql
BEGIN;
DO $rollback$
DECLARE n BIGINT; r JSONB; v_model TEXT;
BEGIN
  UPDATE public.model_routes SET state='standby',updated_at=now()
   WHERE supplier='crun' AND endpoint='crun:suno/music-generate'
     AND model_id IN ('ace-step','ace-step-1.5');
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>2 THEN RAISE EXCEPTION 'rollback expected 2 Crun routes, updated %',n; END IF;

  FOREACH v_model IN ARRAY ARRAY['ace-step','ace-step-1.5'] LOOP
    SELECT public.model_route_reorder(v_model,ARRAY[
      (SELECT id FROM public.model_routes WHERE model_id=v_model AND supplier='fal')
    ],'crun suno rollback') INTO r;
    IF r->>'ok' IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'rollback reorder failed for %: %',v_model,r;
    END IF;
  END LOOP;

  UPDATE public.model_catalog SET credits_5s=2,updated_at=now() WHERE id='ace-step';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'rollback ace-step price expected 1 row, updated %',n; END IF;
  UPDATE public.model_catalog SET credits_5s=3,updated_at=now() WHERE id='ace-step-1.5';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'rollback ace-step-1.5 price expected 1 row, updated %',n; END IF;

  IF (SELECT count(*) FROM public.model_catalog WHERE
      (id='ace-step' AND provider='fal' AND provider_endpoint='fal-ai/ace-step' AND credits_5s=2
       AND credits_5s*0.033>=2*provider_cost_per_unit)
      OR (id='ace-step-1.5' AND provider='fal' AND provider_endpoint='fal-ai/ace-step-1.5' AND credits_5s=3
       AND credits_5s*0.033>=2*provider_cost_per_unit))<>2 THEN
    RAISE EXCEPTION 'rollback catalog/provider/price/margin assertion failed';
  END IF;
  IF (SELECT count(*) FROM public.model_routes WHERE model_id IN ('ace-step','ace-step-1.5')
      AND supplier='fal' AND state='active' AND priority=1)<>2 THEN
    RAISE EXCEPTION 'rollback fal route priority assertion failed';
  END IF;
  IF (SELECT count(*) FROM public.model_routes WHERE model_id IN ('ace-step','ace-step-1.5')
      AND supplier='crun' AND endpoint='crun:suno/music-generate' AND state='standby'
      AND priority=2 AND provenance='licensed_reseller'
      AND parity_record IS NOT NULL AND btrim(parity_record)<>'')<>2 THEN
    RAISE EXCEPTION 'rollback Crun standby evidence/priority assertion failed';
  END IF;
END $rollback$;
COMMIT;
```

Jobs already submitted to Crun stay on their retained route and settle through the Crun sweep; rows still READY or DEFERRED can be cancelled by the owner, which refunds once. Songs made under the Crun contract keep it (`provider_contract` is immutable) and stay reusable only while they fit the fal draft limits.

The request-time Crun wake-up is intentionally a no-op. A newly debited pair waits for the per-minute backstop, so accepted latency can include roughly 60 seconds plus Crun's own processing time. The existing queue can be wired later once its worker carries the Crun credential and the same fenced claim semantics.

## 5. Operate

Watch: `crun_dispatch` rows by state and age; any UNKNOWN; READY older than a few minutes (circuit or limiter); `jobs` with `provider='crun'` still SUBMITTED beyond 45 minutes; the account circuit (`provider_spend_provider_policy` Crun row) and `crun_suno_model_breakers` where `is_open`; `reconcile_balances()`, `reconcile_free_credits()` and `reconcile_top_ups()` must stay at zero rows.

- **UNKNOWN submit** (no clear answer and no task id; Crun has no lookup or idempotency key). `crun.dispatch_evidence_alert` fires on every one and names the reason, the HTTP status, the code in the reply and the time (fields: `docs/operations/provider-spend-guards.md`). After 15 minutes, check the Crun logs page (crun.ai/logs) and follow the one settle rule:
  - **Exactly one supplier task fits by time, model and content, and it is not linked to another Veyrnox job** (check in the same guide). Encode the task id first ([how](../operations/provider-spend-guards.md#encode-a-supplier-id)). Attach it with the line that the script printed, without quotes and never with the id itself: `SELECT public.reconcile_crun_dispatch_unknown('<job>', '<attempt_token>', 'ACCEPTED', <encoded id>);`. If the script refuses, stop and leave the job as it is.
  - **None fits, more than one fits, or you are not sure.** A taken task counts as none. Never attach one: it could be another person's work. `... 'REJECTED', NULL)` refunds the candidate once. Note that Veyrnox pays the supplier for any task it did run. A REJECTED before 10 minutes returns `UNKNOWN_TOO_YOUNG`.
- **Account circuit paused (401/402/403: key, credits, disabled).** Fix the cause (balance top-up, key). Then `SELECT public.resume_crun_account_admission(<fence>);` with the fence read from the policy row. Image, video, swap and music all observe the same circuit. Held READY rows refund themselves as `supplier_unavailable` after 20 minutes if it stays closed.
- **Route breaker tripped (455 maintenance or 505 disabled).** Every `crun:suno/music-generate` route is tripped and the refused song is refunded once; it is never sent again. The other version of the same order, if it was not sent yet, is held by the closed route and refunded as `supplier_unavailable` after 20 minutes, so a customer can see one version returned and one still waiting for that time. This is accepted: both are refunded in full. One such reply closes songs for everyone, and nothing reopens them automatically. Consider rolling back to fal (section 4) if the outage is long. To reopen:
  1. Confirm with Crun that the service is back. Do not reopen only to see whether it works: the next song would be refused and close the route again.
  2. Read the fence: `SELECT model_id, breaker_opened_at FROM public.model_routes WHERE supplier = 'crun' AND endpoint = 'crun:suno/music-generate';`
  3. For each different `breaker_opened_at` that is not null, copy it exactly, with all decimals: `SELECT public.reopen_crun_endpoint_routes('crun:suno/music-generate', '<breaker_opened_at>');`
  4. `{"ok": true, "updated": <n>}` means that n routes are open. `STALE_FENCE` means the value changed since you read it, for example a new refusal: go back to step 1.
  5. Run the query of step 2 again: every `breaker_opened_at` must be null. Then watch the next song order.
- **Suno model disabled.** A row in `crun_suno_model_breakers`; reopen with `SELECT public.reopen_crun_suno_model_breaker('crun:suno/music-generate', '<v6|v6_mini|v6_wild>', <fence>);` after the model returns.
- **Accepted task unreadable or pending beyond 45 minutes.** Never auto-refunded. Check the task in the Crun logs; resolve by the operator RPCs, or wait. Credits are only returned on an authoritative failure.
- **Crun media deleted after about 14 days:** the song is copied to R2 on first read; a song that never settled before then cannot be recovered.
- **Support:** Crun support hours are UTC 21:00-17:00, no SLA, email `support@crun.ai` (one docs page says `support@curn.ai`: use the address on the quickstart).

## 6. After

Record the activation date, the probe evidence and the Crun answer in the ADR record. Re-check the first Crun invoice against $0.0536 per request (the docs also quote $0.005 per credit for usage reports, which implies $0.06): if the real cost is higher, re-run the margin assertion and reprice with a new activation transaction, never in code.
