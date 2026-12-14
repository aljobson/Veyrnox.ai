# Refunded fal jobs that still hold a place

For staff with access to the production database. Migration 0693, [ADR-0402](../adr/0402-fal-ended-place.md).

fal may run only a few of our jobs at the same time. Each job holds one place.
When all places are held, new fal orders are refused. A refund or the age of the
job never frees a place. Only these do:

| Reason in the record | Who frees it | Proof |
|---|---|---|
| `STORED`, `REJECTED`, `NOT_SUBMITTED` | by itself | the result is saved, fal refused it, or it was never sent |
| `CALLBACK_ENDED` | by itself | fal sent us its signed final answer for exactly this request |
| `STAFF_CONFIRMED_ENDED` | staff, see below | fal's own history shows that this request ended |

"By itself" happens with the next fal order, or when staff run the normal
release. Nothing here changes credits, the job, or the daily count and cost.

## Count them

Read only. With approval for this read on production:

<!-- sql:fal-places -->
```sql
SELECT (SELECT count(*) FROM public.fal_capacity_reservations WHERE released_at IS NULL) AS held_places,
       (SELECT count(*) FROM public.fal_capacity_reservations c JOIN public.jobs j ON j.id = c.job_id
         WHERE c.released_at IS NULL AND j.state = 'REFUNDED') AS refunded_jobs,
       (SELECT count(*) FROM public.fal_capacity_reservations WHERE released_at IS NULL AND job_id IS NULL) AS places_without_job,
       (SELECT count(*) FROM public.fal_dispatch d JOIN public.jobs j ON j.id = d.job_id
         WHERE NOT EXISTS (SELECT 1 FROM public.fal_capacity_reservations c WHERE c.job_id = d.job_id)
           AND (d.state IN ('READY', 'STARTED', 'UNKNOWN')
                OR (d.state = 'ACCEPTED' AND NOT COALESCE(j.state = 'STORED' AND j.provider = 'fal'
                                                 AND j.provider_job_id = d.provider_job_id, false)))) AS orders_without_place;
```

`refunded_jobs` is the number of rows in the list below. `places_without_job`
and `orders_without_place` also count against the limit, but the steps below
cannot free them. **If one of these two is not 0, stop** and bring it to the
Database Architect.

## Free a place

1. List every refunded job that still holds a place, whatever the reason of its
   refund:

   <!-- sql:fal-place-list -->
   ```sql
   SELECT d.job_id, d.endpoint, to_char(d.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS "UTC"') AS sent_at,
          j.error_code, d.state AS send_state, d.provider_job_id AS request_id,
          CASE WHEN d.state IN ('REJECTED', 'CLOSED') OR (d.state = 'ACCEPTED' AND j.provider = 'fal'
                    AND j.provider_job_id = d.provider_job_id AND EXISTS (
                    SELECT 1 FROM public.webhook_events w
                     WHERE w.source = 'fal' AND w.external_id = d.provider_job_id AND w.processed_at IS NOT NULL
                       AND w.payload->>'status' IN ('OK', 'SUCCESS', 'completed', 'ERROR', 'failed')))
                    THEN 'run the normal release'
               WHEN d.state = 'ACCEPTED' THEN 'look up this request at fal'
               WHEN d.state = 'UNKNOWN' THEN 'find it at fal'
               ELSE 'wait two minutes' END AS next_step
     FROM public.fal_capacity_reservations c
     JOIN public.jobs j ON j.id = c.job_id
     JOIN public.fal_dispatch d ON d.job_id = c.job_id
    WHERE c.released_at IS NULL AND j.state = 'REFUNDED'
    ORDER BY c.created_at, d.job_id;
   ```

2. **`run the normal release`:** we have the proof already. It answers with the
   number of places freed, at most 25. Run the list again afterwards:

   ```sql
   SELECT public.release_fal_capacity();
   ```

   If a row with this step stays, stop and bring it to the Database Architect.
3. **`wait two minutes`:** the send record is not finished. Run the list again.
   If it stays, the fal recovery job is not working.
4. **`look up this request at fal`:** open the request history of our fal account
   and find exactly the `request_id`.
