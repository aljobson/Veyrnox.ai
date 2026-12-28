# ADR-0321 — Hourly server telemetry, default off

Status: accepted for implementation; owner privacy review pending.

The telemetry enable switch defaults off. The collector's disabled hot path is one cached boolean read, with no clock, parsing, new counter update, logging, fetch or waitUntil; observing off discards previously buffered counters. A control-plane trigger reads runtime switches in waitUntil with a rejection catch, using the exact S3 cache/in-flight promise and its single clock. All consumers together issue at most one successful read per isolate per 15 seconds; failures back off five seconds. This is a continuous steady control-plane cost under traffic: one runtime_switches read per active isolate per 15 seconds even when telemetry is off, because DB-only switches otherwise cannot be discovered. Idle isolates do not poll. A fresh shared cache skips the DB read and returns a resolved promise; there is no second read or additional telemetry polling timer. This is an explicit deviation from a literal “no activity whatsoever while off”: a cold isolate cannot discover a changed DB-only switch without a read. No visitor data enters that refresh and telemetry never awaits refresh or ingest on the request path. Kill-gated writes separately await that shared refresh for at most approximately 400 ms when expired, as documented in ADR-0319. The first cold request is not counted.

Enabled collection records successful HTML GET responses as views, excluding RSC/prefetch. Route counts include responses reaching the Worker hook; early transport redirects, showcase responses, rate-limit refusals, upstream cache hits and client-only navigation are excluded. Counts are not unique visitors or complete business analytics. Latency covers bounded-body/admission/handler execution, not the earlier Worker gates.

Only hourly aggregates leave the isolate: generated fixed route patterns (dynamic segments become :id; unknown becomes other), HTTP method/status class, capped latency sums/maxima, country from cf-ipcountry only, broad device class and a finite public referrer-host allowlist. Unknown referrers become other; no full referrer, query, URL, IP, cookie, user ID or UA string is stored. UA is classified in memory and immediately discarded. RPC validates exact shapes, finite dimensions, numbers and batches of at most 500. Unknown string path/route patterns collapse to other per row, so inventory/migration deployment skew does not discard an entire batch. Wrong types, empty/over-512-character patterns and invalid numeric bounds still reject the batch. An exact inventory/SQL allowlist test catches drift, excluding the generic /api/v1/:id* 404 catch-all that the collector never emits. Tables have forced RLS and no direct service-role grant. Admin reads require the respective role permission.

Counters are bounded at 500 tuples and overflow collapses to other. A response triggers a flush at most once per 60 seconds using waitUntil; there are no orphaned timers. The first enabled response can flush immediately. After a flush, another request at least 60 seconds later is required to send buffered counts. A transition to off observed at request start or finish clears pending counters; a queued batch also checks the cached switch before sending. An already dispatched batch cannot be recalled; the ingest RPC rechecks the DB switch. Idle isolates do not flush until another response; termination and failed batches can lose counts. Failed ingest logs one fixed message and drops that batch, without unsafe additive retries. The next ingest opportunistically removes rows older than 90 days; with collection disabled and no ingest calls, pruning waits until ingest resumes. Endpoint totals cover the current hour and previous 23 hours.

Reports suppress each hourly traffic dimension tuple with fewer than five views, and each hourly route/method/status tuple with fewer than five calls, before any grouping. Traffic daily totals and path/country/device/referrer summaries all apply the same rule, preventing totals from trivially exposing the withheld rows. Raw hourly aggregates remain restricted to internal service RPCs; admin readers receive only these reports. Counts therefore undercount even beyond sampling/loss. Low traffic, known visit times and repeated requests can still identify someone; this threshold is risk reduction, not k-anonymity or an anonymity guarantee. The owner-selected fix keeps suppression before aggregation to protect small cells. Traffic labels figures as views from cells with at least 5 views; Endpoints labels calls from cells with at least 5 calls. Both state “small cells hidden for privacy; totals undercount”, including views by day. These are sums of retained cells, not complete totals. Aggregate-first suppression was deliberately not adopted because it could reveal small cells through larger grouped totals.

This is a new visitor data flow. It is server-side only; no client beacon, cookie, new hostname or CSP change is introduced. No consent-banner change is claimed on that basis. The owner must confirm this conclusion and the retention wording with their privacy advice before enabling telemetry.

Proof: `adminTelemetry.test.mjs` covers disabled no-op, normalization, bounded aggregation, deferred flush, errors and SQL allowlist parity. The host runs `test-admin-panel-telemetry.mjs` for real aggregation, access, privacy, retention and replay.

## Amendment 1 — The privacy policy says so first (2026-12-26)

The owner chose to add wording to the public Privacy Policy before the switch is turned on. The policy now names the counts (b090, b091), their retention (b092) and the lawful basis, legitimate interests (b078), in all eleven languages. The mobile app carries the same text from its next build.

