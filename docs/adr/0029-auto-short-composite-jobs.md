# ADR-0029 — Auto Short: one priced job that orchestrates several provider calls

**Status:** Accepted 2026-09-22 (owner: "go with recommendation")
**Related:** [Auto Short spec](../auto-short/SPEC.md), [ADR-0020](0020-kie-and-openrouter-providers.md) (kie.ai and OpenRouter), [ADR-0027](0027-model-capability-registry.md) (capability registry), [ADR-0014](0014-floor-pricing.md) (price floor), CLAUDE.md "Money & billing"

## Context

The owner wants a "topic in, finished short out" feature, modelled on
[MoneyPrinterTurbo](https://github.com/harry0703/MoneyPrinterTurbo) (MIT,
Python). That tool writes a script with an LLM, splits it into scenes, gets
footage per scene (stock or AI), adds a voiceover and subtitles, and joins
everything with ffmpeg.

Every product today is **one catalog row, one provider call, one `jobs`
row**. The debit, the webhook, the R2 copy and the refund all assume that.
An Auto Short needs four or more provider calls whose outputs feed the
last one, and it has to be charged as a single purchase.

MoneyPrinterTurbo cannot run in the Worker. It depends on Python, moviepy,
ffmpeg and local files.

## Decision

1. **Rebuild the pipeline on our stack. Do not host MoneyPrinterTurbo.**
   We port its script and scene-splitting prompts, with MIT attribution in
   the source. Running it as a container would add a Python service whose
   API has no auth of its own. It would also mean a second provider-key
   store, and would keep none of the ledger guarantees.

2. **One catalog row, one debit.** `auto-short-32s` is a normal
   `model_catalog` row. Its `credits_5s` is the whole price and is
   normative, as for every row. It is set in a migration from the measured
   cost of its steps, and it must clear the ADR-0014 floor. The app never
   adds up step prices.

3. **A parent `jobs` row and a new `job_steps` table.** The parent carries
   the debit, the idempotency key, the state the user sees, and the final
   asset. Each provider call is a `job_steps` row with its own step kind,
   provider, `provider_job_id`, state and R2 output key. The step's parent
   `user_id` is the only owner; webhooks never trust a payload's user.

4. **Webhooks advance the pipeline.** A step's completion comes through the
   existing signed webhook and `webhook_events` dedupe. It is matched to a
   `job_steps` row by `provider_job_id`, and then the next step is
   submitted. The existing sweep also re-drives any step that has been
   stuck past its timeout, so a lost callback cannot strand a paid job.

5. **All-or-nothing refunds.** If any step fails after retries, the whole
   debit is refunded through `ledger_refund`, and provider spend already
   incurred is ours. Partial refunds would need per-step prices in the app,
   which decision 2 forbids.

6. **v1 uses AI clips only**, from the cheapest verified video row
   (currently `veo-3.1-lite-kie`: 8s, $0.15). Stock footage (Pexels,
   Pixabay) is out: it adds a vendor, a licence notice on every result, and
   a separate moderation path.

7. **The stitch step needs a verified provider before anything ships.**
   The candidate is fal's hosted ffmpeg (`fal-ai/ffmpeg-api/compose`). It is
   listed in fal's index but has never been called by us. If it cannot mix
   the clips, the voiceover and captions into one MP4, the fallback is a
   Cloudflare Container running ffmpeg. That fallback needs its own ADR.

8. **Ship behind `localStorage.veyrnox_auto_short`** until the migration
   has landed and reconciliation has run clean for 24 hours (CLAUDE.md
   "Delivery").

## Consequences

- The ledger stays one debit and at most one refund per purchase, so
  `reconcile_balances()` needs no change.
- Every webhook handler gains one lookup, `job_steps` by `provider_job_id`,
  used when no `jobs` row matches.
- A failed short costs us up to about $0.70 of provider spend with no
  revenue. The spec caps retries and puts the cheapest step first.
