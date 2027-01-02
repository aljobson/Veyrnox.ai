# Veyrnox.ai — Claude Code project rules

Ship the money spine. Every rule below exists to keep credits, secrets, and user
data safe under real load. Break any of them only with an ADR that explains why.

## Ground rules

- Do what was asked. Don't add speculative features, abstractions, or comments.
- Read the file before editing it. Prefer editing over creating.
- Keep files under 500 lines. Cross-file refactors need a plan.
- Never commit secrets, `.env*`, service-role keys, or private R2 credentials.
- `NEXT_PUBLIC_*` and Supabase anon key ARE safe to commit — they're public.
- Never add `Co-Authored-By` to a git commit unless `.claude/settings.json`'s
  `attribution.commit` is set. The Bash tool suggests one by default — ignore it.
- UI work ends with "The goal is met when…" lines from
  `docs/design-goal-criteria.md` (layout, colour and type, accessibility, the
  nine states). Report each line as checked, not applicable, or not checked.

## Bundler traps — the three libraries that break Cloudflare Workers Builds

Production builds now select webpack; `next dev` still uses Turbopack (ADR-0353).
The dependency/import audit found none of the three libraries below in root
dependencies or application SSR imports. Their historical restrictions remain;
switching bundlers does not establish that adding them is safe.

Tripwires from PRs #25, #27, #38, #40:

- **`tsx`** in root `devDependencies` -> build fails. Install ad-hoc in CI.
- **`jose`** anywhere on the SSR import graph -> build fails. Use Web Crypto
  (`crypto.subtle.importKey`, `crypto.subtle.verify`) directly.
- **`@supabase/supabase-js`** anywhere on the SSR import graph -> build
  fails. (The original trap was the transpiled `packages/studio` bundle;
  that package went with ADR-0015, but the constraint still binds `app/`
  and `components/`.) Auth UI + auth client live under `app/` and
  `components/` and use plain `fetch` against `/auth/v1/*` and `/rest/v1/*`.

If a build starts failing after a dependency change, bisect these three first.

## Database (Supabase Postgres)

- **RLS on every user-facing table**, and `FORCE` it. Service-role bypasses RLS
  by design; the Worker uses service-role, the browser never talks to Postgres.
- **One deliberate exception: tenant projects (ADR-0051).** Project routes call
  PostgREST with the *user's* JWT (`packages/db/tenant-client.js`), so RLS is
  the enforcing line, not the second one. The publishable key is public, so a
  signed-in user can reach the same objects on `/rest/v1` directly. That surface
  is exactly: SELECT on the organisation/workspace/project/document/asset
  tables, the `public.*` invoker wrappers (`create_project`, `mutate_project`,
  `save_project_document`, `reserve_project_asset`,
  `consume_project_asset_inspection`) and the `private.*_role` helpers. The
  `private` schema must stay out of the API's exposed schemas — the wrappers
  exist so it never has to be exposed. Anything added to this surface goes on
  the allowlist in `scripts/test-default-privileges.mjs` on purpose.
  Music beat cloud (ADR-0345) adds owner-only SELECT on `music_beat_projects`, `music_beat_project_versions` and `music_beat_project_takes` and the `save_music_beat_project` / `remove_music_beat_project` / `reserve_music_beat_take` / `confirm_music_beat_take` / `read_music_beat_take` invoker wrappers to this user-JWT surface.
  Film Studio (ADR-0245) adds owner-only SELECT on `film_studio_projects` and the `save_film_studio` / `remove_film_studio` invoker wrappers to this user-JWT surface.
- **Ledger is append-only** — enforced by trigger `ledger_entries_append_only`.
  Never `UPDATE` or `DELETE` a ledger row. Corrections are compensating rows
  (positive delta = refund/grant, negative = debit).
- **Balance invariant**: `credit_balances.balance = SUM(ledger_entries.delta)`
  per `user_id`. Every mutation goes through `ledger_debit` / `ledger_refund` /
  `ledger_grant` / `signup_grant` / `grant_store_trial_credits` (ADR-0313 amendment 2) / `expire_free_credits` / `credit_top_up` /
  `apply_top_up_refund` / `admin_credit_clawback_guarded` / `subscription_grant` / `expire_subscription_credits` /
  `reverse_subscription_grant` / `referral_sweep` / `referral_earnings_sweep` (ADR-0071, ADR-0411: grants through `ledger_grant`,
  clawbacks as `reverse:referral`) RPC — never a raw `INSERT INTO ledger_entries` or a raw
  `UPDATE credit_balances`.
