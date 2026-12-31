# ADR-0100 — Remote MCP connector

- Status: Built 2026-10-15; production activation requires the OAuth checks in `docs/operations/mcp.md`.
- Date: 2026-10-15
- Related: [ADR-0027](0027-model-capability-registry.md), [ADR-0069](0069-model-free-allowance.md), [ADR-0078](0078-admin-checks-in-code.md).

## Context

Veyrnox already has one authoritative path for model availability, pricing, rate limiting, moderation, credit debit/refund, job ownership and asset signing. MCP-capable assistants need access to that product without creating a second billing or provider path and without asking a user to paste a long-lived Veyrnox secret into another product.

## Decision

1. Serve a remote, stateless Streamable HTTP MCP endpoint at `/api/v1/mcp` using the stable v2 TypeScript SDK. It supports current and 2025-era clients from one tool definition.
2. Authenticate it with the existing Supabase ES256 access token boundary in `middleware.js`. Publish RFC 9728-style protected-resource metadata at `/.well-known/oauth-protected-resource/api/v1/mcp`, and point clients to Supabase Auth as the OAuth 2.1 authorization server.
3. Use Supabase's hosted OAuth server with dynamic client registration and PKCE. The resource owner reviews the request on `/oauth/consent`; the client never receives the browser's stored Veyrnox session token.
4. Keep MCP as an adapter over the existing route handlers. It receives the middleware-written identity and calls the same generation, job, asset and balance handlers as the web app. It does not call providers, the ledger or R2 directly.
5. Expose six small tools: model discovery, price estimation, generation, one-job status, generation history and balance. A completed job yields an ownership-checked, short-lived asset URL.
6. A write requires both an idempotency key and `confirmed_credits` equal to the current estimate. A changed price is a rejection, not implicit permission to spend more. The underlying ledger remains authoritative and a free allowance may lower the actual debit.

## Consequences

- MCP generations inherit the web app's safety, region, consent, rate, pricing, refund and ownership behavior.
- An assistant cannot select a price, provider URL or arbitrary source URL. It can reference at most two owned Library job IDs and must attest consent when it does.
- Presigned result URLs remain valid for at most 15 minutes and are not a durable MCP resource.
- Supabase OAuth-server configuration is deployment state, not repository state. The endpoint must not be advertised as production-ready until the activation runbook passes.
- Revocation and authorization records live in Supabase Auth; Veyrnox does not introduce another token store.

## Verification

- `tests/veyrnoxMcp.test.mjs` pins pricing, tool surface, OAuth discovery and the bearer challenge. `tests/mcpGenerate.test.mjs` pins every refusal of the spending tool.
- The normal generation, job, balance and identity suites continue to cover the reused handlers.
- Reticle verifies the public connector page and its endpoint-copy interaction in the running app.

## Amendment 1 (2026-10-16): the spending tool was removed

