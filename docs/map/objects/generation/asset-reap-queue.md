---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/db/schema/supabase/0016_asset_retention.sql
description: Stored files waiting to be removed
---

# Asset reap queue

A list of storage keys whose files should be deleted. Code: an `asset_reap_queue` row.

## Why this shape

The database cannot delete a file in object storage. So the database decides, by adding a key here, and a separate job does the delete and retries on failure.

## Shape

- `r2_key` (unique), `queued_at`, `attempts`, `last_error`: packages/db/schema/supabase/0016_asset_retention.sql:17
- `not_before`, a delay before a key may be removed: packages/db/schema/supabase/0397_editor_server_render_library.sql:3
- Filled by `expire_assets` (defined at packages/db/schema/supabase/0016_asset_retention.sql:32, its insert at packages/db/schema/supabase/0016_asset_retention.sql:42) and by `delete_user_job` (defined at packages/db/schema/supabase/0688_unknown_submit_settle.sql:419, its insert at packages/db/schema/supabase/0688_unknown_submit_settle.sql:477)

## Connected to

- **owns:** nothing
- **owned-by:** nothing; a key outlives its [Asset](asset.md) row
- **joins:** [Asset](asset.md) by `r2_key`
- **looks-like-but-is-not:** a record of what was deleted. It is a to-do list

## If you change this

- **Hits:** the drain job (`lib/assetReap.js:31`), which reads the table directly and asks `asset_reap_allowed` before each delete (`lib/assetReap.js:95`); its cron route (`app/api/admin/reap-assets/route.js`); every function that queues a key
- **Does not hit:** the [Job](job.md) row, which stays after its file is gone

## Surfaces

| Surface | Role |
|---|---|
| `lib/assetReap.js` | reads, deletes the file, removes the row |
| `app/api/admin/reap-assets/route.js` | triggers the drain |
| database functions | queue keys |

Not checked: the full list of functions that queue keys, and what `asset_reap_allowed` refuses.

## See

- Source: `packages/db/schema/supabase/0016_asset_retention.sql`
