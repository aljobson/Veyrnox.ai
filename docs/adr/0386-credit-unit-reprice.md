# ADR-0386: $10 buys 1,050 credits

Status: Accepted by owner, 2026-11-30. Pending independent review and migration approval.

The credit unit changes in one forward, idempotent transaction, `0637_credit_unit_reprice.sql`.
0636 is reserved elsewhere. Unapplied 0633 is folded into 0637 because main already has
0634/0635. No migration is applied, merged or deployed by this work order.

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
before 0637 is approved.** Otherwise stale generation clients can be charged above the
ceiling they sent. Code deploys first and reads current database prices. Chat and voice
speech accept optional ceilings; replays retain their original debit and old clients
without a ceiling keep working. New mobile builds resolve store counts from the server,
not from product IDs. Copy and offline fallbacks can show the new figures before the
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
```

The migration locks the debit/balance/ledger and settlement tables before checking the
first-run flag or changing persistent data. Any outstanding debit blocks, including held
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

New signups get 65 free credits. Check-in rewards are 7/7/13/13/13/20. The referral sweep
and its independent reconciliation cap both become 13,400 credits per month; 10% rewards
and the 20-person cap stay. Administrative grant bounds stay.

Music prices derive from catalog rows, preserving endpoint/cost pins. Target-stem units
are `ceil(base * ceil(duration/30) / 4)`: 16/31/47/62 at base 62. Historical quote/request
CHECKs permit positive integers. Submits compare the quoted amount and catalog timestamp;
old quotes are refused, never silently debited at a new amount. Existing pair/long-song
and music-video admission checks already compare current prices.

Unpriced charges intentionally stay: manual editor commit 5, editor flat server render
10, Cinema episode/film unlocks 6/6. The recorded-cost `editor-server-render.credits_5s`
becomes 4; its flat override stays 10. The landing film is a separate follow-up and is
not re-rendered here. Legal free-credit copy changes its revision date; this is an
increased future grant, not a new purchase-consent contract.

## Accepted risks and rollback

Treatment of purchases and rewards made before the switch is unchanged by this migration;
the owner's decision on it is recorded outside this public repository.
No database admission price check is added.

Rollback is another forward migration with explicit financial treatment. Never restore
0633, rewind the ledger, or roll the Worker back to template billing v1 after applying
0637. This single transaction necessarily exceeds the normal 500-line preference because
it carries full latest function definitions; splitting it would violate atomicity.

The host must run npm test, lint, mobile unit/type checks, a fresh migration replay and
every ledger-tests workflow step. Database proof and device proof are not established by
static guard checks. The new acceptance suite uses a separately created local database.
