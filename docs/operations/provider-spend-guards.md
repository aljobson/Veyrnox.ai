# Supplier spend guards

The database reserves the catalog's worst-case wholesale cost before a paid or
free job can be created. Reservations are never released by customer refunds,
because a supplier may still bill an accepted request after Veyrnox refunds it.

Provider ceilings added by migration `0329_provider_spend_and_submit_guards.sql`:

| Provider key | Rolling hour | UTC day |
| --- | ---: | ---: |
| GrsAI | $1 | $5 |
| fal | $10 | $25 |
| KIE | $10 | $25 |
| OpenRouter video | $10 | $25 |
| OpenRouter Chat | $10 | $25 |
| OpenRouter Help | $1 | $5 |

Migration `0434_abuse_cost_guards.sql` adds Crun and BytePlus to the same
protected provider policy.

These sit below the shared $50/hour and $250/day circuit breaker. The policy
tables are not readable or writable by browser roles or by the Worker service
role; an operator changes them through the protected database control plane.

## Ambiguous asynchronous submissions

Crun, fal, KIE, GrsAI, OpenRouter video and Higgsfield submissions are never
retried after a timeout, 5xx response, malformed success receipt, or lost
database acknowledgement. The job remains `DEBITED` with
`error_code = 'provider_outcome_unknown'`. The generic stuck-job sweep holds
such a job when it has a spend reservation, whichever supplier holds it
(migration 0414). This prevents both a supplier charge and a customer refund
from being recorded for the same uncertain request.

