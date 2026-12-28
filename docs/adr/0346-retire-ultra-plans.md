# ADR-0346: Retire Ultra sales and preserve existing subscriptions

Status: support applied (0548); retirement in migration 0777, 2026-12-28 (amendment 1).

## Decision

The owner requires identical web and store prices and has decided to drop Ultra because its $1,238.40 yearly price exceeds the owner's stated $1,000 Apple price ceiling. Lite ($10 / $96.99), Starter ($19 / $182.99, Recommended), and Plus ($59 / $569) remain at [ADR-0343](0343-uniform-yearly-discount-plan-credits.md) prices and credits. Historical tables and applied migrations remain unchanged.

0545 adds nullable `retired_at` and replaces the nine-argument store event RPC with a ten-argument function whose final named `p_purchased_at` argument defaults to NULL. It deactivates nothing. Old callers still resolve using the default; the new webhook must not deploy before 0545. The owned-subscription read also returns the plan's interval, including inactive plans.

0777 (held as 0549 until amendment 1) retires exactly Ultra monthly and yearly, keeps the first retirement timestamp on replay, and asserts that the six monthly and yearly Lite/Starter/Plus rows stay active at ADR-0343 prices. The weekly App Store plans (0776) are not part of that check. No plans, mappings, balances or ledger records are deleted or directly rewritten. "Deactivating mappings" means refusing new purchases through the mapped plan's active flag; mapping rows remain for audit and settlement.

Web APIs and stale client catalogs exclude Ultra. Mobile custom cards exclude it, native paywalls with retired packages fall back to Credits, and both purchase gates reject it before store calls. Legacy names, translations, paid entitlements, and 60 Music downloads per month remain supported. Readiness accepts legacy entitlement attachments and warns "retired product still in offering" for stale offerings; a warning is not proof that sales have stopped.

## Existing subscribers and delayed deliveries

Existing Ultra subscriptions retain their own snapshot price and credits on same-product renewals, uncancellations and billing-period events. No forced cancellation, migration, refund or proration occurs. Existing Stripe renewal, refund, dispute, cancellation, expiration and yearly-cycle paths continue using the subscription snapshot. Owner-initiated termination of store renewals must use store tools.

New rows and switches to a different inactive plan require that plan's `retired_at`, a validated non-null store purchase time strictly before the cutoff, and an effective `initial_purchase` or `renewal` event. Event occurrence time is only for ordering. Same-product legacy renewals do not need the cutoff exception. Unmapped products fail. Active target behavior remains unchanged; switching away from Ultra remains supported. Missing/invalid purchase time or a purchase at/after cutoff is refused with `PLAN_NOT_FOUND`. The webhook already logs and acknowledges this permanent refusal; the owner must refund a charged refused purchase in the store.

**Disclosed deviation from R9:** the current adapter maps every `PRODUCT_CHANGE` to activate and has no verified applied/scheduled discriminator. [RevenueCat documents it as informational](https://www.revenuecat.com/docs/subscription-guidance/managing-subscriptions), with effective changes followed by renewal (Apple) or initial purchase (Google). A standalone product-change event therefore cannot qualify for the retired-target exception. The effective purchase/renewal may qualify. Active-target product changes retain existing behavior. Do not infer purchase completion from `new_product_id` or event ordering timestamps. Superseded 2026-12-28 for Generation: a product change on a live plan is now only a notice (migration 0774, ADR-0108 amendment 12).

## Required rollout (owner, separate from this source-only work)

1. Stop Ultra sales in App Store Connect, Play and RevenueCat and confirm closure. The parent session owns this. Old app builds can show cached offerings until closure; “no new purchases” is only true after this prerequisite.
2. Apply **0545 only** through `apply-migrations`.
3. Merge/deploy the web/mobile code and verify that the webhook forwards validated purchase time. Do not advance while old callers remain.
4. Retire: apply migration 0777 through `apply-migrations` (it was held at `docs/operations/0549_retire_ultra_plans.sql` until 2026-12-28).

**Rollout control:** `apply-migrations` applies every pending file, so the retirement was held outside the migrations folder until step 4. It is now 0777 in that folder, and the next approved `apply-migrations` run applies it. Until step 2, new webhook code calling the 9-argument function fails the RPC call and RevenueCat retries it, so merge and apply 0545 close together. This work makes no workflow or dashboard changes and applies no production SQL.

## Owner questions and exclusions

The number of Ultra subscribers on Stripe, Apple monthly, and Google monthly/yearly is unknown; production data was not read. Grandfathering at the snapshot terms is recommended. A sunset needs an explicit owner policy and store renewal closure, with customer/refund handling decided separately. Remove Ultra from offerings/listings during the store closure step.

Out of scope: store/Stripe/RevenueCat dashboards, production changes or subscriber queries; `packages/catalog/index.ts` margin model; historical `scripts/audit-pricing-parity.mjs` and `tests/pricingParity.test.mjs`; `docs/pricing/`, `docs/archive/`, and template prose.

The ADR README/baseline are frozen. The generated index discovers this standalone ADR without modifying them.

## Amendment 1 (2026-12-28): retirement shipped as 0777

The held 0549 becomes `0777_retire_ultra_plans.sql`. Its catalogue check now expects the credit unit of 0641 (1,050 / 2,000 / 6,200); the held text still expected the old figures and would have stopped. Nothing else in the decision changes.

What was checked on 2026-12-28 before promoting it:

- Production: no Ultra subscription has ever existed, on any channel. Both plans were still active, so a store purchase of Ultra monthly would have been credited, not refused.
- App Store Connect: `ai.veyrnox.generation.ultra.monthly` and `.annual` are Ready to Submit. They were never approved, so no customer could buy them. Apple's sandbox does list them in the plan switcher.
- RevenueCat: the `generation` offering holds the six Lite, Starter and Plus packages and no Ultra package.
- Google Play: the Ultra monthly base plan and its free-trial offer are Inactive, so it cannot be bought. RevenueCat lists no Ultra yearly product for Play; the Play Console itself was not opened.

**Still to do in the stores, before store sales open:** never submit the two App Store products for review, or delete them there. Apple does not let a deleted product identifier be used again. If an Ultra product were ever approved after 0777, a customer switching to it in Apple's own subscription screen would be charged and refused credits.
