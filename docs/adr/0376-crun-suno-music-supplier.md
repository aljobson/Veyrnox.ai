# Crun Suno as the Music Create supplier, fal as standby (ADR-0376)

Status: Built, dark. Nothing in this ADR activates Crun. Activation is an owner-run runbook (`docs/runbooks/crun-suno-music-activation.md`) gated on Crun's written answer and a paid probe.

## Context

On 2026-11-22 every production `ace-step` song pair failed `provider_submit_failed`: fal answered a 4xx about 0.3 s after the durable dispatch sent each job. The root cause was not captured (the fal error text is only logged by the Worker). The owner chose Crun's Suno API (`suno/music-generate`) as route 1 for song creation, fal as standby, a price of at least 50% gross margin, and a Create form that mirrors Crun's own Suno form.

Facts the design rests on (Crun docs, read in full 2026-11-22): `CreateTask` has no idempotency key and tasks can only be looked up by `task_id`; 20 creates per 10 s and 15 status reads per second per account; HTTP 200 and body code 200 are both required for success; 401/402/403 are account-level, 455/505 route-level, 422/451 input, 429 rate, 501 a failed task (charges 0); callbacks are unsigned with undocumented retries; output is the `suno_data[].suno_audio_url` file (examples are MP3, format not guaranteed); generated media is deleted after about 14 days; submitted text is deleted after 1 hour but logs keep it 2 months; support is UTC 21:00-17:00 with no SLA. Crun's Terms 6.2 limit credits to images and videos and say nothing about music or resale.

## Decision

1. **Scope.** Only the song-create pair for the offers `ace-step` and `ace-step-1.5`. Extend, replace, add-section, loop, stems and cover keep their providers. Not in v1: a shared Crun task across both candidates, Suno extend/cover/split/persona, persisted chat-thread song messages, automatic failover to fal.
2. **Durable dispatch.** `crun_dispatch` mirrors `fal_dispatch`: the immutable request payload is frozen in the debit transaction (migration 0591), a fenced consumer claims and submits once, and a paid call is never retried. A stale STARTED row becomes UNKNOWN, never READY. The request route only calls `music_submit_pair` and publishes a wake-up; there is no request-lifetime paid submission.
   The Crun wake-up is intentionally a no-op in this version: the existing queue worker has no Crun credential. A pair therefore waits up to roughly 60 seconds for the per-minute backstop, plus provider time. This accepted latency can be removed later by wiring that queue to the same fenced claim path.