- **Frozen accounts** (#97): `apply_top_up_refund` and `apply_dispute_event`
  Freeze, `unfreeze_account` is the only way out, and all three write the
  append-only `account_actions` log. Never set `users.frozen_at` directly.
- **Account deletion** (ADR-0111): a tombstone, never a `DELETE` of `public.users`.
  `prepare_account_deletion` / `erase_account` / `complete_account_deletion` are the
  only writers; a Frozen or held account is refused, the balance is left as it is
  (no ledger row). A plan that still renews is refused; a cancelled one ends with the account (0745). Apple is disconnected
  with the optional `APPLE_SIGNIN_KEY` secret, and a failure there never stops a deletion. A new table that references `users` must be classified in
  `scripts/test-account-deletion.mjs`. The route is off unless
  `ACCOUNT_DELETION_ENABLED` is `"true"`. In production it is a Worker *secret*
  binding (set with `wrangler secret put`), never a `wrangler.jsonc` var: a var of
  the same name replaces the secret and fails deploy-production (ADR-0111 amendment 2).
- **Deleting a creation** (ADR-0116): `delete_user_job` is the only writer of `jobs.deleted_at`. It
  removes the file (queued in `asset_reap_queue`) and the prompt, and keeps the job row and every
  ledger entry: no refund, no ledger or `credit_balances` write. It refuses an unsettled job, a hold or
  open report, a Frozen account, and a file a post, Cinema upload or Film Library master uses. A reader
  of jobs for a person must filter `deleted_at IS NULL`. No flag.
- **Push tokens** (ADR-0113): `push_tokens`, `push_outbox` and `push_token_writes` are
  reached only through the `register_push_token` / `remove_push_token` / `push_*` RPCs.
  Pushes are sent by a per-minute sweep that reads finished jobs and writes only `push_*`
  tables: never call the sender from a job-completion or refund path. A table that holds
  tokens must be erased with the account (trigger on `users.deleted_at`). Off unless
  `PUSH_NOTIFICATIONS_ENABLED` is `"true"` (staging) or `APP_RUNTIME_FLAGS` has `"push": true`
  (production, on since 2026-11-16; the Worker is at its binding cap, `lib/appRuntime.js`).
- **Developer job notifications** (ADR-0405): `developer_webhook_endpoints` and `developer_webhook_events` are reached only
  through the `*_developer_webhook*`, `watch_developer_job` and `developer_webhook_*` RPCs. A per-minute sweep sends them; it
  reads `jobs` and never writes one. Off unless `APP_RUNTIME_FLAGS` has `"developerWebhooks": true`.
- **Daily check-in** (ADR-0257): `daily_checkin` is the only reward writer, grants
  only through `ledger_grant`; ordinary non-expiring Pack credits, 1 a day. Paying members
  only: `private.paying_member` (0796) decides, and a trial or a comped plan does not count.
  Permanent on web and mobile (owner, 2027-01-01): `tests/checkinSurfaces.test.mjs` fails if a
  screen, the switch or the claim is dropped. On in production through `APP_RUNTIME_FLAGS`
  `"checkin": true`; `CHECKIN_ENABLED` exactly `"true"` still works elsewhere. Absent means off.
- **Referral programme v2** (ADR-0411): `referral_earnings_sweep` is the only writer of `referral_earnings`; a payment earns under it or under ADR-0071, never both. Off until
  `set_referral_program(true)`; the public page also needs `APP_RUNTIME_FLAGS` `"referralProgram": true`.
- **Recap** (ADR-0407): `build_user_recap` is the only writer of `user_recaps`; it reads jobs and writes no money or job row. Only for the
  verified account. `APP_RUNTIME_FLAGS` key `recap`: `"owner"` is administrators, `true` is everyone, anything else is off.
- **Own-voice cloning** (ADR-0404): `own_voice_reserve` / `own_voice_complete` / `own_voice_remove` are the only
  writers of `own_voices`. A person saves only their own voice, with the current `OWN_VOICE_CONSENT_VERSION`, and
  the model's slot takes a saved voice and nothing else. Off unless `APP_RUNTIME_FLAGS` has `"ownVoice": true`.
- **Free Credits** (ADR-0013): only `grant:signup` credits are free. Every
  ledger row sets `free_delta` (the part of `delta` that moved Free Credits;
  0 for anything else) and `credit_balances.free_balance` moves with it,
  `0 <= free_balance <= balance`. Debits spend free first; a Credit Refund
  returns to the source it came from; a clawback caps at
  `balance - free_balance`. `reconcile_free_credits()` must return zero rows.
- **Subscription Credits** (ADR-0064, 0183/0184): a third bucket,
  `subscription_delta` / `subscription_balance`, with
  `free_balance + subscription_balance <= balance`. Only `subscription_grant`
  mints them, keyed by the paid invoice; the Stripe subscription webhook
  reaches it through `grant_credit_subscription_invoice`. Debits spend
  Subscription, then Free, then
  Pack. Past `subscription_expires_at` they cannot be spent and the hourly
  sweep removes them; a renewal expires the previous cycle's remainder (no
  rollover). A refund returns to the bucket it came from; the part an ended
  or replaced cycle paid for is expired again in the same call, so it never
  becomes permanent credit and never rolls over. A Pack clawback caps at
  `balance - free_balance - subscription_balance`.
  `reconcile_subscription_credits()` must return zero rows. The subscription
  itself is `credit_subscriptions` (0186): activating one grants nothing; a
  paid invoice does, through `grant_credit_subscription_invoice`, and a full
  refund or a dispute takes back only what is left of that cycle (0187).
