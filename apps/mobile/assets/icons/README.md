# Menu icons

Phosphor Icons (regular weight), MIT licence, https://phosphoricons.com (package `@phosphor-icons/core` 2.1.1).
Each SVG was rendered to a 96 x 96 white PNG so the app can tint it with the image component's `tintColor`; no icon
package is installed. Source files are not kept here. To add one: take the SVG from the package, replace `currentColor`
with `#ffffff`, and render it the same way.

MIT License. Copyright (c) 2023 Phosphor Icons.

Create screen additions: video-camera, music-notes, wrench, smiley (Phosphor regular, same render steps).

Cinema additions: thumbs-up, bookmark-simple, heart, trophy, flag (Phosphor regular, same render steps).

Design system v2 additions (Phosphor regular, same render steps): envelope-simple, key, shield-check, check, plus,
gear-six, arrow-left, magnifying-glass, lightning, camera, sun, moon, moon-stars, text-aa, eye, eye-slash,
device-mobile, shopping-bag, paint-brush, storefront, user-circle-gear, swatches, circle-half, sliders-horizontal.
Phosphor fill weight (selected tab): house-fill, sparkle-fill.

Design system v2 phase 2a additions (same render steps): star, arrow-up, arrow-down, arrow-square-out; star-fill (fill weight).

Design system v2 phase 2b additions (same render steps): arrow-right, globe, brain, cpu.

Tools, Face filters and Studio skills additions (same render steps): arrows-out, selection-background,
frame-corners, magic-wand, film-reel, user-sound, waveform, faders, speaker-high, monitor-play, drop-half, lightbulb,
hourglass, pen-nib, bandaids, chat-text, slideshow, folder-simple-plus, list-checks, push-pin, identification-card,
gauge, aperture.

google-g.png is the multicolour Google "G" mark (Google sign-in branding guidelines). It is never tinted.

Instruments card: piano-keys.png is Phosphor regular 2.1.1 (same render steps; it replaced an earlier hand-drawn icon).

Audio parity additions (Phosphor regular 2.1.1, same render steps: replace `currentColor` with `#ffffff`, then `rsvg-convert -w 96 -h 96`): vinyl-record, microphone, headphones, chats-circle, swap, crosshair, scissors, arrows-horizontal, pause-circle, arrow-counter-clockwise, arrow-clockwise.

Music P4a additions: playlist, compass (Phosphor regular 2.1.1, same white 96 × 96 render steps). Reused locally cached package SVGs; no dependency install.

Music P4b Explore: users-three (Phosphor regular 2.1.1, same white 96 × 96 render steps). Reused the cached package SVG; no dependency install. The icon identifies the public Music community, distinct from the Discover compass.
Speech studio addition: wave-sine (Phosphor regular, same render steps), for pitch.

Music P4c additions: broadcast (publish), globe-x (unpublish), share-network (native link sharing). Phosphor regular 2.1.1, cached package SVGs rendered white at 96 × 96 with rsvg-convert; no dependency install.

Music Editor instrument additions: guitar and keyboard use Phosphor regular 2.1.1 (MIT), rendered white at 96 × 96 with rsvg-convert. Drum uses Lucide's drum icon (MIT, https://lucide.dev), rendered with the same white 96 × 96 process: Phosphor 2.1.1 has no drum, so it stays the one non-Phosphor menu icon. These identify actual instrument families instead of reusing generic audio glyphs.

Library delete: trash.png is Phosphor regular 2.1.1 (same render steps; it replaced an earlier hand-drawn icon).

Icon consistency pass: record (MIDI record button; vinyl-record stays for Albums), check-square and square (checkboxes), Phosphor regular 2.1.1, same render steps.

Result-screen icons: play-fill and pause-fill (Phosphor fill weight 2.1.1) for the round play buttons, so the glyph carries no ring of its own inside a round button; download-simple (regular) for "Save to photos". Same white 96 × 96 render with rsvg-convert.

Instrument picker additions: speaker-hifi, waves, wave-sawtooth, megaphone-simple, music-note-simple (Phosphor regular 2.1.1, same white 96 × 96 render with rsvg-convert, from the locally cached package).
Smart Cut feedback: thumbs-down (Phosphor regular 2.1.1, same render steps).
Stepper minus: minus (Phosphor regular 2.1.1, same render steps), so the minus matches the plain plus beside it.

Create screens: timer, grid-four, tree-structure and text-align-left (named `textLines`), Phosphor regular 2.1.1, drawn from the same paths as the website (`app/veyrnox/_components/phosphorIcons.mjs`), same render steps.

First-run sound button: speaker-slash is made from this folder's speaker-high.png with a round-capped slash cut through it (white, 96 × 96, rsvg-convert), so the on and off glyphs match.

Refer & Earn menu card: gift (Phosphor regular, same render steps).
