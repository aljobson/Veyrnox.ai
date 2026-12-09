# Infinite Canvas

Infinite Canvas is the visual planning workspace at `/app/canvas`. It is a standalone Veyrnox.ai Studio and does not depend on the hidden seven-stage Film Studio.

Users can begin with a blank canvas, a film starter or a music-video starter. Prompt and reference cards connect to image, video and audio cards. Cards can be moved across a large workspace, connected, duplicated into branches, edited and removed. The canvas supports panning, zooming and fitting the active graph into view.

The workspace saves automatically in the current browser, scoped to the current signed-in account or to the guest browser when signed out. Changing accounts loads that account's browser canvas. Choosing another starter never replaces existing work on the first press: the user must press the same choice again to confirm.

Image and video cards compile connected prompt cards into the existing Create handoff. Opening Create prepares the prompt, model, aspect and supported duration but never submits a generation or spends Credits. Audio cards link to Audio. The music-video starter also links directly to the Music Video composer, and the composer links back to the music-video Canvas starter.

The interface never asks users to read, import or edit raw structured data. Browser storage is an implementation detail. Stable Library identifiers may be recorded on a card after a generation, while temporary signed media links should not be stored.

The original Film Studio remains hidden under ADR-0344. Its Canvas view shares the same graph component, but `/app/canvas` is the supported, simple user entry point for film and music-video planning.