3. **Failure classes.** 422/451 refund the candidate; 401/402/403 pause the account circuit (the existing `provider_spend_provider_policy` Crun row) and return the job to READY; 455/505 trip every `crun:suno/music-generate` route and refund the candidate (only when the reply is readable and holds nothing but its code and a text, with `data` absent or empty, and HTTP 505 only when the reply's own code is 505; otherwise the submit is UNKNOWN); a disabled Suno model trips an (endpoint, model) breaker; 429 defers with progressive backoff then refunds as `supplier_busy`; 5xx, timeout and transport are UNKNOWN. A READY row held by a circuit refunds after 20 minutes (nothing was ever sent). TaskInfo 501 refunds immediately. An accepted task is never refunded because time passed or status could not be read: unreadable holds and alerts, and a task still pending after 45 minutes goes to an operator.
4. **UNKNOWN has no deterministic recovery** (no idempotency key, lookup by task id only). Policy: alert on every UNKNOWN; after 10 minutes the operator resolves it with `reconcile_crun_dispatch_unknown`, normally as REJECTED (fenced refund), accepting at most one wasted $0.0536 task per job, or as ACCEPTED when Crun's logs page shows the task id.
5. **Shared boundary.** One pre-submit boundary (`lib/crunSubmitBoundary.js`) is used by every Crun caller, image, video, swap and music: a database sliding-window limiter (at most 20 creates in any rolling 10 s), the account circuit and the route breakers. TaskInfo polling is paced account-wide (at most 15 per second) across the sweep and check-on-read. Every Crun model returns only typed codes plus HTTP/body numbers, never vendor message text; swap, Avatar and Seedance Reference keep their reviewed reason slug in the legacy `crun <http>/<code>: <reason>` string.
6. **Per-offer contracts.** Song-create prompt specs, drafts and quotes carry an immutable `provider_contract` (`fal-ace-v1` or `crun-suno-v1`) with limits keyed to it, so flipping a route never changes an old row's meaning. Crun limits: prompt 500, title 80, lyrics 5000 (required for custom vocal), styles 1000, exclude styles 1000 (only 200 applied), duration 1-135 s, variety 0-4, style weight 0-1, weirdness 0-1, vocal gender; BPM, key and time signature are not offered. fal limits are unchanged. Drafts are unique per (user, contract); legacy signatures stay as active-contract wrappers until a later migration (expand/contract). Entitlements and quote validation read the catalog fresh, not through the 5-minute cache. The wire carries the contract and a draft identity; stale ones return `CONTRACT_STALE`/`QUOTE_STALE`.
7. **Price.** At least 50% gross margin means price at least twice cost. Suno costs $0.0536 per request; at the $0.033 reference credit rate that is 4 credits per candidate (8 per pair, 59.4% margin). 3 credits would be 45.9%. The repository's `MARGIN_FLOOR = 0.5` is a markup and would pass 3, so the runbook asserts `credits x 0.033 >= 2 x cost`. Price is flat in duration. The cost is Crun's published page, not an invoice: re-verify on the first bill.
8. **Assets and actions.** Songs are stored as returned. The audio host allowlist shipped EMPTY and now holds the one host the paid probe saw (2026-11-23): `audiostream.kie.ai`, exact match, served straight from `/stream/<id>.mp3` with no redirect (a lookalike, a subdomain, plain http and the video hosts stay refused); the real MIME is detected from Content-Type and magic bytes and recorded on the version. Edit actions follow the current version's MIME and size, not the original provider: local PCM render/crop/remix/mashup/sample need canonical WAV up to 26,214,400 bytes and return `edit_unavailable_for_format` (409) otherwise; stems accept MP3; other provider-backed actions stay enabled only where their RPCs and providers accept the file.
9. **Routes and activation.** Crun and fal are `model_routes` rows beneath the existing catalog offers; Crun ships standby/unverified. Migrations 0591-0593 are applied by the normal workflow and change no behaviour. Activation and rollback are reviewed transactional runbook SQL run by the owner, never a committed migration.
10. **UI.** The Create studio and the chat composer Audio tab mirror Crun's Suno form from the server's entitlements projection only (limits, counters, price). Results render in the existing candidate cards; chat-thread song messages need their own table and ADR.

## Consequences

- Songs cost 4 credits per candidate on Crun against 2-3 today, and a pair costs about $0.107 of supplier spend against about $0.024 on fal.
- Crun songs are MP3: local editing is unavailable for them until a decoder or a dual asset ships.
- UNKNOWN submits need an operator and can cost one wasted Crun task each.
- Crun's Terms do not cover music or resale and its logs hold prompts and lyrics for two months: the owner must obtain a written answer and update the privacy policy and sub-processor list before activation.
- The fal root cause is still unconfirmed and still affects fal-backed extend, replace and loop paths.

## Verification

Unit and acceptance tests cover the adapter classifiers, the dispatch state machine, limiter and circuit, the sweep hold rules, contract wire identity, byte caps, the format-aware actions and the UI behaviour. Acceptance tests run against a fully replayed database (CI order) and the account deletion, job deletion, cancel and recovery-health scripts. A paid staging probe (owner-approved) is still required: capture the audio host, confirm the price with `estimate-credits`, store and play one song, and force one refusal.

## Amendment 1 — Music Pro request preparation (2026-11-29)

Custom Suno requests now always carry a non-blank supplier title. If the title is absent, empty or whitespace, the adapter uses the first non-blank comma/newline-separated tag, trimmed and truncated to at most 80 UTF-16 code units without splitting a surrogate pair, then trimmed again; an unusable result becomes `Untitled`. Supplied non-blank titles and the existing title validation remain unchanged. This adapter fallback also covers payloads already frozen in `crun_dispatch`, without changing the stored song title. Simple supplier requests still omit the title.

The custom-song duration default is now 180 seconds in both entitlement limits and premium controls, which continue to share the same bounds object. Web reads the control default; mobile reads it or falls back to the limits default when starting on Basic. Neither client needs a source or installed-build update. The parser selects this default only for public `mode: 'custom'` requests. Public simple requests retain the SQL sentinel of 60 seconds, including those whose advanced controls select custom provider mode, so their parsed results and quote RPC arguments remain unchanged. Explicit duration values retain their existing behavior and validation. Pricing remains per request: `private.music_duration_price_blocks` returns 1 for `crun-suno-v1`.

These changes prepare the request contract only. Crun's enforcement of the required custom title and whether it honours the requested duration have not been probed; 180 seconds is a request, not a guaranteed output length. No provider call, activation, migration, price or flag change is part of this amendment. `ace-step-1.5` remains inactive after migration 0611; 0621 relisted only the basic offer.

## Amendment 2 — Relist Music Pro to collect its production proof (2026-11-30)

Status: applied and passed on 2026-12-01 (amendment 3).

**Owner decision (2026-11-30).** 0621 kept `ace-step-1.5` inactive until it had its own create-to-library evidence. An approved read that day found no Music job for it on Crun in production. Staging cannot supply the proof: it has no Crun Suno schema, its offer is still on fal, and it is about 72 migrations behind. The owner chose to collect the proof in production.

- Migration 0651 makes Crun first, sets 18 credits against the $0.0583 cost recorded by 0641 ($0.11682 against the required $0.1166), and lists the offer. The paid plan check is unchanged. It does not touch jobs, quotes or the ledger.
- This is a decision to list before the evidence exists. `parity_record` says the proof is pending; 0651 is not evidence.
- 0611's two stalled jobs used the generic gateway, which now refuses both Music ids before any debit, so that failure cannot recur.
- **Proof:** right after applying, the owner makes one Custom song for 18 credits. It passes when the candidate is `ready`, the job `STORED`, there is one 18-credit debit, the song plays and downloads from the Library, and reconciliation returns zero rows.
- **Daily allowance.** The allowance admits both Suno offers. With `dailyCredits` absent from `MUSIC_RUNTIME_FLAGS` (its state today) the proof song costs 18 credits. Before that switch or its database policy is ever enabled, decide whether Pro belongs in it: one free Pro song costs $0.0583. If the review screen shows 0 credits, the song does not count as the paid proof.
- **Failure:** a prepared switch-off migration (PR 2850, closed unused) unlists the offer and leaves routes alone so running jobs still settle. A route outage can be stopped sooner through the Crun account circuit, which also pauses every other Crun feature.
- **Risk accepted:** every subscriber can use Custom song during the test. A stalled accepted Crun task is never refunded automatically and may need an operator.

**Preconditions met (2026-12-01).** The fallback model list and the landing film show 18 credits (PR 2851, live), and migration 0650 is applied, so 0651 is the next number.

## Amendment 3 — Music Pro production proof passed (2026-12-01)

0651 was applied on 2026-12-01 at about 14:20 UTC. Production then had no generation subscription, so nobody could make the proof song until a Music test pass was granted to one QA account (ADR-0390).

The song was made on the live site with that account, job `96cf9a82-825c-4f3c-8796-00498c3292b2`:

| Check | Result |
|---|---|
| Quote and charge | 18 credits quoted; one `debit:music_generation` of -18 |
| Candidate, job, dispatch | `ready`, `STORED`, `CLOSED` with supplier status `success` |
| Time | sent 17:52:24, stored 17:54:06 UTC |
| File | `audio/mpeg`, 4,129,061 bytes, 177.1 s as read by the browser (180 s requested) |
| Library | listed, opens and plays; the owner listened and accepted it |
| Reconciliation | balances, Free, Subscription and top-ups: zero rows each |

Not covered: sung lyrics (the song was instrumental), downloading the file, and subscription checkout, which production has never exercised. The proof criterion in amendment 2 named a download; the owner's listening stands in its place. `duration_ms` was not recorded on the asset.

The route's `parity_record` in production is older text kept by 0651 and is not rewritten here. The switch-off was never applied.

## Amendment 4 — Music Pro is the only music offer (2026-12-03)

Every Music customer is on a paid plan, so the owner retired the cheaper instrumental-only base offer (`ace-step`, "Veyrnox Music"). PR 2918 stopped listing it on web and phone and made Music Pro (`ace-step-1.5`) the default for any quote or draft that names no model. Migration 0656 sets the base offer's catalog row inactive, so no new quote can name it. It touches no route, job, quote, attempt, asset, hold or ledger row (the 0611 pattern): work in flight settles as before. An old app build that still sends `ace-step` gets `model_unavailable` and picks Music Pro up on its next entitlements read. The plan check stays in the quote and submit functions, and the entitlements `available` flag now reports service availability, so an account with no live plan keeps its drafts and job recovery with the Pro offer locked.