- **Idempotency**: every state-changing RPC takes an idempotency key
  (`jobs.idempotency_key` UNIQUE on `(user_id, idempotency_key)`,
  `webhook_events` UNIQUE on `(source, external_id)`). Replay must be a no-op.
- **SECURITY DEFINER** functions must `SET search_path = ''` (schema-qualify
  every reference) so a user can't hijack them by shadowing an unqualified name.
- **Every new function and table revokes explicitly.** `0070` points the
  schema's default privileges away from `anon` and `authenticated`, but a
  changed argument list makes a *new* function that inherits nothing from the
  old one's ACL — `REVOKE ALL ... FROM PUBLIC, anon, authenticated` then
  `GRANT EXECUTE ... TO service_role`, naming the full signature. RLS does not
  cover `TRUNCATE`, so a table grant to a browser role is never harmless.
- Migrations live in `packages/db/schema/supabase/` with a `NNNN_<snake_case>`
  name — never `execute_sql` for DDL. Every migration must be idempotent
  (`IF NOT EXISTS`, `OR REPLACE`).
- New catalog UPDATE migrations (0111 onward) must immediately assert an exact,
  positive ROW_COUNT for every UPDATE. Use the DO-block pattern in
  `packages/db/schema/supabase/README.md`; CI checks it. Keep predicates replay-safe
  and leave applied migrations unchanged. Do not hide catalog updates in dynamic
  SQL or swallow their row-count exceptions.
- Production migrations are applied only by the `apply-migrations` workflow on
  `main`, after the owner approves the run (ADR-0023). Sessions do not call
  `apply_migration` on production unless the owner says in chat that the
  workflow can't be used. Take the next free number on `main` and check open
  PRs first; the applied name is permanent, so a later renumber leaves
  `migration-ledger` red until every branch that applied one merges.
- No raw string interpolation into SQL. `execute_sql` takes user input only
  through parameters; PostgREST filters go through `encodeURIComponent`.
- Reconciliation nightly (`ledger.reconcile()`) must return zero rows in prod.
  The `veyrnox-reconcile-balances` cron job fails on any row from
  `reconcile_balances()`, `reconcile_free_credits()` or `reconcile_top_ups()`.

## API gateway (`/api/v1/*`)

Public routes outside the gate include `/api/developer/openapi`; it publishes
the read-only OpenAPI contract and never reads identity headers. The protected
developer surface is `/api/v1/developer/*` and requires a verified OAuth
`client_id` claim as well as the normal user identity.

- Middleware `middleware.js` gates every `/api/v1/*` path. Reject unauthenticated
  requests with 401. It verifies the Supabase JWT with **ES256 + JWKS via Web
  Crypto**. Never re-introduce HS256 shared-secret verification.
- After verification, forward identity in server-side headers only:
  `x-veyrnox-auth-id`, `x-veyrnox-auth-email`, `x-veyrnox-auth-role`,
  `x-veyrnox-auth-aal` and `x-veyrnox-auth-mfa-at` (the last two carry the
  second-factor level and when it was last proved).
  The middleware sets all five on every request it runs on, pages included:
  to `''` first, then to the verified value, so a client can never spoof one.
  Never rely on deleting an inbound header — OpenNext forwards what the
  middleware set on top of the client's own headers and does not apply a
  deletion (ADR-0078). A handler reads `''` as absent, and no handler behind
  the middleware reads any other `x-veyrnox-*` request header
  (`tests/identityHeaders.test.mjs`).
