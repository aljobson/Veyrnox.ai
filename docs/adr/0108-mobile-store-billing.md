# ADR-0108 — Mobile billing: in-app purchase for Credit Packs

**Status:** Proposed 2026-10-17
**Related:** [ADR-0106](0106-mobile-app.md) (slice M3), [ADR-0031](0031-stripe-replaces-lemonsqueezy.md), CLAUDE.md "Money & billing", "Provider webhooks", "Database"

## Context

The web sells Credit Packs through Stripe Checkout (`/api/v1/top-ups`, verified webhook `/api/webhook/stripe`, `credit_top_up`, `apply_top_up_refund`). Inside an iOS or Android app, credits are digital goods consumed in the app, so Apple and Google require their own in-app purchase. Stripe checkout cannot be used there.

The schema already expects more than one channel: `credit_packs.sales_channel` is checked `IN ('web')`, and the price floor is written against the web fee.

## Decision

1. **Consumable Credit Packs only.** One purchase, one grant, through the store's own purchase sheet. Subscriptions (ADR-0064) are out of scope. Web purchases keep working and credits are one balance on every surface.
2. **RevenueCat is the store integration, and its signed webhook is the evidence.** The app uses the RevenueCat SDK to start purchases. RevenueCat signs every webhook delivery (HMAC-SHA256 over `<t>.<raw body>`, `X-RevenueCat-Webhook-Signature`, 5 minute tolerance, checked with Web Crypto before the body is parsed), which meets the signature rule in CLAUDE.md. *Amended 2026-10-17 after reading RevenueCat's docs: the first draft said the webhook had only a shared header and planned a re-fetch of the transaction. The docs show HMAC signing, and their v1 customer endpoint does not list a store transaction id or a refund state for one-time purchases, so a re-fetch would add nothing we can verify.* Only `NON_RENEWING_PURCHASE` and `CANCELLATION` are acted on. Rejected alternative: verifying Apple's signed notifications and Google's Pub/Sub notifications ourselves (two certificate-chain and service-account implementations on the Worker, where `jose` is banned).
3. **A purchase is bound to its buyer by a secret customer id, not by a client-set one.** RevenueCat's `app_user_id` is chosen by the app, so using the Supabase id would let anyone buy under someone else's id and later refund it to claw credits back from them (or Freeze them on a shortfall). Each account instead gets a random UUID (`store_customers`, migration 0344) returned only to that signed-in caller by `GET /api/v1/store-purchases/customer`; the app passes it to RevenueCat's `logIn`. An event can only name an account whose secret the buyer already holds. *Amended 2026-10-17: this replaces the earlier plan to use Apple `appAccountToken` and Google `obfuscatedExternalAccountId`, which RevenueCat's docs do not expose.*
4. **Grants reuse the existing money spine.** New migration: `credit_packs.sales_channel` allows `'ios'` and `'android'` with a store product id column, and the sticker-floor check is rewritten per channel for the store fee (30%, or 15% under the Small Business Program, plus tax rules). A verified store transaction creates a `top_ups` row keyed by `store:<transaction_id>` and goes through `credit_top_up` (idempotent, append-only ledger, free-credit bookkeeping unchanged). Never a raw ledger insert. The Supply Consent wording stays; the store sheet shows the price.
5. **One path in.** `POST /api/webhook/revenuecat` is the only thing that credits: signature, then event-id dedupe in `webhook_events`, then `credit_store_purchase` keyed by the store transaction. RevenueCat retries a failed delivery for about 80 minutes; beyond that the RevenueCat dashboard's Retry button, or an operator replay, is the recovery. The app shows the new balance by reading `/api/v1/balance` after the purchase sheet closes. Restore purchases is a button on the account screen.
6. **Refunds.** Apple REFUND and Google voided-purchase events go through the same clawback rules as `apply_top_up_refund` (capped at `balance - free_balance - subscription_balance`, an account-action log entry, and the frozen-account rules from CLAUDE.md). Apple CONSUMPTION_REQUEST must be answered inside its window; the answer is built from the ledger (how much of the pack is spent).
7. **No steering.** The app does not mention, link to or price-compare the web store. Whether a US or EU link-out is allowed and worth it is a legal and commercial decision for the owner, and the default here is none.
8. **Rollout.** Server flag `STORE_BILLING_ENABLED` is off when unset: production vars are at the 77-var Cloudflare binding cap, so the flag is not added to `wrangler.jsonc` until something else is consolidated (staging sets it). Turning it on in production needs that slot, migration 0344 applied and the `REVENUECAT_WEBHOOK_SECRET` secret (one more binding). Sandbox purchases are free test purchases, so production ignores them; only staging sets `STORE_BILLING_ALLOW_SANDBOX`. Purchases run in the store sandbox first. `reconcile_top_ups()` must return zero rows with store rows included before the flag turns on in production.

## Risks that this repo cannot see

- **Store review of an AI generation app.** Apple 1.2 (user-generated content: filtering, reporting, blocking) and Google's AI-generated-content policy need in-app reporting and moderation. The web already has reports and an AUP; the app must expose them before review. LemonSqueezy refused us on AI media (ADR-0031); Apple and Google can too, and only review will say. Submit an early TestFlight external review before building the sync and refund code.
- **Margin.** A store pack at the same price nets 15 to 30% less than web. Prices or credit counts per store pack must be set so the floor holds; this is a pricing decision.
- **Three-way drift** between store, RevenueCat and our ledger. The reconcile job needs a store-side check (transactions without a grant, grants without a transaction).

## Owner prerequisites

Apple Developer Program with the Paid Apps agreement, tax and banking; Google Play Console merchant account; Small Business Program enrolment; a RevenueCat project with iOS and Android apps and a webhook header secret (`wrangler secret put`); product ids and price points for each pack; the decision in point 7.

## Verification

