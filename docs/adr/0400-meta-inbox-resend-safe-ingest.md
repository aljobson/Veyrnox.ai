# ADR-0400: Meta inbox resend-safe ingest

Status: Accepted (build), staging release gates open
Date: 2026-12-11

## Context

Meta sends up to 1,000 inbox events in one webhook POST and resends a delivery that does not get a 200 for up to
36 hours. Messenger stops sending after about 1 hour of failures. The route saved one event per database call, so a
large delivery ran out of time, got no 200 and was resent from the start: resends never made progress and messages
could be lost at the cut-off. A body over 1 MiB was refused with 413 at the edge.

## Decision

1. **Batched, resend-safe save (migration 0676).** `ingest_social_inbox_events(p_events JSONB, p_budget_ms INTEGER
   DEFAULT 1200)` takes 1 to 400 events per call. A message that is already stored is reported (`idempotent: true`, with the first `message_id`)
   and not rewritten, so a resend advances. `evaluate_social_inbox_workflows_many(p_items JSONB, p_budget_ms
   INTEGER DEFAULT 1200)` (1 to 100 items) checks reply suggestions once per message, recorded in `social_inbox_workflow_checks`. Expired or errored accounts answer
   `ACCOUNT_INACTIVE`. Both functions are `SECURITY DEFINER`, `search_path = ''`, `lock_timeout 250ms` (50 ms for
   later threads in the same save call, after the first one was busy), and executable by `service_role` only. After `p_budget_ms` (50 to 1,500) the call takes no new event, answers `DEFERRED` for the
   rest and commits, so every call that ends saves something (N4). An event that waits too long for a lock answers
   `BUSY`, with every later event of that thread; other threads go on (N4-a). The file drops the one-argument draft
   of both functions, which only staging ever had. 0299's `ingest_social_inbox_event` and 0320's `evaluate_social_inbox_workflows` are not
   changed, so an older Worker keeps working during rollout.
2. **Route (`app/api/webhook/social/meta/route.js`).** Events are grouped by thread, ordered by time, packed 25 per
   call, then 50, then 100 (400 while everything is already stored), 5 calls in parallel, with one thread's chunks in
   order. All times count from the arrival time `worker.js` takes first (N5): body read by 2 s, work done by 3 s,
   answer by 4.3 s including the delivery log (Meta allows 5 s). A database call gets at most 1.4 s and the Worker
   waits 0.6 s longer than that. Answers: 200 (with warnings), or 503 `inbox_retry`, `inbox_partial`, `suggestion_retry`,
   `inbox_busy`.
   - Permanent codes (HTTP 400: `22P05`, `22021`, `22P02`, `22007`, `22008`, `PGRST102`, and `INVALID_EVENT`) halve
     the chunk; a single bad event gets one placeholder retry with an empty body, then counts as rejected.
   - `23502`, `23514`, `22003`, `P0001` also halve the chunk; a single event is marked for resend and the chain
     continues (N2).
   - `40P01`, `40001`, `55P03`, 5xx and no answer stop the chain and answer 503.
3. **Body cap and memory (N1, N1-M, N1-e1).** 8 MiB for `POST /api/webhook/social/meta` only; every other method
   and webhook keeps 1 MiB. A POST without a well-formed `sha256=<64 lower-case hex>` signature is refused 401 before a byte is
   read, at the edge and in the route. `worker.js` calls the route itself, so OpenNext never sees this POST and the
   route reads the body once. Reason: OpenNext reads a request body before any route runs, without a size or time
   limit, so a limit inside the route comes too late. **Confirmed on 2026-12-12 by local runtime test T1:** a stalled
   POST got no answer within 15 s and never reached the route.
   Another spelling of the path (slash, case, encoding) is refused 404 unread. Bodies over 1 MiB reserve their
   declared size, or the full 8 MiB when there is no `Content-Length`, against a 16 MiB per-isolate budget; when full,
   503 `inbox_busy`, and Meta resends. A client that disconnects while its body is being read gives its reservation back
   at once: the bytes are dropped first. After the read the bytes are in use, so only the end of the request gives it
   back. A reservation also ends by itself after 10 s, because a disconnect can end the request before that release runs.
