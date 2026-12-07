# ADR-0395: Forward the browser's IP address on session refresh

Status: Accepted (owner, 2026-12-06)
Date: 2026-12-06

Step 3 (code) is built; it does nothing until the secret is set. Amends [ADR-0102](0102-browser-refresh-cookie.md) (refresh-cookie session endpoint).

## Context

`/api/auth/session` (`lib/browserSession.js`) refreshes the browser's session by calling Supabase Auth `POST /auth/v1/token?grant_type=refresh_token` from the Worker, with the publishable key. Access tokens live in tab memory (ADR-0102), so every full page load makes one refresh, and signing in makes one more (`establish`).

Supabase Auth limits token refreshes **per IP address** (a token bucket: bursts of 30, then the configured hourly rate). Because the Worker makes the call, Auth sees a Cloudflare egress address, not the browser's. Every browser served from the same Cloudflare location shares one bucket.

Evidence, staging, 2026-12-06 10:57–11:01 UTC (page QA run 47641096603):

- `auth_logs`: 215 × `429 over_request_rate_limit` on `POST /token`, `grant_type=refresh_token`, all from `remote_addr 2a06:98c0:3600::103` (Cloudflare).
- `auth.sessions` for the QA user: each sweep session rotated its refresh token 15–28 times in 1–2 minutes, then stopped. The pages then showed "Your sign-in has expired", made no `GET /api/v1/account` call, and the signed-in sweeps failed.
- The sweep runs 8 signed-in browsers at once (4 shards, desktop and mobile), at roughly one page load every 3–4 seconds each.

Production runs the same code. A busy Cloudflare location carries many users behind a few egress addresses, so real users can hit the same limit: they see "Your sign-in has expired" during normal use.

Production today (read-only check of `auth_logs` on 2026-12-06, owner approved): refresh calls on `/token` were 10–100 a day on the days sampled (2026-11-29/30, 2026-12-03 to 12-06), from 1–2 Cloudflare addresses, with **no 429s**. Nobody is hitting the limit yet. It is a ceiling that shared traffic will reach as usage grows, not a live incident. Staging page QA hits it now because it runs 8 browsers at once.

## Decision

Send the browser's address to Auth, as Supabase documents for server-side callers:

