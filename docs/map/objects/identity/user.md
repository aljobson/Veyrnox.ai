---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: packages/db/schema/0001_initial.sql
description: The public account row
---

# User

Our own row for one signed-in identity. Supabase Auth holds the sign-in record; this row is what every other table points at. Code: a `users` row, linked to the sign-in record by `auth_id`.

## Why this shape

Other tables need a foreign key target, and there is no foreign key across to the Auth schema. So each identity gets a shadow row with its own id, matched to Auth by a unique text id. Routes receive the Auth id from the token and database functions translate it to this row.

## Shape

- `id`, `auth_id` (unique text), `email`, `plan`: `packages/db/schema/0001_initial.sql:17`
- Created by `provision_user`, together with a zero balance row: packages/db/schema/supabase/0071_signup_grant_on_email_confirmation.sql:34
- Called from two triggers on the Auth table, on create and on email confirmation: packages/db/schema/supabase/0071_signup_grant_on_email_confirmation.sql:100, packages/db/schema/supabase/0071_signup_grant_on_email_confirmation.sql:121
- `frozen_at`: packages/db/schema/supabase/0059_chargeback_freeze.sql:38
- `hold_until`: packages/db/schema/supabase/0272_content_appeals_and_strike_ladder.sql:27
- `deleted_at`: packages/db/schema/supabase/0347_account_deletion.sql:40
- `preferred_locale`: packages/db/schema/supabase/0354_account_language.sql:2
- `age_confirmed_at`: packages/db/schema/supabase/0425_age_confirmation.sql:2

## Connected to

- **owns:** its [Credit balance](../money/credit-balance.md), removed with it (CASCADE)
- **owned-by:** nothing in this schema; the sign-in record lives in Supabase Auth
- **joins:** [Ledger entry](../money/ledger-entry.md), [Job](../generation/job.md), [Top-up](../money/top-up.md), [Account action](../money/account-action.md), [Account deletion](account-deletion.md), each by `user_id` with RESTRICT
- **looks-like-but-is-not:** the Auth user. A token's subject is `auth_id`, not `id`

## If you change this

- **Hits:** every function that takes `p_auth_id` and looks the row up; the two provisioning triggers; the debit path, which reads `frozen_at` (packages/db/schema/supabase/0623_editor_manual_commit_credits.sql:470); [Account deletion](account-deletion.md), which sets `deleted_at`
- **Does not hit:** sign-in itself, which Supabase Auth handles; the [API gate](api-gate.md), which never reads this table

## Surfaces

| Surface | Role |
|---|---|
| database triggers | create |
| `app/api/v1/account/route.js` | reads, and starts erasure |
| database functions | read and update markers |

Not checked: the RLS policy on this table, later versions of the provisioning triggers (0127, 0347, 0422), and which readers filter `deleted_at IS NULL`.

## See

- Source: `packages/db/schema/0001_initial.sql`
