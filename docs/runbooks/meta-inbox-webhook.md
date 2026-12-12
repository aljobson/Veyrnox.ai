# Meta inbox webhook runbook (ADR-0400)

**Named responder:** the owner (named in the C2 build decision, 2026-12-11)
**Owner's written risk acceptance (cut-off and placeholder risk):** accepted in writing in the C2 build decision, 2026-12-11

Source signals: one `meta_inbox.result` log line per unclean delivery, one `webhook_deliveries` row per delivery
(source `meta-inbox`, error field set to the answer code), and one `meta_inbox.refused` log line per edge refusal.
Edge 429 and 503 happen before the route, so they show only in Worker logs as `[api-edge]` lines.

## Alerts

| Alert | Fires when | Severity | Text |
|---|---|---|---|
| A1 Inbox resends | `inbox_retry` or `inbox_partial` answers for 10 minutes in a row, or one or more `meta_inbox.busy` log lines in 15 minutes | high | "Meta inbox deliveries have failed or run out of time for 10 minutes. Messages are not lost yet; Meta resends for up to 36 hours, but Messenger stops sending after about 1 hour of failures. Follow runbook step 1." |
| A2 Rejected event | any `warn:events_rejected` or `warn:events_placeholder` | medium | "A Meta inbox event could not be stored as sent. A placeholder may show instead. Follow runbook step 3." |
| A3 Inactive account | any `warn:account_inactive` | medium | "Meta sent messages for an expired or errored account; they were not stored. Ask the brand to reconnect. Runbook step 4." |
| A4 Body too large | any 413 on this route; at most one notice per hour, with the count | high | "Posts larger than 8 MiB to the Meta inbox webhook were refused. The sender is not verified. If it was Meta, it resends for a while and then those messages are lost. Runbook step 5." |
| A5 Edge refusals | any edge 429 or 503 on `/api/webhook/social/meta` | high | "The edge refused Meta deliveries (rate limit or outage). Runbook step 6." |
| A6 Suggestion trouble (optional) | `suggestion_retry` for 10 min or any `warn:suggestion_failed` | low | "Reply suggestions are failing; messages are stored. Runbook step 2." |
| A7 Signature spike | more than 20 `meta_inbox.refused` log lines in 5 minutes (Workers log alert), or SEC-001 for source `meta-inbox` | high | "Many unsigned or wrongly signed posts reached the Meta inbox webhook. They were refused before reading. If it continues, check the edge rate limit and whether the Meta app secret was rotated without updating `META_WEBHOOK_APP_SECRET`. Runbook step 9." |

**Required before production: A1 and A4.** Each counts as working only after it was fired once on staging and the named
responder, the owner, received it. Date received: A1 not yet, A4 not yet.

- **A1** needs both signals: the error field of the `webhook_deliveries` rows (`inbox_busy` is also the log line `meta_inbox.busy`) and
  the `meta_inbox.result` log lines with `retry`, `partial`, `suggestion_partial` or code `internal` (the rows can be
  missing when the database is down).
- **A4** is a Cloudflare Workers log alert on `meta_inbox.too_large`, grouped as in the table.

Recommended wiring for the others: Cloudflare Workers log alerts on the lines above (edge lines included).

## Steps

1. **A1 resends for 10 minutes.** Check the latest `meta_inbox.result` lines for `code`. If it is a database code
   (40P01, 55P03, 5xx, PGRST000), check the database status first. `55P03` means that another database session holds
   conversation rows: find the oldest open transaction that blocks them. Ending a session on production needs the
   owner's approval. If it is `budget`, the database is slow: check database load. If it is `PGRST202`, migration 0676
   is missing: apply it. `inbox_busy` (log line `meta_inbox.busy`): the isolate is holding 16 MiB of large Meta bodies. Usually
   a burst of oversized posts; if signatures are wrong too, see step 9. Do not turn off the `inbox` flag; that drops
   messages.
2. **Emergency lever.** If suggestions are the slow part (`suggestion_retry` or `inbox_partial` with saves
   complete), turn off `inboxWorkflows` (`PUBLISH_RUNTIME_FLAGS` in wrangler.jsonc). Messages keep being stored.
   Never turn off `inbox`.
3. **A2 rejected or placeholder.** The log line has counts only, no content. Find the delivery row, then the thread
   with an empty-bodied message. Tell the brand a message arrived that could not be shown and ask them to read it in
   the Meta app.
4. **A3 inactive account.** Ask the brand to reconnect the account. Messages sent while inactive are not recovered
   by Meta resends after reconnecting.
5. **A4 body too large.** Anyone can cause this alert: the 413 is answered before the signature is checked, so a post
   with a made-up signature and a large size raises it too. **Do not treat the sender as Meta without other evidence**,
   such as a failed delivery at the same time in the Meta App dashboard, or a brand that misses messages.
   - Handle all `meta_inbox.too_large` log lines of one episode as one case. `declared` is the size the sender
     claimed, not a measured size; null means it gave none.
   - No other evidence: record it as noise. The edge rate limit (1,200 per minute per address) bounds it.
   - Evidence that it was Meta: messages are at risk. Raise it with engineering the same day. The cap is
     `META_INBOX_BODY_LIMIT` in `lib/requestBodyLimit.js`; do not raise it without a memory check.
6. **A5 edge refusals.** Check the edge rate limit (1,200 per minute per address) and any outage. Meta resends.
7. **After any episode longer than 30 minutes (owner-only, needs Meta access).** In the Meta App dashboard, open
   Webhooks and check for errors or a disabled subscription. For each affected Facebook Page or Instagram account,
   check that the app is still subscribed; if not, resubscribe with `POST /{page-id}/subscribed_apps` and the same
   `subscribed_fields` as before. Messages Meta stopped sending during the gap are not resent; tell affected brands.
8. **Rollback.** Roll the Worker back to the previous version. Leave 0676 in place (the previous production Worker does not use
   it).
9. **A7 signature spike.** If all refusals are well-formed but wrong, first check that `META_WEBHOOK_APP_SECRET`
   matches the Meta app (a rotated secret looks like an attack and drops real messages: Meta resends for 36 hours).
   Otherwise it is noise: the edge rate limit (1,200 per minute per address) bounds it. If Worker memory errors appear, lower
   `META_INBOX_BUDGET_BYTES` to 8 MiB.
