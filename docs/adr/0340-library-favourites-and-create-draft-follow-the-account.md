# ADR-0340 — Library favourites and the unsent Create draft follow the account

**Status:** Proposed 2026-11-13. Migration 0500. Amended 2026-11-29: migration 0628. Switch: `LIBRARY_SYNC_ENABLED` (ships absent = off).

## Context

The owner wants the Library and a person's sessions to be the same on web and in the mobile app, both ways. A survey (2026-11-13) found most of it already shared through the account on the server: the Library list (`/api/v1/jobs`), chat threads, folders and personas, editor projects, Film Studio, Publish drafts and scheduled posts, and the first goal. Two things were still on one device only: Library **favourites** (web `localStorage`, phone cache) and the **unsent Create draft** (web tab storage, phone cache, ADR-0153). The web Library also read the account list once on load, so a creation finished on the phone showed only after a reload.

## Decision

Two small per-account stores, reached only through SECURITY DEFINER functions the Worker calls with the service role (the browser roles hold no grant; RLS enabled and forced):

- `library_favourites (user_id, job_id)`: one row per starred creation. The job must be the caller's own and not deleted (`job_not_found` for anything else, so another account's job is indistinguishable from a missing one). At most 200 live stars per account, the cap both apps already applied. Stars on creations the owner later deletes (ADR-0116) are not listed and do not count.
- `create_drafts (user_id, draft)`: at most one per account, last write wins, read back for 24 hours. Words and settings only: model id, prompt, duration (whole seconds), aspect, count, seed, negative prompt, voice. No file, no Library source, no Cinema or Character panel, no consent, no idempotency key, so restoring never re-sends or re-charges anything. The route keeps only those fields; the function re-checks the shape and size.

**API** (Bearer-only, inside `/api/v1`, 404 while the flag is off): `GET /api/v1/library-sync` (favourites newest first, draft), `PUT /api/v1/library-sync/favourites {job_id, starred}`, `PUT` / `DELETE /api/v1/library-sync/draft`. Ids and words travel in bodies, never in addresses; the draft is never logged.

**Clients.** Both keep their own copy and show it first; the account copy replaces or fills it when the server answers. A failed, refused or flag-off call means "unavailable" and nothing changes for the person.
- Favourites: the first time a device meets the account list it keeps stars of its own that predate sync and uploads them once; after that the account's list wins, so an unstar on another device holds. Every star or unstar is pushed.
- Draft: with nothing in this tab (web) the account's draft is restored; on the phone it is used for the model on screen when it is newer than the phone's own copy. Changes are pushed after a short pause (web 1.5 s, phone 0.6 s) and cleared when the form is emptied. Emptying reads the account first and deletes its draft only when it holds words that form showed or saved (model, prompt, seed, negative prompt, voice); a different draft stays. An empty form that never held words, for example one opened for another model, changes nothing, on the account or the phone.
- Web Library: looking at the tab again re-reads the first page of the account list (not more than every 15 s) and merges it in, plus favourites. The phone already refreshed on focus.

**Not synced, on purpose:** chat unsent text, starred replies and notices (`chatLocal.js`), editor drafts (`editorDraft.mjs`), view mode and filters. Sources a draft pointed at (files, Library picks) stay device-only; the person picks them again.

**Privacy.** Account deletion removes both tables' rows in the same transaction as `users.deleted_at` (trigger; classified in `scripts/test-account-deletion.mjs`). The privacy export gains `library_favourites` and `create_draft` in the `profile` section through one more wrapper (classified in `scripts/test-privacy-export.mjs`). Web and phone copies stay keyed by account and are cleared as before. The admin telemetry allowlist admits the three route paths.

## Not decided here

- Migration 0500 is applied only by the `apply-migrations` workflow after the owner approves the run.
- The Worker var budget is full: `LIBRARY_SYNC_ENABLED` is not in `wrangler.jsonc`. To turn it on the owner frees a binding (or makes it a secret binding) and sets it to exactly `"true"`. Until then nothing syncs.
- No live push between devices: a change shows when the other device is next opened or focused.

## Amendment — 2026-11-29: a stale draft write is refused (migration 0628)

**Problem.** Draft writes were last write wins. A tab or phone that read the account draft before another device saved could then overwrite or remove the newer words. ADR-0380's first-run work records the same race: a tab already restored before the handover was applied could still write the account draft. A browser cannot close it alone.

**Decision.** `PUT` and `DELETE /api/v1/library-sync/draft` take an optional `base`: the `draft_updated_at` the client last read, or `null` when it saw no draft. It travels in the body. `put_create_draft_if` and `clear_create_draft_if` lock the account row and compare:

- Refused with **409 `draft_conflict`** when a live draft exists whose `updated_at` is not `base` (for a save, only if the words also differ). The newer draft is kept and its revision is not returned.
- Replaying a save or delete that already landed changes nothing and succeeds. The revision is the idempotency key.
- A conditional delete keeps an empty marker (`{}`, no words) with a new revision, so a save replayed after it is refused. `GET` reports it as no draft with that revision, and it expires after 24 hours.
- A draft that is gone or older than 24 hours never blocks: there is nothing newer to lose.
- A save or delete answers the new `draft_updated_at`. A malformed `base` is 400 `body_invalid`.

**Older clients** send no `base` and behave as before, through the unchanged 0500 functions. Their writes still move the revision, so newer clients see them as changes.

**Deploy order.** The Worker can deploy before 0628 is applied. A write that states a revision then fails with 502 and changes nothing: drafts from updated clients do not reach the account until the migration is applied, and stay on the device. Writes without a revision work as before.

**Clients.** Web and mobile remember the revision they loaded, send it with every write, and send one write at a time. After a refusal they keep their own copy on the device and do not adopt the newer revision, so later writes are refused too, until a Create screen on that device loads the draft again. If an earlier save's answer was lost and the account holds exactly those words, the client adopts that revision and retries once. On the phone and the web, reading favourites does not move the draft's revision. A write is limited to 10 s and is only ever sent for the account that asked for it.

**What this does not cover.**
- Replay protection lasts as long as the draft or its marker, 24 hours. A save replayed after that is accepted. This is a deliberate exception to the replay rule: no per-request key is stored for an unsent draft.
- A device that still holds its own copy of a draft deleted elsewhere keeps it, and its next change saves it again.
- A delete by an older client removes the row and its marker, so an earlier save replayed after it is accepted.
- A client that loads the newer draft and still shows its own copy (the web tab's saved draft, a newer phone copy) replaces it on its next change. That is the "own copy first" rule above, unchanged.
- Older mobile builds send no revision, so their writes remain last write wins.
- The phone keeps one revision for all Create screens: a second screen loading a newer draft lets an earlier, still open screen replace it.
- Nobody is told that a save was refused; the account copy is best effort, as before.
