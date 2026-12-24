# ADR-0404: Own-voice cloning on Crun Qwen3

Status: Accepted 2026-12-23 (owner: "I approve it already. I want it to be built", with a 50% markup on Crun's price). Ships switched off.

## Context

Veyrnox sold Qwen3 speech with ready-made and described voices, but nothing that reads new text in the customer's own
voice. The Acceptable Use Policy said we offer no voice-cloning tool. Crun sells `qwen3-tts/voice-cloning`, which takes
up to 600 characters and one reference recording of up to 60 seconds with every request.

## Decision

- **Own voice only.** The policy now allows a voice-cloning tool for the customer's own voice and no one else's, even
  with permission. Face swap stays refused. Saving a voice needs a separate tick, stored with its version and time.
- **Price.** Crun lists 6 credits a request, read 2026-12-23. 6 x 1.5 = 9 Credits.
- **Storage.** `own_voices` keeps up to 3 recordings of 3 to 60 seconds per account, MP3 or WAV up to 15 MB, in R2
  under a random key. Browsers have no grant on the table; the Worker reaches it through `own_voice_*` functions.
- **Sending.** Crun does not hold a named voice for us. Each generation sends a short-lived link to the recording.
- **The slot.** This model accepts only a saved voice, so nobody can pass an unconfirmed upload or a generated clip, and
  a saved voice cannot be sent to any other model.
- **Deletion.** Deleting a voice or the account clears its name and queues the file for deletion. The row stays, as the
  record of consent. Deleting works with the switch off. An unfinished upload is deleted by the same queue.

## Switches

Two gate a sale: `"ownVoice": true` in `APP_RUNTIME_FLAGS`, and the `qwen3-own-voice` catalog row active. Both ship off.
The standby Crun route is there so the sweep finds these jobs; it is not a safety stop.

## Limits

The tick is the customer's word. Nothing here checks that the recording is the customer's voice. The owner should decide
whether that is enough before launch; the Music voice flow's spoken-phrase check (0624) is the existing alternative.
Crun may keep its own copy of a recording for its retention period; deleting here does not delete it there.

## Before launch

1. Apply 0732 and 0733, then turn the switch on in staging only.
2. One paid staging run: check the sound, and that Crun billed 6 credits.
3. A forward migration activates the row.
4. Publish the policy change before the switch is turned on in production.

## Rollback

Turn `ownVoice` off. Saving and creating close at once. The page stays, only to list and delete saved voices.