- Every route under `/api/v1/admin/*` also verifies the Cloudflare Access
  assertion in code, after the Supabase token and the second factor, and
  passes the assertion of a person's login only; one issued to a service
  token is for the machine endpoints under `/api/admin/*` and is refused
  here. The dashboard routes (`metrics`, `violations`, `users/lookup`) call
  `requireDashboardAccess` in `lib/accessJwt.js`: 403 `access_required`,
  503 `access_not_configured`. The Cinema administrator routes verify in
  their own handlers with `verifyAccessLogin` from the same file. A new
  admin route needs one of the two
  (`tests/adminDashboardAccess.test.mjs`). Access is an edge rule on one
  hostname and its paths, so the code check is the one that holds whichever
  way a request arrives. For the same reason `worker.js` answers
  `/_next/data/*` with 404 (there is no pages router) and every path under
  `/cdn-cgi/` with 404 (`lib/cdnCgiGuard.js`, amendment 5: the prefix is
  Cloudflare's and the app has nothing there, so an image loader that
  builds `/cdn-cgi/image/` addresses needs that rule changed first), and
  the production Worker has `workers_dev` and `preview_urls` off in
  `wrangler.jsonc`;
  staging keeps `workers_dev` on. `deploy-production` reads both back after
  each deploy and reports on the `deploy-failure` issue if either is on.
- `worker.js` removes the headers that are never a caller's to send from
  every request before OpenNext sees it (`lib/internalRequestHeaders.js`,
  ADR-0078 amendments 3 and 4). The framework's own (`x-isr`,
  `x-prerender-revalidate*`, `x-open-next-*`, `x-vercel-ip-*`,
  `x-middleware-response-*`, `x-opennext-*`): its routing layer obeys them
  from any caller. And every `x-veyrnox-auth-*`: a handler sees an identity
  header only if the middleware set it, so a request the middleware never
  saw is refused. That holds only while every handler that reads the caller
  id answers 401 without one (`tests/identityHeaders.test.mjs`), and a new
  identity header must take the `x-veyrnox-auth-` prefix. Read that file
  before configuring an OpenNext revalidation queue.
- Standard-claim checks (issuer, audience `authenticated`, exp with 5s skew, sub
  present) run on every request. Missing/malformed -> 401, never 500.
- Rate limit at the entry point. Baseline: 10 gens per user per 60s via the
  Postgres-backed sliding window (`check_generation_rate_limit`).
- Validate every input against a regex or schema at the boundary. See
  `IDEMPOTENCY_RE` in `app/api/v1/generations/route.js` as the pattern.
- Return typed errors: `{error: "kebab_case_code", ...}`. Don't leak stack
  traces, DB messages, or upstream vendor payloads.
