# Veyrnox developer API and CLI

## Public addresses

- Guide: `https://veyrnox.ai/developers`
- API base: `https://veyrnox.ai/api/v1/developer`
- OpenAPI: `https://veyrnox.ai/api/developer/openapi`
- OAuth protected-resource metadata: `https://veyrnox.ai/.well-known/oauth-protected-resource/api/v1/developer`

## Authentication

Clients use Supabase OAuth 2.1 authorization code with S256 PKCE. Public clients dynamically register an exact redirect URI, open the advertised authorization endpoint, exchange the code without a client secret and rotate refresh tokens whenever the token endpoint returns a replacement.

The official CLI uses a loopback callback and stores tokens locally. It never receives or stores a Veyrnox password.

## API surface

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | API discovery |
| `GET` | `/me` | Verified account and OAuth client identity |
| `GET` | `/models` | Active models, capabilities and prices |
| `POST` | `/estimates` | Maximum credit estimate |
| `GET` | `/balance` | Paid and free credit balance |
| `POST` | `/uploads` | Reserve a short-lived upload URL for a source file |
| `GET` | `/generations` | Owned generation history |
| `POST` | `/generations` | Create one generation after exact price confirmation |
| `GET` | `/generations/{job_id}` | Owned job status |
| `GET` | `/generations/{job_id}/asset` | Short-lived owned asset URL |

## Source uploads

Use this to send your own image, video or audio to a model that accepts one. It costs no credits, but the account must hold some.

1. `POST /uploads` with `{"content_type": "image/png", "size_bytes": 4096}`. `size_bytes` must be the exact file size.
2. Send the file bytes to `upload_url` with an HTTP `PUT` and exactly the returned `headers`, within `expires_in` seconds (900).
3. `POST /generations` with `"references": [{"slot": "image", "origin": "upload", "key": "<key>"}]` and `"consent": true`. Set `consent` only after the account holder confirms they have the rights to the file: it is recorded as their statement.

| Type | Maximum size |
| --- | --- |
| `image/jpeg`, `image/png`, `image/webp` | 20 MiB |
| `audio/mpeg`, `audio/wav` | 20 MiB |
| `video/mp4` | 100 MiB |

A model can set lower limits; see `capabilities.media` in `/models`. Unused uploads are removed after 24 hours, and an account can hold 20 files or 200 MiB at a time, whichever comes first. Reserved uploads count even if no file is sent, and the web app shares the same limit. Upload from a server, script or native app: the storage bucket accepts browser uploads from `https://veyrnox.ai` only.

| Status | `error` | Meaning |
| --- | --- | --- |
| 400 | `upload_type_not_allowed`, `upload_size_required`, `upload_too_large` | Fix the declared type or size |
| 402 | `insufficient_credits` | The account has no credits |
| 409 | `user_not_provisioned` | The account is not ready yet |
| 429 | `rate_limited`, `too_many_pending_uploads`, `upload_budget_exceeded` | Wait, or use the files already uploaded |
| 502, 503 | `internal`, or a code ending in `_unavailable` or `not_configured` | Retry later |

## Generation references

For generation media, `/models` exposes `capabilities.media[slot].maxFiles` (1–3). Send an ordered `references` array of `{slot, origin: "upload", key}` or `{slot, origin: "asset", asset_id}` to `/generations`. Repeated slots are allowed up to that model's effective limit. The total maximum is nine, with at most three of each kind (`endImage` counts as image). The disabled-by-default `MULTI_REFERENCE_ENABLED` flag makes every slot's effective limit one. No credit price depends on reference count for the currently enabled contracts.

Legacy `source_key`, `source_keys` and `source_assets` remain accepted (uploads followed by assets); do not mix them with `references`. Every source requires ownership and rights consent. Order is significant: retry the same idempotency key with exactly the same model, inputs and ordered references; changes return HTTP 409 `idempotency_conflict`. JSON bodies are limited to 128 KiB, and referenced bytes to 200 MiB in addition to per-file restrictions. Sources whose stored total size cannot be proven are rejected with `source_size_unknown`. See [ADR-0263](../adr/0263-generation-reference-limits.md) for verified endpoint limits and rollout requirements.

## Job notifications (ADR-0405, off by default)

