# ADR-0394: Paywall conversion test plan

Status: Proposed
Date: 2026-12-06

A test plan, not a build. Nothing here is turned on and no switch changes. Builds on [ADR-0314](0314-web-hard-paywall.md) (web gate), [ADR-0108](0108-mobile-store-billing.md) amendment 2 (mobile gate) and [ADR-0316](0316-three-step-trial-paywall.md) (three-step trial paywall).

## Context

A short iOS paywall guide (seven rules from many tests) was compared with what is already built. Most of it exists behind switches that are off: a hard paywall (ADR-0314, ADR-0108), a three-step trial flow with context (ADR-0316). Four ideas are not covered:

1. The strongest result in the guide came from showing the paywall before signup. Ours shows it after sign-in, because the 10 starter credits are granted on the first subscription (ADR-0313) and need an account.
2. Button wording: "Continue" instead of "Subscribe" on iOS.
3. A paywall that sells the outcome (before and after), not a plan list.
4. A reminder for store trials on mobile (ADR-0316 "Not done").

The guide's numbers come from other apps. None is evidence for Veyrnox until measured here.

## Decision

Test, one change at a time, on the mobile paywall first. The web paywall follows only if a mobile result carries over.

| # | Test | How | Success measure |
|---|------|-----|-----------------|
| T1 | "Continue" instead of "Subscribe" on the plan button | RevenueCat experiment; wording only; the price and renewal terms stay on the screen | Paywall-to-trial and paywall-to-paid rate |
| T2 | Outcome-led screen before the plans (before and after of a real generation, one line each) | RevenueCat experiment on the existing paywall; uses catalogue media only | Same |
| T3 | Paywall before signup (see below) | Own ADR before any build; not a RevenueCat experiment | Paywall views per install, then paid rate |
| T4 | Local reminder two days before a store trial ends | Scheduled local notification; asks permission only after the person starts a trial | Trial-to-paid rate; cancellations before the reminder |

Order: T1, T2, T4, then T3. T1 and T2 need no new code beyond copy and media. T3 changes how credits and accounts work and gets its own ADR.

### Rules that bind every test

- Every claim on the paywall stays true. No screen promises a trial, a reminder or a credit amount the server and the store will not give (ADR-0316).
- Price, renewal period and how to cancel stay visible next to the button. Wording tests change the verb, not the disclosure. Store review rules and consent versions still apply.
- One variable per experiment, a fixed split, and a minimum sample set before it starts. A test is read once at its end; no peeking and stopping early.
- Existing accounts are not moved between variants. New installs only.
- Success is paid conversion and refunds together. A lift that raises refunds or chargebacks does not count.
- No model shown failing, no wallet or crypto wording (owner rules for marketing visuals and the hard wall).

### T3 constraint (paywall before signup)

Credits, the ledger and the starter grant (`signup_grant`, ADR-0313) all hang on `public.users`. A person with no account cannot hold a store subscription we can attach to a user. T3 therefore needs a decision before any build: either an anonymous store purchase that is claimed at signup, or a pre-signup screen that shows the same plans and then routes through signup before the store sheet. The second keeps every ledger rule intact and is the one to propose first. It must not weaken the sign-up gate (email confirmation and Turnstile stay on).

## Owner steps (nothing here is applied)

1. Decide the minimum sample per test and the stop date.
2. Approve the "Continue" wording and the outcome media for T1 and T2.
3. Create the RevenueCat experiments (T1, T2). Offerings and prices stay unchanged.
4. Approve notification wording and timing for T4.
5. Say whether T3 goes ahead; if yes, a separate ADR is written first.

## Not done

- No experiment is created, no copy changed, no code written.
- The current paywall conversion rate is not recorded here. Read it from RevenueCat before T1 so the result has a baseline.
- Web equivalents of T1 and T2 are not planned until a mobile result exists.
