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

### List the jobs that wait

Read only. Run it before the switch goes on, and whenever you want to know what
the next run will do. It shows no account, prompt or file. No row means that no
job waits.

<!-- sql:waiting-jobs -->
```sql
WITH waiting AS (
    SELECT w.job_id, w.user_id, w.created_at, w.start_at, w.kind, w.released_at, p.batch_limit, p.daily_refund_limit,
           w.kind IN ('generic', 'fal', 'music') AS ours, w.staff_hold_at IS NOT NULL OR w.failures >= 5 AS staff,
           coalesce(w.next_try_at <= now(), true)
             AND private.unknown_submit_due(w.start_at, w.created_at, w.has_record, coalesce(p.hold_minutes, 15)) AS due
      FROM private.unknown_submit_jobs w LEFT JOIN public.unknown_submit_policy p ON true
), ranked AS (
    SELECT w.*, dense_rank() OVER (ORDER BY w.user_id) AS account_no,
           row_number() OVER (PARTITION BY w.ours AND NOT w.staff ORDER BY w.due DESC, w.start_at, w.job_id) AS turn,
           row_number() OVER (PARTITION BY w.user_id, w.ours AND NOT w.staff, w.released_at IS NULL
                              ORDER BY w.due DESC, w.start_at, w.job_id) AS account_turn,
           (SELECT count(*) FROM public.unknown_submit_settlements s WHERE s.user_id = w.user_id
               AND s.ended_by = 'auto' AND s.settled_at > now() - interval '24 hours') AS account_refunds
      FROM waiting w
), planned AS (
    SELECT r.*, r.ours AND NOT r.staff AND r.due AND r.turn <= coalesce(r.batch_limit, 5) AS first_run,
           CASE WHEN NOT r.ours THEN 'own flow'
                WHEN r.staff THEN 'waits for staff'
                WHEN r.released_at IS NULL AND r.account_refunds + r.account_turn > r.daily_refund_limit THEN 'hold for staff'
                ELSE 'refund' END AS outcome
      FROM ranked r
)
SELECT p.job_id, p.account_no, p.created_at, to_char(justify_hours(now() - p.start_at), 'FMDDD"d" HH24:MI') AS waiting_for,
       j.model_id AS product, p.kind, coalesce(r.provider, m.provider) AS supplier, j.credits,
       r.estimated_cost_microusd / 1000000.0 AS supplier_cost, p.first_run, p.outcome,
       coalesce(sum(j.credits) FILTER (WHERE p.outcome = 'refund') OVER (), 0) AS refund_total,
       coalesce(sum(j.credits) FILTER (WHERE p.outcome IN ('hold for staff', 'waits for staff')) OVER (), 0) AS staff_total
  FROM planned p
  JOIN public.jobs j ON j.id = p.job_id
  LEFT JOIN public.model_catalog m ON m.id = j.model_id
  LEFT JOIN LATERAL (
       SELECT s.provider, s.estimated_cost_microusd FROM public.provider_spend_reservations s
        WHERE s.user_id = j.user_id AND (s.effect_key = j.idempotency_key
              OR starts_with(s.effect_key, j.idempotency_key || ':a'))
        ORDER BY s.admitted_at DESC LIMIT 1) r ON true
 ORDER BY p.first_run DESC, p.start_at, p.job_id;
```

- `waiting_for` counts from the lost reply. `supplier_cost` is what the
  supplier may bill, in dollars; empty means that no reservation was found.
- `account_no` only shows which jobs belong to one customer. It changes between
  runs.
- `first_run`: the first run after switch-on takes this job.
- `outcome`: `refund` (refunded by itself, also if its waiting time is not over
  yet), `hold for staff` (the customer is over the limit), `waits for staff`
  (held or stopped already) or `own flow` (never settled here).
- `refund_total` is the sum in credits of every `refund` row. `staff_total` is
  the sum that staff must decide. A free use counts as 0 credits.

### Check the refunds

Read only. Every refund of the last 24 hours, with one line for each job:

