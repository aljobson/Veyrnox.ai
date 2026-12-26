# ADR-0380 — First run: see Create and the price before signing up

**Status:** Accepted 2026-11-29 (owner): the four product decisions and the draft handover design.
Web phases 1, 2, 4, 5 and 6 are built behind the `firstRun` key in `APP_RUNTIME_FLAGS` (off). Mobile phases 3, 4, 5 and 6 are built behind `EXPO_PUBLIC_FIRST_RUN_ENABLED` (on in the `preview` and `production` phone builds since 2026-12-06, owner; see the last amendment). Web phase 7 is built behind the `sharedNav` key and mobile phase 7 behind `EXPO_PUBLIC_SHARED_NAV_ENABLED` (both off). Amends ADR-0179, ADR-0192, ADR-0336 and ADR-0339.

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

## As built (web, phases 1 and 2)

- With `firstRun` on, a replaced same-account marker newer than the saved tab draft blocks account writes until the prompt changes only when it names that exact tab-draft revision; recovery prefers a readable account draft when no `?model` is named, keeping the tab draft as fallback.
- A failed signed-out handover write shows the existing storage notice first; another Generate press with unchanged words and model opens sign-up, while a successful write opens it immediately.
- #2790 (ADR-0340 amendment) added the server revision precondition: saves and deletes stating a stale revision receive 409 `draft_conflict`. Handover reads now record the revision of the copy shown in the choice (or the empty copy before plain apply). A conflict retains that revision, so later autosaves and deletes in this tab remain refused until another account draft read. Unread handover responses grant no write authority; a successful recovery is required.
- The handover is claimed by the first account that signs in, in any tab, and is applied when that account opens Create.
  A session that expires keeps it; sign-out deletes it.
- The signed-out screen opens only for a link carrying nothing but `model`, `duration`, `auth`, `ref` or `utm_*`.
  Templates, swaps and other handoffs, and a `model` that needs files or is audio or closed, keep the earlier studio.
- A `duration` other than `5s` keeps the earlier studio and leaves the landing draft for it; absent or `5s` keeps the signed-out screen.
  It shows the model's default clip length; the handover still carries no length.
- Email confirmation sign-up now returns to the page that asked for it, as OAuth and email links already did.
- A hidden tab waits until visible. Only a same-account replacement marker newer than its wait (account, time and an opaque revision for the tab draft the winning window actually reviewed; cleared on sign-out)
  proves supersession; otherwise the losing tab keeps its private draft and holds account writes until its prompt changes. With matching evidence, this tab
  drops its own older draft and blocks account writes while its prompt matches recovery, including through settings changes.
  Editing that prompt releases only that account's block, including for a later clear. A visible window checks for a
  same-account resolution marker newer than its recovery after its last await, in the same synchronous run as applying
  and marking the handover. If superseded, it drops its tab draft, reads the account draft afresh (without applying it
  when the link names a model), and blocks account writes until the prompt changes. localStorage is not a lock;
  a near-simultaneous apply in the same instant is not covered.
- A page where an account has expired or signed out keeps the earlier studio until it is reloaded.
- With the hard paywall on (ADR-0314) a new account meets it before Create renders, so before the restored text is
  shown. The handover waits. Decide whether that is acceptable before turning either switch on.

## Amendment — 2026-11-29: protect drafts (owner's decision)

The owner chose “Protect drafts”: a signed-out prompt never replaces an existing draft without asking, on web and
mobile. This supersedes unconditional handover replacement. A meaningful draft has
shared words/settings or attached sources, including sources needing reattachment. Conflict checks use both raw
copies before a model-link filter or stale-tab fallback; an already superseded tab follows its existing recovery path.

The choice shows the new words, the saved tab draft, and any account draft with different words or model. “Use my
new words” replaces; “Keep my saved draft”, Escape and backdrop restore the tab draft first, otherwise the account
copy, with its settings and sources even if the link names another model. Nothing is written while choosing.
Account change, sign-out and unmount abandon the choice. Either answer consumes the handover; unread account
responses leave it waiting and prohibit account writes until a later successful recovery.
Keep (including Escape, backdrop and the matching shortcut) also holds account PUT/DELETE until this tab's prompt changes
when an account draft exists unless both drafts have a shared form (`toSharedDraft`) equal field by field, including all settings and ignoring key order; the same per-account sessionStorage hold persists across reload, account changes and sign-out.
With `firstRun` on, a stored account hold and its surviving non-stale tab draft bypass the `?model` filter on every recovery (reload, retry, remount and account switch back), until a prompt edit releases the hold; replacement of that exact revision takes precedence over the hold.

