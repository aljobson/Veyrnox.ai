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

1. **Exactly one supplier task fits by time, model and content.** Attach it.
   With service-role access, record the acceptance and the real supplier handle:

   ```sql
   select public.reconcile_provider_submit_unknown(
     '<job uuid>', 'ACCEPTED', '<supplier task id>'
   );
   ```

2. **None fits, more than one fits, or you are not sure.** Never attach one: it
   could be another person's work. Refund the held debit once through the settle
   function, and note that Veyrnox pays the supplier for any task it did run:

   ```sql
   select public.reconcile_provider_submit_unknown(
     '<job uuid>', 'REJECTED', null
   );
   ```

3. **No settle function covers the job,** for example a direct job such as a
   sound effect that the function refuses. Change nothing: hold it and escalate.

The RPC refuses jobs that are not still ambiguous, not still debited, or not
backed by a spend reservation. It accepts any supplier, Crun included, and uses
the supplier of the last attempt. Crun music uses its own dispatch record:
follow `docs/runbooks/crun-suno-music-activation.md` for it. Music video jobs
are refused here with `MUSIC_VIDEO_RECONCILE_REQUIRED`.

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
