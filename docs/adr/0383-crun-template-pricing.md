# ADR-0383: CRUN-supplied templates are priced at CRUN credits x 2

Status: Accepted 2026-11-30 (owner). Takes effect when migration 0631 is applied.

## Context

Kling, ByteDance/Seedance and Vidu catalogue effects (0622) were priced at the 50% margin floor on our cost: about 0.27 Veyrnox credits per CRUN credit. "Put yourself in" swaps were 47 credits against 135 CRUN credits at 1080p. On 2026-11-30 the owner chose x2 pricing. The catalogue effects can adopt that price safely through versioned billing metadata; the existing swap rows cannot be raised in place without making a Worker rollback capable of overcharging an open quote.

## Decision

1. For catalogue effects, price in Veyrnox credits = CRUN credit cost x 2, rounded up to a whole credit. 37.63 → 76 and 625.3 → 1251. This is 50% margin counted in credits. In money it is about a 96% margin (a CRUN credit costs about $1/206, a Veyrnox credit sells for about $0.064).
2. Catalogue effects: the multiplier is `model_catalog.template_credit_markup` on the three private template rows. The Worker reads it to quote (`lib/crunTemplateMarkup.js`); `private.provider_spend_model_cost` re-derives the charge from it before the debit. Cost accounting and spend limits are unchanged (they use cost in micro-dollars).
3. Swaps remain 47 credits in 0631. Their x2 target is 270, but it requires a separately versioned, database-bound admission contract so the previous Worker fails closed after a rollback. A Worker-only ceiling check is defence in depth, not sufficient rollout protection.
4. Templates with no CRUN catalogue entry keep their price. Template cards that run on a general model (`kling-3.0-i2v`, `veo-3.1-fast-kie`, `ace-step`) use that model's price, which also applies outside templates.

## Rollout

- Merge first. Until 0631 is applied the Worker finds no multiplier column and quotes and bills the old price (billing version 1).
- Applying 0631 switches catalogue-effect quotes and debits to the new price (billing version 2). The database re-derives the charge from the versioned billing record.
- A catalogue-effect quote made before the switch is refused by `confirmed_credits` (`credit_confirmation_mismatch`), not charged. The Worker also honours the client's net `max_charge_credits` ceiling on the ordinary non-durable paid path after attempting any free allowance, even while `MAX_CHARGE_ENABLED` is off. A free job therefore still fits a zero ceiling. Durable fal admission remains governed by the rollout-switched database contract; 0631 does not depend on either Worker-only check.
- The public list may be cached for up to ten minutes; in that window a run shows "price changed" and charges nothing.
- A rolled-back Worker keeps working: version 1 billing is still accepted and charges what that Worker shows. Existing swap rows never change.
- Rollback of the catalogue price: a forward migration setting `template_credit_markup` to NULL.