- No CORS wildcards on `/api/v1/*` — same-origin only.
- **Routes outside the gate, on purpose.** `/api/v1/*` is the product surface
  carrying middleware-verified identity. Middleware does not run on other `/api/*` paths, so
  an inbound `x-veyrnox-auth-*` header is NOT stripped there: a route outside
  `/api/v1` must never read one. Each has its own protection:
  - `/api/auth/session` — POST-only refresh-cookie BFF, protected by exact
    Origin, JSON/custom-header CSRF checks, Strict HttpOnly cookie and Auth
    refresh-grant validation. It never trusts forwarded user headers and never
    accepts or returns service-role credentials. See ADR-0102.
  - `/auth/mobile` — GET-only hand-back for the mobile app's Google and Apple
    sign-in (ADR-0106 amendment 1). It answers a 302 to the constant
    `ai.veyrnox.app://auth/callback`, forwarding only a well-formed PKCE `code`
    or a short error word. It reads no identity header and has no open target.
  - `/auth/mobile/start` — GET-only start of the mobile app's Google and Apple
    sign-in (ADR-0106 amendment 2). It answers a 302 to `SUPABASE_URL`'s
    authorize endpoint with a known provider, a well-formed PKCE challenge and
    the fixed `/auth/mobile` return address. It reads no identity header and has
    no open target.
  - `/social/connect/mobile/:network` — GET-only hand-back for the mobile app's
    Publish connect (ADR-0136). Used only when connect was started with
    `client: "mobile"`; answers a 302 to the constant `ai.veyrnox.app://social/callback`,
    forwarding only a well-formed `code` and our signed `state` for a known OAuth
    network. It reads no identity header and has no open target.
  - `/api/status` — anonymous, read-only, no-store: one word (`ok`, `degraded`, `unknown`) from a shared
    probe of the database (`lib/upstreamStatus.js`, ADR-0160). Feeds the outage banner on the site and in the
    mobile app. It reads no identity header, lives outside `/api/v1` so it answers when sign-in cannot be
    verified, and never probes more than once per 15 s per isolate.
  - `/api/catalog`, `/api/credit-packs`, `/api/cinema/titles[/:id]`, `/api/cinema/posters/:id`,
    `/api/popular-templates`, `/api/presets`, `/api/templates[/:id]`, `/api/template-catalog`, `/api/template-catalog/ready` — anonymous, read-only, cached public data
    (prices, packs, published titles, ranked template ids, the template gallery priced
    from the catalog for the mobile app, the slim gallery list, one template and template
    search for the web so no page bundles the catalog). Nothing per-user. `/api/templates`
    carries no price and reads no database. `/api/template-catalog` returns only cached template metadata through the server proxy; `/api/template-catalog/ready` returns the identity-free ready catalogue seed shared by Home and Templates. Neither reads an identity header or exposes a server API key. `/api/catalog?template_clip=<id>` is an anonymous no-store availability/price projection (ADR-0333); no identity or source media is exposed. `/api/catalog?template_swap=<id>` is the anonymous no-store O1 swap availability/price projection (ADR-0351); it reads no identity header and exposes no source media. `/api/catalog?template_swap_row=1` (the curated "Put yourself in" row) is anonymous and cached 60 s: it lists only live `{ id, credits }` pairs and is empty while the swap switch is off. `/api/catalog?template_swaps=1` is the same projection for every registered swap template (`{ id, credits, model }`, cached 60 s) so template cards show the price their page charges; anonymous, no identity, no source media.
  - `/api/cinema/voting`, `/api/cinema/discovery`, `/api/cinema/winners`, `/api/cinema/comments`, `/api/cinema/story-polls`, `/api/credit-subscription-plans`, `/api/cinema-pass-plans` — anonymous read-only, explicitly gated, no-store projections. Factories use `authed: false`, ignore inbound identity headers, and never return another account’s votes, pending comments, reports or billing records.
  - `/api/music/public/:slug[/asset]`, `/api/music/profiles/:handle`, `/api/music/shared/:token[/asset]`, `/api/music/best-of`, `/api/music/albums/:slug[/artwork]` — anonymous, GET-only, no-store reads behind the published Music pages, Explore's Best of playlists (0535), first-class releases (0600) and listen-only links. Each is off unless its Music switch (`publication` / `distribution`) is on, checks a strict id shape, and returns only the public projection (no job id or storage key; audio and artwork are 302s to short-lived presigned URLs). A share token is matched by its hash. They read no identity header.
  - `/api/webhook/*` — the provider's signature (see Provider webhooks). `/api/webhook/crun/:token` is the exception: an expiring HMAC token naming one job.
  - `/api/admin/*` — Cloudflare Access plus a shared token; cron callers only.
  - `/media/social/:token` — a short-lived HMAC token naming one R2 object.
  - `/media/speech/:token.m4a` — GET and HEAD, an expiring HMAC token (key derived from `FAL_KEY` with its own label, so no new
    binding) naming one R2 object. fal's speech-to-text refuses any URL whose path does not end in an audio extension, so
    Smart Cut and Best Cut hand it this link, which streams that one clip labelled `audio/mp4`, uncached (`lib/speechMediaUrl.js`).
    It reads no identity header and a token from any other route does not open it.
  - `/api/social/approvals/:token` — an expiring HMAC token naming one reviewer; it returns only the post review projection and accepts that reviewer's one decision.
  - `/api/social/team/:token` — an expiring HMAC token naming one team invitation; it returns only the invited email, role, brand label and expiry. Acceptance remains behind authenticated `/api/v1`.
  - `/api/publish/v1/*` — an expiring, scoped Publish customer API key. Only a SHA-256 hash is stored; each key is limited to 120 requests per minute and stops working when revoked, expired, removed from its brand role, or no longer covered by an active Publish Plan.
  - `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` —
    anonymous, read-only app-link association files for the mobile app
    (ADR-0106). Built from constants in `lib/mobileAppLinks.js` (Apple Team ID,
    Android signing fingerprints; owner edits via PR) and 404 `no-store` until
    those are set. No user data.
  - `/api/turnstile-failure` — anonymous and write-only: a POST from our own
    pages whose body is one Turnstile error code or the word `unsupported`,
    rate limited per connecting IP in `worker.js`. It logs that and nothing
    about the sender (ADR-0026 amendments 2 and 5).
  - `/.well-known/oauth-protected-resource/api/v1/mcp` — anonymous, read-only
    OAuth protected-resource metadata for MCP discovery. It names the public
    MCP resource and Supabase issuer only; it carries no user or secret data.

  A new route outside `/api/v1` needs one of these and an entry in
  `tests/routesOutsideGate.test.mjs`.

## Identity & sessions

- Supabase Auth is the only identity source. Providers: email/password, Apple,
  Google, and passkey sign-in (ADR-0032; see `AuthGate.jsx`). A passkey is
  added and removed on `/app/account`.
- Anon key + Supabase URL live in `wrangler.jsonc` `vars` (public). Service-role
  key is a `wrangler secret` — never `NEXT_PUBLIC_*`, never in the client bundle.
