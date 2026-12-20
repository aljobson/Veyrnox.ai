---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: lib/accessJwt.js
description: Cloudflare Access check for admin routes
---

# Admin access

A second proof, on top of sign-in, that a request to an admin route came through Cloudflare Access. Code: `lib/accessJwt.js`.

## Why this shape

Access is a rule at the network edge for one hostname. A request that reaches the Worker another way would skip it. So the route verifies the signed assertion Access attaches, in code, and that check holds whichever way the request arrives.

## Shape

- Reads the `cf-access-jwt-assertion` header: `lib/accessJwt.js:245`
- Verifies the assertion: `lib/accessJwt.js:115`
- `requireDashboardAccess` answers 503 `access_not_configured` or 403 `access_required`: `lib/accessJwt.js:235`, `lib/accessJwt.js:242`, `lib/accessJwt.js:249`
- `verifyAccessLogin`, for a person's login only: `lib/accessJwt.js:214`
- `requireAccess`, the older entry: `lib/accessJwt.js:170`
- Called directly by three dashboard routes: `app/api/v1/admin/metrics/route.js:49`, `app/api/v1/admin/users/lookup/route.js:30`, `app/api/v1/admin/violations/route.js:54`

## Connected to

- **owns:** nothing
- **owned-by:** nothing
- **joins:** the [API gate](api-gate.md), which runs first; [MFA enforcement](mfa-enforcement.md)
- **looks-like-but-is-not:** an administrator role. This proves the request came through Access; who is an administrator is decided elsewhere

## If you change this

- **Hits:** the three dashboard routes; the Cinema administrator handlers and the gate helper that import it (`lib/adminGate.js`, `lib/cinema/operatorApi.js`); the cron endpoints under `app/api/admin/`; `tests/adminDashboardAccess.test.mjs`
- **Does not hit:** ordinary `/api/v1` routes

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/admin/` | checked on each request |
| `app/api/admin/` | checked, for machine callers |

Not checked: that all 32 route files under `app/api/v1/admin/` reach one of these checks (three call it directly; the rest would go through a helper), and how an administrator is decided.

## See

- Source: `lib/accessJwt.js`
