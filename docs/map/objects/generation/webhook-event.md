---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/db/schema/0001_initial.sql
description: Dedupe record for a provider callback
---

# Webhook event

One callback we have seen, keyed by who sent it and their id for it. Code: a `webhook_events` row.

## Why this shape

Providers resend callbacks. The pair (`source`, `external_id`) is unique, so the second arrival fails to insert and the handler stops before doing anything twice.

## Shape

- `source`, `external_id`, `payload`, `processed_at`: `packages/db/schema/0001_initial.sql:143`
- One row per source and external id: `packages/db/schema/0001_initial.sql:150`
- Written by app code through the REST interface, not by a database function: `lib/providerCompletion.js:75`, `lib/falWebhookHandler.js:207`
- No migration inserts into this table.

## Connected to

- **owns:** nothing
- **owned-by:** nothing; there is no foreign key to a job or a user
- **joins:** [Job](job.md) only in code, by the provider's id
- **looks-like-but-is-not:** `credit_subscription_events`, a separate log for subscription events

## If you change this

- **Hits:** every signed webhook handler (`app/api/webhook/`: fal, kie, openrouter, stripe, revenuecat and others); the sweeps that reuse the same dedupe for a late result (`lib/montageSweep.js`, `lib/autoShortSweep.js`); the admin webhooks page (`app/api/v1/admin/webhooks/route.js`)
- **Does not hit:** suppliers with no signed callback, which are polled and never write a row (`lib/adminPolledProviders.js`)

## Surfaces

| Surface | Role |
|---|---|
| `lib/providerCompletion.js:75` | inserts, then marks processed |
| `lib/falWebhookHandler.js:207` | inserts |
| `app/api/webhook/stripe/route.js`, `app/api/webhook/revenuecat/route.js` | insert, with a `billing:` source |
| `app/api/v1/admin/webhooks/route.js` | reads |

Not checked: the exact list of `source` values in use, and whether old rows are ever removed.

## See

- Source: `packages/db/schema/0001_initial.sql`
