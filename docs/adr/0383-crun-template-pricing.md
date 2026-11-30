# ADR-0383: CRUN-supplied templates are priced at CRUN credits x 2

Status: Accepted 2026-11-30 (owner). Takes effect when migration 0631 is applied.

## Context

Kling, ByteDance/Seedance and Vidu catalogue effects (0622) were priced at the 50% margin floor on our cost: about 0.27 Veyrnox credits per CRUN credit. "Put yourself in" swaps were 47 credits against 135 CRUN credits at 1080p. On 2026-11-30 the owner asked for "37.63 + 50% margin" for every template in the list, was offered x 1.5 (plus 50%) or x 2 (50% margin), and decided: "go with x2".

## Decision

1. Price in Veyrnox credits = CRUN credit cost x 2, rounded up to a whole credit. 37.63 → 76; 135 → 270; 625.3 → 1251. This is 50% margin counted in credits. In money it is about a 96% margin (a CRUN credit costs about $1/206, a Veyrnox credit sells for about $0.064).
2. Catalogue effects: the multiplier is `model_catalog.template_credit_markup` on the three private template rows. The Worker reads it to quote (`lib/crunTemplateMarkup.js`); `private.provider_spend_model_cost` re-derives the charge from it before the debit. Cost accounting and spend limits are unchanged (they use cost in micro-dollars).
3. Swaps: the offer row `kling-o1-reference` and both private dispatch rows carry 270. Swap admission requires them to match, so the 720p fallback row, if ever used, charges 270 too.
4. Templates with no CRUN catalogue entry keep their price. Template cards that run on a general model (`kling-3.0-i2v`, `veo-3.1-fast-kie`, `ace-step`) use that model's price, which also applies outside templates.

## Rollout

- Merge first. Until 0631 is applied the Worker finds no multiplier column and quotes and bills the old price (billing version 1).
- Applying 0631 switches quotes and debits to the new price (billing version 2). Apply it only after the production deploy of this change is green: the stale-quote refusal for swaps ships with the Worker.
- A quote made before the switch is refused, not charged: catalogue effects by `confirmed_credits` (`credit_confirmation_mismatch`), swaps by `max_charge_credits` (`price_changed`), now honoured for swaps while `MAX_CHARGE_ENABLED` is off.
- The public list may be cached for up to ten minutes; in that window a run shows "price changed" and charges nothing.
- A rolled-back Worker keeps working: version 1 billing is still accepted and charges what that Worker shows. Rolled back, it no longer refuses a stale swap quote.
- Rollback of the price: a forward migration setting `template_credit_markup` to NULL and the three swap rows to 47.
