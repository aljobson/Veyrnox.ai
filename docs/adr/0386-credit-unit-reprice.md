# ADR-0386: $10 buys 1,050 credits

Status: Accepted by owner, 2026-11-30. Pending independent review and migration approval.

The credit unit changes in one forward, idempotent transaction, `0641_credit_unit_reprice.sql`.
It is numbered 0641 so that it applies after 0640 (music content removal), by the owner's order; internal
object names and ledger keys keep the 0637 it was written under. Unapplied 0633 is folded in. No migration is applied, merged or deployed by this work order.

## Prices and constants

For CRUN rows the new price is `greatest(old, ceil(round(cost_usd * 206, 1) * 1.5))`.
For every other supplier it is `greatest(old, ceil(cost_usd * 309))`. Active rows use
the owner's explicit price/cost/old-price inventory and abort on drift. Inactive positive
prices use the same formula; each updated row has an exact positive row-count assertion.
No template is hidden. Catalog timestamps advance to invalidate open music quotes.

The minimum-margin floor is **$0.003245 supplier cost per credit**, implemented as
`cost * 1000000 <= credits * 3245`. Costs have four decimal places. Using $0.003236
would reject Kling 3.0 at the owner's 135 credits and rounded CRUN template rows.
The watcher uses $0.00649 as its revenue reference, twice the floor. The Suno
helper uses `credits * 0.00649 >= 2 * cost`: the former 0.006472 reference would
reject 18 credits at the corrected $0.0583 Suno cost.
SQL constants live in `private.credit_unit_constants()` at the top of the migration;
JavaScript constants live in `lib/creditUnit.js`.

