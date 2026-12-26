# ADR-0250: Privacy export from the phone

Status: Accepted, after the independent review recorded in amendment 1, which turns the server export on in production. The phone screen stays email-only.

Account > Your data offers a JSON copy prepared in the phone's private cache. The Worker starts one logged request, then serves bounded pages through service-role-only RPCs. Neither the server nor object storage gets a second copy of the personal data. The person shares or saves the completed file through the operating system share sheet. Media stays downloadable from Library; additional access requests go to the existing privacy email address.

A single synchronous RPC or one document per section can exceed memory and response limits. An asynchronous R2 export adds a second at-rest copy, a builder, a scheduled reaper, and erasure integration. Paged reads avoid those changes. The phone holds one page at a time, appends to the file, and nests each thread's messages before writing the next thread. The request row holds only identifiers, a secret cursor salt, assurance level and times. It is append-only, has forced RLS, and is inaccessible even to service_role; only the definer functions reach it. Its reference to the user's tombstone is retained during erasure.

Starts serialize on the user's row. One request is permitted per 24 hours, with a 60-minute download window. Starting again inside that window returns the same export id. Every page checks ownership, erasure, expiry, restrictions and MFA again. Verified TOTP factors require aal2; the phone performs inline step-up using the existing account authentication calls. Frozen and evidence-held accounts are directed to email for manual handling: this defers the automated path, not the person's access right.

`as_of` bounds which records are listed, not their field values. Each page reflects current values, including status, refunds and disconnections. A record deleted before its page is read is absent. Soft-deleted jobs are excluded; chats are hard-deleted. Watch progress has no creation timestamp: it is ordered by its unique public content id without a cutoff. It can therefore include progress first recorded after `as_of`. This exception is explicit; this is not a transactionally consistent snapshot.

Timestamp sections use strict composite keysets. Their tie-break is the record's own UUID, or a public catalogue UUID for saved titles and series follows. Follows and blocks instead use SHA-256 of a per-request secret salt and the other user's id. The salt never leaves the revoked request table, and the response carries no other person's user or auth id. A deleted boundary row does not change the comparison. Watch progress uses its content id as both boundary fields; messages use a decimal bigint string with a null key. Messages are read per owned, live thread using `(thread_id, seq)` and a 50-row limit. Other lists have a 200-row limit. Jobs and ledger use their user/creation indexes; other sources use their user-leading FK indexes before sorting the person's rows.

The request header includes `format`, `version`, `as_of` and a `record_values` explanation. The top-level sections below are in fixed order. The SQL and tests enumerate every permitted field; no whole source record is serialized.

