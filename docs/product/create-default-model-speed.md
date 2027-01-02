# Create start model: measured speed

The owner's rule: Create opens on the fastest model that does the job, with its price shown. People can pick another model. The app never says "Fastest".

## Result

| Goal | Opens on | Median | Price | Why |
|---|---|---|---|---|
| Image | Nano Banana | 33.4 s | 5 credits | Tied with Flux.2 [pro] for fastest. The tie goes to the lower price |
| Video | Veo 3.1 Lite | 69.8 s | 23 credits | Fastest model with enough samples |

Veo 3.1 Lite also comes before Muse Video 2.0, which costs the same 23 credits. Muse took more than twice its own median in 26% of creations and up to 18 minutes. Veo 3.1 Lite did in 5%.

## Measurements

Taken on 2027-01-02 from finished creations in production over 60 days: the time from pressing Create to the finished file being stored. Only the service each model uses today is counted. Only totals were read.

| Model | Type | Creations | Median | Credits |
|---|---|---|---|---|
| Flux.2 [pro] | Image | 9 | 33.1 s | 8 |
| Nano Banana | Image | 94 | 33.4 s | 5 |
| Nano Banana Pro | Image | 11 | 34.3 s | 12 |
| Seedream v4 | Image | 4 | 24.1 s | 5 |
| GPT Image 2.5 | Image | 4 | 47.6 s | 3 |
| Veo 3.1 Lite | Video | 384 | 69.8 s | 23 |
| Muse Video 2.0 | Video | 72 | 118.8 s | 23 |
| Wan 2.5 | Video | 5 | 119.9 s | 180 |
| Hailuo 02 | Video | 4 | 134.3 s | 47 |
| Seedance 2.0 Fast | Video | 10 | 174.6 s | 101 |
| MAGI-2 | Video | 6 | 176.0 s | 128 |
| Kling 2.6 Pro | Video | 27 | 255.3 s | 83 |

### Models that never open first

They need a photo, a video or a song, or they run in several steps. The waiting screens use these medians to say how long a creation usually takes.

| Model id | Creations | Median |
|---|---|---|
| `topaz-upscale` | 5 | 19.0 s |
| `bria-expand` | 5 | 21.3 s |
| `qwen3-tts` | 16 | 31.6 s |
| `background-remove-fast` | 11 | 32.2 s |
| `suno-sounds` | 8 | 32.2 s |
| `upscale-2x-clean` | 8 | 34.1 s |
| `nano-banana-pro-edit-grsai` | 25 | 47.4 s |
| `nano-banana-3-edit` | 5 | 61.3 s |
| `ace-step-1.5` | 41 | 97.3 s |
| `kling-3.0-i2v-kie` | 10 | 112.9 s |
| `kling-3.0-standard-i2v` | 19 | 115.3 s |
| `seedance-2.6-flash-photo` | 7 | 136.4 s |
| `kling-3.0-i2v` | 12 | 137.0 s |
| `video-agent` | 5 | 154.1 s |
| `kling-avatar-v2` | 11 | 193.2 s |
| `editor-server-render` | 23 | 214.8 s |
| `seedance-2.0-reference` | 5 | 236.5 s |
| `latentsync` | 9 | 313.6 s |
| `kling-o1-reference` | 8 | 430.1 s |

## Limits

- The image result is a tie, not a win. Flux.2 [pro] is 0.3 s ahead on nine creations.
- Models with fewer than five creations do not count as measured: Seedream v4, GPT Image 2.5 and Hailuo 02.
- Samples come from different days, prompts and lengths. This is real use, not a controlled test.

## Rule in code

`app/veyrnox/_lib/measuredModelSpeed.mjs` holds the medians. `starterModel` applies `MEASURED_SECONDS`:

1. Models within 2 s of the fastest measured model are tied. The lowest price wins.
2. Other measured models follow by speed.
3. Unmeasured models come last, by price.

Where a list is sorted by price, `fasterFirst` decides between models that cost the same.

Measure again when a model moves to another service or a new model is added, and change the table and this page together.