- The session endpoint calls `/token` with a **secret API key** (`sb_secret_…`) and the header **`Sb-Forwarded-For: <browser IP>`**.
- The browser IP comes only from **`CF-Connecting-IP`**, which Cloudflare sets and a client cannot override for traffic through Cloudflare. It is read with the existing `connectingIp()` helper (`lib/adminEdgeRateLimit.js`). `X-Forwarded-For`, `Forwarded` and `True-Client-IP` are never used. A missing or malformed value means no header, so Auth falls back to the Worker address (today's behaviour).
- The project setting **IP address forwarding** (`security_sb_forwarded_for_enabled`) is turned on, staging first. Supabase honours the header only with a secret key; the publishable key and the legacy `anon` / `service_role` JWT keys are not accepted for this.
- The secret key is used **only** for this one `/token` call. Nothing else in `browserSession.js` changes: the same Origin, JSON and `X-Session-Request` checks, the same body limits, the same response fields (the key and upstream payload are never returned), and the same cookie.
- With no secret key configured, the endpoint keeps calling with the publishable key and no forwarded header. The change is safe to deploy before the key exists.

### Where the key lives

The production Worker is at its 128 text-binding cap (ADR-0113 amendment 1), so a new secret needs a free binding. Options, in order of preference:

1. **Free one binding** by moving one `*_ENABLED` var into `APP_RUNTIME_FLAGS` (the pattern used since 2026-11-16), then add the secret `SUPABASE_AUTH_SECRET_KEY`. Smallest blast radius: only the refresh call uses the new key.
2. **Replace `SUPABASE_SERVICE_ROLE_KEY` with a `sb_secret_` key** under the same binding. No new binding, and it finishes the pending move off the legacy service-role key. But every PostgREST and RPC call in `packages/db/supabase-client.js` sends the key as `Authorization: Bearer`, which a `sb_secret_` key does not support, so those callers change too. Larger change, own ADR.

Choose option 1 now. Option 2 stays a separate decision.

### Options considered and not chosen

- **Raise the token-refresh rate limit** (Authentication → Rate Limits). A quick fix and fine on staging as a stopgap. On production it only raises the ceiling for everyone sharing an egress address, and it keeps all users in one bucket.
- **Keep access tokens across page loads** (`sessionStorage`) to avoid refreshing on every load. Reverses ADR-0102's rule that tokens live only in tab memory. Rejected.
- **Cache refresh results in the Worker.** Refresh tokens rotate on use; caching a result would hand one rotation to two requests. Rejected.

## Rollout

1. **Measure production (read-only).** Done 2026-12-06: no 429s on `/token` (see Context). Repeat before step 5 to get a baseline.
2. **Free a binding** (option 1): move one `*_ENABLED` var into `APP_RUNTIME_FLAGS` in its own PR.
3. **Code** (one PR, behind the key's presence):
   - `lib/browserSession.js`: take `secretKey` and `clientIp` in `cfg`; when both are set, send `apikey: <secret>` and `Sb-Forwarded-For: <ip>`.
   - `app/api/auth/session/route.js`: pass `process.env.SUPABASE_AUTH_SECRET_KEY` and `connectingIp(req.headers.get('cf-connecting-ip'))`.
   - Tests: the header is sent only with a valid `CF-Connecting-IP`; client-supplied `X-Forwarded-For` is ignored; with no key, today's request is unchanged; the secret never appears in a response or log line.
   - CLAUDE.md "Secrets & credentials": add the key as a service credential.
4. **Staging**: create a secret key in the staging project, `wrangler secret put SUPABASE_AUTH_SECRET_KEY` on staging, enable IP address forwarding, deploy. Proof:
   - `auth_logs` `remote_addr` shows client addresses (the GitHub runner's), not `2a06:98c0:…`.
   - No 429 on `/token` during a page QA run.
   - Page QA's signed-in sweeps keep their session to the end (`authentication.after = true` on every shard).
5. **Production**: same three settings, owner-approved, then deploy. Watch `auth_logs` for 429s on `/token` and for `invalid_grant` rates for 24 h. To roll back, remove the secret: the endpoint returns to the publishable key.

## Consequences

- Each browser gets its own refresh bucket, so one busy location no longer signs everyone out.
- One more service credential in the Worker. It is used for one Auth call and never leaves the server.
- An attacker who spoofs `CF-Connecting-IP` would need to bypass Cloudflare, which the production Worker does not allow (`workers_dev` and `preview_urls` off).
- Staging page QA's signed-in sweeps stop depending on a shared bucket.

## Amendment 1 (2026-12-06): staging rate limit is not configurable

Raising the token refresh limit in the staging dashboard (three attempts, including on the right project) did not change anything: staging still refused refreshes at about 0.8 a second during page QA (run 47645082657, 106 × 429). Supabase's rate-limit table lists token refresh as not customizable. Forwarding is therefore the only fix, for staging page QA as well as production.

## Amendment 2 (2026-12-06): the freed binding

Owner left the choice to Claude. `MONTAGE_LIVENESS_ENABLED` moves into `APP_RUNTIME_FLAGS` as `"montageLiveness": true` in production (same PR as the code, not its own). Read once, in `worker.js`'s video-agent sweep, through `montageLivenessOn` in `lib/appRuntime.js`; the var still counts where it remains (staging). Chosen because it has one reader and its failure is safe: off means a lost run is refunded by the 45 to 50 minute timeout instead of in about five minutes, never a wrong refund. Live production read 2026-12-06: 66 plain_text + 62 secret_text = 128 text bindings; after this move 65 + 62 = 127, room for `SUPABASE_AUTH_SECRET_KEY`. Staging has 70 + 48 = 118, so it needs no move.
