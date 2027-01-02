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

## "No photo needed" row (2026-12-28)

The Templates page shows seven of the clips above, each with the exact prompt of the take that shipped. The prompts were read from the jobs on 2026-12-28. Where a clip had more than one take, comparing frames found the one that shipped; the drink clip starts one second into its take. No new media was made. `tests/noPhotoIdeas.test.mjs` fails if a prompt on the page differs from this table.

| Clip | Model | Job | Prompt |
| --- | --- | --- | --- |
| `public/showcase/veyrnox-muse-lantern-boat.mp4` | Muse Video 2.0 | `3ee9b2e8-d2a7-40b4-8721-b6cb314e8163` | Cinematic wide shot at blue hour: a small red wooden sailing boat with a glowing lantern at its bow glides slowly towards the camera across a perfectly still mountain lake. Low mist drifts over the water, snow-dusted peaks catch the last pink light behind it, and the lantern's warm reflection ripples in the boat's wake. The boat stays centred in frame. Slow, smooth push-in, shallow depth of field, rich natural colour, realistic water physics. Gentle water lapping and a soft breeze. One continuous shot, no people, no text, no logos. |
| `public/showcase/veyrnox-veo-lite-product.mp4` | Veo 3.1 Lite | `2bb01cdc-d982-45b3-af5b-b8c2ad095153` | Wide premium product commercial, the entire glass bottle of sparkling citrus drink fully in frame from base to cap with generous empty space above it, centered on a glossy dark surface. Slow gentle camera push-in, water droplets sliding down the glass, orange slices and ice cubes splashing in slow motion around the base, bubbles rising, dramatic rim lighting, crisp fizz sound. Continuous motion throughout. Clean studio look. |
| `public/examples/talking-animals.mp4` | Veo 3.1 Lite | `a285f45c-ff6f-4477-a6b9-a43995f65be2` | Tight front-facing close-up of a fluffy ginger tabby cat looking straight into the camera on a sunlit kitchen counter, its mouth opening and closing clearly and continuously in time with speech like a cartoon talking animal, expressive eyebrows and whiskers moving, head bobbing slightly. A warm friendly voice says in English: "Good morning! Breakfast time already?" Photorealistic fur, shallow depth of field, steady camera, clear voice audio. |
| `public/examples/avatar-dialogue.mp4` | Veo 3.1 Lite | `a838bac5-f210-430a-a605-f8db35db1a15` | Medium two-shot of two fictional adults facing each other across a small cafe table, each looking at the other and actively speaking in turn with clearly visible lip movement, no drinking, hands resting on the table. The man speaks first, clearly in English: "Did you finish the plan?" Then the woman answers right away, smiling: "Almost, I'll send it tonight." Clear dialogue audio for both voices, natural expressions, warm sunlit cafe, steady camera, shallow depth of field. |
| `public/examples/ai-ad-clone.mp4` | Veo 3.1 Lite | `6dc2aeb0-b469-47cd-a6b1-24c3cd2516e0` | Clean product ad in a bright minimal studio with a pastel backdrop: a fictional adult presenter holds up a plain matte-white skincare bottle with a blank label and says in English with an enthusiastic smile: "Simple, gentle, and made for every day." Natural lip-sync, smooth hand movement presenting the bottle to the camera, soft key light. Steady camera, realistic skin. |
| `public/examples/talking-avatar.mp4` | Veo 3.1 Lite | `fa3742fb-6508-4fe9-a7f3-e4098596b1c4` | Cinematic medium close-up of a fictional friendly adult woman teacher in a bright modern classroom, facing the camera, speaking warmly and naturally with small hand gestures and natural blinking, her lips moving in sync as she says in English: "Welcome! Today we are going to explore something wonderful together." Soft daylight, shallow depth of field, bookshelves and a plain blank whiteboard behind her. Steady locked-off camera, realistic skin, natural motion, clear audio of her voice. |
| `public/examples/singing-photo.mp4` | Veo 3.1 Lite | `273fc963-ebb5-434b-a43a-b2f5f17239f8` | Medium close-up of a fictional smiling young adult woman looking straight into the camera lens, performing a cheerful upbeat original pop song, singing "la la la, shine on, shine on" with a big joyful open smile, bright wide eyes, relaxed forehead, confident and happy, gentle head bounce to the beat. Warm softly blurred fairy lights behind her, plain cozy sweater, steady camera, realistic skin, nothing in her hands, no paper. Clear sung vocals with light upbeat backing music. |

## Ellis dance trio

The fictional Ellis photo was edited with Nano Banana Pro Edit (12 credits) to add two fictional adults. Kling 3.0 image to video cost 135 credits (147 total at creation). A free local trim removed 3.79 to 4.56 seconds. No template media, song or copied routine. Scaled to 1080 × 600 without cropping. Silent, 102 frames. The final pose is the poster. Hair meets the top edge near three seconds.