Resolution markers distinguish `kept` from `replaced`; replacement makes only the exact tab-draft revision reviewed by the winning window stale. The marker contains no draft words or settings. Immediately
before resolving or applying, a window checks whether another window resolved during its recovery. If that window
kept, or replaced a different tab revision, this window restores normally and holds account writes until its prompt changes. The hold persists in
sessionStorage per account, across reload, account changes and sign-out. It is removed when that account's prompt
changes here, or its tab draft no longer exists or expires. Failed sources and uploads needing reattachment remain
in the kept tab draft across reload. A pre-existing revisionless draft cannot be attributed safely to one tab, so it also fails safe to preservation; `firstRun` has never been enabled in production. The 24-hour handover expiry and one-account/sign-out rules are unchanged.

Accepted edge: switching sync off and back on within the account draft's 24 hours can let a draft saved while sync
was off replace the older account row when no revision is sent. #2790 closes the stale-write race for saves and
deletes that state a revision, including already-restored tabs. Clients sending no `base` retain unconditional
writes for compatibility; the web client omits it when it has no known revision for that account. The server
also accepts identical drafts and writes against an absent or expired draft. localStorage still supplies no atomic
claim for near-simultaneous handover resolutions; revision checks protect the account copy, not that device claim.

- Accepted risk (owner, 2026-11-29): the handover is deleted as soon as the form holds it. If that tab closes before the
  account copy is saved, or library sync is off, the words are gone, as with any other unsent web draft.

## Not decided here

- Whether the signed-in Home page changes.
- Android behaviour has not been looked at.

## As built (phase 4)

With each platform's switch on, first run asks “What do you want to make?” once: image, video, audio, then Skip.
Image and video open Create, audio opens Music at Song, and Skip opens Home. Signed-out mobile opens the existing
try-create screen for image/video, plain sign-in for audio, and preview for Skip. The old journeys remain when off.

Completion uses an owner-stamped version-0 device outbox and the legacy `{goal}` PUT; it never sends role,
destination or a recap. Failed replay stays pending and keeps the same account's existing personalisation. Accounts
with any goal or completed onboarding are not asked. Signed-out draft arrivals take priority; Music arrival waits
for consent and is consumed once. Flag-on mobile Create reads destination from the current account's profile,
including on a fresh install, rather than inheriting another account's unowned device preference.

The example never replaces a saved draft. On web, Create waits for draft recovery (and an open draft choice) before it
fills in the example or the destination's shape, and leaves both alone when a saved copy exists or the account copy
could not be read; this also applies with the switch off. On mobile, an account with one saved draft opens
its form without the example; two drafts that differ, or a copy that could not be read, open Create. An account that cannot be read after one retry is not asked.

No migrations, route/server changes, pricing changes or switch activation are part of this phase.

## As built (phase 5)

With each platform's switch on, Create shows the chosen kind's artwork, the prompt, a receipt with the price and the
refund promise, then Generate; with it off, today's screen. Artwork exists for image and video only: audio opens
Music at Song.

- **Artwork and example (owner, 2026-11-30).** The existing translated example prompts stay. Their pictures are real
  Veyrnox results of those prompts (a still, and one frame of a video), captioned "Made with" the model that made them,
  which can differ from the model on the form. Records: `docs/product/example-media-provenance.md`. Mobile bundles its own copies. Signed in, the
  artwork fills only the empty result stage: never over a job, template, swap, Oddling or (mobile) an attached file.
- **Price.** The receipt is the one place that prints it: the Generate button, the selected model row and the selected
  length or size drop their figure. The figure is the one the press already sends: the web's `cost`, `signedOutQuote`,
  and the phone's quote, which becomes the server's after `price_changed` (#2814). Nothing new computes a price. The
  button keeps the price in its accessible name. A price that is not known is a dash, never zero, and a free run makes
  no refund promise. Web leaves the balance to the navigation bar; the phone form has no other balance, so keeps it.
- **Exception.** After `price_changed`, the separate confirm control still names the new figure, because pressing it
  is agreeing to that figure. Menus that open on demand still list each option's price.
- **Wording.** Copy that places the price on the button has a `.receipt` variant used only while web `firstRun` is on
  (`lib/i18n/serverPriceWording.js`): the Create description, the landing ledger and FAQ (page, structured data and site search)
  and the pricing lead.

No migrations, route, pricing or switch changes are part of this phase.

### Before switch-on (2026-12-01)

- **Studio sample.** With web `firstRun` on, an untouched studio form offers the translated example for the chosen
  kind (the words under that picture) in place of the English street shot. Typed, restored and handed-over words are
  unchanged, a form a template, swap or Oddling decided keeps the earlier sample, and the sample is not saved as a draft.
  It stays after the picture gives way to a result, so the words do not change under the person.
- **Wording.** The footer line, both model-list leads and the Credits price rule gained `.receipt` variants. The FAQ
  answers already had them. The assistant's generated product inventory no longer lists the footer line or the two model-list sentences. The two "priced on the button" feature-card bodies
  in `tokens.js` have no display site. The landing film still shows the price on the button; not re-rendered.

## As built (phase 6)

With each platform's switch on, a new account meets no optional pop-up before its first result. The daily check-in
invitation, the pack prompt, the web page tours and the phone's notification explainer wait. The second factor, age
confirmation, AI consent, analytics consent and the hard paywall do not read the wait and are unchanged.

- **First result.** `GET /api/v1/account` says so: `assets` counts the stored files of the caller's own jobs (image,
  video, song, speech, stems, editor exports). A failed or refunded job stores none; Chat makes none. Film masters count
  where that switch is on. A result held for review counts. A phone-only export or a cancelled draft does not.
