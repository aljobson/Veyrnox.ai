---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/db/schema/0001_initial.sql
description: A stored output file tied to a job
---

# Asset

One stored output file belonging to one job. Code: an `assets` row whose `r2_key` names the object in storage.

## Why this shape

The file lives in object storage; the row is how we know whose it is. Access is always through the job, so ownership is checked in one place.

## Shape

- `job_id`, `r2_key` (unique), `mime_type`, `size_bytes`, `expires_at`: `packages/db/schema/0001_initial.sql:127`
- `expires_at` defaults to 90 days after insert: packages/db/schema/supabase/0016_asset_retention.sql:7
- `held_at`, for a file under review: packages/db/schema/supabase/0289_content_scans.sql:2
- `output_label`: packages/db/schema/supabase/0291_audio_stems.sql:2
- Measured length and frame size: packages/db/schema/supabase/0513_your_wins_measured_video_length.sql:6, packages/db/schema/supabase/0577_video_shape_measurements.sql:2
- Read for a user through `get_user_asset`, which takes the caller's id and a job id: packages/db/schema/supabase/0291_audio_stems.sql:61

## Connected to

- **owns:** nothing
- **owned-by:** [Job](job.md), CASCADE
- **joins:** [Asset reap queue](asset-reap-queue.md) by `r2_key`, once expired or deleted
- **looks-like-but-is-not:** `project_assets` and the music asset tables, which are separate

## If you change this

- **Hits:** `job_stored`, which records the file (packages/db/schema/supabase/0077_asset_content_hash.sql:40); `get_user_asset`; `expire_assets` (defined at packages/db/schema/supabase/0016_asset_retention.sql:32), which queues expired files at packages/db/schema/supabase/0016_asset_retention.sql:42; `delete_user_job` (defined at packages/db/schema/supabase/0688_unknown_submit_settle.sql:419), which queues the file for removal at packages/db/schema/supabase/0688_unknown_submit_settle.sql:477
- **Does not hit:** the [Ledger entry](../money/ledger-entry.md); removing a file moves no credits

## Surfaces

| Surface | Role |
|---|---|
| `lib/resolveSource.js:64`, `lib/clipEditSources.js:75` | read, through `get_user_asset` |
| `packages/adapters/r2.js:404` | makes the short-lived read link |
| database functions only | write |

Not checked: where the link lifetime is set by each caller, and the content-scan hold rules.

## See

- Source: `packages/db/schema/0001_initial.sql`
