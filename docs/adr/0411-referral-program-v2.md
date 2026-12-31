# ADR-0411 — Referral programme v2: a share of every payment for 12 months, in Credits

- **Status**: Built 2026-12-26 (owner: "Build it"), shipped **off**. The page opens in production with the change that sets its key; the database switch goes first.
- **Amended**: 2026-12-29, the share climbs (amendment 1). Switched on in production the same day; it replaces the flat 15% below.
- **Changes**: [ADR-0071](0071-referrals.md) decisions 1 and 2 and "What this deliberately does not do" (one reward per friend, no subscriptions).
- **Related**: ADR-0064 (subscriptions), ADR-0115 (mobile screen), ADR-0386 (Credit unit).

## Context

The live programme pays 10% of a friend's first Credit Pack, once. A friend who subscribes and never buys a Pack earns their referrer nothing,
although plans are what we mainly sell. The owner asked for a programme like Syntx's (15% of every payment, three levels, cash).

## Decision

1. **15% of the Credits a friend gets**, rounded down, on every Credit Pack, subscription payment and renewal in the 12 months after they join.
   Paid as Pack Credits through `ledger_grant` (`grant:referral#refearn-<earning id>`).
2. **What is a payment**: a credited Pack, or a `grant:subscription:*` ledger entry that belongs to a paid event (Stripe invoice, App Store, Google
   Play). A yearly plan earns month by month as its Credits arrive. Trials, comps, Publish plans and the Cinema Pass earn nothing.
3. **Kept from ADR-0071**: 14-day hold, cancel on refund or dispute before release, clawback after it (only Pack Credits still held, the rest recorded
   as a shortfall), 20 friends and 13,400 Credits per referrer per UTC month (now shared by both programmes), nothing extra for the friend.
4. **Not copied from Syntx**: cash, levels two and three, earnings claims and testimonials.
5. **A payment belongs to one programme.** `referral_program_periods` records when v2 was on. A Pack credited inside a period is v2's; any other first
   Pack is ADR-0071's. Switching off stops new earnings; what was earned is still paid.
6. **A part refund of a subscription invoice** carries no amount in our records. It cancels a waiting reward and leaves a paid one alone.
7. **App store refunds.** They were recorded as a `cancellation`, the same as turning renewal off. `apply_store_generation_event` now records them as
   `refund`. The event names no payment, so each refund is matched to the latest payment before it that no earlier refund took. A plan cancelled in its
   cooling-off period counts as refunded from that moment.
8. **Release check fixed for both programmes.** It required a `grant:signup` row, which accounts made since 0659 do not get, so their rewards waited
   for ever. It now requires a confirmed email.

## Cost

The most a Credit can cost us is $0.003245 (ADR-0386), so 15% costs at most $0.00049 per Credit sold.

| Sold as | We receive per Credit | Reward costs at most |
|---|---|---|
| Pack or monthly plan | about $0.0095 | 5.1% of the payment |
| Yearly plan | about $0.0076 | 6.4% of the payment |

This is before store and card fees and holds while the cost floor holds. A referrer is limited to 13,400 Credits a month: at most about $43 of supplier cost.

## Two switches

| Switch | What it does |
|---|---|
| `SELECT public.set_referral_program(true)` | Starts earning. The account panel and the app read the live terms from the database, so they change with it. |
| `APP_RUNTIME_FLAGS` key `referralProgram` | Opens `/referral-program`, its footer link and sitemap entry. |

On: migrations `0751` and `0752` (which ships with the page), then the database switch, then the page. Off: the page first, then the database. The Terms, Refund Policy and Privacy
Policy are worded to be true with the programme on or off, and should be reviewed by the owner before switching on.

## Checks

`reconcile_referrals()` covers both programmes and is already in the nightly job and the hourly snapshot. New problems it can report: an earning released
without its ledger entry, a grant without an earning, an earning that is not its share of the payment, and a Pack paid by both programmes.
`scripts/test-referral-program-v2.mjs` runs in ledger-tests.

## Known limits

- The page is English only, like the Remake Challenge page. The account panel, the app screen and the legal pages are in all 11 languages.
- A referrer with one friend can work out the size of a payment from their own total. The page says totals are shown and names are not.

