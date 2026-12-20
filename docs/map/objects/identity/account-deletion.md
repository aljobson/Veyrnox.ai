---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: packages/db/schema/supabase/0347_account_deletion.sql
description: Tombstone record of a deleted account
---

# Account deletion

The record that an account was erased, and the three steps that erase it. Code: an `account_deletions` row plus `users.deleted_at`.

## Why this shape

The user row cannot simply be removed: ledger rows and jobs point at it and must stay for the accounts to add up. So the row stays as a tombstone, the personal data is erased, and this table records that it happened. The work is split into steps keyed by a token, so a failure partway can be resumed.

## Shape

- `users.deleted_at`: packages/db/schema/supabase/0347_account_deletion.sql:40
- `account_deletions` with `user_id` and a unique hashed token: packages/db/schema/supabase/0347_account_deletion.sql:42, packages/db/schema/supabase/0347_account_deletion.sql:48
- One erasure per user: packages/db/schema/supabase/0347_account_deletion.sql:66
- The refusal rules: packages/db/schema/supabase/0347_account_deletion.sql:73
- Three functions, in order (only `erase_account` was redefined, in 0649): `prepare_account_deletion` (packages/db/schema/supabase/0347_account_deletion.sql:139), `erase_account` (latest definition packages/db/schema/supabase/0649_music_account_erasure.sql:94; its first at packages/db/schema/supabase/0347_account_deletion.sql:187), `complete_account_deletion` (packages/db/schema/supabase/0347_account_deletion.sql:324)
- Eleven refusal codes the app can show: `lib/accountDeletion.js:13`
- Off unless `ACCOUNT_DELETION_ENABLED` is exactly `true`: `lib/accountDeletion.js:7`. The flag is not in `wrangler.jsonc`.
- The sign-in record is hard-deleted from Supabase Auth between the last two steps: `lib/accountDeletion.js:24`, called at `app/api/v1/account/route.js:175`

## Connected to

- **owns:** nothing
- **owned-by:** [User](user.md), RESTRICT
- **joins:** [Credit balance](../money/credit-balance.md) and [Ledger entry](../money/ledger-entry.md), which are left as they are
- **looks-like-but-is-not:** deleting a creation, which removes one job's file and keeps the account

## If you change this

- **Hits:** the two routes below; `scripts/test-account-deletion.mjs`, which every new table that references users must be classified in; `signup_grant`, redefined in the same migration (packages/db/schema/supabase/0347_account_deletion.sql:362)
- **Does not hit:** the ledger; no credits move

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/account/deletion/route.js:33` | prepares |
| `app/api/v1/account/route.js:153` | erases |
| `app/api/v1/account/route.js:182` | completes |

Redefinitions checked: `prepare_account_deletion` and `complete_account_deletion`, none after 0347; `erase_account`, redefined in 0649. Not checked: the body of `erase_account` after 0649, what each refusal rule tests, and the live value of the switch.

## See

- Source: `packages/db/schema/supabase/0347_account_deletion.sql`