- Browser access tokens live in tab memory. Refresh credentials live in the
  Secure HttpOnly SameSite=Strict `__Host-veyrnox_refresh` cookie; localStorage
  holds display metadata only. `/api/auth/session` establishes/refreshes/clears
  that cookie with exact-origin, JSON and custom-header CSRF checks. Ordinary
  product/developer/MCP APIs remain Bearer-only. Existing token records migrate
  once via the BFF and are replaced with token-free metadata after success.
  Never send refresh tokens in URL parameters. Signup, emailed links and OAuth use
  S256 PKCE. The callback scrubs and rejects implicit token fragments without
  adopting or replacing a session; old implicit links require a fresh sign-in.
- Password minimum 8 chars enforced client-side; Supabase enforces its own
  server-side rules — don't bypass. No password logs, no password telemetry.
- Sign-out revokes the Supabase session (`POST /auth/v1/logout`), expires the
  HttpOnly refresh cookie and clears local session metadata and private caches.
- OAuth `redirect_to` MUST be an origin we control. Never accept a return URL
  from user input; construct it from `window.location.origin`.
- The `auth.users -> public.users + credit_balances` triggers (migrations
  `0010`, `0071`) are the only path that provisions a user. Do not create
  `public.users` rows any other way.
- **Starter credits can follow the first paid subscription instead** (ADR-0313, `0422`): a DB
  switch (`starter_credit_config`, ships off; `set_starter_credits_on_subscription`) makes the auth
  triggers provision only, and the first fresh `subscription_grant` calls `signup_grant` once.
  Switch off = the paragraph below.
- **The signup grant follows confirmation, not creation** (`0071`) — *once
  0071 is actually applied*. An unconfirmed sign-up gets a shadow row and a
  zero balance; `grant:signup` lands when `auth.users.email_confirmed_at` is
  first set.

  **Two independent switches, and only one stops money leaving:**

  | | Effect |
  |---|---|
  | Confirm email ON (Supabase Auth) | **The load-bearing one.** Blocks the account, so no provider spend. |
  | 0071 applied | Stops junk grants being minted. **Alone it does nothing** while autoconfirm is on — its INSERT branch sees a non-null `email_confirmed_at` and grants anyway. |

  Production has both switches on: autoconfirm is off and `0071` is applied
  (since 2026-09-21, rechecked 2026-10-03), and Turnstile CAPTCHA is enforced
  on sign-up and sign-in (ADR-0026). Run `npm run check:signup-gate` to see
  the live state; `signup-gate.yml` checks it hourly. Neither switch is
  visible from this repo, which is how it drifted once.

  With autoconfirm on, 10 credits is ~$0.15 of provider spend for anyone who
  can POST an email address. Check all of this before any launch that widens
  sign-up.

## Web security

- **CSP** is built in `lib/contentSecurityPolicy.mjs` and set per request by
  `middleware.js` with a fresh nonce (ADR-0060); pages are `no-store`. It is
  `default-src 'self'`, and `script-src` is `'self'`, the nonce and Turnstile,
  with no `'unsafe-inline'`. `connect-src` allows `'self'`, the Supabase
  project host, our own R2 S3 endpoints (browser uploads, ADR-0028) and the
  two Cloudflare Stream upload origins (ADR-0052). `img-src` and `media-src`
  add those R2 endpoints and the exact audited LipSync reference-media host
  (ADR-0260); `frame-src` is Turnstile and the Stream
  player. Adding a host means an ADR. `frame-ancestors 'none'`,
  `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`. The other
  headers below are set in `next.config.mjs`.
- **HSTS** `max-age=63072000; includeSubDomains; preload`. Never lower.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- No `dangerouslySetInnerHTML` with unsanitized input. If you must, sanitize
  with a library on the SSR path (jsdom + DOMPurify) — never trust the client.
- Never build a URL from user input without `encodeURIComponent`.
- CSRF: ordinary APIs accept Bearer credentials only. The session-cookie BFF
  accepts POST JSON with exact Origin and `X-Session-Request: 1`, emits no CORS
  permission, and rejects cross-site and sibling-site Fetch Metadata. State-
  changing GET is forbidden. Mutations are POST/PUT/PATCH/DELETE only.

## Provider webhooks (fal.ai, Stripe, etc.)

- Every webhook verifies a cryptographic signature. Fal is Ed25519 via JWKS
  (see `packages/adapters/fal.js#verifyWebhookSignature`). Stripe is
  HMAC-SHA256 over `<t>.<raw body>` with a 300s timestamp tolerance
  (`packages/adapters/stripe.js`); the session is re-fetched from the API and
  `webhook_events` dedupes. Missing/invalid signature -> 401, never 200.
  Stripe is the only billing provider; LemonSqueezy was removed (ADR-0031).
  kie, OpenRouter and Cloudflare Stream webhooks verify a signature in the
  same way (`packages/adapters/kie.js`, `openrouter.js`,
  `lib/cinema/streamWebhook.js`). BytePlus and GrsAI have no signed callback,
  so none is registered: their jobs are polled by a sweep. Crun signs nothing either: each job gets its
  own address with our expiring token (`lib/crunCallback.js`, ADR-0382 amendment 1). It only says when to
  look; an authenticated re-read decides. Off unless `APP_RUNTIME_FLAGS` has `"crunCallback": true`.
