# ADR-0383: CRUN-supplied templates are priced at CRUN credits x 1.5

Status: Accepted 2026-11-30 (owner). Takes effect when migration 0633 is applied.

## Context

Kling, ByteDance/Seedance and Vidu catalogue effects (0622) were priced at about 0.27 Veyrnox credits per CRUN credit. On 2026-11-30 the owner decided the customer sees CRUN's price plus 50%, counted in credits ("use B"), and that no template is hidden for being expensive.

## Decision

1. Catalogue effect price = CRUN credit cost x 1.5, rounded up to a whole credit. 37.63 -> 57; 625.3 -> 938. In money this is about a 95% margin (a CRUN credit costs about $1/206; a Veyrnox credit sells for about $0.064).
2. The multiplier is `model_catalog.template_credit_markup` on the three private template rows. The Worker reads it to quote (`lib/crunTemplateMarkup.js`); `private.provider_spend_model_cost` re-derives the charge from it before the debit. Cost accounting and spend limits are unchanged (they use cost in micro-dollars).
3. No price limit: every template stays listed.
4. "Put yourself in" swaps (47) and Create models are unchanged. Raising the swap rows in place is not rollback-safe: an older Worker does not enforce the quoted ceiling.

## Rollout

- Merge first. Until 0633 is applied the Worker finds no multiplier column and quotes and bills the old price (billing version 1).
- Applying 0633 switches quotes and debits to the new price (billing version 2).
- A quote made before the switch is refused by `confirmed_credits` (`credit_confirmation_mismatch`) and nothing is charged. The public list may be cached for up to ten minutes.
- A rolled-back Worker keeps working: version 1 billing is still accepted and charges what that Worker shows.
- Price rollback: a forward migration setting `template_credit_markup` to NULL.