- **New account.** Created on or after `firstRunSince` in `APP_RUNTIME_FLAGS` (web) or `EXPO_PUBLIC_FIRST_RUN_SINCE`
  (mobile), a UTC date. **Set it to the day that platform's switch goes on.** Without a usable date nobody waits, and a
  test refuses a repository configuration that turns the switch on without one. Older accounts keep today's prompts.
- **When it is read.** On each page or screen change while waiting, never when a job finishes, so a prompt cannot cover
  the result. One read serves every prompt; a released account is remembered per account on that device and not asked again,
  so deleting the creation does not bring the wait back there. On a new device with no results left, it waits again.
- **Slow or failed reads** show nothing and are retried after 2, 8 and 30 seconds, then on the next page or screen;
  a read that takes over 10 seconds counts as failed. A new account is released only by the first read of the page or
  screen it is on, never by a retry or an earlier page's late answer, which could cover the result shown. An
  account from before the date is therefore delayed on a device until one read succeeds, not denied.
- **Accounts.** An answer for an account that has left is dropped. The notification explainer's pending mark is per
  phone, as before. A result made on a second device releases the first at its next page or screen change.
- **Someone who never generates** gets no pop-up invitation to check in, no pack prompt, no tour and no explainer. They
  can still check in on Credits (and, on the phone, Home), so no credits become unclaimable, but a person who does not look
  there earns none and has no streak. Notifications stay in Account and packs in Credits; nothing offers a tour by hand today.
- **No credits.** A new account at zero before a result gets no depleted prompt; Create says how many more credits it
  needs. Where starter credits follow the first subscription (ADR-0313), weigh this before turning a switch on.
- **`first` pack prompt.** It is for the first seven days, so a first result after that can skip it; `low` and
  `depleted` still apply.

No migration, route, ledger, pricing, string or switch change is part of this phase.

## As built (phase 7)

With each platform's switch on, the menu is Home, Create, Music, Editor, Library, with everything else under More. Off is
the earlier menu, unchanged (`tests/fixtures/studioMenusOff.json` holds it as it was before this phase).

- **Switches (owner, 2026-12-01).** Their own, not the first-run ones, because this changes every existing account's menu:
  `sharedNav` in `APP_RUNTIME_FLAGS` (web) and `EXPO_PUBLIC_SHARED_NAV_ENABLED` (mobile). Either can be on without first
  run. Web: remove the key and deploy. Mobile: unset it and publish an update; a phone changes at its next launch.
- **Same rows.** Both menus regroup the existing table and registry, so a destination cannot be in one and missing from
  the other, and a row added later joins the end of More. The main list has no heading and cannot be collapsed.
- **Music** opens the Audio hub, named Music while on (its song card says Song). First run's audio answer still opens Song. On web, while the Music
  pages are closed, the hub leaves out Song and Sounds; with no card left it says so and offers Create. All Music pages
  light Music, which they did not before. Home's Audio card and the phone's search say Music.
- **Editor** is the timeline. Smart Cut stays under More.
- **Mobile Publish** is one tap further (the drawer). Its screen stays in the tab group with only its button removed.
  `href: null` is not used: expo-router 58 sends a hidden or undeclared tab's screen to Home.
- **New screen file** `(tabs)/music-tab.tsx`, the hub inside the tab bar; `/audio` is unchanged. The tab stays
  mounted, so it reads the catalog on each visit. No web link maps to it, and
  while the switch is off the router sends it to Home.
- The public marketing header and the `/m` prototype do not change. No badge existed on a tab or row, so none moved.

