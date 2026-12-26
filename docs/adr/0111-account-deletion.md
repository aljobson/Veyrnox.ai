# ADR-0111 — Account deletion

**Status:** Proposed 2026-10-18
**Related:** [ADR-0110](0110-mobile-account-and-safety.md) (the Account screen and its disabled button), [ADR-0013](0013-credit-expiry-policy.md) and [ADR-0064](0064-core-subscriptions.md) (credit buckets), [ADR-0083](0083-admin-operations-surface.md) (reports, holds), CLAUDE.md "Database" (append-only ledger, Frozen accounts), roadmap slice S1 (`docs/mobile/ROADMAP-2026-10-17.md`)

## Context

Apple (5.1.1(v)) and Google Play both require an app that lets people create an account to let them delete it from inside the app. The server has no deletion path: `/api/v1/account` is GET only, and the schema is built so that nothing about money can be removed.

- `public.users` is a shadow row keyed by the Supabase Auth id. Forty tables reference `users(id)` with `ON DELETE RESTRICT`, among them `ledger_entries`, `jobs`, `top_ups`, `account_actions` and the subscription tables. The ledger is append-only by trigger. A row delete is impossible by design, and should stay impossible.
- Refunds, disputes and tax records keep arriving after a person leaves. A Stripe refund for a top-up bought last month must still find its order, its user and its credits.
- A Frozen account (Chargeback) must not be able to leave by deleting itself.

## Decision

### 1. Deletion is a tombstone

`public.users` stays. On erasure its `email` becomes `deleted-<id>@erased.invalid`, its `auth_id` becomes `erased:<id>` (no token can ever match it again), and `deleted_at` is set. Everything that names the person or holds their content is erased; the money records stay on a row that names nobody.

### 2. What happens to each kind of data

| Data | Decision |
|---|---|
| **Ledger, `credit_balances`, `top_ups`, `store_customers`, referral rewards** | Kept, untouched. Legal and accounting need (refunds, disputes, tax). The retention period is the owner's and counsel's call; this ADR sets none and nothing deletes them. |
| **Credits (paid, Free, Subscription)** | **Forfeited, with a warning first.** No ledger row, no write to `credit_balances`: the balance stays on the tombstone, which nobody can sign in to, so `balance = SUM(ledger)` and every `reconcile_*()` keeps returning zero rows. The amounts are recorded in `account_deletions`. The preview call returns them so the app can say "you will lose N credits" before the person confirms. No refund of money is made by deleting. |
| **Frozen account** | **Refused** (`account_frozen`). A person cannot delete their way out of a dispute. The check runs again inside the erasure, under the balance row lock `ledger_debit` takes, so a freeze that lands between preview and confirm still blocks it. |
| **Held evidence** (an unreleased `evidence_holds` row, or an asset with `held_at` set) | **Refused** (`account_on_hold`). Preserved material is not erased on request. |
| **Subscriptions** (`credit_subscriptions`, `social_publish_subscriptions` active or past due, Stripe or store) | **Refused** (`active_subscription`) until cancelled (amendment 5). Neither we nor the store can bill a person who no longer exists, and deleting does not cancel an Apple or Google subscription. The person cancels first (Stripe through our cancel routes, a store plan in the store), then deletes. |
| **Generation or top-up in flight** | **Refused** (`generation_in_progress`, `top_up_in_progress`), so a result or a credit never lands on an erased account. |
| **Generated files** (`assets`, Film Library masters, Editor Library renders, upload reservations, Publish uploads not used by a published post) | Rows deleted and the R2 keys queued in `asset_reap_queue`, the existing reaper. The objects go within the reaper's cycle. |
| **Prompts** (`jobs.inputs`) | Replaced by `{}`. The job row, its state, model and credits stay (they back the ledger). |
| **Chat** (threads, messages, folders, personas, closed-send markers) | Deleted. |
| **Publish** (brands the person owns) | Provider tokens (`access_token_enc`, `refresh_token_enc`) are nulled and the account marked revoked, API keys revoked, webhook endpoints deleted, drafts and scheduled posts deleted, the brand label replaced by "Deleted brand". Published-post history stays (it is already public on the networks). A brand with other members is **refused** (`publish_team_present`): there is no ownership transfer yet. We stop holding the credential; the app grant on the network side is the person's to remove there. |
| **Cinema** | Profile, membership, creator application, follows and saved titles deleted. A person with Cinema titles or live uploads is **refused** (`cinema_content_present`) until Cinema has its own withdrawal path in the app (roadmap M9). Cinema is not on sale in production. |
| **Tenant projects** (organisations, workspaces, projects owned by the person) | A person with a live project is **refused** (`projects_present`) and deletes the project first (the project routes already do that). Membership rows in other people's projects go with the Auth user. |
| **Referrals** | The person's referral code is deleted so nobody can sign up under it. `referrals` and `referral_rewards` stay: ids only, and the referrer's reward accounting depends on them. |
| **Automatic refund records** (`unknown_submit_settlements`, ADR-0401) | Kept until their own cleanup; ids and fixed words only. While such a job is still open, deletion is refused like any generation in flight. |
| **Change log of automatic refunds** (`private.unknown_submit_change_log`, ADR-0401, ADR-0402) | Kept. A staff release stores the job id, the user id, the staff member's work name, the fixed reason, a random repeat key and the times; a setting change stores the old and new setting and the work name; freeing a fal capacity place stores the job id, the fal request id, the outcome and the work name. No prompt, email or supplier text. The user id then points to a tombstone. The log cannot be changed and has no end date today. **How long it is kept: owner decides.** |
| **Reports and appeals** | Kept; the reporter or appellant is a tombstone id. |
| **Rate-limit counters, admin and audit actor columns** | Kept; ids only. |
| **Supabase Auth user** | Removed by the Worker through the Auth admin API with the service role (hard delete, so sessions, identities and refresh tokens go). |

