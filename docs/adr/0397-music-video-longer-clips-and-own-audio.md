# ADR-0397: Longer music video parts and the person's own audio (proposal)

Status: Proposed
Date: 2026-12-06

## Context

Freebeat takes any uploaded track or a link up to about 6 minutes. Our music video takes a 5-30 s part of a song
made on Veyrnox (ADR-0381). Two separate limits apply:

- **Length.** 30 s means at most 4 shots. The cap is written in three places: the quote CHECK
  (`length_seconds BETWEEN 5 AND 30`), the shot ordinal CHECK (`ordinal BETWEEN 1 AND 4`) in the shot and request
  tables, and `MAX_SHOTS = 4` in the Worker. The join render and the lip-sync finishing pass are priced per second,
  so a longer part raises the price linearly; the per-person open-video limit and the spend ceiling also apply.
- **Source.** Only a Veyrnox song version is accepted (`private.music_video_song`). That is what makes the rights
  question simple: the person made the song here.

Nothing here is built.

## Proposal

1. **Raise the length first, Veyrnox songs only.** For example 60 s (8 shots). Every CHECK and constant above
   moves together in one migration, with the price shown before the press as today. No supplier change.
2. **Then the person's own audio.** An uploaded file (MP3, WAV, M4A) with a rights confirmation ("I own or have
   the rights to this audio"), stored like other private uploads, scanned, and reachable by the existing
   report and takedown path.

## Not proposed

- Trending commercial songs, or Spotify, YouTube, SoundCloud, Suno or Udio links. We have no licence for them,
  and the supplier terms forbid it.

## What a build needs

Supplier terms read for each provider in the chain; the moderation and takedown path confirmed for uploaded
audio; a price check at the new length; ADR-0381 amended.
