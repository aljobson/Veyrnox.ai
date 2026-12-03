# ADR-0390: A time-boxed Music test pass

Status: Accepted 2026-12-01 (the owner asked in chat for the capability to test Custom song on a test account without a purchase).

## Context

Custom song needs an active generation subscription. On 2026-12-01 production had none, so after 0651 nobody could make the proof song ADR-0376 amendment 2 requires. A hand-written `credit_subscriptions` row would be a false billing record: it would count as revenue and as a subscriber, and other subscription code would act on it. ADR-0315 solved the same problem for Publish with a guarded complimentary grant.

## Decision

1. **A pass, not a subscription.** `paid_music_passes` (0652) holds one account, a reason and an end date. `private.music_paid_plan_active`, which every Music paid-plan gate already calls, also accepts a live pass. No subscription, credit or ledger row is written, and every job costs its normal credits.
2. **Scope.** It opens everything behind the Music paid-plan check (Custom song, stems, cover, extend and the other paid edits) for that account only. It opens nothing outside Music.
3. **Limits.** 1 to 14 days per grant, one live pass per account. A further grant after it ends is a new decision with its own key and reason. Refused for a Frozen, held or deleted account, and it stops working if the account is Frozen or held later. It lapses without a job. `revoke_music_plan_pass` ends the pass granted under a given key at once, and a replay never touches a later pass; a replayed key never revives it.
4. **Who can grant.** Two service-role RPCs that no route, Worker or cron calls. The reason (20 to 500 characters) must name the human who decided.
5. **Display.** The entitlements route reads `music_plan_pass_active`. If that read fails the screen hides the pass; quote and submit in the database still decide.
6. **Deletion.** The rows go with the account (trigger on `users.deleted_at`). The table is not named `music_*` on purpose: the account deletion check treats every such table as content and would refuse the account. It is not in the privacy export: it holds a date and the operator's reason, nothing the person made.

## Consequences

- A pass holder costs us supplier spend only as far as their own credits reach.
- The account id and the grant itself are not recorded in this public repository.
- This proves the Custom song path, not subscription checkout, which production has never exercised.