One 5xx is a refusal, not an uncertain request: Crun HTTP 505 ("Feature
Disabled") whose reply repeats code 505 and holds nothing else but a text
(`data` absent or empty). The job is refunded once, is not sent again and does
not move to another supplier. Any other HTTP 505 stays uncertain, and so does a
455 or 505 reply that cannot be read or holds any other field or any data.

Each one on the generic submit path writes one Worker log line with
`"event":"generation.submit_unknown"`:

| Field | Meaning |
| --- | --- |
| `job_id` | The Veyrnox job |
| `reason_code` | One of the codes below |
| `http_status` | Supplier HTTP status, or `null` when none was kept |
| `body_code` | Status code inside the supplier's reply, or `null`. Crun repeats the HTTP status when its reply has none |
| `elapsed_ms` | Time spent submitting, including any earlier route; `null` when nothing was sent |

| `reason_code` | What happened |
| --- | --- |
| `provider_timeout` | No answer in time, or HTTP 408 |
| `provider_unreachable` | With a status: a supplier server error, in the HTTP status or in the reply's own code. Without one: the connection failed |
| `provider_unavailable` | Supplier server error, or HTTP 408 (GrsAI, OpenRouter) |
| `provider_bad_response` | A success status with a reply that could not be read. OpenRouter also logs this when the task id is missing |
| `provider_response_invalid` | The connection failed or the reply could not be read (GrsAI, Higgsfield). GrsAI also logs this when the task id is missing |
| `provider_missing_task_id` | A success reply without a usable task id (Crun, fal, KIE, Higgsfield) |
| `submission_not_recorded` | Our database did not confirm the submission; not a supplier fault |
| `provider_unspecified` | The adapter gave no known reason |

The line never holds a prompt, supplier text or a key. A reason code alone does
not prove whether the supplier accepted the request.

Two notes for `elapsed_ms`:

- **`provider_bad_response` near 15,000 (Crun):** the supplier sent a success
  status and then stalled until our time limit. Its reply was not unreadable.
- **A small number does not always mean that something was sent.** It is also
  logged when our own limiter held a song back and our record of that failed.

The dispatch alerts `crun.dispatch_evidence_alert` (songs) and
`music_video.dispatch_evidence_alert` (video shots) carry the same four values
next to their `outcome`. There, `submission_not_recorded` means that the answer
in `outcome` was clear and only our own record of it failed.

### Refused submits and failed tasks

The other supplier log lines follow the same rule: our job id, a status and a
fixed reason, never the supplier's text.

| Log line | What it holds |
| --- | --- |
| `[generations] provider submit failed:` | Supplier, job id, then `reason_code`, `http_status` and `body_code`. `provider_refused` means a refusal with a status and no typed reason. `inputs_invalid:<field>` and similar codes are our own checks: nothing was sent |
| `fal submit non-ok:` and `fal submit transport error:` | Job id, fal endpoint, then the HTTP status or `provider_timeout` / `provider_unreachable` |
| `[<supplier>-webhook] provider failure` | Job id, supplier task id and the supplier's failure code. For the message itself, open that task in the supplier's dashboard |
| `[<supplier>-webhook] ... re-read failed` | Job id, supplier task id, then the same three values as the first line |

### Settle rule

Check the supplier dashboard first. For Crun, use the Logs page in its
dashboard. Then follow the one case that fits:

1. **Exactly one supplier task fits by time, model and content, and it is not
   linked to another Veyrnox job.** Check the link first. Any row here means
   that the task is taken: use case 2.

   <!-- sql:task-links -->
   ```sql
   WITH task AS (SELECT '<supplier task id>'::text AS id)
   SELECT l.job_id, l.saved_in
     FROM task JOIN (
          SELECT id AS job_id, provider_job_id, 'jobs' AS saved_in FROM public.jobs
          UNION ALL SELECT job_id, provider_job_id, 'crun_dispatch' FROM public.crun_dispatch
          UNION ALL SELECT job_id, provider_job_id, 'music_video_dispatch' FROM public.music_video_dispatch
          UNION ALL SELECT job_id, provider_job_id, 'fal_dispatch' FROM public.fal_dispatch
          UNION ALL SELECT job_id, provider_job_id, 'job_steps' FROM public.job_steps
          UNION ALL SELECT job_id, supplier_job_id, 'job_attempts' FROM public.job_attempts
     ) l ON l.provider_job_id = task.id;
   ```

   No row: attach it. With service-role access, record the acceptance and the
   real supplier handle:

   ```sql
   select public.reconcile_provider_submit_unknown(
     '<job uuid>', 'ACCEPTED', '<supplier task id>'
   );
   ```

2. **None fits, more than one fits, or you are not sure.** A taken task counts
   as none. Never attach one: it could be another person's work. Wait until at
   least 15 minutes after the reply was lost, because a task can show up late.
   This function does not check the time for you. Then refund the held debit
   once, and note that Veyrnox pays the supplier for any task it did run:

   ```sql
   select public.reconcile_provider_submit_unknown(
     '<job uuid>', 'REJECTED', null
   );
   ```

3. **A direct job:** one without a send record of its own, such as a sound
   effect. Case 1 applies. Do not refund it by hand under case 2: hold it until
   the automatic refund below is live, which then refunds it.
4. **A song or a video shot** has its own settle function. The same rules and
   the same 15 minutes apply. For a song follow
   `docs/runbooks/crun-suno-music-activation.md`. For a video shot:

   <!-- sql:video-shot -->
   ```sql
   SELECT state, attempt_token, resolved_at AS unknown_since
     FROM public.music_video_dispatch WHERE job_id = '<job uuid>';
   ```

   ```sql
   -- found and not taken
   SELECT public.reconcile_music_video_dispatch_unknown('<job uuid>', '<attempt token>', 'ACCEPTED', '<supplier task id>');
   -- otherwise: refund once
   SELECT public.reconcile_music_video_dispatch_unknown('<job uuid>', '<attempt token>', 'REJECTED', NULL);
   ```

   Both functions answer `UNKNOWN_TOO_YOUNG` to a refund in the first 10 minutes.
5. **No settle function covers the job,** for example the final join of a music
   video. Change nothing: hold it and escalate.

The general function refuses jobs that are not still ambiguous, not still
debited, or not backed by a spend reservation. It accepts any supplier, Crun
included, and uses the supplier of the last attempt. It refuses video shots and
the final join with `MUSIC_VIDEO_RECONCILE_REQUIRED`.

## Jobs that settle by themselves

Migration `0688_unknown_submit_settle.sql` ([ADR-0401](../adr/0401-unknown-submit-settle.md))
adds `settle_unknown_submits()`. When its switch is on, a job whose supplier
reply was lost is refunded once after a waiting time. The customer keeps the
refund even if the supplier ran the job. Music video, lip sync, speech analysis,
chat and editor jobs are never settled here: they have their own flow.

Some jobs wait for a person instead. Only the database owner can do the steps
below; no API role can.

### A job waits for staff

1. Open the security list in the admin area and take the account from the alert.
2. Find its jobs. `cost` is what the supplier may bill, in dollars.
   `release_key` is new in each list and is used in step 5:

<!-- sql:held-jobs -->
```sql
SELECT w.job_id, w.user_id, r.provider, j.model_id, j.created_at, w.start_at AS unknown_since,
       j.credits, r.estimated_cost_microusd / 1000000.0 AS cost, w.kind,
       CASE WHEN w.staff_hold_at IS NOT NULL THEN 'held' ELSE 'failed' END AS why,
       gen_random_uuid() AS release_key
  FROM private.unknown_submit_jobs w
  JOIN public.jobs j ON j.id = w.job_id
  LEFT JOIN LATERAL (
       SELECT s.provider, s.estimated_cost_microusd FROM public.provider_spend_reservations s
        WHERE s.user_id = j.user_id AND (s.effect_key = j.idempotency_key
              OR starts_with(s.effect_key, j.idempotency_key || ':a'))
        ORDER BY s.admitted_at DESC LIMIT 1) r ON true
 WHERE w.staff_hold_at IS NOT NULL OR w.failures >= 5
 ORDER BY w.user_id, j.created_at;
```

3. Look for the task in the supplier's own history and follow the settle rule
   above.
4. **Exactly one fits and it is not taken:** attach it as in case 1. For music
   use the music runbook. The job continues and leaves this list.
5. **Anything else:** release it, instead of a refund by hand. Give your short work name, not an email address,
   and one of `not_found_at_supplier`, `supplier_confirmed_not_run` or
   `approved_exception`. Copy the job and its `release_key` from the same row
   of the list, and save the finished command before you run it:

   <!-- sql:release -->
   ```sql
   SELECT public.release_unknown_submit('<job uuid>', '<work name>', 'not_found_at_supplier', '<release key>');
   ```

   No answer, or not sure that it arrived: run the same saved command again. It
   gives the first answer and changes nothing more. `{"ok": true}` can then be
   an old answer, so always do step 6. Never write `gen_random_uuid()` in the
   command: each repeat would be a new release. A job that is held again needs a
   new decision, and a new key from a new list.

   | Answer | What to do |
   | --- | --- |
   | `IDEMPOTENCY_CONFLICT` | The key was used with another job, name or reason. Nothing changed. Make a new list and start again at step 3 |
   | `INVALID_IDEMPOTENCY_KEY` | The key is missing. Nothing changed. Take it from the list |
   | `NOT_WAITING_FOR_STAFF` or `JOB_NOT_FOUND` | Nothing to release. Make a new list |
   | `INVALID_STAFF` or `INVALID_REASON` | Nothing changed. Correct the name or the reason; the key is still free |

6. The next run refunds it, normally within two minutes. Check that the job is
   `REFUNDED` with one refund, then close the alert.
7. If the same account comes back, tell the Security Architect before you
   release more.

- Never change a job, a ledger entry or the limit by hand.
- A job with `why = failed` stopped after repeated errors. Find the cause
  first, then release it once.
- While the switch is off a release waits. The job stays held until the switch
  is on again.
- A waiting job blocks account deletion. If that customer asks to delete the
  account, decide the job first.

### Refunded fal jobs that still hold a place

We do not know whether fal runs these jobs, so each keeps its capacity place:

<!-- sql:fal-places -->
```sql
SELECT count(*) AS places
  FROM public.fal_capacity_reservations c
  JOIN public.jobs j ON j.id = c.job_id
 WHERE c.released_at IS NULL AND j.state = 'REFUNDED' AND j.error_code = 'provider_outcome_expired';
```

### Change a setting

Always give your work name. Every change is written to a private log.

```sql
UPDATE public.unknown_submit_policy SET enabled = false, updated_by = '<work name>';
```

Switching off works from the next run. A run in progress finishes its jobs.

### Remove it

Pause the staff alert first. This keeps two private records on purpose: the
settlements and the change log. Delete settlement rows by hand after 90 days,
because the daily cleanup is gone too. Refunds stay. `delete_user_job` and
`job_submitted` also stay as they are: both work without the rest.

<!-- sql:rollback -->
```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
UPDATE public.unknown_submit_policy SET enabled = false, updated_by = 'rollback-0688';
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RETURN; END IF;
    PERFORM cron.unschedule(jobname) FROM cron.job
      WHERE jobname IN ('veyrnox-settle-unknown-submits', 'veyrnox-prune-unknown-settlements');
END $$;
DROP FUNCTION public.unknown_jobs_status();
DROP FUNCTION public.settle_unknown_submits();
DROP FUNCTION public.release_unknown_submit(uuid, text, text, uuid);
DROP FUNCTION public.prune_unknown_submit_settlements();
DROP FUNCTION private.settle_one_unknown_submit(uuid, integer, integer);
DROP VIEW private.unknown_submit_jobs;
DROP FUNCTION private.unknown_submit_due(timestamptz, timestamptz, boolean, integer);
DROP FUNCTION private.unknown_submit_late(timestamptz, timestamptz, boolean, integer);
DROP INDEX public.jobs_unknown_submit_idx;
DROP TABLE public.unknown_submit_policy;
DROP TABLE public.unknown_submit_heartbeat;
DROP FUNCTION private.unknown_submit_policy_stamp();
DROP FUNCTION private.unknown_submit_policy_log();
NOTIFY pgrst, 'reload schema';
COMMIT;
```

## Storage, database and webhook error lines

These lines follow the same rule: our own ids, a fixed reason, and a status or
code, never an error's message or a service's reply (`lib/logReasons.js`):

| Log line | What it holds |
| --- | --- |
| `[<supplier>-webhook] R2 copy failed for` | Our job id, the supplier task id, then `source_fetch_failed`, `source_read_failed`, `source <status>`, `R2 PUT <status>` or one of our own copy checks. `unspecified` means a text that is not on our list |
| `R2 copy source fetch failed:` / `R2 copy source body read failed:` | The fixed reason and the error's name, for example `TypeError` or `AbortError` |
| `R2 PUT non-ok:` / `R2 DELETE non-ok:` / `R2 LIST non-ok:` | The HTTP status |
| `[<supplier>-webhook] state RPC failed:` / `completion failed:` / `processing failed:` | The job or delivery id, the error's name, our own database call, `status=`, `code=` (the Postgres or PostgREST code) and `ray=` |

Look up the code and ray in the database and Cloudflare logs for the full text.
