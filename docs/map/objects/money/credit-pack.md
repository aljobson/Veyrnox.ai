---
type: object
cluster: money
universe: live
status: verified
verified: 2026-12-20 @ c283e0a0bc
entity: packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql
description: A purchasable bundle of credits
---

# Credit pack

A fixed offer: this many credits for this price on this sales channel. Product word: Pack. Code: a `credit_packs` row.

## Why this shape

Price floors are table constraints, so no write path can list a pack below cost. A pack is a catalogue entry only; buying one copies its numbers into a [Top-up](top-up.md).

## Shape

- `id`, `sales_channel`, `credits`, `price_usd_cents`, `variant_id`: packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql:22
- Channels are `web`, `ios`, `android`: packages/db/schema/supabase/0344_store_purchases.sql:40
- `store_product_id`, required for the two store channels: packages/db/schema/supabase/0344_store_purchases.sql:43
- Current sticker floor and net floor: packages/db/schema/supabase/0641_credit_unit_reprice.sql:501

## Connected to

- **owns:** nothing
- **owned-by:** nothing
- **joins:** [Top-up](top-up.md) by `pack_id`; the delete rule is RESTRICT
- **looks-like-but-is-not:** a subscription plan (`credit_subscription_plans`), which is a separate table with its own floor

## If you change this

- **Hits:** new [Top-ups](top-up.md) started after the change; the public pack lists below; the two floor constraints, which refuse a price under them
- **Does not hit:** a Top-up already started, which keeps the credits and price copied at creation (packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql:175); any [Credit balance](credit-balance.md)

## Surfaces

| Surface | Role |
|---|---|
| `app/api/credit-packs/route.js` | reads, anonymous |
| `app/api/v1/credit-packs/route.js` | reads, signed in |
| migrations | write |

Not checked: which packs are active today, and the rule that store packs match web packs (migrations 0394, 0421, 0541).

## See

- Source: `packages/db/schema/supabase/0041_credit_packs_and_top_ups.sql`