No server route, migration, ledger, billing, permission or switch change is part of this phase.

## Amendment — 2026-12-02: a second tab after sign-up by email

Sign-up by email opens the emailed link in a new tab while the sign-up tab stays open. Whichever tab recovers first
claims the handover, and the other found an empty form and said nothing (switch-on walk, failure 2). A tab that ends
recovery with no draft of its own and no link-named model, and finds a same-account marker from the last 60 seconds that
it did not write itself, now re-reads the account draft up to four times, 1.5 s apart (the time the claiming tab needs to
save it), and shows it through the ordinary recovery. This includes the tab that read the handover first and lost to the
other tab. A first read that is unavailable, or draft sync that is off, is not retried: the tab keeps the notice and the write hold. If nothing arrives the tab
says the words are open in the other tab and holds writes until the account copy arrives, including a superseded tab.
It only fills an empty form: a tab that holds a draft and a link-named model do not wait, no handover is read, nothing is
submitted or charged, and no call is made while signed out. The supersession rules above are unchanged, but a superseded
tab now stays on its restoring screen for up to 6 s longer when the account copy is empty (one existing supersession test
ticks those polls). Browser-checked against a stub (tab opened in front, tab opened behind, switch on and off); a real email is not.
Not covered: an account whose draft sync is off never sees the words in the new tab.

## Amendment — 2026-12-02 (b): two edge cases in the second-tab wait

1. Words typed in a waiting tab are never replaced without asking. When the account copy arrives and this tab holds words
   or sources of its own that differ from it, recovery (reload or retry) shows the Protect drafts choice (this tab's draft
   and the account draft; “Use my account draft” replaces, “Keep my saved draft”, Escape and backdrop keep this tab's
   words and hold account writes until they change). An untouched form still takes the arriving copy without asking.
2. **This changes a written sentence.** The amendment above said editing a waiting tab's prompt does not release the
   wait. It now does, but only when the account copy is still empty at that moment: 0.8 s after the last keystroke the
   tab reads the account draft fresh; empty releases the wait and normal syncing resumes, a read that fails or is
   unreadable keeps it, and a copy that has appeared is never overwritten: recovery runs again and asks (point 1).
   Reason: the wait must never block syncing for good when the other tab's save never lands. Residual race: the other tab's
   save can land between that read and this tab's first write (about 1.5 s). The server refuses the stale write
   (`draft_conflict`, the revision check of ADR-0340), so no write wins. `librarySync.js` tells the page, which puts the
   wait back and runs recovery again: the person is asked which copy to keep, and neither is overwritten. A hold written
   without a recorded `base` is discarded when read (none can exist while the switch is off). The model alone is not an
   edit: the page swaps its default model when its catalog loads, after the wait began, and that must not release the
   wait. A model chosen without words is therefore not protected (a draft needs words). The choice dialog compares the tab
   with the account copy against the form the wait started from, so settings the page filled in itself are not listed as
   things the account copy "cannot hold". Both found in a browser run after PR 2901 and again on main after PR 2903.

## Amendment — 2026-12-06: the phone switch is on

The owner turned the mobile first run on. `apps/mobile/eas.json` sets `EXPO_PUBLIC_FIRST_RUN_ENABLED` to `"true"` and
`EXPO_PUBLIC_FIRST_RUN_SINCE` to `2026-12-06` in the `preview` and `production` profiles; `production-simulator`
inherits them, and the local Release build reads the same profile. The `development` profile stays off. It takes effect
only in a phone build made after this change: builds already installed keep the old onboarding. Accounts created
before 2026-12-06 keep today's optional prompts (phase 6). The web `firstRun` key is unchanged (off).


### 2026-12-07 — One-screen Create price

Image / Video Create now prints its total once, on the primary generation button,
using the existing catalog-backed allocation quote. This applies in both receipt
layout experiment states, including template arrivals; the handoff card carries
no cost setting. The receipt experiment still controls its other behaviour,
including selected-model price hiding. A changed batch price retains its explicit
safety re-confirmation, and no credits move until the person presses an action.

## Amendment — 2026-12-26: headings and icons in the web phone menu while the shared menu is off

Phase 7 said that off is the earlier menu, unchanged. The sidebar still is. The web phone menu keeps its rows and their
order, but now shows them with an icon each, your own pages under Assets and the public site under Browse, as the phone
app's drawer does, and names its first row Home, as the sidebar does. A public page whose name repeats a studio row (Explore, Tools, Publish) is left
out while that row is shown; the page itself, the public menu and the footer still link to it. The switch is still off.
The public site's menu keeps its own rows and headings and shows the same icons.
