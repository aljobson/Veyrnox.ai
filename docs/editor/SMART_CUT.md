# Smart Cut — timed transcription and silence removal

**Status:** on in production since 2026-11-07 (#1997: `speechCut` in the production `EDITOR_RUNTIME_FLAGS`, catalog row `elevenlabs-scribe-v2` activated at 3 credits by migration 0453, then repriced to a flat 10 credits by migration 0547; the production row read 10 on 2026-11-19; migration 0566 lowered it to **5 credits**, applied to production on 2026-11-19 and read back as 5). Migrations 0451-0453 are on `main` and the apply-migrations workflow has since applied later ones in order; this was not confirmed against the live database. The production database read on 2026-11-19 showed the `speech_analyses` table present, fal reserved-only capacity policy off and admission not paused. Still unverified: the phone build flag, and the live probes listed in the ADR. See [speech-cut ADR](../adr/0331-mobile-speech-cut.md).
**Extends:** [Clip Editor PRD](./PRD.md) and [captions addendum](./CAPTIONS.md).

## Product slice

The first speech-aware slice is intentionally narrow:

1. Analyse each selected clip into a versioned, provider-neutral timed transcript.
2. Keep transcript-backed ranges and remove pauses of at least 0.75 seconds (the Balanced pacing; Snappy and Relaxed use other lengths, see below).
3. Add 120 ms of context at each kept edge, merge overlaps, and reintroduce the shortest pauses when needed to stay inside the existing 10-section limit.
4. Stop at the Clip Editor's existing 60-second output limit.
5. Let the user preview every boundary and apply the resulting ranges to the existing trim/stitch renderer.

Pause length is chosen with the pacing buttons (ADR-0331 follow-on S1): **Snappy** removes pauses of 0.40 s or more and keeps 80 ms at each edge, **Balanced** (the default, same as before) 0.75 s and 120 ms, **Relaxed** 1.20 s and 180 ms. These values are Veyrnox's own starting points to be tuned on real recordings, not figures taken from another product. The planner records the preset on the plan (`silencePreset`). The phone planner has the same presets in `silenceRanges` and keeps Balanced until its sheet gets a selector.

Each analysis record carries a derived `timingQuality`: `word` for Scribe (a cut can fall between any two words) and `phrase` for Wizper (pauses inside a phrase cannot be seen). A phrase-level analysis adds a review warning to the plan. The contract stays at version 1; stored records without the field get it from their provider.

This slice does not score faces, delivery, framing, or technical quality. It does not align alternate takes to a script, so a transcript-backed section cannot be swapped onto an unanalysed take.

## Web editing workbench

Smart Cut opens inside the existing Clip Editor with a portrait preview, play/pause and previous/next controls, playhead scrubbing, a zoomable thumbnail timeline, and direct Smart Cut, Cut, Sound, Text and Layers navigation. Manual clip changes use a bounded 30-state undo/redo history. Loaded media metadata is propagated through saved history so undo cannot restore an unusable loading state.

Applying Smart Cut preserves the original clip list as a single dedicated undo point. Undoing the Smart Cut clears manual history so an applied cut cannot be resurrected without its original snapshot. Re-applying after fine-tuning requires a destructive confirmation; cancelling it keeps the reviewed plan and editor open.

Rendering remains separate from paid speech analysis. The footer first opens a confirmation naming the exact output duration and credit price, and only its final action submits the existing `clip-edit` generation request.

## Boundary contract

`app/veyrnox/_lib/smartCutAnalysis.js` owns schema version 1:

```json
{
  "version": 1,
  "assetId": "job UUID",
  "duration": 8.04,
  "provider": "fal-scribe-v2",
  "transcript": "Full normalized transcript",
  "language": "en",
  "chunks": [
    { "start": 0.18, "end": 1.04, "text": "First phrase" }
  ]
}
```

Provider output is untrusted. Asset id, source duration, timestamp bounds, text sizes and chunk counts are checked before a record can reach the planner. Invalid or mismatched analysis fails closed.

## Provider decision and paid probe

Use `fal-ai/elevenlabs/speech-to-text/scribe-v2` as the primary timed-speech provider. A bounded 2026-11-06 probe ran against synthetic Veyrnox-owned MP4 fixtures through a temporary remote Worker that could read the existing production `FAL_KEY` secret without printing it. Nothing was deployed and the preview Worker was stopped after the probe.

Scribe accepted the MP4s directly, returned word-level timestamps, returned an empty transcript with `words: []` for silence, and exposed a clean 1.80 s between-word pause as a 0.74→2.54 timestamp gap. Four requests covering 18.8 input seconds completed in 2.36–2.94 s each. At the documented `$0.008/min` rate, the probe cost was about `$0.0025` in total.

| fixture | request id | latency | observed result |
| --- | --- | ---: | --- |
| continuous speech | `01a1b0a8-2014-79d0-a319-700f8eab686f` | 2660 ms | correct transcript and word timestamps |
| pause inserted inside a word | `01a1b0a8-22d2-7033-b71b-07eeffba36e8` | 2936 ms | one word stretched over the artificial pause; not a valid cut boundary |
| four seconds of silence | `01a1b0a8-21f0-71a3-a166-e20b88820462` | 2784 ms | empty text, zero language probability and no words |
| clean pause between words | `01a1b0a8-7f65-7e83-9de7-575b13226050` | 2359 ms | 1.80 s word gap, suitable for deterministic silence removal |

`fal-ai/wizper` is retained only as a normalized compatibility input, not as the production choice. Three matching probes completed in 2.39–2.95 s, but its chunk output hid the clean pause inside one broad segment and it hallucinated `"you"` on a silent clip. It therefore cannot be the sole silence signal. Request ids: `01a1b0a6-734a-7021-bfa4-51354fb7277b`, `01a1b0a7-2ab1-7cb3-a7be-27c3804ebba6`, and `01a1b0a7-2e0c-7d70-a19d-0749cc64f1c8`.

This probe resolves direct MP4 acceptance, the response shape needed by the normalizer, useful pause precision, silent-input behavior, representative short-clip latency and the first cost bound. It does **not** resolve 15/60-second latency, webhook verification, music-only, multiple speakers, non-English speech, unusual codecs, or failure/refund behavior. Production submission remains off until those cases and the job lifecycle are covered.

Official candidate documentation:

- <https://fal.ai/models/fal-ai/wizper/api>
- <https://fal.ai/models/fal-ai/elevenlabs/speech-to-text/scribe-v2/api>
- <https://fal.ai/models/fal-ai/silero-vad/api>

## Production architecture

Analysis is a separate, explicit user action—not a side effect of opening Smart Cut.

1. An authenticated `POST /api/v1/editor/speech-analyses` accepts only `{source:{type:'job',jobId}, duration, expectedCredits, idempotencyKey}` for owned stored jobs. Project assets and local-device clips are excluded.
2. Read quota covers quote/status/replay. New admissions verify ownership, persist a bounded server probe and compare duration and catalog price before generation quota and one ledger debit.
3. One queued analysis step per unique source receives a short-lived presigned R2 URL. Signed webhooks normalize the provider payload into the versioned contract. The persistence envelope—not the browser contract—stores it against `(user_id, asset_id, source_fingerprint, schema_version)` and verifies that fingerprint before returning the analysis.
4. The client polls the owner-only analysis/by-key endpoints (three-minute phone deadline). After an ambiguous paid start, Best Cut keeps polling the same idempotency key through the brief not-found window and never repeats the paid POST. Completed records are returned only to their owner; raw provider payloads and signed URLs never reach the browser.
5. Planning is deterministic and free: the phone derives ranges locally and applies them to its timeline as one Undo entry. Export/render remains the editor's separate action.
6. Definitive failure refunds once. Ambiguous submission waits for a signed callback or the speech-specific 15-minute timeout; it never triggers immediate resubmission or refund. Rendering remains a separate confirmed charge because the user can review or abandon the plan before creating a video.

The source fingerprint must change when the stored object changes, preventing a transcript from being reused against different bytes with the same logical id. Analysis retention follows the source Asset; deleting the source deletes its transcript and timed chunks.

## Privacy and observability

- The confirmation screen must say that audio is sent to the selected transcription processor and link to the applicable privacy disclosure.
- Do not log transcript text, provider URLs or raw payloads. Operational events may include provider, duration bucket, language code, chunk count, latency and typed failure code.
- The analysis response must be `Cache-Control: no-store` and bounded to the fields in the versioned contract.
- Keep script text and editing notes browser-local unless the user explicitly includes them in a future analysis request.

## Follow-on slices

1. Schema/RPCs and money acceptance tests exist in 0451/0452 and `packages/db/speechAnalysis.acceptance.test.ts`. Execution needs an owner-provisioned local database. Direct `ledger_debit` is refused by reserved-only fal policy; the proposed admission-flow deviation needs owner review before launch.
2. Submission, signed webhook dispatch, metadata-only deduplication, refunds and recovery have injected node:test regression coverage. Live failure webhooks remain unprobed.
3. Extended provider probe for long clips, additional languages/codecs and signed webhook failures.
4. Phone quote/confirmation, progress, reviewable silence/retake suggestions and atomic Apply remain flag-off, with planner parity and installed test-renderer coverage. The host waived ARTEMIS exploration; device layout/accessibility checks remain unperformed.
5. Script-to-transcript alignment and alternate-take comparison.
6. Optional filler-word suggestions; never remove uncertain words without review. **Detection is built, review screens are not:** `app/veyrnox/_lib/smartCutFillers.js` (phone twin `apps/mobile/src/lib/speechFillers.ts`) proposes padded removals for pure hesitation sounds (en um/uh/er/hmm, es, de, fr, pt, ru lists) from a word-level analysis. It returns nothing for phrase-level timing, an unknown language, or a script without a lexicon (zh, ja, ko, hi, ar), and never proposes meaningful words such as "like" or "so". The phone review is the "Remove ums and uhs" option in the editor AI menu (same sheet, checkboxes and single Undo as the other speech cuts). On the web, once a clip is analysed, the Smart Cut planner offers an opt-in "Also remove ums and uhs" box with a checkbox per suggestion; ticked ranges are cut out of the kept sections (`removals` on `buildSpeechAwareCutPlan`), and the 10-section limit can merge one back, which the plan warns about. Web copy is English only for now, like the rest of the web Smart Cut strings.

## Create Best Cut (disabled implementation, ADR-0334)

The phone's new top card and editor AI Edit entry use speech analyses across
camera-roll and Library clips. The existing quick pacing workflow remains separate.
All new flags are OFF; no native module, EAS build, deployment, migration application
or production flag change is part of this work.

- Server: `EDITOR_RUNTIME_FLAGS.bestCut` plus existing `speechCut`.
- Phone: `EXPO_PUBLIC_BEST_CUT_ENABLED` and a successful capability quote.
- Uploads: existing `UPLOAD_INTEGRITY_ENABLED`, a create-only reservation and
  `admissionAvailable()`; MP4/QuickTime, <=100 MiB and <=60 seconds each.
- Limits: 1–10 selected clips; 10 output sections / 60 seconds. The existing
  200 MiB aggregate temporary-upload allowance still applies.
- Before upload, price is a maximum based solely on quote credits. After consent
  and upload, source-aware preflight identifies free cache hits. Cache expiry
  between preflight and admission returns `price_changed`, never a silent debit.
- Receipts own no-speech capability. Silent analysis settles through the existing
  compensating refund, with ten outstanding-or-used no-speech slots per user.
  Legacy clients still receive failed/refunded; Best Cut receives `speech:false`.
- Scripts, free-text notes, take ranking and captions are local. Notes do not call
  an LLM. Camera-roll import is copy-only, using the account/project media store.
- Normal results apply in one Undo entry; a tail trim requires review. Before/After
  is read-only. Try Anyway keeps raw clips only when they fit the 60-second cap.
- Local Best Cut settings default automatic captions ON, with Auto-detect plus
  eleven supported languages. No native speech permission is requested.

Temporary transcription uploads are **scheduled** for deletion after 24 hours;
cleanup may take longer. Transcripts persist for up to 30 days independently of
the temporary file and are removed on account deletion. Library originals and
project backups keep their own lifecycle. Location/EXIF metadata is not stripped.

Implementation, deviations and unrun validation are recorded in
[BEST_CUT_HANDOVER.md](BEST_CUT_HANDOVER.md). Activation requires independent
review, applying migration 0455 through the approved workflow, and device/database
acceptance. On-device speech and B-roll remain separate future work.

### Video shape (ADR-0373)

Web and phone show measured video shapes before planning. Compatibility uses the server's rounded width/height ratio and 3% tolerance against the first selected clip, rather than orientation or label equality. Remove clips marked as different; their exact dimensions help distinguish similarly labelled shapes. Unknown and multi-asset shapes never block locally. The server still validates the stored files at submit.

Migration 0577 stores write-once MP4 dimensions lazily from visible Library pages and finished Create results. Both Libraries can filter measured videos by orientation. Create can offer the latest measured video's shape when the model supports it, and disclose a finished result that differs from its requested shape. It never changes shape automatically or prevents generation. No migration is applied by this implementation.