The wording says "may count", so it is true with the switch on or off.

"About 90 days" has to hold in both states too. Pruning ran only on ingest, so turning collection off would have kept stored rows. Migration 0757 adds `telemetry_retention_sweep()`, a daily cron job that deletes rows older than 90 days from both hourly tables whatever the switch says. Ingest still prunes as before. No API role can call the sweep. `scripts/test-telemetry-retention.mjs` proves it with collection off.

This amendment turns nothing on. Merging the wording is not the confirmation the decision above asks for: the owner still confirms the privacy conclusion when enabling the switch.

## Amendment 2 — The daily figure counts every stored view (2026-12-27)

With the switch on, a quiet site showed "Nothing recorded in this period" while views were being stored, because no hourly cell had reached five. The owner asked for the overall daily total to be shown.

This replaces one part of the decision above, that daily totals leave out the same cells as the breakdowns. From migration 0761:

- The daily figure is the sum of every stored view that day. A day with fewer than five views in all is left out.
- The page, country, device and referrer breakdowns keep their rule: an hourly cell under five views is left out before anything is added up.
- Every figure covers the same hours: whole UTC days, from the start of the first day in the window. The breakdowns used a rolling start before. With the old rolling start, two windows could be compared to work out what a single hour held.
- `small_hidden` says whether any cell in the window is under five views, so the page can say figures are hidden. It is a yes or no, not a count.

What this gives away: the daily figure minus a breakdown is the number of views that were left out. It does not say which page, country, device or referrer they had. Someone who refreshes the page through the day can see the current day's figure rise. Only an administrator with the `traffic` permission can read either. This is less protection than the first design. The owner decides whether to accept that by merging this amendment.

Endpoint totals keep the first design.

## Amendment 3 — Bots and everyone else are counted apart (2026-12-27)

On the first full morning most stored views came from bots, so one daily bar read as visitors. The owner asked for bots to be shown separately.

From migration 0765 each day has `bots` (device class `bot`) and `others` (every other device class):

- A part with 1 to 4 views that day is null, not a number. None is 0, so the page can tell "none" from "hidden".
- `views` adds up only the parts that are shown. If it kept the full sum, the total less the bots would give away a handful of visitors. This narrows amendment 2: the daily figure can now be up to 4 views short for a day with one hidden part. A day with both parts hidden comes back with `views` 0.
- The page, country, device and referrer breakdowns do not change.

What this gives away: for each day, whether a part had 1 to 4 views. The count itself stays hidden.

"Everyone else" is not a count of people. The class comes from words in the user agent, so a bot that calls itself a browser lands there, and so do the administrators' own visits.

## Amendment 4 — The lists leave bots out (2026-12-27)

The daily figure was split, but the page, country, device and referrer lists still counted bots, and showed almost nothing else. The owner asked for bots to be taken out of the lists too.

From migration 0766:

- The four lists count only cells whose device class is not `bot`. The daily figure still shows bots.
- The rule for small cells does not change: an hourly cell under five views is left out before anything is added up. On a quiet site the lists can be empty for days.
- `others_hidden` says whether a cell that is not a bot is under five views, so an empty list can say whether visits are hidden or there were none. It is a yes or no, not a count. `small_hidden` still covers every cell.

What this gives away: the daily "everyone else" figure minus a list is the number of views, not from bots, that the list left out. The device list already allowed that sum, because it showed bots on their own row. It does not say which page, country, device or referrer the views had.

## Amendment 5 — Counts are sent without waiting for a later visitor (2026-12-28)

Six test loads of a new page stored three views. Two parts of the first design lose counts on a quiet site, and the owner asked for them to be fixed:

- Buffered counts left only when another response arrived at least 60 seconds later. A server that went idle and was stopped first lost them.
- A server that had not read the switch yet counted nothing. Quiet traffic often lands on a new server.

This replaces the matching sentences above:

- The first response to add a count schedules one send 10 seconds later, in its own `waitUntil`. Counts from other responses in those 10 seconds join that batch. Each server sends at most about once per 10 seconds, up from once per 60. The wait plus the 8 second RPC timeout stays inside the 30 seconds Cloudflare allows after a response. The timer belongs to a request, so there are still no orphaned timers. If that request is cancelled, the next response after 30 seconds schedules a new send.
- When the switch has never been read, the response waits for that read in `waitUntil`, then counts the visit only if the switch is on. If it is off, or the read fails, nothing about the visit is read and nothing is kept.

What does not change: with the switch known to be off, the hot path is only cached checks in memory. Nothing on the request path waits. The fields stored, the retention, the caps and the small-cell rule are the same. Failed sends are dropped, not retried. Counts can still be lost when a server is stopped inside the 10 seconds, when a send fails, or when the switch cannot be read. Figures before this release are lower than the true number and are not corrected.
