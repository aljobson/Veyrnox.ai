# On-device editor media pipeline (S9 / D3)

Status: Accepted for S11 local export on iOS. Release-simulator qualification passed on 2026-11-22.

## Context

The Professional Editor can already author web-compatible timeline fields on the phone, but Scenes, Clip Finder, motion processing and an eventual local export need bounded access to decoded video frames and PCM. The existing Beats audio engine is whole-buffer and optimized for interactive music playback; it is not a streaming editor-media contract. Passing full 720p frame arrays or whole-track PCM arrays over the Expo bridge would also make memory use and cancellation unpredictable.

S11 additionally needs an evidence-backed path from a Skia-composited frame to H.264/AAC. Proving that AVAssetWriter can encode internally generated color bars would not prove that path: the expensive seam may be Skia render/readback, JavaScript file writing, or repeated native ingestion.

## Decision

S9 introduces the local `VeyrnoxEditorMedia` Expo module.

- iOS uses AVFoundation for bounded inspection, 128×72 frame sampling, Float32 little-endian 48 kHz PCM spools, and a file-batched H.264/AAC writer.
- Android registers the same API and returns the stable `unsupported-platform` refusal without permissions, files or hidden fallback.
- Media artifacts live only under account/project-scoped module cache directories. The existing document editor-media root is read-only to the module.
- Every operation has account, project, owner and token identity. Owner/project generation changes cancel work and remove stale module artifacts. Open encode sessions expire after 30 seconds without append or finish.
- Encoding consumes versioned batches of at most eight tightly packed RGBA8 720p frames (row stride `width*4`, sRGB input mapped to BT.709) and deletes each consumed batch. Output is first written as `.partial`, then atomically published.
- Callers explicitly release artifacts. Cache quota/eviction applies only to module-manifested cache files, never imported document media.

S9 selects this module for analysis primitives and the local AVFoundation writer for S11 iOS export.

The local writer becomes the S11 path only if a Release-simulator probe measures the complete public seam: 900 unique Skia renders, `readPixels`, JavaScript file writes, native batch ingestion, encode and finalization. The first-process median must be at most 90 seconds and no run may exceed 120 seconds. Correctness, cancellation, cleanup, A/V timing and disk bounds must all pass.

The complete Release-simulator seam passed three first-process and three warm runs. After the final Claudex remediations, the first-process median was 5.363 s and the maximum was 5.685 s, with all device-probed correctness checks green. A production iOS export contained no probe marker or fixture bytes. The JS idle-lease expiry has a focused fake-timer regression; native document-root exclusion, quota behavior and the matching 30-second worker timeout are source-reviewed only and are not misreported as device/integration results. The implementation binds decoded PCM at encode admission, maintains a bounded one-second native audio lookahead so AVAssetWriter can drain its interleaver, signals end-of-audio when the source is consumed, and ends the writer session at the exact video duration. This avoids both the repeatable frame-56 starvation seen with zero lookahead and the end-of-stream stall seen before explicit audio completion.

A maintained Skia export package is therefore not selected. It remains only a contingency if a future Expo/React Native/AVFoundation revision fails the same probe.

## Protocol invariants

- Stable errors only: `unsupported-platform`, `module-missing`, `invalid-input`, `unsupported-codec`, `corrupt-media`, `cancelled`, `busy`, `disk-full`, `write-failed`.
- Oversized but otherwise decodable input is `invalid-input` with reason `source-too-large`, not a codec error.
- Canonical inputs are limited to the account/project editor document root and module cache root after URL standardization and symlink resolution.
- Presentation time for frame `i` is `round(i * 1_000_000 / fps)` microseconds. Remuxed deltas may differ from the nominal period by at most one microsecond.
- The 512 MiB total quota and the 64 MiB frame, 16 MiB PCM and 25 MiB MP4 caps cover only module-created cache artifacts.
- The module adds no camera, microphone, photo-library or broad storage permission.

## Consequences

- S10 can consume small sampled frames and PCM loudness without inventing another decoder contract.
- S11 owns Skia composition, effects, text, audio DSP and upload; S9 knows nothing about timelines.
- S12 and S13 may reuse bounded decode/encode primitives, but cannot surface native error prose.
- Android editor consumers must present an honest tool-specific unavailable state until a separately reviewed Kotlin implementation lands.
- The simulator decides architecture feasibility, not real-device thermals, background behavior, touch quality or production parity. The S9 fixture is deliberately low-spatial-entropy, so S11 must qualify a representative combined-effect/text/transition/source-frame composition workload. Final export still requires real-iPhone qualification.

## Evidence required to change status

The evidence record is [S9-EDITOR-MEDIA.md](../mobile/spikes/S9-EDITOR-MEDIA.md). It contains the six measured runs, correctness checks, build identity and selected outcome. Simulator throughput is still not a substitute for the final real-iPhone release qualification.

## Amendment 1: longer and larger phone exports (2026-12-30)

The first limits (30 seconds, 720p, 25 MiB) stopped most real projects. Cloud export refuses styled captions, filters and effects (ADR-0261), so a 40-second video with styled captions could not be exported at all.

