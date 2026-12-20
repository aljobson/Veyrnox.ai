---
type: object
cluster: money
universe: live
status: verified
verified: 2026-12-20 @ c283e0a0bc
entity: packages/db/schema/supabase/0059_chargeback_freeze.sql
description: Append-only log of decisions taken on an account
---

# Account action

One recorded decision about an account, with who took it and why. It began as the freeze log and now covers moderation and admin credit changes too. Code: an `account_actions` row.

## Why this shape

Freezing and unfreezing change one marker, `users.frozen_at`, which keeps no history. This table is the history, and it refuses edits so the record of who did what cannot be rewritten.

## Shape

- `user_id`, `action`, `actor`, `reason`, optional `top_up_id`: packages/db/schema/supabase/0059_chargeback_freeze.sql:40
- Update and delete refused by trigger `account_actions_no_update`: packages/db/schema/supabase/0059_chargeback_freeze.sql:67
- The marker it explains, `users.frozen_at`: packages/db/schema/supabase/0059_chargeback_freeze.sql:38
- Fourteen allowed actions, among them `freeze`, `unfreeze`, `takedown`, `credit_grant`, `credit_clawback`: packages/db/schema/supabase/0288_admin_credit_clawback.sql:5
- Later columns: `job_id` (packages/db/schema/supabase/0146_content_violations_and_rights_attestation.sql:24), `ledger_entry_id` and `credits_delta` (packages/db/schema/supabase/0271_admin_user_ledger_and_credit_grant.sql:18), `hold_until` (packages/db/schema/supabase/0272_content_appeals_and_strike_ladder.sql:30), `balance_after` (packages/db/schema/supabase/0288_admin_credit_clawback.sql:3)

## Connected to

- **owns:** nothing
- **owned-by:** [User](../identity/user.md), RESTRICT
- **joins:** [Top-up](top-up.md) by `top_up_id`; [Ledger entry](ledger-entry.md) by `ledger_entry_id`; [Job](../generation/job.md) by `job_id`
- **looks-like-but-is-not:** the [Ledger entry](ledger-entry.md). A `credit_grant` action records the decision; the credits move in the ledger row it points at

## If you change this

- **Hits:** the action list constraint, which every new action type must be added to; `apply_dispute_event` and `unfreeze_account` (packages/db/schema/supabase/0059_chargeback_freeze.sql:470); `admin_credit_clawback_guarded` (packages/db/schema/supabase/0288_admin_credit_clawback.sql:8); the debit path, which refuses a Frozen account (packages/db/schema/supabase/0623_editor_manual_commit_credits.sql:470)
- **Does not hit:** [Credit balance](credit-balance.md) directly; no action row changes a balance by itself

## Surfaces

| Surface | Role |
|---|---|
| `app/api/webhook/stripe/route.js:270` | writes, through `apply_dispute_event` |
| database functions only | write |

Not checked: the admin and moderation routes that write the other action types, and which routes read this table.

## See

- Source: `packages/db/schema/supabase/0059_chargeback_freeze.sql`
