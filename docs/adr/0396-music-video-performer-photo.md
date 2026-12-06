# ADR-0396: Music video performer photo (proposal)

Status: Proposed
Date: 2026-12-06

## Context

Freebeat keeps the same performer across shots from one uploaded photo or a saved character. Our music video
(ADR-0381) renders each 8 s shot from text only (`veo-3.1-lite-kie`, `crun:google/veo3-1-lite-t2v`), so the
performer changes between shots. The character text in the look helps, but no picture holds the face.

No image-to-video route for Veo Lite exists in any migration. Nothing here is built.

## Options

1. **Start image per shot on an image-to-video route.** One uploaded photo or a saved character image is the first
   frame of every shot. Needs: an image-to-video catalog row and route on the cheapest supplier that has one
   (Crun first, then kie, then fal); a recorded supplier price from a paid probe; a new shot price if it differs
   from the text route. The quote must show the new price before the press.
2. **Reference image (subject reference) route.** The photo is a reference, not the first frame. Better variety
   per shot, but fewer suppliers offer it and the cost is higher.
3. **Keep text only, add a fixed character seed in the look.** No cost, no new risk, weakest result.

## What any option needs before a build

- Content scan of the uploaded photo (`content_scans`, the same path as other uploads), failing closed.
- A likeness rule: the photo must be of the person pressing, or of a character they made. No public figures.
  Report and takedown follow the existing music video path.
- The photo is stored like other private uploads (random R2 key, owner-only, deleted with the creation and with
  the account under ADR-0111 and ADR-0116).
- A paid sample of 3 shots on staging to judge face hold before any price is set (owner approves the spend).

## Decision

None yet. Recommended next step: option 1, after one staging probe of the cheapest image-to-video Veo Lite route.
