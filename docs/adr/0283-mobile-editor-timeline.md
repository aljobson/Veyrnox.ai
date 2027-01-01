# ADR-0283: Phone editor timeline, scrubbing and honest tabs

Status: Accepted for implementation; independent review pending.

The phone editor uses a fixed track header column and one horizontal scroller for the ruler and all lanes. Clips, markers and the playhead use the same pixels-per-frame coordinates. The zoom range is 0.25–8, initially 2; Fit includes 150 frames of tail. Scrubbing and timecode entry pause playback, and paused preview seeks use a half-frame threshold in source time.

Raw React Native responder props implement ruler scrubbing, a 300 ms hold to move, and immediate trim handles. Movement before the hold yields to scrolling. Active edits lock scrolling, preview a ghost, and commit once on release; termination discards the preview. Accessibility actions use the same timeline maths. No gesture dependency is added. A future gesture-handler integration can replace responder negotiation while preserving the pure helpers, cancellation semantics, and one-edit-per-gesture history boundary.

Move snapping follows the web: zero, the playhead, and every other clip edge are anchors, with a six-frame tolerance and the nearest shift of either moving edge winning. The phone also snaps the moved trim edge to these anchors for finger precision. Multi-selection moves use one delta clamped to the intersection of each member’s permitted range; a snap outside that range is dropped. Track targeting uses actual row order across all kinds and accepts only an unlocked matching kind for a single moving item.

Trims respect sequence limits and the source range, including rate and reverse playback, and clamp fades to the new length. Clips with timed fields the phone cannot slice (words, keyframes, parameterKeyframes, maskKeyframes, speedCurve, animation offset/span) are movable but cannot be trimmed. Images and graphics can extend beyond their nominal duration. Their source offset remains nonnegative because the shared save validator requires that even for still media; this is an additional lower bound to the frozen plan’s still-media exception.

Templates, Elements, Scenes, Clips, Assistant, Plugins and Review are hidden. Their existing phone actions did not implement the corresponding editor tools: unrelated routes, lists labelled as detection, and local markers labelled as review. Markers now have a dedicated tool; renaming commits on end editing. Existing translation keys remain available. Real catalogs, detection, timeline-aware assistance and shared review need later work.

Library video length comes from media-info, falling back to a checked export source link and a duration probe. Audio uses the checked link and probe; images use three seconds. Unknown durations add nothing. Links are never stored in the document or logged. Imports recheck mounted state and account ownership, then use the latest document, destination track and sequence counter. Entry imports retain the full source duration while clipping timeline length to 18,000 frames.

Implementation notes for the frozen work order: passing fps at the single syncPlayer call site is necessary to compute its required half-frame tolerance. Presentational helpers are moved unchanged; Adjust uses long seconds labels with existing frame values and one-second steps, plus separate one-frame actions. No document schema, dependency, server, export pipeline or paid operation changes are included.

Verification covers pure timecode and timeline maths, source lengths, responder gestures, accessibility, transport, preview seeks and asynchronous imports. The required full proof command remains the TypeScript/Jest/registry/catalog chain documented in the work order. This sandbox cannot open the owner’s shared build-slot lock, so a full-suite run requires a runner with access to that existing lock; targeted checks do not substitute for the independent full proof.

## Amendment (2026-12-31): clips change rows, sound under the video, + from any row

- **Dragging.** A held clip follows the finger over an outline of where it will land. A free place in a row of its own kind takes it. On a row of another kind, below the last row, or on top of another clip it gets a row of its own; on top of another picture that row is the layer above it. An extra row that is left empty goes away. A move in time goes to the nearest free place, so moving never puts one clip on another. Several clips held at once move in time only. Letting go where the clip was picked up saves nothing.
- **No hold needed to change rows.** A clip dragged up or down is picked up at once: on a real phone, waiting for a hold made a plain drag look broken. Sideways still moves the footage unless the clip was held first, because that is how the timeline is scrolled.
- **Rows out of sight.** Two or three rows fit on a phone. A clip held at the top or bottom edge scrolls the rows, and a new row, or the row of the clip just picked, added or moved, is scrolled into view. Other edits leave the rows where they are.
- **Sound row.** A video with sound shows it on a line under the picture. It is the same clip, drawn twice: a touch on either picks or moves both, and the saved project does not change. The line goes when the file has no sound track, when the sound was moved off the picture, and on a freeze frame. Android cannot tell a file without sound yet, so its line stays there, flat.
- **The + on a row** asks where from in both views: this device, cloud storage through Files, or the Library. A video can be added from a sound or text row and goes on a video row.

## Amendment (2027-01-01): a delete closes the film up, covered clips say so, All layers lists the layers

On a real phone, clips put together in the Editor looked as if they did not play. Two lay behind a clip on a lower row, which is drawn in front, and a delete had left black in the film. Nothing on the timeline showed either.

- **Delete closes up.** In the simple view a delete also takes out the stretch of film that would show nothing without the clip, as one step for Undo. Only that stretch closes. Deleting a picture that lies over the film, or a clip that could not be seen, moves nothing, and older gaps stay. Later pictures, sounds and words move up. Words and markers on the stretch go or shorten with it, and a title that runs across it stays in one piece.
- **Sound.** Music plays on without a jump and still stops with the last picture. Sound that was taken out of a clip is cut where its pictures are cut. Captions of a voice-over on clips without sound stay with the voice, which is left to finish. A sound gives up its end only where a later one needs the room.
- **What does not move.** A locked row keeps its place. When it holds a later picture, the gap stays, because closing it would put the film out of step. The advanced view keeps its own Ripple choice. A freeze frame gives its own row back the time it took, as before.
- **Covered clips.** A stretch of a clip that lies behind a picture filling the frame is dimmed and marked Covered. On a row hidden by hand the mark says Hidden. Screen readers hear the same. Only what is certain is marked. The shape of a picture comes from the pictures already read for the clip strip, since saved projects often have no size for a Library file. Until it is known, and for any picture that may have see-through parts, nothing is marked. That includes clips processed on the phone at 480 or 720 lines, because the project does not say whether they were cut out.
- **All layers** lists every row in timeline order with what is on it and its Lock, Mute and Hide switches, the same list that Adjust shows. It opened the media list before. The media list has its own button beside it.

No change to the saved project, the database, the web Editor or the export.
