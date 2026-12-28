# Superwall in the mobile app: plan

Date: 2026-12-28. Status: proposed, nothing built. iOS only.

## Recommendation

Do not add Superwall to the app yet. Open store sales with the paywall we already have, record a baseline, and run the first test with RevenueCat. Add Superwall only if we want something RevenueCat cannot do.

Store sales are switched off in production (`storeSales` is `false` in `wrangler.jsonc`; `storeBilling`, which records purchases, is on). A new paywall tool has nothing to improve until people can buy.

RevenueCat paywalls are also already built into the app, behind `EXPO_PUBLIC_RC_PAYWALLS_ENABLED`, which no build turns on. All three are published in RevenueCat (checked 2026-12-28). ADR-0394 already plans the first two paywall tests there. That route needs no new SDK, no new vendor and no extra revenue share.

Superwall would add a paywall editor and audience targeting that change without an app release. It would cost 1% of paywall revenue above $10K a month, on top of RevenueCat. Translations need its $49 a month plan, and the app ships in 11 languages.

## What changes and what stays

| Part | With Superwall |
|---|---|
| Main plan offer (`HardPaywallGate`) | Superwall draws it for a test group. Our screen stays as the fallback. |
| Credit packs and Publish plan | No change |
| Taking the payment, restore | RevenueCat, through our existing `BillingProvider` checks |
| Granting credits | Our server only, from RevenueCat's signed webhook |
| Blocking paid actions | Our `guardPaidAction`. Superwall never decides who has access. |

## Order of work

**1. Record the data decision.** RevenueCat events carry each account's store customer ID. ADR-0108 (decision 3) keeps that ID private to the account, because a purchase or refund made under it lands on that account. The Superwall webhook added on 2026-12-28 passes it to Superwall. The owner was told this and chose on 2026-12-28 to keep the webhook running. ADR-0108 amendment 9, the vendor register and the privacy notice now cover it. Still to do before sales open: Superwall's data agreement, and the App Store privacy answers, which amendment 9 lists.

**2. Open store sales.** Continue `STORE-BILLING-PRODUCTION.md`. Purchase recording went on with [PR 3612](https://github.com/aljobson/Veyrnox.ai/pull/3612) on 2026-12-28. Change no paywall at the same time.

**3. Record a baseline.** Paywall views, trials, paid starts and refunds on the current screen. Set the sample size and stop date first, as ADR-0394 requires.

**4. Choose the tool.** Run ADR-0394 test T1 in RevenueCat. Continue to step 5 only if there is a named test it cannot run.

**5. Write the decision record.** It covers the new vendor, the data it receives, and the points below.

**6. Build it behind a switch that ships off.** Pin `expo-superwall` 1.9.2 exactly. It contains native code, so it needs a new store build and cannot go out as an over-the-air update.

**7. Prove it in the App Store sandbox,** then turn it on for a small share of new installs.

## Rules for the build

**Purchases go through our code.** On iOS Superwall hands us a product ID and nothing else. The handler finds that product in the RevenueCat `generation` offering and calls the same purchase path as today, so the lock, the web-plan check, the fresh price check and the pending record all still run. Do not copy Superwall's RevenueCat sample, which calls RevenueCat directly and skips all of them.

**Always return a result.** In 1.9.2 a handler that returns nothing is counted as "purchased". Every path must return purchased, cancelled, pending or failed.

**Check what was shown.** Save the accepted offer for each plan when the paywall opens, and compare it at purchase. Prices come from the store's own values. Credit amounts and trial length are passed in from our server's plan list, never typed into the Superwall editor.

**Use our access status.** Tell Superwall a person is subscribed from our combined store and web answer. RevenueCat alone does not know about plans bought on the website, so those people could be sold a second plan.

**Fail to our own screen.** If Superwall is slow, offline, skipped or broken, show the current paywall. Do not open Superwall on top of the current pop-up; replace it.

**Respect the analytics choice.** Superwall collects device details and paywall events. Start it only for people who chose Allow (ADR-0271). Everyone else sees the current paywall.

**English only on the free plan.** Show it only to people using the app in English unless we pay for translations.

**Update the disclosures again.** The SDK also collects device details and paywall events, which the wording added for the webhook does not cover. Update the vendor register, privacy notice, privacy manifest and App Store privacy answers.

## Must pass before anyone sees it

1. Buy, cancel, decline, Ask to Buy, and app closed mid-purchase each end in the right state, with credits granted once.
2. Someone with a web plan is never offered a second plan.
3. Switching account during a purchase credits the right account or nobody.
4. Restore works for a returning subscriber and says so when there is nothing to restore.
5. Airplane mode and a Superwall outage both show the current paywall.
6. A changed price or credit amount stops the purchase and asks for a fresh review.
7. VoiceOver, the largest text size, Terms, Privacy, Restore and "Not now" all work.
8. The existing billing and paywall tests still pass.

## Turning it off

Remove the placement in the Superwall dashboard and the app falls back to the current paywall without a release. The build switch removes it completely in the next release. Neither affects existing subscriptions, which stay with Apple and RevenueCat.

## Not confirmed yet

1. Whether the package builds cleanly in our app. I read the package but did not install it.
2. Which user ID Superwall needs to match a paywall view to a RevenueCat purchase.
3. Whether RevenueCat can run test T1 with the app as it is. The app looks offerings up by fixed name, which may need a small change.
4. Whether the store customer ID can be left out of the webhook. The RevenueCat webhook settings I used have no option for it.