| Section | Included fields |
| --- | --- |
| profile | id, email, created_at, preferred_locale, rights_attested_at, rights_attestation_version, balance, free_balance, subscription_balance, subscription_expires_at; cinema_profile {username, display_name, bio, created_at}; cinema_membership {role, account_status}; referral_code {code, created_at}; referred_at, referrals_made; push_devices [{platform, notify_jobs, created_at, last_seen_at, disabled_at}]; sanctions_hold_until, frozen |
| credit_history | id, delta, free_delta, subscription_delta, job_id, created_at, kind; the Worker converts the internal reason with ledgerKind and removes reason |
| top_ups | id, pack_id, sales_channel, credits, price_usd_cents, status, consent_at, consent_version, created_at, credited_at, refunded_cents, clawed_back_credits, returned_at |
| credit_subscriptions | id, plan_id, status, price_usd_cents, consent_version, consent_at, started_at, current_period_end, cancel_at_period_end, ended_at, end_reason, created_at, credits |
| publish_subscriptions | same subscription fields, without credits |
| creations | id, model_id, credits, state, error_code, free_allowance, consent_attested_at, created_at, updated_at, kind, prompt, topic |
| chat_folders | id, name, created_at |
| chat_personas | id, name, instructions, default_model_id, thinking, web, created_at |
| chat_threads | id, folder_id, model_id, title, system_prompt, pinned, created_at, updated_at; messages [{id, thread_id, seq, role, content, model_id, credits, status, created_at}] |
| publish_brands | id, label, timezone, created_at, for owned brands |
| publish_connections | id, brand_id, network, display_name, status, scopes_granted, connected_at, disconnected_at, for owned brands |
| publish_posts | id, brand_id, status, scheduled_at, global_text, created_at, for posts authored by the person |
| saved_titles | content_id, created_at |
| series_follows | series_id, created_at |
| creator_follows | creator_username |
| watch_progress | content_id, position_seconds, duration_seconds, completed, updated_at |
| votes | content_id, competition_id, status, created_at |
| comments | id, content_id, body, status, created_at |
| blocks | blocked_username (nullable), created_at |
| sanctions | action_id, action, created_at, job_id, model_id, hold_until, appeal_status, appeal_submitted_at, appeal_decided_at; same action filter as list_my_sanctions |
| appeals | action_id, statement, status, submitted_at, decided_at |
| reports | category, subject_kind, details, status, created_at, resolved_at |
| smart_cut_feedback | response_id, rating, comment, plan_mode, created_at |
| music_albums | id, title, album_type, description, status, slug, artwork_asset_id, has_artwork, published_at, created_at; tracks [{publication_id, song_id, title, position, publication_status, song_status}] |
| music_daily_allowance | three row kinds: policy {enabled, candidates_per_user_per_day, global_candidates_per_day, reset_at}; reservation {quote_id, day, candidates, state, expires_at, created_at, consumed_at, superseded_at}; claim {job_id, quote_id, model_id, day, state, created_at, returned_at} |
| music_beats | id, beat_id, title, doc_version, revision, doc_json, created_at, updated_at; takes [{id, take_ref, byte_size, duration_sec, status, created_at, ready_at}] (ADR-0345 amendment 1; eight rows a page) |
| music_beat_versions | id, project_id, revision, title, doc_json, reason, saved_at (eight rows a page) |

Excluded fields include payment processor identifiers, idempotency keys, provider identifiers, arbitrary job inputs, OAuth credentials, device identifiers, push tokens, moderation/operator notes, risk reasons and other people's private content. Public creator handles and catalogue ids are included where specified. The profile uses nested objects for the three sources with their own created_at fields. The profile's push_devices array is not paged, so it is capped at the 100 most recently seen devices (`ORDER BY last_seen_at DESC NULLS LAST, created_at DESC, id LIMIT 100`); older device rows are left out.

When the shared read limiter is enabled it guards the start as well as every page. A missing user returns account_not_found from the start and export_not_found from a page, a temporary throttle returns read_throttled with Retry-After, and limiter failure returns rate_limit_unavailable. The phone retains its current file/cursor during a throttle, waits at most 60 seconds, and retries while the window remains open. A daily rate_limited refusal is terminal. Cancellation, failure, screen unmount, account changes, sign-out and process launch remove export files. A 5,000-page guard per section (per thread for messages, keyed `chat_messages:<threadId>`) stops malformed or excessive streams. Risk: a very heavy chat user (many threads, long histories) may need more page reads than fit in the 60-minute window, especially under throttling; the export then expires and the person is pointed to the email route. There is no analytics or content logging.

Migration 0362 follows 0358 to 0361, which are all on main (store refund ordering, job cancel, Film Studio cloud saves, Oddlings in projects). Enablement belongs to the owner: review and merge through the normal workflow, and apply the migration through the approved migration workflow. Run the database replay, isolation, grants, append-only, FK, reconciliation and concurrency proofs in a disposable database. Enable `PRIVACY_EXPORT_ENABLED="true"` in staging and exercise the phone flow, then enable production only when a binding slot exists. The flag is deliberately absent from wrangler.jsonc; unset and any value other than the exact string `true` are off. No legal or web Account copy changes here; those remain email-based until the owner updates them. Turning the flag off immediately refuses both endpoints.

## Not exported

These user-linked tables are deliberately left out of the file (the drift guard in `scripts/test-privacy-export.mjs` lists every one). The ones that hold the person's own data, and so may be asked for by email, are: `cinema_passes` and `cinema_unlocks` (paid Cinema purchases), `cinema_creator_applications`, `cinema_submissions`, `social_uploads`, `social_brand_members`, `organisation_members`, `workspace_members`, `project_members`, `cinema_watch_sessions`, `cinema_free_plays`, `cinema_pass_plays`, `cinema_story_polls`, `cinema_share_actions`, `editor_requests`, `editor_library_renders`, `film_library_masters`, `referral_rewards`, `referral_earnings`, `model_free_allowance_claims`, `store_customers` and the social inbox, approval, campaign and API-key tables. The rest are rate-limit counters, request logs, outboxes and internal bookkeeping.

