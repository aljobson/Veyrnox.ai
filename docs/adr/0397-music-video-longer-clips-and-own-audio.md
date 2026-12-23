# ADR-0397: Longer music video parts and the person's own audio (proposal)

Status: Item 2 accepted (owner, 2026-12-23) and built, switched off. Item 1 proposed.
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

This section describes the state before item 2 was built (see Amendment 1).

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

## Amendment 1: the person's own audio is built, switched off (2026-12-23)

The owner approved item 2 for the website and the phone app before item 1. The part stays 5-30 s.

- **Switch.** `musicVideoOwnAudio` in `APP_RUNTIME_FLAGS`, absent everywhere, so off. It also needs the Music
  `sources` flag, because the upload uses `/api/v1/music/sources`. While it is off the song, quote and redo-quote
  routes answer `feature_unavailable` before any read or charge, and both forms show nothing. The phone app asks the
  server (`/music/videos/song?source_id=`), so no app build is needed to turn it on or off.
- **Turning it off.** A quote made while it was on can still be bought until it expires (5 minutes). Paid videos finish.
- **Formats.** The device decodes the file and cuts the chosen part, and only that part is uploaded, as a 44.1 kHz
  WAV (30 s stereo is 5.3 MB). MP3, M4A/AAC, WAV and FLAC are the target; any other format works only where the browser
  or phone can decode it. The file may be 50 MB and 15 minutes. The server and the join see only a format they
  already accept.
- **Rights and storage.** The existing private source store (0462): a rights confirmation tied to each upload, 25
  files and 200 MB per person, erased with the account.
- **Database (0731).** `music_video_quotes.owned_source_id`; a quote names a song version or an owned source, never
  both. Price, debit, refund and replay are unchanged. A source cannot be removed while a video that uses it is
  still being made (`source_in_use`).
- **No lyrics.** An upload has none, so the storyboard uses its scenes and captions are not offered.

**Before it is turned on:**

1. Read the terms of each supplier that receives the audio (Crun and the fal fallback) for uploaded music.
2. Confirm that a report and a takedown reach uploaded audio. `evidence_holds` needs a job, and an upload has none:
   the finished video can be held, its source can only be held by storage key. The upload itself is not scanned.