The owner corrected ACE-Step on 2026-11-30 using Suno Generate's listed 12 CRUN
credits per request at [CRUN pricing](https://crun.ai/pricing), read by the owner that day.
Its four-decimal supplier cost is $0.0583 (12/206) and its price is 18 credits.
The active update accepts only the old (4, 0.0536) or new (18, 0.0583) pair;
both Suno route costs change to 0.0583 while the fal standby is unchanged.
Inactive ACE-Step 1.5 at the old/new Suno cost gets 18 credits and the corrected cost;
the fresh-replay fal row gets its ordinary supplier formula. It remains inactive.

| Music catalog row | Recorded cost before | Recorded cost after | Credits before | Credits after |
|---|---:|---:|---:|---:|
| ace-step | 0.0536 | 0.0583 | 4 | 18 |
| ace-step-1.5, production Suno row | 0.0536 | 0.0583 | 4 | 18 |
| ace-step-1.5, replay fal row | unchanged | unchanged | 3 | greatest(old, ceil(cost × 309)) |

Catalog templates use CRUN credits times 1.5, rounded up; nominal prices are 565/938/414.
Template billing version 1 is refused after the migration. A rolled-back Worker must
fail closed instead of selling the new unit at the old price. Before the migration,
null markup keeps the old $0.01796 guard and billing version 1 behavior exactly.

The public `kling-o1-reference` offer and both private swap rows cost **203**. The public
row remains inactive: `privateSwapReady` in `lib/templateSwapClipGate.js` makes the offer
available through an active private CRUN row with the same modality and price. The 1080p
selection also requires price parity. Changing only the private rows would make swaps
unavailable. Activation flags and template visibility are preserved.

## Rollout and drain

**PR https://github.com/aljobson/Veyrnox.ai/pull/2814 must be merged, deployed and verified
before 0641 is approved.** Otherwise stale generation clients can be charged above the
ceiling they sent. Code deploys first and reads current database prices. Chat and voice
speech accept optional ceilings; replays retain their original debit and old clients
without a ceiling keep working. New mobile builds resolve store counts from the server,
not from product IDs. Already-installed mobile builds continue to display the old pack
counts parsed from product IDs until those builds are updated. Copy and offline fallbacks can show the new figures before the
migration; this temporary discrepancy is accepted.

Before applying, the owner can inspect blockers with this read-only preflight:

```sql
SELECT 'job' AS kind, j.id, j.state::text AS state, j.created_at
FROM public.jobs j
WHERE j.state NOT IN ('STORED','REFUNDED')
  AND EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.job_id=j.id AND l.delta<0)
UNION ALL
SELECT 'music_request', r.id, r.status, r.created_at
FROM public.music_generation_requests r
WHERE r.status IN ('debited','running') AND r.credit_quote>0
ORDER BY kind, created_at;

SELECT b.user_id, b.subscription_balance
FROM public.credit_balances b JOIN public.users u ON u.id=b.user_id
WHERE b.balance>0 AND u.deleted_at IS NULL AND b.subscription_balance>0;

SELECT * FROM public.reconcile_balances();
SELECT * FROM public.reconcile_free_credits();
SELECT * FROM public.reconcile_subscription_credits();
SELECT * FROM public.reconcile_top_ups();
SELECT * FROM public.reconcile_referrals();

-- Every expected catalog row must exist, be active and match an accepted pair.
WITH expected(id,cost,old_credits,new_credits) AS (VALUES
 ('ace-step',0.0536,4,18),
 ('ace-step-add-section',0.0060,1,2),
 ('ace-step-extend',0.0060,1,2),
 ('ace-step-loop',0.0360,5,12),
 ('ace-step-replace-section',0.0120,1,4),
 ('auto-short-32s',0.7000,110,217),
 ('background-remove-fast',0.0025,1,1),
 ('bria-bg-remove',0.0400,3,13),
 ('bria-expand',0.0400,3,13),
 ('chat-claude-opus-5.5',0.1298,8,41),
 ('chat-claude-sonnet-5.5',0.0649,4,21),
 ('chat-deepseek-v4.1-flash',0.0115,2,4),
 ('chat-gemini-3.8-flash',0.0244,2,8),
 ('chat-gpt-6-luna',0.0033,2,2),
 ('chat-gpt-6.1-sol',0.0649,4,21),
 ('chat-grok-4.7',0.0497,3,16),
 ('chat-llama-4-maverick',0.0044,2,2),
 ('chat-ministral-14b',0.0023,2,2),
 ('chat-mistral-small',0.0022,2,2),
 ('clip-edit',0.0010,2,2),
 ('editor-ai-edit-gemini-3.8-flash',0.0244,10,10),
 ('editor-server-render',0.0100,1,4),
 ('elevenlabs-scribe-v2',0.0080,5,5),
 ('flux-2-pro',0.0243,2,8),
 ('flux-2-pro-1k-kie',0.0250,2,8),
 ('hailuo-02-kie',0.1500,9,47),
 ('kling-2.6-pro-kie',0.2670,18,83),
 ('kling-3.0-i2v',0.4369,32,135),
 ('kling-3.0-i2v-kie',0.4369,29,135),
 ('kling-3.0-standard-i2v',0.3398,24,105),
 ('kling-avatar-v2',0.3155,32,98),
 ('kling-o1-swap-crun',0.4854,47,203),
 ('kling-o1-swap-crun-1080',0.6553,47,203),
 ('mureka-audio-upload',0.0100,1,4),
 ('mureka-stems-v3',0.2000,13,62),
 ('mureka-track-add-v8',0.0900,6,28),
 ('nano-banana-kie',0.0146,2,5),
 ('nano-banana-pro-edit',0.1500,9,47),
 ('nano-banana-pro-edit-grsai',0.0271,2,9),
 ('nano-banana-pro-grsai',0.0271,2,9),
 ('qwen3-tts',0.0089,2,3),
 ('sam-audio-target-stem',0.2000,13,62),
 ('sana-1.5-4.8b',0.0100,2,4),
 ('seedance-2.0-fast',0.3246,19,101),
 ('seedance-2.0-photo-kie',1.0250,58,317),
 ('seedance-2.0-reference',0.9369,85,290),
 ('seedream-4',0.0146,2,5),
 ('stable-audio-3-cover',0.0248,2,8),
 ('stable-audio-3-mashup',0.0248,2,8),
 ('stable-audio-3-sample',0.0265,2,9),
 ('suno-sounds',0.0122,2,4),
 ('topaz-upscale',0.0800,5,25),
 ('upscale-2x-clean',0.0146,2,5),
 ('veo-3.1-fast-kie',0.1456,9,45),
 ('veo-3.1-kie',1.0922,70,338),
 ('veo-3.1-lite-kie',0.0728,5,23),
 ('video-agent',2.7200,165,841),
 ('wan-2.5-kie',0.3000,17,93),
 ('crun-catalog-kling-template',1.8268,102,565),
 ('crun-catalog-seedance-template',3.0355,170,938),
 ('crun-catalog-vidu-template',1.3399,75,414))
SELECT e.id,c.active,c.provider_cost_per_unit,c.credits_5s
FROM expected e LEFT JOIN public.model_catalog c ON c.id=e.id
WHERE c.id IS NULL OR NOT c.active OR NOT (
 (c.id='ace-step' AND (c.credits_5s,c.provider_cost_per_unit) IN ((4,0.0536),(18,0.0583))) OR
 (c.id<>'ace-step' AND c.provider_cost_per_unit=e.cost AND c.credits_5s IN(e.old_credits,e.new_credits)))
UNION ALL
SELECT c.id,c.active,c.provider_cost_per_unit,c.credits_5s FROM public.model_catalog c
WHERE c.active AND NOT EXISTS(SELECT 1 FROM expected e WHERE e.id=c.id)
 AND c.provider_cost_per_unit>c.credits_5s*0.003245;

-- to_jsonb permits this read before the markup column has been added.
SELECT id,provider,to_jsonb(c)->>'template_credit_markup' AS markup FROM public.model_catalog c
WHERE id IN('crun-catalog-kling-template','crun-catalog-seedance-template','crun-catalog-vidu-template')
 AND (provider<>'crun' OR coalesce(to_jsonb(c)->>'template_credit_markup','1.5')::numeric<>1.5);

WITH expected(id,price,old_credits,new_credits) AS (VALUES
 ('lite-monthly',1000,157,1050),('starter-monthly',1900,297,2000),('plus-monthly',5900,924,6200),('ultra-monthly',12900,2011,13450),
 ('lite-yearly',9699,157,1050),('starter-yearly',18299,297,2000),('plus-yearly',56900,924,6200),('ultra-yearly',123840,2011,13450))
SELECT e.id,p.price_usd_cents,p.credits FROM expected e LEFT JOIN public.credit_subscription_plans p ON p.id=e.id
WHERE p.id IS NULL OR p.price_usd_cents<>e.price OR p.credits NOT IN(e.old_credits,e.new_credits);

WITH expected(suffix,old_credits,new_credits,price) AS (VALUES ('156',156,1050,999),('392',392,2620,2499),('1177',1177,7870,7499)),
channels(channel) AS (VALUES ('ios'),('android'))
SELECT channel||'-'||suffix AS id,p.credits,p.price_usd_cents,p.store_product_id
FROM expected CROSS JOIN channels LEFT JOIN public.credit_packs p ON p.id=channel||'-'||suffix
WHERE p.id IS NULL OR p.sales_channel<>channel OR p.credits NOT IN(old_credits,new_credits)
 OR p.price_usd_cents<>price OR p.store_product_id IS DISTINCT FROM 'ai.veyrnox.credits.'||suffix;

WITH expected(id,credits,price) AS (VALUES ('web-1050',1050,999),('web-2620',2620,2499),('web-7870',7870,7499))
SELECT p.id,p.credits,p.price_usd_cents FROM expected e JOIN public.credit_packs p ON p.id=e.id
WHERE p.sales_channel<>'web' OR p.credits<>e.credits OR p.price_usd_cents<>e.price;
WITH expected(id) AS (VALUES ('web-156'),('web-392'),('web-1177'))
SELECT e.id FROM expected e LEFT JOIN public.credit_packs p ON p.id=e.id AND p.sales_channel='web' WHERE p.id IS NULL;

SELECT id FROM public.credit_packs WHERE price_usd_cents::bigint*1000<credits::bigint*643
 OR CASE sales_channel WHEN 'web' THEN price_usd_cents::bigint*91745-5000000<credits::bigint*64900
 ELSE price_usd_cents::bigint*70000<credits::bigint*64900 END;
SELECT id FROM public.credit_subscription_plans WHERE price_usd_cents::bigint*1000<credits::bigint*649;
SELECT id,editor_render_rates FROM public.model_catalog WHERE id='editor-server-render'
 AND (editor_render_rates->>'flat_credits')::integer IS DISTINCT FROM 10
 AND (editor_render_rates->>'flat_credits')::integer IS DISTINCT FROM 67;
WITH expected(model_id) AS (VALUES ('ace-step'),('ace-step-1.5'))
SELECT e.model_id FROM expected e LEFT JOIN public.model_routes r ON r.model_id=e.model_id
 AND r.supplier='crun' AND r.endpoint='crun:suno/music-generate' AND r.cost_unit='per_generation'
 AND r.billing_seconds IS NULL AND r.cost_per_unit IN(0.0536,0.0583) WHERE r.id IS NULL;
SELECT id,credits_5s,provider_cost_per_unit FROM public.model_catalog WHERE id='kling-o1-reference'
 AND (credits_5s NOT IN(47,135,203) OR provider_cost_per_unit<>0.4369);
```

The migration locks the debit/balance/ledger and settlement tables before checking the
first-run flag or changing persistent data. ALTERed tables take ACCESS EXCLUSIVE
up front; other locked tables take EXCLUSIVE, preserving plain reads there while
blocking row-lock writers. A five-second local lock timeout aborts a busy attempt. Any outstanding debit blocks, including held
jobs, FAILED without a refund, SUCCEEDED without an asset, and work older than 24 hours.
Paid chat and music children are jobs too. Paid music requests must also have finished
settling their status. STORED and REFUNDED jobs do not block. There is no age exemption.
This is stricter than the timed `sweep_stuck_jobs` selection, including work that its
dispatch exclusions currently leave alone. Jobs in flight at the switch cannot hop
supplier; the drain is mandatory because hop units are derived from the current catalog.

At the new floor these standby costs exceed the offer's one-unit budget and failover is
refused (unless a separately recorded waiver applies). These figures are recomputed as
`ceil(route_cost / 0.003245)` from the inventoried route costs:

| Offer | Supplier | Cost USD | Offer credits | Credits needed |
|---|---|---:|---:|---:|
| flux-2-pro | fal | .0300 | 8 | 10 |
| kling-2.6-pro-kie | kie | .3150 | 83 | 98 |
| kling-3.0-i2v | fal | .5600 | 135 | 173 |
| kling-3.0-i2v-kie | kie | .5050 | 135 | 156 |
| kling-3.0-standard-i2v | fal | .4200 | 105 | 130 |
| kling-avatar-v2 | fal | .5620 | 98 | 174 |
| nano-banana-kie | kie | .0200 | 5 | 7 |
| seedance-2.0-fast | openrouter | .6048 | 101 | 187 |
| seedance-2.0-reference | fal | 1.5120 | 290 | 466 |
| seedream-4 | fal | .0300 | 5 | 10 |
| veo-3.1-fast-kie | kie | .3000 | 45 | 93 |
| veo-3.1-kie | kie | 1.2500 | 338 | 386 |
| veo-3.1-lite-kie | kie | .1500 | 23 | 47 |

The nano-banana-pro-grsai Kie route (.0900 at 9 credits, needing 28) already has an explicit
waiver and remains subject to its existing daily cap. No new waiver is added.

## Sales, existing balances and rewards

Web packs become new rows: 1,050/$9.99, 2,620/$24.99, 7,870/$74.99. Old web rows are
retired without rewriting their amounts. Store rows change counts in place; IDs and
`ai.veyrnox.credits.156/392/1177` product IDs remain permanent. Existing pending top-ups
retain the price and credit snapshot opened with. Store package identifiers also stay.
Monthly/yearly Lite/Starter/Plus/Ultra allocations are 1050/2000/6200/13450; dollar
prices and inactive weekly plans stay. Monthly plans and packs cost about the same per
credit; the old claim that every monthly plan is cheapest is removed.

Pack floors use cents*1000 >= credits*643 and net cents*91745-5000000 >= credits*64900
(web) or cents*70000 >= credits*64900 (stores). Thus 64900 is expressed in hundred-
thousandths of a cent, or $0.00649 per credit. Plan sticker floor is cents*1000 >=
credits*649. Adding validated constraints checks inactive history too.

Lite monthly's **pre-change** credits are the first-run flag: 157 permits conversion,
1050 is replay, anything else aborts. Only that first run converts all pending/active/
past_due subscription snapshots, including retired or grandfathered plans. Matching plan
and price snapshots receive the exact new plan allocation; others get `ceil(old*67/10)`.
Ended/flagged rows remain history. The fallback must never run on replay.

Each nondeleted user with a positive balance is locked. A positive subscription bucket
aborts the entire release. Pack top-up is `ceil((balance-free_balance)*57/10)` through
`ledger_grant(...,'grant:reprice','reprice-0637')`. Free top-up is `ceil(free_balance*57/10)`
through the private, explicitly revoked `reprice_0637_free` function. It appends a ledger
row with equal delta/free_delta and updates the cached bucket, keyed by
`grant:reprice-free#reprice-0637`. The function is dropped before commit. No writer survives.
Frozen accounts receive the same conversion but remain unable to spend. Deleted and zero
accounts stay untouched. All five financial reconcilers must be empty before commit; the abort message names
the first failing reconciler and its row count.
Both grant reasons are reported as the existing localized **Credit adjustment** kind;
privacy exports retain the underlying immutable entries.

New signups get 50 free credits. The daily check-in is 1 credit every day (no streak increase). The referral sweep
and its independent reconciliation cap both become 13,400 credits per month; 10% rewards
and the 20-person cap stay. On the first application, pending rewards become
`ceil(credits*67/10)`. Credited pre-switch purchases with pending or not-yet-qualified
rewards receive a `top_ups.referral_reprice_0637` marker; qualification and reconciliation
both apply that same scaling to the rounded-down 10% reward. Released and cancelled
rewards retain their original values. Replay does not rescale. Referral clawbacks use
the actual reward granted and never exceed it. Administrative grant bounds stay.

Music prices derive from catalog rows, preserving endpoint/cost pins. Target-stem units
are `ceil(base * ceil(duration/30) / 4)`: 16/31/47/62 at base 62. Historical quote/request
CHECKs permit positive integers. Submits compare the quoted amount and catalog timestamp;
old quotes are refused, never silently debited at a new amount. Existing pair/long-song
and music-video admission checks already compare current prices.

Manual editor commit stays 5 and Cinema episode/film unlocks stay 6/6.
The owner changed the editor flat server-render price from 10 to 67; quote and admission
read the catalog override. The recorded-cost `editor-server-render.credits_5s` becomes 4.
The supplier spend reservation for a server render stays at ten $0.01 units ($0.10), as before the switch, instead of following the retail credit unit. The landing film is re-rendered in this release with the new figures. Legal free-credit copy changes its revision date; this is an
increased future grant, not a new purchase-consent contract.

## Running the switch

Apply at a quiet time. The migration locks first and aborts cleanly after five seconds if it cannot; a live request
that collides with it can fail and be retried. For up to five minutes after the apply the public price list can still
show old prices (server cache); a send priced from it is refused as `price_changed` and charges nothing.

The held statement `docs/operations/0549_retire_ultra_plans.sql` still expects the old plan credits
(157/297/924). It must be updated to 1050/2000/6200 before it is ever promoted; as written it refuses to run.

## Accepted risks and rollback

Pre-switch purchase snapshots remain unchanged. Pending and future referral rewards
for purchases already credited at the switch follow the conversion described above.
No database admission price check is added.

Rollback is another forward migration with explicit financial treatment. Never restore
0633, rewind the ledger, or roll the Worker back to template billing v1 after applying
0641. This single transaction necessarily exceeds the normal 500-line preference because
it carries full latest function definitions; splitting it would violate atomicity.

The host must run npm test, lint, mobile unit/type checks, a fresh migration replay and
every ledger-tests workflow step. Database proof and device proof are not established by
static guard checks. The new acceptance suite uses a separately created local database.
