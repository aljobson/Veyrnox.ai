# ADR-0383: CRUN-supplied templates are priced at CRUN credits x 1.5

Status: Accepted 2026-11-30 (owner). Takes effect when migration 0637 is applied.

## Context

Kling, ByteDance/Seedance and Vidu catalogue effects (0622) were priced at about 0.27 Veyrnox credits per CRUN credit. On 2026-11-30 the owner decided the customer sees CRUN's price plus 50%, counted in credits ("use B"), and that no template is hidden for being expensive.

## Decision

1. Catalogue effect price = CRUN credit cost x 1.5, rounded up to a whole credit. 37.63 -> 57; 625.3 -> 938. The credit unit and monetary floor are now defined by ADR-0386; the former $0.064 retail unit no longer applies.
2. The multiplier is `model_catalog.template_credit_markup` on the three private template rows. The Worker reads it to quote (`lib/crunTemplateMarkup.js`); `private.provider_spend_model_cost` re-derives the charge from it before the debit. Cost accounting and spend limits are unchanged (they use cost in micro-dollars).
3. No price limit: every template stays listed.
4. ADR-0386 supersedes the original template-only scope: all three swap rows become 203 and Create models are repriced. PR 2814 must deploy first.

## Rollout

- Merge first. Until 0637 is applied the Worker finds no multiplier column and quotes and bills the old price (billing version 1).
- Applying 0637 switches quotes and debits to the new price (billing version 2).
- A quote made before the switch is refused by `confirmed_credits` (`credit_confirmation_mismatch`) and nothing is charged. The public list may be cached for up to ten minutes.
- After 0637, only billing version 2 is accepted. A rolled-back v1 Worker is refused to prevent undercharging.
- Rollback requires a forward migration with explicit unit/balance treatment (ADR-0386); setting markup to NULL alone is unsafe.