### 3. Free credits are not renewable by deleting

An erased account keeps a SHA-256 of its lowercased email in `account_deletions` for one purpose: `signup_grant` skips the 10-credit grant for an email that has an erased account, so delete-and-resign-up is not a way to collect Free Credits again (otherwise the ADR-0013 sign-up faucet reopens through the new route). `signup_grant` becomes a wrapper around the previous body, now `signup_grant_base`. A hash of an email is still personal data, kept on the ground of fraud prevention (legitimate interest) and stated in the privacy policy before this is enabled.

### 4. Two steps, a confirmation that cannot be guessed or replayed by a script

1. `POST /api/v1/account/deletion` returns what would be forfeited, any blockers, and (only when none) a `confirmation_token`: 256 random bits, stored as a SHA-256, valid 15 minutes, bound to the account that asked. Five per hour per account, then 429.
2. `DELETE /api/v1/account` with `{ confirmation_token }` erases in one database transaction, then removes the Auth user, then marks the record complete.

The app is expected to put the credit-loss warning and a deliberate confirm between the two calls. A token is not a re-authentication; it makes a script or a stolen session pay for two calls and a typed confirmation in the UI, and it is single use. Re-authentication (a fresh sign-in inside the app) is a UI decision the app can add in front of step one with no server change. We do not read the JWT's `iat`: a refresh token mints a new access token every hour without a sign-in, so it says nothing about recency.

### 5. Idempotent, and safe to retry at every stage

- The same token again returns the first result (`replayed: true`) whatever stage it reached.
- The data erasure is one transaction. A reference nobody listed (`foreign_key_violation`, `restrict_violation`) rolls the whole block back and returns `deletion_blocked`; nothing is half erased.
- If removing the Auth user fails after the erasure, the answer is 502 `deletion_incomplete` and the same request finishes the job. Until then the person can still sign in to an empty account.
- The erased `auth_id` does not match anything, and no `/api/v1` handler provisions a user row, so an access token that outlives the deletion (up to an hour) reads as an unknown account everywhere.

### 6. Rollout

Off until `ACCOUNT_DELETION_ENABLED` is `"true"`. Production vars are at the 77-binding cap, so the flag is **not** added to `wrangler.jsonc`; unset means off (404, after the auth check). Staging sets it to test with the mobile app. Turning it on in production needs the owner's word, migration 0347 applied by the `apply-migrations` workflow, and the privacy policy sentence about the email hash. Nothing in this ADR enables it.

**Amendment 1 (2026-10-27): on in production.** The owner approved going live in chat. All three conditions hold: migration 0347 was applied on production by apply-migrations run 39105180213 (2026-10-18, log line `applied 0347_account_deletion`), and the privacy policy states the email hash (`lib/i18n/messages/legal/en/privacy.mjs`, key `b058`). The binding cap has room now (64 vars plus about 50 secrets is 114 of 128), so `ACCOUNT_DELETION_ENABLED: "true"` is a top-level var in `wrangler.jsonc` and `tests/workerBindingBudget.test.mjs` allows 64. The phone has shown the Delete account row in every build since PR 1547; its `EXPO_PUBLIC_ACCOUNT_DELETION_ENABLED` constant is no longer read. Rollback: remove the var and deploy; erased accounts stay erased.

