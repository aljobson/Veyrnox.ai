# ADR-0406: One Create box

Status: Accepted 2026-12-25 (owner asked for it in chat after a mock-up). Ships switched off.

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

## Later

Song and AI Music Video inside the box, then skills. Their own screens stay until every control passes its tests on both.