5. **`find it at fal`:** the reply was lost, so we have no id. Look at the model
   in `endpoint` around `sent_at`. Exactly one request must fit.

   `sent_at` is in UTC. Check the zone shown on fal's page and convert the time
   before you compare. If the page shows no zone, find a request there whose
   `sent_at` you know and compare the two times. If you are still not sure of the
   zone, there is no outcome: keep the place and escalate.
6. **Encode the id.** If you have a request id, also one from the list, follow
   [Encode a supplier id](provider-spend-guards.md#encode-a-supplier-id) first. Paste
   only the line that the script printed, without quotes, never the id itself. If
   the script refuses, stop and keep the place.

   Then check that no other job has the id. Read only, and it can take some
   seconds. Go on only if `answer` starts with `ok` and `request_id` is the id
   that you saw at fal:

   <!-- sql:fal-place-request -->
   ```sql
   SELECT c.request_id,
          CASE WHEN c.request_id !~ '^[A-Za-z0-9._-]{1,128}$' OR lower(c.request_id) IN ('null', 'none', c.job_id::text)
                    THEN 'stop: this is not a fal request id'
               WHEN o.job_ids IS NOT NULL THEN 'stop: it belongs to another job'
               ELSE 'ok: no other job has it' END AS answer,
          o.job_ids AS other_jobs
     FROM (SELECT '<job uuid>'::uuid AS job_id, <encoded id> AS request_id) c
    CROSS JOIN LATERAL (
          SELECT array_agg(DISTINCT s.job_id) AS job_ids
            FROM (SELECT id AS job_id, provider_job_id AS task FROM public.jobs
                  UNION ALL SELECT job_id, provider_job_id FROM public.crun_dispatch
                  UNION ALL SELECT job_id, provider_job_id FROM public.music_video_dispatch
                  UNION ALL SELECT job_id, provider_job_id FROM public.fal_dispatch
                  UNION ALL SELECT job_id, provider_job_id FROM public.job_steps
                  UNION ALL SELECT job_id, supplier_job_id FROM public.job_attempts) s
           WHERE s.task = c.request_id AND s.job_id <> c.job_id) o;
   ```

7. Decide the outcome from what fal shows:

   | fal shows | Outcome |
   |---|---|
   | that request finished | `completed` |
   | that request failed | `failed` |
   | that request was cancelled | `cancelled` |
   | the history covers that time and holds no request that fits, and there is no `request_id` | `never_ran` |
   | it is waiting or running, more than one fits, the history does not go back that far, or you are not sure | none: keep the place and escalate |

   "We cannot find it" alone is not proof.
8. Free it. Replace all four placeholders. `<work name>` is your short work name,
   not an email address:

   <!-- sql:fal-place-free -->
   ```sql
   SELECT public.release_ended_fal_place('<job uuid>', <encoded id>, '<outcome>', '<work name>') AS answer;
   ```

   | Outcome from step 7 | Write for `<encoded id>` | Write for `'<outcome>'` |
   |---|---|---|
   | `completed`, `failed` or `cancelled` | the same printed line as in step 6, **without quotes** | that word, in quotes |
   | `never_ran` | `NULL`, **without quotes** | `'never_ran'` |

   `never_ran` means that fal has no request, so there is no id to encode and no
   final status. Write `NULL` without quotes, and never together with `completed`,
   `failed` or `cancelled`. Never write an id here yourself: `'NULL'` in quotes,
   `'none'` or our job uuid with one of these three words is accepted and saved for
   ever as if it were a real fal request.

   A placeholder that is left in gives an error or an `INVALID_...` answer, and
   nothing changes.

   `"ok": true` means that the place is free and the log is written. The customer
   gets no second refund and no result. Any other answer changed nothing:

   | Answer | Meaning |
   |---|---|
   | `INVALID_STAFF`, `INVALID_OUTCOME`, `INVALID_REQUEST_ID` | a value is missing or has a wrong form; `never_ran` takes no request id |
   | `JOB_NOT_FOUND`, `NOT_REFUNDED` | wrong job, or it did not end with a refund |
   | `NO_HELD_PLACE` | the place is free already. After a lost answer, run step 9 first. A row there means that your first call worked. No row: run the list again |
   | `WRONG_SEND_STATE` | the normal release or the recovery job handles it |
   | `REQUEST_MISMATCH` | we know another request id for this job |
   | `REQUEST_TAKEN` | this request belongs to another job: stop and check |
   | `REQUEST_KNOWN` | `never_ran` is wrong, because we know a request id |

9. Read the saved record back before you do anything else. Read only:

   <!-- sql:fal-place-record -->
   ```sql
   SELECT l.job_id, l.actor AS work_name, l.reason AS outcome, COALESCE(d.provider_job_id, '(none)') AS request_id,
          d.state AS send_state, c.release_reason, c.released_at IS NOT NULL AS place_is_free,
          to_char(l.at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS "UTC"') AS saved_at
     FROM private.unknown_submit_change_log l
     JOIN public.fal_dispatch d ON d.job_id = l.job_id
     JOIN public.fal_capacity_reservations c ON c.job_id = l.job_id
    WHERE l.kind = 'fal_place' AND l.job_id = '<job uuid>'::uuid;
   ```

   It must show one row, with your work name, `place_is_free` true, and:

   | `outcome` | `request_id` | `send_state` | `release_reason` |
   |---|---|---|---|
   | `completed`, `failed` or `cancelled`, as you decided | the id that you saw at fal | `ACCEPTED` | `STAFF_CONFIRMED_ENDED` |
   | `never_ran` | `(none)` | `REJECTED` | `REJECTED` |

   No row means that nothing was saved. **If anything differs, or there is no row
   after `"ok": true`, stop.** Free no other place, do not try to correct it, and
   bring it to the Database Architect.
10. Run the list again. Never change a place or a send record by hand.
11. Check that no two jobs have the same fal request. Read only, and it must show
    no row:

    <!-- sql:fal-place-duplicates -->
    ```sql
    SELECT provider_job_id AS request_id, count(*) AS jobs, array_agg(job_id) AS job_ids
      FROM public.fal_dispatch WHERE provider_job_id IS NOT NULL
     GROUP BY 1 HAVING count(*) > 1;
    ```

    A late reply can save an id for one job after staff used it for another. Then
    a place may be free while its real request still runs. If a row shows, keep
    fal orders closed, or close them, and bring it to the Database Architect.

If a place was freed by mistake, close fal orders first, then check that request
at fal. A freed place is not taken back. One order more than allowed may run at
fal at the same time; the daily limits still hold.

## Before fal orders are opened

All of these, on record:

1. 0693 is applied, and the list above shows no row.
2. The security review of the staff function and of the callback rule is done.
3. `places_without_job` and `orders_without_place` are 0, or decided.
4. The owner has decided how long the private change log is kept. It also holds
   the fal request id.
5. The check for two jobs with the same fal request (step 11) shows no row. Run
   it again just before opening.

## Remove it

Close fal orders first. The wider list of reasons and the log entries stay,
because used rows need them. Places that were freed stay free. After this,
refunded jobs hold their places again and staff have no step for them.

The apply tool still sees 0693 as applied. To install it again, write a new
migration with a new number and a new name.

<!-- sql:fal-place-rollback -->
```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION public.release_ended_fal_place(uuid, text, text, text);
CREATE OR REPLACE FUNCTION public.release_fal_capacity(p_limit INTEGER DEFAULT 25)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count INTEGER;
BEGIN
    WITH eligible AS (
        SELECT r.job_id, CASE WHEN d.state = 'REJECTED' THEN 'REJECTED'
            WHEN d.state = 'CLOSED' THEN 'NOT_SUBMITTED' ELSE 'STORED' END AS reason
        FROM public.fal_capacity_reservations r
        JOIN public.fal_dispatch d ON d.job_id = r.job_id
        JOIN public.jobs j ON j.id = r.job_id
        WHERE r.released_at IS NULL AND (
            d.state = 'REJECTED'
            OR (d.state = 'CLOSED' AND d.attempt_token IS NULL)
            OR (d.state = 'ACCEPTED' AND j.state = 'STORED'
                AND d.provider_job_id IS NOT NULL AND j.provider = 'fal'
                AND j.provider_job_id = d.provider_job_id))
        ORDER BY r.created_at, r.job_id
        LIMIT GREATEST(1, LEAST(COALESCE(p_limit,25),25))
    )
    UPDATE public.fal_capacity_reservations r SET released_at = now(), release_reason = e.reason
    FROM eligible e WHERE r.job_id = e.job_id AND r.released_at IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
```