4. **Edge refusal note (N1-e2).** `worker.js` calls `noteMetaEdgeRefusal({ ctx, env })` when the limiter returns
   `refusedSignature`. Every refusal writes a content-free `meta_inbox.refused` log line; at most one delivery row per
   10 s per isolate goes to `ctx.waitUntil`, never awaited, so SEC-001 still sees a trickle.
5. **Rollout order:** apply 0676 first, then deploy the Worker. A Worker without 0676 answers 503 `inbox_retry`
   (PGRST202) and Meta resends. On staging, which has the one-argument draft, apply the changed 0676 again, deploy the
   new Worker at once, then check that each function exists once and that only `service_role` can run it.

## Known limits

- **Staging budget and peak (S4): to be filled in after staging.** Measured staging per-event cost, the 1,000-event
  timing, and the Worker memory peak under the N1-S burst go here.
- **A batch over 8 MiB is lost.** It gets 413 and Meta stops resending it in the end. 1,000 ordinary messages are under
  1.5 MiB. It takes about 690 messages of the longest length, every character escaped, in one batch to pass 8 MiB.
  Every 413 raises alert A4. Avoiding it needs raw customer messages kept in storage, or more memory per isolate.
  **Accepted as Low by Paul (CTO) on 2026-12-12, on one condition:** alert A4 works before production. That means it
  was fired once on staging and received by the named responder, the owner. Reopen this if staging or production shows
  real batches near 8 MiB.
- **Alert A4 does not prove that Meta sent the post.** The 413 comes before the signature is checked (runbook step 5).
- **Progress** does not rely on Postgres finishing a call after the Worker gives up: the call ends by its own budget.
  It does rely on one event taking less than about 0.6 s and on a thread lock being free within 250 ms
  (50 ms after another thread in the same call was busy). With about 20 or more locked threads (fewer under heavy load)
  at the front of one batch, the free ones can wait for several resends.
- **Account active in two brands:** the newest `connected_at` wins, the same rule as 0299. Reconnecting does not
  update `connected_at` (0298); fixing that is a separate ticket.
- **Messenger cut-off:** after about 1 hour of failed deliveries Messenger stops sending and does not resend that
  gap. The owner accepted this risk in writing and is the named alert responder (runbook).
- One long thread of 1,000 events at 25 ms each needs about 14 deliveries (29 when each call takes 300 ms to travel),
  measured on PGlite. It finishes before the Messenger cut-off only if Meta resends about every 4 minutes (2 minutes)
  on average. Meta does not publish its resend times.
- Two fake posts can hold the large-body budget for up to 2 s at a time, and can repeat it. A disconnect during the
  upload gives the budget back at once. A disconnect after a complete upload can hold it for up to 10 s, until the
  reservation ends by itself. The edge rate limit does not bound this: it takes far fewer posts than the limit allows.
  Bodies of 1 MiB or less are not affected. Alert A1 (`inbox_busy`) watches it.
- Messages sent while an account is expired or errored are not stored and are not recovered by resends after the
  brand reconnects (alert A3).

## Consequences

- Alerts A1 to A7 and the runbook `docs/runbooks/meta-inbox-webhook.md` cover resends, rejected events, inactive
  accounts, oversized bodies, edge refusals and signature spikes.
- Rollback is a Worker rollback; 0676 stays: the previous production Worker uses only the 0299 and 0320 functions.

## Amendment 1 (2026-12-26): the account's own comments

Meta also sends the comments the connected account writes. Instagram ones were stored as a new customer's message, so a reply sent
from Publish came back as an unread conversation with a suggested reply.

- A comment whose `from.id` is the account's own id is stored as the outbound reply in the conversation named by `parent_id`, through
  `ingest_social_inbox_own_comment` (migration 0762). It matches the reply Publish already saved by its message id, or by its text
  when Meta's copy arrives first, so nothing is stored twice.
- It creates no contact, unread count or suggested reply. If it answers no stored conversation it is dropped.