Done 2026-10-17 on a local Postgres replayed from every migration: 14 acceptance tests for migration 0344 (credit once, replay, concurrent deliveries, a transaction claimed by a second account, unknown or malformed customer ids, retired packs, full refund and replay, pack shape and fee floor, web checkout unchanged, grants, `reconcile_balances` and `reconcile_top_ups` empty); 12 unit tests for the signature, the event parser and both routes.

**Not verified, needs the store sandboxes:** RevenueCat's exact `store` spelling (`APP_STORE` and `PLAY_STORE` are assumed and an unknown value is ignored, not credited), that a refunded one-time purchase arrives as `CANCELLATION` with the same `transaction_id` as the purchase, and the app side (RevenueCat SDK, purchase sheet). None of it is live while the flag is false.

## Amendment 1 (2026-10-25): the mobile offer follows the live web catalog without a hard gate

The production app does not require a paid plan merely to enter after sign-up. Free Credits remain usable. The app instead mirrors the website's dismissible prompt: once for a new account in its first seven days, once per sign-in below 10 Credits, and once per zero-balance cycle. It does not open on Welcome or the Credits screen, and a store or network failure never blocks the app.

The Credits screen is the single store-billing destination. It shows the four AI Generation families from migration 0393 in monthly and yearly forms, with the localized store price, period, renewal and cancellation terms, subscription-Credit expiry, Restore, Terms and Privacy. An active Generation entitlement from either the store or the web suppresses another purchase. There is still no web checkout link or web/store price comparison.

Migration 0394 makes the active iOS and Android consumable catalog match the deployed web pack sizes: 100, 300 and 1,000 Credits. The USD ledger rows use the nearest ordinary store price points ($9.99, $24.99 and $74.99) to the web's $10, $25 and $75. Old store rows are deactivated, not deleted, so delayed RevenueCat purchases and refunds continue to resolve. It also maps the exact Google Play subscription identifiers RevenueCat sends (`productId:basePlanId`) for every Generation and Publish cadence; the base-plan id matches the cadence. The App Store, Play Console and RevenueCat products remain owner setup and must be proved with a signed sandbox build before submission.

## Amendment 2 (2026-10-29): separate production recording and sales

`STORE_BILLING_ENABLED` retains its recording meaning for webhooks and the authenticated customer route. New `STORE_SALES_ENABLED` permits new purchases only when its value is `true`; unset is closed. Both switches and `REVENUECAT_WEBHOOK_SECRET` are production Worker secret bindings, not public vars, preserving the 63-var budget. `STORE_BILLING_ALLOW_SANDBOX` must never exist in production as a var or secret. No flag or secret is set by this change.

The customer response adds `sales_open`. The phone keeps Restore available when sales are closed, refreshes sales on foreground and Credits/Account/Publish focus, and re-reads the customer route immediately before each purchase SDK call. Closing sales does not disable settlement, renewals, refunds or entitlements. Old TestFlight builds that ignore the switch must be retired before recording is enabled.

The migration-derived `scripts/store-billing-catalog.mjs` lists active saleable products; historical products remain accepted for settlement. `scripts/check-store-billing-readiness.mjs` checks selected-store configuration in catalog, recording and selling stages. Worker checks inspect secret names only; an unsigned probe cannot prove a correct signing secret. Signed delivery and transaction-to-ledger proof remain required in the ordered [production runbook](../mobile/STORE-BILLING-PRODUCTION.md). Rollback closes sales only, preserving recording and its signing secret for every existing purchase and subscription.

## Amendment 3 (2026-10-30): App Store price points for yearly Generation plans

The App Store has no price point at $108.00, $205.20 or $601.80, and its highest subscription price is $1,000.00. The runbook forbids a nearby store price that differs from the database, so the owner chose to round the yearly prices up to the next App Store point and charge the same on the web (migration 0407): Lite yearly $108.99, Starter yearly $209.00, Plus yearly $609.00. Credits are unchanged, and every yearly plan still keeps the 50% worst-case margin and beats the best Pack rate. Running subscriptions keep their price snapshot.

Ultra yearly ($1,238.40) is above the App Store maximum. At $1,000 with 2,411 credits a month it would break the 50% margin, so the owner chose not to sell it on iOS: 0407 removes its iOS mapping. It stays on the web, and the Android mapping is unchanged until Play pricing is decided. `scripts/store-billing-catalog.mjs` reads 0407, so the iOS catalog lists seven Generation subscriptions (27 saleable products in all). Monthly Generation prices ($10, $19, $59, $129) are App Store points and are unchanged.

## Amendment 4 (2026-10-31): RevenueCat dashboard paywalls behind a build switch

The owner asked for RevenueCat paywalls. Three are built in the RevenueCat dashboard as unpublished drafts, one per offering: `generation` (pwe4ccc06c80fa437a), `credits` (pw263706de69cd4625) and `publish` (pw8610b5be6f72409e). The app shows them through `react-native-purchases-ui`, pinned to the same exact version as `react-native-purchases` (see the current mobile TRD), on a modal route `/paywall?offering=<generation|credits|publish>`.

The paywall makes the purchase itself, so the app's rules run first: `onPurchasePackageInitiated` calls `checkPaywallPurchase` (`src/billing/paywallGate.ts`) and resumes the purchase only on `ok`. The checks are those of `BillingProvider.purchase`: the account is bound to its store customer id, a fresh read says sales are open, no other purchase holds the purchase lock, and a Generation plan is refused when a web or store plan is already active (or cannot be checked). Credits are still granted only by the store webhook; the app re-reads the balance after a purchase.

`purchaseLogic` (the app completing purchases) was not used: it needs `purchasesAreCompletedBy: MY_APP` for every purchase in the app, which would change the existing Credits and Publish flows.

The entry buttons on Credits and Publish appear only when the build sets `EXPO_PUBLIC_RC_PAYWALLS_ENABLED` to exactly `"true"`. No EAS profile sets it, so shipped builds are unchanged. The app's own Credits and Publish screens stay the fallback. Before turning it on: publish the three paywalls, add the Instrument Serif and Space Grotesk fonts if the paywalls should match the app, and check the yearly view on iOS (no Ultra yearly there).