- Every webhook is idempotent via `webhook_events(source, external_id)`.
  Duplicate -> early return, no side effects.
- Webhook handlers must not trust the payload's `user_id`. Look the job up
  by `id` and use its `user_id`.
- Webhook host lives at `PUBLIC_HOST` env; construct callback URLs from that,
  never from `req.headers.host` or `req.url`.

## Secrets & credentials

- Secrets set via `wrangler secret put` — never in `wrangler.jsonc`, never in
  `.env` committed to git.
- Rotate any secret that leaves the machine (posted in Slack, pasted into a
  chat) within 24 hours.
- `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_AUTH_SECRET_KEY`, `FAL_KEY`,
  `R2_SECRET_ACCESS_KEY` — service credentials. Never log them, never echo them,
  never mirror to `NEXT_PUBLIC_*`. `SUPABASE_AUTH_SECRET_KEY` (an `sb_secret_` key)
  is used only by `/api/auth/session` to forward the browser's address on refresh
  (ADR-0395).
- `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` —
  public. `wrangler.jsonc` `vars` is the right home.

## Object storage (R2)

- SigV4 signing lives in `packages/adapters/r2.js` — Web Crypto only, no
  `@aws-sdk`.
- Every asset is scoped to `job_id` and to the job's `user_id`. Presigned GET
  URLs are minted only through `get_user_asset` RPC, which enforces ownership.
- Presigned URL TTL <=15 min. Longer TTLs need an ADR.
- R2 keys use random UUIDs, never user-controlled paths.

## Money & billing

- The catalog is normative for pricing (`model_catalog.credits_5s`). Never
  compute a price in the app layer.
- A model is only `active = true` when its `provider_endpoint` has been verified
  against the live provider. Falsy endpoints = guaranteed refund cycles and
  wasted user experience.
- Every debit path has a matching refund path on submit failure, provider
  failure, or user-cancel. Test both.
- Never grant credits outside `signup_grant` / `ledger_grant` / `grant_store_trial_credits`. Manual grants
  need a written ADR and a `reason` field that identifies the human who made
  the decision.

## OWASP Top 10 — how each is handled

1. **Broken Access Control** — RLS + service-role-only Worker + JWT sub check.
2. **Cryptographic Failures** — TLS everywhere, ES256 JWT, SigV4 to R2, Ed25519
   webhooks. No self-rolled crypto, only Web Crypto primitives.
3. **Injection** — parameterized SQL, `encodeURIComponent` for PostgREST
   filters, JSON schema at the API boundary, no shell interpolation of user
   input in scripts.
4. **Insecure Design** — append-only ledger, idempotency keys, RPC-only
   writers, reconciliation job.
5. **Security Misconfiguration** — `wrangler.jsonc` reviewed on every PR, CSP
   / HSTS / CORS locked, no debug endpoints in prod, no default credentials.
6. **Vulnerable & Outdated Components** — Round-N dependency audits run on
   every green main. Any critical/high CVE is a same-day PR.
7. **Identification & Authentication Failures** — Supabase Auth handles rate
   limits and lockout. Middleware rejects malformed tokens. Breach checking
   (HaveIBeenPwned) is a project setting that must stay ON — it was found off
   in the 2026-09-16 audit, so verify it after any Auth config change.
   Second factors are TOTP through Supabase; `/api/v1/admin/metrics` demands
   `aal2` once `ADMIN_REQUIRE_AAL2` is "true". With `REQUIRE_AAL2_WHEN_ENROLLED`
   "true", middleware refuses every aal1 `/api/v1` call for an account that has
   a verified factor (`lib/mfaEnforcement.js`). It is on in production (owner
   decision, 2026-12-20).
   PostgREST applies the same rule before every request (`public.rest_mfa_guard`,
   0789, ADR-0051); a new API role needs `EXECUTE` on it or all its requests fail.
8. **Software & Data Integrity Failures** — migrations in git, RPC-only writes,
   R2 objects immutable after upload.
9. **Security Logging & Monitoring Failures** — `console.error` for every
   security-relevant failure (auth reject, webhook signature fail, ledger
   invariant violation). Wrangler tail is the tail-view.
