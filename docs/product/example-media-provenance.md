# Creative feature example media provenance

Stage A1, created 2026-11-21. These four stills are original Veyrnox compositions, generated locally with no third-party media. No network downloads, provider/model calls, credit spend or dependency installs were used for this stage. The dark palette and mint accent follow `app/globals.css` (`--vx-base`, `--vx-panel`, `--vx-border`, `--vx-fg`, `--vx-accent`).

| File | How made | Tools | Date | Rights | Dimensions | Bytes |
| --- | --- | --- | --- | --- | --- | --- |
| `public/examples/ai-avatar-generator.webp` | Locally cropped and framed the existing fictional Mara portrait with original geometric orbit lines. Source: `public/avatars/fictional/mara.png`; provenance below. | Python 3, Pillow 12.3.0 (ImageOps, ImageDraw, WebP encoder) | 2026-11-21 | Original Veyrnox; generated locally with no third-party media | 1280×720 | 34,646 |
| `public/examples/text-to-speech.webp` | Original abstract text lines, arrow and mathematical waveform, drawn from shapes. No actual speech or product UI claim. | Python 3, Pillow 12.3.0 (ImageDraw, WebP encoder) | 2026-11-21 | Original Veyrnox; generated locally with no third-party media | 1280×720 | 8,638 |
| `public/examples/ai-voice-cloning.webp` | Original paired mathematical waveforms in contrasting cards; no recorded voice or person. | Python 3, Pillow 12.3.0 (ImageDraw, WebP encoder) | 2026-11-21 | Original Veyrnox; generated locally with no third-party media | 1280×720 | 14,098 |
| `public/examples/product-image-generator.webp` | Original generic bottle, blank geometric label, box and plinth, drawn from shapes; no branded product. | Python 3, Pillow 12.3.0 (ImageDraw, WebP encoder) | 2026-11-21 | Original Veyrnox; generated locally with no third-party media | 1280×720 | 11,554 |

The existing [fictional portrait manifest](../../public/avatars/fictional/manifest.json), dated 2026-10-24, records that the portraits were generated specifically for Veyrnox with OpenAI image generation, used no Lipsync.video or third-party portrait assets, and depict fictional adults. A1 only reads and composites the existing Mara asset; it makes no new image-generation calls. These are illustrative compositions, not evidence of output from the currently selected live workflow models.

Recreate from this checkout with `python3 scripts/create-still-examples.py`. This deterministic script uses only local Pillow operations and writes the five WebPs. It asserts each file is below 200,000 bytes. No fonts, stock images, competitor media or showcase clips are used.

Web URLs are `/examples/<slug>.webp`; mobile URLs are `https://veyrnox.ai/examples/<slug>.webp`. **Deploy the web assets before shipping a mobile build that uses these URLs.** Nothing is deployed by this work order.

The shared example note is localized as an illustrative-example disclaimer, rather than attributing every example to Veyrnox: the 7 deferred entries below still use their original external URLs. Both registries and all their existing posters are unchanged for these entries:

