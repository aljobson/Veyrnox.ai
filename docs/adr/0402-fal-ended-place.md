# ADR-0402: A refunded fal job gives its place back only with proof that it ended

Status: Accepted (build), staging and production gates open
Date: 2026-12-14

Completes ADR-0079. Its rule stays: a refund, a failed job or the age of a job alone never frees a place.

## Context

Each fal job holds one of at most two places. A place was freed only when the job was rejected, never sent or stored.
So an ordinary failure with a signed callback from fal kept its place for ever, and so did a job whose reply was lost
and that ADR-0401 refunded. Two such jobs stop all fal orders.

## Decision

Migration 0693 adds two reasons and nothing else that frees a place.

1. **`CALLBACK_ENDED`, automatic.** `release_fal_capacity()` frees the place of a refunded job when the send record is
   accepted, job and send record name the same fal request, and our processed, signed callback for that request has a
   final status. The handler also marks other messages as processed, so the status is checked.
2. **`STAFF_CONFIRMED_ENDED`, by staff.** `release_ended_fal_place(job, request, outcome, work name)` frees one place
   after a person has seen in fal's own history that exactly this request completed, failed or was cancelled. Only the
   database owner can run it.
3. **A job that never ran** (`never_ran`) is allowed only when no request id is known for it. It uses the reason
   `REJECTED` that exists.
4. The place, the send record and an entry in the change log of ADR-0401 are saved together or not at all.
5. Credits, the job, and the daily count and cost never change. The job stays refunded.
6. The migration itself frees nothing.
7. The staff release takes no repeat key, because the job id is the natural key: a job has at most one place for ever
   (`job_id` is unique since 0238) and a place goes from held to free only once, so a repeat answers `NO_HELD_PLACE` and
   changes nothing. If a freed place can ever be held again, the function needs a key.
8. A supplier id is never pasted into SQL. `scripts/encode-supplier-id.mjs` checks it and prints it as hex text.

Rejected: freeing places by age. It is simpler, but it guesses.

## Known limits

- A wrong staff decision lets one more job run at fal at the same time. The daily limits still hold.
- The check that a request belongs to no other job covers every staff call and everything saved before it. A supplier
  reply for another job that is saved later is not compared.
- A place without a job, and an old send record without a place, are only counted. The Database Architect decides them.

## Consequences

- The change log now also holds fal request ids. The open decision on how long it is kept covers them (ADR-0111).
- Staff steps, lists, conditions before fal opens and the undo: `docs/operations/fal-ended-places.md`.
- Test: `scripts/test-fal-ended-place.mjs`, run by `ledger-tests.yml` on its own copy of the rebuilt database.
