# ADR-0110 — Mobile: Account screen, reporting and the age gate

**Status:** Proposed 2026-10-17
**Related:** [ADR-0106](0106-mobile-app.md) (the app), [ADR-0083](0083-admin-operations-surface.md) (reports, admin review), [ADR-0108](0108-mobile-store-billing.md) (restore purchases), roadmap slice M5

## Context

Both stores review an app that lets people make and share AI content for a visible way to report it, a contact route, and an account-deletion path inside the app. Apple also asks for a way to block abusive users where other people's content appears. The app so far only shows a person's own creations, chats and balance.

## Decisions

1. **Account screen** (`/account`, reached from Home). Sections: Purchases (Restore purchases, shown only when store billing is on, enabled once the account is bound), Safety (report), About and contact (terms, privacy, acceptable use, refunds, support email), Your data (delete account) and Sign out.
2. **Reporting** uses the existing `POST /api/v1/reports` unchanged. The app sends `subject_kind` `job` with the creation's id from the creation screen, or `other` with at least ten characters of detail from Account. The categories and limits mirror the route's, and the app checks them first. A repeat report answers with the first. The reporter is told nothing about the outcome, as the route's procedure says.
3. **Block is not built.** There is no block route, and nothing in the app shows another person's content yet, so a block control would have nothing to act on. It is owed with the first slice that does (Cinema, M9), with its own server route. This ADR does not claim Apple 1.2 block coverage before then.
4. **Account deletion** goes through the server routes of ADR-0111: `POST /api/v1/account/deletion` says what is forfeited and what blocks, and returns a single-use token; `DELETE /api/v1/account` with it erases. The app shows the credits lost (not refunded), copy for each blocker code, a note to cancel store subscriptions in the store first, and asks the person to type DELETE before the second call. On success it signs out. A 404 from the first call means the server flag is off and the screen says it is not available yet and names the privacy email. The app side is a build-time switch, `EXPO_PUBLIC_ACCOUNT_DELETION_ENABLED` (off unless `true`), so a store build ships it only once the server flag is on in that environment. Shipping to the stores waits on both being on.
5. **Age gate.** The privacy policy says the service is not for anyone under 18, so the sign-in screen asks for a tick on "I am 18 or older and agree to the Terms and Privacy Policy" before any sign-in button works. It is held in memory only and asked again each sign-in; the server stores nothing about it. The store age rating must match 18+.
6. **Restore purchases** restores store subscriptions (the Publish Plan). Credit packs are consumables and are never restored; their credits arrive through the server on purchase (ADR-0108). The screen says so.

7. **Push notifications** (server ADR-0113) tell a person when a creation finishes or fails. The app never asks for the OS permission on launch: Account has a switch, "Tell me when a creation is ready", and the permission is requested only when the person turns it on. The choice is kept on the device; when it is on, the app registers its Expo push token on every launch and sign-in, and removes it before sign-out revokes the session (`DELETE /api/v1/devices`). The server erases tokens on account deletion. A 404 from `POST /api/v1/devices` means the server flag is off and is skipped silently. The app side is a build-time switch, `EXPO_PUBLIC_PUSH_ENABLED` (off unless `true`); when it is off the native notification modules are not loaded at all. A push carries no prompt text, and tapping it opens that creation.

## Amendment (2026-12-24): the sign-in tick no longer states an age

At the owner's request the sign-in sentence is now "I agree to the Terms and Privacy Policy." in every language. The tick is still required before any sign-in button works. This replaces the wording in decision 5 only. The minimum age itself is unchanged: the Terms and the Privacy Policy still say 18, or the age of majority where the person lives, `MIN_AGE` stays 18, and the recorded confirmation of ADR-0317 stays behind `AGE_CONFIRMATION_ENABLED` (off in production). Lowering the age needs an owner decision and the coordinated changes ADR-0317 lists.

## Not decided here

- Block and mute (with Cinema).

## Consequences

- No server change in this slice.
- A reviewer can find report, contact, restore and deletion in one screen. Deletion and block are visibly incomplete until their server routes exist, which is the honest state.
