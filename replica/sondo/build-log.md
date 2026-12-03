# Sondo clean-room music-video build log

## 2026-12-03 — production workflow parity

Built a clean-room Sondo-inspired creation workflow on top of Veyrnox.ai's existing owner-scoped music-video engine. The implementation does not copy Sondo code, private APIs, assets, names, or provider contracts.

The web and React Native forms now expose four compact modes, four idea starters, eight production styles, optional character direction, lyric-guided storyboard control, 720p/aspect facts, no-watermark and no-burned-text disclosure, and private-first publication copy. These are functional controls: mode, character, and style compile into the existing server-screened `look` field, and lyric guidance rebuilds only storyboard text the creator has not edited.

Existing production boundaries remain intact: owned-song selection, measured 5–30 second range, exact server quote, separate Make press, per-shot debits/refunds, server-side join, history, cancel, and redo. No Sondo provider API was assumed or added.

Evidence:

- `node --test tests/musicVideoWeb.test.mjs`: 43/43 passed.
- Targeted web ESLint: zero errors; one pre-existing effect warning remains in `VideoNew.jsx`.
- Mobile TypeScript/TSX parse check: passed for all five changed mobile files.
- `git diff --check`: passed.
- Reticle verified the authenticated browser journey at net grade: an idea applied Sing + Story and Home movie state, character direction persisted, `POST /api/v1/music/videos/quote` returned 200, the receipt showed 40 Credits, and Make remained a separate enabled press. The browser used explicit synthetic auth/song/quote fixtures; it did not contact production services.
- ARTEMIS self-diagnosis passed host/config/credentials/toolchain checks but found no connected or bootable Android device, so no physical-device verdict is claimed.

AI Social Streaming stays a destination for finished, explicitly opted-in work. Creation remains under Make a Music Video; the workflow does not place creation controls inside the streaming surface.
