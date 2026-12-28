# ADR-0331: Speech analysis and reviewable phone cuts

Status: Implementation with regression suites; ON in production since 2026-11-07 (see Amendment 1). The text below is the original pre-activation record.
Host assigns the permanent ADR number. Frozen plan SHA256:
`d0c177d18d2993fa9e52d99d7036e0630b698ae9af153f1c78e84f07a87b6c18`.

## Decision and rollout

Speech Cut sends the whole source to transcription, then plans cuts deterministically
on the phone. It accepts only `{source:{type:'job',jobId}}` for an owned, stored
Library/generated video or audio job. Project assets (`assetSource`, `p-`) and local
files (`f-`, `e-`) are excluded. There is no upload or extracted-range path.

Server `SPEECH_CUT_ENABLED` (the key `speechCut` inside the existing `EDITOR_RUNTIME_FLAGS` var, absent = off, with the legacy env name as an override) and phone `EXPO_PUBLIC_EDITOR_SPEECH_CUT_ENABLED` require
exact `true`. It adds no Worker binding (Cloudflare refused a deploy at 131 text bindings, limit 128), so nothing is set in Wrangler.
The phone also requires a successful quote. The inactive catalog row is
`elevenlabs-scribe-v2`, provider `fal`, endpoint
`fal-ai/elevenlabs/speech-to-text/scribe-v2`. The schema's modality column is text
without an enumerated CHECK, so the row uses `audio-to-text`; cost_unit is
`per_generation`, billing_seconds NULL, matching the staged catalog precedents.
No activation, deployment, live request, or migration application is part of this work.
The webhook correlation token is an HMAC keyed by the existing `FAL_KEY` secret (domain-separated by its message label), because a new secret would exceed the Worker's text-binding cap. `FAL_KEY` must be at least 32 characters, which real fal keys are.
No new Worker binding is added; the public-var budget stays at 67.

## Price and reusable results

The proposed flat price is **2 credits for a whole source of 0.5–60 seconds**.
At the documented $0.008/min rate, worst-case provider cost is $0.008 and the
ADR-0037 update to ADR-0014 gives `ceil(0.008/0.01796) = 1` credit as the floor.
Two is a proposal, not an enabled price. Flat pricing avoids estimates from edits
or partial ranges; the catalog alone determines the quoted and atomically checked
price. A changed price returns `price_changed` with the new catalog amount before
debit and requires another user action.

Completed analyses are reused free for 30 days from attempt creation, with exact
owner, source job, stored SHA256 and schema version. Attempts remain independent;
the cache points to the newest completion via upsert. Admissions serialize per
user (stronger than per-source serialization, also enforcing the three-open cap).
A different key for an in-flight source joins it without a second debit or submit.
Admission also holds the balance lock while checking request keys, preventing a
concurrent feature from claiming that key between the check and ledger debit.
Every accepted key has a content-free receipt referencing the financial job;
receipts remain after analysis expiry. Receipt replay is resolved before requiring a
probe, so probe retention cannot turn a terminal receipt into new work. Replaying a failed/refunded key cannot buy
again. Replaying an expired key returns `result_expired`; the phone's next explicit
start uses a new key. Quote, polling and replay use read quota. Generation quota
is evaluated only for new paid work, inside the admission transaction.

## Trusted source measurement

`get_user_asset` authorizes access; the speech resolver additionally rejects deleted
accounts/jobs, missing/expired/held assets and binds the returned object to its SHA256.
A server-minted five-minute presigned URL is used only for bounded reads. The resulting
probe is persisted against the asset FK and fingerprint. Admission trusts that probe,
never client duration; the client value must match within 0.25 seconds.
A stored probe with the same fingerprint and MIME is reused for up to 30 days,
avoiding another bounded range read. Source ownership and availability are still
checked on every request.