- One export is now at most 600 seconds, 1920x1080 in any direction, 60 frames a second and 1 GiB. `EditorExportLimits.swift` holds the values. 4K still goes to cloud export (changed by Amendment 2).
- The module reports its limits in `capabilities().export`. The app asks for no more than that, and never for more than its own `LARGEST_EXPORT_LIMITS`. A build that reports nothing keeps the first limits and gets the same requests as before, so an over-the-air update is safe on it.
- Export pictures go from the compositor to the writer through a bounded memory store (64 MiB, scoped to account and project) instead of a file for each picture. The preview still reads files.
- A video is read from front to back while an export goes through it. The image generator still serves single pictures, backwards playback, HDR, skewed video and pixels that are not square.
- The sound is mixed in pieces of ten seconds and written straight to disk. A second pass turns the whole mix down when its peak is above full scale, so the result is the same as for one piece. A WAV export is converted one second at a time.
- `begin` says how many pictures will come, and the writer refuses more. The bit rate is lowered where the file would pass its limit.
- A video or sound that is already on the phone is read where it is, at any size. The 100 MB and 200 MB limits now hold for downloads only.
- The module cache quota is 2 GiB: a ten-minute mix takes 230 MB and its video up to 1 GiB. Free space is still checked before each artifact.

**Before the export fee is turned on.** `manualCommit` is off in the app and on the server. With it on, the fee is reserved before the first picture and its job stays `DEBITED` while the phone works. `sweep_stuck_jobs` refunds a `DEBITED` job after 15 minutes, so an export that takes longer would lose its reservation and its finished file could not be handed over. The sweeper must first give a `PENDING` row of `editor_manual_commit_operations` a longer time. Do not turn the fee on before that migration is applied.

These numbers replace the 30-second, 720p, 16 MiB sound and 25 MiB MP4 values above for exports. Frame sampling and single PCM decodes keep theirs. No price changed. Native tests cover the joins between pieces of sound, picture order, 1080p, upright video, a held picture and an export over 30 seconds. A long export on a real iPhone, with its heat and battery use, is still to be measured.

## Amendment 2: 4K on the phone (2027-01-01)

The owner reported that 4K exports are not sharp. The only 4K file made so far was 3840x2160 at 13 Mbps, from a 1280x720 Library clip: cloud export enlarged it three times and lost nothing else. Cloud export takes MP4 only, so a 4K video from an iPhone camera (MOV) was refused, and nobody could export real 4K footage.

- One export picture is now at most 3840x2160 in any direction on a phone with more than 3 GB of memory. A phone with less keeps 1080p and sends 4K to cloud export. The module reports the limit it uses, so an installed build that reports 1080p is never asked for more.
- 4K gets 19, 38 or 50 Mbps for the three qualities. Above 1080p the rate grows more slowly than the number of pixels, and 50 Mbps is the most the writer takes. The 1 GiB file limit still holds, so a long 4K export gets less: all three qualities meet at 13 Mbps for ten minutes. H.264 and HEVC both work.
- A picture of 4K takes 33 MB, so one goes to the writer at a time and the 64 MiB picture store holds two. In the simulator reading held 118 MB and reading with drawing 300 MB, both flat. AVAssetWriter with the Mac's hardware encoder held 85 MB at the speed of an export and 330 MB at full speed. The simulator's software encoder holds more than 1 GB, so its totals say nothing about a phone.
- A photo of another shape than the output is prepared at up to twice the pixels of the output where the photo has that detail. The old limit of 8 million pixels made a 12-megapixel photo soft in 4K. Nothing changes at 1080p.
- The export screen says when a clip is enlarged more than 1.5 times, zoom keyframes included, because such a clip looks soft at any bit rate. Clips from Photos have their size in the project. Files clips are measured on the phone, and Library videos by `GET /api/v1/jobs/:id/media-info`. A size that cannot be read shows nothing.

4K made on the phone is free, as 720p and 1080p are. The price of cloud export did not change. HDR recordings are still written in standard range. Speed, heat and memory of a 4K export on a real iPhone were still to be measured; amendment 3 has the first numbers.

## Amendment 3: the export screen opens on the right size (2027-01-01)

The export screen opened on 720p each time and did not keep what a person picked, so an export was 720p unless the person picked another size again. Clips made with Veyrnox.ai are 720p or larger and iPhone clips are often 4K, so this alone made exports look poor.

- The screen opens on the size that the account picked last on this phone. The size is kept on the phone, apart from the size of cloud export, because each cloud size has its own longest length (4K 30 seconds, 1080p two minutes, 720p five minutes).
- Without a saved size it opens on 4K when one clip on show fills a 4K picture at an enlargement of 1.5 or less, and on 1080p otherwise. One such clip is enough: at 1080p it would lose detail. A clip whose size must be asked for starts at 1080p and can change to 4K when the answer arrives, but not after the person picked a size, and not while an export is being started or made.
- It does not open on 4K when the project is so long that 4K gets less than its full rate. That starts a little over three minutes, where the export takes about ten minutes. The person can still pick it.
- It never picks a size itself that the phone must send to cloud export, because that costs credits. A person can pick such a size. It then stays until they leave the project and is not saved.
- "Use cloud export instead" takes along the size on show. A size that the person did not pick in this visit is lowered to the largest one that cloud export takes at that length, so the button does not lead to a refusal.

Measured on an iPhone 17 Pro Max with build 126: 18.8 seconds of 720p clips to 3840x2160 at 30 fps, High, H.264, took about 55 seconds and gave a 99 MB file at 42 Mbps. The app was not closed by the system and the phone wrote no low-memory report. Heat was not measured.
