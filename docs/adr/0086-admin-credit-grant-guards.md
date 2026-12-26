# ADR-0086 — Manual credit grant safeguards

Status: implemented; on in production from 2026-12-26 (amendment 1), off in staging.

The new admin console allowed a frozen administrator to issue a grant and accepted a replay with a changed reason. These were reproduced in the disposable local database. The existing global unique audit key protects against duplicate financial writes; cross-recipient races could still throw instead of returning a typed conflict.

Migration 0278 adds a stable actor UUID on new grant audit rows and a service-only guarded RPC. It requires a current Auth record, an unfrozen administrator and MFA proved within five minutes, including after contended locks. Global key serialization and ordered account balance locks bind replay to actor, recipient, amount, action and the complete trimmed reason. A conflicting or legacy unbound key is refused. The old grant signature loses service-role execution. Grants still use the established ledger_grant money spine; no balance is edited directly.

_The rollout state in this paragraph is superseded by amendment 1 below._ When this was written, ADMIN_CREDIT_GRANTS_ENABLED was false in production and staging, independently of ADMIN_REQUIRE_AAL2. The existing UI and ledger reads remain available. Activation needs real person Access/fresh MFA acceptance and an explicit owner decision to enable manual grants. Numeric grant caps and a second-person approval threshold are optional policy choices; if selected, they require separately implemented and reviewed controls. The owner deferred that decision on 11 October 2026. Keeping manual grants off does not block unrelated features. This change issues no production credits.

Actual PostgreSQL tests cover current role/Auth, frozen/deleted administrators, MFA expiry, full replay binding, cross-recipient contention and ACLs. API tests retain the person Access and verified identity checks and prove the new rollout/freshness gates. Browser acceptance of a real administrator grant remains outstanding; no UI was changed or claimed verified by this backend fix.

## Amendment 1 — on in production (2026-12-26)

The owner asked for manual grants to be switched on, so that Remake Challenge claims (ADR-0408) can be paid.

- **The switch** is the `adminCreditGrants` key of `APP_RUNTIME_FLAGS`, on only when it is exactly `true`. Production is at its text-binding budget, so it gets no var of its own. The older `ADMIN_CREDIT_GRANTS_ENABLED` var still works where present, and `"false"` there always wins; neither environment sets it. Staging stays off.
- **It opens two actions**, because one endpoint serves both: a Pack grant, and a Pack clawback (0288), which takes back unspent Pack Credits only.
- **The checks are unchanged:** a person's Cloudflare Access login, the Supabase token, a second factor proved within five minutes, a current unfrozen administrator, a written reason and an idempotency key. One action moves at most 100,000 credits.
- **No total cap and no second approver.** Both were left as optional choices above. One administrator can repeat grants, so the action log is the control.
- **Acceptance is still outstanding.** This ADR asked for acceptance by a real administrator before activation, and none is recorded. Merging this amendment accepts doing it straight after the deploy instead: the owner grants a small amount to their own account, checks the balance and the action log, then takes it back. No claim is paid before that passes.
- **Roles do not limit it.** The database functions check `is_admin` only, not the ADR-0318 role, so a viewer or support administrator could also move credits. Production had one administrator on 2026-12-26, so nobody gains access today. Add a role check to both functions before a second administrator is added.
- **Check the account first.** A clawback refuses a frozen or deleted account, but a grant does not, and a grant to a deleted account cannot be taken back. If a grant fails or times out, read the account's ledger before trying again from a reloaded page, because a new form sends a new key.
- **Rollback:** remove the key and deploy. To close grants without a deploy, set the key to `false` in the live `APP_RUNTIME_FLAGS` value on the Worker, which needs no new binding, then remove it here too, because the next deploy restores what is in this repo. Credits already moved stay as they are; a wrong grant is corrected with a clawback, never by editing the ledger.
