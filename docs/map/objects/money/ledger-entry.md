---
type: object
cluster: money
universe: live
status: verified
verified: 2026-12-20 @ c283e0a0bc
entity: packages/db/schema/0001_initial.sql
description: Append-only credit movement row
---

# Ledger entry

One signed movement of credits for one user. Product word: a line in credit history. Code: a `ledger_entries` row.

## Why this shape

The ledger is the record and the balance is a running total of it. Rows can never be changed, so a correction is a new row with the opposite sign. Each row also says how much of its movement came from the Free and Subscription buckets, so a refund can go back to the bucket it left.

## Shape

- `delta` signed integer, `reason` text, optional `job_id`: `packages/db/schema/0001_initial.sql:46`
- Update and delete are refused by trigger `ledger_entries_no_update`, which runs the function `ledger_entries_append_only`: `packages/db/schema/0001_initial.sql:65`. `CLAUDE.md` uses the function name for the trigger.
- `free_delta`: packages/db/schema/supabase/0037_free_credit_expiry.sql:35
- `subscription_delta`, `subscription_cycle`: packages/db/schema/supabase/0183_subscription_credit_bucket.sql:44
- The two bucket parts carry the row's sign and never exceed `delta`: packages/db/schema/supabase/0183_subscription_credit_bucket.sql:52
- A subscription grant or expiry row moves Subscription Credits only: packages/db/schema/supabase/0183_subscription_credit_bucket.sql:60
- Replay guards are partial unique indexes on `reason`: keyed grants packages/db/schema/supabase/0073_ledger_grant_idempotency.sql:19, one refund per job packages/db/schema/supabase/0171_ledger_unique_backstops.sql:60, one signup grant per user packages/db/schema/supabase/0171_ledger_unique_backstops.sql:64, one grant per subscription key packages/db/schema/supabase/0184_subscription_credit_cycle.sql:24
- Owner-only read policy: packages/db/schema/supabase/0014_rls_perf_fixes.sql:59

## Connected to

- **owns:** nothing
- **owned-by:** [User](../identity/user.md), by `user_id`; the delete rule is RESTRICT
- **joins:** [Job](../generation/job.md) by `job_id`; [Top-up](top-up.md) points at its grant row through `grant_entry_id`
- **looks-like-but-is-not:** [Account action](account-action.md), which logs decisions about an account and moves no credits itself

## If you change this

- **Hits:** [Credit balance](credit-balance.md), which every writer updates in the same statement pair (packages/db/schema/supabase/0623_editor_manual_commit_credits.sql:511); the three reconcile functions (packages/db/schema/supabase/0018_reconcile_and_sweep.sql:15, packages/db/schema/supabase/0037_free_credit_expiry.sql:367, packages/db/schema/supabase/0184_subscription_credit_cycle.sql:341); the reason-based unique indexes above, which break if a `reason` format changes; the credit history routes below
- **Does not hit:** [Credit pack](credit-pack.md) prices, or the model catalog price a debit is charged at

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/ledger/route.js:23` | reads |
| `app/api/v1/ledger/usage/route.js:24` | reads |
| `lib/veyAccount.js:47` | reads |
| database functions only | write; no app file inserts a row |

Not checked: the full list of functions that insert rows (33 migration files contain an insert).

## See

- Source: `packages/db/schema/0001_initial.sql`