- The capability registry (ADR-0027) needs records for the LLM, TTS and
  ffmpeg endpoints before they can be called, the same as any model.
- **Nobody can buy credits** until the billing provider replaces
  LemonSqueezy, which refused AI media generation on 2026-09-22. At about
  110 credits a short, free-credit users (50) cannot afford one. This
  feature does not launch before billing does.

## Alternatives rejected

| Option | Why not |
|---|---|
| Host MoneyPrinterTurbo as a container | Python service to run, an open API behind a token, a second key store, no ledger integration, and its AI-video step goes through MuAPI, a brand retired in ADR-0007 |
| Run the steps in the browser | The client would hold provider URLs and could skip steps; the price would no longer be server-side |
| Charge each step as a separate job | The user sees four charges for one product, and a failure half-way leaves a paid, useless clip |
| Stock footage in v1 | New vendor, licence notice on every result, separate moderation; defer until AI-only is proven |

## Owner decisions (2026-09-22)

1. **Price:** 110 credits for 32 seconds (four 8s scenes). The activating
   migration re-checks it against the measured cost and the ADR-0014 floor.
2. **Voice:** ElevenLabs Turbo 2.5 (`fal-ai/elevenlabs/tts/turbo-v2.5`). It
   returns word timings, which the captions need.
3. **Captions:** a WebVTT file built from the word timings in v1. fal's
   compose schema has only video, audio and image tracks, with no text track
   and no volume control, so it cannot burn captions in. Burned-in captions
   are a follow-up if slice 0 shows a way.
4. **Format:** vertical 9:16 only in v1.

## Amendment (2026-09-22): the Clip Editor uses `job_steps` too

**Status:** Proposed. Accepted when the owner merges the PR that carries it.
**Related:** [Clip Editor PRD](../editor/PRD.md), migration 0092, #235.

The Clip Editor (stitch, trim, add audio) is the second product built on
this ADR. It reuses decisions 2 to 5 unchanged, with these additions:

1. **One more priced row, same rule.** `clip-edit` is one catalog row at
   1 credit per started 5 seconds of *output*. The gateway prices it from
   the edit's output length, which it measures from the source files, never
   from a number the client sends. The app still never adds up step prices.
   **Amended 2026-09-23:** the billed unit count is the greater of that
   length and the edit's step count, because a many-clip edit's cost scales
   with steps (ten 0.3 s clips = 3 s of output, twelve provider calls, under
   the ADR-0014 floor). The unit price stays in the catalog; only the count
   of units is computed, exactly as `duration_seconds` is for every video
   row.

