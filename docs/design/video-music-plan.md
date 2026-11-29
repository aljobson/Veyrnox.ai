# Video, Music and Music Video: design brief

Status: draft for owner review. Nothing is built. Read from `c7ee9c76e`; not run in a browser or simulator.

Design: [canvas](https://claude.ai/artifact/FbWtWe61Z992NwQMWNAZpA) (bottom row) and `video-music-flows.mmd`.

## Found today

- **Web Audio hub has no song card.** `/app/audio` lists Sounds, Speech and Dub. Song creation is at
  `/app/music/create`, reached from other places (templates, the Music section's own pages, chat).
- **Mobile does list song creation** from its audio hub and Music screens.
- **No end-to-end music video.** There are music video templates, lip-sync models, and a mobile Best Cut option that
  arranges clips you already have. Film Studio is hidden (ADR-0344).
- **Existing pieces to reuse:** Suno songs (ADR-0376, 0379), the one-price composite job pattern (ADR-0029),
  lip sync (ADR-0374), the editor and its server render (ADR-0261, production flag off per that record).

## References (Mobbin)

| Pattern | Seen in | Used here |
|---|---|---|
| Composer with chips for lyrics and style, results above | [ElevenLabs, creating a song](https://mobbin.com/flows/aec88e24-9f21-4bbb-8445-bf02affaf99e) | Song create |
| Suggested prompts and a vocals switch | [YouTube, AI track](https://mobbin.com/flows/673b3e19-b543-4ffc-8872-8c127a2f2e8f) | Song create |
| Pick the part of a song on a waveform | [Riveo, adding a song](https://mobbin.com/flows/fececbe7-a323-4c0d-bac8-a70aeabe065e) | Music video step 1 |
| Cost shown before spending | [CapCut, AI video](https://mobbin.com/flows/0ea5e1f5-22d2-4fe2-baa3-f37e05e77420) | Receipt |
| "You can leave, we'll tell you" progress | [TikTok, create a video](https://mobbin.com/flows/7f975561-2708-4fb0-9352-1467152b94ce) | Progress |
| Shot-by-shot storyboard | [Luma, web](https://mobbin.com/screens/5623960d-2926-49bf-8495-305171c65eab) | Web storyboard |

## Proposed

- **Create** covers image and video. **Music** is its own area: Song, Sounds, Speech, Dub, Music video.
- ADR-0380 sends the "audio" first-run choice to Audio. It should open **Song** instead.
- **Music video:** song and part, look, storyboard, receipt, generate, result with per-shot redo.

## Owner decisions (all five recommendations accepted, 2026-11-29)

| # | Decision | Accepted |
|---|---|---|
| 1 | Where Music sits. Today's accepted navigation puts Audio in the secondary menu. | Give Music a main slot: Home, Create, Music, Editor, Library. Move Publish to the secondary menu. |
| 2 | First music video length. | Up to 30 seconds. |
| 3 | Which songs can be used. | Only songs made in Veyrnox at first. Uploads need a rights decision. |
| 4 | Performer photo and lip sync. | Leave out of version 1; likeness and consent need their own review. |
| 5 | Charging. | One quote and one press; each shot refunds on its own if it fails. Needs a ledger design. |

## Must be settled before building a music video

- **Supplier terms:** whether the song supplier allows its output in a published video.
- **Cost:** a video is several paid clips. Price the 15 and 30 second cases from the catalog first.
- **Joining clips to the song:** in the browser (free, weak on phones) or on the server (not on in production).
- **Money spine:** a new composite job touches debits and refunds, so it needs its own ADR and ledger tests.
- **Moderation** of generated shots and of lyrics shown as text.

## Order

1. Music area: add the song card on web and one shared layout on both. No new spending path.
2. Video and Song create in the B + C layout, with the first-run phases in `first-run-plan.md`.
3. Music video ADR, price and terms checks.
4. Music video version 1: Veyrnox songs, up to 30 seconds, no performer photo.