10. **Server-Side Request Forgery** — outbound fetch targets are constants
    (`FAL_QUEUE_BASE`, `SUPABASE_URL`, `PUBLIC_HOST`), never derived from user
    input. One exception: customer webhook addresses, within the limits in ADR-0405.

## Testing & CI

- Ledger acceptance tests (`packages/db/ledger.acceptance.test.ts`) must pass
  against a real Postgres before merging any RPC change.
- Every state-changing RPC has an idempotency test.
- No test writes to the shared staging DB without cleaning up. Prefer local
  Docker Postgres for destructive tests.
- CI enforces: build succeeds, tests pass, no `dangerously-` prefix new usage,
  no `console.log(secret)` patterns.

## Delivery

- `main` is deployable at all times. `.github/workflows/deploy-production.yml`
  deploys each push to main, one run at a time (newest main wins). Cloudflare
  Workers Builds only uploads preview versions, for every branch including
  main. After each deploy `scripts/check-site-health.mjs` runs; on failure the
  workflow restores the previously live deployment and opens a
  `deploy-failure` issue. A deploy refused because ci is red on the commit
  opens one too. `site-health.yml` runs the same check every 15 min.
  A rollback restores the Worker only — migrations stay applied, so each
  migration must keep the previous release working. Break-glass rollback:
  `wrangler rollback <version-id>`, or rerun the workflow on an older commit.
- Feature flag new user paths until the DB migration has landed and the
  reconciliation job has run for 24h clean. Flags are server vars in
  `wrangler.jsonc` (`*_ENABLED`; a new one ships `"false"`, e.g. `CINEMA_*`,
  `SUBSCRIPTIONS_ENABLED`; `TENANT_PROJECTS_ENABLED` and `PUBLISH_ENABLED` are now
  `"true"` in production). Cinema also needs the per-browser preview switch
  `localStorage.veyrnox_social_cinema`. Projects navigation and cloud saving
  share the request-time `TENANT_PROJECTS_ENABLED` server flag; project media
  uploads have the additional `PROJECT_MEDIA_UPLOADS_ENABLED` gate.
- `TEMPLATE_CLIP_ENABLED` enables the curated template-clip path only when exactly `"true"`; ships ABSENT (= off) because the 67-var Worker budget is full. Free a binding before activation (ADR-0333).
- Every PR touching the money spine (ledger, jobs, webhooks) needs an ADR
  update if behavior visible to the user or auditor changes.

## Troubleshooting with pstack

The `pstack` plugin (`pstack@pstack-claude`) is optional. If it is installed, use these skills; otherwise follow the project rules above.

- Failing build or test: `/pstack:poteto-mode <symptom>`. Fix the first place the system went wrong, not the symptom. Check the three bundler traps first.
- Failing PR checks: `/pstack:fix-ci`. Merge conflicts: `/pstack:fix-merge-conflicts`. An open PR to shepherd: `/pstack:babysit`.
- Unknown behaviour: `/pstack:how` for runtime flow, `/pstack:why` for the reason it was built that way.
- Before calling it fixed: prove it on the real artifact (run it, read the value). A bug in ledger, jobs or webhooks also needs the idempotency and refund-path tests from Testing & CI.
- Three failed fixes on the same gate: stop, state the shared premise, and test it directly (`/pstack:principle-attack-the-premise`).

pstack never overrides the rules in this file; money-spine and security rules win.

## HARD WALL vs. the Veyrnox wallet product

**Veyrnox.ai and Veyrnox are separate businesses in separate repos.** This
repo is the AI generation platform (credit-metered image/video/voice).
The sibling **Veyrnox** wallet product (multichain, on-chain payouts,
passkey wallet recovery) lives in `VEYRNOX/veyrnox` — never in here.

- Never mix wallet copy, on-chain framing, or crypto payout language
  into any customer-facing surface (`app/veyrnox/**`, `app/layout.js`,
  `README.md`).
- Never message sessions working in the wallet repo about product,
  content, or roadmap decisions — they are a different company.
- `scripts/check-hard-wall.sh` runs in CI (`.github/workflows/hard-wall.yml`)
  and fails the build if a banned wallet term lands in the marketing tree.
  Extend the BANNED list when new wallet vocabulary appears.
- The list is enforcement, not doctrine. If a product decision ever
  merges the two brands, remove the terms one at a time with a comment
  in the script explaining the joint-launch context.

## Agent skills

### Issue tracker

GitHub Issues on `aljobson/Veyrnox.ai` via `gh` (never an `upstream` remote). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.

## gstack (recommended)

This project uses [gstack](https://github.com/garrytan/gstack) for AI-assisted workflows.

Use the /browse skill from gstack for all web browsing. Never use
`mcp__claude-in-chrome__*` tools. Use `~/.claude/skills/gstack/...` for gstack
file paths.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