## Amendment 1 (2026-12-29): the share climbs with paying friends

Owner: "Build the climb". Migration `0782`.

| Paying friends | Share |
|---|---|
| 1 | 5% |
| 3 | 10% |
| 10 | 15% |

1. **A paying friend** is a friend with a payment that earned and still stands. Refunded or disputed, even in part, does not count. Several payments by
   one friend are one paying friend. A payment too small to earn a whole Credit at the first step earns nothing and does not count.
2. **The share is the referrer's**, for every friend. A payment's share depends on how many friends had paid by then, that one included. Payments made
   earlier are not raised when a later friend pays.
3. **When it is set.** An estimate is stored when the payment qualifies. The share is worked out again when the reward is paid, so a refund during the
   14 days lowers it. After that it does not change: a clawback takes back what was paid. A late sweep gives the same share, because it counts by
   when each hold ended, not by when the sweep ran.
4. **Terms already running are not changed.** `referral_program_periods.steps` is empty for the flat period. New periods start with the steps, so going
   live is one transaction: `set_referral_program(false)`, then `set_referral_program(true)`. Payments made before it keep 15%.
5. **Cost** is at most what it was: the top step is the old flat share. The monthly limits and the 12 months are unchanged.
6. **Not done**: levels two and three (paying on friends of friends). See decision 4.

`referral_summary` returns the caller's share now, the steps and their count of paying friends. The page states the steps from `lib/referralProgram.js`,
and a test holds them to the migration. The Terms need no change: they point to the share shown next to the link. `reconcile_referrals()` also reports
an earning whose share is not one its period offers.

The page and the app build can go out before the switch: until then the account panel shows the flat 15% that is being paid.

## Amendment 2 (2026-12-31) · Creator partnerships in Admin

Migration `0788_admin_affiliates` adds a separate USD report and a record of payments sent outside Veyrnox.ai. The admin panel never sends money.
Creators use their existing referral link. Their ordinary referral Credit rewards continue under the rules above, so account for both costs.

- An owner enrolls an existing account and sets its percentage. Each change adds a dated rate. Zero pauses new commissions.
  A referred customer can have joined before enrollment. Each purchase must follow both attribution and enrollment and uses the rate then in force.
- Eligible website sales include credited packs and paid credit subscription invoices, including renewals. Each invoice counts once at the stored
  subscription price. Store orders appear separately because their settlement amounts are unavailable. They earn no USD commission.
- Each sale earns its share of net cents, rounded to the nearest cent. Disputes and full refunds remove the commission. Partial pack refunds reduce
  it proportionately. A partially refunded invoice has no recorded refund amount, so its whole commission is withheld for review.
- The balance is commission cleared after 14 days less recorded payments. A late reversal can leave one creator with a negative balance.
  Future commissions offset it. Frozen and deleted accounts remain read-only and their balances stay separate from the amount ready to pay.
- Only owners with recent MFA can make changes. Every change needs a reason. Each completed external payment needs a unique transfer reference
  and cannot exceed the cleared balance. The admin transaction lock serializes writes. Finance and viewer roles can inspect the report.

The original Credit reports remain available while the migration awaits approval. `packages/db/tests/admin-affiliates.sql` exercises the accounting
and access rules in the ledger workflow.

## Amendment 3 (2026-12-31) · Creators can review their own earnings

Enrolled creators open **Account → Affiliate dashboard** at `/app/account/affiliate`. The website uses the existing referral link and reports
USD separately from Credit rewards. Monthly totals use UTC purchase dates and include pending commission, adjusted for reversals. A payment
date is when an owner recorded the transfer. The dashboard cannot move money or change the rate.

Migration `0790_creator_affiliate_dashboard` reuses the admin accounting views. The service-only function takes the verified account identity
from the gateway and resolves its creator internally. The account screen requests only a membership flag. The full report omits buyer and
admin identities, transfer references, internal IDs and notes. A zero rate preserves history. Frozen, deleted and unenrolled accounts receive
no financial data. The referral switch and account read limit apply to both reads.
