# ADR-0393: Beat clip mute (v5 region field)

Status: Proposed
Date: 2026-12-05

## Context

The beat editor can mute a whole track but not one clip. The Mozart-style studio we
are matching has a per-clip mute. A saved region has an exact key set: `validateBeat`
(`beatDocument.mjs`) rejects any extra key on a drum, MIDI or audio region, so a
`mute` flag cannot be added without a document change. Other readers also need to
change: the phone app keeps its own region types and playback
(`apps/mobile/src/lib/beatNative/`), and cloud saves are fenced by declared client
version (ADR-0361, ADR-0366).

## Decision

1. **Use the existing v5 fence, not a new version.** A region may carry an optional
   `mute: true` in a version 5 document only. A region with no `mute` key is audible,
   so every existing document stays valid and unchanged. `mute: false` is never
   stored; unmuting deletes the key. Muting a clip in a v4 document uses the existing
   explicit pure upgrade (`upgradeBeatToV5`), exactly as markers do, so it needs
   `beatV5Writes` on and is refused (with the existing read-only message) while that
   switch is off. v4 and older documents with a `mute` key are invalid.
2. **No database change is planned.** ADR-0361's migration (0564) already admits
   versions 1 to 5 and the saved document is stored whole. This must be confirmed by
   a replay test that saves, restores and prunes a v5 document with muted regions
   before the flag is flipped. If any SQL function inspects region keys, the plan
   below stops and a migration is added through the apply workflow.
3. **Playback and export treat a muted clip as silent everywhere a track mute is
   honoured:** the sequencer (`beatSequence.mjs`), the MIDI window
   (`beatMidiWindow.mjs`), audio playback and segments (`beatPlaybackAudio.mjs`,
   `beatAudioSegments.mjs`), the mixdown and export paths (`beatExport.mjs`,
   `beatMixdownSources.mjs`), and the phone app's engine. One shared predicate
   (`regionAudible(track, region, solo)`) replaces the scattered track-only checks.
4. **Editing:** one undoable op `setRegionMute(doc, regionId, muted)`. It keeps the
   document's version floor (never lowers v5). A muted clip shows dimmed with a
   mute badge, and a Mute / Unmute item sits in the clip menu and the palette.

## Rollout and rollback

1. Ship the readers first, with the writer inert: the validator accepts `mute` in
   v5 documents, playback and export honour it, and the phone app honours it. No
   control can set it yet.
2. Release the phone build that honours `mute` and wait for it to be the supported
   floor. Until then a phone on an older build would play a muted clip, which is a
   wrong result rather than a refusal, so the control must not ship before it.
3. Ship the Mute control behind the existing `beatV5Writes` switch. Only the owner
   enables it, last, as in ADR-0366.
4. Rollback: switch `beatV5Writes` off. Documents that already carry `mute` stay
   readable and stay muted. Never strip `mute` on a downgrade, because that would
   silently make muted clips audible. Do not edit applied migrations.

## Consequences

- Older web bundles (declared reader version 4) are already blocked from replacing
  v5 documents, so they cannot damage or drop the flag. They would classify a v5
  document as read-only through the existing path.
- A song with a muted clip cannot be opened for editing while the write switch is
  off. This is the same rule as markers and is accepted.
- The phone app is the long pole: its release cadence decides when the control can
  ship.

## Verification

- Pure tests: the validator accepts `mute: true` only on v5, rejects it on v4 and
  rejects `mute: false` or any other value; `setRegionMute` is immutable, undoable
  and keeps the version floor; `regionAudible` covers solo and track mute together.
- Playback and export tests prove a muted clip is silent in the sequencer, the MIDI
  window and the rendered mixdown, and a neighbouring clip is not.
- The beat v5 replay scripts (`scripts/test-music-beat-v5.mjs`, `-rest.mjs`) gain a
  document with muted regions to prove save, checkpoint, restore and prune.
- The phone app has a matching test that a muted region produces no events.

## Open questions for the owner

- Is `beatV5Writes` on in production today? The control inherits that switch.
- Is the phone app's next build far enough away that clip mute should wait, or
  should it ship web-only with a visible "plays on this device only" note? This ADR
  recommends waiting, since the web-only path plays muted clips on the phone.

## Allocation

Number 0393 was checked on 2026-12-05 against `origin/main` and the open PRs: the
highest on main is 0392 and no open PR or branch names 0393. Re-check against main
and open PRs immediately before merging, because another session may take it.
