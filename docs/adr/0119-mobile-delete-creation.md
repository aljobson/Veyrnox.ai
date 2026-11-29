# ADR-0119 — Mobile: Delete a creation

**Status:** Proposed 2026-10-18
**Related:** [ADR-0116](0116-delete-a-creation.md) (the server rule and route), [ADR-0110](0110-mobile-account-and-safety.md) (store review expectations), [ADR-0106](0106-mobile-app.md), roadmap slice M10b

## Context

Apple 1.2 and Google Play expect a person to be able to delete content they generated. The server now offers `DELETE /api/v1/jobs/:id` (ADR-0116): it erases the file and the prompt, keeps the job row and the ledger, refunds nothing, and cannot be undone.

## Decisions

1. **No server change, no dependency.** The app calls the route as it is.
2. **Where.** A "Delete this creation" action on the job screen, under Save, Share and Report, shown only for a finished creation that has a file. Library rows open that screen, so there is one place to delete from.
3. **Confirm first**, with the system dialog: "Delete this creation?" and "This permanently erases the file and the prompt. Your credits are not refunded, and it stays counted in your history. This cannot be undone." with Cancel and a destructive Delete.
4. **Result.** On success, and on a repeat (`replayed: true`) or a 404 `not_found` (already gone, or not the person's), the app returns to the Library, which refetches when it comes into view.
5. **Refusals change nothing** and each gets its own plain sentence ending "Nothing was changed.": still being made, held for review, account on hold (contact support), used by a Publish post (remove or finish the post first), used by a Cinema upload (withdraw it first), used by a Film Library master, too many requests, no connection, or a general "could not delete".
6. **No undo and no local trash.** The app keeps nothing after a delete.

## Not decided here

- Naming which Publish post blocks a delete: the route says only `used_by_post`, so the app says "a Publish post".
- Deleting several creations at once, or deleting from the Library list with a swipe.
- Deleting a chat reply (chat has its own delete) or a failed job that has no file.

## Consequences

- A creation deleted in the app disappears from the web Library too, and the reverse.
- No new native module.

## Amendment 1 (2026-11-29): delete from the Library list

The owner asked for deletion in the Library itself. This changes decision 2 and removes "deleting from the Library list with a swipe" from "Not decided here".

1. **Where.** The job screen keeps its action. The Library also offers it: swipe left in the list view, long-press a tile in the grid view (a two-column tile has no room to swipe), and a "delete" accessibility action on both.
2. **Same rule for what.** Only a finished creation that has a file, as on the job screen. A creation still being made, or a failed one with no file, offers nothing.
3. **Same confirm, same refusals** (decisions 3 and 5). On success the tile leaves the Library without a refetch. The app keeps the deleted ids beside its saved Library page, per account, so a late list read or an offline start does not bring the creation back.
4. **Unchanged.** No server change, no refund, no undo. Deleting several at once, chat replies and fileless failed jobs stay undecided.

Editor projects also delete by swipe (Editor home and All projects). A project is not a creation: it uses the existing projects route and its own confirm.
