---
type: object
cluster: identity
universe: live
status: verified
verified: 2026-12-20 @ 63504e308f
entity: app/api/auth/session/route.js
description: Refresh cookie and in-tab access token
---

# Browser session

How a browser stays signed in: a refresh credential in a cookie the page cannot read, exchanged for a short-lived access token. Code: `lib/browserSession.js`, served at `POST /api/auth/session`.

## Why this shape

Script on the page cannot read the refresh credential, so a script injection cannot steal it. The route sits outside `/api/v1` because it has to work when there is no valid access token yet. It protects itself with origin and header checks.

## Shape

- The route is a thin wrapper: `app/api/auth/session/route.js:3`
- Cookie `__Host-veyrnox_refresh`, HttpOnly, Secure, SameSite=Strict: `lib/browserSession.js:5`, `lib/browserSession.js:7`
- Refuses a request whose origin is not our own or that lacks `x-session-request: 1`, with 403: `lib/browserSession.js:46`
- Exchanges the cookie with Supabase Auth's refresh endpoint: `lib/browserSession.js:63`
- Uses the public key and one secret key meant only for this route: `app/api/auth/session/route.js:6`, `app/api/auth/session/route.js:8`

## Connected to

- **owns:** the refresh cookie
- **owned-by:** nothing
- **joins:** the [API gate](api-gate.md), which later verifies the access token this route hands back
- **looks-like-but-is-not:** an `/api/v1` route. The gate does not run here and no identity header is set

## If you change this

- **Hits:** every signed-in browser tab, which calls this to refresh; sign-out, which clears the cookie; the client code that holds the access token in memory
- **Does not hit:** the mobile app and API clients, which send a bearer token and have no cookie

## Surfaces

| Surface | Role |
|---|---|
| `app/api/auth/session/route.js` | the only entry |
| browser client code | calls it |

Not checked: the client side (where the access token is held and when refresh fires), sign-out, and the Fetch Metadata checks.

## See

- Source: `lib/browserSession.js`