Film Studio saved films (`film_studio_projects`, from #1476, behind two flags that are off) and their rate-limit windows (`film_studio_save_windows`) are classified as not exported for now. The films are the person's own data, so a Film Studio section must be added to this export before `FILM_STUDIO_CLOUD_ENABLED` is turned on; the drift guard in `scripts/test-privacy-export.mjs` is what caught the missing classification.

`unknown_submit_settlements` (ADR-0401) is internal bookkeeping about refunds that were made automatically: ids and fixed words only. The refund itself is in the file, in the job and in the credit history.

## Owner decisions

1. The 24-hour limit of one export per account.
2. The 60-minute download window (and the heavy-chat risk above).
3. Soft-deleted jobs and deleted chats are excluded.
4. Frozen and evidence-held accounts are sent to the email route instead of the automated export.
5. Rollout of `PRIVACY_EXPORT_ENABLED` (staging first, then production) and the Worker binding slot it needs; the flag is absent from `wrangler.jsonc`.
6. Updates to the GDPR/privacy page and the web Account copy to describe the in-app export.
7. The not-exported table list above: which, if any, should be added to the file instead of the email route.

## Amendment 1 (2026-12-25): the server export is on

`privacyExportEnabled` is on when `APP_RUNTIME_FLAGS` has `"privacyExport": true`, or when the older `PRIVACY_EXPORT_ENABLED` var is `"true"`. Production is at its 128 text-binding cap, so the switch joins the shared binding and takes no slot. It is on in staging and, at the owner's word, in production, together with beat cloud saving (ADR-0345 amendment 2). Setting the key to false (or removing it) refuses both endpoints again.

The phone's "Get a copy of your data" screen still sends people to email (#2321) and the web Account copy is unchanged, so no person sees a new button. What opens is the authenticated API: `POST /api/v1/account/export` and its pages, with the ownership, second-factor, restriction, daily and read limits above.

**Independent review (2026-12-25).** The review this ADR was waiting for covered both routes, the switch, the identity headers and the whole SQL chain on a local replay of every migration. It was done by a separate review agent, not by a person. It found nothing critical or high: another account's export id was refused on every section, and the second factor, a Frozen account, a deleted account and expiry were enforced on every page. Verdict: safe to turn on in production. None of its points reaches another person's data. These were fixed in the follow-up on the same day, with no migration:

1. `scripts/test-privacy-export.mjs` re-applied 0362 to 0578 over the replayed database, which undid the later wrappers (0612, 0722). It now applies no migration, so CI proves the readers exactly as replayed. It checks the exact fields of every section, including `smart_cut_feedback`, `music_albums`, `music_daily_allowance`, `music_beats` and `music_beat_versions`, that another account's export id is refused on each, and that a followed or blocked person who withdrew handle consent is not named.
2. `creations.error_code` goes through `publicErrorCode`, so a provider's free text becomes `provider_error`, as on the job routes. No error stays null.
3. `POST /api/v1/account/export` is covered by the shared read limiter, before an export is recorded. The phone's start call does not wait out `read_throttled` as its pages do; it must before its screen is turned back on.
4. A failure logs `export_unavailable` with the section (`start` for the POST) and the database's HTTP status: 0 when it did not answer, 200 when it answered with something unusable. Never database text or personal data.

Two points wait for the owner and are not done:

1. `creations.prompt` includes prompt text the server wrote for a template. Leave it out for those jobs before `templatePromptsPrivate` is ever turned on.
2. `music_daily_allowance` carries one platform-wide setting, `global_candidates_per_day`. Remove it, or accept it.

Still open for the owner: decision 6 (the GDPR/privacy page and web Account copy) and decision 7 (the not-exported list). Until 6 is done the copy stays accurate, because it sends people to email and email requests are still answered.
