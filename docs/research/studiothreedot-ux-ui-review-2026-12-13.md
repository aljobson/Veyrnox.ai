# Three Dot Studio UX/UI review

Source: [@studiothreedot on Instagram](https://www.instagram.com/studiothreedot/)

Reviewed: 2026-12-13

## Scope

This review covers the 12 public reels exposed on the profile, published from 21 November to 11 December 2026. Captions were recorded for all 12. Playback was sampled across the restaurant-menu, empty-state and uploader reels to confirm the visual system, pacing and state demonstrations.

This is a pattern reference, not a request to copy Three Dot Studio's identity. Veyrnox should keep its own type, colour and voice while borrowing the clarity of the interaction models and the presentation structure.

## Executive findings

1. **The account is a compact UX pattern library.** Each reel takes one interaction family, names the variants, shows a concrete interface and explains when each variant is appropriate.
2. **The strongest product lesson is state specificity.** Empty, loading, offline, error, filtered, completed and first-use states are treated as different user situations rather than one generic blank screen.
3. **Uploads are framed as a trust moment.** Progress, previews, queues and recovery are part of the uploader itself, not secondary notifications.
4. **The strongest presentation lesson is a seven-card narrative.** A hook or problem is followed by numbered fixes and a before/after payoff. The structure makes a dense topic feel simple without oversimplifying it.
5. **The visual system is restrained.** One dark or light canvas, a faint grid, one accent colour, a single centred UI specimen and a serif italic phrase for emphasis. The accent is used for classification and action, not decoration everywhere.
6. **The reels teach through proof.** They show the control in context instead of relying on abstract advice. Small labels identify the pattern and the footer progress line makes the sequence legible.
7. **The account's most useful ideas for Veyrnox are uploads, empty states, search recovery, alert hierarchy and outcome-led labels.** Pop-up mechanics themselves are already being handled in the separate Instagram pop-up patterns session.

## Applied in this branch

- Create now exposes a seven-stage progress rail, searchable model choices, an explicit All price tier, outcome-led creation labels and an inline readiness checklist.
- Create and prompt references keep a persistent local-state ledger instead of implying that selection equals upload.
- Music source transfer shows reserve, upload and verification phases with cancellation, retry and focus recovery.
- Publish separates device selection from private transfer, shows measured progress and checking, and states that a ready upload has not been posted or scheduled.
- Global search has useful starting destinations and a recoverable no-results state.
- Retry and reset labels name the operation they affect.
- Pop-up mechanics were deliberately left to the existing Instagram pop-up patterns work; this branch only assigns feedback to the correct inline, banner or blocking severity.

## The reusable presentation system

The sampled reels use the same composition with light and dark variants:

- a faint editorial grid;
- a small monospace taxonomy at top left, such as `DESIGN NOTES · UX BREAKDOWN`;
- a `01 / 07`-style counter at top right;
- a short headline with one serif italic phrase in the accent colour;
- one centred phone or component specimen;
- a small annotation tag pointing to the exact control;
- a one-sentence explanation below the specimen;
- a segmented progress rule and section name in the footer;
- a final before/after or outcome card.

The pacing is roughly one idea every four to five seconds. Scene changes are restrained: the hierarchy comes from content replacement, progressive labels and small UI-state changes rather than continuous decorative motion.

### A Veyrnox social/tutorial template

Use this structure for product education, launch posts and short onboarding walkthroughs:

1. **Hook:** name a costly user problem in one sentence.
2. **Bad state:** show the current failure or common mistake.
3. **Fix one:** the first high-value change.
4. **Fix two:** remove friction or visual noise.
5. **Fix three:** shorten the path to the outcome.
6. **Before/after:** compare the complete flow side by side.
7. **Outcome:** state the user benefit and one next action.

Good Veyrnox topics for this format include:

- “How to upload a video without wondering if it worked”;
- “Three ways Veyrnox protects a prompt when a generation fails”;
- “Six states every AI creation queue needs”;
- “How to find the right model without browsing a wall of names”;
- “From source file to finished clip in one visible flow.”

## Product patterns and Veyrnox use

### 1. Upload trust — highest priority

Three Dot Studio demonstrates six uploader modes: drag and drop, percentage progress, image preview, multi-file queue, retry/resume and camera scan. The valuable principle is not to put all six in every uploader; it is to match the feedback to file size, count and source.

Veyrnox should apply this to `SourcePickers`, `PromptAssetPicker`, Music source uploads, Publish device uploads and any batch-media workflow:

- validate size, type, duration and dimensions before transfer;
- show a thumbnail or media identity immediately after selection;
- show real bytes, percentage and time/speed only when the transport can report them honestly;
- keep a persistent row for each file with its own state;
- retry or resume only the failed file rather than restarting the batch;
- preserve the chosen file and form state through an upload failure;
- use a queue only where multi-file input is genuinely supported;
- allow camera/document capture only in flows that actually benefit from it.

Current fit: [`SourcePickers.js`](../../app/veyrnox/_components/SourcePickers.js) already shows type limits, a selected filename and an image preview, but the upload itself has no visible percentage, speed, resume state or per-file recovery. [`JobStatusTray.js`](../../app/veyrnox/_components/JobStatusTray.js) correctly treats longer generation work as background activity; the uploader should give equally explicit feedback before the generation begins.

### 2. Empty states — highest priority

The six demonstrated states are first use, empty cart, all caught up, offline, error and filtered out. Their common rule is: explain why the area is empty and offer the next useful action.

Use distinct Veyrnox states instead of a generic “nothing here” message:

- **First use:** explain what the workspace will contain and give one primary start action.
- **No finished assets:** offer `Create a result` and, where relevant, `Upload a file`.
- **All caught up:** mark completion as a small win instead of leaving a blank list.
- **Offline:** say what remains available, preserve the draft and offer retry when connectivity returns.
- **Error:** plain-language cause, preserved work and a scoped retry.
- **Filtered out:** show the active filters and a one-tap `Clear filters` action.

Current fit: [`LibraryPicker.js`](../../app/veyrnox/_components/LibraryPicker.js) currently uses a plain sentence when no media exists; it should present the two relevant exits as actions. [`SiteSearch.js`](../../app/veyrnox/_components/SiteSearch.js) currently says `Nothing matches`; it should offer a clear-query action and close alternatives rather than ending the journey. [`StudioJobGrid.js`](../../app/veyrnox/_components/StudioJobGrid.js) already distinguishes pending and failed jobs and is a good place for per-tile retry without blanking successful siblings.

### 3. Search recovery — high priority

The search reel distinguishes autocomplete, recent searches, filter chips, map search, voice search and no-results recovery. For Veyrnox, the useful subset is autocomplete, recent searches, visible filter chips and no-results recovery.

Apply it to global search, model discovery, templates, Library, Projects and Music:

- show recent or suggested destinations before a query;
- highlight why a result matched;
- tolerate small spelling mistakes and common model aliases;
- make active filters visible as removable chips;
- keep the previous result set visible while a new filter resolves;
- on zero results, suggest nearby matches and offer `Clear filters`;
- keep keyboard navigation and screen-reader ownership already present in the global search.

Current fit: [`SiteSearch.js`](../../app/veyrnox/_components/SiteSearch.js) already has focus management, keyboard navigation, grouping and immediate local filtering. The next gain is better pre-query and zero-result content, not a new search overlay.

### 4. Alert hierarchy — high priority, coordinate with the pop-up session

The alert reel maps feedback loudness to consequence:

- toast for quick confirmation;
- snackbar plus undo for reversible removal or archive;
- inline error for a form or one failed field;
- banner for offline, outage or account-wide trouble;
- modal for payment, logout or irreversible deletion;
- badge for passive counts and unseen updates.

Veyrnox should treat generation, upload and publish failures as scoped status whenever possible. A failed file belongs on its upload row; a failed generation belongs on its job tile; a platform outage belongs in a banner. Modal escalation is for decisions that need the user's full attention.

The separate **Instagram pop-up patterns** session already owns the shared press motion, haptics, status notices and modal/sheet/toast foundation. This review should guide placement and severity; it should not create a second component system.

### 5. Navigation — retain the current mobile model

The navigation reel recommends a tab bar for three to five main app destinations and a hamburger for secondary links. Veyrnox already follows this split:

- [`MobileAppTabs.js`](../../app/veyrnox/_components/MobileAppTabs.js) exposes five studio destinations and keeps Create visually primary;
- [`MobileMenu.js`](../../app/veyrnox/_components/MobileMenu.js) carries secondary marketing navigation.

Keep this architecture. Use top tabs or segmented controls only to switch views inside one workspace. Do not move primary app destinations into the hamburger menu, and do not add a mega menu unless the information architecture genuinely reaches that scale.

### 6. Outcome-led button labels — continue and audit

Three Dot Studio's rule is “say what they get, not what they do.” Veyrnox already has strong examples such as `Open result`, `Create video dialogue`, `Post finished video`, `Clear filters` and `Apply to become a creator`.

Continue auditing for generic labels such as `Learn more`, `Submit`, `Continue` or `Done` when the outcome can be named. Prefer:

- `Generate 4 auditions` over `Submit`;
- `Post now` over `Continue`;
- `Retry this upload` over `Try again` when several operations are visible;
- `Clear 3 filters` over `Reset`;
- `Create my first project` over `Get started`.

The shared [`Button.js`](../../app/veyrnox/_components/Button.js) already supports clear labels, icons and visible Credit cost. The work is mostly copy review at call sites.

### 7. Colour hierarchy — use accent as a decision signal

The 60/30/10 reel is useful as a hierarchy rule, not a literal percentage audit. Veyrnox should reserve its accent for the current action, selected state and meaningful status. Panels, cards and secondary navigation should stay quieter.

The Three Dot reels often use neon lime or coral only for one italic phrase, one annotation label and one progress marker. That restraint is why the accent feels strong. Veyrnox should not copy the palette or serif treatment wholesale, but it can apply the same scarcity.

### 8. Forms and sign-up — keep the first commitment small

The sign-up reel recommends one goal, minimal fields, one-tap identity options, persistent labels, inline validation and a button that states the benefit.

For Veyrnox:

- request only the identity information required to create the account;
- collect profile, publishing and collaboration details later, in context;
- keep labels visible when fields contain values;
- validate locally without clearing entered data;
- name the result of the action, for example `Create my Veyrnox account` where that wording fits the surface.

## Reel index

1. [Restaurant menu: sticky categories, selective photos and quick add](https://www.instagram.com/studiothreedot/reel/Dgzk89txg5s/)
2. [Small-format logo system](https://www.instagram.com/studiothreedot/reel/DgsWbCMOZJ-/)
3. [Six empty states](https://www.instagram.com/studiothreedot/reel/DgkokoOOlNi/)
4. [Six search patterns](https://www.instagram.com/studiothreedot/reel/DgcyrTKoJ0f/)
5. [Six pop-up patterns](https://www.instagram.com/studiothreedot/reel/DgZyHNIxHI8/)
6. [Six navigation patterns](https://www.instagram.com/studiothreedot/reel/DgO8KRaROCI/)
7. [The 60/30/10 colour rule](https://www.instagram.com/studiothreedot/reel/DgMVQbmxbyO/)
8. [Sign-up flow](https://www.instagram.com/studiothreedot/reel/DgJ07UORYGx/)
9. [Outcome-led CTA copy](https://www.instagram.com/studiothreedot/reel/DgHTy9dxGg_/)
10. [Six input patterns](https://www.instagram.com/studiothreedot/reel/DgEnReZRkiX/)
11. [Six alert patterns](https://www.instagram.com/studiothreedot/reel/DgCIyIiMJAu/)
12. [Six uploader patterns](https://www.instagram.com/studiothreedot/reel/Df_9g4cRDrL/)

## Recommended order

1. Upgrade upload feedback and recovery on the highest-volume source-media paths.
2. Replace generic first-use, filtered and error blanks with state-specific empty states.
3. Improve global and Library search recovery without replacing the existing accessible overlay.
4. Finish the shared alert and overlay system in the pop-up patterns branch, then adopt it by severity rather than by visual preference.
5. Turn the seven-card narrative into a Veyrnox product-education and social-content template.
6. Run a copy audit for generic action labels and a colour audit for overused accent.

## Verification note

The public profile and all 12 exposed reel links were inspected in a read-only browser session. No likes, follows, comments or account settings were changed. Temporary frame captures were used for analysis and are not part of the repository.
