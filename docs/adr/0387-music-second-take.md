# ADR-0387: an owner-only second Music take

Date: 2026-11-30.

Status: implemented, off by default; server slice 4a only.

The owner chose to keep Suno's second song as a free second take under the
same song. One quote still buys one track and incurs one debit (ADR-0379).
The extra is never charged or refunded. This slice provides playback only;
metered download is slice 4c, and web/mobile players are slice 4b. Sharing,
publishing and editing continue to use the original asset/version.

## Storage and recovery

Migration 0645 adds storage facts to ordinal 2 of `music_supplier_tracks`.
Numbered 0645 / ADR-0387 because 0636-0644 and ADR-0385/0386 were held by main
or open pull requests when it landed.

`MUSIC_RUNTIME_FLAGS.secondTake` (legacy override `MUSIC_SECOND_TAKE_ENABLED`)
is absent/off. No Worker binding or activation is added. While enabled,
storage costs one extra MP3 per song, capped at 40 MiB per take, plus the
bounded copy/read requests. No provider generation call is made. Only already
captured metadata less than 13 days old is eligible; there is no historical
backfill beyond that window.

The minute cron opts in after first-take settlement, with at most two copies
and ten additional subrequests (two claims, two reserves, two GETs, two PUTs,
two records), plus the one cleanup call below. Rows are claimed one at a time,
because a claim spends an attempt: before each claim at least 25 seconds of the
second-take budget must remain (claim, reserve and record at 8 seconds each,
plus 1 second of copy).

The budget ends 45 seconds after the tick's `event.scheduledTime`, so time spent
by the media sweep and first-take settlement earlier in the same tick counts
against it, and 15 seconds remain before the next minute tick. The 45 seconds is
our own budget, not a platform limit: Cloudflare documents a 15-minute wall-time
maximum for a Cron Trigger invocation, far above it. A claim therefore starts
only within 20 seconds of the scheduled time. A late or slow tick copies nothing
and spends no attempt; if ticks are slow for 13 days, a take is not copied. Each second-take copy enforces at most 30 seconds through the PUT
response body (`totalDeadline`). First-take copies do not ask for it: their
source fetch and body keep the 30-second deadline and the PUT keeps its own.
Check-on-read never opts in. Failures do not change settlement counters, job
state, billing or the first take. Audio copy and PUT diagnostics contain only
fixed codes, including exception and failed response-body paths; other
providers retain their diagnostics.

Before PUT, reserve the deterministic `crun/<task>/<url-hash>-take2.audio` key
under users → jobs → dispatch → supplier-row locks. A reservation lasts 20
minutes; replay does not extend it. A killed Worker or lost record leaves the
key tracked and retryable after backoff. Record adopts only the reserved key
before lease expiry; identical stored values replay without mutation.

Claims use `SKIP LOCKED`, exponential backoff, and at most eight attempts.
Removal is a separate RPC, `cleanup_music_second_takes`, called on every minute
tick whether `secondTake` is on or off and whether Crun is enabled, so turning
the flag off does not retain removed audio. A failed call, including a database
that does not have the function yet, logs the fixed code
`second_take_cleanup_failed` and affects no other task. It is not a recovery-health
task, so that log line is its only alarm.

Each call reads at most 100 referenced takes (hard cap 200) through the partial
index `music_second_take_cleanup_idx`, least recently checked first, and each
take at most once in 10 minutes. A take that is kept moves to the back, so held
takes cannot starve others. Removal normally follows within about 10 minutes;
above roughly 1,000 stored takes a full rotation is the take count divided by
100, in minutes.

Cleanup abandons expired/exhausted reservations only after their
upload lease ends. It queues the key and closes the reservation permanently.
The BEFORE DELETE trigger queues both stored and merely reserved keys,
including job/owner tombstones and cascades. All queue writes keep the later
`not_before`, at least lease deadline plus five minutes (0542/0546 pattern).
If the reservation has vanished, refusal conservatively queues with another
25-minute delay. Thus deletion → reaper → late PUT cannot consume the queue
before an in-flight upload lands, even if record is never called.

The reaper retains all 0624 protections and also refuses every referenced
take key, including pending reservations. Cleanup and adoption lock the same
supplier row: adoption first leaves a stored protected take; cleanup first
closes the reservation and adoption refuses. No reservation is recreated
once abandoned.

When the original job's `assets` rows are gone (for example after removal), the
take can never be served. Claim, reserve and record refuse a job with no asset
row. The same cleanup queues and clears a stored or reserved take of
such a job, unless the job has an unreleased evidence hold; a held take stays
referenced, so the reaper refuses it, until the hold is released. The queue
entry still waits out the upload lease. Cleanup takes only the supplier row
lock (`SKIP LOCKED`) and reads assets and holds without locks, so it adds no
lock order against takedown, capture or tombstones. Reserve and record read
assets after the users lock, which a takedown also takes.

Existing account-deletion and privacy-export classifications
already cover this table and require no change.

## Playback and refusal rules

`GET /api/v1/music/songs/:id/takes/second` uses the verified identity header,
the asset-link rate limiter, no-store responses and a maximum 900-second
presign. Any `download` parameter is rejected; no attachment disposition is
signed and no plan allowance is bypassed.

`get_music_second_take` resolves the song's original generation version,
regardless of its current edited version. It requires an active owned song,
a live owner/job, a STORED Crun job, recorded storage facts, and a successful
`get_user_asset` read of the original. Any held asset on that job or
unreleased evidence hold refuses playback. Scanner reports block through
`held_at` (0289); takedowns remove original assets (0272/0275). Ordinary open
reports that do not block original playback do not independently block this
route. The existing reader is called so later original-playback restrictions
are inherited. Frozen accounts can read, as on the original path. Expired
Music assets remain readable while version history retains them (0509).

The detail route adds only `{second_take: {audio_url, duration_seconds}}`,
where `audio_url` is the owner-gated API path. Off, refused or failed reads
omit it. Supplier URLs, lyrics, keys and upload state are never projected.
The migration adds the playback route to the SQL telemetry allowlist, wrapping
the previous definition so every earlier pattern is kept.

All new RPCs are definers with empty search paths and service-role-only
execute grants; private helpers are not callable by client roles.

## Players (slice 4b)

The web song page and the mobile song screen show a "Second take" block only when
song detail carries `second_take` with that song's own route. Neither signs or
loads anything until the person asks to listen. There is no download, queue,
share or publish control for the take. The playback route now also requires the
Music schema switch and a well-formed caller id, matching song detail. The block
stays absent while `secondTake` is off.

## Verification

`tests/musicSecondTake.test.mjs` exercises flags, cron/read separation,
copy ordering, failures, log redaction, timeout cancellation and route/detail
behavior without network services. `tests/musicSecondTakeCron.test.mjs` runs the
Worker's scheduled handler: cleanup with the flag off, a missing function, and
the deadline taken from the scheduled time. `scripts/test-music-second-take.mjs`
creates an isolated real Postgres database, replays all migrations, and checks
claims/backoff, reservations, adoption, cleanup races, grants, owner/refusal
rules, tombstones, reaper protection, takedown cleanup under evidence holds,
the telemetry route and unchanged asset/version/ledger counts.
It is wired into `ledger-tests.yml` beside the supplier metadata acceptance.