The security audit (#1065) removed `generate_media`. From that change until Amendment 2 the connector had five read-only tools, and the public page, the consent screen and the account grants list said so. This amendment records that decision; it was not written when the code changed.

## Amendment 2 (2026-10-18): a capped `generate_image` returns, at the owner's request

**Why.** The owner wants an assistant to be able to make a small image on their own account (the first use is a batch of tile pictures for the Oddlings catalog, via the owner's test account), and the connector was the intended path.

**Decision.** Add one spending tool, `generate_image`, with limits that are fixed in code (`lib/mcpGenerate.js`, `MCP_GENERATION_LIMITS`), not settings a client can raise:

- **text-to-image models only.** No video, audio, image editing, source files, uploads or consent attestation. The decision to leave those out is the point of the narrow re-add.
- **at most 2 credits per call.** A dearer model is refused before anything else is read.
- **the price must be confirmed exactly.** `confirmed_credits` must equal the live estimate; a difference is refused with no charge. The generation route repeats the check.
- **at most 40 credits per account per rolling 24 hours**, counted from the account's own newest 50 jobs (refunded jobs cost nothing). If the list cannot be read, or the 50 newest jobs are all inside the window so the total cannot be proven, the call is refused (fail closed).
- **an idempotency key is required**, so a retry is a replay and a new key is a new charge.
- Everything after those checks is the existing generation route: rate limit (10 per 60 s), moderation, debit, provider, refund. Its refusals are passed through unchanged.

**What the daily cap is and is not.** It is an account-wide bound counted from job history, so it needs no migration. It is not a per-connector counter: it counts credits spent from any source in the last 24 hours, so a heavy day in the Veyrnox app can use up the connector's allowance. Two calls in flight at once can each pass the check; the per-call limit and the rate limit bound that overshoot (at most about 10 calls of 2 credits). A retry of an already accepted key near the cap can be refused as over the cap even though it would have been a harmless replay. A per-connector counter would need a migration and goes through the apply-migrations workflow; it is a follow-up, not part of this change.

**Consequences.**
- The public page, the consent screen and the grants list now say that the connector can start small image generations. The consent screen states the limits.
- **Existing authorizations widen.** The tool is server-side and the OAuth scopes are only `openid email profile`, so a connection approved while the consent screen said "read-only" can now call `generate_image`. Anyone who wants that to stop can revoke the connection in Account & security. No re-consent is forced.
- The tool surface test now pins six tools and checks that the generation route has exactly one call site, reached only through `startMcpGeneration`.

## Amendment 3 (2026-10-18): the daily cap is removed, at the owner's request

**Why.** The 40-credit daily cap of amendment 2 stopped the owner's own trial (five hair-tile sheets) partway through: the cap counts every credit the account spent in 24 hours from any source, so spend in the app and in other sessions used it up, and the tool refused with `mcp_daily_cap_reached` while the balance was 492. The owner's position is that users may spend their own credits through the connector as freely as in the app.

**Decision.** Remove the rolling 24-hour cap and the job-history read behind it (`creditsSpentInWindow`, `dailyCreditCap`, `windowMs`, `jobsPageSize`, the `readRecentJobs` dependency and the errors `mcp_daily_cap_reached`, `mcp_daily_cap_unverifiable` and `spend_check_unavailable`). Everything else in amendment 2 stays: text-to-image only, at most 2 credits per call, an exact price confirmation, a required idempotency key, and the existing generation route (rate limit of 10 per 60 s, moderation, debit, refund) behind it.

**Consequences.**
- What bounds spend through the connector is now the account's balance, the 2-credit per-call limit and the 10-per-60-s rate limit (at most about 20 credits a minute, and only while the balance lasts).
- A leaked or runaway client can spend a whole balance in images, as a signed-in browser could. A user can revoke the connection in Account & security.
- Because the tool no longer reads the job list before spending, one failure mode goes away: the call no longer refuses when the list cannot be read.
- The tool description no longer mentions a daily limit.

## Amendment 4 (2026-10-18): `generate_video` and `edit_video`, at the owner's request

**Why.** The owner wants an assistant to create and edit video on their own account through the connector, as it already can for images.

**Decision.** Add two spending tools, both thin adapters over the existing generation route (`lib/mcpVideo.js`), with limits fixed in code:

- **`generate_video`**: video models only (not `clip-edit`). The price must be confirmed exactly (`estimate_generation` with `duration_seconds`). A required idempotency key. Up to two source files, each an owned finished generation named by job id and slot (`image`, `endImage`, `video`, `audio`), never a URL or upload; any source needs `consent: true`, which the assistant may set only after the user confirms rights to the media and the acceptable use policy. Ownership, MIME and size checks are the route's.
- **`edit_video`**: the Clip Editor (`clip-edit`) only: trim and join up to 10 owned clips (60 s out), optionally one owned audio file and caption preset. Its price depends on real clip lengths that only the route reads, so a call with `confirmed_credits: 0` is a quote: the route answers `credit_confirmation_mismatch` with `expected_credits` before any debit. Slow motion and captions stay behind their own server flags.
- No daily cap (amendment 3). Rate limit, moderation, debit, refund and the video-agent plan ticket are the route's, unchanged.

**Consequences.** The connector can now spend on video, and, as with amendment 2, existing authorizations widen (revoke in Account & security). Uploads, audio generation and the video agent remain out of reach. `tests/mcpVideo.test.mjs` pins every refusal; the surface test pins eight tools and three call sites to the generation route.

## Amendment 5 (2026-10-18): per-call caps removed; the user must accept the price, at the owner's request

**Decision.** Remove the 2-credit per-call limit on `generate_image` and do not ship a cap on `generate_video` or `edit_video` (`MCP_GENERATION_LIMITS`, `MCP_VIDEO_LIMITS.maxCreditsPerCall` and the error `mcp_price_cap` are gone). Spend is bounded by the account's balance, the 10-per-60-s rate limit and the exact price confirmation.

**The user is told the cost and accepts it first.** Every spending call now also needs `user_approved: true`, which the assistant may set only after showing the exact credit cost and getting the user's clear yes. Without it the tool refuses with `approval_required` and charges nothing; the price match (`confirmed_credits` equals the live estimate) is checked before it, so a stale price is reported first. An `edit_video` quote (`confirmed_credits: 0`) needs no approval because it charges nothing. This is an instruction to the assistant enforced by the schema, not a prompt the server can show itself: the server cannot verify who set the flag, which is the same trust as `consent`.

**Consequences.** A leaked or runaway client can spend a whole balance in one call if it sets `user_approved`; revoke in Account & security. The tool surface, consent screen and ten locales no longer state a credit limit.

## Amendment 6 (2026-10-31): the user's own file as a source, through `reserve_source_upload`

**Why.** On 2026-10-31 a Claude.ai chat that held the user's own video frames could not hand them to Veyrnox: `generate_video` took only finished generations the account owns, so the assistant told the user to upload each still in the web app and run Topaz Upscale on it (5 credits a time) just to get the file into the account, or to go to a competitor. The web generation route has accepted uploaded sources since ADR-0028; the connector simply had no way to make one.

**Decision.** One tool and one argument, both thin adapters over paths that already exist:

- **`reserve_source_upload`** (`lib/mcpUpload.js`) calls the web app's own `POST /api/v1/uploads` with the request's middleware-verified identity and the declared `content_type` and `size_bytes`, and returns its grant unchanged: the random `uploads/<account>/<uuid>.<ext>` key, the presigned PUT `upload_url` (15 minutes, the CLAUDE.md ceiling), the exact headers the signature pins, `max_bytes`, `expires_in`, the allowlist of accepted types and a sentence telling the assistant to PUT the bytes and then name the key. Every refusal of that route passes through: type outside the allowlist, size over its ceiling, no credits, the upload request rate limit, the pending-upload cap, the reservation budget, the hash-matching admission gate. No new storage path, key scheme, reservation table or sweep: the 24-hour sweep (`lib/uploadReservations.js`) removes an upload the assistant never used. The connector does not touch R2 or the database; the surface test pins that.
- **`source_uploads: [{key, slot}]`** on `generate_video`, mapped to `origin: 'upload'` references and sent before `source_assets` in the order the model sees. The adapter checks only what is pure: the key has the shape the route mints and its extension's media kind matches the slot (`source_upload_invalid`, `source_upload_kind_mismatch`); counts share the per-slot and overall caps with assets; ownership (the account segment of the key), the bytes (Gate 2 sniff), the size sum and the slot's capability record stay the generation route's checks. Consent is the same rule as for assets: any source needs `consent: true`, set only after the user confirms rights and the acceptable use policy.
- **`source_uploads` on `generate_image`** (slot `image` only), for a model whose `capabilities.media.image` exists. Because the only image models that take an image today are the editing ones (upscale, expand, background removal, Nano Banana edit; modality `image-to-image`), `generate_image` now accepts an image-to-image model **when at least one upload is given**; without one it is refused as before (`mcp_image_only`), since the model would have nothing to work on. This is the narrowest reading of "where the model allows an image reference" that makes the original request possible: the user's still can be upscaled through the connector without first being a generation.

**What the assistant must be able to do.** Send an HTTP PUT with a body to the presigned URL. An assistant that can only call MCP tools cannot complete the upload; the tool description says so plainly, and such a client should fall back to the web app. A tool that takes the bytes inline (base64 in the MCP request) was considered and rejected for this change: the handler caps request bodies at 512 KB and the bytes would pass through the Worker, which ADR-0028 avoided on purpose.

**Consequences.**
- The connector can now put a user's own file into their account, within the same limits as the web app's Add files dialog. Nothing is charged for the reservation; a generation that uses the file is priced and confirmed as before.
- Existing authorizations widen, as with amendments 2 and 4 (revoke in Account & security). The English consent screen now says sources may be finished generations or a file the assistant uploads, and no longer claims the connection cannot start video or use uploads (a sentence that had been stale since amendment 4). The nine other locales keep their earlier wording until translated.
- The tool surface test pins nine tools, three call sites to the generation route and one to the uploads route. `tests/mcpUpload.test.mjs` proves a signed-in client gets a 15-minute presigned PUT keyed to its own account through the real handler and route, and that every route refusal passes through; `tests/mcpVideo.test.mjs` and `tests/mcpGenerate.test.mjs` pin the reference mapping, the consent rule, the kind check and the counts.

## Amendment 7 (2026-12-19): the price is always shown, at the owner's request

**Why.** An assistant that asked to join clips was told only that the price did not match. The amount was in structured data, which some clients do not show to the model, so the assistant could not tell the user the cost. A missing catalog price could also pass the confirmation check in the connector.

**Decision.**
- Every tool that names, estimates, quotes or spends a price states the amount and the unit in its text. The structured fields stay.
- An `edit_video` quote (`confirmed_credits: 0`) is now an answer, not an error. It returns `expected_credits` and charges nothing. This replaces the `credit_confirmation_mismatch` answer of amendment 4. A wrong amount that is not 0 still gets the mismatch error.
- `edit_video` without `user_approved` asks the route for a quote, so its refusal can state the price.
- A price that is not a whole number above 0 is never shown, estimated or charged. The answer is `price_unavailable` (503). The generation, montage plan and music routes enforce it before any debit; `lib/creditAmount.js` is the one definition. The catalog's own database check already refuses such a value, so this is a second line of defence.

**Consequences.** No price, limit, flag or permission changes, and no tool is added. An assistant that treated the edit quote as an error must read `expected_credits` from a normal result. `tests/mcpPrices.test.mjs` pins the text and the refusals through the real handler.

## Amendment 8 (2026-12-31): no connected apps on accounts with two-factor sign-in

**Why.** The gateway did not ask for a second factor on an app's token, because consent was thought to come from a fully signed-in session. A staging test on 2026-12-31 showed otherwise. Supabase Auth accepted the consent of an account with a verified authenticator from a session that had given only the password. It also issues every app token at `aal1`, whether or not the person gave the code before approving, so the token cannot tell the two apart. Client registration is open in production, so a stolen password was enough to connect an app that can spend credits and schedule posts.

**Decision.** With `REQUIRE_AAL2_WHEN_ENROLLED` on, `middleware.js` applies the same rule to a token with a `client_id`: if the account has a verified authenticator, MCP and developer calls get 403 `oauth_mfa_forbidden`. An unavailable lookup answers 503, as for any other call.

**Consequences.**
- When a person turns on two-factor, their connected apps are refused within a minute. On 2026-12-31 no production account with two-factor had ever approved an app.
- The block is on calls only. Posts an app scheduled earlier still publish, and job notifications for jobs it already watches are still sent.
- The approval itself is kept, so an app may work again if the person turns two-factor off. Disconnect it in Account & security to end it.
- The consent screens on web and mobile still let such a person approve. The app is then refused, and the response says why. Whether an app shows that text is up to the app.
- Accounts without two-factor are unaffected, apart from one enrolment lookup a minute.
- To allow apps again on these accounts, the server must record that a consent was given from an `aal2` session and check that record here. Both consent screens would have to go through it.
