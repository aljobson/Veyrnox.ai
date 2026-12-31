---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: lib/mfaEnforcement.js
description: Second-factor requirement on /api/v1
---

# MFA enforcement

The rule that an account with a second factor turned on must have used it. Code: `lib/mfaEnforcement.js`, applied by the [API gate](api-gate.md).

## Why this shape

Supabase gives a first-level token after a password and a second-level token only after the second factor. Without this rule a stolen password would be enough even for an account that enabled two-factor sign-in. The check is in the gate, so it covers every `/api/v1` route at once.

## Shape

- On only when `REQUIRE_AAL2_WHEN_ENROLLED` is exactly `true`: `lib/mfaEnforcement.js:31`
- Asks the database whether the account has a verified factor: `lib/mfaEnforcement.js:47`, packages/db/schema/supabase/0404_mfa_enrolment_lookup.sql:11
- The answer is cached for 60 seconds: `lib/mfaEnforcement.js:23`
- Two calls stay allowed at the first level: removing a push token and redeeming a recovery code: `lib/mfaEnforcement.js:26`
- The gate answers 403 `mfa_required`: `middleware.js:267`, `middleware.js:280`
- A connected app gets 403 `oauth_mfa_forbidden` instead, because its token never shows a second factor: `middleware.js:277` (ADR-0100, amendment 8)
- The production config sets the switch to `true`, with a note dated 2026-11-01: `wrangler.jsonc:247`
- Owner decision, 2026-12-20: keep it on. The module header, the staging note in `wrangler.jsonc` and `CLAUDE.md` said it was off; those lines are corrected in this change.

## Connected to

- **owns:** nothing
- **owned-by:** the [API gate](api-gate.md)
- **joins:** [Identity headers](identity-headers.md), which carry the level to handlers
- **looks-like-but-is-not:** the admin requirement `ADMIN_REQUIRE_AAL2` (`wrangler.jsonc:237`), a separate switch for admin routes

## If you change this

- **Hits:** every `/api/v1` call from an account with a factor; the two exceptions above, which must stay reachable or a locked-out person cannot recover; the 60-second window after someone turns the factor on or off
- **Does not hit:** accounts with no factor; the factor challenge itself, which goes straight to Supabase Auth

## Surfaces

| Surface | Role |
|---|---|
| `middleware.js` | applies it |
| `wrangler.jsonc` | the switch |

Not checked: the value on the live Worker (read from the repository config and the owner's 2026-12-20 decision, not from the deployment), and the recovery route.

## See

- Source: `lib/mfaEnforcement.js`
