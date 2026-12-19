# Create start model: measured speed

The owner's rule: Create opens on the fastest model that does the job, with its price shown. People can pick another model. The app never says "Fastest".

## Result

| Goal | Opens on | Median | Price | Why |
|---|---|---|---|---|
| Image | Nano Banana | 33.6 s | 5 credits | Tied with Flux.2 [pro] for fastest. The tie goes to the lower price |
| Video | Veo 3.1 Lite | 73.1 s | 23 credits | Fastest model with enough samples |

## Measurements

Taken on 2026-12-19 from finished creations in production: the time from pressing Create to the finished file being stored. Only the service each model uses today is counted. Only totals were read.

| Model | Type | Creations | Median | Credits |
|---|---|---|---|---|
| Flux.2 [pro] | Image | 5 | 32.3 s | 8 |
| Nano Banana | Image | 69 | 33.6 s | 5 |
| Nano Banana Pro | Image | 1 | 52.0 s | 12 |
| Seedream v4 | Image | 6 | 167.2 s | 5 |
| Veo 3.1 Lite | Video | 29 | 73.1 s | 23 |
| Veo 3.1 Fast | Video | 4 | 76.8 s | 45 |
| Hailuo 02 | Video | 8 | 109.2 s | 47 |
| Wan 2.5 | Video | 5 | 138.1 s | 93 |
| Seedance 2.0 Fast | Video | 6 | 155.6 s | 101 |
| Kling 2.6 Pro | Video | 15 | 508.9 s | 83 |

Not measured: `flux-2-pro-1k-kie` and MAGI-2.

## Limits

- The image result is a tie, not a win. Flux.2 [pro] is 1.3 s ahead on five creations. Nano Banana's own weekly median was 32.6 s and 33.1 s in the last two weeks.
- Models with fewer than five creations do not count as measured. Veo 3.1 Fast and Nano Banana Pro were slower on the few they have.
- Samples come from different days, prompts and lengths. This is real use, not a controlled test.

## Rule in code

`app/veyrnox/_lib/measuredModelSpeed.mjs` holds the medians and `starterModel` applies them:

1. Models within 2 s of the fastest measured model are tied. The lowest price wins.
2. Other measured models follow by speed.
3. Unmeasured models come last, by price.

Measure again when a model moves to another service or a new model is added, and change the table and this page together.
