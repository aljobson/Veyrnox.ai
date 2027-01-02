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

## Amendment 1 (2027-01-02): Crun tells us when a job ends, and Music Video steps follow each other at once

### Context

The owner reported a Muse Video 2.0 creation that ran past 10 minutes and asked why video is slow. Measured on production over 30 days, from TaskInfo's own clock:

| Model | Jobs | Crun finished (median) | Finished to noticed, median / 90th percentile |
|---|---|---|---|
| Veo 3.1 Lite | 370 | 50.9 s | 16.3 / 40.8 s |
| Muse Video 2.0 | 72 | 86.3 s | 17.7 / 32.5 s |
| Nano Banana | 68 | 12.6 s | 19.2 / 20.8 s |
| Background remove | 10 | 4.2 s | 25.3 / 31.1 s |

Most of a slow Muse run is inside Crun (764 of 790 s in the reported kind of run), and nothing here shortens that. What is ours is the lag after Crun has finished, and the Music Video: its shots, join and finish each waited for the next minute tick, because the steps ran beside the sweep that completes the step before.

Crun accepts `callback_url` on CreateTask, posts the task on each status change, wants HTTP 200 within 3 s and documents no signature.

### Decision

1. **Each job gets its own callback address.** `lib/crunCallback.js` makes `PUBLIC_HOST/api/webhook/crun/<job id>.<expiry>.<signature>`: HMAC-SHA256 with a key derived from `FAL_KEY` under its own label, valid for two hours. This stands in for the provider signature that `CLAUDE.md` asks of a webhook, and for ADR-0256 item 10. A missing, forged, altered or expired token is 401 before anything is read.
2. **The callback is a signal to look, never the result.** The body can only say "still running", which ends the request. Otherwise the job in the token is read from our database, and only a job that Crun holds and that is still running is checked: an authenticated TaskInfo read through the same sweep, `completeJob` and idempotent RPCs. No id, status or address in the body is used or logged. The read runs after the answer, so Crun gets its 200 in time.
3. **The minute sweep and check-on-read stay.** A lost, late or refused callback costs what it costs today. The account-wide 15 reads a second and the limit of five checks at once per isolate still hold, one job is never checked twice at once in an isolate (two copies of one file could exceed its 128 MB), and a repeated callback for one job is checked at most once per 5 s in a data centre.
4. **Off unless `APP_RUNTIME_FLAGS` has `"crunCallback": true`.** On in staging, absent in production: if Crun refused the extra field, every Crun creation would fail. `wrangler.jsonc` does not set `CRUN_ENABLED` for staging, so a staging proof needs Crun switched on there first. Turn the callback on in production after a live job has been settled by one. Turning it off stops the addresses, and the route then answers 404 without a delivery-log row.
5. **Auto Short scenes are left out.** They are steps, not jobs, and have their own recovery.
6. **Music Video steps run every 5 s while a video is open** (`lib/musicVideoSteps.js`), until 55 s into the minute, when the next tick takes over. Shots and the finish are claimed in the database, so passes may overlap. A join is fenced only once its render starts, so none begins in the last 20 s of that window. A step that was turned away, failed or was put off waits for the next minute: the five refusals that end an order still span five minutes, and a supplier outage refunds orders no faster than before.

Nothing about money changes: no new submit, debit, refund or grant path, and no new secret or binding. Migration 0798 adds the address pattern to the telemetry allowlist, without the token.

### Consequences

- With the callback on, a finished Crun job should be noticed in a few seconds instead of 16 (median) or up to about 40.
- A Music Video step starts within about 5 s of the one before it instead of up to 60 s (a join that becomes ready late in the minute still waits for the next one). This is not yet measured on staging or production.
- The tick now lasts up to 55 s and asks the database for an open video every 5 s, about 11 small reads a minute.
- Anyone who obtains an address can, for two hours and while that job is unfinished, make us ask Crun about it, within the limits above. They cannot set its result. Telemetry and error reports drop the token; Cloudflare's own request logs may keep the full address, which is accepted for that reason.

### Verification

Unit tests cover a genuine, forged, altered, expired and repeated callback, the switch, and the steps. Not verified: that Crun accepts `callback_url` and calls back on a live job.