**Amendment 2 (2026-10-28): the production switch is a secret, not a var.** The live Worker already carried `ACCOUNT_DELETION_ENABLED` as a secret binding. Amendment 1's `wrangler.jsonc` var of the same name replaced it on deploy, so `scripts/check-worker-secrets.mjs` reported the secret missing and every production deploy from 36b7a537c (PR 1698) onward was rolled back (deploy-failure issue 1716). The var is removed again; `tests/workerBindingBudget.test.mjs` now refuses it. Whether deletion is on in production is whatever that secret holds: the owner sets it with `wrangler secret put ACCOUNT_DELETION_ENABLED` (value `true`), which this repo cannot read.

**Amendment 3 (2026-11-30): Music content, and the empty default workspace.** Migration 0490 added a blocker this ADR did not record: an account with Music content is refused (`music_content_present`) until Music has its own cleanup of files, provider records and shared state (albums marked deleted are the exception, 0600). Reading the Music library also creates a default workspace and its owner membership, so an account that had made nothing was refused. The owner decided in chat that a default workspace nobody has used is not content. Migration 0648: such a workspace (default, active, revision 0, original name, no song, move or invitation, no other member) does not block, and a trigger on `users.deleted_at` removes it with its membership. Every other Music row still blocks. Web and phone now say why. Erasing Music content itself is not decided here. A library read running at the same moment as the erasure can leave one new empty workspace on the tombstone; it holds nothing the person wrote.

**Amendment 4 (2026-11-30): Music content is erased, not refused.** The owner accepted five decisions in chat: public songs and albums come down at once; an open report on the person's song, album or comment refuses deletion (`open_report`, its own code so that privacy export and check-in, which refuse on `account_on_hold`, are not stopped by a report); rights and publication attestations are kept (retention period still the owner's and counsel's call); collaborators lose access to the person's shared workspaces, with no ownership transfer; where money, download or lineage records point at a row, the row stays and its files and words go. Migration 0649 adds `private.music_erase_account`, called by `erase_account` before the asset rows are removed.

| Music data | Decision |
|---|---|
| Drafts, playlists, albums, share links, ratings, editing leftovers, collaboration profile, memberships, invitations, moves, followers, workspaces with no song | Deleted. A reported album and an already-deleted album stay as empty rows |
| Audio and uploaded sources | Queued in `asset_reap_queue`; version and stem rows detached |
| Song titles, prompts, lyrics, styles, source file names, creator handle and name, edit parameters, a workspace that holds a song row | Blanked |
| Publications | Unpublished; id and slug kept |
| Generation, stem and track-add requests, quotes, download and export records, rights and publication attestations, lineage, voice audit, reports by others | Kept |