2. **Steps run one at a time.** An edit's steps (a trim per cut clip, then
   one merge, then optional audio) are submitted strictly in order, each by
   its predecessor's webhook. Only one step is ever in flight, so two
   callbacks cannot race to submit the next one. `job_steps` has no claim
   yet (raised on #230). Any product that runs steps in parallel needs that
   claim first.

3. **Decision 7's `compose` does not suit the editor.** Slice 0 of the
   editor (PRD §9) found that `fal-ai/ffmpeg-api/compose` ignores clip
   durations and stretches mixed aspect ratios. The editor instead chains
   the three endpoints that hit their timings exactly: `trim-video`,
   `merge-videos` and `merge-audio-video`. Mixed aspect ratios are refused
   before the debit.

4. **Inputs are the caller's own Assets.** A clip or soundtrack is named by
   the id of the job that made it, and is resolved through
   `get_user_asset`, which enforces ownership. The stored edit on the parent
   job holds our R2 keys and the measured lengths, and every step callback
   rebuilds the plan from that row, never from a provider payload.

5. **Each step's output is copied to R2** under the parent job before the
   next step reads it through a fresh presigned URL. So a retry never
   depends on how long fal keeps its own files.

6. **Step endpoints get no capability records,** as for Auto Short's stitch.
   The orchestrator is the only caller, with fixed inputs; the sellable
   contract is the `clip-edit:v1` record the gateway checks.

The editor ships behind `localStorage.veyrnox_editor` under decision 8's
rule, with the `clip-edit` row inactive until then.

## Addendum 2026-10-07: Clip Editor captions

A fourth editor step, `captions` (fal `veed/subtitles`), runs last, after
audio. It is the same job on the same table: still one `clip-edit` row, one
debit, one all-or-nothing refund. What changes for the user and the auditor:

1. **Price.** fal bills the call per started minute (about $0.10, a 1-minute
   minimum), not per 5 s, so a 5 s clip costs what a 60 s one does. Captions
   therefore count as `CAPTIONS_UNITS = 7` billed units of their own in
   `editUnits` (`lib/clipEdit.js`), exactly as each other step counts as one.
   The unit price is still the catalog's `credits_5s`; the app counts units,
   it does not set a price. At $0.033 a credit, 7 credits is $0.231 against
   about $0.10, over the ADR-0014 50% floor. The $0.10 is the published figure;
   fal's invoice for the probe runs is still to be checked.
2. **No retry, except one case.** A speechless clip fails with a 422
   `transcription_error` that fal may bill, and a second attempt would fail the
   same way, so a captions failure refunds the whole edit (decision 1,
   unchanged). The exception is fal reporting `host_unreachable` for our signed
   source URL: it fails in seconds, before any work, and the first production
   edit hit it once (2026-10-08) and worked on the next call. That reason, and
   only that one, is retried once; the failed step stores it as its error code.
3. **Gated twice.** Worker flag `CLIP_EDIT_CAPTIONS_ENABLED` ("false" in
   production and staging) refuses the `captions` input with
   `captions_unavailable` before any debit; the edit sheet shows the control
   only with `localStorage.veyrnox_editor_captions = "1"`.
4. **Callbacks** reuse `/api/webhook/fal`. The probe (docs/editor/CAPTIONS.md)
   showed the delivery verifies with `verifyWebhookSignature` unchanged.
5. **Migration 0225** only widens `job_steps_step_check` by one kind. It adds
   to the constraint's current list rather than restating it, because the video
   agent's migration (0227, first drafted as 0224) widens the same constraint
   and a fixed list in either would drop the other's kind. Both add to what the
   constraint allows now; production holds `captions` and `montage`.

## Addendum 2026-10-09: Clip Editor slow motion

A fifth editor step, `slow` (fal `topaz/interpolate/video`), runs per slowed clip,
after that clip's trim and before the merge. Still one `clip-edit` row, one debit
and one all-or-nothing refund. Probed live first (docs/editor/SPEED.md).

1. **Whole-number slow motion only, 2x to 4x, no speed-up.** fal has no plain speed
   endpoint, and this is the only one with a factor. Only factor 2 was probed, so
   3 and 4 are allowed on the same shape with the cost caveat below; 5 to 8 are
   refused. Frame rate is pinned to 24 (the probed value) and the output to H264,
   because fal defaults to 60 fps, which it bills, and to H265, which browsers
   mostly will not play.
2. **A slowed clip needs a soundtrack.** Topaz leaves the clip's own audio at its
   original length (5.04 s of voice inside a 10.04 s file), so it runs out of step
   and stops. The audio step replaces a clip's own sound (probed: the output was
   the tone's level in every second), so a soundtrack laid over the slowed result
   overwrites it. An edit with a slowed clip and no soundtrack is refused
   (`slow_needs_audio`) before the debit.
3. **Price: a deliberately high placeholder.** The cost is unknown: fal's page lists
   $0.30 to $0.60 with the unit unclear, its sibling upscale endpoint bills per
   second of video, and the three probe runs have not been read off an invoice. So
   each slowed clip counts `SLOW_UNITS_PER_SECOND = 20` billed units per started
   second of source video it keeps, inside `editUnits` as captions do. At $0.033 a
   credit that is $0.66 a second against a worst case of $0.30 a second, over the
   ADR-0014 floor even if the unit is per second. The unit price stays in the
   catalog. At most 15 s of source may be slowed in one edit (so the slow step is at
   most 300 units), and the result is at most 60 s.
4. **No retry, except one case.** As for captions, a failed slow step refunds the
   whole edit; only fal reporting `host_unreachable` is retried once.
5. **Gated twice.** Worker flag `CLIP_EDIT_SLOW_ENABLED` ("false" everywhere) makes
   the gateway refuse a clip carrying `slow` with `slow_unavailable`, before any
   lookup or debit; the edit sheet shows the Speed control only with
   `localStorage.veyrnox_editor_slow = "1"`.
6. **Migration 0237** adds the `slow` kind to `job_steps_step_check` by reading what
   the constraint allows now and adding to it (0225 added `captions`, 0227
   `montage`), and restates `job_steps_ordinal_check` so `slow` takes ordinals 0 to
   9 like `trim`; that check's shape is generic (only `scene` and `trim` were
   special), so restating it is safe. Tested on a real Postgres against the
   production list, a rerun, the 0092-only list and a missing constraint.