Available only while `APP_RUNTIME_FLAGS.developerWebhooks` is `true`; otherwise every path below returns `404 developer_webhooks_not_open`. They tell a client that a generation it created has ended, so it does not have to keep asking.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/webhooks` | This client's addresses and its latest 20 messages |
| `POST` | `/webhooks` | Register: `url`, `idempotency_key` |
| `DELETE` | `/webhooks/{id}` | Remove an address and drop its unsent messages |

1. `POST /webhooks` with `{"url": "https://example.com/veyrnox", "idempotency_key": "<8 to 128 characters>"}`. The address must be public HTTPS on the default port, and not a Veyrnox.ai or `workers.dev` host. A client can hold two per account.
2. Store `signing_secret` from the answer. It is not listed later; sending the same key and address again returns it.
3. Create generations as usual. Only those this client creates after registering are announced, usually within about a minute of ending.

```
POST /veyrnox
X-Veyrnox-Event: generation.succeeded
X-Veyrnox-Delivery: <message id>
X-Veyrnox-Timestamp: <unix seconds>
X-Veyrnox-Signature: v1=<hex HMAC-SHA256>

{"id":"<message id>","type":"generation.succeeded","created_at":"<when it ended>","data":{"job_id":"<job id>"}}
```

The other type is `generation.failed`. Read the job for its details and the asset route for the file.

- **Check the signature** before trusting a message: HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the whole `signing_secret` string. Compare in constant time and refuse a timestamp more than five minutes old.
- **Answer 2xx within 5 seconds.** Redirects count as failures. Up to six attempts are made, waiting 1, 5, 30, 120 and 360 minutes. A failure also holds back your other messages for that address.
- **Expect repeats.** The same `id` can arrive twice, and messages can arrive out of order.
- **Revoking the client** in Account & security stops messages and, within about a minute, removes its addresses. Approving it again after that does not bring them back.

| Status | `error` | Meaning |
| --- | --- | --- |
| 400 | `webhook_url_invalid`, `idempotency_key_invalid` | Fix the address or key |
| 403 | `client_not_approved` | The account holder revoked access |
| 404 | `webhook_not_found` | Not an address of this client |
| 409 | `webhook_limit`, `idempotency_conflict`, `user_not_provisioned` | Remove one first, use a new key, or wait for the account |
| 429 | `rate_limited` | 20 registrations a day, or too many requests |
| 502, 503 | `webhooks_unavailable`, `rate_limit_unavailable` | Retry later |

Rollback: set the key to `false`. Changing `SOCIAL_TOKEN_ENCRYPTION_KEY` changes every signing secret, so clients must then register again.

## Publish routes (ADR-0112, off by default)

Available only while `PUBLISH_AUTOMATION_ENABLED` is on; otherwise every path below returns `404 publish_automation_not_open`. They run the signed-in Publish handlers, so the Publish Plan, brand role, rate limits and released-network rules are the web app's. All bodies are snake_case; `brand_id` (query or body) is optional.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/publish/brands` | Brands you can act on (when team access is open) |
| `GET` | `/publish/accounts` | Connected accounts, plan tier and account limit |
| `GET` | `/publish/posts?status&network&from&to` | Posts in a window of at most 43 days (Publish Plan); each has `updated_at` |
| `POST` | `/publish/posts` | Schedule: `scheduled_at` (at least 10 minutes ahead), `account_ids`, `media[{media_type, job_id or upload_id}]`, `text`, `idempotency_key` |
| `POST` | `/publish/posts/{id}/reschedule` | `scheduled_at`, `expected_at` (the post's current time) |
| `POST` | `/publish/posts/{id}/cancel` | `expected_updated_at` |
| `GET` | `/publish/analytics?account_id&from&to` | Period endpoints and recent posts (Publish Plan) |

There is no publish-now. A changed or already-started post returns `409`. CLI: `veyrnox publish brands|accounts|posts|analytics|schedule|reschedule|cancel`; `schedule` and `cancel` ask for confirmation unless `--yes`, and `schedule --dry-run` prints the request.

Before turning the flag on, update the public `/mcp` copy and the consent description (ADR-0112, Consequences).

## Release acceptance

1. Protected-resource metadata and the public OpenAPI document return `200` without credentials.
2. An unauthenticated developer request returns `401` and a `WWW-Authenticate` challenge naming the developer metadata URL.
3. A normal browser access token without `client_id` is refused on developer routes.
4. An OAuth client token is refused on every `/api/v1/*` route outside MCP and the developer API.
5. Login completes through consent, and `me`, `models`, `balance` and generation history return only the approving user's data.
6. A generation with no confirmation is refused. A stale confirmation returns `409` without debit. The live estimate creates one job and the same idempotency key creates no duplicate.
7. Job status and asset links enforce ownership. Asset links expire within 15 minutes.
8. Refresh rotates stored tokens and revoked clients fail on the next authenticated request.
9. The installed `veyrnox` command passes its subprocess suite in forced-installed mode.

## Rollback

Roll back the application deployment to remove the developer routes. Existing refresh tokens then have no developer resource to call, while browser and MCP behavior stay unchanged. Individual clients can be revoked from Account & security or Supabase OAuth Apps.
