# Meta inbox webhook runbook (ADR-0400)

**Named responder:** the owner (named in the C2 build decision, 2026-12-11)
**Owner's written risk acceptance (cut-off and placeholder risk):** accepted in writing in the C2 build decision, 2026-12-11

Source signals: one `meta_inbox.result` log line per unclean delivery, one `webhook_deliveries` row per delivery
(source `meta-inbox`, error field set to the answer code), and one `meta_inbox.refused` log line per edge refusal.
Edge 429 and 503 happen before the route, so they show only in Worker logs as `[api-edge]` lines.

## Alerts

| Alert | Fires when | Severity | Text |
|---|---|---|---|
| A1 Inbox resends | `inbox_retry`, `inbox_partial` or `inbox_busy` answers for 10 minutes in a row | high | "Meta inbox deliveries have failed or run out of time for 10 minutes. Messages are not lost yet; Meta resends for up to 36 hours, but Messenger stops sending after about 1 hour of failures. Follow runbook step 1." |
| A2 Rejected event | any `warn:events_rejected` or `warn:events_placeholder` | medium | "A Meta inbox event could not be stored as sent. A placeholder may show instead. Follow runbook step 3." |
| A3 Inactive account | any `warn:account_inactive` | medium | "Meta sent messages for an expired or errored account; they were not stored. Ask the brand to reconnect. Runbook step 4." |
| A4 Body too large | any 413 on this route | high | "A Meta delivery was larger than 16 MiB and refused. Meta will keep resending it. Runbook step 5." |
| A5 Edge refusals | any edge 429 or 503 on `/api/webhook/social/meta` | high | "The edge refused Meta deliveries (rate limit or outage). Runbook step 6." |
| A6 Suggestion trouble (optional) | `suggestion_retry` for 10 min or any `warn:suggestion_failed` | low | "Reply suggestions are failing; messages are stored. Runbook step 7." |
| A7 Signature spike | more than 20 `meta_inbox.refused` log lines in 5 minutes (Workers log alert), or SEC-001 for source `meta-inbox` | high | "Many unsigned or wrongly signed posts reached the Meta inbox webhook. They were refused before reading. If it continues, check the edge rate limit and whether the Meta app secret was rotated without updating `META_WEBHOOK_APP_SECRET`. Runbook step 9." |

Recommended wiring: Cloudflare Workers log alerts on the lines above (covers A1 to A7, including edge lines).

## Steps

1. **A1 resends for 10 minutes.** Check the latest `meta_inbox.result` lines for `code`. If it is a database code
   (40P01, 55P03, 5xx, PGRST000), check the database status first. If it is `budget`, the database is slow: check
   database load. If it is `PGRST202`, migration 0676 is missing: apply it. `inbox_busy`: the isolate is holding
   40 MiB of large Meta bodies. Usually a burst of oversized posts; if signatures are wrong too, see step 9. Do not
   turn off the `inbox` flag; that drops messages.
2. **Emergency lever.** If suggestions are the slow part (`suggestion_retry` or `inbox_partial` with saves
   complete), turn off `inboxWorkflows` (`PUBLISH_RUNTIME_FLAGS` in wrangler.jsonc). Messages keep being stored.
   Never turn off `inbox`.
3. **A2 rejected or placeholder.** The log line has counts only, no content. Find the delivery row, then the thread
   with an empty-bodied message. Tell the brand a message arrived that could not be shown and ask them to read it in
   the Meta app.
4. **A3 inactive account.** Ask the brand to reconnect the account. Messages sent while inactive are not recovered
   by Meta resends after reconnecting.
5. **A4 body too large.** Collect the size from the 413 log line and raise it with engineering; the cap is
   `META_INBOX_BODY_LIMIT` in `lib/requestBodyLimit.js`.
6. **A5 edge refusals.** Check the edge rate limit (1,200 per minute per address) and any outage. Meta resends.
7. **After any episode longer than 30 minutes (owner-only, needs Meta access).** In the Meta App dashboard, open
   Webhooks and check for errors or a disabled subscription. For each affected Facebook Page or Instagram account,
   check that the app is still subscribed; if not, resubscribe with `POST /{page-id}/subscribed_apps` and the same
   `subscribed_fields` as before. Messages Meta stopped sending during the gap are not resent; tell affected brands.
8. **Rollback.** Roll the Worker back to the previous version. Leave 0676 in place (it only adds; the old Worker
   ignores it).
9. **A7 signature spike.** If all refusals are well-formed but wrong, first check that `META_WEBHOOK_APP_SECRET`
   matches the Meta app (a rotated secret looks like an attack and drops real messages: Meta resends for 36 hours).
   Otherwise it is noise: the edge rate limit (1,200 per minute per address) bounds it. Lower the cap to 8 MiB (N1
   fallback) if Worker memory errors appear.
