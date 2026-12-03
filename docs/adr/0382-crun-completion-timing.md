# Crun template jobs: where the time goes, and a shorter check-on-read window (ADR-0382)

Status: Proposed (open PR).

## Context

On 2026-11-30 the owner reported that the "Put yourself in" swap took about six minutes. Crun has no signed callback (its `callback_url` documents no signature), so its jobs are found by the every-minute sweep (`worker.js`) and by check-on-read (`lib/refreshPolledJob.js`). It is not a five-minute sweep: the `CRUN_ENABLED` comment in `wrangler.jsonc` still says so, and is left alone because `tests/runtimeSwitches.test.mjs` pins that file's text.

Measured on production. "Noticed" is `webhook_events.created_at`; the last pending read is the previous `reserve_crun_taskinfo_slot` request in the Supabase API log.

| Stage | Swap `35e53f52` (Kling O1, 1080p, 5 s) | Effect `905f1b84` (Kling catalog) |
|---|---|---|
| Job row to task accepted | 2.2 s | 1.2 s |
| Accepted to Crun finished (queue and run together) | 389 to 409 s | 128 to 146 s |
| Crun finished to noticed | 0 to 20 s | 0 to 18 s |
| Copy to R2 and settle | 1.9 s | 1.9 s |
| Total | 413 s | 150 s |

At least 94% of the swap and 85% of the effect was Crun. The photo preparation and upload in the browser happen before the job row exists and were not measured. Six `kling-o1-swap-crun-1080` jobs in the 30 days to 2026-11-30 took 270 to 658 s (median 406 s).

## Decision

1. **Check-on-read for Crun waits 15 to 17 s per job** (was 15 to 30 s). 15 s is the bottom of Crun's recommended 15 to 30 s. Other polled providers are unchanged. The account-wide fence of 15 reads a second (`reserve_crun_taskinfo_slot`) is unchanged.
2. **Keep Crun's own clock.** On success the `webhook_events` payload gains `timing: {createdAt, completedAt, runSeconds}` (numbers only, from TaskInfo). It splits queue from run, and gives the exact detection lag, for every later job.

Nothing about money changes: the same sweep, `completeJob` and idempotent RPCs; no new submit, no callback registered, no migration, no new binding.

## Consequences

- Expected detection lag with the page open: a few seconds less on average, and a worst case near 20 s instead of about 30 s or more. This does not make Crun faster, so the swap stays at about the same total.
- With the page closed, only the minute sweep runs (up to about 60 s), as before.
- One job costs at most about 4 status reads a minute from check-on-read, so the 15-a-second fence covers roughly 200 watched jobs in flight.
- Making generation itself faster needs another resolution, model or supplier: an owner decision, not made here.

## Verification

Unit tests cover the window, a replayed completion (the first timing is kept, no second settle) and unreadable timing fields. Not verified: the new lag on production, and whether Crun returns the documented timing fields on a live task.
