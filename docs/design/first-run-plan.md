# First-run redesign: build plan

Status: draft for owner review. Nothing is built. Checked against `main` at `c7ee9c76e`.

Design: [canvas](https://claude.ai/artifact/FbWtWe61Z992NwQMWNAZpA) (B + C), `current-flows.mmd`, `proposed-flows.mmd`.

## Goal

A new person picks what to make, sees a filled-in Create screen with the price, and signs up only at Generate.
Measure before and after: share of new accounts with a first successful generation within 24 hours.

## Owner decisions (all four recommendations accepted, 2026-11-29)

| # | Decision | Accepted |
|---|---|---|
| 1 | Theme. Dark is the web brand default (`app/layout.js`); the mockup is light. | Keep dark default. Use the B + C layout in both themes. |
| 2 | Drop the "role" and "destination" questions (ADR-0339). They order the start options and set the default aspect ratio. | Drop at first run. Use default ordering and aspect. |
| 3 | Hard paywall (ADR-0314, ADR-0316) and starter credits on first subscription (ADR-0313). Either can stop the first Generate. | Confirm live values first. If a plan is required, show it at Generate, after sign-up. |
| 4 | Navigation change for every existing user. | Ship last, separately. |

## Decision 3: what was checked (repo only, 2026-11-29)

- Web hard paywall: omitted from production `vars` in `wrangler.jsonc`, which means off. Staging is `"false"`.
  The live Worker was not read.
- Mobile hard paywall: `EXPO_PUBLIC_HARD_PAYWALL_ENABLED` is not set in `eas.json` or `app.config.js`.
  A local build environment could still set it; the shipped build was not checked.
- Starter credits on first subscription: a database switch. Not checked.

## What the code says today

- **Web draft is lost at sign-up.** `useCreateDraftRecovery.js` keys drafts to the user and resets when the user changes,
  so a signed-out draft does not carry into the new account. It also uses `sessionStorage`, which a confirmation email
  opened in a new tab does not share.
- **Mobile cannot create signed out.** `(app)/_layout.tsx` redirects to sign-in. ADR-0192 says the signed-out preview
  creates nothing.
- **A return-path helper exists** (`safeAuthReturnPath`, `app/lib/authReturn.js`).
- Not checked: whether web `/app/create` renders fully when signed out.

## Phases (one pull request each)

All behind one switch per platform, off by default. Web: a key inside an existing runtime-flags var, because production
is at the Worker binding cap. Mobile: an `EXPO_PUBLIC_*` flag.

| # | Work | Done when |
|---|---|---|
| 0 | ADR: new first run. Amends ADR-0179, 0192, 0336, 0339. Add the two switches and baseline measurement. | Owner accepts the ADR. Baseline number recorded. |
| 1 | **Keep the draft through sign-up.** One-time handover from signed-out to the account that signs in: prompt, kind and model only, no files, short expiry, cleared after use and on sign-out. | Email, Google and Apple sign-up all return to the same prompt. A second account on the same browser never sees it. |
| 2 | **Web signed-out Create** with price from the public catalog; Generate opens sign-up with a return path. | No `/api/v1` call is made while signed out. Nothing is generated or charged without a press after sign-in. |
| 3 | **Mobile signed-out Create**, outside the signed-in area, same handover. | Same checks on iOS. The 18+ and AI consent steps still happen before any send. |
| 4 | **One question** (goal) on both, replacing the current question screens. | Same question, order and wording on web and mobile. Existing accounts are not asked again. |
| 5 | **B + C Create layout**: artwork, price receipt, refund line. Artwork for image and video; audio opens Music at Song, so its artwork belongs to that later screen. | Price equals the catalog. Artwork matches the chosen kind. Both themes. |
| 6 | **Move optional prompts** (notifications, check-in, pack prompt) to after the first result. Security, age and consent stay where they are. | A new account reaches its first result with no optional pop-up. |
| 7 | **Shared navigation**: Home, Create, Music, Editor, Library; Publish and the rest in a secondary menu. | Every destination reachable today is still reachable. |

Order: 0 → 1 → 2 → 4 → 5 on web, then 3 → 4 → 5 on mobile, then 6 and 7.

## Rules each phase keeps

- The price shown comes from the catalog; the app never computes it.
- The user presses Generate again after sign-up. Nothing auto-submits a paid job.
- One Generate press sends one idempotency key.
- New strings go into all locales.
- Update the tests that pin today's behaviour, including `firstRunFlowWiring`, `firstProfile`, `exploreLaunchpad`,
  `appNavAccount`, `twoEditorsNav`, and mobile `preAuthOnboarding`, `firstRunScreen`, `menu`.
- Check `e2e/` for changed wording.

## The goal is met when

From `docs/design-goal-criteria.md`, per screen:

- One primary action; no price or balance shown twice.
- Every control is at least 44 px or pt, has an accessible name and a visible focus state.
- Holds at 375 px and 1280 px; mobile holds at the largest text size.
- Contrast is at least 4.5:1 in light, dark and OLED.
- Loading, error, offline, session-expired and success states are handled.
- Amber is used only for money and credits.