**Before the flag goes on:** apply 0237 (owner-approved `apply-migrations` run),
read fal's invoice for the Topaz runs and set `SLOW_UNITS_PER_SECOND` from it (the
sheet's copy of the number moves with it; a test pins them), run a slowed edit on
staging end to end including a 30 fps source (only a 24 fps clip was probed), and
a failed one.


## Amendment (2026-12-23): public figures in labelled fiction

The owner asked for the short video writer to accept public figures, first in
parody and then in any story without nudity, following ADR-0330 amendment 1. The
label and the drawn look are kept so that a viewer cannot take a story about a
real person for real footage.

1. **Off by default.** The `autoShortPublicFigures` key of `APP_RUNTIME_FLAGS`
   must be exactly `true`. Without it the writer gets its original prompt, and a
   reply that calls itself fiction is refused and refunded.
2. **The server adds the label.** With the switch on, the model must return
   `fiction` as a boolean; anything else fails the script. When it says true,
   `parseScript` puts "This is fiction, made with AI." first in the narration and
   "Fiction: " first in the title. Only the voice reaches a viewer: nothing serves
   the stored title or WebVTT file today.
3. **Limits in the prompt.** Adult public figures only, in a clearly invented
   story that need not be a joke, drawn as a cartoon, puppet or illustration. No
   nudity, sexual content, violence, harassment, believable wrongdoing, election
   claims, real news brands or endorsement. The model judges these. Code
   guarantees the label only on a script marked `true`, so a script marked
   `false` gets a second model call that only asks whether it shows a real
   person, living or dead. A yes is refused; a failed or unclear answer fails the
   script. Both refund before any voice or scene is bought. Two model calls can
   still both be wrong.
4. **No visible label.** Compose cannot burn text in, so a muted viewer sees no
   label. The policy asks the user to show one where they publish.
5. **Cost.** Voice and four scenes are submitted together. If the scene supplier
   refuses a public figure, the user is refunded in full and we keep the cost of
   the steps that ran. The second check adds one short model call, and up to 45
   seconds at its timeout, to each short not marked as fiction.

**Before the switch goes on:** ADR-0330 amendment 1 is live after counsel review,
the scene, voice and script suppliers' terms allow it, and a staging run shows
how often scenes are refused. Decide first whether a spoken label is enough.
Measure how often the second check refuses harmless factual topics.

The `topic_refused` message now says only that the idea can't be made and to try
another. It is true with the switch on or off.

## Amendment (2026-12-23): scenes from Crun

The owner asked for the scenes to come from Crun, and reported that Crun accepts
public figures without nudity on any of its models. No written copy is held here.

1. **Same clip.** `crun:google/veo3-1-lite-t2v`: Veo 3.1 Lite, 8 seconds, 720p,
   vertical. The catalog price does not change. Voice and stitching stay on fal.