Supported MIME/container combinations: non-fragmented MP4 (`video/mp4`), MOV
(`video/quicktime`), M4A (`audio/mp4`, `audio/x-m4a`), fixed-frame WAV
(`audio/wav`, `audio/x-wav`), and MPEG Layer III MP3 (`audio/mpeg`). The existing
mediaLength parsers fail closed on ambiguous sample tables, fragmented containers
and unsupported audio encodings. Reads have a combined 5 MiB cap and a 15-second
budget, using exact bounded ranges and no redirects. WAV uses a 64 KiB header cap;
MP4-family uses the existing 4 MiB movie-box cap and 64 top-level-box limit.
MP3 requires counting all frames, so only entire MP3s fitting 5 MiB are supported.
This is a proposed deviation from a header-only MP3 probe: the existing parser
explicitly rejects a partial MP3 and does not trust Xing/VBRI duration hints.
Unsupported/unreadable sources and sources longer than 60 seconds fail before debit.
The object must also be at most **100 MiB**, and its total size divided by measured
duration must be at most **2 MiB/second** (including video and container overhead); 8 MiB/second since Amendment 2.
The probe/storage path and admission RPC both reject violations with
`source_unsupported` before debit, including admissions using a stored probe.
These conservative sanity bounds exclude some high-bitrate video. They limit bytes
sent to the processor; they do not prove decoded duration against every lying
container. Full decoding and extracted audio remain outside this release.

## Settlement, uncertainty and cleanup

The request uses `ledger_debit`; settlement/refund RPCs lock the job. Completion
stores only the validated version-1 contract and transitions SUBMITTED to STORED.
Failure and its `ledger_refund` are one transaction. Confirmed refunds alone produce
`refunded:true`. Empty speech produces a typed no-speech failure and refund; it does
not propose deleting an entire silent clip.

A definitive submit rejection refunds. Once transport starts, an ambiguous result
or lost database acknowledgment is held, never resubmitted or immediately refunded.
A signed callback can recover a DEBITED job through a per-job, domain-separated HMAC
correlation token in its callback URL; signature/tenant verification is still mandatory.
Accepted handles use the normal provider-id lookup. Terminal attempts ignore late
successes. Tokens are consumed logically by the terminal attempt state; they are
not a substitute for fal signature verification.

The speech sweep covers DEBITED, SUBMITTED and unsettled failed attempts after
15 minutes, updates analysis status and refunds in the same transaction. Its separate
pg_cron job `veyrnox-sweep-speech-analyses` runs every five minutes, starting from
indexed queued analysis rows and locking their jobs. The existing generic sweep
keeps its original command and ten-minute schedule and excludes speech jobs;
a speech sweep error cannot roll back or starve the generic sweep.
The 0414 indefinite unknown-submit hold is deliberately inapplicable: a bounded
60-second transcription has at most $0.008 exposure and no long-running render spend.
A callback and sweep serialize on the same job lock; whichever settles first wins.

Source deletion/expiry removes probes and analyses via asset foreign keys. A BEFORE
DELETE trigger closes/refunds queued attempts, then cascading deletion erases content.
Account erasure deletes analyses/probes using the users.deleted_at trigger; existing
account-erasure admission refuses unsettled jobs. As a defensive measure, the trigger
fails/refunds any queued analysis before erasing its row so it cannot orphan an
in-flight financial job. Cache rows cascade with analyses.
The explicit sweep removes content older than 30 days. Reads recheck source existence,
ownership, fingerprint, holds and expiry even before the retention sweep runs.
Financial jobs and content-free request tombstones are retained. No browser grants,
policies or default-privileges allowlist entries are added. Library readers, wins
creation counts and creation push enqueue exclude speech analyses.

## Privacy, languages and planning

Speech webhook deduplication stores only request id, bounded status and byte size.
Transcript normalization happens in memory; no transcript or signed/provider URL is
logged. fal's opt-in sanitized submission mode suppresses upstream bodies and error
messages; existing callers keep their previous logging behavior. Owner responses
are no-store and project a bounded contract. Phone results/keys remain in memory,
clear on account changes, and never use file-backed appCache storage. Polling stops
after three minutes or unmount; the account is checked on every request.