The mascot Vey sits in a native header above the paywall and reacts to it (`src/billing/paywallVey.ts`): a wave and a line for the offering on open, a hop when a plan or the monthly/yearly switch is tapped, busy while the checks and the store sheet run, worried with the reason when a check refuses, calm on a cancel ("Nothing was charged"), and a clap with a success haptic after a purchase, held for 1.8 s before the paywall closes. The paywalls themselves carry no mascot image.

## Amendment 2 (2026-11-01): hard paywall behind `EXPO_PUBLIC_HARD_PAYWALL_ENABLED`

The owner wants the app closed to anyone without a paid plan, while still giving every new account its 10 sign-up Credits. This reverses amendment 1's "no hard gate" for builds that set the flag; amendment 1 stays the behaviour while the flag is off or absent. The flag ships off (it is not in `eas.json`).

With the flag exactly `"true"`:
- **Revised 2026-11-01 (owner): the paywall can be closed.** A signed-in person with no active store or web Generation or Publish entitlement (`billing.paidAccess` false) lands in the app and is shown the paywall (`HardPaywallGate`, a slide-up modal) which they can close with "Not now". They can browse, but nothing that costs credits runs until they subscribe: `guardPaidAction`, called from the API client's `beforeSend` (shared by every owner-bound client, Face Filters included), refuses `POST /api/v1/generations`, chat messages, editor server render and montage with a typed `402 subscription_required`, and the attempt brings the paywall back. While the store or server is still answering nothing opens; a store that is off or unavailable shows the paywall with retry, Restore and Sign out.
- The sign-up grant (`grant:signup`, ADR-0013) is unchanged: the Credits are granted and shown on the paywall ("Your N free credits are waiting") and become usable once a plan is active. No trial is offered unless an App Store introductory offer is configured on the product.
- The paywall sells the AI Generation plans from the existing `generation` offering with localized price, renewal and cancellation terms, Restore, Terms and Privacy, Sign out and Delete account. Account deletion and the legal pages stay reachable; first run is Welcome (the three Vey cards) -> Vibe check (`/vibe`) -> the paywall -> the app (owner, 2026-11-01). `/welcome`, `/vibe` and `/analytics-consent` are exempt from the gate; Welcome leads to `/vibe?from=welcome` instead of `/start` (the Vibe skip and finish leave for `/`, where the gate shows). If the Vibe check is not on in a build, Welcome goes straight to the gated app. With the flag off, Welcome still ends at `/start`.
- The dismissible `PaywallPrompt` is not shown while the gate is on.
- Existing signed-in people meet the gate on next launch.

**Limits, stated plainly:** the gate is in the app. The API still accepts a signed-in caller's request with free Credits, so this does not stop someone calling it directly or using the web app. Server-side enforcement (a refusal in the generation RPC for an account with no plan) would be a migration and is not part of this change. Check that App Store review accepts a gate with no free path before turning the flag on in a store build; the owner turns the flag on, by building with it set.

## Amendment 5 (2026-11-01): App Review's sandbox purchases credit one named account

Apple's reviewer buys in the store sandbox, and production ignores sandbox events so TestFlight testers cannot mint free Credits. Left alone, the reviewer pays, receives nothing and rejects the in-app purchases. Production now credits a sandbox event only when its RevenueCat customer belongs to the account named by the `STORE_REVIEW_USER_ID` Worker secret: the dedicated login written into the App Review notes. Any other account's sandbox purchase is still ignored, an unset or malformed value names nobody, and `STORE_BILLING_ALLOW_SANDBOX` stays forbidden in production. The webhook resolves the customer through `store_customers` (service role); a failed lookup answers 500 so RevenueCat retries. The exception covers packs and subscriptions alike, so the review account can hold Credits and plans that nobody paid for; use it only for review, never share its login, and delete the secret when no review is pending. An event that also names another registered account is not excepted, since the grant could reach that account. Sandbox events reach production only while the production webhook's environment is set to both; it returns to production after review.

## Amendment 6 (2026-12-27): the production switches move into `APP_RUNTIME_FLAGS`, both off

Amendment 2 made both switches production Worker secrets. On 2026-12-27 the live Worker held 63 vars and 65 secrets, 128 of Cloudflare's 128 text bindings, so adding either secret would make the next deploy fail. Recording is now the `storeBilling` key and sales the `storeSales` key of the production `APP_RUNTIME_FLAGS` object, as push and check-in already are. Both ship `false`: nothing is switched on by this change.

- **On means exactly `true`.** A missing key, the string `"true"` or a malformed object is off.
- **The old bindings still work.** `STORE_BILLING_ENABLED` and `STORE_SALES_ENABLED` open their switch at `"true"`, which is how staging runs, and close it at `"false"` whatever the group says. Neither may be a production var.
- **The switches stay separate.** Sales can be closed while recording settles renewals and refunds.
- **Sandbox crediting has no key.** `STORE_BILLING_ALLOW_SANDBOX` stays a staging binding, and `STORE_REVIEW_USER_ID` stays a secret (amendment 5), which needs one free binding when App Review starts.
- **Opening or closing is a reviewed change.** It is one pull request and one deploy, and `tests/storeBillingSwitches.test.mjs` pins the current value. Closing sales takes as long as a deploy, as deleting the secret did.
- **The readiness checker reads the values.** Secret values were hidden from it; the group is not. It fails if a switch is on in the group while its old binding is also present, because a hidden `"false"` would win.

## Amendment 7 (2026-12-27): what the app says after a pack purchase, and when a failed pack unlocks

**Confirmation.** The app says a pack's credits arrived only when `GET /api/v1/store-purchases/status` answers `credited` for that purchase's own store transaction. A risen balance alone still ends as unconfirmed. The outcome is shown under the pack that was pressed.

