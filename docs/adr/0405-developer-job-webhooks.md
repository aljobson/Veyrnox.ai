# ADR-0405: Job notifications for developer API clients

Status: Accepted 2026-12-24 (owner approved the plan and its two decisions in chat). Ships switched off.
Related: [ADR-0101](0101-developer-api-and-cli.md), [ADR-0111](0111-account-deletion.md), [ADR-0113](0113-mobile-push-notifications.md)

## Context

A developer API client learns that a generation has ended only by asking again and again. Publish already sends signed
messages to customer addresses (`lib/social/customerWebhook.js`, migration 0314). The developer API had nothing similar.

## Decision

1. **Per client, per account.** An OAuth client registers up to two HTTPS addresses for the account that approved it. Two
   allow a new address to be tested before the old one is removed.
2. **Only that client's own jobs.** A job created through `/api/v1/developer/generations` gets one row per address.
   Jobs from the web, the phone app, MCP or another client are not announced.
3. **Two events:** `generation.succeeded` (`STORED`) and `generation.failed` (`FAILED` or `REFUNDED`). A job that fails
   and is then refunded is one event.
4. **A small message:** event id, type, time and job id. No prompt, email, price, file link or refund claim. The client
   reads the job with its own token.
5. **A sweep sends, not the job path.** It runs every minute, reads `jobs` and writes only `developer_webhook_*`. A slow or
   broken address cannot change a job, a refund or the ledger.
6. **Delivery is at least once.** Six attempts, waiting 1, 5, 30, 120 and 360 minutes. The event id stays the same.
   Each claim takes at most one message per address, so one busy address cannot fill a claim.
   A failure holds back the address's other messages for the same time, so a dead one cannot slow everybody's.
7. **Signature.** `X-Veyrnox-Signature: v1=<hex HMAC-SHA256 of "<timestamp>.<body>">`, the same format as Publish.
8. **No stored secret.** The Worker derives each signing secret from the address id and `SOCIAL_TOKEN_ENCRYPTION_KEY`
   with HKDF-SHA256 under its own label. ADR-0061 §2.11 says that key is not reused by another subsystem; this is a
   deliberate exception, and a derived secret does not reveal the key. The Worker is at its binding limit, so no new secret was added. Rotating that key changes every
   signing secret, and clients must then register again.
9. **Revocation.** Customers revoke a client directly in Supabase Auth, which does not tell the Worker. The database reads
   `auth.oauth_consents` before every claim. An address whose approval is gone when the sweep
   runs is revoked for good. If the customer revokes and approves again between two sweeps, or while the switch is off, the
   address stays: the client is approved. `granted_at` is not used to detect this, because a client that is approved again
   without a revocation may get a new one, which would silently close working addresses.
10. **Account deletion** removes addresses and their messages in the same transaction.

## Exception to the outbound-address rule

CLAUDE.md (OWASP item 10) says outbound addresses are constants, never user input. Customer webhooks cannot meet that. This
ADR records the exception for this feature and for the Publish webhooks, which already did it without a record. Limits:

- HTTPS on the default port only; no credentials, IP addresses, single-label, `.local` or `.internal` hosts.
- No Veyrnox.ai host and no `workers.dev` host, for developer webhooks.
- Checked at registration and again before every send. Redirects are not followed.
- No Veyrnox credential or cookie is sent. The response body is capped and never stored or returned.
- Requests leave from Cloudflare's network, which has no route to a private Veyrnox network.

A public name that resolves to a private address is not detected. The last limit is what makes that harmless; adding a
private network binding to the Worker needs this ADR reviewed first.

## Consequences

- `APP_RUNTIME_FLAGS.developerWebhooks` controls the routes and the sweep. Absent means off.
- Messages arrive up to about a minute after a job ends.
- Messages are kept for 30 days and shown to the client that owns them.
- Rollback: turn the flag off. The tables can stay.
