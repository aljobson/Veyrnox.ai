# ADR-0410 — Administrator roles cover every administrator function

Status: implemented; takes effect when migration 0748 is applied.
Date: 2026-12-26.

## Context

ADR-0318 added administrator roles and left the older routes on `users.is_admin` alone. ADR-0409 closed that for credit moves. The rest
still accepted any administrator whatever their role, and most accepted a frozen one: a viewer could release a CSAM evidence hold,
which queues the preserved files for deletion. Production had one administrator on 2026-12-26, an owner, so nothing was exposed.

## Decision

Every function under `/api/v1/admin/*` that a site administrator uses needs a permission from the ADR-0318 matrix.

| Permission | Roles | Functions |
|---|---|---|
| `evidence.release` (new) | owner | `release_evidence_hold` |
| `reports` | owner, moderator | `release_content_hold`, `admin_held_asset`, `list_content_reports`, `resolve_content_report`, `music_comment_review`, `music_comment_review_list`, `music_song_report_list`, `music_song_report_resolve`, `music_album_report_list`, `music_album_report_resolve` |
| `violations` | owner, moderator | `list_content_violations`, `record_content_violation`, `record_csam_escalation` |
| `appeals` | owner, moderator | `list_content_appeals`, `decide_content_appeal` |
| `cinema` | owner, moderator | `operator_cinema_earnings` |
| `credits.write` | owner | `cinema_operator_actor`, `begin_cinema_operator_action`, and through the first `complete_cinema_operator_refund` |
| `switches.write` | owner | `disarm_content_scan_monitor` |
| `security` | owner | `admin_security_alerts`, `admin_security_alert_set_status` |
| `payments` | owner, finance, viewer | `ops_metrics_24h` |
| `users.read` | owner, support, viewer | `admin_user_ledger`, `admin_lookup_user` (or `violations`) |
| `webhooks` | owner | `admin_webhook_deliveries`; `endpoints` gets the totals per source and no failure detail |

1. **Only an owner releases CSAM evidence.** A release cannot be undone and the evidence may be under a legal duty to preserve. A
   moderator can still escalate, and can still lift an ordinary scan hold, which deletes nothing.
2. **Cinema reversals and Pass refunds need `credits.write`.** They return credits or money, so ADR-0409's rule applies.
3. **A frozen or deleted administrator is not an administrator.** The check is in `admin_has_permission`, so every function that asks for
   a permission refuses them, including those from ADR-0318. `admin_permissions` refuses them too.
4. **A function that writes uses `private.admin_lock_permission`.** It checks, locks the administrator's account and role rows until the
   transaction ends, and checks again. A demotion or Freeze that commits first is seen; one that comes later waits. Sanctions and
   appeals lock both balances in id order first, so two administrators sanctioning each other cannot deadlock.
   Rarer pairs, such as changing a colleague's role while they sanction you, can; Postgres then ends one call and nothing is written.
5. **Cinema administrators stay separate, and a closed account is refused.** ADR-0049 appoints them by `cinema_memberships.role`, not by
   `is_admin`, for creator applications, submissions, suspension, voting, comments, rankings and story polls. They need no site role.
   Those functions now refuse a frozen or deleted account. Reviews and suspension hold the account row until they finish; the community
   queues already check again after each lock. Suspending a title returns its viewers' credits. That is a consequence of the removal and
   nobody chooses an amount, so it does not need `credits.write`.
6. **The migration patches the live definitions** and stops if a function does not contain exactly the text it expects. Several had been
   changed after they were first written, and restating an older body would undo that. Nothing else in a body changes.
7. **Routes answer 403 `permission_denied`**, and the pages say the role does not cover the action. The admin landing page keeps its
   links for a role without the figures.

## Consequences

- An administrator with no row in `admin_roles` can do nothing. ADR-0318 gave every administrator of the time a role; a new one needs a
  row, and so do test fixtures.
- `scripts/test-admin-role-matrix.mjs` runs each function as each role, without a role, as a customer, and as a frozen and a deleted
  owner. It fails when a new function callable by the Worker reads `is_admin` without asking for a permission, or accepts a Cinema
  administrator without checking for a closed account.
- `complete_cinema_operator_refund` records a refund Stripe has already made. It checks the permission once and does not check again after
  its lock wait. If the owner who started a refund is frozen or loses the role before it is recorded, the Pass stays flagged and needs a
  person. The freeze case is older than this change.
- Functions under `/api/admin/*` are called by scheduled jobs with a shared token, not by a person, and are not changed.
- A rollback of the Worker is safe: the older routes answer 403 or 502 to the new refusal, and an owner sees no difference.