**Unlocking.** A pack stays locked on the phone while its purchase is unresolved, so that nobody pays twice. Until now an App Store refusal locked it for good. A sandbox refusal on 2026-12-27 showed why the error cannot be used to unlock it: StoreKit turned Apple's explicit refusal into `StoreKitError.unknown`, which RevenueCat reports as `STORE_PROBLEM`, the same answer as a payment it lost track of.

The owner decided that on iOS a pack whose purchase ended in `STORE_PROBLEM` unlocks 10 minutes later, only if Apple then shows no payment for it. Two places are read. The phone's own App Store list (native module `store-transactions`) is read before the sheet opens and again before unlocking: an unfinished payment, or one that was not there before, keeps the pack locked. A RevenueCat customer record fetched fresh is the second, for a payment made on another device. A list or record that cannot be read, and a record computed offline, keep the pack locked. A payment awaiting approval, a network or unknown error, and an app closed during the sheet never start the wait. Android is unchanged.

`Transaction.unfinished` and the RevenueCat record are not enough by themselves: RevenueCat also finishes a transaction whose upload its server refused with any status that is not 5xx, so that payment is in neither. `SKIncludeConsumableInAppPurchaseHistory` is therefore set in `Info.plist`, which makes `Transaction.all` keep finished consumables. Apple honours it from iOS 18. On an older iOS, or when the list could not be read before the sheet opened, a refused pack stays locked. So does one refused before this release, and one for which another account on the same phone has since bought the same pack. The key also means RevenueCat's restore may send a credit pack transaction instead of a subscription one; restore must be checked in the sandbox before sales open. Credits are granted per transaction by our server, so a longer list grants nothing.

**Accepted risk.** If Apple completes the first payment after the pack has unlocked and the person has bought it again, they pay twice and receive both packs' credits, because each transaction is credited once.

The native module needs a new store build. On an older build the check cannot run and the pack stays locked.

## Amendment 8 (2026-12-28): production records store purchases, sales still closed

The owner turned production recording on: `storeBilling` is `true` and `storeSales` stays `false`. The server now accepts signed RevenueCat events for purchases, renewals, refunds and expiries, and gives a signed-in app its store customer id, so Restore works. The app still refuses every new purchase, because it reads `sales_open: false`.

This followed the runbook's order. The TestFlight builds that ignore the sales switch (19 and earlier) are expired. On staging, sandbox purchases granted once, refunds came back off once, and a subscription started, renewed, was cancelled and expired correctly. App Store Connect now sends RevenueCat its server notifications for both environments; without them, a pack refund was noticed only at the customer's next purchase.

Production still ignores sandbox events, so TestFlight purchases credit nobody. The one exception is the App Review account of amendment 5, and `STORE_REVIEW_USER_ID` is not set today. Opening sales is a separate decision and pull request. Once a store purchase exists, recording must not be turned off: renewals and refunds would be missed. To stop new purchases, close sales.

**Open before sales (settled by amendment 10).** If one Apple account pays for a subscription under one Veyrnox account and then restores under another, RevenueCat can move the purchase, and its later events name the second account. `apply_store_generation_event` and `apply_store_publish_event` answer `SUBSCRIPTION_OWNED_BY_OTHER`, which the webhook treats as final: a refund then takes nothing back, and a paid renewal credits nobody. It needs a real store subscription, so it cannot happen while sales are closed. Packs are not affected, because a pack refund is found by its store transaction.

## Amendment 9 (2026-12-28): Superwall also holds the store customer id

RevenueCat now sends its events to a second company. On 2026-12-28 the owner created a Superwall account and had a RevenueCat webhook named "Superwall" added for every app in the project, production and sandbox. Told that the events carry the store customer id, and offered a pause, the owner chose to keep it running.

**What this changes.** Decision 3 says the id is returned only to its signed-in owner. RevenueCat always held it as well; Superwall now does too. Each event carries the id (`app_user_id`, `original_app_user_id`, `aliases`), the product, price, currency, country, dates and store transaction ids. The app sets no RevenueCat customer attributes, so no name or email address is in them. Setting one later would send it to Superwall too.

**The risk accepted.** Whoever has an account's id can make a store purchase under it and then refund it. For a pack, the clawback takes back Pack credits that account still holds, and Freezes the account if they fall short or if it has generated anything since that purchase that was not refunded. So an active account can be Frozen even when every credit is recovered. Someone inside Superwall, or with access to our Superwall account, could now do that. It needs open sales, a real payment and a refund the store grants, and it cannot move credits to anyone else.

**What does not change.** Superwall decides nothing here. Credits still come only from RevenueCat's signed webhook to our server, and a Superwall outage affects no purchase. Its SDK is not in the app.

**To stop it.** Pause or delete the "Superwall" webhook in RevenueCat. Ids already sent stay with Superwall until it deletes them, and `store_customers` has no way to replace an id.

**Open before sales.** The [vendor register](../compliance/sub-processors.md) and the Privacy Policy (b078, b093, b094) now cover this; the policy names no supplier, as decided on 17 November. Still for the owner or counsel:
- Superwall's data agreement, processing region, retention and deletion on request.
- Whether legitimate interests is the right basis. The records are sent whatever a person chose under optional analytics.
- The App Store privacy answers and `NSPrivacyCollectedDataTypePurchaseHistory` in `apps/mobile/app.json`, which give app functionality as the only purpose (ADR-0127).

## Amendment 10 (2026-12-28): a subscription restored on a second account

RevenueCat's default is to transfer a purchase to the account that restores it, and later events can then name that account. Migration 0772 finds the plan by the store's original transaction instead of refusing the event:

- A refund, an expiry, a billing issue, or renewal turned off or on settles on the account that holds the plan here.
- A paid purchase or renewal moves the plan to the named account and credits it there, once. Until then the first account keeps the plan.
- A move ends the period it replaces. What is left of that period's credits goes from the first account, as a renewal already does on one account (no rollover, ADR-0064). Otherwise an upgrade paid on a second account would leave both periods' credits to spend. Its Pack and Free Credits, and credits from another plan it bought since, are not touched. The ledger row is `reverse:subscription_refund`, the same reversal a refund uses, although nothing was refunded.
- The plan stays put, and its holder is credited, when the named account is erased or has another live plan of the same kind. If the holder is erased and the named account has another live plan, the payment is flagged for an operator refund and credits nobody.
- A Generation trial is still refused on a second account (ADR-0313).

The webhook logs each move with its event id. The ledger shows which account each payment credited.

**Known limits.** The first three also exist on a single account.

- A store refund names a payment, but the reversal is of the latest one. If a payment made under the first account is refunded after the plan has moved and renewed, the plan ends and the second account loses the current period's credits. If a refund arrives before the renewal it refunds, it takes the first account's current period.
- Events apply in time order. If a renewal is delivered late, after a newer event for the same plan, it is recorded and credits nobody. (Changed by amendment 19: it is credited.)
- A flagged plan stays flagged. Later renewals credit nobody and are logged as needing a refund.
- A Frozen account's plan can renew on another account, which is credited, because it is a new payment.
- A referral earning for a payment is found through the plan's account. If the plan moves within the hour before the referral sweep has seen that payment, the referrer earns nothing for it.

## Amendment 11 (2026-12-28): refunding a yearly plan

A yearly plan is paid once and credited month by month (0383). A store refund reversed only the paid grant, which is month 1. From month 2 on it took nothing back, and the running month's credits stayed spendable until they expired. Migration 0773:

- A refund also reverses the month that is running, as a website refund already does. Months that are over have expired, so there is nothing to take. Spent credits are not taken from Pack or Free Credits.
- A refund, or a payment for a monthly plan, clears the paid year's schedule. It used to stay, so the hourly sweep went on granting the yearly plan's months beside the next payment.
- A refund counts however late it arrives. It used to be ignored once the plan had expired, or after any later event, and the expiry a refund causes can arrive first. Now it is out of date only when a newer payment has been credited, and then it takes nothing.

The known limit in amendment 10 still holds: a refund with no newer credited payment reverses the latest payment, whichever payment the store refunded. So a yearly payment refunded after a change to a monthly plan takes the monthly plan's current credits, and one refunded after the next year was paid ends that year. A flagged plan is still left for an operator.

## Amendment 12 (2026-12-28): a plan change takes effect when it is paid for

RevenueCat sends `PRODUCT_CHANGE` when a change is made or scheduled, [not when it takes effect](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields). A `RENEWAL` (Apple) or `INITIAL_PURCHASE` (Google) follows when it does. We used to count the notice as that payment and replace the plan, its credits and its period. So a lower plan scheduled for next year cut the monthly credits of the year already paid for, a higher one raised them unpaid, a Publish year just paid for could take the end date of the weekly plan before it, and a notice stamped after its own payment made that payment out of date, so it credited nobody.

Migration 0774, for Generation and Publish plans:

- The notice is recorded and turns renewal back on for a live plan. It never creates, revives, replaces or extends a plan. Price, credits, period and event order stay as the last payment left them, and an unpaid plan stays unpaid. The payment that follows brings the new plan.
- A notice for a plan we have not seen is answered with an error, so RevenueCat sends it again once the purchase is in.
- A "renewal off" event older than the notice is out of date, as it was before.

This also settles the deviation disclosed in ADR-0346.

**To confirm in the sandbox before sales open:** RevenueCat's docs do not say that the `RENEWAL` after a change carries the new product in `product_id`. The code relies on it, as it did before.

**To check before Android sales open:** a change made in Google Play can arrive as a purchase with a new original transaction while the old plan is still live. That purchase is flagged for an operator and credits nobody, as before.

## Amendment 13 (2026-12-28): weekly plans on the App Store

The owner brings weekly AI Generation plans back for the app paywall. Migration 0776 adds `lite-weekly` ($3.99, 250 credits a week), and reprices `starter-weekly` ($6.99, 460) and `plus-weekly` ($19.99, 1,430), which 0371 had withdrawn. The products are `ai.veyrnox.generation.{lite,starter,plus}.weekly`, with the same 3-day trial as the other plans.

