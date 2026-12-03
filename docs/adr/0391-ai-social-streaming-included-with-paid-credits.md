# ADR-0391 — AI Social Streaming is included for users who have paid for credits

Status: Proposed, 3 December 2026. Supersedes the monetisation parts of
[ADR-0057](0057-cinema-viewer-paywall.md) (Episode Unlock, Cinema Pass). Owner
direction, 3 December 2026: Social Cinema is renamed **AI Social Streaming**, and
"this is free to who subscribe ... as long as they paid for their credits".

## Context

ADR-0057 priced viewing three ways: Free Episodes, a 6-credit Episode Unlock and a
$9.99 monthly Cinema Pass. Production runs Free Episodes and the free-viewing
ceiling only; `unlocks` and `subscriptions` are `false` there. The owner now wants
streaming included for paying customers instead of sold per episode. Charging
twice (credits to generate, credits to watch) is what this removes.

## Decision

1. **A Paying Viewer streams free.** A user is a Paying Viewer once they have at
   least one paid credit purchase that settled and was not fully reversed: a
   `top_ups` row with `status = 'credited'`, or a paid Credit Subscription invoice
   grant (`credit_subscription_events`). Free sign-up credits, referral grants and
   other non-paid grants do not count.
2. **"Has paid", not "holds paid credits".** The test reads purchase history, not
   the balance, so a customer who spent their pack keeps access and access does
   not flicker as the balance moves. It is a read; it writes no ledger row.
3. **Reversal ends it.** A full refund or a dispute that reverses the only paid
   purchase ends Paying Viewer status. Frozen accounts do not stream (as today).
4. **No Unlocks, no Pass.** `unlocks` and `subscriptions` stay `false`. Their
   tables and RPCs stay in place and unused until a later ADR removes them. No
   credit is debited to watch.
5. **Everyone else keeps today's behaviour.** Free Episodes, SHORT and TRAILER
   stay free for signed-in users within the monthly free-viewing ceiling.
6. **One entitlement answer.** `cinema_metered_entitlement` returns access
   `included` for a Paying Viewer, decided on the server from the rule above,
   never from the client. Playback tokens are still minted only for an entitled
   viewer, bound to the video, TTL at most 15 minutes.
7. **A fair-use ceiling stays.** Included viewing is metered like Pass Plays are
   (append-only seconds, at most 60 per 55 s of wall clock). Its monthly value is
   set only after Stream's delivery rate is read from the account invoice
   (launch gate 3); until then it is a placeholder in `cinema_prices`.
8. **Renamed in copy only.** User-facing text says **AI Social Streaming**.
   Internal names (`CINEMA_*` switches, `/social-cinema`, `cinema_*` tables, ADR
   file names) are unchanged. Dated legal text changes only with owner approval
   and a new wording version.

## Consequences

- One migration (next free number on main, applied by `apply-migrations`): the
  Paying Viewer read and the `included` branch of the entitlement RPC, with an
  idempotent `CREATE OR REPLACE`, `SET search_path = ''`, explicit REVOKE/GRANT on
  the full signature. The previous release keeps working against it.
- Revenue from streaming is now indirect: it lifts credit sales. Stream delivery
  is a cost with no per-view price, which is why decision 7 exists.
- The owner-side launch gates narrow to: published series, the invoice rate check
  and Legal sign-off on the new copy. Stripe acceptance of recurring viewer plans
  no longer applies, since no viewer plan is sold.
- Open: whether a subscription that lapsed after its first paid invoice still
  counts (this ADR says yes, per decision 2).
