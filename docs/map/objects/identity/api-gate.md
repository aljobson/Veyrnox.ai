---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: middleware.js
description: Token check in front of /api/v1
---

# API gate

The check every `/api/v1` request passes before a route handler runs. Code: the `middleware` function in `middleware.js`, with the token logic in `lib/supabaseJwt.js`.

## Why this shape

Checking the token once, in front of every route, means no handler can forget to. The handler never sees the token; it sees headers the gate wrote after verifying.

## Shape

- Runs on `/api/v1` and on pages, not on other `/api` paths: `middleware.js:52`
- Paths outside `/api/v1` get page handling only: `middleware.js:152`
- Reads the bearer token: `middleware.js:231`, `lib/supabaseJwt.js:196`
- Verifies an ES256 signature against the project's public keys: `middleware.js:236`, `lib/supabaseJwt.js:127`; any other algorithm is refused: `lib/supabaseJwt.js:135`
- A key-set outage answers 503, not 401: `middleware.js:241`
- Checks issuer, audience `authenticated`, expiry with 5 seconds of skew, and a subject: `lib/supabaseJwt.js:175`, `lib/supabaseJwt.js:42`
- Applies [MFA enforcement](mfa-enforcement.md): `middleware.js:264`
- Writes the [Identity headers](identity-headers.md): `middleware.js:277`
- Refusals are recorded as security events: `middleware.js:381`

## Connected to

- **owns:** the [Identity headers](identity-headers.md) it writes
- **owned-by:** nothing
- **joins:** [MFA enforcement](mfa-enforcement.md); the page security policy, which the same function sets (`middleware.js:170`)
- **looks-like-but-is-not:** [Admin access](admin-access.md), a second and separate check that admin routes run themselves

## If you change this

- **Hits:** every `/api/v1` route; every handler that reads an identity header; the developer and MCP surface, which gets special handling (`middleware.js:213`); `tests/identityHeaders.test.mjs`
- **Does not hit:** routes outside `/api/v1` (webhooks, `/api/auth/session`, `/api/admin`), which the gate does not cover and which carry their own protection

## Surfaces

| Surface | Role |
|---|---|
| every `/api/v1` request | passes through |
| `lib/supabaseJwt.js` | verifies |

Not checked: rate limiting, the OAuth client rules, and the locale and redirect handling in the same file.

## See

- Source: `middleware.js`
