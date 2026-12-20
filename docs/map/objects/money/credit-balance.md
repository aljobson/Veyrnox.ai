---
type: object
cluster: money
universe: live
status: verified
verified: 2026-12-20 @ c283e0a0bc
entity: packages/db/schema/0001_initial.sql
description: Per-user balance and its buckets
---

# Credit balance

One row per user holding the current total and two tracked parts of it. Product words: Free Credits, Subscription Credits, Pack credits. Code: `credit_balances.free_balance`, `subscription_balance`, and the remainder of `balance`.

## Why this shape

Summing the ledger on every request would be slow, so the total is stored and moved in the same transaction as each ledger row. The three kinds of credit are columns on one row, not three tables, so one row lock covers a whole spend.

## Shape

- `balance` integer, never below zero, one row per user: `packages/db/schema/0001_initial.sql:36`
- `free_balance`: packages/db/schema/supabase/0037_free_credit_expiry.sql:38
- `subscription_balance`, `subscription_expires_at`, `subscription_cycle`: packages/db/schema/supabase/0183_subscription_credit_bucket.sql:41
- `free_balance + subscription_balance <= balance`: packages/db/schema/supabase/0183_subscription_credit_bucket.sql:65
- Subscription Credits always carry an end date: packages/db/schema/supabase/0183_subscription_credit_bucket.sql:70
- A debit takes Subscription first, then Free, then the rest: packages/db/schema/supabase/0623_editor_manual_commit_credits.sql:509
- Owner-only read policy: packages/db/schema/supabase/0014_rls_perf_fixes.sql:54

## Connected to

- **owns:** nothing
- **owned-by:** [User](../identity/user.md), by `user_id`; the row is removed with the user row (CASCADE)
- **joins:** [Ledger entry](ledger-entry.md): the total must equal the sum of that user's rows
- **looks-like-but-is-not:** the spendable figure an app shows. Expired Subscription Credits still sit in `balance` until the sweep removes them, so readers subtract them (packages/db/schema/supabase/0240_fal_reserved_only_admission.sql:282)

## If you change this

- **Hits:** every function that writes a [Ledger entry](ledger-entry.md); `read_user_credits`, the one reader the app uses (packages/db/schema/supabase/0184_subscription_credit_cycle.sql:387); the reconcile functions; the admission checks that read spendable balance (packages/db/schema/supabase/0240_fal_reserved_only_admission.sql:282)
- **Does not hit:** [Top-up](top-up.md) or [Credit subscription](credit-subscription.md) rows, which record purchases and hold no balance

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/balance/route.js:37` | reads, through `read_user_credits` |
| `app/api/v1/account/route.js:69` | reads, through `read_user_credits` |
| `lib/chatTurn.js:214`, `lib/freeJob.js:13` | read, through `read_user_credits` |
| database functions only | write |

## See

- Source: `packages/db/schema/0001_initial.sql`