- `ai-human-generator`
- `ai-influencer-generator`
- (`lip-sync` is already local since PR #2584 and is not deferred.)
- `ai-talking-photo-generator`
- `video-dubbing`
- `talking-cartoon`
- `ai-baby-podcast`
- `product-avatar`

These entries are exceptions, not covered by the original-media rights statement above. The web and mobile media allowlist tests explicitly enumerate them; shrink those lists as subsequent stages land. Keep the existing CSP origin until the remaining external media has been replaced.

## First-run Create artwork (ADR-0380 phase 5)

Real Veyrnox results of the two unchanged example prompts, made on 2026-11-30 with the owner's approval to spend 13
credits. No source image, person or third-party media went in. Bundled mobile copies in `apps/mobile/assets/first-run/`
are byte-identical (`tests/createReceipt.test.mjs`). The caption on screen names the model.

| File | Model and prompt | Job | Edits |
| --- | --- | --- | --- |
| `public/examples/first-run-image.webp` | Nano Banana Pro, 16:9: "A cozy cabin in a snowy forest at dusk, warm light in the windows" | `d731fc4a-d071-421f-a1d6-f8bdf60a32a6` (2 credits; the second of two takes) | Resized to 1600×900, WebP |
| `public/examples/first-run-video.webp` | Veo 3.1 Fast, 16:9: "A paper boat drifting down a rainy city street, cinematic" | `a678744b-53a0-41ca-b608-9d4cedec2c6e` (9 credits) | One frame at 0.7 s, 1280×720, WebP |

The video frame is early on purpose: later in the clip a background sign shows a readable brand name. Do not use a
later frame or the clip itself.

## Original example videos (2026-12-11)

Six former WebM exceptions (`talking-avatar`, `singing-photo`, `avatar-dialogue`, `talking-animals`, `ai-ad-clone`, `product-video-generator`) are now original Veyrnox clips: `public/examples/<slug>.mp4` with a `<slug>.jpg` poster. The old WebM files could not play on iOS.

Made with the owner's approval to spend credits: text-to-video on Veo 3.1 Lite (`veo-3.1-lite-a1`, 23 credits each), original prompts, fictional adults and a fictional cat, unbranded products, no source media and no third-party media. 11 generations in total, 253 credits: a trial product clip, one clip per example, retries for dialogue, talking animals and singing, and a third singing take. Only the best of each is shipped. Re-encoded locally with ffmpeg (H.264, AAC, `+faststart`, 1280x720); the product clip is trimmed to 6 s. Each clip was checked frame by frame and for audio. These are illustrative results, not output of the live Kling avatar workflow. Web URLs are `/examples/<slug>.mp4`; mobile URLs are `https://veyrnox.ai/examples/<slug>.mp4`. **Deploy the web assets before shipping a mobile build that uses these URLs.**

The five clips with speech or singing have English captions beside them (`<slug>.vtt`), transcribed on-device from the shipped audio on 2026-12-28. The product clip has no speech. `/leaving-higgsfield` shows all six; replace the caption file whenever its clip changes.

The Veo 3.1 Lite card on the home page plays `public/showcase/veyrnox-veo-lite-product.mp4`: the product clip above, made with Veo 3.1 Lite, scaled to 960x540 with the sound removed. Its poster is the same clip's poster at that size.

The Muse card plays `public/showcase/veyrnox-muse-lantern-boat.mp4`: Muse Video 2.0 text to video, made on 2026-12-28 with the owner's approval to spend 23 credits (job `3ee9b2e8-d2a7-40b4-8721-b6cb314e8163`, first take). Original prompt: a red wooden boat with a lantern on a misty mountain lake. No people, text, brands or source media. Scaled to 960x540 with the sound removed; the poster is one of its frames.

## Ellis dance trio

The fictional Ellis photo was edited with Nano Banana Pro Edit (12 credits) to add two fictional adults. Kling 3.0 image to video cost 135 credits (147 total at creation). A free local trim removed 3.79 to 4.56 seconds. No template media, song or copied routine. Scaled to 1080 × 600 without cropping. Silent, 102 frames. The final pose is the poster. Hair meets the top edge near three seconds.

| Asset | SHA-256 |
| --- | --- |
| dance3-take2-trim.mp4 | d4604adb39b69afc3c90a5e96f070393fc283b32afcff508d36899d4a10792d4 |
| dance3-poster.png | 8fd80126a2b2557872b70cd8e18d3a103d0e1d0a01552cfa13f465b256ec17c7 |
| public/examples/ellis-dance-trio.mp4 | 311d6cce85fb777889cdc0e5cb6aa4b5c9825113f5912c3f746ff05c5ec8ad57 |
| public/examples/ellis-dance-trio.jpg | 84a8b72988c82bd852d75cf2f6c9a89abcf8d24390281e906b3a6363722238b5 |
