---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: lib/internalRequestHeaders.js
description: Server-set x-veyrnox-auth-* headers
---

# Identity headers

The request headers that tell a route handler who is calling. Code: the `x-veyrnox-auth-*` headers, set in `middleware.js` and stripped from incoming requests in `lib/internalRequestHeaders.js`.

## Why this shape

A handler must be able to trust these, so a caller must never be able to send one. Two steps make that hold. The Worker removes them from every incoming request before the framework sees it. Then the gate sets each one to empty and overwrites it with the verified value. Deleting a header inside the middleware is not enough, because the framework does not apply that deletion.

## Shape

- Seven headers: id, email, role, client-id, aal, mfa-at, session-id: `middleware.js:59`. `CLAUDE.md` lists five; `client-id` and `session-id` are the two it does not name.
- Each is set to empty on every request: `middleware.js:116`
- Then set from the verified token: `middleware.js:277`
- Removed from every outside request, by prefix: `lib/internalRequestHeaders.js:22`, `lib/internalRequestHeaders.js:36`
- The removal is called from the Worker entry: `worker.js:110`
- The same module removes framework revalidation and routing headers: `lib/internalRequestHeaders.js:14`, `lib/internalRequestHeaders.js:25`

## Connected to

- **owns:** nothing
- **owned-by:** the [API gate](api-gate.md), the only writer
- **joins:** [User](user.md): the id header carries the Auth id, which functions match to `users.auth_id`
- **looks-like-but-is-not:** the bearer token. Handlers read these headers and never the token

## If you change this

- **Hits:** every handler that reads a caller id; `tests/identityHeaders.test.mjs`, which pins the list; the prefix rule, which a new header must follow to be stripped
- **Does not hit:** routes outside `/api/v1`: the gate does not run there, so they must never read one of these

## Surfaces

| Surface | Role |
|---|---|
| `middleware.js` | writes |
| `worker.js` | strips from incoming requests |
| `/api/v1` route handlers | read |

Not checked: that every handler answers 401 on an empty id (the test named above is the check; not run here).

## See

- Source: `lib/internalRequestHeaders.js`