Language normalization supports en/es/zh/hi/ar/fr/pt/ru/ja/de/ko, including provider
ISO-639-3 aliases. Unknown languages become `und`; silence timing still works,
retake suggestions are disabled. This is a supported code vocabulary, **not a claim
that all eleven languages have been tested against the provider**.

Silence proposals use word gaps >=0.75s, 120ms padding, overlap merging and shortest
gap reinsertion to meet ten sections, with a sixty-second output cap. A word stretched
over a pause is never split. Retakes first form utterances at 0.45s gaps or sentence
punctuation, then compare ordered utterances within eight seconds. At least four
tokens are required; normalized prefix restarts (only when the earlier utterance
is the shorter prefix) or >=0.8 ordered-token similarity
propose the earlier occurrence. Chinese/Japanese and unspaced Korean use characters.
Two-token repetitions such as “had had” are excluded. This cannot establish intent,
correctness or delivery quality; every removal has a checkbox and requires Apply.
Similarity-based matches can include deliberate repetition and remain advisory.

The selected audio/video clip (otherwise the first video) is previewed in source
seconds. The resulting immutable timeline is committed through the editor's normal
history once; Apply rechecks project, account and editRevision. `applySpeechRanges`
only ripples the selected clip's track: later clips on that lane move, preserving
other lanes, as the editor's lane-ripple
operation does. Reverse/rate are mapped in source time. Final timelines must fit
ten video/audio sections and sixty seconds.

## Outstanding evidence and structural deviations

- SQL is split into 0451 (new schema/lifecycle) and 0452 (existing readers/push/sweep)
  to keep new files under 500 lines. Neither migration has been applied. The local
  checkout already contains Plan A's 0450. `gh pr list` could not reach GitHub;
  this revision could not verify current open PRs. A fresh origin/main fetch
  and final number reservation remain for the host.
- Existing app translation catalogs/review JSON exceed 500 lines. New strings use
  that established format, with generated English and length-review metadata;
  this needs an exception to the literal all-files-under-500 rule. New modules
  and the modified editor screen stay below 500 lines.
- The host explicitly waived ARTEMIS exploration and the build-slot wrapper for this
  revision. Regression suites use node:test and the installed mobile test-renderer;
  no device or provider interaction is claimed.
- `tests/speechAnalysis.test.mjs` covers injected route/webhook boundaries, uncertain
  submits, lost acknowledgment, refund responses, receipts, dedupe and log privacy.
  `tests/speechSourceProbe.test.mjs` covers bounded reads and correlation tokens.
  Mobile suites cover eleven word-shaped language fixtures against the actual web
  planner (resulting timelines), utterance restarts/controls, limits, quotes, guards,
  progress, memory invalidation, stale Apply and the editor's real history hook.
- `packages/db/speechAnalysis.acceptance.test.ts` requires an already-provisioned,
  disposable local database via `SPEECH_ANALYSIS_TEST_DATABASE_URL` or `DATABASE_URL`.
  It never applies migrations. Money cases check the balance invariant and global
  reconciliation after each test. Fixtures normally roll back; the two-connection
  admission case erases its committed test account, retaining content-free audit rows.
  It temporarily changes the local test catalog/capacity settings, then restores them.
  Without a configured database the suite skips; this is not evidence of SQL correctness.