- Every plan keeps the 50% worst-case store margin of ADR-0343, and costs more per credit than its monthly plan, so a longer plan stays the better value. The migration refuses to apply otherwise.
- A paid week grants its credits once and they end with the week. A yearly plan is still the only one credited by the sweep.
- An upgrade is paid for and applied at once, and its week can end before the credits of the month it replaces. The grant refuses a period that is not newer, so that customer would have paid and received nothing. The replaced plan's remaining credits now go first, as they already do in every other plan change.
- The app does not offer weekly yet: its product filter and its plan list know monthly and yearly only. That is a separate change, and it needs a plan list for the app that includes weekly.
- The known limit in amendment 10 matters more here: a refund of an earlier week that arrives after the next one was paid still takes the current week.
- App Store only. No Google Play product is mapped, and the website does not sell weekly. `list_credit_subscription_plans` leaves weekly out: the website's reader refuses more than ten plans, eight are active, and three more would have closed its plans page.
- A weekly subscriber gets the standard 7 Audio downloads in each paid week (0506's default), about 30 a month. Starter monthly has 20.
- Nothing is on sale until the products are approved in App Store Connect and the store sales switch is on.

## Amendment 14 (2026-12-28): the app shows weekly plans and savings

The app can now show weekly beside monthly and yearly, and names what monthly and yearly save.

- Released app versions treat a weekly package in the `generation` offering as an unverified list. Weekly therefore has its own RevenueCat offering, `generation_weekly`, which only this version and later ones read. Never add a weekly package to `generation`.
- The public plan list gains `store_plans`: the active weekly plans that have a store product, from `list_store_weekly_plans` (0780). `plans` is unchanged, so the website and released apps see what they saw before. The signed-in website read does not carry it. A failed read leaves the field out, and the app then withholds weekly and sells the rest.
- A saving compares a year of payments: 52 weekly, 12 monthly or 1 yearly, from the store's own prices in the person's currency, rounded down. Without a weekly plan, yearly is compared with monthly as before and monthly claims nothing. The Superwall paywall uses the same sum.
- Monthly stays the opening choice.

## Amendment 15 (2026-12-29): weekly plans on Google Play

The owner extends the weekly plans of amendment 13 to Android, with the same prices, credits and 3-day trial. Migration 0783 maps `ai.veyrnox.generation.{lite,starter,plus}.weekly:weekly` to the plans of 0776. No price, plan or settlement code changes. This replaces the "App Store only" line of amendment 13; the website still does not sell weekly.

- The products belong in the `generation_weekly` offering and carry the `generation` entitlement, as on the iPhone. The readiness check now tells the two apart: before, it expected weekly inside `generation`, which amendment 14 forbids.
- Nothing is on sale until the three products exist in Google Play and the Android app is released. The Google Play check in amendment 12 still has to be made first.

## Amendment 16 (2026-12-29): production sales open

`storeSales` becomes `true` in the production `APP_RUNTIME_FLAGS`. The app can then open the store's payment sheet. Before this, a purchase stopped before the sheet, so neither a TestFlight tester nor Apple's reviewer could buy.

- The iPhone app is not released, so only TestFlight testers and App Review can reach a Buy button, and both buy in the sandbox without paying. When Apple approves the version, real sales start with its release and need no second switch.
- Production still ignores sandbox events. A tester's purchase therefore completes on the phone and adds no Credits. Only the App Review account of amendment 5 is credited, once `STORE_REVIEW_USER_ID` is set and the production webhook also receives sandbox events (runbook step 5b). The app must not go to App Review before that works, or the reviewer pays and receives nothing.
- That secret needs a free text binding and the live Worker used all 128. `FREE_ALLOWANCE_ENABLED` is removed to make room. It was `"false"`, and `lib/freeJob.js` answers off whatever the environment says, so no generation is priced differently.
- Migrations 0772, 0773 and 0774, which the runbook requires first, are applied in production. Builds 17 to 19, which ignored the sales switch, are no longer in TestFlight.
- Android stays unsold: its products and app are not released.
- To close sales, set `storeSales` back to `false`. Recording must stay on for renewals and refunds.

## Amendment 17 (2026-12-30): a plan purchase cut off while the App Store sheet was open

On 2026-12-30 the app was closed while the App Store sheet was open. Every plan in that family then stayed locked on the phone for 24 hours, and the app said only "Waiting for confirmation. Don't buy again."

**No early unlock.** The pack rule of amendment 7 does not carry over to plans. It starts only when the App Store reported the purchase as failed. A closed app reports nothing, and one possible reason for that is an Ask to Buy request still waiting for a parent. Such a request is not a transaction: developers report that it is missing from the phone's App Store list, and neither `Transaction.unfinished` nor the RevenueCat record holds it. "Killed before paying" and "waiting for approval" therefore look the same, and unlocking on an empty list could charge the buyer twice. The lock keeps its 24 hours, the time Apple gives for a request before the child has to ask again.

**What changes on iOS.**

- The app says what is happening and when to try again: "We're still waiting for the App Store to confirm your last plan purchase. If it doesn't go through, you can buy again after {time}." The time is 24 hours after the purchase began, rounded up to the minute. A restart does not move it.
- The first press after that time works without restarting the app. It reads the RevenueCat record from the server, not from a cache, and opens the sheet only when that record shows no plan in the family. A plan found there switches on in the app and no sheet opens. A record that cannot be read, was worked out offline, failed its check, or arrives after an account change keeps the plan locked.

Android keeps its wording and its behaviour. Packs are unchanged. The dashboard paywalls of amendment 4 follow the same retry time but keep their own shorter lines; no build profile turns them on.

**Known limits.**

- App Review can still meet the 24-hour lock if a reviewer closes the app during the sheet. The app now explains it. Another Veyrnox.ai account on the same phone is not locked.
- The 24 hours count from just before the sheet opens. An Ask to Buy request is sent a little later, so it can outlive the lock by the time the sheet was open.
- As before this amendment, the lock can also end when the app reads the store record on its own after 24 hours, and that record can come from RevenueCat's cache.
- Unlocking the same plan sooner would need a sandbox test showing that Apple never charges twice for it, Ask to Buy included. That has not been tested.

## Amendment 18 (2026-12-30): who refunds a purchase made in the app

Decided by the owner. The Refund Policy now says that Apple or Google handles refund requests for anything bought in the app, under its own rules, because it took the payment. It says where to ask, that a refund removes the paid features and unused Credits that came with the purchase, and that statutory rights are not affected. Our own refund steps on that page and in the Terms (packs, Credit Subscriptions, the Publish Plan and Cinema Pass) now start with "Website purchases", so the two never promise different refunds for one purchase.

Only the wording changes. A store refund still reaches us through RevenueCat and settles as this ADR already describes.

## Amendment 19 (2026-12-31): a payment that arrives after a newer notice

RevenueCat does not promise its events in order. In the sandbox test of 30 to 31 December, the last renewal of a weekly plan and the "renewal off" that followed it arrived together and were settled in the wrong order. Every event older than the last one applied was recorded as out of date, so that paid week added no Credits. It could happen on any AI Generation plan, for example to someone who turns renewal off around the time they are charged.

Migration 0785:

- A purchase or renewal is credited, once, although a newer notice about the plan is already settled. It is still out of date when a payment as new or newer is credited, when the store has since refunded or ended the plan, or when its period is over.
- The last word on renewal stands. A plan that was set to end still ends, and one that was turned back on goes on. This also covers a plan that had lapsed, where the "renewal off" is recorded before the payment that revives it.
- A late payment names an account like any other, so amendment 10 decides whether the plan moves with it.

Free trials, change notices and "renewal on" still add nothing when they are late. Publish plans are unchanged: they carry no Credits, and the newer notice already brings the end date of the paid period.

**Known limits.**

- A yearly payment that reaches us more than a month after it was made is refused with an error, not credited, because its first month is over. Before, that was silent when a newer notice had been settled. An operator has to settle it.
- An expiry or refund stamped after a payment blocks it, even one that belongs to the period before.
- A late payment makes the plan active with its own end date, also when a newer billing issue or a later end date was already recorded. The next store event corrects it.

## Amendment 20 (2026-12-31): a store plan is managed in the store

The plan card offered "Stop renewal at period end" and "Cancel unused plan within 14 days" for every live plan. Those actions end a Stripe subscription, so for a plan bought in the App Store or Google Play the server refused them, and the person found out only after tapping.

`GET /api/v1/credit-subscriptions` now returns `billed_by` with the plan: `web` when it has a Stripe subscription, `store` when it is active or past due without one, and null otherwise. No Stripe identifier is sent. For a store plan the app shows "Manage subscription", which opens the store's own page, and the website says where to change the plan. The cancel route still refuses a store plan.

**Known limit.** A phone that did not buy the plan, for example an Android phone for a plan bought on an iPhone, may have no store page to open. It then shows only where to change the plan.

## Amendment 21 (2026-12-31): the stay offer works on every plan

The 15% stay offer could not be bought. The app looked for the App Store offer code `stay15` only, and it refused any plan with an introductory offer. Every plan has had a three-day trial since 2026-12-18.

- **Codes.** Apple accepts an offer code once per subscription group. The app now finds `stay15` or the plan's own code, `stay15_<plan>_<period>`, for example `stay15_lite_annual` or `stay15_publish_monthly`. Another plan's code is ignored.
- **Trial.** On iPhone, a plan with exactly the standard three-day trial can sell the stay offer. Any other introductory offer still blocks it.
- **Who can buy.** Just before the store sheet, an Apple account that can still start the trial is refused, because it has never subscribed. The app had not been released when the trials began, so no App Store subscriber predates them. If the store cannot say whether the trial was used, the offer is refused too: nothing is charged and no attempt is recorded. Apple also limits these offers to current and former subscribers.
- **Unchanged.** The button promises 15%, so a price outside 14.5% to 15.5% is still hidden. Retired Ultra plans still show no offer.

**Known limit.** Apple's price steps leave some prices outside that range, including Starter monthly and Publish weekly and monthly in the US. Those subscribers do not see the offer.

## Amendment 22 (2026-12-31): the trial is named before sign-up, and "Plan active" leaves by itself

The offer shown before an account exists always said "Choose and pay for a plan", even when the store offered the three-day trial. It read the plan list through the app's signed-in client, which sends nothing without a session. It now reads the same public list, `GET /api/credit-subscription-plans`, with a plain request and no credentials. The trial is still named only when both the store and that list confirm it. If the list cannot be read, the old wording stands.

After a plan opened the app, "Plan active." was placed above the page. It pushed every screen down and stayed until the next page change. It now floats just above the tab bar for five seconds. A screen reader is still moved to it, and while one is on the message stays until the page changes.

## Amendment 23 (2026-12-31): a bought plan shows without leaving the page

The store tells the phone about a purchase at once. The server hears from RevenueCat a few seconds later. The Credits page and the locked Publish screens asked the server once, straight after the purchase, and so kept the old balance and the "Unlock" card until the customer left the page or pulled it down.

- **Asking again.** While the store says a plan is on and the server does not have it, the app asks the server again, at growing intervals of up to five seconds, for at most two minutes. A failed read does not stop it. It only reads: it buys, credits and unlocks nothing.
- **Screens.** The Credits page, the locked Publish card and the Publish tab read their own data again when the server has the plan. The balance is read again too, because the credits arrive with the plan.
- **Unlock and restore.** The locked card no longer reloads its page straight after a purchase, or after a restore the server has not seen yet. That read was refused and drew the card again.

If the server still does not have the plan after two minutes, the app asks once more each time the customer comes back to it. A visit or a pull works too, as before.

## Amendment 24 (2026-12-31): a store plan that has run out does not block the next purchase

A store plan is ended by its expiry notice. When that notice was lost, the old plan still counted as live long after its paid period. The next payment was flagged as a second plan: the store had taken the money, and the account got no Credits and no Publish access. A test plan showed it on 2026-12-31. No real customer had a store plan yet.

- **When a plan has run out.** Its period ended more than 3 hours ago, or more than 60 days ago if its payment is overdue (`store_plan_ran_out`, migration 0793). RevenueCat tries a notice again for about 80 minutes, so a renewal has had its chance by then. The App Store and Google Play go on collecting an overdue payment for up to 60 days.
- **What ends it.** For AI Generation, a new store payment or trial on the same account. For Publish, also anything else that looks at the account's plan: another store or Stripe notice, a website checkout that is started, or a complimentary plan. The old plan is ended at the end of its period. An expiry notice that comes later is recorded and changes nothing. If the store renews it and no other plan is live, it opens again.
- **What still blocks.** A plan that is running, has just ended or is overdue, and any plan billed on the website: Stripe settles those. A second purchase beside one is flagged for an operator refund, as before.
- **On the website.** A Publish plan can be bought there again once a store plan has run out. An AI Generation plan is still refused there until the old one is ended.

Known limits:

- If the store renews the old plan after all, while the new one is live, the old plan is flagged. That payment and every later one on it add no Credits, also once the new plan has ended, until an operator settles it.
- A purchase flagged before this change stays flagged.
- A run-out plan is not ended by itself, so until one of the above happens the plan card can go on showing it as active.

## Amendment 25 (2027-01-01): a plan changed on the store's page shows on return

A customer changes or cancels a store plan on the store's own page. The Credits page read the plan only when it was opened, so after a switch it kept the old plan, its Credits and the old balance until the customer left the page. A sandbox switch from Starter to Plus on an iPhone showed it. The Credits themselves were right.

- **On return.** When the app comes back to the front with the Credits page in view, the page reads the plan again. The server hears of a store change about 15 seconds after the store does, so a store plan, running or ended, is read for 45 seconds at growing intervals of up to five seconds. A plan billed on the website, or no plan, is read once.
- **When the plan differs.** The balance and the account's access are read again, and the store's own record is fetched from its server: the copy saved on the phone still held a plan that had ended, which kept the plans to buy off the page. So the Credits change with the plan, and a plan that has ended makes room for a new one.
- **When one of those reads fails.** It is made again after the next plan read, within the same 45 seconds or on the next return.
- **On opening the page.** If the plan has ended but the app still counts it as active, access and the store's record are read fresh once, and again on the next return if that failed, so a plan that ended while another page was open does not hide the plans to buy.

It only reads. A change the server hears about later than that shows the next time the page is opened or the app comes back.

## Amendment 26 (2027-01-02): one big price, the trial shown day by day, and a real reminder before it ends

The plan screens put three full cards side by side in weight, each with its own price, examples and Publish note. The free trial was one sentence, and nobody was told before it became a paid plan: ADR-0316 left that reminder as not done.

- **One big price.** The chosen plan's store price and renewal period are the largest words on the locked screen. The monthly equivalent and the saving sit below it. Lite, Starter and Plus are short rows, and what a plan makes is said once, for the chosen plan. The Credits plan cards and both Publish plan lists put the price first as well. Every price is still the store's own text, yearly is still the default, and choosing a row still buys nothing.
- **The trial, day by day.** A plan the store offers a trial on shows Today, Tomorrow and the date of the first charge, with the amount. "3 days free, then" and the price sit beside every buying button. Nothing about a trial appears for a person the store says cannot have one, or when the store does not say.
- **The reminder.** The phone sets one notification two days before the trial ends, which is a day after it starts and a day before the stores' last moment to cancel. The phone asks to send notifications only when the trial has just been bought on it, and never before. A trial the store confirms only later, such as one a parent has to approve, still counts while the phone is waiting for that purchase. The Tomorrow step is left out when the phone can no longer ask, so the page promises no reminder it cannot send.
- **When it is taken away.** The store's record decides: a renewal that is off, a paid plan or no plan removes it. Each store account on the phone has its own reminder, so signing in to a second account never touches the first one's.
- **Without push.** The phone sets and shows the reminder itself, so it works in a build with `EXPO_PUBLIC_PUSH_ENABLED` off, as the iPhone builds are today. `TrialReminderTaps` opens Credits on a tap in every build, and shows the reminder while the app is open when push is off; with push on, the push provider shows it. It sits inside the signed-in layout because the index screen replaces anything opened earlier in a launch with Home. The native module is read only when it is used, so a client without it still starts.
- **On the website.** The chosen plan has the largest price, what plans leave out is said once below them, and the Publish plan list no longer shows two ticks on a line.

Known limits:

- The reminder lives on the phone that saw the trial. Deleting the app or turning notifications off loses it, and a cancellation is noticed only the next time the app reads the store's record. So its text says how to avoid the charge, not that a charge is certain.
- The date of the charge is counted from now on the phone. The store's own sheet shows the exact one.
- The store's test trials last minutes, so no reminder is set for them.

## Amendment 27 (2027-01-02): the trial is named on the Credits cards, and the recommended plan leads every list

A look at the new screens on a real iPhone found three faults, and checking the fix at the largest text size found a fourth. Two of the four came from amendment 26.

- **The trial on each card.** Amendment 26 took the trial line off the Credits cards, so the page first named the trial below three full cards. Each card the store offers a trial on now says it right under its price. What the trial credits are is said in the day by day steps once a plan with a trial is chosen, and on the cards until then.
- **One order.** Credits, the plan sheet and the signed-out price list now show Starter, Lite, Plus, as the locked screen does. `recommendedFirst` in `src/lib/billing.ts` sets the order for all of them. The website keeps Lite, Starter, Plus.
- **Room in the period buttons.** The three lines on Yearly touched the edge of the button, on Credits and on the locked screen. Both now keep 8 points above and below.
- **The price at large text.** From 1.6 times the normal text size, a price could split between its digits. The amount and the period now have a line each there, and each shrinks to fit.

No price, product, trial or purchase step changes.

## Amendment 28 (2027-01-02): a three page tour opens the locked screen

The locked screen described the app in words only, in a list of six tools behind a link that had to be tapped. The owner asked for a tour people can swipe, and named its pages: Music Studio, Editor and AI Social Streaming.

- **What it shows.** `FeatureTour.tsx` sits above the plans. Music Studio and Editor each play their first-run film from the website, one at a time, and only while their page is on show. AI Social Streaming shows the posters of four titles that anyone can watch there.
- **Where the price is.** The tour is in the page that scrolls. The price summary and the button below it do not move when the page turns.
- **How it moves.** It turns by itself after one film, counted from the film's first picture, until the person touches it. A film that has not appeared after twice that time is passed over. It never turns by itself with Reduce Motion, with a screen reader, or before both settings are known. A screen reader meets only the page on show, and the three bars are tabs with the tool's name.
- **What it promises.** Nothing that a plan does not change is sold as part of the plan: the streaming line says that free watching is by the month, which is the limit in place, and that showing a film needs an application. Publishing to other channels keeps its own line under the plans, because it has its own plan.
- **What moved.** The list of six tools is gone. The example of what the person was making (Ellis for video, the picture for image) stays and is now under the plans, so the plans are not pushed further down. The Ellis film waits for Play there, so two films never start together.

The films are files on the website. A phone update with the tour must wait until they are live there; until a film loads, its still picture shows.

No price, product, trial or purchase step changes.
