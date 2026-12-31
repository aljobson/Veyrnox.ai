# ADR-0314: Web hard paywall

Status: proposed, built behind `HARD_PAYWALL_ENABLED` (staging `"false"`, omitted in production where it means off: production vars are at the 65 binding cap, `tests/workerBindingBudget.test.mjs`); not turned on. Web counterpart of the mobile gate in [ADR-0108](0108-mobile-store-billing.md) amendment 2. Owner, 2026-11-01: "we giving the first 10 credit but they need to subscribe", on both web and mobile.

## Context

Today a new web account can use the product on free credits and sees only a dismissible Credit Pack prompt (`PaywallPrompt`, ADR-0064). The owner wants nobody to use the signed-in product until they hold a paid plan, with the first 10 credits given when they subscribe.

## Decision

With the request-time server var `HARD_PAYWALL_ENABLED` exactly `"true"`, a signed-in person without a live plan sees the paywall and nothing else in the signed-in app (every route under `/app`). A live plan is either of:

- an AI Generation subscription: `GET /api/v1/subscriptions` returns a `credit_subscriptions` row with status `active` or `past_due` (a store plan bought in the mobile app counts, same table);
- a Publish Plan: `GET /api/v1/social/plan` returns a subscription with the same statuses. A failed or closed (503) Publish read only means no Publish plan.

`pending`, `flagged` and ended rows do not open the gate. Existing signed-in users meet the gate too.

The gate is `HardPaywallGate`, wrapped by `app/veyrnox/app/template.js` around the page and the daily check-in (the check-in grants credits, so a locked account never reaches it). It shows the existing `CreditSubscriptions` panel: plans with price and renewal terms, the consent box, Stripe checkout, return recovery, and (for a pending or flagged plan) manage and cancel. Around it: Terms and Privacy links, Sign out, and the existing `DeleteAccountPanel`. The plan is re-read on a finished checkout (`veyrnox:balance-changed`) and when the tab regains focus. States: checking (spinner, nothing else), locked, unknown (the AI Generation read failed: message plus Try again, the sign-out and delete controls stay).

Stays reachable: everything outside `/app` (marketing, `/models`, `/presets`, templates, pricing, legal, sign-in), account deletion, and `/app/admin` (its own Access and second-factor checks; operators must not need a plan). The dismissible `PaywallPrompt` is suppressed while the flag is on, whatever the plan.

No new route, no migration, no RPC. The plan labels are the existing Stripe ones; the paywall copy is `app.hardPaywall.*` in 11 locales, taken from the mobile paywall's translations (machine drafted, native review still owed).

## This gate is UI-level only

It stops the signed-in web app rendering. It does not stop a person calling `/api/v1/*` with their own token, and the sign-up grant still lands at email confirmation. Refusing generation for accounts without a plan, and moving the first 10 credits to the first paid invoice, is a separate server-side change (grant-timing migration). Until it lands, treat the gate as product behaviour, not as spend protection (ADR-0013).

## Consequences

- Flag off is today's behaviour; turning it on is the owner's call and a one-var change. To turn it on, add it to production `vars` as `"true"` and raise the binding cap with its own ADR line; remove it to turn it off.
- A paid person whose plan read fails is not shown plans; they see "we couldn't check your plan" with a retry.
- Crawlers and signed-out visitors reach `/app` pages only through the brief "Checking your plan…" screen while the flag is on.
- Open: Publish checkout is not offered in the gate (AI Generation plans only); a Publish subscriber passes it.

## Free trial (owner, 2026-11-01): built elsewhere, behind its own flag

The subscription comes with a 7-day free trial that carries the 10 credits; the first charge is made after the 7 days, and the person can cancel any time before day 7 to avoid it. This ADR does not own it:

- Server: [ADR-0313](0313-starter-credits-on-first-subscription.md) (the 10 credits arrive at trial start, migration 0422) and `SUBSCRIPTION_TRIAL_ENABLED` (Stripe `trial_period_days`, the trial consent version).
- Web paywall copy and the three-step flow: [ADR-0316](0316-three-step-trial-paywall.md), in `HardPaywallGate` via `HardPaywallSteps`.

The owner turns the pieces on together: `SUBSCRIPTION_TRIAL_ENABLED`, the database switch in ADR-0313, `HARD_PAYWALL_ENABLED` (add it to production `vars` and raise the binding cap in `tests/workerBindingBudget.test.mjs`), and the 7-day introductory offer on the store products for mobile.

## Amendment 1: "Let them spend" (owner, 2026-12-02)

The Decision above gates every signed-in account without a live plan, including one holding free credits. That is replaced. The gate now shows only when the account has no live plan **and** its balance is zero; an account with a balance above zero keeps using the app and its credits.

- The balance is the account's own `/balance` read (`balance`, never computed in the app). It is read when the gate mounts, on a page change, on Try again, and on tab focus or a finished checkout only while the paywall is already showing (it may have been topped up elsewhere). A spend moves the balance but never re-judges it, so the paywall cannot open over a result. A person who spends to zero meets it at the next page.
- A failed balance read is the existing "couldn't check" state with Try again: it never locks and never opens. A balance still loading is "checking". A balance that is not a finite number above zero never opens the gate.
- The balance is held per account (the gate is keyed by account id); sign-out and account switch start from "checking". A second device that spends the balance is noticed at the next page change here. Nothing is cached across accounts.
- A live plan still opens the gate whatever the balance says. Flag off (`HARD_PAYWALL_ENABLED` / `EXPO_PUBLIC_HARD_PAYWALL_ENABLED`): unchanged, no balance read.
- The phone gate follows the same rule (`apps/mobile/src/components/HardPaywallGate.tsx`; its paid-action guard locks only while the state is not open). Pure decision: `hardPaywallState` in `app/veyrnox/_lib/hardPaywall.mjs` and `apps/mobile/src/lib/hardPaywall.ts`.
- No ledger, billing, pricing, migration or Worker change. The gate is still UI-level only.

## BUILD-90 W. Offer on Create

Keep the studio mounted and let people browse and edit. Only a deliberate paid
press can open the offer, before the send. Never resume that press on dismissal,
checkout or a balance refresh. With the switch off, show the credit sheet for
a shortfall. With it on, an account with no plan and no credits sees plans.
Music Pro requires a plan or pass even with credits. It never offers a pack
as a substitute. Eligibility, checkout consent, retry keys and debits stay
with the existing services.

Signed-in cards use the monthly grant for illustration. Hide examples of
purchasing power on failed, incomplete, stale or locally expired catalogue
reads. A successful catalogue response can currently mask upstream staleness.
The server freshness signal is separate work. No change to the switch default.

## Amendment 2: the pop-up also offers packs (owner, 2026-12-28)

Signed-out visitors met "Subscribe to start creating" with plans only, while the home page says no subscription is needed. Under the heading, the pop-up now carries the home page's line about credit packs, with the cheapest live price and a link to `/pricing#credit-packs`, where the packs show without signing in (it first led to `/app/credits#credit-packs`, which covers them with the sign-in box). It quotes no price when none can be read. It is left out where a feature needs a plan, because a pack does not unlock that. The plans, prices and gate decisions are unchanged.

## Amendment 3: the pop-up stays off the Publish plan page (2026-12-31)

A signed-out visitor's first look at `/app/publish/plan` was covered by the pop-up, which sells AI Generation plans, not Publish. That page sells its own plan, so it now joins Credits, legal pages and admin tools on the list where the first-visit pop-up does not open. Other Publish pages are unchanged.
