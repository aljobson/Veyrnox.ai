---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/db/schema/0001_initial.sql
description: One generation request and its state
---

# Job

One request to make something, from priced to stored, failed or refunded. Product word: a creation. Code: a `jobs` row.

## Why this shape

The row is created inside the same database call that debits the credits, so there is never a charge without a job or a job without a charge. The pair (`user_id`, `idempotency_key`) is unique, so a retried request finds the first row and is not charged again.

## Shape

- `user_id`, `idempotency_key`, `model_id`, `credits`, `state`, `provider`, `provider_job_id`, `inputs`: `packages/db/schema/0001_initial.sql:88`
- Eight states, from `PRICED` to `STORED`: `packages/db/schema/0001_initial.sql:74`. No migration adds a state.
- One row per user and key: `packages/db/schema/0001_initial.sql:101`
- Inserted in the same function as its debit row: packages/db/schema/supabase/0623_editor_manual_commit_credits.sql:495 and :511
- `free_allowance`; credits may be zero only for a free job: packages/db/schema/supabase/0206_free_allowance_jobs.sql:15
- `deleted_at`, set only by `delete_user_job`: packages/db/schema/supabase/0351_delete_user_job.sql:9, packages/db/schema/supabase/0688_unknown_submit_settle.sql:419
- State moves go through `job_submitted` (packages/db/schema/supabase/0688_unknown_submit_settle.sql:390), `job_succeeded` and `job_failed` (packages/db/schema/supabase/0007_job_state_transitions.sql:40, packages/db/schema/supabase/0007_job_state_transitions.sql:63), and `job_stored` (packages/db/schema/supabase/0077_asset_content_hash.sql:40)

## Connected to

- **owns:** its [Assets](asset.md); the rows are removed with the job (CASCADE)
- **owned-by:** [User](../identity/user.md), RESTRICT
- **joins:** [Ledger entry](../money/ledger-entry.md) by `job_id`; [Model catalog](model-catalog.md) by `model_id` (text, no foreign key); `job_attempts`, one row per try on a [Model route](model-route.md)
- **looks-like-but-is-not:** a provider's own task. `provider_job_id` is the provider's id; `id` is ours

## If you change this

- **Hits:** the debit function that inserts the row; the four state functions; `get_user_job`, `list_user_jobs` and `delete_user_job`, each redefined many times; the stuck-job sweep; every webhook handler and sweep that looks a job up by provider id (`lib/providerCompletion.js`)
- **Does not hit:** prices, which are read from the [Model catalog](model-catalog.md) before the job exists; [Credit balance](../money/credit-balance.md) directly

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/generations/route.js` | creates |
| `app/api/v1/jobs/route.js:93` | lists, through `list_user_jobs` |
| `app/api/v1/jobs/[id]/route.js:61` | reads, through `get_user_job` |
| `app/api/v1/jobs/[id]/route.js:116` | deletes, through `delete_user_job` |
| `lib/chatTurn.js`, `lib/clipEdit.js`, `lib/autoShort.js` | create and move their own job kinds |

Not checked: the feature-specific columns (editor render, AI edit), the rules in `jobs_credits_check`, and which readers filter `deleted_at IS NULL`.

## See

- Source: `packages/db/schema/0001_initial.sql`
