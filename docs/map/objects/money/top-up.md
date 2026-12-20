---
type: object
cluster: money
universe: live
status: verified
verified: 2026-12-20 @ c283e0a0bc
entity: packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql
description: One purchase of a credit pack
---

# Top-up

One attempt to buy one pack, from checkout start to credited, including any later refund. Code: a `top_ups` row.

## Why this shape

The row is created before payment, so the payment webhook has something to match and a replay finds the same row. Credits and price are copied from the pack at creation, so a later price change cannot alter a purchase in flight.

## Shape

- `user_id`, `pack_id`, `idempotency_key`, copied `credits` and `price_usd_cents`, `status` of `pending` or `credited`: packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql:55
- One row per user and key: packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql:68
- `order_id`, `credited_at`, `grant_entry_id`: packages/db/schema/supabase/0054_credit_top_up.sql:36
- `credited` means all three are set, and the reverse: packages/db/schema/supabase/0054_credit_top_up.sql:57
- `refunded_cents`, `clawed_back_credits`, only on a credited row: packages/db/schema/supabase/0058_top_up_refund_clawback.sql:44
- `shortfall_credits`: packages/db/schema/supabase/0257_top_up_refund_shortfall_freeze.sql:23
- A refund does not change `status`; it is recorded in the amount columns.

## Connected to

- **owns:** nothing
- **owned-by:** [User](../identity/user.md), RESTRICT; [Credit pack](credit-pack.md), RESTRICT
- **joins:** [Ledger entry](ledger-entry.md) by `grant_entry_id`; [Account action](account-action.md) by its `top_up_id`
- **looks-like-but-is-not:** a [Credit subscription](credit-subscription.md) invoice, which grants Subscription Credits through a different function

## If you change this

- **Hits:** `create_pending_top_up` (packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql:97); `credit_top_up` and `apply_top_up_refund`, called from the Stripe webhook (`app/api/webhook/stripe/route.js:180`, `:215`); `apply_dispute_event` (`app/api/webhook/stripe/route.js:270`); `reconcile_top_ups` (packages/db/schema/supabase/0108_stripe_top_up_recovery.sql:209); the backfill sweep (`app/api/admin/top-up-backfill/route.js:82`)
- **Does not hit:** [Credit pack](credit-pack.md) rows; subscription grants

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/top-ups/route.js:119` | creates, through `create_pending_top_up` |
| `app/api/webhook/stripe/route.js` | credits, refunds, disputes |
| `app/api/admin/top-up-backfill/route.js` | credits missed orders |

Not checked: store (iOS and Android) purchases, which arrive through `app/api/webhook/revenuecat/route.js`; whether they use this table.

## See

- Source: `packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql`
