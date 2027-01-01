# ADR-0257: Daily UTC check-in rewards

Status: Accepted. On in production for paying members (amendment 2, 2027-01-01).

A signed-in, eligible account may claim once per UTC date. Consecutive days earn
1, 1, 2, 2, 2, then 3 credits each day. Missing a UTC day resets the next claim to
day 1. Rewards are ordinary non-expiring Pack credits. A fourth expiring bucket
was rejected: it would change roughly fifteen money functions for no approved
product benefit. Maximum provider cost is about $0.045 per user-day at the
planning estimate of $0.15 per ten credits.

`daily_checkin(uuid)` and `read_checkin_status(uuid)` accept the verified Auth
UUID, resolve `users.auth_id` (text) to the internal user UUID, and are callable
only by service_role. The streak table forces RLS with no browser policies.
Grants exclusively call `ledger_grant` with `grant:checkin#YYYY-MM-DD`; Free and
Subscription deltas remain zero. The ledger key is the durable replay guard;
a missing streak row is reconstructed from consecutive daily ledger grants.
Before granting, daily_checkin requires a matching auth.users row with a
non-null email_confirmed_at. Unconfirmed or missing Auth rows return
ACCOUNT_UNAVAILABLE. As in 0071, the Auth lookup is guarded when auth.users
does not exist in bare-Postgres replay environments.

Erasure locks users then balances; disputes lock balances then users. Check-in
locks users first, then balances NOWAIT. Contention unwinds the function's
exception block, releases its locks, and returns CHECKIN_BUSY (HTTP 409).
There is no retry loop. Eligibility is checked after both locks: tombstones,
frozen accounts and evidence/asset holds are refused. A content-strike
`hold_until` does not block check-in: strike holds leave credits unaffected.
The host acceptance script verifies both lock orders with two connections,
bounded waits, and an isolated disposable database. It never leaves committed
fixtures in the shared replay database. Each run needs CREATE DATABASE and
permission to replay migrations in the disposable database (CHECKIN-R3-006).

Streak state is erased by a users.deleted_at trigger, following creator_profiles.
The immutable credit history remains. The privacy export profile includes the
current streak, last UTC claim date and update timestamp. Like cinema_membership,
this mutable profile state is not bounded by the export's as_of: a check-in
after export start must not make the streak disappear from the export.
No additional export section or unbounded user data is introduced.

Both UIs use server status, six reward tiles, and a per-viewer UTC dismissal
preference. The web uses the app template shell and the existing balance event.
Mobile publishes a user-scoped balance change to mounted useBalance consumers
including HeaderChips CreditsChip and updates the existing cache; navigation
is not required. Credit statements classify keyed and unkeyed check-in grants
as checkin_reward, with translated web labels and a mobile history label. No native build or
server is needed. All eleven catalogs share translated check-in keys and use
the existing locale plural selection for credit amounts and earned copy.
Vey's account answers label check-in credits as a daily check-in reward.

Status reads stop for the viewer/UTC day after 403 account_unavailable or 404,
and after other client refusals. Only network/5xx failures retry, at 1, 2 and
4 minutes, with three retries maximum per UTC day. Focus changes, remounts and
manual opens cannot bypass this budget. A new UTC day starts a new read budget.
The web credits entry subscribes to host status events; it sends no second GET.

CHECKIN_ENABLED must equal the string "true". Absent means off and both routes
answer 404. Both production and staging omit the CHECKIN_ENABLED text binding;
absent means off. At rollout the owner makes binding room as needed, applies
the migration via the approved workflow, observes reconciliation clean for
24 hours, and only then adds CHECKIN_ENABLED="true" in the deployed environment.
Amendment 2026-10-24: the owner enabled check-in in production (CHECKIN_ENABLED="true" in the
repository production vars, 59 of the 60 allowed). Staging stays off. Rollback is removing the
line. Tests allow optional boolean-string bindings and retain the production binding headroom guard. The development mock also
defaults off and requires this explicit flag.

