# ADR-0406: One Create box

Status: Accepted 2026-12-25 (owner asked for it in chat after a mock-up). Shipped switched off; on in production since Amendment 2.

## Context

Home opens on one prompt box with four choices: Image, Video, AI Music Video and Song. Create then shows the same work in a
different layout. The owner wants the one box kept for every choice, on the web and in the app, with no capability lost.

## Decision

1. **One box.** With the switch on, Create draws the prompt, the files, the four choices and the settings inside the ringed
   box Home uses. On the web the price button is inside it too; in the app it stays pinned at the bottom of the screen.
2. **Same parts.** Both layouts are built from the same components, so a control cannot be in one and missing from the other.
   Prices, debits, refunds and what is sent to the server do not change.
3. **Image and Video first.** They change the box in place. Song and AI Music Video still open their own screens, now with the
   words already written.
4. **Nothing is cut silently.** Words too long for the next screen stay where they are. The person sees by how much, and can
   still go there without them.
5. **A template's private prompt is never handed on.**
6. **No step strip.** The seven-step strip above the form is not drawn with the box on. What is still missing is listed under
   the box, and the price button says when it can be pressed.
7. **Switches.** Web: the `oneCreateBox` key in `APP_RUNTIME_FLAGS`. App: `EXPO_PUBLIC_ONE_CREATE_BOX=true` at build time.
   Absent means off, which is the earlier screen.

## Amendment 1 (2026-12-25): Song and AI Music Video inside the box

The owner asked for this in chat. The same switches turn it on.

1. **The same box on their own pages.** Song and AI Music Video keep their pages, forms, drafts, prices and orders. The prompt or
   the lyrics, the four choices, the settings and the files are now inside the ringed box. Nothing sent to the server changes.
2. **Words go along both ways.** Every choice takes the words with it, also from Song and AI Music Video back to Image and Video.
   Lyrics are not a description, so they stay on the Song page.
3. **Kept song words are not replaced without asking.** If the app's Song form already has other words, it asks first.
4. **A named start keeps its page.** In the app a song started from a sample, a challenge or a titled template, and a video
   opened for one song, show no choices, because another choice would throw that start away.
5. **Files in the app are behind one chip.** Own audio, the picture and reference links open inside the box. Closing them does not
   stop an upload.
6. **Nothing typed is lost on the way.** On the web, lyrics hold the page until they are saved, and the description and title
   wait in the tab for the way back. In the app, words the person turned down on the Song page are what the next choice gets.
   Words sent to a Create form that is uploading or sending wait until that is done; anything typed there in the meantime wins.
   On the web, a type with nothing on sale opens the model Create falls back to, with the words.
7. **Also fixed with the switch off:** in the app, choosing Image or Video on the Song page could leave Create on the type it had.
   On the web, Home and the box refused more than 280 characters for an AI Music Video, which was the app's limit; they now use
   the limit of the page itself (3,500). The app followed on 2026-12-25 (ADR-0381, last amendment).

## Amendment 2 (2026-12-25): switched on

The owner asked for it in chat. `oneCreateBox` is true in production's `APP_RUNTIME_FLAGS`, and the app is built with
`EXPO_PUBLIC_ONE_CREATE_BOX=true` from build 104. Prices, orders and what is sent to the server stay as they were. To go back on the
web, remove the key and deploy. A built app keeps the value it was built with.

## Later

Skills inside the box. The earlier layouts stay until the box has been on without a loss.
