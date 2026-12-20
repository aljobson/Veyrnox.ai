---
type: object
cluster: money
universe: live
status: verified
verified: 2026-12-20 @ c283e0a0bc
entity: packages/db/schema/supabase/0186_credit_subscriptions.sql
description: A recurring plan that grants credits per paid invoice
---

# Credit subscription

One user's recurring plan and its state. Code: a `credit_subscriptions` row, with its plan in `credit_subscription_plans` and its provider events in `credit_subscription_events`.

## Why this shape

The subscription row tracks state only. Credits arrive when an invoice is paid, through a separate function keyed by that invoice, so activating or replaying an event grants nothing twice.

## Shape

- Plan table: packages/db/schema/supabase/0186_credit_subscriptions.sql:17
- Subscription row with copied `price_usd_cents` and `credits`, and `status` of `pending`, `active`, `past_due`, `ended`, `flagged`: packages/db/schema/supabase/0186_credit_subscriptions.sql:45
- One row per user and key: packages/db/schema/supabase/0186_credit_subscriptions.sql:68
- At most one `active` or `past_due` row per user: packages/db/schema/supabase/0186_credit_subscriptions.sql:71
- Event log, unique per provider event id: packages/db/schema/supabase/0186_credit_subscriptions.sql:80
- Store fields `store_channel`, `store_original_transaction_id`: packages/db/schema/supabase/0393_store_generation_subscriptions.sql:8

## Connected to

- **owns:** its events (`credit_subscription_events`)
- **owned-by:** [User](../identity/user.md), RESTRICT; a plan, RESTRICT
- **joins:** [Ledger entry](ledger-entry.md) through `grant:subscription:` reasons; [Credit balance](credit-balance.md) through the Subscription bucket
- **looks-like-but-is-not:** a [Top-up](top-up.md). A Top-up grants Pack credits that do not expire; an invoice grants Subscription Credits that do

## If you change this

- **Hits:** `grant_credit_subscription_invoice` and `reverse_subscription_grant` (packages/db/schema/supabase/0187_credit_subscription_money.sql:97, packages/db/schema/supabase/0187_credit_subscription_money.sql:27); `subscription_grant` and `expire_subscription_credits` (packages/db/schema/supabase/0184_subscription_credit_cycle.sql:200, packages/db/schema/supabase/0184_subscription_credit_cycle.sql:297); the webhook handler (`lib/subscriptions/webhook.js:57`, `:66`)
- **Does not hit:** [Credit pack](credit-pack.md) or [Top-up](top-up.md) rows

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/subscriptions/` | start, cancel, read |
| `lib/subscriptions/webhook.js` | applies provider events and grants |
| `app/api/credit-subscription-plans/route.js` | reads plans, anonymous |

Not checked: later redefinitions of `subscription_grant` (0422) and `grant_credit_subscription_invoice` (0383); weekly and yearly intervals (0338, 0383).

## See

- Source: `packages/db/schema/supabase/0186_credit_subscriptions.sql`
