# ADR-0384: retain Suno supplier track metadata at settlement

Date: 2026-11-30
Status: accepted (owner approved 2026-11-29)

## Decision

Capture the first two tracks returned by Crun TaskInfo for successful Suno song
jobs in `public.music_supplier_tracks`. The key is `(job_id, ordinal)`. Retain
supplier track id, title, lyrics/prompt, style tags, duration, audio URL, one image
URL (valid large image preferred, otherwise regular image), supplier model and
our capture timestamp. Supplier `created_at` is not part of this slice's schema.
The [TaskInfo contract](https://docs.crun.ai/suno-api/suno-task-info) documents
these fields in `result.suno_data`; accept top-level `suno_data` too, preserving
the existing top-level precedence and first-track output URL decision.

Normalize fields independently. Remove NULs and replace unpaired surrogates
before bounding strings by Unicode code point. Free text is truncated: title
500, lyrics 20,000, tags 2,000 characters. Invalid identifiers (ASCII letters,
digits, dot, underscore or hyphen; 1–128 characters), URLs (HTTPS, at most 4,096
characters) and models (at most 128 characters) become NULL. Duration is a
finite numeric number of seconds from 0 through 86,400; invalid values become
NULL. The database repeats type/length/range validation. Extra tracks and
unlisted supplier fields are ignored. A malformed field never loses a sibling.

`crunSunoSweep` offers the metadata to `record_music_supplier_tracks` before
asset copying and `job_stored`, on every unsettled retry. Inserts use
`ON CONFLICT DO NOTHING`, preserving the first capture. Recorder refusal,
exception or missing RPC logs only a typed event, job id and fixed code, then
settlement continues. `refreshPolledJob` calls the same music sweep. Audio
output, job-state decisions, web/mobile interfaces and API responses do not
change. Sounds may receive the extra adapter field but do not use the recorder.

## Privacy, erasure and locking

The table has forced RLS and no browser grants. Only the service role can
execute the recorder; it derives the owner from the job and requires matching
Crun job and durable dispatch provider ids. Service-role table access is read
only; mutation is through the definer function.

The recorder reads the owner id, then locks **users → jobs → crun_dispatch**,
rechecking ownership, both tombstones and supplier identity under those locks.
This follows 0347's users-before-job-content erasure order. `delete_user_job`
(0592) locks jobs before assets/dispatch and does not row-lock users;
`job_stored` (0077) locks jobs then assets. The recorder never locks deletion
receipts, balances or assets. A users `FOR NO KEY UPDATE` lock blocks non-key
`deleted_at` updates while permitting the owner foreign-key key-share locks
from `job_stored`'s music projection inserts. Using `FOR UPDATE` would introduce
a lock cycle with that completion path. Key-share alone would not block a
tombstone. Acceptance also covers completion's owner foreign-key lock while
the recorder waits for the job.

As with `music_prompt_specs`, the generic music foreign-key guard refuses
self-service account erasure while this content exists. The account-deletion
classification records that refusal explicitly. Job soft deletion deletes the
rows by trigger; hard deletion cascades. An owner tombstone also deletes rows
by trigger, even on an administrative path bypassing the ordinary erasure
guard. Erased owners cannot acquire new rows. Two-connection acceptance tests
exercise recorder-first and tombstone-first ordering for both jobs and users.

Privacy exports currently explicitly exclude `music_prompt_specs` and other
Music content. Supplier tracks follow that same exclusion; this slice adds no
export projection. A later Music erasure/export workflow must include them.

## Retention and rollout

Supplier media URLs expire after about 14 days. These stored URLs are metadata:
this slice does not fetch the second track or any cover art, and does not change
copy host allowlists. Metadata remains until job deletion or owner erasure.
Songs settled before this ships are not backfilled. No new provider request,
ledger change, balance access, price, feature flag or UI is introduced.

Apply migration **0632 before the Worker**. A Worker deployed first still
settles audio if the RPC is absent, but metadata capture is best effort and may
be lost for that job. Numbered 0632 / ADR-0384 at landing, because 0629-0631 and ADR-0383 are held
by main or open pull requests. Historical ADR index and baseline files are frozen
by repository policy and remain unchanged.

## Verification

The adapter and sweep tests cover normalization, Unicode, both response shapes,
copy ordering/retry, fenced ids and recorder failures without content in logs.
`scripts/test-music-supplier-tracks.mjs` creates an isolated replayed database,
checks idempotency, grants/RLS, identity and tombstone refusals, malformed
fields, erasure blocking and four concurrent deletion orders, then drops it.
It runs alongside account-deletion and default-privileges checks in database CI.