2. **Off by default.** The `autoShortCrun` key of `APP_RUNTIME_FLAGS` must be
   exactly `true`; otherwise scenes stay on kie. Apply migration 0729 first: until
   then the database refuses a Crun step and the short is refunded.
3. **No callback.** The five-minute sweep reads Crun scenes from one minute after
   submission, within the shared Crun read quota. After 30 minutes a scene fails.
4. **Retries stay put.** A step row keeps the supplier it was claimed with, so its
   one retry goes there, whatever the switch says by then.

## Amendment (2026-12-23): Celebrity Story

On staging, three of four scenes of one story about a public figure were turned
down by Veo 3.1 Lite, and one of four in another. Seedance 2.0 Mini on Crun drew
the first story's scene as a cartoon in a one-scene probe. It costs about $0.25 a
scene against $0.07, so it is sold as its own option.

1. **Its own catalog row.** `celebrity-story-32s`, endpoint `auto-short:story`,
   341 credits, inserted inactive by 0730. The price is a proposal: a $1.10 cost
   ceiling at Auto Short's 310 credits a dollar.
2. **Only this option may show a public figure.** An ordinary Auto Short always
   gets the original prompt, whatever `autoShortPublicFigures` says. This
   replaces point 1 of the public figures amendment; its label, limits and
   second check apply to stories.
3. **Three gates.** The row is active, `autoShortPublicFigures` is `true` and a
   Crun key is set. Otherwise the gateway refuses with `story_unavailable` before
   any debit. If the switch goes off after the debit, the job is refunded.
4. **Scenes are always Seedance 2.0 Mini** (8 s, 720p, vertical), whatever
   `autoShortCrun` says. A retry stays on the model its row names. Needs 0729.
5. **Failure reasons.** A failed step records and logs `content_policy`,
   `invalid_input` or `insufficient_balance` when Crun's reply points to one.
   Crun's own text is matched and never stored or logged. A `content_policy`
   refusal is not submitted again: the same prompt would be refused again, and
   the second scene's cost is not recoverable.
6. **Refund limit.** Stories count towards the daily composite refund ceiling.

**The activation migration must also** add `celebrity-story-32s` to the
`auto_short` recovery health check, so a stalled sweep is reported even if Auto
Short is off, and to the Your Wins model list, where it would otherwise count as
"Other models".

## Amendment (2026-12-23): fewer refusals of ordinary topics

1. **Facts about public figures are allowed.** The narration may name a public
   figure, living or historical, to state well-documented facts about their public
   life and work. No invented quotes, allegations, private matters or
   endorsements. Scenes never name or show a real person; they show places,
   objects and ideas. This is an instruction to the script model, not a check.
2. **One more try for an unusable script.** When the model answers with a script
   `parseScript` rejects (`script_invalid`), it is asked once more. A refusal or a
   failed call is not repeated. The customer is charged once either way, and still
   refunded in full if the second script fails.
3. **A refusal says why.** The model picks `unsafe`, `person` or `not_factual`,
   stored as `script_refused_<reason>` and shown as `topic_refused_<reason>`. Any
   other text from the model is dropped, leaving `script_refused`. A mobile app
   installed before this change shows its general failure message for the new codes.

## Amendment (2026-12-23): ask for a script that fits the video

The 430 spoken-character cap (22 December) was added without lowering the length
asked for. The writer answered the 70 to 75 word request with 459 to 559 characters,
so every sampled script was over the cap, and 5 of 12 could not be trimmed and failed.
A paid job on an ordinary topic failed twice in a row and was refunded.

1. **The request now fits the cap:** 58 to 62 words, or 52 to 56 for a fiction, whose
   label adds six. In samples from the same model, 12 of 12 factual scripts and 8 of 8
   from the fiction prompt passed untrimmed. The caps, checks and price are unchanged.
2. **A rejected script logs why.** `script_invalid` is logged for each attempt with one
   fixed reason, such as `narration_long`. No model text is logged.
