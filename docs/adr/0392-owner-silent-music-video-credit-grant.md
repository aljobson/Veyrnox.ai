# ADR-0392: One manual 304-credit grant for two silent music videos

Status: Accepted (owner approved in chat, 2026-12-05)
Date: 2026-12-05
Decision-maker: Al Jobson (owner), who chose this grant in chat on 2026-12-05.

## Context

CLAUDE.md allows credits to be granted only through `signup_grant` and
`ledger_grant`, and a manual grant needs a written ADR and a `reason` that
names the human who made the decision.

While testing the live music video flow on the owner's own production account,
two paid videos finished with no error but with a silent audio track (mean
-91 dB). The automatic refund path only runs when a shot, the join or the
lip sync pass fails, and neither did, so nothing was refunded:

- `d08a3174-4b70-45f2-a1dd-4930ba3d30d2` (2026-12-04): 152 credits.
- `16cb399e-c3e2-45be-a984-26bea8843c10` (2026-12-05): 152 credits. This one
  ran on a Worker that did not yet carry the fix (the deploy for the merge had
  skipped its Build and Deploy steps because a later commit became main's tip).

The cause was the finishing pass sending the lip sync model the joined video as
its own audio (ADR-0381 amendment, 2026-12-04). The fix shipped in PR 2952; a
third video made afterwards measured -18.7 dB and is not part of this grant.

## Decision

Grant **304 Pack credits** (not Free Credits, not Subscription Credits) to the
owner's own account, once, through `public.ledger_grant` with an idempotency
key, so a replay is a no-op:

```sql
SELECT public.ledger_grant(
  '<owner user_id>'::uuid,
  304,
  'grant:owner-test:silent-music-videos-20261205:decided-by-al-jobson',
  'owner-silent-music-videos-20261205'
);
```

- The third argument is the **reason** and names the decision-maker
  (`decided-by-al-jobson`); the fourth is the idempotency key. The ledger stores
  them joined with `#`:
  `grant:owner-test:silent-music-videos-20261205:decided-by-al-jobson#owner-silent-music-videos-20261205`.
- The RPC is the only writer: no direct row insert into the ledger and no
  direct update of balances.
- The grant is the owner's own account, never a customer's.
- Pack credits do not expire.

## Consequences

- One ledger row: delta +304, reason as above. The balance invariant and
  `reconcile_balances()` are unaffected, because the grant goes through the RPC.
- The cost to us is the 304 credits of list-price value (about $10 at the
  $0.033-per-credit figure the margin checks use). Real supplier spend on the
  two videos already happened and is not recovered.
- This does not change how customers are refunded. A customer who received a
  silent video would have no automatic refund either; that is a support
  decision, not this grant.
- Any further grant needs its own ADR. This one is not a precedent.

## Verification

- `reconcile_balances()`, `reconcile_free_credits()` and
  `reconcile_subscription_credits()` return zero rows afterwards.
- The ledger shows exactly one new row of +304 on the owner's account whose
  reason is the stored string above, and the balance rises by 304.
- Run on production 2026-12-05 (entry `30588334-b322-4634-b3d2-271f828aa51e`):
  balance 4,815 to 5,119, and all three reconcile functions returned zero rows.