Known accepted risk: multi-account farming. Email confirmation and Turnstile
remain the existing signup controls (ADR-0026 and ADR-0071); this feature adds
no new anti-farming measure. No freezes/repair purchase, push reminder, new
bucket, expiry cron or production flag flip is included.

Implementation constraints: local origin/main is f785c4ed. The supplied plan
file was unavailable initially; on the R3 revision it was present and matched
the owner-supplied SHA-256. GitHub was unreachable initially, so migration
0367 and ADR 0256 require a collision check against live main/open PRs before a
PR is created. Existing locale catalogs and the development mock entrypoint
already exceed 500 lines; those receive only additive keys/routing. All new
files stay below 500 lines. This records the limited exception to the file-size
rule without restructuring unrelated code. The existing ADR index is generated
on demand; its frozen baseline/README are not edited.

## Amendment 2 (2027-01-01): restored for good, for paying members

The owner asked for the daily check-in back, permanently, on web and mobile. It had been live from 2026-10-24 to
2026-12-03, when the paid-only change (#2924, migration 0659) replaced `daily_checkin` with a stub that granted nothing,
made `checkinEnabled` always false and took the dialog and buttons off every screen. `APP_RUNTIME_FLAGS.checkin` and
CLAUDE.md went on saying it was on.

- **Paying members only.** `private.paying_member(user)` (0796) is the one rule. It is true for an AI Generation plan that
  is `active`, inside its period and has had a payment that granted Credits, and for a Publish plan that is `active`, inside
  its period and not complimentary. No plan, a free trial, an overdue payment, an ended plan and a comped plan get nothing,
  so the zero-grant rule for new accounts (0659) still holds.
- **A payment counts until a trial, a refund or an expiry comes after it.** A store keeps one row when a person comes back,
  and makes it live again when renewal is switched back on, so an old payment stays on it. Only a payment newer than the
  last of those three counts. On the web Publish is sold without a trial and goes live when it is paid, so there the plan
  being live is enough.
- **Two Publish store labels changed.** Publish is sold with a 3-day trial on Google Play; the adapter used to record it as
  `initial_purchase` and now records `initial_purchase_trial`, as it does for AI Generation. The trial gives the same Publish
  access as before, and still opens on the account that took it when the store's row belonged to another: 0796 adds the new
  label to that rule in `apply_store_publish_event`. A Publish refund used to be recorded as a `cancellation`, like switching
  renewal off, and is now a `refund`, as 0751 made it for AI Generation. No store Publish plan was live when this shipped,
  so there is no older trial or refund to recognise.
- **Reward.** 1 ordinary Pack Credit a day (0386), through `ledger_grant`, keyed by the UTC date. Nothing about the
  ledger, the streak or the replay rule changed. Credits already earned stay when a plan ends.
- **What a person without a plan gets.** `GET /api/v1/checkin` answers 200 `{ok: true, eligible: false}` and both clients
  show nothing. `POST` answers 403 `membership_required`. App builds that still carry the old dialog read that status as
  malformed and hide it.
- **Order of release.** The route treats a status without `eligible` as not eligible, and `FEATURE_DISABLED` as 404. So the
  new Worker shows nobody a claim that pays nothing while 0796 waits for approval, and 0796 is harmless under the old one.
- **Both clients ask again after a purchase.** The phone reads the status once more when the server confirms a plan, the web
  when the page that waits for the plan says it is live (`veyrnox:plan-live`). Any other way a plan can start (a late
  confirmation, a trial that becomes paid, a purchase on another device) shows within the hour: an answer that there is no
  check-in is asked again after 60 minutes, and only that answer.
- **Your wins.** The streak and the 7-day award return with the switch, for anyone who has checked in at least once.
- **It stays.** `tests/checkinSurfaces.test.mjs` names each screen, the production switch and the newest database
  definition, and fails if any of them goes. Taking the check-in away again is an owner decision. The switch remains as
  the way to stop it in an incident.

This replaces the sentence in ADR-0313 amendment 2 that says the daily check-in mints nothing.
