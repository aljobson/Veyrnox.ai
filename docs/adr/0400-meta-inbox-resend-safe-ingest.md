# ADR-0400: Meta inbox resend-safe ingest

Status: Accepted (build), staging release gates open
Date: 2026-12-11

## Context

Meta sends up to 1,000 inbox events in one webhook POST and resends a delivery that does not get a 200 for up to
36 hours. Messenger stops sending after about 1 hour of failures. The route saved one event per database call, so a
large delivery ran out of time, got no 200 and was resent from the start: resends never made progress and messages
could be lost at the cut-off. A body over 1 MiB was refused with 413 at the edge.

## Decision

1. **Batched, resend-safe save (migration 0676).** `ingest_social_inbox_events(p_events JSONB)` saves 1 to 100
   events per call. A message that is already stored is reported (`idempotent: true`, with the first `message_id`)
   and not rewritten, so a resend advances. `evaluate_social_inbox_workflows_many(p_items JSONB)` checks reply
   suggestions once per message, recorded in `social_inbox_workflow_checks`. Expired or errored accounts answer
   `ACCOUNT_INACTIVE`. Both functions are `SECURITY DEFINER`, `search_path = ''`, `lock_timeout 2s`, and executable
   by `service_role` only. 0299's `ingest_social_inbox_event` and 0320's `evaluate_social_inbox_workflows` are not
   changed, so an older Worker keeps working during rollout.
2. **Route (`app/api/webhook/social/meta/route.js`).** Events are grouped by thread, ordered by time, packed 100 per
   call, 5 calls in parallel, with one thread's chunks in order. Work budget 2.5 s, total 4.5 s including the
   delivery log. Answers: 200 (with warnings), or 503 `inbox_retry`, `inbox_partial`, `suggestion_retry`,
   `inbox_busy`.
   - Permanent codes (HTTP 400: `22P05`, `22021`, `22P02`, `22007`, `22008`, `PGRST102`, and `INVALID_EVENT`) halve
     the chunk; a single bad event gets one placeholder retry with an empty body, then counts as rejected.
   - `23502`, `23514`, `22003`, `P0001` also halve the chunk; a single event is marked for resend and the chain
     continues (N2).
   - `40P01`, `40001`, `55P03`, 5xx and no answer stop the chain and answer 503.
3. **Body cap and memory (N1, N1-M, N1-e1).** 16 MiB for `POST /api/webhook/social/meta` only; every other webhook
   keeps 1 MiB. A POST without a well-formed `sha256=<64 lower-case hex>` signature is refused 401 before a byte is
   read, at the edge and in the route. The edge passes the signed POST stream through unread; the route reads it
   once into one pre-sized buffer. Bodies over 1 MiB reserve their size against a 40 MiB per-isolate budget; when
   full, 503 `inbox_busy` unread, and Meta resends.
4. **Edge refusal note (N1-e2).** `worker.js` calls `noteMetaEdgeRefusal({ ctx, env })` when the limiter returns
   `refusedSignature`. Every refusal writes a content-free `meta_inbox.refused` log line; at most one delivery row per
   10 s per isolate goes to `ctx.waitUntil`, never awaited, so SEC-001 still sees a trickle.
5. **Rollout order:** apply 0676 first, then deploy the Worker. A Worker without 0676 answers 503 `inbox_retry`
   (PGRST202) and Meta resends; nothing is lost.

## Known limits

- **Staging budget and peak (S4): to be filled in after staging.** Measured staging per-event cost, the 1,000-event
  timing, and the Worker memory peak under the N1-S burst go here, with the budget value finally used:
  40 MiB, or the 24 MiB fallback, or the 8 MiB body cap fallback. If the 8 MiB cap is used, a full 1,000-event batch
  of the longest messages (about 13 MB) gets 413 and raises alert A4.
- **U2:** progress for a chunk slower than 2 s relies on Postgres finishing the call after the Worker gives up. If
  staging shows a rollback instead, progress relies only on chunks under 2 s; record the result here.
- **Account active in two brands:** the newest `connected_at` wins, the same rule as 0299. Reconnecting does not
  update `connected_at` (0298); fixing that is a separate ticket.
- **Messenger cut-off:** after about 1 hour of failed deliveries Messenger stops sending and does not resend that
  gap. The owner accepted this risk in writing and is the named alert responder (runbook).
- One long thread of 1,000 events can need up to 5 deliveries to finish.
- Messages sent while an account is expired or errored are not stored and are not recovered by resends after the
  brand reconnects (alert A3).

## Consequences

- Alerts A1 to A7 and the runbook `docs/runbooks/meta-inbox-webhook.md` cover resends, rejected events, inactive
  accounts, oversized bodies, edge refusals and signature spikes.
- Rollback is a Worker rollback; 0676 stays (it only adds).
