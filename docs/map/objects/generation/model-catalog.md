---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/db/schema/0001_initial.sql
description: Models, their prices and provider endpoints
---

# Model catalog

One row per model a user can pick: its price in credits, what it costs us, and where it runs. Code: a `model_catalog` row.

## Why this shape

Price lives in the database so the app never computes one. The same row holds our cost, so a margin check can compare the two.

## Shape

- `id`, `name`, `provider`, `provider_endpoint`, `modality`, `credits_5s`, `provider_cost_per_unit`, `gated_flag`, `active`: `packages/db/schema/0001_initial.sql:110`
- `cost_unit`, `billing_seconds`: packages/db/schema/supabase/0029_cost_unit_and_deactivate_seedance.sql:29
- Free allowance per day: packages/db/schema/supabase/0205_model_free_allowance.sql:24
- Chat pricing extras, in several steps: packages/db/schema/supabase/0197_chat_models_options.sql:13
- `template_credit_markup`: packages/db/schema/supabase/0641_credit_unit_reprice.sql:235
- Rows are changed by migration: 104 migration files contain an update to this table.

## Connected to

- **owns:** its [Model routes](model-route.md), by `model_id`, RESTRICT
- **owned-by:** nothing
- **joins:** [Job](job.md) by `model_id`
- **looks-like-but-is-not:** `packages/catalog/index.ts`, which holds plan constants and a margin validator, not the live model list

## If you change this

- **Hits:** the price of every new job on that model; the generation route, which reads the row before debiting (`app/api/v1/generations/route.js:421`); the public catalogue route (`app/api/catalog/route.js`); [Model route](model-route.md) rows that point at it
- **Does not hit:** jobs already debited, which keep the credits they were charged; [Credit pack](../money/credit-pack.md) prices

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/generations/route.js:421` | reads |
| `app/api/catalog/route.js` | reads, anonymous |
| migrations | write |

Not checked: which rows are active today, the full column list for chat, and how `provider` and `provider_endpoint` relate to route rows now that routes exist.

## See

- Source: `packages/db/schema/0001_initial.sql`
