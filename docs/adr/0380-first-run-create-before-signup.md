# ADR-0380 — First run: see Create and the price before signing up

**Status:** Accepted 2026-11-29 (owner): the four product decisions and the draft handover design.
No code change yet. Amends ADR-0179, ADR-0192, ADR-0336 and ADR-0339.

## Context

A new person answers questions at different moments and in a different order on web and mobile, and meets several
screens before a first result. Read from code at `c7ee9c76e` (`docs/design/current-flows.mmd`):

- The web asks goal, destination, role over Explore after sign-up.
- Mobile asks role, goal, destination before sign-in, and has a second set of screens after it.
- Mobile cannot reach Create signed out. ADR-0192 allows a preview that creates nothing.
- A web draft does not survive sign-up. `useCreateDraftRecovery` keys it to the account, resets when the account
  changes and keeps it in `sessionStorage`, which a confirmation link opened in a new tab does not share.

## Decision

1. **One question.** "What do you want to make?" (image, video, audio, or skip), same words and order on both.
   Image and video open Create; audio opens Music at Song, which stays separate from Create. Skip opens Home.
2. **Create before sign-up.** A signed-out person sees a filled-in example and the price, and can edit the text.
3. **Sign-up at Generate.** The text is kept, the person signs up and returns to it, and presses Generate again.
   Nothing is submitted or charged without that second press.
4. **Layout.** Artwork for the chosen kind, the prompt, then a receipt-style price block with the refund promise,
   then Generate. The website stays dark by default and the mobile app light (ADR-0264 amendment 4).
5. **Optional prompts wait.** Notifications, the daily check-in and the pack prompt do not appear before the first
   result. The second factor, age confirmation and consent screens keep their places.
6. **Shared navigation**, shipped last and on its own: Home, Create, Music, Editor, Library, with Publish and
   everything else in a secondary menu. Nothing reachable today becomes unreachable. (Owner changed this from
   "…Editor, Library, Publish" the same day, to give Music a main place: `docs/design/video-music-plan.md`.)

### What stops being asked

`role` and `destination` (ADR-0339) are not asked at first run. New accounts get the default order of start options,
the everyday examples and the default aspect ratio. Stored answers stay and keep their current effect. The columns,
the RPCs, the privacy export and deletion coverage are unchanged: no migration. `edit` and `publish` remain valid
stored goals but are no longer first-run choices.

### While signed out

- No `/api/v1/*` call. Prices come from the existing anonymous catalog; the app computes none.
- No file upload, no generation, no credits, no account or device identifier created for the draft.
- No new route outside `/api/v1`.
- Mobile gets a route outside the signed-in area. This changes ADR-0192's "creates nothing" to: a signed-out person
  may write a prompt and see a price, but nothing is sent or generated.

### Draft handover

- Written only when a signed-out person presses Generate: kind, model id and prompt. No files, source keys or seed.
- Stored on the device (`localStorage` on web, app storage on mobile) so a new tab or a cold start can read it.
  Never in a URL, a log or an analytics event.
- Expires after 24 hours. Read once by the first account that signs in, then deleted. Deleted on sign-out.
- If neither this tab nor the account has a meaningful draft, apply the handover. Otherwise ask which to keep before writing anything; closing the choice keeps the saved draft (tab first). Matching words and model in every existing copy restore the existing draft without asking.
- An unread account draft is never overwritten: keep the handover waiting and offer a reload. Only the route's 404 `not_found` means sync is switched off.
- The return path goes through `safeAuthReturnPath`. The prompt is checked against the existing length limit on read.

A person using the same browser before the handover is read could receive the text. This is accepted for a prompt
with no files, limited by the expiry.

## Switches and money

- Each platform has its own switch, off by default. Web: a key in an existing runtime-flags var, because production
  is at the Worker binding cap. Mobile: an `EXPO_PUBLIC_*` flag. Off means today's behaviour.
- The ledger, jobs, pricing and webhooks do not change.
- If a plan is required (ADR-0314, ADR-0316), the paywall appears after sign-up, when the person presses Generate.
- If starter credits follow the first subscription (ADR-0313), a new account has no credits at that press. The
  screen must say what is needed rather than fail.
- The web hard paywall is absent from production `vars`, so off by configuration. The live Worker, the shipped mobile
  build and the starter-credit database switch were not checked. Check all three before turning either switch on.

## Measure

Share of new accounts with a first successful generation within 24 hours of sign-up. Record it before the switch is
turned on and compare after. Reading production for it needs the owner's word.

## Consequences

- A person sees what a generation costs before giving an email address.
- First-run personalisation gets weaker for new accounts.
- Guest browsing adds anonymous page traffic; it adds no provider spend.
- Tests that pin today's first run and navigation change with each phase (`docs/design/first-run-plan.md`).

## Amendment — 2026-11-29: protect drafts (owner's decision)

The owner chose “Protect drafts”. A signed-out prompt never replaces an existing draft without asking, on web and
mobile. This supersedes the rule that the handover replaces the account's saved draft because Generate is newer.
The 24-hour expiry and the one-account and sign-out rules are unchanged. The web behaviour is built in the phase 2
change (pull request 2783), not in the handover change alone, which writes no handover.
Until the dialog ships, the handover is applied only when there is no tab or account draft and the account read succeeded; otherwise it waits.

## Not decided here

- Which artwork and example prompt each kind uses.
- Whether the signed-in Home page changes.
- Android behaviour has not been looked at.