The erasure also covers the prompt copy kept for dispatch (all of the person's jobs), gives the blanked creator profile a random handle, reaps a pending upload after its upload address expires, and refuses new Music rows for an erased account. A committed mixdown's file is reaped only after its upload address expires; a job the provider has finished but nothing has stored (`SUCCEEDED`) counts as `generation_in_progress`, for every kind of job, until the stuck-job sweep settles it; a report against the person and their erasure take the same row lock, so one sees the other.

`music_content_present` now means only that a Music table the eraser does not know about holds a row for the person: a new table is added to the blocker's list together with what the eraser does with it. 0648's empty-workspace cleanup is dropped, covered by the eraser. Not covered: whether Music suppliers delete their own copies, and the privacy export, which still excludes Music (ADR-0384).

**Amendment 5 (2026-12-25): a cancelled plan no longer blocks, and Sign in with Apple is disconnected.** Found in an App Store review check; the owner asked for both in chat.

*Cancelled plans.* Any live plan refused deletion, so a person who had cancelled a yearly plan could be held for months. Apple's guidance is to tell them billing continues and ask them to cancel first, not to wait out the paid time. Migration 0745: an active plan with `cancel_at_period_end` set no longer blocks. A plan that still renews, and any past-due plan (a payment is being retried), still do. A trigger on `users.deleted_at` ends the plan with the account, because `grant_due_yearly_cycles` credits every active yearly plan each month and would credit the tombstone. No ledger row or balance is written, and the time left is lost, which the app says before the confirmation. The web Account page needs the same sentence before 0745 is applied; it ships in its own change because it refreshes a pinned scan fingerprint. Both stores let a person resume a cancelled subscription until it expires. One who does that after deleting is billed by the store and gets nothing here: the two store event functions refuse to start or revive a plan for an erased account, answer `CUSTOMER_NOT_FOUND` (final, so the webhook does not retry) and the webhook logs it for an operator. Refunds and expiry are still recorded.

*Sign in with Apple.* Apple asks apps to revoke the person's tokens on deletion. We hold none: Supabase takes the identity token and keeps no Apple refresh token. So the iPhone app asks Apple for a fresh one-time code when the person confirms, sends it as `apple_authorization_code`, and once the account is gone the server trades it for a token and revokes that (`lib/appleTokenRevocation.js`). It revokes only when the Apple ID on the phone is the one linked to the account, read from Supabase Auth before the sign-in is removed. Storing Apple refresh tokens for everyone was rejected: a new credential to protect, for one use. Nothing here can stop a deletion. Closing Apple's sheet keeps the account the first time; the next tap deletes without it. When Apple was not disconnected (no key, a refusal, another Apple ID on the phone, Android) the app says how to do it by hand, which TN3194 allows. A deletion on the web does not disconnect Apple and does not say so yet.

The key is one Worker secret, `APPLE_SIGNIN_KEY`: `{"kid":"<10-character key id>","key":"<.p8 text>"}`, set with `wrangler secret put`. The code is safe to deploy without it. The Worker is near its 128 text-binding cap, so check for a free slot first.

## Rejected

- **Hard delete of `public.users` with cascades.** Blocked by the ledger's RESTRICT references and the append-only trigger; if forced, it would destroy the records refunds and disputes need.
- **A ledger row to zero the forfeited credits.** Adds a new reason and a new writer to the money spine for a balance nobody can spend. Recording the amount in `account_deletions` gives the audit trail without touching the invariant.
- **Deleting a subscriber's account and cancelling the subscription for them.** We cannot cancel Apple or Google subscriptions from the server, and an automatic Stripe cancel would forfeit a paid period without being asked. Refusing with a clear code is honest and recoverable.
- **Waiting out a grace period before erasure.** Stores do not require one and it keeps personal data longer; a person who wants it back can sign up again.
- **A signed token instead of a stored one.** It would need a new secret binding, which the production cap does not allow.

## Not decided here, owner or later slice

1. **Retention periods** for the kept money and safety records, and whether credits forfeited by a paying customer need a specific notice in the terms.
2. **Publish inbox, smart links and analytics** for brands the person owned are kept, de-identified by the brand label only. They can hold other people's messages. A retention sweep for them is owed before this goes to production, and is a legal call on how long.
3. **Cinema titles and tenant projects** block deletion; the in-app withdrawal and project-delete paths belong to M9 and later mobile slices.
4. **Columns that name a person without a foreign key** (for example `cinema_comments.author_id`, moderation `actor_id` columns): the drift guard in `scripts/test-account-deletion.mjs` covers foreign keys only. Cinema is off in production; these need their own pass before Cinema opens.
5. **Revoking the grant at the network** (Instagram, TikTok and the rest) is not done server-side; only our copy of the token is destroyed.

## Consequences

- Migration 0347: `users.deleted_at`, `account_deletions`, `prepare_account_deletion`, `erase_account`, `complete_account_deletion` (service role only), `private.account_deletion_blockers`, and the `signup_grant` wrapper.
- `scripts/test-account-deletion.mjs` (in `ledger-tests.yml`, against the full replay) proves: the erasure and what stays; the ledger and balance unchanged and all four reconcile functions clean; replay at every stage; Frozen, hold, subscription, in-flight and team refusals, including a freeze that lands after the token; expiry and the rate limit; no second sign-up grant; only the service role may call anything; and a guard that fails when a new table references `users` without being classified here.
- `tests/accountDeletionRoute.test.mjs` and `tests/identityHeaders.test.mjs` cover the routes, the 401 before any outbound call, and the flag.
- The Account screen (ADR-0110) can wire its disabled button to these two calls.

## Amendment 6 (2026-12-26): Publish rows that held a deletion back

Migration 0755, [ADR-0413](0413-reviews-hold-and-feeds-can-post.md). Deleting the brand's unsent posts failed when a boost draft, a feed item or a review request pointed at one, and the person was refused with no reason. `private.publish_release_posts` releases those rows first. A post that was in review stays as an empty row, because its review log is append-only; the reviewers' emails go. A published link page is taken down. The rest of open question 2 (inbox messages, contacts, analytics) is unchanged.