<!-- sql:run-check -->
```sql
SELECT s.job_id, s.settled_at, s.ended_by, j.state::text, j.credits,
       CASE WHEN j.state = 'REFUNDED' AND l.entries = (j.credits > 0)::integer AND l.credits = j.credits
             AND NOT EXISTS (SELECT 1 FROM public.reconcile_balances() b WHERE b.user_id = s.user_id)
            THEN 'ok' ELSE 'stop and check' END AS result
  FROM public.unknown_submit_settlements s
  JOIN public.jobs j ON j.id = s.job_id
  CROSS JOIN LATERAL (
       SELECT count(*) AS entries, coalesce(sum(e.delta), 0) AS credits FROM public.ledger_entries e
        WHERE e.job_id = s.job_id AND e.delta > 0 AND e.reason LIKE 'refund:%') l
 WHERE s.settled_at > now() - interval '24 hours'
 ORDER BY s.settled_at, s.job_id;
```

`ok` means: the job is refunded, with one refund of the full amount, and the
balance of that customer matches the credit history. `stop and check` needs a
person before anything else is refunded.

### Switch it on

Do the steps in this order. A proof that is missing stops the work.

1. **Before the merge (P1).** QA, Security and the release decision are recorded
   for exactly the commit that is merged, and all checks are green on it.
2. **Before the migration (P2, P3).** Every open migration with a lower number
   is applied or dropped, because the apply tool stops at a lower waiting
   number. The sizes of `jobs` and `users` and the Postgres version are known
   from an approved read-only check. The migration stops new orders and new
   sign-ups until it is done, so choose a quiet moment. If another statement
   keeps a table busy for more than 5 seconds, it gives up with a lock timeout
   and changes nothing. Try again at a quieter time.
3. **After the migration, switch still off (P4).** First on staging, then on
   production:

   <!-- sql:schedule-check -->
   ```sql
   SELECT (SELECT count(*) FROM cron.job WHERE jobname = 'veyrnox-settle-unknown-submits' AND schedule = '*/2 * * * *') AS settle_jobs,
          (SELECT count(*) FROM cron.job WHERE jobname = 'veyrnox-prune-unknown-settlements' AND schedule = '41 3 * * *') AS cleanup_jobs,
          (SELECT now() - beat_at < interval '5 minutes' FROM public.unknown_submit_heartbeat) AS running,
          (SELECT enabled FROM public.unknown_submit_policy) AS switched_on, public.unknown_jobs_status() AS status;
   ```

   Wait five minutes first. Right is `1`, `1`, `true`, `false` and a status of
   `ok` or `warn` with `settle_off`. Run it again after five minutes: `running`
   must stay `true`. Without the scheduler the migration gives no error, so do
   not skip this. If `excluded_waiting` or another word appears, clear that
   first.
4. **On staging, switched on (P5).** A real scheduled run refunds a test job
   once, and the app shows it. A sixth job of one account within 24 hours is
   held and raises an alert; after the staff release it is refunded once.
   Browser and server roles cannot call the settle function.
5. **The staff alert works (P6).** It reads `unknown_jobs_status()`, and a test
   alert has reached a named person.
6. **The list (P7).** With approval for this read, run the list above on
   production. Look up each job at its supplier and follow the settle rule. A
   job with exactly one fitting task is attached first and leaves the list.
   Check the `outcome` of each job that a customer is waiting for: an `own flow`
   job is not helped by the switch. Read back the live supplier spend limits.
7. **The owner agrees (P8).** Run the list again and show it: number of jobs,
   `refund_total` and `staff_total`. **The first runs also refund every old
   waiting order, however old it is,** 5 jobs in each run, one run every two
   minutes. 30 old jobs take about 12 minutes. There is no exception for a
   single job: if one must not be refunded, leave the switch off.
8. **Fal (P10).** Before fal admission is opened, no refunded fal job may hold a
   place without a decision. See the section on fal below.
9. **Tell the staff what they will see.** While the old orders are worked
   through, the status says **`critical` with `overdue`**. That is expected and
   is not an incident. It ends when the list has no old `refund` row left.
10. **Switch on,** on the same day as the list, with the batch at 5:

    ```sql
    UPDATE public.unknown_submit_policy SET enabled = true, batch_limit = 5, updated_by = '<work name>';
    ```

11. **Check the first run (P9),** after about two minutes, with "Check the
    refunds" above. Its jobs must be the `first_run` jobs of the list with the
    outcome `refund`, and every `result` must be `ok`. Repeat it until the old orders are done. Only then
    may the batch be raised.

Switch off at once and find the cause when a `result` says `stop and check`, a
job was refunded that the list did not show as `refund`, the status says
`settle_stalled` or `settle_failed`, or `overdue` stays although the list has no
old `refund` row.

