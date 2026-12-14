# ADR-0401: A job with a lost supplier reply ends by itself

Status: Accepted (build), switch off, staging and production gates open
Date: 2026-12-14

Amends ADR-0307, ADR-0323 and ADR-0376: "an unknown send is held until staff answer it" becomes "an unknown send is
held for a fixed time and then refunded". Automatic resend stays forbidden.

## Context

When a send to a supplier has no clear answer, the job stays `DEBITED` with `provider_outcome_unknown`. Sending again
could create and pay for the work twice, so nothing resends it, and the stuck-job sweep leaves it alone on purpose.
Only a person could end it. Without one, the customer waits for ever with the credits taken.

The owner decided: after 15 minutes the customer gets the credits back, for every kind of job. Veyrnox carries the
supplier cost when the work ran after all.

## Decision

1. **One database function ends these jobs.** Migration 0688 adds `settle_unknown_submits()`, started by the database
   scheduler every two minutes. It makes no network call, sends no job, never changes a spend reservation, and no
   server or browser role can run it.
2. **The switch starts off.** Applying 0688 refunds nothing. Off, a run only writes a heartbeat.
3. **One refund, through the functions that exist.** Songs end with `reconcile_crun_dispatch_unknown(…, 'REJECTED')`,
   all others with `ledger_refund`. The job ends `REFUNDED` with the code `provider_outcome_expired`. The refund and
   its record in `unknown_submit_settlements` are saved together or not at all.
4. **Automatic refunds have a limit per account.** Above it a job is held for staff and an alert is raised, both saved
   together. Staff release it with `release_unknown_submit()` and one of three fixed reasons. Releases and setting
   changes are written to a log that cannot be changed. Each release carries a random key that is kept in that log:
   the same command sent again returns its first answer and cannot release a job that is held again. So a release row
   must never be deleted while its job is still `DEBITED`.
5. **Flows that have their own recovery are left alone:** lip sync, video shots and the final join, Speech Cut, chat,
   editor edits and exports, and any other job with an open send record. A job with neither a send record nor a
   reservation stays with the stuck-job sweep.
6. **The customer's refund wins.** A task id that is found later changes nothing on an ended job. A failed run is
   retried with a growing wait and stops after five failures. Settle gives way to the stuck-job sweep on a lock.
7. **Two existing functions get one change each.** `job_submitted` clears the unknown mark when a late save succeeds,
   so a running job cannot look lost. `delete_user_job` accepts a job that this rule ended.
8. **`unknown_jobs_status()` gives staff alerts two fixed words**, a status and a reason, with no figures, as
   `spend_watch_status()` does.

## Known limits

- The supplier cost of work that ran after all is not recovered.
- The flows in point 5 can still wait for staff. The status function reports them; it does not end them.
- A job that was accepted by the supplier but whose reply was lost is refunded and its result is not delivered.
- Just after the switch goes on, the status can say `overdue` until the old jobs are worked through.
- Settlement rows are deleted 90 days after the last change, once the job has ended. The period is a proposal; the
  owner and counsel confirm it.

## Consequences

- Account deletion and privacy export keep working as they do: an open unknown job refuses deletion, and the export
  shows the refund through the job and the credit history (ADR-0111, ADR-0250).
- Operating steps, staff lists and the rollback are in `docs/operations/provider-spend-guards.md`.
- Tests: `scripts/test-unknown-submit-settle.mjs`, `scripts/test-unknown-submit-limits.mjs`,
  `scripts/test-unknown-submit-safety.mjs`, run by `ledger-tests.yml` on their own copy of the rebuilt database.
