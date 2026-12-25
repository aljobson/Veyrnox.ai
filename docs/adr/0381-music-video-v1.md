# ADR-0381: Music video version 1, one quote and one press, each shot refunds on its own

Status: Accepted by the owner on 2026-11-29: design approved to build, off by default. Nothing here is implemented. Not approved: switching it on, or paid test calls. Open items are listed at the end.
Date: 2026-11-29
Related: ADR-0029 (composite jobs), ADR-0261 (server render), ADR-0374 (paid request retries), ADR-0376 (Crun Suno), ADR-0379 (one track per quote), [design brief](../design/video-music-plan.md).

## Context

On 2026-11-29 the owner accepted five decisions for a first music video: Veyrnox songs only, up to 30 seconds, no performer photo and no lip sync, one quote and one press, and each shot refunds on its own if it fails. A video is several paid supplier calls. Price, supplier terms and a charging design had to exist before any build.

## Song rights: published terms are silent, the owner has cleared Crun

Read on 2026-11-29 from the public pages, signed out. This is a reading of published text, not legal advice.

| Source | What it says | What it does not say |
|---|---|---|
| Crun, [Terms of Service](https://crun.ai/terms-of-service), last updated 2026-10-08 | 4.1: the user keeps rights in content they generate. 6.2: credits may be used for generating images and videos. | Nothing on music, Suno, commercial use, publishing, sync to video, or resale of output. Its [Suno API page](https://crun.ai/models/suno-api) and [content policy](https://crun.ai/content-policy) showed no licence wording either. |
| Suno, [Terms of Service](https://suno.com/terms), effective 2026-09-03 | Governs people using Suno's own service. Bars commercial use of Output, including publishing and derivative works, except as the terms allow. Commercial use needs a paid-tier account and a Download through Suno's approved channel; other ways of getting a copy are prohibited. Paid-tier subscribers are assigned Suno's rights in their Output. | Any grant to a customer of a reseller's reseller. Neither Veyrnox nor our user holds the Suno account. |
| kie.ai (probable upstream), [Terms of Use](https://kie.ai/terms-of-use), last updated 2026-10-26 | Users keep ownership of content they upload or submit. | Nothing on music, Suno, generated output, commercial use or publishing. |
| fal, [Terms of Service](https://fal.ai/legal/terms-of-service), last updated 2026-09-08 (standby route) | Output must be used lawfully and without infringing; third-party model terms may also apply (section 14). The [ace-step model page](https://fal.ai/models/fal-ai/ace-step) is labelled for commercial use. | An express assignment of output to the customer was not found. The ACE-Step model licence was not read. |

The chain for a Crun song: Veyrnox, Crun, what the 2026-11-23 probe suggests is kie.ai (audio came from `audiostream.kie.ai`), then Suno. No published document in that chain was found that lets our user put the song in a published video. Crun's written answer, a precondition in `docs/runbooks/crun-suno-music-activation.md`, was recorded as still pending at the 2026-11-23 activation and is not in the repository.

**Owner statement, 2026-11-29:** asked about Crun's rights position, the owner answered: "yes they are ok to use for Suno". Version 1 therefore does not wait on this point and may use Crun Suno songs.

What that rests on is not recorded here: no written answer from Crun is in the repository or was seen when this ADR was written. Keep it with the activation record, as the runbook requires, and check that it covers sync into video, publication by our users and the upstream Suno licence. The published terms above still do not show any of the three.

## Decision

### Scope

1. **Song.** The caller's own stored Veyrnox song version, from a song-create offer (`ace-step`, `ace-step-1.5`), `operation = 'generation'` only, made without an uploaded source, a recorded voice or a custom voice profile. Covers, mashups, samples and mixdowns are excluded because their lineage can contain uploads. The server checks this and the serving supplier from our rows, never from the client.
2. **Length.** The user picks a part of 5 to 30 seconds.
3. **No performer photo, no lip sync, no start images, no uploads.** Shots are text to video.
4. **Format.** 9:16 or 16:9, 720p.
5. **No text burned into the video.** Lyric lines only pre-fill shot descriptions, which the user can edit.
6. **No paid call before the press.** The storyboard is built from the chosen look and the lyric lines by fixed templates, not by a language model.
7. **Off by default** behind `musicVideo` in `APP_RUNTIME_FLAGS` (the Worker is at its binding cap).

### Shots

Recommended: `veo-3.1-lite-kie`, 5 Credits for one 8 second clip. Shots run `ceil(seconds / 8)`; the last is trimmed in the join and costs the same. Its own audio is muted. Picture quality for this use has not been judged: the owner should see samples first (a paid call, not made here).

### Price

Values are the end state of replaying every migration on `main` at `3347eee3b` into a throwaway local database. Production was not read. All files are in `packages/db/schema/supabase/`.

| Row | Credits | Recorded supplier cost | Last set by |
|---|---|---|---|
| `veo-3.1-lite-kie` (8 s) | 5 | $0.0728 | `0380_veo_lite_crun_price.sql` |
| `veo-3.1-fast-kie` (8 s) | 9 | $0.1456 | `0386_crun_veo_fast_first.sql` |
| `kling-2.6-pro-kie` (5 s) | 18 | $0.2670 | `0584_kling_26_crun_first_again.sql` |
| `seedance-2.0-fast` (5 s) | 19 | $0.3246 | `0387_crun_seedance_fast_first.sql` |
| `kling-3.0-standard-i2v` (5 s) | 24 | $0.3398 | `0558_kling_standard_crun_first_active.sql` |
| `flux-2-pro` (still) | 2 | $0.0243 | `0581_crun_first_flux_avatar.sql` |
| `editor-server-render` (join) | 10 flat | $0.01 per rate unit | flat 10: `0547_editor_flat_10_credits.sql`; 720p unit of 15 s: `0396_editor_server_render.sql`; cost: `0400_editor_server_render_provider_cost.sql` (`0617_editor_render_4k60.sql` only added 4K) |
| `clip-edit` (per unit) | 2 | $0.0010 | `0545_one_credit_models_now_two.sql` |
| `ace-step` (the song, bought earlier) | 4 | $0.0536 | `0621_reactivate_verified_music_offer.sql` |

Whole video, shots plus the 10 Credit join, song not included:

| Shot model | 15 s | 30 s |
|---|---|---|
| **Veo 3.1 Lite (recommended)** | 2 shots, **20** | 4 shots, **30** |
| Veo 3.1 Fast | 2 shots, 28 | 4 shots, 46 |
| Kling 2.6 Pro | 3 shots, 64 | 6 shots, 118 |
| Seedance 2.0 Fast | 3 shots, 67 | 6 shots, 124 |
| Kling 3.0 Standard with a Flux still per shot (not version 1) | 3 shots, 88 | 6 shots, 166 |

For Veo Lite, recorded supplier cost is about $0.17 for 15 s and $0.31 for 30 s, against $0.66 and $0.99 at the $0.033 reference Credit. These are catalog figures, not invoices. One exception: the Veo Lite standby route (kie) costs $0.15 a shot, over the 50% floor for 5 Credits ($0.0898), so version 1 either does not fail over to it or the owner accepts that (open decision 5).

The app computes no price. A quote RPC reads the catalog rows in SQL, stores each line and the total, and the receipt shows those lines.

### Ledger design

A music video is **one request that owns several ordinary jobs**: one per shot and one for the join.

This departs from ADR-0029 (one debit, all-or-nothing refund) on purpose. Per-shot refunds cannot be done on one job: the ledger allows one refund per job (`ledger_entries_one_refund_per_job`) and `ledger_refund` locks and closes the job. Separate jobs use `ledger_debit` and `ledger_refund` unchanged, as the two-candidate song pair did before ADR-0379.

- **Tables** (RLS forced, service-role only, classified in `scripts/test-account-deletion.mjs`): `music_video_quotes` (song version, part, look, shots, line prices, total, expiry), `music_video_requests` (quote, `UNIQUE (user_id, idempotency_key)`, status, join job), `music_video_shots` (request, ordinal, job).
- **One press, one transaction** (`music_video_submit`): lock the user, return the existing request on replay, refuse a changed price (`PRICE_CHANGED`), a Frozen account, an ineligible song or too many open requests, then `ledger_debit` once per shot and once for the join, with keys derived from the request and the standard rate limit on every call. Any refused debit raises and rolls all of them back. The user is never partly charged.
- **Limits count jobs, not presses.** Both limiters count job rows, so a 30 second press uses five of the ten generation slots per 60 seconds and five of the 30 in-flight slots (`0434_abuse_cost_guards.sql`), the waiting join included. Too few slots refuses the whole press before anything is charged. No limiter is changed.
- **Dispatch** is durable and fenced, as `crun_dispatch` is: the payload is frozen in the debit transaction, a paid submit is never retried, and an unknown outcome is held for an operator. Provider spend limits apply per shot.
- **A shot fails** (refusal, supplier failure, never sent by its deadline, or still pending 45 minutes after the press): `ledger_refund` that job only. The 45 minute rule is the one every Crun video job already follows (`lib/crunSweep.js`, which would pick shots up). It is not the song rule of ADR-0376, which holds accepted tasks. A supplier that finishes late may still bill us.
- **An unknown submit outcome** stays with the dispatch record and an operator; neither sweep may refund it on its own.
- **The join** starts only when every shot is stored. Its job waits in `DEBITED`, so `sweep_stuck_jobs` (15 minutes today) must skip it, and a request deadline refunds a join that was never started. A busy render service delays until that deadline.
- **The join has two clocks.** The render sweep (`lib/editorServerRenderSweep.js`) and the upload grant (`0617_editor_render_4k60.sql`) both time a render from the job's `created_at`, allowing 45 minutes. A join created at the press could start with little or none left. For music video joins both must time from a stored render start.
- **If any shot ends refunded:** the join is not run and its job is refunded. Stored shots stay in Library and stay charged. The user can redo the missing shot: a new quote for the missing shot plus a new join, reusing stored shots. Nothing is redone or charged automatically.
- **The join fails** (render failure or timeout): refund the join only. Shots stay. A new join is a new quote.
- **A shot the user dislikes** but that succeeded: redo is a new paid shot and a new join. No refund.
- **Cancel:** unsent jobs are refunded; accepted supplier tasks are not.
- **Retries from the client** follow ADR-0374: one idempotency key belongs to one request body until its outcome is known.
- **Deletion:** `delete_user_job` refuses a song or shot job that an open request uses.
- Free and Subscription Credits follow the existing bucket rules per job. No free allowance. `reconcile_balances()`, `reconcile_free_credits()` and `reconcile_subscription_credits()` need no change and must return zero rows.

Tests required before the flag: all-or-nothing admission, a press refused by each limit, replay, one shot failing, a shot pending past 45 minutes, an unknown submit, join failing, cancel during dispatch, both sweeps running while the join waits, a join started late that still uploads, and price change between quote and press, all against a real Postgres.

### Moderation

- **Text in** (look, every shot description, lyric lines used): screened before any debit; a refusal charges nothing and names the shot. Recommended: OpenAI's moderation endpoint, already used for image scans, failing closed. Sending prompt text there is a new use that needs a privacy page check.
- **Shots out:** the supplier's own filter applies; its refusal is the typed `provider_moderation` and refunds that shot. Our `content_scans` queue takes images only (`0289_content_scans.sql`), so **no Veyrnox scan sees a video**. This matches other video generation today.
- **Publishing:** the feature adds no publish button, but shots and the joined video are ordinary video Assets, so the existing Publish API accepts them (`create_social_post` takes any owned video job). They are not private-only, and no scan runs before they are posted (open decision 7).
- **Lyrics:** not drawn on screen in version 1. Burned-in lyrics need their own text screening and review.
- **Real people:** no photo input, but a description can name a person. The acceptable use policy, supplier filter, reports and holds apply. The result and its shots honour holds like any Asset.

### Joining shots to the song

| | Browser | Server (ADR-0261) |
|---|---|---|
| Cost | No render charge | 10 Credits, flat |
| Phones | Weak; the app must stay open; mobile needs native work | Same result on web and mobile |
| Leave and come back | No | Yes |
| One press | The user must return to finish | Yes |

**Recommended: server.** The repository's production config has `serverRender` on since the ADR-0261 amendment of 16 November 2026; the design brief's "production flag off" is out of date. The live Worker was not checked. `clip-edit` is not used: its audio input places a soundtrack in the output but does not pick a part of the song.

Needed before build, none verified: a render with four muted 8 second clips and a trimmed part of an MP3 song through the translator; a service path that attaches the document to the already-debited join job without a second debit (`admit_server_render` debits itself); queue behaviour with one render at a time. ADR-0261 also lists Concat's AGPL licence as undecided; its amendment opening export does not record a legal read.

## Consequences

- A 30 second video shows up to five debit lines (four shots and the join) and any refunds separately. The receipt and Library must group them.
- A failed shot can leave a user paying for clips and no finished video until they redo it.
- Shots with no shared start image may not look like one video.
- More supplier calls per press means more partial failures than any current product.

## Alternatives rejected

| Option | Why not |
|---|---|
| One job, partial refunds | Changes `ledger_refund` and a ledger uniqueness rule |
| ADR-0029 all-or-nothing | Contradicts the accepted per-shot refund |
| Debit the join after the shots | A second charge after one press, and the balance may be gone |
| Start image per shot | Roughly three to five times the price; not needed to prove the flow |

## Owner decisions (2026-11-29, all recommendations accepted)

1. Rights: Crun is OK for Suno (owner).
2. Shot model: Veo 3.1 Lite at 20 / 30 Credits. Samples are still to be seen before activation.
3. A failed shot: stop and offer a redo.
4. A user who gets clips but no video: shots stay charged.
5. Veo Lite standby route: no failover.
6. Text screening: OpenAI's moderation endpoint, failing closed.
7. Videos no scan has seen can be posted through Publish, as for other generated video.
8. Join on the server at 10 Credits.

## Still open

- File Crun's written answer with the activation record, and read the fal standby route's own model licence.
- Check the privacy page wording for sending prompt text to the screening provider.
- Whether Concat's licence question must be closed first. No recommendation was recorded, so it was not part of the acceptance.
- Paid sample calls need the owner's separate approval.

Accepting this ADR approved the design. It does not turn anything on or approve paid test calls.


## Amendment: admission pre-build checks (2026-11-29)

Slice 3 must prepare the existing join job before `finalize_server_render` can store it. Set `inputs.kind` to `editor-render`. Set the inputs `document`, `resolution`, `seconds`, `prompt` (the library label), `output_id`, and `output_key`. The document needs `canvas.aspect_ratio` and `canvas.frame_rate`. Set the column `editor_render_output_key` to the same output key. Call `job_submitted(id,'concat-render','er_'||id::text)` to set `provider`, `state='SUBMITTED'`, and `provider_job_id`. The upload grant supplies `inputs.upload_size`. Pre-build checks showed that this prepared job can be stored without a second debit. It keeps one ledger row. A busy render service can return a SUBMITTED job to waiting.

Unused quotes and their prompts are only removed on the user's next quote or at account deletion. Slice 2 owes a periodic cleanup.

There is a third render clock. `observe_server_render` takes its three-minute launch grace from `created_at`. Slice 3 moves all three clocks to a stored render start.

`crun_dispatch` accepts only Suno. Shots use their own `music_video_dispatch` table. The Suno path is untouched.

No table stores song length. The Worker measures the stored audio.

Each user may have at most two open requests. Slice 3 refunds a join that has not started 90 minutes after the press.

Songs prompted from an uploaded recording through audio inspiration (0608) cannot be distinguished from other generated songs by their rows. They carry no uploaded audio. The eligibility check accepts them. This remains open for the owner.

## Amendment: shot dispatch and cancellation (2026-11-30)

Slice 2 adds service-only fenced shot dispatch: one CreateTask per claim, no failover, unknown outcomes held for fenced operator reconciliation. Unsent shots expire after 20 minutes or five deferrals; cancellation refunds only unsent shots and the unsubmitted join, including a boundary call that later confirms it was not sent. Recovery and expired, unreferenced quote cleanup run even with Crun disabled and quietly skip before the migration exists. Accepted shots use the existing video completion path and its 45-minute clock from the press; projected shots retain the 120-minute generic backstop. Polling depends on the `veo-3.1-lite-kie` route to `crun:google/veo3-1-lite-t2v` being present in the sweep's `model_routes` query (`supplier=crun`, `limit=50`). The host verified an active route and 27 Crun route rows in the replayed database; if the route disappears or the Crun route count grows beyond 50, shot discovery needs review. A failed async task is failed and refunded, never resubmitted or failed over. The waiting join retains today's generic sweep behaviour until slice 3 supplies its request deadline. No route, UI or activation is added.

## Amendment: prepaid join and independent render clocks (2026-11-30)

Slice 3 adds the service-only join path, with no route, UI, configuration or activation change. The minute Worker always settles waiting joins when database credentials exist. Launch requires both editor render admission and recovery enabled and a configured runner. It selects at most one eligible join per tick, measures the stored shots sequentially (50 MiB maximum per source), validates the document, signs sources through the existing signer, and transitions the already-debited job before launching Concat. There is no second debit and no redo quote in this slice.

Every shot must be STORED with exactly one available asset; the song, shots and account are checked again under the job locks at start. The Worker declares each shot's real video frame count, mutes it, and takes at most 240 frames per shot at 30 fps. Picture and song end together at the smaller of requested length, available shot coverage and remaining song frames. More than one second missing, unmeasurable footage or an invalid document refunds only the waiting join. Storage configuration, credential, transport and unrecognised read errors defer instead; only definite missing objects or verified size/shape mismatches refund immediately. A GET body size mismatch requires one HEAD check confirming a stored length different from the recorded size; otherwise it defers. The measured host Concat proof accepted a single trailing black frame within the existing 0.1 second inspection tolerance.

A waiting join refunds once if a shot is REFUNDED, or after 90 minutes from the press. FAILED shots await their own refund. Selection excludes expired requests even when settlement has a backlog; locked start rechecks wall-clock expiry and returns JOIN_EXPIRED without changes. Failed settlement rows back off independently. Submitted joins belong to normal editor recovery. Upload's 45-minute deadline, observation's three-minute launch grace (both branches), and Worker recovery age use `coalesce(editor_render_started_at, created_at)`; ordinary renders retain their original clocks.

The service-only `music_video_defer_join` RPC sets `join_retry_at` for a still-DEBITED, provider-NULL join. The Worker defers unsuccessful waiting start attempts for 120 seconds, including storage/signing errors and admission refusals. Selection skips that join during the deferral so younger eligible joins, including other users' joins, can start on subsequent ticks. The 90-minute deadline still applies.

Only `render_busy` releases a submitted join with no upload grants for a 120-second retry. Restart keeps its immutable output UUID/key and resets render observations, grants and start time. Other launch/render failures use existing refund and cleanup. Known gap: a render submit failure other than busy refunds the join, while this release has no redo path. Joining cannot be cancelled: both request cancellation and `fail_server_render('user_cancelled')` refuse it; the editor DELETE handler already maps that refusal to 409 before cancellation or cleanup.

The owner-approved join cap is 52,428,800 bytes. Admission reserves it, and capacity, callback, upload grant and finalization recognize music joins. Audit found the original `editor_library_renders_size_bytes_check` still capped every row at 25 MiB; 0632 widens it only for a linked music-video join, using an immutable render-row provenance bit validated at insertion so later request cleanup cannot invalidate stored rows. Its library readers and `server_render_source` impose no additional 25 MiB read limit. Ordinary admission/upload/finalization limits remain unchanged, including the pre-existing 4K table-cap inconsistency outside this slice.

Cancellation audit: `get_user_job_cancel` and `cancel_user_job` require a fal or Suno dispatch record, which these shots/joins do not have, so the generic jobs route already refuses them. Generic unknown-submit reconciliation now refuses join IDs as well as fenced shots. The generic stuck sweep additionally skips provider-NULL DEBITED joins; its existing protection for unprojected shots remains. Provider pollers select submitted provider jobs, and editor recovery selects `concat-render`, so neither starts or refunds an unsubmitted join. Accepted shots keep the existing provider timeout/backstop; genuine submitted render failures still refund only the join.

## Amendment: explicit redo and shared-shot lifecycle (2026-11-30)

Slice 4 adds database-only redo in `0643_music_video_redo.sql`. A settled source
can quote selected replacement ordinals and one new join. A successful disliked
shot stays charged; a refunded shot must be replaced; a failed join can reuse all
shots. Reuse requires an owned, undeleted STORED job with exactly one unheld asset,
no unreleased job/key evidence hold, and either no expiry or one more than
24 hours away. Cancelled sources with running
or unresolved shot dispatches cannot be quoted or submitted again.

Normal and redo quotes call the same private quote writer: validation, catalog
pricing, advisory lock 627, cleanup and the twenty-quotes/ten-minute window have
one definition. Source provenance and replacement ordinals are immutable. Submit
keeps the existing owner fence 261, admission/capacity/spend/rate limits and atomic
ledger calls, rechecks reusable jobs/assets under locks before its balance lock,
and rejects erased prompt/look text before any debit. Replay returns the same
ordered shot IDs. The new request owns only replacement shot jobs and its join;
`music_video_reused_shots` holds the other ordinals without unique job ownership.
No-shot redo is immediately eligible for the existing join selector.

Latest-definition shot-reader audit (0634–0636, plus repository-wide search):

| Function | Meaning and decision |
|---|---|
| `music_video_submit` | Insert only bought shots/dispatches; replay and returned IDs use all shots in ordinal order. Redo inserts separate reuse rows. |
| `claim_music_video_dispatch` | Bought shots; unchanged selection and cancellation recheck. |
| `record_music_video_dispatch` | Bought shots; unchanged job-to-owning-request cancellation lookup. |
| `recover_music_video_dispatch` | Bought shots; unchanged selection and cancellation lookup. |
| `music_video_cancel` | Bought shots; unchanged lock/refund/dispatch loops. Never cancels reused jobs. |
| `private.music_video_job_settled` | Job-to-request mapping remains bought shots or own join. Completion check now reads all shots. Reused jobs were already terminal at admission. |
| `private.music_video_join_sources` | All shots; changed asset projection, completeness and availability checks to the combined reader. |
| `music_video_next_join` | All shots through `music_video_join_sources`; no body change needed, including zero-replacement redo. |
| `music_video_start_join` | All shot job locks now use the combined reader; availability recheck uses `music_video_join_sources`. |
| `music_video_settle_joins` | All shots; both refunded-shot checks use the combined reader. Only refunds the new join. |
| `delete_user_job` | All own/reused/join memberships and their descendant requests; changed refusal and text erasure. |
| `private.music_video_quote_immutable` | Bought-shot provenance identifies erased text; permits only blanking matching text in that quote or descendant quotes. New provenance columns remain immutable. |
| `private.music_video_forget_erased_user` | Physical ownership cleanup; remove reused rows before owned shots, requests and quotes. Deferred source FK permits the quote/request cycle. |
| `private.music_video_render_guard`, `private.music_video_join_job` | Join provenance only; no shot reader and no change needed. |
| `private.refund_music_video_dispatch`, `reconcile_music_video_dispatch_unknown` | Individual bought job/dispatch only; no request-shot expansion. |
| `private.music_video_refund_join`, `music_video_fail_waiting_join`, `music_video_release_join`, `music_video_defer_join` | Own join only; unchanged. |
| `sweep_stuck_jobs`, `reconcile_provider_submit_unknown` | Job/dispatch and join identity checks; unchanged, never redispatch reused shots. |
| `purge_music_video_quotes` | Unused quote deletion only; new outgoing source FK does not obstruct cleanup. Unchanged. |

The new combined reader is `private.music_video_request_shots`. Redo source and
usability helpers use it; new membership/live helpers combine own, reused and
join jobs. A live request is open, has a nonterminal participating job, or has an
own READY/STARTED/UNKNOWN/ACCEPTED dispatch, irrespective of request status.
Deletion refuses any job with a live own/reused request or live descendant along
quote provenance, including replaced ordinals and cancelled descendants. It
reads membership without locking, takes fence 261 only for music video jobs,
then locks the job and rechecks membership/liveness. Manual editor accounting
jobs never gain this fence while their callers hold job locks.

Deletion walks quote descendants deepest first, blanks each matching ordinal's
prompt and look, and clears matching bought-shot dispatch payloads. Distinct
replacement text is retained. Unused quotes are included; a subsequently
submitted scrubbed quote refuses before charging. The immutability trigger
checks deleted-job provenance rather than accepting an arbitrary text update.
Erasure classifies reuse rows as ERASED and NOT_EXPORTED and leaves the ledger
untouched.

No Worker change is needed: `lib/musicVideoJoin.js` consumes the ordered `shots`
array from the selector without querying ownership tables; the timeline builder
uses that same array. This slice adds no routes, UI, flags, configuration or
supplier calls. Each earlier music-video suite reapplies every migration after
0636 following its historical replay, and asserts that submit and join-source
bodies use the redo definitions before behavioural tests. The new suite applies
0643 twice and covers billing, reuse, cancellation, deletion races, manual-editor
lock isolation, erasure, privileges and reconciliation on real Postgres.

Two limits of redo are deliberate. Deleting a shot blanks its prompt and the look
only in quotes that carry that shot's text: a redo that replaced the text keeps
its own look. A redo that buys no shot still needs the shot model to be on sale.

## Amendment: API, text screening and one notification (2026-11-30)

Slice 5 adds seven routes under `/api/v1/music/videos` and `0644_music_video_api.sql`. No UI, configuration or
activation. `musicVideo` in `APP_RUNTIME_FLAGS` gates song, quote, redo quote and submit with 404
`music_video_unavailable` before the body is read. List, detail and cancel stay open, so paid work is always
reachable, and the shot and join cron work is not tied to the flag.

**The look reaches the supplier.** It was stored but never sent. `music_video_submit` now sends the look, a line
break and the shot text (at most 1,001 characters) in the job and in the frozen dispatch payload. The request
builder sets no shorter limit; the supplier's own limit has not been tried.

**Screening.** OpenAI's moderation endpoint receives the look, each shot text and each composed prompt as separate
strings in one request before the quote exists. It fails closed, refuses any flagged input naming only the field,
and logs only the outcome and the field. A redo screens the look and every redone text, kept or new; kept text is
read by the server and never sent back. Stored text can only be blanked between screening and quoting, and blank
text cannot be bought. Only `lib/musicVideoApi.js` names the quote RPCs, and a test holds it to that. Submit takes a
quote id and no text, so it cannot buy text that was not screened.

**Length.** The server measures the stored song: an MP3 frame by frame (25 MiB at most), a WAV from its header and
verified object size. Other types are refused. A failed transfer is 503. A redo reuses the measured length.

**Admission.** After the replay branch and before any debit, submit refuses an account with AI disabled, and applies
the lower of ten, the account limit and the global limit to the purchased shots and the join. A press the limit can
never hold is 403 `generation_limit_too_low`. The `generation` runtime switch stops a new press (`feature_paused`),
never a replay. Whitespace-only text cannot be bought. `check_generation_rate_limit` is not
called, because it would refuse a paid replay. Song and quote routes take one slot of the upload window (0116) first.

**Unknown acceptance.** A thrown, empty or malformed submit answer is 503 `music_video_acceptance_unknown`: repeat
the same key and body. List and detail return the key, so a committed press can be found with the flag off.

**Receipt.** Lines come from the ledger, in SQL. A reused shot costs the redo nothing and has no line in it.
`refunded_credits` is the ledger refund: the part an ended subscription cycle paid for is expired again in the same
call (ADR-0064), so it may not be spendable.

**Notification.** The join speaks for the video, once: shots never notify, a refunded join sends one failure, a
cancelled request sends nothing. A join's two hour window starts with its render. A failure says "Open Veyrnox to see
what was refunded", because stored shots stay charged.

Known limits. Every shot of one video starts with the look, so Library labels of its shots look alike; Library and
Your Wins list each shot as a creation. Deleting one shot does not remove the look from its sibling jobs.

**Launch condition completed 3 December 2026:** the privacy page now explains that the look and shot text, including lyric lines used in a shot, is sent to OpenAI's moderation API before a purchase. It also states the default abuse-monitoring retention and training policy. The production `musicVideo` switch can now be enabled.

## Amendment: web screens and grouping (2026-11-30)

Slice 6 adds three pages (served by the existing `/app/music` route and loaded in the browser only, because every new route costs the Worker about 90 KiB), behind the same `musicVideo` flag, and `0650_music_video_grouping.sql`. No configuration, activation,
ledger, quote, submit or sweep change. `/app/music/videos` and `/app/music/videos/new` answer 404 when the flag is off,
and the Music tab and song action are absent. `/app/music/videos/:id` stays open, because paid work must be reachable;
redo is hidden there when the flag is off.

**Storyboard.** Four framing templates, in the reader's language, filled with lyric lines spread evenly over the song, or
with fixed scenes for an instrumental. The look is not in them, because the server adds it to every shot. Eight looks fill
the look box. Nothing is sent before the person asks for the price. An edited box is kept when the part changes.

**Press.** One key belongs to one quote. It is saved per account in the browser, one record per press, before the request
leaves; a press that cannot be saved is not sent. It is removed only when the outcome is known, and the outcome is saved
first, so a form still open in another page or tab knows it was bought and does not offer it again. A press on its way is
told apart from a lost one. A lost one can be looked up by key in the list or sent again with the same body, and no other
quote can be pressed meanwhile. Repeating never makes a new key: if the saved press is gone it was settled elsewhere, so it
is only looked up. After an unknown outcome only a refusal that ends the quote (expired, used, gone) is believed, and only
once the list was read and does not have the key; every other answer leaves it unknown, and no wording beside it says that
nothing was charged. A bought press whose outcome the browser would not save keeps its key for the next page. While a
press is unresolved no new price can be asked for. Nothing is sent, and no answer is believed, as another account. The refusals the browser knows are
tested against what the API handler really answers. Clearing the browser's site data while an outcome is
unknown loses the key; the video, if it was bought, is in the list and in Library.

**Wording.** Each refunded shot, the join, each kept charge and each shot still running has its own line. Amounts come
from the receipt. A note says refunded Subscription Credits from an ended cycle expire again.

**Grouping (0650).** `list_user_jobs` adds `music_video` (press, shot or join, ordinal), and `GET /jobs` passes it on.
Library shows one card per press, its join, and neither hydrates nor polls the shots. A reused shot belongs to the press
that bought it. `read_your_wins` leaves shots out: a joined video is one creation, one never joined is none, and a redo
that finishes is another. Credits used is unchanged. The saved-export list skips music-video joins; reading one by id
does not. A joined video counts against the saved-export limit, so the video page can delete it and each clip through
`DELETE /jobs/:id` (nothing is refunded). The Library's own Delete is not on a music video's card, which stands for several jobs. A Library card never shows the join's own "refunded" state as the video's.
Editor and Publish pickers still offer single clips. Mobile lists are unchanged until its own slice.

**Prices (2026-11-30).** The 20 and 30 Credits in this record are no longer current. With the catalog reprice (PR 2824)
the owner accepted what the catalog then gives: a shot 23, the join 67, so 113 for 15 seconds, 159 for 30 seconds and 67
for a join-only redo. No screen holds a price; every amount is the server's quote or receipt line.

**A song removed while its video is made.** A waiting join is refunded at its deadline and the stored shots stay charged.
The video page says exactly that and needs nothing of the song. 0650 adds the song's title to the three reads (`song_title`); it is
nothing once the song row is gone, and the screens then show the date. Library says Running, not Queued, for a video whose
shots are being made.

Keep the feature off until mobile groups the shots: its lists show each one separately today.

## Amendment: one route file for the seven addresses (2026-11-30)

Each route file adds its own manifest to the Worker, and the seven of slice 5 took most of the space left under the
size budget (ADR-0353). `app/api/v1/music/videos/[[...videoPath]]/route.js` now answers all seven. Addresses, bodies,
the flag, the database functions and every successful answer are unchanged. What differs:

- GET, POST, PUT, PATCH and DELETE on a known address with the wrong method answer 405 `method_not_allowed` with a JSON
  body and `Allow`. It was an empty 405.
- Every address, known or not, asks for a caller before it answers anything (401), and is `no-store`, apart from OPTIONS.
- OPTIONS lists the methods of all seven addresses together.
- An address is matched only as written. Next decodes the segments of a catch-all and drops a lone `index`, so the route
  compares them with the request's own path and answers 404 when they differ: `%73ubmit` never reaches submit, and an
  encoded id, which used to be decoded, is not found.

The route inventory and the telemetry allowlist keep the seven patterns through
`scripts/route-inventory-aliases.json`, so no migration is needed. A test holds those rows and the
names in the route file to one list.

## Amendment: the finishing pass gets the song, not the assembly's sound (2026-12-04)

The first live purchase (152 Credits, one 8-second shot) came out silent. The song and the shot were audible; the
Concat assembly stored in R2 was already silent (mean -91 dB), and a paid `latentsync` probe showed it keeps whatever
audio it is given (an MP4 in the audio slot: -18.8 dB, a WAV: -21.7 dB). So the silence was made by the join, and
the finishing pass was handing that silence back to fal as its audio.

Decision: the finishing pass keeps the assembly as `video_url` and sends the song segment the video was cut to as
`audio_url`. Migration 0662 only adds `song` (`r2_key`, `mime_type`, `size_bytes`, `start_ms`, `seconds`) to the
claim's JSON; selection, locking, prices and refunds are 0658's. The Worker reads the retained song, cuts whole MP3
frames for `start_ms` to `start_ms + seconds` (`lib/mp3Slice.js`, no decoder; `lib/wavSlice.js` for a WAV song) and
sends them as an inline `data:audio/...` URI, so no new object is stored. The purchase flow admits ACE-Step MP3 and
WAV songs up to 25 MiB (`lib/musicVideoSong.js`); the finisher accepts exactly that set.

- A claim with no `song` key at all (the Worker deployed before 0662) keeps the previous inputs. After 0662 `song` is
  always present: `null` means the song is gone (for example a takedown after admission), which refunds the finishing
  line like any other unusable song, never the assembly's silent audio.
- A read that fails or stalls (30 s signal on the GET itself) defers the claim; a confirmed missing object (R2 404)
  and a song that cannot be cut over the whole requested range (damaged, or shorter than the range) are a refused
  submit, so the prepaid finishing line is refunded with `song_audio_unusable` instead of shipping silence.
- The runner-side `audio_mux` of #2950 stays as a harmless, unused field; it needs a Fly redeploy to do anything.
- Unproven until a paid run: a real cut MP3 as `audio_url` (probe `C_mp3_cut_as_audio`) and the end-to-end video.

## Amendment: the finishing pass runs on Crun's Vidu Lip Sync first (2026-12-05)

The 2026-12-04 proof video (sound fixed, ADR amendment above) was watched by the owner: the lip sync was visible but
weak. The same stored shot and song cut (0:20 to 0:28 of "Harbour Lights") went through Crun's Vidu Lip Sync
(`vidu/lip-sync`: a video link plus an audio link). A paid probe cost 24 Crun credits (about $0.12, at about 206
credits per dollar) against about $0.20 for fal's `latentsync`, and the owner judged it better by eye and ear. This is
one shot and one song: it is not a benchmark, and 8 s is under Crun's recommended 10 to 120 s.

- **Crun first, fal as the fallback.** When `CRUN_ENABLED` is `"true"` and `CRUN_API_KEY` is set (no new binding;
  the Worker is at its cap) and the claim carries a song, the Worker stages the exact cut in R2
  (`music-video/lip-sync-audio/<job id>.mp3|wav`, a random-UUID key), signs it for 15 minutes with the assembly's
  link, and submits `crun:vidu/lip-sync`. A definite Crun refusal, or a failure to stage or sign (nothing submitted),
  falls back to fal's `latentsync` with the inline cut as before. An unknown Crun outcome is never retried on fal,
  which could pay twice: it is recorded `UNKNOWN` and the existing 30 minute settlement refunds it.
- **A 505 is the exception (added 2026-12-14).** When Crun answers 505 ("Feature Disabled") and the reply
  holds nothing but that code and a text (`data` absent or empty), the finishing line is recorded `REJECTED` and
  refunded once; it does not go to fal. This is the same rule as for every other Crun order. A 455 (maintenance) with
  such a reply still falls back to fal, as before. A 455 or 505 that holds anything else is an unknown outcome.
- **Price unchanged.** The finishing line stays the catalog's `latentsync` price (62 Credits); only our supplier cost
  falls. The admission, prepay, refund and settlement SQL of 0658 and 0662 are untouched.
- **Migration 0664.** `record_music_video_lip_sync` takes `p_supplier` (`fal` default, `crun`; anything else is
  refused with no change), so an old Worker's five-argument call still means fal. It also records a standby
  `model_routes` row (`latentsync`, `crun:vidu/lip-sync`, about $0.1165) because the Crun poll sweep finds its jobs
  through Crun's routes; a standby route is never chosen for dispatch (0369). Completion is the sweep's existing
  `completeJob` path: no webhook, an MP4 copy into R2.
- **Known limits.** The staged audio object is about 150 KB per video. The asset reap queue would delete it before
  Crun fetches it, so it is not used. Instead `reapStagedLipSyncAudio` (`lib/musicVideoLipSync.js`, run from the
  five minute tick, no migration or binding) lists `music-video/lip-sync-audio/` in R2 once an hour and deletes every
  `<uuid>.mp3|wav` older than 24 hours (up to 1,000 keys a run; other keys are never touched). Crun fetches within its
  15 minute link and an unanswered submit is refunded after 30 minutes, so a day-old cut is never needed. Deleting
  when Crun refuses is unchanged. Idempotent; a failed delete is retried the next hour. The 15 minute
  link assumes Crun fetches the audio soon after submit, which the probe (a tunnel, always live) did not prove.
  Crun's recorded cost is a probe reading, not an invoice.
- **Rollback.** Restore 0658's `record_music_video_lip_sync` and delete the route row, or unset `CRUN_ENABLED`: the
  Worker then uses fal as before. Jobs already with Crun finish through the sweep.

## Amendment: beat-synced cuts and lyric captions (2026-12-06)

Status: Accepted for build behind `musicVideoBeats` (an `APP_RUNTIME_FLAGS` key; absent = off).

- A quote may carry `cuts_ms` (one cut per shot boundary, every segment 2..8 s, measured from the part start),
  `captions` (1..10 lines of `{text,start_ms,end_ms}`, text 1..120 characters inside the Basic Multilingual Plane,
  no control character or line separator, each at least 500 ms, sorted, not overlapping, inside the part) and
  `caption_style` (`bottom`, `middle` or `top`; required with captions). The bounds equal the schema-v2 render
  document (`maxTexts` 10, `maxTextChars` 120), so the join never refuses what the quote accepted. Migration 0666
  adds the columns, CHECK constraints and the overloads; the older eleven- and nine-argument functions stay as
  wrappers, so a Worker built before 0666 keeps quoting.
- The length stays a whole number of seconds and the shot count stays `(length+7)/8`. Cuts only move inside the
  spare time (`shots*8 - length`); a part that is an exact multiple of 8 s has none, so it keeps even cuts and the
  web offers a one-second-shorter part.
- **Price, ledger and refunds do not change.** The total is the same formula with or without the new fields
  (`tests/musicVideoCutsCaptionsMigration.test.mjs`, the acceptance suite). Dispatch payloads to the supplier are
  unchanged: cuts and captions only change the join timeline (absolute frame boundaries at 30 fps, rounded once;
  if a segment is longer than its shot, the old sequential fill is used and the join still succeeds).
- Caption text is screened with the look and shot text in the same request, failing closed, field `caption`.
- Redo keeps the source quote's cuts, captions and style. Deleting a creation clears the captions with the prompts
  and the look; the immutability trigger allows only that.
- The browser finds the beat and the words on this device: a beat tracker on the decoded part
  (`app/veyrnox/_lib/music/video/beats.mjs`) and the existing local Whisper worker for the words, aligned to the
  song's saved lyrics (`captions.mjs`). No paid call, no new host. Phones are unchanged: even cuts, no captions.

## Amendment: cost check, per line (2026-12-06)

Read only; no price changes. Recorded costs on this base, per line of the first 8 s 9:16 720p video (152 credits):

| Line | Source of the recorded cost | Recorded cost |
|---|---|---|
| Shot (Veo 3.1 Lite on Crun) | `veo-3.1-lite-kie` route, `crun:google/veo3-1-lite-t2v` | read the live `model_routes.cost_per_unit`; not in a migration on this base |
| Join render | `editor-server-render`, migration 0400 | `provider_cost_per_unit` 0.0100 per second, noted there as far above the real Fly cost |
| Lip-sync finishing pass | Vidu Lip Sync on Crun, migration 0664 | 24 Crun credits, about $0.12 (paid probe 2026-12-05, not an invoice) |
| Lip-sync standby | fal `latentsync`, migration 0664 | about $0.20 |

The shot line is the one that sets the price and it is not readable from the repository. The next step is a
read-only query of `model_routes` on production for `veo-3.1-lite-kie`, then a compare against a Crun invoice.

## Amendment: lyric timing on the server (proposed, 2026-12-06)

Status: **Proposed.** Nothing here is reachable in production. It waits on the probe below and on the owner's choice
of how the new supplier calls are paid for.

**Why.** Captions are hidden (#3020) because the local Whisper model cannot hear sung words reliably. The aligner
(`captions.mjs`), the quote's caption fields (0666) and the join's text layer all work; only the timing source fails.

**Proposal.**
- A song version that is the unedited output of a Crun Suno job has its Crun task id (`jobs.provider_job_id`) and
  its Suno track id (`music_supplier_tracks.supplier_track_id`, 0632). For those, Crun's Suno vocal split
  (`crun:suno/vocal-separatio`, vocal mode, two stems) gives a clean vocal. The adapter route exists
  (`lib/crunSunoSeparation.js`, `packages/adapters/crun.js`); there is no catalog row, so nothing can call it.
- ElevenLabs Scribe v2 (the `elevenlabs-scribe-v2` row Smart Cut already uses) transcribes the vocal stem with word
  times, and `alignCaptions` places the song's stored lyric lines on them. A line that cannot be placed is dropped,
  as today.
- The stem and the word times are kept per song version, so one song is split and transcribed once, however many
  videos and redos use it. The stem is also the better input for the lip-sync finishing pass (it carries no drums
  for the mouth to follow); that switch is a separate change.
- A song with no Suno track id (fal standby takes, edits that move time) gets Scribe on the full mix if the probe
  shows that is good enough, otherwise no captions, as today.

**Money (owner decision).** Two supplier calls per song version. Options: (a) one catalog-priced "lyric timing" line
in the music video quote, charged on the first video of a song version and refunded on any supplier failure, with
the idempotency and refund-path tests the money spine requires; (b) absorb the cost. Recommended: (a), priced once
the probe has recorded the supplier cost.

**Probe.** `scripts/probe-music-video-lyrics.mjs` (Crun and fal keys, paid): one 45 s Suno song with known lyrics,
its vocal split, and Scribe on the mix and on the stem, each aligned with the real aligner. Rule: the source that
places at least 7 of 8 lines, with starts that sound right against the mix, is the one to build; if the mix alone
does, the split is skipped and the price is one call.

**Probe result (2026-12-06, owner ran it).** Scribe on the full mix placed 8 of 8 lines; Scribe on the vocal stem also
placed 8 of 8. Every line's start on the mix was within 0.06 s of its start on the stem (seven of eight within
0.02 s). By the rule above the split is skipped: lyric timing is one Scribe call on the full mix, and it no longer
depends on a Suno track id, so it covers every song version with stored lyrics. The vocal split route stays in the
adapter, uncatalogued, for the lip-sync finishing pass. One song, one genre (pop with a clear lead vocal); a dense mix
or rap is not yet tested. Supplier cost to be read from the fal dashboard before the line is priced.

**Owner decision (2026-12-06): charge it.** The charge reuses the existing paid transcription instead of a new quote line.
`/api/v1/editor/speech-analyses` (Best Cut mode, `BEST_CUT_ENABLED`) already admits an owned stored job as its source,
prices from the `elevenlabs-scribe-v2` row per started 60 s block, debits, refunds on any supplier failure, and reuses
a finished analysis of the same file (fingerprint cache) at no charge. The music video song is such a job
(`private.music_video_song`: a stored `ace-step` / `ace-step-1.5` job with an MP3 asset), so the first video of a song
pays one Scribe line for the whole song and every later video or redo of it reuses the result. Scribe's analysis
chunks are single words in seconds, which is the aligner's input. No migration, no new debit or refund path: the
money spine is unchanged. The music video page shows the line and its price before the person asks for it, and
`musicVideoCaptions` keeps gating the feature until a staging run passes.

## Amendment: joins refused as `render_invalid`; a failed assembly settles at once (2026-12-06)

Every production join on 2026-12-06 (request `664f3d30…` and an earlier one, both a Crun Suno song) rendered,
uploaded, and was then refused by the Worker's output check as `render_invalid`, refunded. No lip-sync request
reached Crun because the finishing pass waits for the assembly.

- **Cause.** The translator (`lib/editorServerRenderTranslate.js`) trimmed each clip's tail by
  `media.frames - in - len`, relative to *our* measured length. Concat sizes a new clip from its *own* probe of the
  file. A Crun Suno MP3 without a length header measured 88.656 s on our side and 92.7 s in Concat, so the song clip
  came out about 4 s too long (19.1 s for a 15 s video) and the export overran the length the Worker accepts. Songs
  from earlier suppliers carry an accurate length, which is why yesterday's joins passed.
- **Fix.** Each clip's tail is collapsed to Concat's floor (1/60 s) before the move and grown to exactly `len` after
  it, so the clip length no longer depends on either probe. `tests/editorServerRenderClipLength.test.mjs` replays the
  plan with Concat's trim rules at three song lengths.
- **One state on failure (migration 0670).** The finishing line used to be refunded by the next
  `music_video_settle_lip_sync` sweep, up to a minute later (33 s on the failed request). In between the page read
  "Joining 83%" beside "refunded" and the receipt still showed the 62 Credit finishing line charged.
  `private.music_video_job_settled` now refunds a finishing job still `WAITING` with no supplier id in the same
  transaction as the assembly's refund (`job_submit_rejected`, `ledger_refund`, code
  `music_video_assembly_failed`), so the request is `failed` with both refunds in one commit. Refunds stay one
  compensating row per debit; the sweep remains the backstop for a row it could not lock (`SKIP LOCKED`).
- **Rollback.** Restore 0658's body of `private.music_video_job_settled`: the sweep refunds as before.

## Amendment: the quote route enforces the beat and caption switches (2026-12-11)

Until now only the web hid cuts and captions when `musicVideoBeats` or `musicVideoCaptions` was off; a direct call
could still send them. The quote route enforces musicVideoBeats for cuts_ms and musicVideoCaptions for captions (400 feature_unavailable). Submit and redo-quote are not gated: a quote made while a switch was on can be submitted until it expires, and redo keeps the cuts and captions of the request it redoes, including requests made before this check existed.

The check runs after the `musicVideo` gate (404 `music_video_unavailable`) and the body parse (400
`invalid_request`), and before the configuration check, the rate slot, the song read and text screening, so a
refused body spends nothing. A missing or malformed `APP_RUNTIME_FLAGS` counts as off. `caption_style` alone is
not refused: without captions the quote ignores it. The web now also drops a restored draft's captions and caption
style when `musicVideoCaptions` is off, so it never sends what the server refuses; `feature_unavailable` shows the
generic error text. No schema, price or flag change.

## Amendment: prompt and character in every shot; model and resolution on the form (2026-12-17)

Scope: MUSIC-VIDEO-FORM-01. No server, API, database, price or model change.

- **Where the words go.** The typed prompt and the character are sent inside the text of every shot (`composeShot`
  in `app/veyrnox/_lib/music/video/promptRules.mjs`, mirrored in `apps/mobile/src/lib/music/video/shared.ts`). The
  `look` holds the mode, the style, the default performer only when no character is typed, and the singing line.
  Every sent text is still screened by the server.
- **Limits.** The prompt is 240 characters and the character is 200, counted by code point. Each is one shared
  constant (`PROMPT_MAX`, `CHARACTER_MAX` in `storyboard.mjs`); the app and the website read the same constants. The
  server limits are unchanged: `look` at most 200 and each shot at most 800. A shot that the prompt and character
  push past 800 is named with how far over it is; nothing is cut silently.
- **Choices do not overwrite words.** Choosing a style, idea, mode or template never changes or clears the typed
  prompt, the character or an edited shot. The style is kept apart and shown as its own chip.
- **Model and resolution.** One model id (`veo-3.1-lite-kie`, name from the registry) is used for every shot: up to
  8 seconds at 720p. The form sends `resolution` (`720p` or `1080p`, default `720p`); 1080p is the finished video
  enlarged from the 720p shots. Older drafts without it open as 720p. The quote, press and draft match use the
  resolution.
- **Drafts.** Draft format 2 keeps the resolution. A draft from before this change whose prompt equals its style's
  text becomes that style with an empty prompt. A redo keeps the prompt and character of each video in a local words
  store (the newest 100 videos).
- **Limitation.** A draft from before this change matches a press by its old key, so a legacy press keeps the quote it
  bought; a legacy draft whose text was edited after the press may not match and is quoted again.

## Amendment: Create a Video's prompt, the song as its reference, and the model choice (2026-12-19)

Scope: MUSIC-VIDEO-MODEL-PROMPT. Owner request. No database, price or flag change in this amendment.

- **One prompt.** The music video prompt is the Create a Video prompt: the same box
  (`app/veyrnox/_components/create/PromptBox.js`, count, enhance and dictation) and the same text rule
  (`plainPrompt` in `app/veyrnox/_lib/plainPrompt.mjs`, used by `finalPrompt()` in Create and by `composeShot` here).
  `composeShot` still adds the shot's own direction in front and the character behind it.
- **The song is the reference.** The song and its part are chosen inside the prompt box. The song sets the length, the
  cuts and the soundtrack. The video model does not hear it, and the form says so.
- **Limit.** The prompt is 280 characters (was 240), still the one constant `PROMPT_MAX`, read by the website and the
  app. The longest composed shot stays below the server's 800. Text over the limit is kept and named, not cut.
- **Model choice, off by default.** `MUSIC_VIDEO_MODELS` lists Veo 3.1 Lite (the default: the cheapest, and the fastest
  one measured) and Veo 3.1 Fast. Both make 8-second 720p shots. The form shows the price of one shot next to each
  name. With `musicVideoModels` off, the form shows only the default and the API refuses another model with
  `feature_unavailable` before any call.
- **Only an id crosses the boundary.** The client sends a listed model id, never a price or an endpoint, and only when it
  is not the default, so today's requests do not change. The dispatch accepts only the listed endpoints.
- **Still needed before the switch.** The database prices and submits Lite only. A migration must let
  `music_video_quote` take the model (`p_shot_model_id`), store it, price by it, and submit and redo with it. Until
  then a chosen model fails at the quote, before any charge. To go back, turn `musicVideoModels` off.

## Amendment: each model has its own shot length (2026-12-19)

Scope: MUSIC-VIDEO-SHOT-LENGTHS. Owner request. Off by default behind `musicVideoModels`; no migration, price or flag
change in this amendment. `app/veyrnox/_lib/music/video/model.mjs` is the one table.

| Model | Shot | Size | Shapes | Offered |
| --- | --- | --- | --- | --- |
| Veo 3.1 Lite (default) | 8 s | 720p | 9:16, 16:9 | yes |
| Veo 3.1 Fast | 8 s | 720p | 9:16, 16:9 | yes |
| Kling 2.6 Pro | 5 s | 1080p | 9:16, 16:9 | yes |
| Seedance 2.0 Fast | 5 s | 720p | 9:16, 16:9 | yes |
| MAGI-2 | 5 s | 1080p | 9:16, 16:9 | yes |
| MiniMax Hailuo 02 | 6 s | 768p | 16:9 only | yes |
| Wan 2.5 | 5 s | 720p | 9:16, 16:9 | yes |
| Veo 3.1 | 8 s | 720p | 9:16, 16:9 | not yet |

- **Number of shots.** One shot per started shot length, so 30 seconds is four shots of 8 or six of 5. Shots 5 and 6 have
  two framings of their own. The server checks the count, the cuts (each segment from 2 seconds to one shot) and the
  shape against the chosen model. Clips are trimmed at the join, never stretched.
- **Changing the model** refills the shots when the shot length differs. An edited shot stays in its place; the cuts are
  chosen again.
- **Shape.** A model that cannot make the chosen shape is not a choice, and the picker names the shape it makes. The
  server refuses the pair.
- **Text limit.** Wan takes 800 characters for the look and the shot together, fewer than a full look (200) and shot (800).
  The form names the shot that is over, and the server refuses it before the quote.
- **Not yet.** Veo 3.1 is gated in the catalog.
- **Never.** Models that need a photo, a source video or a talking portrait (Kling 3.0, Kling O1, Seedance Photo and
  Reference, the swaps, avatars and effects): a music video shot is made from text only.
- **Dispatch.** The stored payload must equal, field for field, the request the adapter builds for that model. Any other
  length, size, shape, sound or field is refused before the supplier is called. Kling's prompt is stored trimmed.
- **Two suppliers.** Hailuo and Wan run through kie (`lib/musicVideoKie.js`). Each supplier has its own claim, so one that
  is off, held or slow never stops the other, and a shot claimed for the wrong supplier is refused before it is sent. A kie
  shot needs `KIE_API_KEY` and an https `PUBLIC_HOST`, not `CRUN_ENABLED`. It is sent once. A refused account keeps it queued,
  a busy supplier defers it, a refused shot is refunded, and an unclear answer is never sent again.
- **Kie status.** The signed callback (`/api/webhook/kie`) settles a shot. Every minute a read-only check settles the shots
  whose callback did not come within 4 minutes, and refunds one still unfinished after 45. It reads music video shots only.
- **Join.** The order gives its shot length as `shot_seconds`. With it and no cuts, the shots share the part evenly. An
  order without it was sold with 8-second shots and is joined exactly as before.
- **Still needed before the switch.** The migration must store the model, the shot length and the price on each order,
  allow six shots, and redo with the model and price that were bought. Deploy this reader and worker first. For Hailuo and
  Wan it must also: keep `claim_music_video_dispatch` to `crun:` shots; add `claim_music_video_kie_dispatch()` with kie's own
  spend limit and breaker; make recovery, refunds and reconciliation use the shot's own supplier instead of `crun`; freeze the
  kie payload exactly; refuse Hailuo for any shape but 16:9; and apply each model's text limit to a quote and a redo. Until
  that claim exists, the worker sends no kie shot and the Crun shots go on.

## Amendment: finishing pass price 62 -> 108 Credits (2026-12-20)

The owner keeps at least a 1.5x markup on every Crun price (ADR-0383). The 24 Crun credits recorded for
`vidu/lip-sync` came from one probe. The owner's Crun logs, read 2026-12-20, show charges of 36 (2026-12-13)
and 72 (2026-12-17). The charge varies between jobs; why is not confirmed.

- **Price.** `latentsync`, which prices the finishing line, is 108 Credits (72 x 1.5). The Crun standby route
  records $0.3495 (72 / 206). The row's own cost stays fal's $0.2000. Migration 0714.
- **Effect.** Every music video costs 46 Credits more. An open quote at the old price is refused as
  `PRICE_CHANGED` with no debit; admitted videos and their refunds keep the credits they paid.
- **This replaces** "Price unchanged" in the 2026-12-05 amendment above.
- **Limit.** The price is flat. A charge above 72 Crun credits would fall below 1.5x again.

## Amendment: the person's own audio, switched off (2026-12-23)

"Only a Veyrnox song version" no longer holds when `musicVideoOwnAudio` is on: a quote may name a private uploaded
source instead. The switch is off. Decision, limits and the checks before launch: ADR-0397, Amendment 1. Migration 0731.

## Amendment: the app's prompt takes the model's own limit (2026-12-25)

Owner request. This replaces "The prompt is 280 characters" in the 2026-12-19 amendment, for the app; the website had already moved.

- **Limit.** The app's prompt box, its home prompt box and the one Create box take what the chosen model takes: 3,500 for Veo 3.1
  Lite, as on the website. The shared `PROMPT_MAX` is gone.
- **What does not change.** A finished shot is still at most 800 characters in the form, the API and the database: the shot's
  direction, the character and the prompt together. So a long prompt can fit the box and still be too long for a shot. The form
  then names the shot and how far over it is, keeps the words and asks for no price.
- **Also fixed.** The app now counts the look and the model's own limit in that check, as the website does. Before, a shot that was
  too long for Wan 2.5 was only refused by the server.