### Switch it off

1. Switch off:

   ```sql
   UPDATE public.unknown_submit_policy SET enabled = false, updated_by = '<work name>';
   ```

2. It works from the next run. A run in progress finishes its jobs, at most one
   batch. Wait two minutes and run the check of step 3 above: `switched_on` is
   `false`.
3. Run "Check the refunds" for the last ones. Refunds stay; never take one
   back by hand.
4. Waiting jobs stay as they are and nobody refunds them now. The status says
   `settle_off` while one is due. Tell the person who gets the staff alert.
5. To switch on again, start at step 6 above with a new list.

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
5. **Anything else:** release it, instead of a refund by hand. Give your short
   work name, not an email address, and one of `not_found_at_supplier`, `supplier_confirmed_not_run` or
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
   | `NOT_WAITING_FOR_STAFF` or `JOB_NOT_FOUND` | Nothing changed: the job is not on the list of step 2. It ended, was released already, continues at the supplier, or has its own flow. Make a new list |
   | `INVALID_STAFF` or `INVALID_REASON` | Nothing changed. Correct the name or the reason; the key is still free |

6. The next run refunds it, normally within two minutes. Run "Check the refunds"
   above: the job must be there with `REFUNDED` and `ok`. Then close the alert.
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

We do not know whether fal ran these jobs, so each keeps its capacity place. A
refund or the age of the job never frees it. When all places are held, new fal
orders are refused. Count them:

<!-- sql:fal-places -->
```sql
SELECT count(*) AS places
  FROM public.fal_capacity_reservations c
  JOIN public.jobs j ON j.id = c.job_id
 WHERE c.released_at IS NULL AND j.state = 'REFUNDED' AND j.error_code = 'provider_outcome_expired';
```

Free a place only with proof from fal that the job never ran there:

1. List the jobs:

   <!-- sql:fal-place-list -->
   ```sql
   SELECT d.job_id, d.endpoint, d.started_at AS sent_at, d.resolved_at AS unknown_since, d.provider_job_id,
          CASE WHEN d.state = 'UNKNOWN' THEN 'look it up at fal' ELSE 'fal ran it: keep the place' END AS next_step
     FROM public.fal_dispatch d
     JOIN public.jobs j ON j.id = d.job_id
     LEFT JOIN public.fal_capacity_reservations c ON c.job_id = d.job_id
    WHERE d.state IN ('UNKNOWN', 'ACCEPTED') AND c.released_at IS NULL
      AND j.state = 'REFUNDED' AND j.error_code = 'provider_outcome_expired'
    ORDER BY d.created_at;
   ```

2. Open the request history of our fal account and look at the model in
   `endpoint` around `sent_at`.
3. **The history covers that time and holds no request that fits:** the job
   never ran. Record that. The statement refuses any job that is not refunded:

   <!-- sql:fal-place-free -->
   ```sql
   SELECT d.job_id, public.record_fal_dispatch(d.job_id, d.attempt_token, 'REJECTED', NULL) AS answer
     FROM public.fal_dispatch d
     JOIN public.jobs j ON j.id = d.job_id
    WHERE d.job_id = '<job uuid>' AND d.state = 'UNKNOWN'
      AND j.state = 'REFUNDED' AND j.error_code = 'provider_outcome_expired';
   ```

   One row with `"ok": true` is right. Then free the place. It answers with the
   number of places freed. The customer gets no second refund:

   ```sql
   SELECT public.release_fal_capacity();
   ```

4. **A request fits, is still running, or you are not sure:** keep the place and
   escalate. There is no staff step yet for a refunded job that fal did run. Do
   not record it as rejected, and never change the place by hand.
5. Run the list again. Write the job, the date, what fal showed and your work
   name in the incident note, because this step has no log of its own.

### Change a setting

Always give your work name. Every change is written to a private log.

```sql
UPDATE public.unknown_submit_policy SET hold_minutes = 20, updated_by = '<work name>';
```

Without a name the change is logged under the last one. The log also keeps the
database user.

### Remove it

Pause the staff alert first. This keeps two private records on purpose: the
settlements and the change log. Delete settlement rows by hand after 90 days,
because the daily cleanup is gone too. Refunds stay. `delete_user_job` and
`job_submitted` also stay as they are: both work without the rest.

The apply tool still sees 0688 as applied after this. To install it again, write
a new migration with a new number and a new name.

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
