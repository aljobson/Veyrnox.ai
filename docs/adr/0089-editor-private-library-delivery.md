# ADR-0089: private editor renders and explicit Publish handoff

## Decision

An editor export may be saved as a private Library video without a generated source take. The existing Film Studio master pipeline remains restricted to its authorized generated take, dimensions, rate and duration.

Migration 0285 creates owner-scoped `editor_library_renders`. Reservation and removal run with the caller's JWT through explicit invoker wrappers and private operations. RLS is forced, browser roles can read their own rows and cannot write tables or assert inspection outcomes. Storage keys are derived from owner and random render UUIDs. A stable request key and immutable SHA-256, label and byte size make retries safe.

The Worker inspects the exact immutable object before marking it stored: bounded MP4 structure and packets, H.264 video, optional AAC audio, actual hash and declared byte size, up to 25 MiB, ten minutes, 4096 pixels per edge and the editor's supported frame rates. This is format inspection; it is not a malware or content-moderation verdict. The UI requires an explicit rights confirmation before any upload. No new price, generation, ledger mutation or publication is involved.

Quarantine expires after 24 hours; stored videos expire after 90 days. Remove or Auth deletion immediately revokes new Library/API reads. Previously issued signed GET links remain valid for at most 15 minutes or until the object is reaped; downloaded bytes remain on devices. Reaping waits until the original signed PUT is no longer valid, so a late request cannot recreate an already-deleted object. The existing `asset_reap_queue` deletes due objects. Per-owner reservations have a 100-item/200-MiB cap; upload-request throttling applies through the existing limiter.

`EDITOR_LIBRARY_EXPORTS_ENABLED` stays false in production until 0285 is approved, applied and has a complete clean 24-hour reconciliation window. This personal Library path does not require the project-saving feature flag; origin, identity and RLS checks remain mandatory.

An explicit Prepare in Publish action uses the existing Social Upload reservation, write-once transfer and format-inspection pipeline. Its URL carries only an opaque upload ID. The composer resolves it from the current actor's verified uploads, then requires the user to choose connected destinations, caption, visibility and Post now or Schedule post. It does not create a post during handoff. Existing upload and network rollout gates still apply. Unsupported video destinations are stated honestly rather than inferred from platform logos.

## Verification

Focused API tests cover disabled gates, caller-token forwarding, bounded immutable uploads, hash/packet inspection, owned reads, safe error projection and no publication calls. Disposable local Postgres checks cover RLS/ACLs, idempotency and conflicts, quota/rate limits, account deletion, delayed removal and expiry. Signed-in staging verification found and corrected a blob-fetch CSP failure by retaining the export's Blob directly. It then demonstrated private reservation/upload/inspection, Library readback and loaded playback, followed by an owned inspected upload selected in Publish without posting. The owner-approved fixture removal passed through normal controls; the new expiry cron removed its row and no matching reap item remained at readback. Application receipts and precise evidence are in [the staging qualification record](../editor/COMPLETION-STAGING-2026-10-11.md). Production activation remains gated.

## Amendment 1 (2027-01-01): a phone export can be saved to the private Library

**Problem.** The phone exports up to ten minutes at 1080p. A real 1:45 export was 175 MB, seven times the 25 MiB a save was held to, and the phone had no Library save at all.

**Decision.** The export sheet on the phone offers Save to Library for a finished video while the Library takes files. It uses the same routes, the same rights confirmation, the same write-once upload and the same rule that only an inspected file is `stored`.

- A save the person makes may be 500 MiB. A cloud export row keeps 50 MiB. The website still sends at most 25 MiB, because it holds the file in memory.
- One person may hold 2 GiB, which was 200 MiB. Paid cloud exports share that total, so the old number would have let one long phone export block them. The 100-video limit, the upload rate limit, 24 hours of quarantine and 90 days of storage do not change.
- A file over 25 MiB is never held in the Worker. Every byte is counted and hashed as it streams from storage, then the format check reads only the headers, the movie index and the first picture through bounded range reads of the same immutable object. Small and large files go through the same check: the codec, size, length and frame rate come from the index, every packet in it must lie inside the file, and the first picture must be a key picture. The demuxer is given a copy of the movie box that holds only what was checked (`lib/mp4CheckedMovie.js`), because it trusts the counts and lengths that the uploader wrote. It is still a format check, not a malware or content verdict.
- The uploader writes the lengths in the file, so they never decide how much the Worker holds: one read is at most 8 MiB and a whole check at most 32 MiB. Both checks, for small and large files, give the parsers one view of the file in which the movie box is a checked copy (`lib/mp4CheckedMovie.js`): a box that was not checked is renamed `free`, and a table that is repeated, longer than 60,000 entries or points outside the file refuses it. A second parser that reads the original can always find something the first one did not check.
- A file over 25 MiB that fails its fingerprint or its format check is removed at once, because its bytes can never pass and reading them again costs as much as the first time. A storage fault answers 503 and keeps the upload. A check costs one of the 60 upload requests a minute for each 25 MiB, so one account cannot have a 500 MiB file read more than three times a minute.
- A cloud export refuses a source over 100 MiB, or sources over 512 MiB together, before the charge. The renderer already refused them, after it.
- The phone hashes and sends the file from disk. Trying the same file again continues the same reservation, so it is counted once. After the 15-minute upload window closes it starts one new reservation and stays with it.
- An edit that costs credits is settled before the file leaves the app, as it is for Photos and sharing. A stored Library copy counts as delivered. A file the Library cannot take, because it is HEVC or over 500 MiB, is explained before the fee is settled.
- On the website a save over 50 MiB plays and downloads. It is not opened in the web Editor or prepared for Publish there, and the page says so.

**Order.** Migration 0795 only widens limits, so the previous release keeps working. Apply it before a phone build with the button is released: until then the database refuses a save over 25 MiB and the phone reports that it could not be saved.

**Correction.** The gate above is on in production through the `libraryExports` key of `EDITOR_RUNTIME_FLAGS`.
