---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/db/schema/supabase/0367_supplier_routes_tables.sql
description: Which supplier serves a model, in order
---

# Model route

One way to run one model: a supplier, an endpoint, what it costs, and its place in the order. Code: a `model_routes` row.

## Why this shape

The same model can be bought from more than one supplier. Routes put them in an order, so a job tries the first and can fall back to the next, and each try is recorded.

## Shape

- `model_id`, `supplier`, `endpoint`, `cost_per_unit`, `priority`, `state` of `active`, `standby` or `disabled`, `provenance`: packages/db/schema/supabase/0367_supplier_routes_tables.sql:22
- One route per model and priority, and per model, supplier and endpoint: packages/db/schema/supabase/0367_supplier_routes_tables.sql:40
- A route cannot be `active` without a parity record: packages/db/schema/supabase/0367_supplier_routes_tables.sql:43
- Seven allowed suppliers: packages/db/schema/supabase/0437_higgsfield_standby_routes.sql:21
- Priority runs 1 to 9: packages/db/schema/supabase/0374_model_route_reorder.sql:58
- Per-try record `job_attempts`: packages/db/schema/supabase/0367_supplier_routes_tables.sql:46

## Connected to

- **owns:** nothing
- **owned-by:** [Model catalog](model-catalog.md), RESTRICT
- **joins:** [Job](job.md) through `job_attempts`; [Supplier adapter](supplier-adapter.md) by supplier name
- **looks-like-but-is-not:** `model_catalog.provider_endpoint`, the older single-endpoint field on the catalog row

## If you change this

- **Hits:** `job_route_failover` (packages/db/schema/supabase/0641_credit_unit_reprice.sql:76); `model_route_reorder` (packages/db/schema/supabase/0374_model_route_reorder.sql:73); the supplier list constraint, which a new supplier must be added to; the dispatch reader (`lib/supplierRoutesDispatch.js:37`)
- **Does not hit:** what the user is charged, which comes from the [Model catalog](model-catalog.md)

## Surfaces

| Surface | Role |
|---|---|
| `lib/supplierRoutesDispatch.js:37` | reads |
| `lib/crunSweep.js`, `lib/higgsfieldSweep.js` | read |
| migrations and `model_route_reorder` | write |

Not checked: the circuit-breaker columns and functions (`route_breaker_record`, migration 0604), and which models use routes today.

## See

- Source: `packages/db/schema/supabase/0367_supplier_routes_tables.sql`
