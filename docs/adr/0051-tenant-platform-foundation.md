# ADR 0051: Add tenant foundations without replacing the running application

Status: proposed for staged rollout. Date: 2026-09-25. Built and merged; migrations applied in production; **off in production** (`TENANT_PROJECTS_ENABLED` is `false`), on in staging (status corrected 2026-10-03).

The architecture brief requires tenant-aware projects, recoverable changes, audits, environment isolation and replaceable AI providers. Current main already has billing, several providers, upload inspection, Auto Short/Clip Editor and Social Cinema foundations. The initial checkout was stale; this implementation is based on ca9a75a, preserving those features.

## Decision

Add organisations, membership, default workspaces, project metadata and append-only project audits in migration 0135. Existing `public.users` is the profile/shadow identity; no parallel profile or credit-provisioning path. Backfill only existing identified auth users. A trigger on the existing shadow-user insert provisions personal tenancy for future confirmed signups. It does not create auth users or grant credits.

Tenant reads use user JWTs and RLS through a public-key PostgREST client. Project creation/update/delete use public SECURITY INVOKER wrappers over private SECURITY DEFINER functions with empty search paths, live membership checks, restricted EXECUTE grants, rate limits and atomic audits. No browser role can mutate ownership, memberships, versions or audit rows directly. This intentionally differs from the legacy service-role-only ledger, which remains untouched.

Workspace/project roles may override inherited creative roles; owners/admins retain control, and billing-only membership does not expose creative content. Organisation membership is always required, so project grants cannot outlive its removal. Project deletion is soft; ownership transfer and membership management APIs are not introduced.

Creation idempotency is scoped to actor + operation + key and compared against normalized payload; changed payloads conflict. Metadata mutations require the current version, preventing duplicate effects/stale overwrites. They return 409 on replay of an old version; only creation promises the original replay response. Canonical timeline history is a subsequent phase.

Extract the existing provider dispatch registry intact. Do not change model pricing, chargeback/frozen-account controls, consent, webhook verification, expensive-call behavior or refund semantics. This avoids replacing newer live ledger definitions with an old baseline.

Build identity is selected by explicit APP_ENV. Default builds target local development. Staging and production select only their verified AI project IDs; unrelated product project IDs are invalid. Keep the existing default production Wrangler deployment target to preserve CI/migration tooling. Add a named staging target with no cron and no inherited production feature flags. Production CI explicitly builds APP_ENV=production; staging requires its actual PUBLIC_HOST. A production deploy must use a fresh production build, never reuse a development/staging bundle. The CSP admits the selected Supabase origin rather than broadening its allowlist.

## Rollout and rollback

TENANT_PROJECTS_ENABLED defaults false in both remote environments. Apply 0135 to the existing AI staging project through the reviewed migration process, run advisor/grant and real JWT API smoke checks, then enable the staging flag. Roll production forward only through the existing protected migration/deploy workflow. The initial implementation was local only. The authorized follow-up applied 0135 and 0136 to AI staging; see the staging rollout report. Production remains unchanged.

The feature flag gates Next APIs; RLS and mutation authorization remain mandatory and effective if authenticated users call Supabase directly. Do not treat a UI/API flag as a database security boundary.

Rollback application code/disable the flag first; retain new project/audit records. Do not drop tables after real data exists. Existing media/job/credit behavior is independent. Tenant-aware job/asset attribution, canonical project documents, quarantine/moderation services and durable Worker decomposition remain backlog items; this change does not certify the full product as production-ready.

## Auth deletion compatibility (0136)

Main's Cinema draft integration includes deleting an Auth identity while retaining financial records. Migration 0135 initially blocked that deletion through tenant foreign keys. Migration 0136 retains historical subject UUIDs on organisation/project ownership and immutable audits without a live Auth foreign key; membership and creation replay rows cascade on Auth deletion. Live membership is still required for every tenant lookup, so a retained token cannot access tenant data after identity deletion. This preserves projects and audits without rewriting history or changing the existing financial record lifecycle. A regression check covers retained-token isolation, retained project/audit rows and deletion; Cinema draft deletion checks also pass.

## Write caps (0254, audit 2026-10-09 P-05)

`TENANT_PROJECTS_ENABLED` gates the Worker routes only. The public wrappers stay executable by `authenticated` whichever way the flag is set, because RLS and these functions are the enforcing line (Decision above), and every user holds a personal organisation and workspace. So a user with the publishable key could create projects without limit and append document revisions at the per-minute rate, tens of KB each, into the ledger's database, and the append-only version log never let go of them. Migration 0254 caps that: 200 live projects per workspace (`create_project`), 1,000 revisions per project and 2,000 document saves per actor per rolling day (`save_project_document`), each refused as `LIMIT_REACHED` with SQLSTATE `PT429`, which the tenant client already maps to 429. A removed project frees its slot; a replay of an earlier request still answers idempotently at the cap. Grants are unchanged: a flag-conditional `REVOKE` is not something one migration applied to every environment can express, and the flag is on in staging. `scripts/test-tenant-write-caps.mjs` holds the proof.

## Second factor on the database API (0789, audit 2026-12-31)

`middleware.js` refuses a token without a second factor once the account has a verified authenticator (`REQUIRE_AAL2_WHEN_ENROLLED`). PostgREST serves the same person's token without passing the middleware, so by the Decision above the rule has to hold in the database too. Migration 0623 did that for the paid editor functions only.

Migration 0789 adds `public.rest_mfa_guard()` and registers it as PostgREST's pre-request function (`pgrst.db_pre_request` on the `authenticator` role). It runs before every Data API request and answers 403 `MFA_REQUIRED` when the token names a person with a verified TOTP factor and is not `aal2`. It reuses the 0623 rule, `private.editor_manual_mfa_satisfied`. One function covers every table and wrapper, including later ones, where a check in each policy and function could be forgotten.

- `service_role` and `anon` requests carry no person and return at once.
- A connected app's token (`client_id`) follows the same rule here. The gateway still leaves those tokens to the consent they were issued under, and neither the MCP nor the developer routes call PostgREST with them.
- PostgREST calls the guard as the request's own role. **A new API role needs `EXECUTE` on it, or all its requests are refused.**
- PostgREST runs one pre-request function per project. A second check goes inside this one, not in its place.
- It covers the Data API only. Realtime publishes no table and Storage is not used; either would need the check in its own policies.
- It does not read the Worker flag. It holds wherever 0789 is applied, staging included, where the flag is absent. Turning the flag off no longer turns the rule off for project, Film Studio and beat routes.

To turn it off without a deploy: `ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';`

`scripts/test-rest-mfa-guard.mjs` checks each kind of request against the full replay. The bare replay has no PostgREST, so after applying 0789 to an environment confirm there that an enrolled account's password-only token gets 403 and an ordinary account still loads its projects.
