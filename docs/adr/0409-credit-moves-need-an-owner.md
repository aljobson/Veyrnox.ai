# ADR-0409 — Moving credits needs an owner, and a closed account takes no grant

Status: implemented; takes effect when migration 0747 is applied.
Date: 2026-12-26.

## Context

ADR-0086 guards the manual Pack grant and ADR-0083 the Pack clawback. Both database functions checked `users.is_admin` only. ADR-0318
later added administrator roles but left existing routes alone, so a viewer, support, finance or moderator administrator could move up
to 100,000 credits per call. The clawback refuses a deleted or frozen account (0447); the grant did not. A grant to a deleted account
adds a ledger row to a tombstone, which ADR-0111 rules out, and cannot be taken back. The security review of switching manual grants on
found both.

## Decision

1. **A new permission, `credits.write`, held by the owner role only.** Migration 0747 adds it to `admin_role_permissions`;
   `lib/adminPermissions.js` mirrors it and a test compares the two.
2. **Both functions require it**, first on entry and again after the locks. They also lock the administrator's role row, so a demotion
   that commits while a call waits is seen. Every earlier check stays, including `is_admin`. A replay needs the permission too.
3. **A grant answers `ACCOUNT_DELETED` or `ACCOUNT_FROZEN`** and writes nothing, as the clawback does. The state is read under the
   balance lock and after the replay check, so repeating a grant that already went through still returns its first result.
4. **The route answers 403 `permission_denied`**, and the admin page says that only an owner can grant or take back credits.

## Consequences

- Production had one administrator on 2026-12-26 and that account is an owner, so nobody loses access.
- To pay credits to a frozen account, unfreeze it first. Nothing else grants through this function: refunds, top-ups, subscriptions and
  sign-up credits use their own functions and are unchanged.
- To let another role move credits, change the matrix in a new migration and its mirror.
- This covers credits only. Other administrator functions that check `is_admin` alone are not changed here.
- Still open: there is no total cap, no second approver and no block on an owner granting to their own account.
- 0747 changes functions only and writes no data. The Worker before it keeps working; it shows a role refusal as `not_admin`.