| Asset | SHA-256 |
| --- | --- |
| dance3-take2-trim.mp4 | d4604adb39b69afc3c90a5e96f070393fc283b32afcff508d36899d4a10792d4 |
| dance3-poster.png | 8fd80126a2b2557872b70cd8e18d3a103d0e1d0a01552cfa13f465b256ec17c7 |
| public/examples/ellis-dance-trio.mp4 | 311d6cce85fb777889cdc0e5cb6aa4b5c9825113f5912c3f746ff05c5ec8ad57 |
| public/examples/ellis-dance-trio.jpg | 84a8b72988c82bd852d75cf2f6c9a89abcf8d24390281e906b3a6363722238b5 |

## Films on the first questions (2027-01-02)

Each answer on the first questions has a silent 8-second film of that answer being used. The films are drawn in code and captured frame by frame by `scripts/onboarding-films`. No model was called for them and nothing was spent.

- **Publish something**: pick the networks, write a caption, publish, and the video lands on each network in its own shape. The video is `public/motion-previews/drive.mp4`. It shows Instagram, YouTube and Facebook because a video posts to them directly. TikTok is left out because it takes a draft that is finished there. The logos are the ones in `apps/mobile/assets/networks`.
- **Create a video**: the first words of a real prompt, and the real result: `public/showcase/veyrnox-muse-lantern-boat.mp4`, Muse Video 2.0. The full prompt is under "No photo needed" row above.
- **Create an image**: the whole of a real prompt, and the real result: `public/examples/first-run-image.webp`, Nano Banana Pro.
- **Create a Song**: the song, its name and its words are made up for the film. The cover is a frame of `public/motion-previews/drive.mp4`. No model made any of it, and no model is named.
- **Edit a video**: cut a piece out, add a title, add a look, play the result. The footage is `public/motion-previews/film-traveller-follows-ferry-route-harbour-hilltop.mp4` and `public/motion-previews/drive.mp4`. The look is the Editor's own Faded print filter, run through the Editor's own pixel code.
- **Edit music**: a drawing of a beat being rearranged. It has no source media.

The phone app shows a price on the boat and the cabin only, and it is the price of the model that made them. Change `modelIds` in `apps/mobile/src/lib/firstRunShowcaseClips.ts` if either result is replaced.

The phone app and the website play the same files, 1080 × 604. The phone app puts its play button over the bottom right corner, so nothing that matters is drawn there.

| Asset | Answer | SHA-256 |
| --- | --- | --- |
| public/film/publish-a-video.mp4 | Publish something | b46ef8a1113ad5369e24daf6ca4de7a219d3a42125cccf1176be4f5f50573fdb |
| public/film/publish-a-video.jpg | Publish something | 2acb55ee5901867a7cdb425546be01909fc95ce25ef573435a927264d241e164 |
| public/film/create-a-video.mp4 | Create a video | ead589e9f7dd4f8c8c29176cc5abbf06902ec3ee4db040368dc9de6636f17135 |
| public/film/create-a-video.jpg | Create a video | 7c3a2419d1dd69686522845df75d1cede82ff2e0c678f88796352514cce40ce4 |
| public/film/create-an-image.mp4 | Create an image | 770ff982be2b5266ef3ae7b6e5094e0a7b23140e67abf94f662db6dbbd17db46 |
| public/film/create-an-image.jpg | Create an image | d3f2bf4f059ed4cf8834d171ed85333d0412f978b4ab802bf285de671276d18e |
| public/film/create-a-song.mp4 | Create a Song | fd7742c6449c447936f540689dbbc0d9d881b77719ac2160827db497d64f8828 |
| public/film/create-a-song.jpg | Create a Song | d24fb8f02272fba35e0adae74bd16b5edfcba95a63f2918e66e56a41669002a8 |
| public/film/edit-a-video.mp4 | Edit a video | 10862f89854d278a34804379ae463897bea5f2333e77116dd7fbd4e3343952f9 |
| public/film/edit-a-video.jpg | Edit a video | 67b8598ef8eaa1e243c3dfb268bc185f6109101789cd3d6b2b2b9842a72c79ea |
| public/film/edit-music.mp4 | Edit music | 06f6fe65cd4e4c73e1d8e56c6d917fe2edfad78cdb328d9f9e07862429de67a9 |
| public/film/edit-music.jpg | Edit music | eea7e9c91daf5466315c8b516afd65f724a1a664a794274d80e98095a7e6774e |

The first lines of `scripts/onboarding-films/render.mjs` give the command that renders them again.