- **Unresolved work-order conflict:** `ledger_debit` calls
  `private.fal_admission_paused(model,false)` (0240/0399). With reserved-only fal
  capacity enabled, the mandated direct debit is refused before any charge.
  The handler exposes `provider_admission_paused`; no safeguard is bypassed and
  no production policy is changed. Quote reads the same service-role-readable
  `fal_capacity_policy` and `fal_admission_control` singleton rows and returns
  501 `speech_cut_unavailable` if either refuses direct admission (or is absent),
  hiding the phone rows. The atomic ledger guard still handles a policy change
  after quote. The acceptance suite pins this refusal, then
  uses rollback-scoped permissive test policy for the lifecycle cases. Proposed
  deviation for owner review: replace direct dispatch/admission with the existing
  reserved fal admission flow, preserving receipt identity and refund semantics.
  That architecture is outside this frozen order; catalog activation and the two
  feature flags alone are insufficient under reserved-only policy.
- Live 15/60s latency, signed failure delivery, music-only, multiple speakers,
  additional languages/codecs and actual account billing remain unprobed. The owner
  must decide price/reuse window and whether retakes belong in the first release.

## Owner activation checklist

- Confirm fal capacity policy (reserved-only admission) is off; otherwise
  `ledger_debit` refuses with a typed 503 `provider_admission_paused`. Also confirm
  fal admission is not paused. Quote hides the feature while either policy blocks it.
- Confirm billing and the outstanding live probes, approve price/reuse window and
  retake behavior, apply the reviewed migrations, then activate the catalog row.
- Provision the Worker webhook secret and enable server/mobile flags only after
  those checks. Local/project clips remain unsupported.

## Amendment 1 (2026-11-19): activation state

The sections above were written before activation and describe the feature as off. Current repo state:

- `speechCut` is `"true"` in the production `EDITOR_RUNTIME_FLAGS` in `wrangler.jsonc` (PR #1997, 2026-11-07, with the typed AI edit).
- Migration 0453 activated `elevenlabs-scribe-v2` at 3 credits per clip up to 60 s (the owner's price; the 2-credit figure in "Price and reusable results" was a proposal). Migration 0547 then set it to a flat **10 credits** with the other paid editor actions. A production read on 2026-11-19 showed the row active, ungated, at 10. Migration 0566 (owner request, 2026-11-19) set it to **5 credits**; the apply-migrations run applied it to production on 2026-11-19 and a read-only query then showed the row active at 5. Best Cut's speech analysis shares the row, so it quotes 5 too. The typed AI edit and the server export stay at 10.
- Migrations 0451, 0452 and 0453 are on `main`. The apply-migrations workflow succeeded for every later migration through about 0558, which applies pending files in order, so these are very likely applied. This was read from workflow history, not from the live database.
- Checked in production on 2026-11-19 (read-only): the `speech_analyses` table exists, the fal capacity policy is off (`enabled = false`) and admission is not paused, so the quote is not hidden and `ledger_debit` does not refuse with `provider_admission_paused`.
- Not confirmed from the repo: whether the phone store builds set `EXPO_PUBLIC_EDITOR_SPEECH_CUT_ENABLED`, and the live probes listed under "Outstanding evidence" (15/60 s latency, signed failure webhooks, other languages and codecs).
- Pacing presets and the `timingQuality` flag (PR #2454) are part of the planner and so are live wherever Speech Cut is.

## Amendment 2 (2026-12-28): 8 MiB per second

The owner's 20.5 MB, 10 second clip was refused by Best Cut for being over 2 MiB per second. That bound also refuses
ordinary iPhone 4K, which records about 3 to 7 MB a second. The bound is now **8 MiB per second**, in
`speechSourceSizeAllowed`, `speech_source_probe_store` and `speech_analysis_request_v3` (migration 0778).

- Unchanged: the 100 MiB file cap, the length caps, prices, idempotency, settlement and refunds.
- What the bound still does: it limits the bytes a container can carry for the length it claims. The charge is per started
  minute and the file cap still applies, so the most one charged minute can carry stays 100 MiB. A file can now reach
  that by claiming 12.5 seconds instead of 50.
- Rollout: either order is safe. The Worker and both functions each refuse before debit, so until all are updated a
  clip between the two bounds is still refused and nothing is charged. Installed apps need no update to benefit.
